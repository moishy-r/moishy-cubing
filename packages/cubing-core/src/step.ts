// Step -> Strategy -> Phase: the composition model for wiring up a method.
//
// See /DESIGN.md ("Step -> Strategy -> Phase"):
//   - Step     — a named slot in a method's step list (e.g. `2x2x3`, `ZBLL`).
//   - Strategy — one way to solve a Step; an ordered list of Phases. A Step can
//                register several; the solver races them by cost.
//   - Phase    — the atomic unit inside a Strategy. Either a `SearchPhase`
//                (configures the generic search engine — no algs) or an
//                `AlgorithmicPhase` (case lookup + alg + AUF handling).
//
// This module defines those base types plus `runPhase`, which executes a single
// phase against a start state. The multi-phase concerns — racing strategies,
// threading context across phases, Replacements, Extras/checkpoints — live in
// the method pipeline runner (step 6); `runPhase` is the primitive it builds on.

import { applyMoves, type CubeState, homingRotation } from "./cube-state.ts";
import {
  mergeAdjacent,
  mergeAdjacentWithPrefixes,
  type Move,
  type MoveFamily,
} from "./notation.ts";
import { createDefaultMoveCostModel, type MoveCostModel } from "./move-cost.ts";
import { search, searchAStar, searchAStarMany, searchMany } from "./search.ts";

/** Discriminant for the two phase kinds. */
export type PhaseKind = "search" | "algorithmic";

/**
 * A phase solved by the generic IDA* engine: a goal predicate + a pruning-table
 * heuristic + an allowed move set. Carries no algorithms.
 */
export interface SearchPhase {
  kind: "search";
  /** Identifier-safe key (e.g. `rouxFB`), used for lookahead scope and lookup. */
  id: string;
  /** Human-facing display label (e.g. `"Roux FB"`). */
  label?: string;
  /** Reached-the-target predicate. */
  goal: (state: CubeState) => boolean;
  /** Allowed move families (each expanded to its three amounts by the engine). */
  moves: MoveFamily[];
  /** Admissible lower-bound remaining-cost heuristic (a pruning table). */
  heuristic?: (state: CubeState) => number;
  /**
   * Cost model for *this phase only* (and, by construction, its `heuristic`),
   * overriding the solve-global model. The phase's search edge costs and its
   * `heuristic` must both use it — an admissible pruning table is built for one
   * specific model. Use when a phase should optimize a different objective than
   * the rest of the solve: APB's block223 phases rank by move count (matching
   * OnionHoney's block analyzer) while every later phase keeps the method's model.
   * Applies to algorithmic phases too, so a search+alg strategy can be ranked as
   * a whole under one objective. Defaults to the solve-global model.
   */
  costModel?: MoveCostModel;
  /** Move-ordering constraint passed through to the engine. */
  canFollow?: (prev: Move, next: Move) => boolean;
  /** Maximum length of this phase's sub-solution, in moves. */
  maxDepth?: number;
  /**
   * Ceiling on how much this phase's search may retain, overriding
   * {@link import("./search.ts").DEFAULT_MAX_NODES}. Raise it for a phase whose
   * search is legitimately huge — APB's `direct` retains ~910k states solving the
   * whole 2x2x3 in one go — so the safe default can stay low for everything else.
   * Exceeding it yields no segment, so the strategy drops out of the step's race;
   * unlike {@link SearchPhase.timeBudgetMs} that outcome is deterministic.
   */
  maxNodes?: number;
  /**
   * Use the best-first A* engine instead of IDA*. Preferred when the phase has a
   * strong `heuristic` (e.g. a pruning table): A* visits each state once and
   * avoids IDA*'s re-exploration on every cost-threshold bump, which thrashes
   * with real-valued MCC costs. See {@link import("./search.ts").searchAStar}.
   */
  useAStar?: boolean;
  /**
   * State-identity key for the A* visited map when this phase runs as a *single
   * cheapest* search. A coarse region-coordinate key (merging states that agree
   * on the tracked region) is a large speedup — see `SearchParams.stateKey`.
   * Defaults to the full-cube key.
   */
  stateKey?: (state: CubeState, lastMove: Move | null) => string | number;
  /**
   * State-identity key when this phase feeds a phase-chaining *pool*
   * (multi-candidate generation). Must be *finer* than `stateKey`: it has to keep
   * distinct any two solutions that differ in what the downstream phase reads,
   * or the pool collapses to one candidate. Defaults to `stateKey`, then to the
   * full-cube key. See {@link import("./search.ts").searchAStarMany}.
   */
  poolStateKey?: (state: CubeState, lastMove: Move | null) => string | number;
  /**
   * Soft wall-clock budget (ms) for *one invocation* of this phase's search. On
   * expiry the phase yields no segment, so its strategy simply drops out of the
   * step's race — unlike the solve-global deadline ({@link SolveContext.deadline}),
   * which ends the whole solve. The solve-global deadline still applies and still
   * propagates; this only caps how long one expensive phase may spend before the
   * runner gives up on *it*.
   *
   * For an opt-in strategy whose search is inherently deep (APB block223's
   * `direct`, a single search for the whole 7-piece 2x2x3), this is what makes a
   * pathological scramble cost one strategy rather than the solve. Note the
   * consequence: which strategies finish becomes machine- and load-dependent, so
   * set it generously above the measured worst case, and never on a phase a solve
   * depends on.
   */
  timeBudgetMs?: number;
  /**
   * Search from the *raw* input frame, without first homing it. Default (`false`/unset)
   * rotates a cube whose centers are off home back to them before searching, and prepends that
   * rotation. As {@link AlgorithmicPhase.frameRelative}, set `true` when the centers have
   * *drifted* rather than the cube having turned: after Roux's first block the blocks stay
   * at the bottom while M moves leave the U/F/D/B centers off, and a rotation would move the
   * blocks instead. The phase's `goal`, `heuristic` and keys must then read the raw frame.
   */
  frameRelative?: boolean;
}

/**
 * A named split point within a variant's move list, for mid-alg (checkpoint)
 * Extras. `index` is the runtime form (count of moves before the split);
 * authors declare it as an `afterMoves` SiGN prefix, which `defineAlgSet`
 * converts to this index. See /DESIGN.md ("Extras", "Algset schema").
 */
export interface Checkpoint {
  label: string;
  /** Index into the variant's move list where this checkpoint sits (0 = before move 0). */
  index: number;
}

/**
 * One alg that solves a case, plus optional provenance/cost metadata. A case
 * carries several of these (see {@link AlgCase}); they are interchangeable
 * solutions to the *same* recognized state, and the phase runner picks the best
 * one by cost — which is what enables lookahead (try every alg, keep the one
 * that leaves the cheapest continuation). See /DESIGN.md.
 */
export interface AlgVariant {
  /** The move sequence solving the case (from its recognized orientation). */
  moves: Move[];
  /** Attribution for this alg (e.g. `"SpeedCubeDB"`). */
  source?: string;
  /** Named split points within *this variant's* moves, for mid-alg Extras. */
  checkpoints?: Checkpoint[];
}

/**
 * A single algorithm case: one or more interchangeable algs that solve it, plus
 * optional metadata. `algs` is non-empty and ordered; `algs[0]` is the primary
 * (the recognition state is derived from it — see the algsets package). The
 * runner tries every variant and keeps the cheapest that meets the goal.
 */
export interface AlgCase {
  id: string;
  algs: AlgVariant[];
  tags?: string[];
}

/**
 * Recognition for an {@link AlgorithmicPhase}: given a state, return the case
 * whose alg solves it, or `null`. Implemented by the algsets package (step 7);
 * `runPhase` supplies AUF alignment on top, so a lookup only needs to recognize
 * one orientation.
 */
export interface CaseLookup {
  find(state: CubeState): AlgCase | null;
}

/**
 * A phase solved by looking up a known case and applying its alg, wrapped with
 * AUF alignment. The `goal` validates that a given AUF choice actually finishes
 * the phase (e.g. last layer solved).
 */
export interface AlgorithmicPhase {
  kind: "algorithmic";
  /** Identifier-safe key (e.g. `dfdb`), used for lookahead scope and lookup. */
  id: string;
  /** Human-facing display label (e.g. `"DF/DB pair"`). */
  label?: string;
  /** Reached-the-target predicate, used to validate AUF choices. */
  goal: (state: CubeState) => boolean;
  /** Case recognition. */
  cases: CaseLookup;
  /**
   * Families allowed for AUF alignment before and after the case alg. Defaults
   * to `["U"]`. Each contributes identity plus its three amounts.
   */
  auf?: MoveFamily[];
  /**
   * Skip the {@link homeStart} reorientation and run recognition/alg against the
   * *raw* input frame. Default (`false`/unset) homes a rotated input to the home
   * frame first, prepending the rotation — correct for standard algs whose
   * recognition is frame-relative.
   *
   * Set `true` when the phase intentionally consumes a *center-drifted* input and
   * its alg restores the drift **in place**, so homing would wrongly relocate the
   * work: APB's DFDB after the drift-allowing Roux FB. There the block sits at
   * bottom-left with the U/F/D/B centers drifted; the DFDB alg (M/r moves) both
   * places DF/DB and re-homes those centers without moving the block. Homing
   * would instead prepend a whole-cube rotation and shift the block off BL. The
   * phase's recognition must itself read the raw frame (a raw, center-aware
   * lookup) for this to be meaningful.
   */
  frameRelative?: boolean;
  /**
   * Cost model for *this phase only*, overriding the solve-global model — e.g. the
   * whole of APB's block223 (including this DFDB alg) ranks by move count while the
   * last layer keeps the method's model. Defaults to the solve-global model.
   */
  costModel?: MoveCostModel;
  /**
   * Pool *all* of the recognized case's variants for joint minimization with the rest
   * of this strategy, instead of committing this phase's own cheapest.
   *
   * This is the same mechanism caller-configured lookahead scope turns on between two
   * algorithmic phases (see /DESIGN.md, "Solver settings" #3) — declared by the phase
   * itself, for a strategy that is *meaningless* without it rather than merely improved
   * by it. The exhaustive F2L pair-order search is the case: it fixes the order the
   * pairs go in and then, if each level commits its locally cheapest insert, is still
   * greedy about *which alg* fills each pair — which is where a third of the moves it
   * is trying to recover actually live. Leaving that to a caller's `lookahead.scope`
   * would make the strategy silently degrade to something not worth its wall clock.
   *
   * Ignored on a strategy's final phase (nothing downstream to minimize against);
   * cross-*step* lookahead still branches that one via `branchTailVariants`. Costs a
   * fold of up to `BRANCH_CAP` candidates per level, so set it only where the joint
   * minimum is the point.
   */
  branchVariants?: boolean;
}

/** A phase is one of the two kinds. */
export type Phase = SearchPhase | AlgorithmicPhase;

/** One way to solve a {@link Step}: an ordered list of phases. */
export interface Strategy {
  /** Identifier-safe key (e.g. `fbDfdb`), used as a settings/lookup key. */
  id: string;
  /** Human-facing display label (e.g. `"RouxFB + DFDB"`). */
  label?: string;
  phases: Phase[];
  /** Whether this strategy is enabled unless settings say otherwise (default true). */
  enabledByDefault?: boolean;
  /**
   * Opt this strategy out of phase-chaining even when the Step has it on. Set for a
   * *search→search* strategy, where chaining pools *both* phases and re-generates
   * the second search's pool per first-phase candidate — a pool×pool blowup that is
   * far slower than the single-cheapest path and rarely yields a cheaper block. (A
   * search→*alg* strategy like APB's fbDfdb keeps chaining: its second phase is a
   * cheap lookup, so the pool is bounded and is exactly what selects a completable
   * FB.) Default `undefined` = inherit the Step's phase-chaining setting.
   */
  phaseChaining?: boolean;
  /**
   * Fallback tier (default 0). Strategies race by cost *within* a tier; a higher tier is
   * tried only when every enabled strategy of every lower tier produced nothing — a
   * search that hit its depth cap, node cap or time budget, or a lookup with no case.
   *
   * For alternatives that cost cannot rank because they do different amounts of work:
   * an XXcross always costs more than an X-cross on its own, so a cost race would never
   * pick it, but a solver who wants the bigger block wants it whenever one is found. Put
   * the bigger block in tier 0 and the smaller in tier 1.
   */
  tier?: number;
}

/** A named slot in a method's step list, offering one or more strategies. */
export interface Step {
  /** Identifier-safe key (e.g. `block223`, not `2x2x3`), used as a settings/lookup key. */
  id: string;
  /** Human-facing display label (e.g. `"2x2x3"`). */
  label?: string;
  strategies: Strategy[];
  /**
   * Marks this Step as one version of a step that a method can do more than one way: the
   * version used when each technique named here has the value given, e.g. `{ f2l: "pairs" }`,
   * or `{ f2l: "pairs", ocls: "left" }` for a step that two techniques shape. A step list holds
   * one Step per combination of the keys' values, all with the same `id`, and the solver keeps
   * the one for the active values before it solves anything. See
   * `MethodDefinition.techniques` and `techniqueSteps`.
   */
  technique?: Record<string, string>;
}

/** Solve-time context threaded through phases by the pipeline runner. */
export interface SolveContext {
  /** Cost model for scoring. Defaults to {@link createDefaultMoveCostModel}. */
  costModel?: MoveCostModel;
  /** The move executed immediately before this phase (continuous across phases). */
  prevMove?: Move | null;
  /** Cooperative cancellation. */
  signal?: AbortSignal;
  /** Absolute `performance.now()` deadline (ms) for search phases. */
  deadline?: number;
  /** Depth bound for search phases when the phase does not set its own. */
  maxDepth?: number;
}

/** The result of running one phase: the moves chosen and rich metadata. */
export interface PhaseSegment {
  phaseId: string;
  kind: PhaseKind;
  /** The moves this phase contributes (including any AUF for algorithmic phases). */
  moves: Move[];
  /** Cost of `moves` under the model, threaded from `context.prevMove`. */
  cost: number;
  startState: CubeState;
  endState: CubeState;
  /** Case id for algorithmic phases. */
  caseId?: string;
  /** Index into the case's `algs` of the variant chosen (algorithmic phases). */
  variantIndex?: number;
  /** AUF moves chosen (algorithmic phases). */
  auf?: { pre: Move[]; post: Move[] };
  /** Checkpoints, with indices relative to `moves`. */
  checkpoints?: Checkpoint[];
  tags?: string[];
  /** Nodes expanded (search phases). */
  nodesVisited?: number;
}

/**
 * Cost of a move sequence, threading `prevMove` in (continuous with the solve).
 *
 * **A segment that opens on `prevMove`'s family is priced as the merge it becomes.**
 * The finished solution cancels across step boundaries (`F` then `F` executes as `F2`,
 * `F'` then `F` as nothing — see `SolveResult.solution`), so this segment's cost is what
 * it adds to the merged sequence: the merged run minus the `prevMove` it absorbed. That
 * can be negative — a full cancellation refunds a move the previous segment charged
 * for — which is the point: it is what lets an alg or AUF that cancels into the move
 * before it *win* its race, instead of an adjacency nobody would turn being free (a
 * whole-sequence model like algSpeed sees no `prevMove` at all) or merely penalized.
 */
export function segmentCost(moves: Move[], prevMove: Move | null, model: MoveCostModel): number {
  if (prevMove !== null && moves.length > 0 && moves[0].family === prevMove.family) {
    const merged = mergeAdjacent([prevMove, ...moves]);
    return rawSegmentCost(merged, null, model) - rawSegmentCost([prevMove], null, model);
  }
  return rawSegmentCost(moves, prevMove, model);
}

function rawSegmentCost(moves: Move[], prevMove: Move | null, model: MoveCostModel): number {
  if (model.sequenceCost) return moves.length === 0 ? 0 : model.sequenceCost(moves, prevMove);
  let total = 0;
  let prev = prevMove;
  for (let i = 0; i < moves.length; i++) {
    total += model.cost(moves[i], { prevMove: prev, index: i });
    prev = moves[i];
  }
  return total;
}

/**
 * The alignment options an {@link AlgorithmicPhase} tries before and after its
 * case alg: the **product** of the given families, identity first.
 *
 * One family (`["U"]`, the default) gives exactly `{-, U, U2, U'}`. Two give all
 * 16 combinations, `D U` and `U D2` included — not merely the union
 * `{-, U, U2, U', D, D2, D'}`, which could never express a phase that needs a turn
 * of both layers in one alignment.
 *
 * The product is a superset of the union, so every existing phase is unaffected —
 * and the cost is paid only where more than one family is asked for, since the
 * option count is 4^families.
 *
 * Identity stays first so `runPhase`'s zero-move "skip" candidate is still seeded
 * before any turning.
 */
export function aufOptions(families: MoveFamily[]): Move[][] {
  let options: Move[][] = [[]];
  for (const family of families) {
    const next: Move[][] = [];
    for (const option of options) {
      next.push(option);
      for (const amount of [1, 2, 3] as const) next.push([...option, { family, amount }]);
    }
    options = next;
  }
  return options;
}

/**
 * Reorients `start` to the home frame so a home-frame alg (or a home-frame
 * pruning heuristic) applies correctly even when the phase's *input* is itself
 * in a rotated frame — a mid-solve rotation, or any step reached after a
 * center-shifting move (as rotation-heavy methods like CFOP/ZB need).
 *
 * Returns the reoriented state plus the whole-cube rotation moves that produced
 * it: a phase runs its recognition/search against `homed`, then *prepends*
 * `homeMoves` to whatever it emits, so its solution begins by reorienting the
 * cube exactly as a solver would before executing a standard alg. When `start`
 * is already home (`homeMoves` empty — always the case for APB, whose block
 * search holds centers home through the terminal ZBLL) this is a no-op and the
 * phase runs byte-for-byte as before. See {@link import("./cube-state.ts").homingRotation}.
 */
function homeStart(start: CubeState): { homed: CubeState; homeMoves: Move[] } {
  const homeMoves = homingRotation(start);
  return { homed: homeMoves.length > 0 ? applyMoves(start, homeMoves) : start, homeMoves };
}

/**
 * The frames an algorithmic phase may run in — the cube **as held**, and (only if
 * that differs) the home frame.
 *
 * A rotated input does not have to be reoriented. For a last-layer alg a `y`-type
 * frame difference is absorbed *entirely by AUF*: below the last layer everything
 * is solved and therefore unchanged by the rotation, so a `y` and a `U` present the
 * last layer identically and the pre/post AUF the phase already tries covers it.
 * Measured across every case of pll (21), zbll (472) and oll (57), in all three `y`
 * frames: 100% solve with no rotation emitted. Homing there would insert a
 * whole-cube rotation the solve does not need and then charge for it — which is
 * exactly how a real APB solve ended up containing `y2 y' y'`, a net identity.
 *
 * So both frames are offered and the cheaper wins. The as-held reading wins
 * wherever AUF suffices; the reorientation survives only where the phase genuinely
 * cannot proceed as the cube is held — an `x`/`z` frame before a U-layer alg, where
 * the last layer is not on top and no U turn can put it there. That is a real
 * reorientation a human would also make, and it is emitted as one costed move.
 */
function frameOptions(
  start: CubeState,
  frameRelative: boolean | undefined,
): { homed: CubeState; homeMoves: Move[] }[] {
  const asHeld = { homed: start, homeMoves: [] as Move[] };
  if (frameRelative) return [asHeld];
  const home = homeStart(start);
  return home.homeMoves.length === 0 ? [asHeld] : [asHeld, home];
}

/**
 * The deadline a search phase actually runs under — the solve-global one, tightened
 * by the phase's own `timeBudgetMs` if it declares one — plus a test for whether a
 * thrown `TimeoutError` came from *that phase's* budget rather than the solve's.
 *
 * Only the phase's own expiry may be swallowed (the phase drops out of the race);
 * a solve-global timeout must keep propagating so the runner ends the solve. When
 * the phase budget is the tighter of the two, any timeout is necessarily its own.
 */
function phaseBudget(
  phase: SearchPhase,
  context: SolveContext,
  warmStart: CubeState,
): { deadline: number | undefined; isOwnTimeout: (err: unknown) => boolean } {
  if (phase.timeBudgetMs === undefined) {
    return { deadline: context.deadline, isOwnTimeout: () => false };
  }
  // Charge the budget for searching, not for building. A pruning-table heuristic
  // materializes its tables on first call, which for a large table is seconds —
  // one-time, process-wide, and nothing to do with how hard *this* scramble is. Warm
  // it before starting the clock, or the very first solve would spuriously drop the
  // phase while every later one sails through.
  phase.heuristic?.(warmStart);
  const own = performance.now() + phase.timeBudgetMs;
  const global = context.deadline;
  const ownIsTighter = global === undefined || own <= global;
  return {
    deadline: ownIsTighter ? own : global,
    isOwnTimeout: (err) =>
      ownIsTighter && err instanceof DOMException && err.name === "TimeoutError",
  };
}

/**
 * Assembles a phase's emitted moves from its parts, collapsing any same-family
 * adjacency the joins created — a pre-AUF that cancels into its alg's first move,
 * an alg ending on the family its post-AUF turns.
 *
 * Done here, where the candidate is built and costed, rather than as a tidy-up on
 * the finished solution: the merged form has to be what the *cost* is computed
 * from, or the alignment that cancels can never win its own race. It also keeps
 * `moves` and `cost` describing the same sequence, which a post-pass would break.
 *
 * Checkpoints are translated through the merge and dropped where it destroyed the
 * split they name (see {@link mergeAdjacentWithPrefixes}); a checkpoint that no
 * longer exists must not silently become a splice at the wrong index.
 *
 * Deliberately NOT applied across phase or step boundaries: merging there would
 * change the intermediate state a segment ends on, so a step's own goal would no
 * longer hold at its own boundary — the per-step contract the whole result object is
 * built on. Those adjacencies are real, though (after the switch to algSpeed, which
 * prices each segment from home grip, 8-13 of every 30 solves had one, ~40% of them an
 * outright `F' F`), so they are handled in two other places: {@link segmentCost}
 * prices a segment as the merge it becomes, and `Method` merges them in the finished
 * `SolveResult.solution` while every segment keeps its own moves.
 */
function assemble(
  parts: Move[][],
  checkpoints: Checkpoint[] | undefined,
  checkpointOffset: number,
): { moves: Move[]; checkpoints: Checkpoint[] | undefined } {
  const flat = parts.length === 1 ? parts[0] : ([] as Move[]).concat(...parts);
  if (checkpoints === undefined || checkpoints.length === 0) {
    const merged = mergeAdjacentWithPrefixes(flat);
    return { moves: merged.moves, checkpoints: undefined };
  }
  const { moves, prefix } = mergeAdjacentWithPrefixes(flat);
  const mapped: Checkpoint[] = [];
  for (const cp of checkpoints) {
    const at = prefix[cp.index + checkpointOffset];
    if (at !== undefined && at >= 0) mapped.push({ label: cp.label, index: at });
  }
  return { moves, checkpoints: mapped.length > 0 ? mapped : undefined };
}

/**
 * Executes a single phase against `start`, returning its best (cheapest by cost)
 * segment, or `null` if the phase cannot reach its goal.
 *
 * - Search phases run the generic engine over the allowed moves.
 * - Algorithmic phases try each pre-AUF alignment, recognize the case, apply
 *   its alg, and try each post-AUF, keeping the cheapest combination that meets
 *   the goal.
 */
export function runPhase(
  phase: Phase,
  start: CubeState,
  context: SolveContext = {},
): PhaseSegment | null {
  // A search phase may override the cost model for its own objective (e.g. the FB
  // ranks by move count); everything else uses the solve-global model.
  const costModel = phase.costModel ?? context.costModel ?? createDefaultMoveCostModel();
  const prevMove = context.prevMove ?? null;
  // Reorient a rotated input to the home frame first; the phase runs against the
  // homed state and prepends the rotation to its solution (no-op when home). A
  // `frameRelative` phase of either kind opts out: it consumes the raw (possibly
  // center-drifted) frame directly (see AlgorithmicPhase.frameRelative).
  const { homed, homeMoves } = phase.frameRelative
    ? { homed: start, homeMoves: [] as Move[] }
    : homeStart(start);
  const innerPrev = homeMoves.length > 0 ? homeMoves[homeMoves.length - 1] : prevMove;

  if (phase.kind === "search") {
    const engine = phase.useAStar ? searchAStar : search;
    const budget = phaseBudget(phase, context, homed);
    let result;
    try {
      result = engine({
        start: homed,
        goal: phase.goal,
        moves: phase.moves,
        heuristic: phase.heuristic,
        canFollow: phase.canFollow,
        costModel,
        prevMove: innerPrev,
        stateKey: phase.stateKey,
        maxDepth: phase.maxDepth ?? context.maxDepth,
        maxNodes: phase.maxNodes,
        signal: context.signal,
        deadline: budget.deadline,
      });
    } catch (err) {
      if (budget.isOwnTimeout(err)) return null; // drop the phase, not the solve
      throw err;
    }
    if (!result.found) return null;
    const moves = homeMoves.length > 0 ? [...homeMoves, ...result.moves] : result.moves;
    // result.cost is threaded from innerPrev (the last homing move); prefix the
    // homing rotations' own cost, threaded from the external prevMove.
    // A whole-sequence model searched on its per-move proxy; re-price the result
    // whole so it compares in the same unit as every algorithmic candidate.
    const cost = costModel.sequenceCost
      ? segmentCost(moves, prevMove, costModel)
      : homeMoves.length > 0
      ? segmentCost(homeMoves, prevMove, costModel) + result.cost
      : result.cost;
    return {
      phaseId: phase.id,
      kind: "search",
      moves,
      cost,
      startState: start,
      endState: applyMoves(start, moves),
      nodesVisited: result.nodesVisited,
    };
  }

  // Algorithmic phase: recognize a case (up to AUF), then try each of its
  // interchangeable algs and each post-AUF, keeping the cheapest that solves —
  // across both the as-held frame and the homed one (see `frameOptions`), so a
  // rotation is only ever emitted when the phase truly cannot run as the cube is.
  const auf = aufOptions(phase.auf ?? ["U"]);
  let best: PhaseSegment | null = null;

  for (const frame of frameOptions(start, phase.frameRelative)) {
    const base = frame.homed, hm = frame.homeMoves;

    // "Skip" solution: the phase's goal may already be satisfied after nothing but
    // an AUF alignment — e.g. edge orientation is already done, or the last layer
    // is already permuted. Recognition sets carry no identity case for this, so it
    // is handled here rather than as data. A skip is usually the cheapest option,
    // so it is seeded first and the case search only replaces it if truly cheaper.
    for (const pre of auf) {
      const endState = applyMoves(base, pre);
      if (!phase.goal(endState)) continue;
      const { moves } = assemble([hm, pre], undefined, 0);
      const cost = segmentCost(moves, prevMove, costModel);
      if (best && cost >= best.cost) continue;
      best = {
        phaseId: phase.id,
        kind: "algorithmic",
        moves,
        cost,
        startState: start,
        endState,
        auf: { pre, post: [] },
      };
    }

    for (const pre of auf) {
      const aligned = applyMoves(base, pre);
      const matched = phase.cases.find(aligned);
      if (!matched) continue;
      for (let vi = 0; vi < matched.algs.length; vi++) {
        const variant = matched.algs[vi];
        const afterAlg = applyMoves(aligned, variant.moves);
        for (const post of auf) {
          const endState = applyMoves(afterAlg, post);
          if (!phase.goal(endState)) continue;
          const { moves, checkpoints } = assemble(
            [hm, pre, variant.moves, post],
            variant.checkpoints,
            hm.length + pre.length,
          );
          const cost = segmentCost(moves, prevMove, costModel);
          if (best && cost >= best.cost) continue;
          best = {
            phaseId: phase.id,
            kind: "algorithmic",
            moves,
            cost,
            startState: start,
            endState,
            caseId: matched.id,
            variantIndex: vi,
            auf: { pre, post },
            checkpoints,
            tags: matched.tags,
          };
        }
      }
    }
  }

  return best;
}

/** Options for {@link runPhaseCandidates}. */
export interface PhaseCandidateOptions {
  /**
   * For a `SearchPhase`, generate a *pool* within this many extra moves of the
   * shortest solution (phase-chaining `slack`). Omitted → single cheapest only.
   * Ignored by algorithmic phases (whose pool is their case's variants).
   */
  searchSlack?: number;
  /** Cap on candidates returned (cheapest first). */
  max?: number;
}

/**
 * Like {@link runPhase}, but returns a *pool* of candidate segments (cheapest
 * first) instead of collapsing to the single best — the primitive the pipeline
 * runner's phase-chaining and lookahead build on:
 *
 * - `SearchPhase`: the single cheapest, or (with `searchSlack`) every solution
 *   within that move-slack of the shortest (see {@link searchMany}).
 * - `AlgorithmicPhase`: one candidate per interchangeable variant of the
 *   recognized case — each scored with its own cheapest AUF alignment — so a
 *   downstream chooser (lookahead) can pick the variant with the best
 *   continuation, not just the locally cheapest.
 *
 * Returns `[]` when the phase cannot reach its goal.
 */
export function runPhaseCandidates(
  phase: Phase,
  start: CubeState,
  context: SolveContext = {},
  opts: PhaseCandidateOptions = {},
): PhaseSegment[] {
  // A search phase may override the cost model for its own objective (e.g. the FB
  // ranks by move count); everything else uses the solve-global model.
  const costModel = phase.costModel ?? context.costModel ?? createDefaultMoveCostModel();
  const prevMove = context.prevMove ?? null;
  // Reorient a rotated input to the home frame (no-op when already home); the
  // phase runs against `homed` and prepends `homeMoves` to every candidate. A
  // `frameRelative` phase of either kind opts out and consumes the raw frame (see
  // AlgorithmicPhase.frameRelative).
  const { homed, homeMoves } = phase.frameRelative
    ? { homed: start, homeMoves: [] as Move[] }
    : homeStart(start);
  const innerPrev = homeMoves.length > 0 ? homeMoves[homeMoves.length - 1] : prevMove;
  const homePrefixCost = homeMoves.length > 0 ? segmentCost(homeMoves, prevMove, costModel) : 0;

  if (phase.kind === "search") {
    // No pool requested → single cheapest (runPhase homes internally).
    if (opts.searchSlack === undefined) {
      const only = runPhase(phase, start, context);
      return only ? [only] : [];
    }
    // A* phases pool via the guided `searchAStarMany` (best-first, cost-slack),
    // keyed by `poolStateKey` — which must be fine enough to keep distinct any
    // solutions the downstream phase treats differently (e.g. an FB's DF/DB pair),
    // or the pool collapses to one. IDA*-based `searchMany` is only for non-A*
    // (heuristic-less) search phases, where its length-slack DFS is affordable.
    const budget = phaseBudget(phase, context, homed);
    let results;
    try {
      results = phase.useAStar
        ? searchAStarMany({
          start: homed,
          goal: phase.goal,
          moves: phase.moves,
          heuristic: phase.heuristic,
          canFollow: phase.canFollow,
          costModel,
          prevMove: innerPrev,
          stateKey: phase.poolStateKey ?? phase.stateKey,
          maxDepth: phase.maxDepth ?? context.maxDepth,
          maxNodes: phase.maxNodes,
          costSlack: opts.searchSlack,
          maxSolutions: opts.max,
          signal: context.signal,
          deadline: budget.deadline,
        })
        : searchMany({
          start: homed,
          goal: phase.goal,
          moves: phase.moves,
          heuristic: phase.heuristic,
          canFollow: phase.canFollow,
          costModel,
          prevMove: innerPrev,
          maxDepth: phase.maxDepth ?? context.maxDepth,
          maxNodes: phase.maxNodes,
          slack: opts.searchSlack,
          maxSolutions: opts.max,
          signal: context.signal,
          deadline: budget.deadline,
        });
    } catch (err) {
      if (budget.isOwnTimeout(err)) return [];
      throw err;
    }
    return results.map((r) => {
      const moves = homeMoves.length > 0 ? [...homeMoves, ...r.moves] : r.moves;
      return {
        phaseId: phase.id,
        kind: "search" as const,
        moves,
        cost: homePrefixCost + r.cost,
        startState: start,
        endState: applyMoves(start, moves),
        nodesVisited: r.nodesVisited,
      };
    });
  }

  // Algorithmic: one candidate per variant of the recognized case, each with
  // its own cheapest (pre, post) AUF alignment that meets the goal — evaluated in
  // both the as-held and homed frames (see `frameOptions`), keeping the cheaper.
  const auf = aufOptions(phase.auf ?? ["U"]);
  const perVariant = new Map<number, PhaseSegment>();
  let skip: PhaseSegment | null = null;

  for (const frame of frameOptions(start, phase.frameRelative)) {
    const base = frame.homed, hm = frame.homeMoves;

    // "Skip" candidate: the goal already met by an AUF alignment alone, no case
    // alg needed (see runPhase). Included in the pool so lookahead can weigh it.
    for (const pre of auf) {
      const endState = applyMoves(base, pre);
      if (!phase.goal(endState)) continue;
      const { moves } = assemble([hm, pre], undefined, 0);
      const cost = segmentCost(moves, prevMove, costModel);
      if (skip && cost >= skip.cost) continue;
      skip = {
        phaseId: phase.id,
        kind: "algorithmic",
        moves,
        cost,
        startState: start,
        endState,
        auf: { pre, post: [] },
      };
    }

    for (const pre of auf) {
      const aligned = applyMoves(base, pre);
      const matched = phase.cases.find(aligned);
      if (!matched) continue;
      for (let vi = 0; vi < matched.algs.length; vi++) {
        const variant = matched.algs[vi];
        const afterAlg = applyMoves(aligned, variant.moves);
        for (const post of auf) {
          const endState = applyMoves(afterAlg, post);
          if (!phase.goal(endState)) continue;
          const { moves, checkpoints } = assemble(
            [hm, pre, variant.moves, post],
            variant.checkpoints,
            hm.length + pre.length,
          );
          const cost = segmentCost(moves, prevMove, costModel);
          const existing = perVariant.get(vi);
          if (existing && cost >= existing.cost) continue;
          perVariant.set(vi, {
            phaseId: phase.id,
            kind: "algorithmic",
            moves,
            cost,
            startState: start,
            endState,
            caseId: matched.id,
            variantIndex: vi,
            auf: { pre, post },
            checkpoints,
            tags: matched.tags,
          });
        }
      }
    }
  }

  const out = [...perVariant.values()];
  if (skip) out.push(skip);
  out.sort((a, b) => a.cost - b.cost);
  return opts.max === undefined ? out : out.slice(0, opts.max);
}

/**
 * Chains lookups: returns the first that recognizes the state. Used by ZBLL to
 * fall through to PLL for the corners-already-solved case, which the 472-case
 * ZBLL set deliberately does not duplicate (see /DESIGN.md, SPEC ZBLL).
 */
export function fallThrough(...lookups: CaseLookup[]): CaseLookup {
  return {
    find(s) {
      for (const l of lookups) {
        const hit = l.find(s);
        if (hit) return hit;
      }
      return null;
    },
  };
}
