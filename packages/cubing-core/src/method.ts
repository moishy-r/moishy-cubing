// Method: the composition of Steps into a solvable method, plus the solver
// pipeline runner. See /DESIGN.md ("Step -> Strategy -> Phase", "Replacements",
// "Extras", "Color neutrality", "Solver settings", "Solver API shape").
//
// A `Method` is a base class: real methods (APB, CFOP, ...) construct one with
// their step list, replacements, and extras. The runner walks the step list
// greedily per unit (a plain Step, or a Replacement/Extra region), racing the
// unit's candidate strategies by (lookahead-adjusted) cost and keeping the
// cheapest, threading cube state and `prevMove` continuously across the solve.
//
// Three "consider more than one candidate" mechanisms, kept distinct (see
// /DESIGN.md "Solver settings"):
//   - Strategy selection — enabled Strategies of a Step race by cost.
//   - Phase-chaining — a `SearchPhase` yields a *pool* of solutions (within a
//     move `slack`), jointly minimized with its downstream Phase(s).
//   - Lookahead — peek `depth` Steps ahead (and across algorithmic-phase pairs
//     inside one Strategy) to pick the variant/branch with the cheapest
//     *continuation*, not just the locally cheapest.

import { applyMoves, type CubeState, isSolved, solvedCube } from "./cube-state.ts";
import { formatAlg, invert, mergeAdjacent, type Move, parseAlg } from "./notation.ts";
import { createDefaultMoveCostModel, type MoveCostModel } from "./move-cost.ts";
import {
  type Phase,
  type PhaseSegment,
  runPhaseCandidates,
  type Step,
  type Strategy,
} from "./step.ts";

// --- Method definition types ---

/**
 * How an enabled Replacement or Extra is used.
 *
 * - `"compete"` — raced against the region's normal solving; kept only if the whole
 *   solve comes out cheaper.
 * - `"force"` — used on every solve, and a {@link SettingsError} if it produces nothing:
 *   for what a solver *knows* (only two-look OLL, say), where quietly solving the region
 *   another way would hand back a solution they cannot execute.
 * - `"prefer"` — used whenever it produces a solution, and the region is solved normally
 *   when it does not. For what a solver would *rather* do — an XXcross when one is found
 *   within its search caps, the ordinary route otherwise.
 */
export type UnitMode = "compete" | "force" | "prefer";

/** A region of the core-step sequence, `[fromStepId, toStepId]` inclusive. */
export type Region = [fromStepId: string, toStepId: string];

/**
 * An alternative set of strategies for a contiguous range of the method's core
 * steps (its `region`), raced against or replacing the region's normal solving.
 * See /DESIGN.md "Replacements". v1: defined against base steps only, no nesting.
 */
export interface Replacement {
  id: string;
  label?: string;
  /** Inclusive core-step region this replaces. Single-step region = `[x, x]`. */
  region: Region;
  /** Strategies that each solve the whole region on their own. */
  strategies: Strategy[];
  /**
   * Author default, always caller-overridable via settings. See {@link UnitMode}.
   */
  mode: UnitMode;
}

/** Context passed to a boundary trigger. */
export interface ExtraContext {
  prevMove: Move | null;
}

/** Evaluated once at the start of the Extra's region: is the shortcut available? */
export interface BoundaryTrigger {
  kind: "boundary";
  test: (state: CubeState, ctx: ExtraContext) => boolean;
}

/**
 * Fires mid-alg, at a split point *inside* a chosen step's algorithm (e.g. Winter/
 * Summer Variation, spliced into the last-slot insert). With a `label`, it splices
 * only at a variant's matching named `checkpoints` entry. Without one, the runner
 * *auto-scans* every move prefix of the step's alg and splices wherever the extra's
 * first phase recognizes a case — so no alg has to be hand-annotated, and it works
 * across methods (the last F2L pair in CFOP, say). Every valid splice is raced
 * against the normal finish by cost.
 */
export interface CheckpointTrigger {
  kind: "checkpoint";
  label?: string;
}

/** What gates an {@link Extra}: a test at its region's start, or a split point mid-alg. */
export type ExtraTrigger = BoundaryTrigger | CheckpointTrigger;

/**
 * A Replacement with one addition — a `trigger` gating whether it is even a
 * candidate for this solve. Same region/strategies/mode/settings shape and the
 * same opt-in-only default. See /DESIGN.md "Extras".
 */
export interface Extra {
  id: string;
  label?: string;
  region: Region;
  strategies: Strategy[];
  /** Author default, always caller-overridable via settings. See {@link UnitMode}. */
  mode: UnitMode;
  trigger: ExtraTrigger;
}

/** Method-recommended default settings (override library defaults; caller overrides these). */
export interface MethodDefaults {
  stepOptions?: Record<string, StepOptions>;
  replacements?: Record<string, UnitOptions>;
  extras?: Record<string, UnitOptions>;
  lookahead?: LookaheadOptions;
  /** Recommended color-neutrality (orientation set raced through the first step). */
  colorNeutrality?: ColorNeutrality;
  /**
   * The method's own move cost model, used when the caller passes none. A phase that
   * sets its own `costModel` (a cross or block search ranked on its own terms) keeps it.
   */
  moveCostModel?: MoveCostModel;
}

/** Everything needed to describe a method. */
export interface MethodDefinition {
  id: string;
  label?: string;
  /** Ordered core steps. */
  steps: Step[];
  replacements?: Replacement[];
  extras?: Extra[];
  /** This method's own recommended defaults (see {@link MethodDefaults}). */
  recommendedSettings?: MethodDefaults;
}

// --- Settings & options ---

/** Color-neutrality choice: fixed frame, all 24 orientations, or a custom set. */
export type ColorNeutrality = "fixed" | "full" | Move[][];

/** Per-Step strategy selection + phase-chaining. See /DESIGN.md "Solver settings". */
export interface StepOptions {
  /**
   * Which of the Step's {@link Step.variants} to solve it with, by id; omit for the
   * step's own strategies. The strategy options below then apply within that variant.
   * An id the step does not offer is a {@link SettingsError}.
   */
  variant?: string;
  /** Pin to one Strategy id, skipping racing entirely (demo mode). */
  forceStrategy?: string;
  /** Strategy ids to enable; omit to enable all registered (default-enabled) ones. */
  enabledStrategies?: string[];
  /** Phase-chaining controls for this Step's multi-phase strategies. */
  phaseChaining?: PhaseChainingOptions;
  /**
   * Per-search-phase depth cap (STM), keyed by phase id, overriding the phase's
   * own `maxDepth` for this solve. The escape hatch for the static caps set on a
   * method's block searches — raise one to let a hard scramble through, or lower
   * one to bound an experiment. Ignored for algorithmic phases and unknown ids.
   */
  searchMaxDepth?: Record<string, number>;
  /**
   * Per-search-phase wall-clock budget (ms), keyed by phase id, overriding the
   * phase's own `timeBudgetMs` for this solve. A phase that exceeds its budget
   * drops out of its step's race (see `SearchPhase.timeBudgetMs`), which makes the
   * outcome depend on how fast the machine is — so raise it when you need a slow
   * strategy to answer deterministically (a test, a batch analysis, a slow CI
   * runner) rather than merely quickly. Ignored for algorithmic phases and unknown ids.
   */
  searchTimeBudgetMs?: Record<string, number>;
}

/** Phase-chaining controls (a `SearchPhase` feeding downstream phases). */
export interface PhaseChainingOptions {
  /** Default `true` wherever a strategy's phases support it. */
  enabled?: boolean;
  /** Generate upstream candidates within this many extra moves of optimum (default 2). */
  slack?: number;
}

/** Lookahead controls (solve-global; spans step and algorithmic-phase boundaries). */
export interface LookaheadOptions {
  /** How many Steps ahead to peek; `0` disables lookahead. */
  depth: number;
  /**
   * Restrict to specific adjacent id pairs (core Step ids, or two
   * algorithmic-phase ids within one Strategy). Omit = every adjacent pair.
   */
  scope?: [fromId: string, toId: string][];
}

/** Per-unit (Replacement or Extra) opt-in. `enabled` always defaults to `false`. */
export interface UnitOptions {
  enabled?: boolean;
  /** Overrides the unit's own {@link UnitMode}. */
  mode?: UnitMode;
  /**
   * Per-search-phase depth cap (STM), keyed by phase id — the same knob as
   * {@link StepOptions.searchMaxDepth}, for the unit's own strategies. Lowering it is
   * the deterministic way to make a search give up sooner: one that finds nothing
   * within the cap produces no candidate, and the next {@link Strategy.tier} (or, in
   * `prefer` mode, the region's normal solving) takes over.
   */
  searchMaxDepth?: Record<string, number>;
  /**
   * Per-search-phase wall-clock budget (ms), keyed by phase id. As
   * {@link StepOptions.searchTimeBudgetMs}: an expiring phase drops out, which makes
   * the result depend on machine speed — prefer `searchMaxDepth` where it will do.
   */
  searchTimeBudgetMs?: Record<string, number>;
}

/** Per-solve settings (all optional; sensible defaults applied). */
export interface SolverSettings {
  /**
   * Move-cost model. Defaults to the method's `recommendedSettings.moveCostModel`, then
   * to the library's built-in 2H model.
   */
  moveCostModel?: MoveCostModel;
  /** Color neutrality. Defaults to `"fixed"`. */
  colorNeutrality?: ColorNeutrality;
  /** Per-Step strategy selection + phase-chaining, keyed by step id. */
  stepOptions?: Record<string, StepOptions>;
  /** Per-Replacement opt-in/mode, keyed by replacement id. */
  replacements?: Record<string, UnitOptions>;
  /** Per-Extra opt-in/mode, keyed by extra id. */
  extras?: Record<string, UnitOptions>;
  /** Lookahead. Defaults to disabled unless the Method recommends otherwise. */
  lookahead?: LookaheadOptions;
}

/** Per-call solver options: how hard to try, rather than what to solve with. */
export interface SolveOptions {
  /**
   * Abort the solve; the promise rejects. Only an abort that has happened before
   * the solve starts takes effect: the solve runs synchronously in a single task, so
   * an `abort()` (or an `AbortSignal.timeout`) cannot fire until it has finished. To
   * stop a running solve, run it in a Worker and terminate the worker, as the demos
   * do; to bound its time, use {@link timeBudgetMs}.
   */
  signal?: AbortSignal;
  /** Default search depth bound (moves) for search phases that don't set their own. */
  maxDepth?: number;
  /**
   * Wall-clock budget for the whole solve (ms). When it runs out the solve stops and
   * the promise resolves with what was solved so far and `solved: false`.
   */
  timeBudgetMs?: number;
}

/**
 * Thrown when settings are structurally invalid (e.g. two enabled `force`/`prefer`
 * units with overlapping regions, an unknown step id), or when a `force`-mode unit
 * cannot solve the state it was forced onto. A `prefer`-mode unit that finds nothing
 * is not an error: its region is solved normally.
 *
 * The second case is a solve-time error rather than a silent fallback on purpose:
 * a forced unit replaces its region outright, so solving that region with the
 * core Steps the caller excluded would report a success they cannot use. See
 * `walkOne`.
 */
export class SettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsError";
  }
}

// --- Result types ---

/** One committed unit of a solve, with the strategy chosen and alternatives seen. */
export interface SolveSegment {
  /** Step id, replacement id, or extra id. */
  unitId: string;
  kind: "step" | "replacement" | "extra";
  /** Winning strategy id (or `"<original>"` for a competed region's normal solving). */
  strategyId: string;
  moves: Move[];
  cost: number;
  phases: PhaseSegment[];
  /** Other candidates considered for this unit and their costs. */
  alternatives?: { strategyId: string; cost: number }[];
}

/** The full result of a solve. */
export interface SolveResult {
  scramble: string;
  /** Free pre-rotation chosen for color neutrality (not part of the solution cost). */
  orientation: Move[];
  /**
   * The moves to execute: every segment's moves in order, with same-family moves that
   * meet at a step boundary merged (`F` then `F` is `F2`; `F'` then `F` is nothing), as
   * a human executing the solve would. So `solution.length` can be less than the sum of
   * the segments' lengths; each segment keeps its own unmerged moves, so its step's goal
   * still holds at its own boundary. Segment costs already price those merges, so
   * `cost` describes this sequence.
   */
  solution: Move[];
  solutionString: string;
  cost: number;
  /** Whether the method reached a solved cube within the bounds. */
  solved: boolean;
  segments: SolveSegment[];
  /** Final cube state after the solution. */
  finalState: CubeState;
}

// --- Defaults ---

const DEFAULT_SLACK = 2;
const BRANCH_CAP = 12; // cap on candidates kept per phase/step, bounds branching

// --- Internal run context & helpers ---

/** A fully constructed candidate solve of a unit (or partial fold). */
interface Cand {
  strategyId: string;
  moves: Move[];
  cost: number;
  endState: CubeState;
  lastMove: Move | null;
  phaseSegs: PhaseSegment[];
}

/** A region alternative (replacement or boundary-triggered extra) as an index range. */
interface RegionAlt {
  id: string;
  kind: "replacement" | "extra";
  fromIdx: number;
  toIdx: number;
  strategies: Strategy[];
  mode: UnitMode;
  boundary?: BoundaryTrigger;
  searchMaxDepth?: Record<string, number>;
  searchTimeBudgetMs?: Record<string, number>;
}

interface CheckpointExtra {
  id: string;
  fromIdx: number;
  toIdx: number;
  /** Named checkpoint to splice at; when absent, auto-scan every alg prefix. */
  label?: string;
  strategies: Strategy[];
}

interface RunCtx {
  costModel: MoveCostModel;
  def: MethodDefinition;
  stepIndex: Map<string, number>;
  /** Active region alternatives (enabled replacements + enabled boundary extras). */
  regionAlts: RegionAlt[];
  /** Active checkpoint-triggered extras. */
  checkpointExtras: CheckpointExtra[];
  settings: SolverSettings;
  resolveStep: (stepId: string) => StepOptions;
  lookahead: LookaheadOptions;
  scopeHas: (fromId: string, toId: string) => boolean;
  signal?: AbortSignal;
  deadline?: number;
  maxDepth?: number;
}

/** Cost of a move sequence, threading `prevMove` in. */
function costOf(moves: Move[], prevMove: Move | null, model: MoveCostModel): number {
  if (model.sequenceCost) return moves.length === 0 ? 0 : model.sequenceCost(moves, prevMove);
  let total = 0;
  let prev = prevMove;
  for (let i = 0; i < moves.length; i++) {
    total += model.cost(moves[i], { prevMove: prev, index: i });
    prev = moves[i];
  }
  return total;
}

const phaseCtx = (ctx: RunCtx, prev: Move | null) => ({
  costModel: ctx.costModel,
  prevMove: prev,
  signal: ctx.signal,
  deadline: ctx.deadline,
  maxDepth: ctx.maxDepth,
});

/**
 * Candidate runs of one Strategy from `start`, jointly minimizing across its
 * phases. Each phase either commits its single cheapest segment or *branches*
 * into a pool (search phase-chaining, or an algorithmic phase feeding a
 * lookahead-scoped downstream phase / the strategy's tail under cross-step
 * lookahead). Returns candidates cheapest-first, capped at {@link BRANCH_CAP}.
 */
function strategyCands(
  strategy: Strategy,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
  chaining: { enabled: boolean; slack: number },
  branchTailVariants: boolean,
  phaseMaxDepth?: Record<string, number>,
  phaseTimeBudgetMs?: Record<string, number>,
): Cand[] {
  const phases = strategy.phases as Phase[];
  // A strategy can opt out of phase-chaining (`Strategy.phaseChaining: false`).
  // search→search strategies do, because their pool needs a bespoke `poolStateKey`
  // to be effective and is slower than single-cheapest for an opt-in, rarely-best block.
  const chainEnabled = chaining.enabled && (strategy.phaseChaining ?? true);
  let fold: Cand[] = [{
    strategyId: strategy.id,
    moves: [],
    cost: 0,
    endState: start,
    lastMove: prevMove,
    phaseSegs: [],
  }];

  for (let i = 0; i < phases.length; i++) {
    const phase0 = phases[i];
    // Per-solve overrides (search phases only): depth cap and time budget.
    const overrides = phase0.kind === "search"
      ? {
        ...(phaseMaxDepth?.[phase0.id] !== undefined ? { maxDepth: phaseMaxDepth[phase0.id] } : {}),
        ...(phaseTimeBudgetMs?.[phase0.id] !== undefined
          ? { timeBudgetMs: phaseTimeBudgetMs[phase0.id] }
          : {}),
      }
      : {};
    const phase: Phase = Object.keys(overrides).length > 0 ? { ...phase0, ...overrides } : phase0;
    const isLast = i === phases.length - 1;
    // Decide whether this phase branches into a pool.
    let branch: "search-pool" | "all-variants" | "best" = "best";
    if (phase.kind === "search") {
      // Pool a *non-final* search phase: its candidates feed the downstream phase,
      // which is scored per candidate (the phase-chaining benefit — try several first
      // blocks, keep the one with the cheapest completion). Pooling a final one would
      // otherwise just re-run an expensive multi-solution search per fold candidate
      // (pool×pool) to no gain. (search→alg strategies like fbDfdb are unaffected:
      // their alg phase is last and never a search pool.)
      if (chainEnabled && !isLast) branch = "search-pool";
      // ...unless the *Step* is under lookahead. Then a final search phase does have
      // something downstream — the next Step — and "nothing to jointly minimize
      // against" stops being true. This is what lets a dearer block that leaves a much
      // better next step win: a cross is rarely unique at its optimal cost, and which
      // of the tied ones you take changes F2L a lot. The pool needs a `poolStateKey`
      // fine enough to keep those apart, or the region coordinate every goal state
      // shares collapses it to one candidate (see `SearchPhase.poolStateKey`).
      // The `poolStateKey` requirement is the gate, not a formality: every goal state of
      // a block search shares one region coordinate, so a phase without a finer pool key
      // collapses to a single candidate — after paying for a multi-solution search and a
      // lookahead peek to get there. Making the key the opt-in leaves a method that has
      // not thought about pooling its final search (APB's block223) untouched.
      else if (
        isLast && branchTailVariants && chainEnabled && phase.poolStateKey !== undefined
      ) branch = "search-pool";
    } else {
      // The phase's own `branchVariants` is an intrinsic declaration — for a strategy
      // whose whole point is the joint minimum, not a caller's tuning knob (see
      // `AlgorithmicPhase.branchVariants`).
      if (!isLast && (phase.branchVariants || ctx.scopeHas(phase.id, phases[i + 1].id))) {
        branch = "all-variants";
      } else if (isLast && branchTailVariants) branch = "all-variants";
    }

    const next: Cand[] = [];
    for (const c of fold) {
      const opts = branch === "search-pool" ? { searchSlack: chaining.slack, max: BRANCH_CAP } : {};
      let segs = runPhaseCandidates(phase, c.endState, phaseCtx(ctx, c.lastMove), opts);
      if (branch === "best") segs = segs.slice(0, 1);
      for (const seg of segs) {
        next.push({
          strategyId: strategy.id,
          moves: [...c.moves, ...seg.moves],
          cost: c.cost + seg.cost,
          endState: seg.endState,
          lastMove: seg.moves.at(-1) ?? c.lastMove,
          phaseSegs: [...c.phaseSegs, seg],
        });
      }
    }
    if (next.length === 0) return [];
    next.sort((a, b) => a.cost - b.cost);
    fold = next.slice(0, BRANCH_CAP);
  }
  return fold;
}

/** The strategies of the Step's chosen {@link StepOptions.variant} (validated in buildCtx). */
function variantStrategies(step: Step, opts: StepOptions): Strategy[] {
  if (opts.variant === undefined) return step.strategies;
  return step.variants!.find((v) => v.id === opts.variant)!.strategies;
}

/**
 * The enabled strategies of a Step, honoring `variant`, then
 * `forceStrategy`/`enabledStrategies`.
 */
function enabledStrategies(step: Step, opts: StepOptions): Strategy[] {
  const strategies = variantStrategies(step, opts);
  if (opts.forceStrategy) return strategies.filter((s) => s.id === opts.forceStrategy);
  if (opts.enabledStrategies) {
    return strategies.filter((s) => opts.enabledStrategies!.includes(s.id));
  }
  return strategies.filter((s) => s.enabledByDefault ?? true);
}

/** Candidate runs for a plain Step: the union over its enabled strategies' pools. */
function stepCands(
  step: Step,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
  branchTailVariants: boolean,
): Cand[] {
  const opts = ctx.resolveStep(step.id);
  const chaining = {
    enabled: opts.phaseChaining?.enabled ?? true,
    slack: opts.phaseChaining?.slack ?? DEFAULT_SLACK,
  };
  return tieredCands(enabledStrategies(step, opts), (strategy) =>
    strategyCands(
      strategy,
      start,
      prevMove,
      ctx,
      chaining,
      branchTailVariants,
      opts.searchMaxDepth,
      opts.searchTimeBudgetMs,
    ));
}

/**
 * The candidates of the lowest {@link Strategy.tier} that produces any, cheapest first.
 * With every strategy in tier 0 (the default) this is a plain race over all of them.
 */
function tieredCands(strategies: Strategy[], run: (strategy: Strategy) => Cand[]): Cand[] {
  const tiers = [...new Set(strategies.map((s) => s.tier ?? 0))].sort((a, b) => a - b);
  for (const tier of tiers) {
    const cands: Cand[] = [];
    for (const strategy of strategies) {
      if ((strategy.tier ?? 0) === tier) cands.push(...run(strategy));
    }
    if (cands.length === 0) continue;
    cands.sort((a, b) => a.cost - b.cost);
    return cands.slice(0, BRANCH_CAP);
  }
  return [];
}

/**
 * Candidate runs for a region alternative (replacement/extra) over its whole region.
 * `branchTailVariants` pools the strategies' final phases, as a Step's are when its exit
 * is under lookahead — see {@link chooseRegionCand}, the only caller that sets it.
 */
function regionAltCands(
  alt: RegionAlt,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
  branchTailVariants = false,
): Cand[] {
  const chaining = { enabled: true, slack: DEFAULT_SLACK };
  return tieredCands(alt.strategies, (strategy) =>
    strategyCands(
      strategy,
      start,
      prevMove,
      ctx,
      chaining,
      branchTailVariants,
      alt.searchMaxDepth,
      alt.searchTimeBudgetMs,
    ));
}

/**
 * Whether the boundary out of `alt`'s region is under lookahead: the scope pairs the
 * region's last *Step* with the Step after it. A region occupies its Steps, so the boundary
 * is the same one whatever covers it — plain Steps, this unit, or another.
 */
function regionExitLookahead(alt: RegionAlt, ctx: RunCtx): boolean {
  const after = ctx.def.steps[alt.toIdx + 1];
  return ctx.lookahead.depth > 0 && after !== undefined &&
    ctx.scopeHas(ctx.def.steps[alt.toIdx].id, after.id);
}

/**
 * A region alternative's chosen run: the cheapest by its own cost plus the lookahead past
 * the region, when that boundary is in scope — the same score a plain Step is chosen on
 * ({@link chooseStepCand}). Without it a unit committed to its locally cheapest run: an
 * X-cross never weighed the F2L it left, nor ZBLS the OLL. `score` is what the choice was
 * made on, for a caller comparing units; `cands` lists the region's alternatives.
 */
function chooseRegionCand(
  alt: RegionAlt,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
): { cand: Cand; score: number; cands: Cand[] } | null {
  const exit = regionExitLookahead(alt, ctx);
  const cands = regionAltCands(alt, start, prevMove, ctx, exit);
  if (cands.length === 0) return null;
  if (!exit) return { cand: cands[0], score: cands[0].cost, cands };
  let best: { cand: Cand; score: number; cands: Cand[] } | null = null;
  for (const c of cands) {
    const ahead = peekCost(alt.toIdx + 1, c.endState, c.lastMove, ctx.lookahead.depth, ctx);
    const score = c.cost + aheadScore(ahead);
    if (!best || score < best.score) best = { cand: c, score, cands };
  }
  return best;
}

/**
 * A lookahead peek as a score term. A peek is `Infinity` when the continuation is a dead
 * end — the next step has no candidate, or a forced unit cannot answer — and that must
 * rank a candidate *last*, not first. It used to count as 0, which made a dead end the
 * cheapest-looking option; harmless while nothing peeked into a forced unit, but once
 * lookahead did, the step in front of a forced `zbls` steered straight into the states
 * it cannot solve. A large finite penalty rather than `Infinity`, so when every
 * candidate is a dead end their own costs still order them.
 */
const DEAD_END = 1e6;
function aheadScore(ahead: number): number {
  return ahead === Infinity ? DEAD_END : ahead;
}

/**
 * Peek cost: the minimum achievable cost of solving `depth` consecutive plain
 * Steps starting at `fromIdx`, from `state`. Used by lookahead to compare
 * continuations. Peeks *through* an enabled **compete** region using its plain
 * core Steps: those Steps are a genuine alternative there (the region races core
 * vs replacement in `solveSpanDP`), so estimating with them is accurate — and it
 * keeps merely enabling a compete replacement from perturbing/pessimizing
 * upstream choices like the very first block. Peeks a **force** or **prefer**
 * region with the region's own strategies, since its plain Steps never run (a
 * `prefer` region that produces nothing falls back to them, as the walk does).
 * Returns 0 when nothing (more) to peek.
 */
function peekCost(
  fromIdx: number,
  state: CubeState,
  prevMove: Move | null,
  depth: number,
  ctx: RunCtx,
): number {
  if (depth <= 0 || fromIdx >= ctx.def.steps.length) return 0;
  // A forced (or preferred) region replaces its plain Steps, so peek with what will
  // actually run there: the region's own strategies, the region counting as one level.
  const carved = ctx.regionAlts.filter((a) =>
    a.fromIdx === fromIdx && a.mode !== "compete" &&
    (a.boundary ? a.boundary.test(state, { prevMove }) : true)
  );
  if (carved.length > 0) {
    let best = Infinity;
    for (const alt of carved) {
      for (const c of regionAltCands(alt, state, prevMove, ctx, depth > 1)) {
        const rest = peekCost(alt.toIdx + 1, c.endState, c.lastMove, depth - 1, ctx);
        best = Math.min(best, c.cost + aheadScore(rest));
      }
    }
    if (best < Infinity) return best;
    // Nothing answered. A `prefer` region then falls back to its plain Steps (below);
    // a `force` one throws when the walk reaches it, so this continuation is a dead end.
    if (carved.some((a) => a.mode === "force")) return Infinity;
  }
  const step = ctx.def.steps[fromIdx];
  const cands = stepCands(step, state, prevMove, ctx, depth > 1);
  if (cands.length === 0) return Infinity;
  let best = Infinity;
  for (const c of cands) {
    const rest = peekCost(fromIdx + 1, c.endState, c.lastMove, depth - 1, ctx);
    if (rest === Infinity) continue;
    best = Math.min(best, c.cost + rest);
  }
  return best === Infinity ? cands[0].cost : best;
}

/** Picks the cheapest candidate for a plain Step, adjusted by lookahead if in scope. */
function chooseStepCand(
  stepIdx: number,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
): Cand | null {
  const step = ctx.def.steps[stepIdx];
  const nextIdx = stepIdx + 1;
  const nextStep = ctx.def.steps[nextIdx];
  // Look ahead into the next step whatever covers it: through a *compete* region's
  // plain Steps (a real alternative there, and peeking them keeps merely enabling a
  // replacement from changing this step's choice), and through a *force* or *prefer*
  // region's own strategies (its plain Steps never run). See `peekCost`.
  const lookaheadActive = ctx.lookahead.depth > 0 && nextStep !== undefined &&
    ctx.scopeHas(step.id, nextStep.id);

  const cands = stepCands(step, start, prevMove, ctx, lookaheadActive);
  if (cands.length === 0) return null;
  if (!lookaheadActive) return cands[0];

  let best: Cand | null = null;
  let bestScore = Infinity;
  for (const c of cands) {
    const ahead = peekCost(nextIdx, c.endState, c.lastMove, ctx.lookahead.depth, ctx);
    const score = c.cost + aheadScore(ahead);
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/** Turns a committed {@link Cand} into a {@link SolveSegment}. */
function toSegment(
  unitId: string,
  kind: SolveSegment["kind"],
  cand: Cand,
  alternatives?: { strategyId: string; cost: number }[],
): SolveSegment {
  return {
    unitId,
    kind,
    strategyId: cand.strategyId,
    moves: cand.moves,
    cost: cand.cost,
    phases: cand.phaseSegs,
    alternatives,
  };
}

/**
 * Weighted-interval DP over a connected span `[fromIdx, toIdx]` of the core-step
 * sequence, covering it with non-overlapping blocks — each a single plain Step
 * or one enabled compete-mode region alternative used across its entire region
 * (see /DESIGN.md "Overlapping regions"). Returns the cheapest cover's segments.
 */
function solveSpanDP(
  fromIdx: number,
  toIdx: number,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
  competeAlts: RegionAlt[],
): { segments: SolveSegment[]; endState: CubeState; lastMove: Move | null } | null {
  // best[p] = cheapest cover of [fromIdx, p) with its resulting state/prevMove/segments.
  interface Cell {
    cost: number;
    state: CubeState;
    lastMove: Move | null;
    segments: SolveSegment[];
  }
  const n = toIdx - fromIdx + 1;
  const best: (Cell | null)[] = Array(n + 1).fill(null);
  best[0] = { cost: 0, state: start, lastMove: prevMove, segments: [] };

  // Choosing the span's FINAL cover by span-cost alone ignores that a pricier
  // cover — e.g. a compete replacement — may leave a much cheaper continuation
  // (the reason a replacement can lose a race it should win: it costs a little
  // more locally but sets up a far easier next step). So the final cover is
  // scored by span cost PLUS a lookahead into the step right after the span,
  // mirroring the plain-step path's `chooseStepCand`. Intermediate cells stay
  // pure-cost (they are prefixes, and their own next step is inside the span).
  const afterIdx = toIdx + 1;
  const afterStep = ctx.def.steps[afterIdx];
  const exitLookahead = ctx.lookahead.depth > 0 && afterStep !== undefined &&
    ctx.scopeHas(ctx.def.steps[toIdx].id, afterStep.id);
  const coverScore = (cell: Cell, end: number): number => {
    if (end !== n || !exitLookahead) return cell.cost;
    const ahead = peekCost(afterIdx, cell.state, cell.lastMove, ctx.lookahead.depth, ctx);
    return cell.cost + aheadScore(ahead);
  };

  for (let end = 1; end <= n; end++) {
    const pos = fromIdx + end - 1; // absolute index of the block's last step
    // Option A: a plain Step occupying just `pos`. Chosen WITH lookahead — the
    // same way the standalone walk solves it — so the plain-step cover is not
    // undervalued against a compete replacement. (No-lookahead here made a step
    // greedily pick a locally-cheap case that wrecks the next step, inflating the
    // core cover's cost and handing the race to a replacement that shouldn't win.)
    const prev = best[end - 1];
    if (prev) {
      const cand = chooseStepCand(pos, prev.state, prev.lastMove, ctx);
      if (cand) {
        const cell: Cell = {
          cost: prev.cost + cand.cost,
          state: cand.endState,
          lastMove: cand.lastMove,
          segments: [...prev.segments, toSegment(ctx.def.steps[pos].id, "step", cand)],
        };
        if (!best[end] || coverScore(cell, end) < coverScore(best[end]!, end)) best[end] = cell;
      }
    }
    // Option B: a compete region ending exactly at `pos`.
    for (const alt of competeAlts) {
      if (alt.toIdx !== pos) continue;
      const startCellIdx = alt.fromIdx - fromIdx;
      if (startCellIdx < 0) continue;
      const base = best[startCellIdx];
      if (!base) continue;
      const chosen = chooseRegionCand(alt, base.state, base.lastMove, ctx);
      if (!chosen) continue;
      const { cand, cands } = chosen;
      const cell: Cell = {
        cost: base.cost + cand.cost,
        state: cand.endState,
        lastMove: cand.lastMove,
        segments: [
          ...base.segments,
          toSegment(
            alt.id,
            alt.kind,
            cand,
            cands.map((c) => ({ strategyId: c.strategyId, cost: c.cost })),
          ),
        ],
      };
      if (!best[end] || coverScore(cell, end) < coverScore(best[end]!, end)) best[end] = cell;
    }
  }

  const final = best[n];
  if (!final) return null;
  return { segments: final.segments, endState: final.state, lastMove: final.lastMove };
}

// --- Color-neutrality orientations ---

let cachedFull: Move[][] | null = null;

/** The 24 cube orientations as shortest rotation sequences (BFS over x/y/z). */
export function allOrientations(): Move[][] {
  if (cachedFull) return cachedFull;
  const rotations = parseAlg("x y z x' y' z'");
  const seen = new Map<string, Move[]>();
  const key = (s: CubeState) => s.cn.join(",");
  seen.set(key(solvedCube()), []);
  let frontier: { state: CubeState; seq: Move[] }[] = [{ state: solvedCube(), seq: [] }];
  while (frontier.length && seen.size < 24) {
    const next: typeof frontier = [];
    for (const { state, seq } of frontier) {
      for (const r of rotations) {
        const ns = applyMoves(state, [r]);
        const k = key(ns);
        if (seen.has(k)) continue;
        const nseq = [...seq, r];
        seen.set(k, nseq);
        next.push({ state: ns, seq: nseq });
      }
    }
    frontier = next;
  }
  cachedFull = [...seen.values()];
  return cachedFull;
}

function resolveOrientations(cn: ColorNeutrality | undefined): Move[][] {
  if (cn === "full") return allOrientations();
  if (Array.isArray(cn)) return cn.length ? cn : [[]];
  return [[]]; // "fixed" or undefined
}

// --- The Method class ---

/**
 * A solvable method. Construct with a {@link MethodDefinition}; call
 * {@link Method.solve}. Real methods live in their own packages (e.g.
 * `@moishy/apb`) and construct/subclass this.
 */
export class Method {
  readonly definition: MethodDefinition;

  constructor(definition: MethodDefinition) {
    this.definition = definition;
  }

  /**
   * Solves a scramble. Time-bounded via `opts.timeBudgetMs`: on exhaustion, resolves
   * with a partial result (`solved: false`). An `opts.signal` abort rejects — but see
   * {@link SolveOptions.signal} for when an abort can land.
   */
  solve(
    scramble: string,
    settings: SolverSettings = {},
    opts: SolveOptions = {},
  ): Promise<SolveResult> {
    return Promise.resolve().then(() => this.solveRaced(scramble, settings, opts));
  }

  /**
   * `compete` means "use this only if it helps", so enabling a compete unit must
   * never make the *whole solve* dearer than leaving it off. The span DP alone
   * cannot promise that: it picks the cheapest cover of the unit's region, and the
   * runner then continues greedily, so a cheaper region can leave a dearer
   * remainder. Measured before this existed: enabling `eoPair` alone regressed the
   * total on 14 of 60 scrambles (worst +7.9), and all five APB replacements
   * together on 29 of 60 (worst +11.4) — while the region cover itself was never
   * dearer on any of them, exactly as the DP guarantees.
   *
   * So the promise is kept where it is actually made: solve once with the compete
   * units off and once with them on, and keep the cheaper. Costs a second solve,
   * but only when a compete unit is enabled — they are opt-in and off by default,
   * so the default path is untouched. `force` units are not raced: forcing a unit
   * is a statement that it must be used, not an offer.
   *
   * The baseline runs first so the guarantee survives a time budget: if the second
   * solve is cut short, the baseline is still there to return.
   */
  private solveRaced(
    scramble: string,
    settings: SolverSettings,
    opts: SolveOptions,
  ): SolveResult {
    const competing = this.enabledCompeteIds(settings);
    if (competing === null) return this.solveSync(scramble, settings, opts);

    const started = performance.now();
    const baseline = this.solveSync(scramble, competing, opts);

    // Charge the first solve against a shared budget rather than giving each run a
    // fresh one, or `timeBudgetMs` would silently mean twice what it says.
    let rest = opts;
    if (opts.timeBudgetMs !== undefined) {
      const left = opts.timeBudgetMs - (performance.now() - started);
      if (left <= 0) return baseline;
      rest = { ...opts, timeBudgetMs: left };
    }
    const withUnits = this.solveSync(scramble, settings, rest);

    if (!withUnits.solved) return baseline;
    if (!baseline.solved) return withUnits;
    return withUnits.cost < baseline.cost - 1e-9 ? withUnits : baseline;
  }

  /**
   * Settings with every enabled `compete`-mode replacement/extra turned off, or
   * `null` when there are none (the default, and the signal to skip the race).
   */
  private enabledCompeteIds(settings: SolverSettings): SolverSettings | null {
    const rec = this.definition.recommendedSettings ?? {};
    const off: {
      replacements: Record<string, UnitOptions>;
      extras: Record<string, UnitOptions>;
    } = { replacements: {}, extras: {} };
    let any = false;

    for (const kind of ["replacements", "extras"] as const) {
      const units: { id: string; mode: UnitMode }[] = kind === "replacements"
        ? (this.definition.replacements ?? [])
        : (this.definition.extras ?? []);
      for (const u of units) {
        const o: UnitOptions = { ...rec[kind]?.[u.id], ...settings[kind]?.[u.id] };
        if (!o.enabled) continue;
        if ((o.mode ?? u.mode) !== "compete") continue;
        off[kind][u.id] = { ...o, enabled: false };
        any = true;
      }
    }
    if (!any) return null;
    return {
      ...settings,
      replacements: { ...settings.replacements, ...off.replacements },
      extras: { ...settings.extras, ...off.extras },
    };
  }

  private buildCtx(settings: SolverSettings, opts: SolveOptions): RunCtx {
    const def = this.definition;
    const rec = def.recommendedSettings ?? {};
    const stepIndex = new Map(def.steps.map((s, i) => [s.id, i]));

    // Effective per-Step options: caller overrides Method-recommended.
    const resolveStep = (stepId: string): StepOptions => ({
      ...rec.stepOptions?.[stepId],
      ...settings.stepOptions?.[stepId],
    });
    for (const step of def.steps) {
      const variant = resolveStep(step.id).variant;
      if (variant !== undefined && !step.variants?.some((v) => v.id === variant)) {
        throw new SettingsError(
          `step ${JSON.stringify(step.id)} has no variant ${JSON.stringify(variant)}` +
            (step.variants?.length
              ? `; it offers ${step.variants.map((v) => JSON.stringify(v.id)).join(", ")}`
              : ""),
        );
      }
    }

    // Effective replacement/extra opt-in: caller overrides Method-recommended;
    // `enabled` defaults to false project-wide, `mode` to the definition's own.
    const optFor = (
      id: string,
      kind: "replacements" | "extras",
    ): UnitOptions => ({ ...rec[kind]?.[id], ...settings[kind]?.[id] });

    const region = ([from, to]: Region): [number, number] => {
      const a = stepIndex.get(from);
      const b = stepIndex.get(to);
      if (a === undefined || b === undefined) {
        throw new SettingsError(`region references unknown step id in [${from}, ${to}]`);
      }
      return [a, b];
    };

    const regionAlts: RegionAlt[] = [];
    for (const r of def.replacements ?? []) {
      const o = optFor(r.id, "replacements");
      if (!o.enabled) continue;
      const [fromIdx, toIdx] = region(r.region);
      regionAlts.push({
        id: r.id,
        kind: "replacement",
        fromIdx,
        toIdx,
        strategies: r.strategies,
        mode: o.mode ?? r.mode,
        searchMaxDepth: o.searchMaxDepth,
        searchTimeBudgetMs: o.searchTimeBudgetMs,
      });
    }
    const checkpointExtras: CheckpointExtra[] = [];
    for (const e of def.extras ?? []) {
      const o = optFor(e.id, "extras");
      if (!o.enabled) continue;
      const [fromIdx, toIdx] = region(e.region);
      if (e.trigger.kind === "checkpoint") {
        // A checkpoint extra is not a choice between two routes made at its region's start:
        // it scans the alg the step already chose for points where it recognizes a case, and
        // races each splice against finishing normally. So it always competes. `force` would
        // fail on the many solves with no splice point at all, and `prefer` would need the
        // step to pick its alg *for* the splice. Both used to be accepted, and only skipped
        // the whole-solve race (see `solveRaced`), so a splice won ties and could make a solve
        // dearer. Reject them instead.
        const mode = o.mode ?? e.mode;
        if (mode !== "compete") {
          throw new SettingsError(
            `checkpoint extra ${JSON.stringify(e.id)} cannot run in ${
              JSON.stringify(mode)
            } mode: ` +
              `it splices into the step's chosen alg wherever it recognizes a case, and always ` +
              `races that against finishing normally, so only "compete" means anything`,
          );
        }
        checkpointExtras.push({
          id: e.id,
          fromIdx,
          toIdx,
          ...(e.trigger.label !== undefined ? { label: e.trigger.label } : {}),
          strategies: e.strategies,
        });
      } else {
        regionAlts.push({
          id: e.id,
          kind: "extra",
          fromIdx,
          toIdx,
          strategies: e.strategies,
          mode: o.mode ?? e.mode,
          boundary: e.trigger,
          searchMaxDepth: o.searchMaxDepth,
          searchTimeBudgetMs: o.searchTimeBudgetMs,
        });
      }
    }

    // Settings validation: two enabled force-mode *Replacements* whose regions
    // overlap are a hard conflict (see /DESIGN.md "Overlapping regions").
    // `prefer` carves its region out the same way, so it conflicts the same way.
    const forceRepls = regionAlts.filter((a) => a.kind === "replacement" && a.mode !== "compete");
    for (let i = 0; i < forceRepls.length; i++) {
      for (let j = i + 1; j < forceRepls.length; j++) {
        const a = forceRepls[i], b = forceRepls[j];
        if (a.fromIdx <= b.toIdx && b.fromIdx <= a.toIdx) {
          throw new SettingsError(
            `${a.mode}-mode replacement ${JSON.stringify(a.id)} and ${b.mode}-mode replacement ` +
              `${JSON.stringify(b.id)} ` +
              `have overlapping regions; enable at most one`,
          );
        }
      }
    }

    const lookahead: LookaheadOptions = settings.lookahead ?? rec.lookahead ?? { depth: 0 };
    const scopeSet = lookahead.scope ? new Set(lookahead.scope.map(([a, b]) => `${a}>${b}`)) : null;
    const scopeHas = (fromId: string, toId: string) =>
      lookahead.depth > 0 && (scopeSet === null || scopeSet.has(`${fromId}>${toId}`));

    return {
      costModel: settings.moveCostModel ?? rec.moveCostModel ?? createDefaultMoveCostModel(),
      def,
      stepIndex,
      regionAlts,
      checkpointExtras,
      settings,
      resolveStep,
      lookahead,
      scopeHas,
      signal: opts.signal,
      deadline: opts.timeBudgetMs !== undefined ? performance.now() + opts.timeBudgetMs : undefined,
      maxDepth: opts.maxDepth,
    };
  }

  private solveSync(scramble: string, settings: SolverSettings, opts: SolveOptions): SolveResult {
    opts.signal?.throwIfAborted();
    const ctx = this.buildCtx(settings, opts);
    const scrambleMoves = parseAlg(scramble);
    const initial = applyMoves(solvedCube(), scrambleMoves);
    const orientations = resolveOrientations(
      settings.colorNeutrality ?? this.definition.recommendedSettings?.colorNeutrality,
    );

    let orientation: Move[] = [];
    let committed: SolveSegment[] = [];
    let state = initial;

    try {
      if (ctx.def.steps.length === 0) {
        return this.assemble(scramble, orientation, committed, initial, true);
      }

      // Color neutrality: commit early — pick the orientation whose FIRST unit is
      // cheapest, then solve the rest from there. Each orientation `o` is a free
      // reframing realized by conjugating the scramble (o⁻¹ · scramble · o).
      //
      // Each orientation is scored by its first unit's cost PLUS the lookahead into the
      // step after it, when that boundary is in the lookahead scope — the same score the
      // unit's own choice was made on. On the unit's cost alone, a bigger first block
      // (an X-cross that a compete race picked in one orientation) always looks dearer
      // than a bare cross in another, and loses the orientation it was cheapest in.
      let bestFirst:
        | { orientation: Move[]; unit: WalkStep; oriented: CubeState; score: number }
        | null = null;
      for (const o of orientations) {
        const oriented = applyMoves(solvedCube(), [...invert(o), ...scrambleMoves, ...o]);
        const unit = walkOne(0, oriented, null, ctx);
        if (!unit) continue;
        const score = unit.segments.reduce((a, s) => a + s.cost, 0) + exitPeek(unit, ctx);
        if (!bestFirst || score < bestFirst.score) {
          bestFirst = { orientation: o, unit, oriented, score };
        }
      }
      if (!bestFirst) return this.assemble(scramble, orientation, committed, initial, false);

      orientation = bestFirst.orientation;
      committed = [...bestFirst.unit.segments];
      state = bestFirst.unit.endState;
      let prevMove = bestFirst.unit.lastMove;
      let i = bestFirst.unit.nextIdx;

      while (i < ctx.def.steps.length) {
        const unit = walkOne(i, state, prevMove, ctx);
        if (!unit) return this.assemble(scramble, orientation, committed, state, false);
        committed.push(...unit.segments);
        state = unit.endState;
        prevMove = unit.lastMove;
        i = unit.nextIdx;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        return this.assemble(scramble, orientation, committed, state, false);
      }
      throw err;
    }

    return this.assemble(scramble, orientation, committed, state, isSolved(state));
  }

  private assemble(
    scramble: string,
    orientation: Move[],
    segments: SolveSegment[],
    finalState: CubeState,
    solved: boolean,
  ): SolveResult {
    const solution = mergeAdjacent(segments.flatMap((s) => s.moves));
    return {
      scramble,
      orientation,
      solution,
      solutionString: formatAlg(solution),
      cost: Math.round(segments.reduce((a, s) => a + s.cost, 0) * 1e6) / 1e6,
      solved,
      segments,
      finalState,
    };
  }
}

/**
 * Lookahead cost after a committed unit: the peek into the step following it, when the
 * boundary between the unit's last step and that one is in the lookahead scope; else 0.
 */
function exitPeek(unit: WalkStep, ctx: RunCtx): number {
  const next = ctx.def.steps[unit.nextIdx];
  if (ctx.lookahead.depth <= 0 || next === undefined) return 0;
  if (!ctx.scopeHas(ctx.def.steps[unit.nextIdx - 1].id, next.id)) return 0;
  const ahead = peekCost(unit.nextIdx, unit.endState, unit.lastMove, ctx.lookahead.depth, ctx);
  return aheadScore(ahead);
}

/** One committed unit of the walk: its segment(s), resulting state, and next index. */
interface WalkStep {
  segments: SolveSegment[];
  endState: CubeState;
  lastMove: Move | null;
  nextIdx: number;
}

/**
 * Commits the next unit starting at core-step index `i`, in priority order:
 * force region alternatives (deterministic carve-out) -> a connected span of
 * compete region alternatives (interval DP) -> a plain Step (with lookahead and
 * checkpoint-extra splicing). Returns `null` if the unit cannot be solved.
 */
function walkOne(i: number, state: CubeState, prevMove: Move | null, ctx: RunCtx): WalkStep | null {
  // 1. Force blocks starting at i (replacements always; boundary extras if their
  //    trigger passes). The cheapest that actually produces a result wins. If a
  //    force block is active here and NONE produce a result, that is an error, not
  //    a fallback — see the throw below.
  const forceHere = ctx.regionAlts.filter((a) =>
    a.mode !== "compete" && a.fromIdx === i &&
    (a.boundary ? a.boundary.test(state, { prevMove }) : true)
  );
  if (forceHere.length > 0) {
    let best:
      | { alt: RegionAlt; cand: Cand; score: number; alts: { strategyId: string; cost: number }[] }
      | null = null;
    for (const alt of forceHere) {
      const chosen = chooseRegionCand(alt, state, prevMove, ctx);
      if (!chosen) continue;
      if (!best || chosen.score < best.score) {
        best = {
          alt,
          cand: chosen.cand,
          score: chosen.score,
          alts: chosen.cands.map((c) => ({ strategyId: c.strategyId, cost: c.cost })),
        };
      }
    }
    if (best) {
      return {
        segments: [toSegment(best.alt.id, best.alt.kind, best.cand, best.alts)],
        endState: best.cand.endState,
        lastMove: best.cand.lastMove,
        nextIdx: best.alt.toIdx + 1,
      };
    }
    // Nothing answered. A `prefer` unit's promise is exactly this fallback: solve the
    // region normally. A `force` unit's is the opposite.
    const forced = forceHere.filter((a) => a.mode === "force");
    if (forced.length > 0) {
      // Every active force block failed to produce a candidate. Falling through to
      // the region's normal solving would defeat the entire point of `force`: the
      // mode exists for the curriculum case (see /DESIGN.md "Replacements" — `ZBLL`
      // -> `OCLL+PLL` for someone who does not know full ZBLL), so quietly solving
      // the region with the very Step the caller excluded hands them a solution they
      // cannot execute, and reports success.
      //
      // It also hides data defects. Two shipped this way: `ocllPll` could not solve
      // one OCLL class and `collEpll` could not solve a Z-perm last layer, and
      // because both fell through to the core `zbll` step every solve still verified
      // — nothing surfaced until the case tables were audited directly.
      throw new SettingsError(
        `force-mode ${forced.length > 1 ? "units" : forced[0].kind} ` +
          `${forced.map((a) => JSON.stringify(a.id)).join(", ")} ` +
          `produced no solution for the state at step ${JSON.stringify(ctx.def.steps[i].id)}. ` +
          `A forced unit replaces its region outright, so there is no fallback: either its case ` +
          `table does not cover this state (a data gap), or it should be enabled in "compete" ` +
          `or "prefer" mode.`,
      );
    }
  }

  // 2. Connected span of enabled compete region alternatives overlapping i.
  const competeAlts = ctx.regionAlts.filter((a) => a.mode === "compete" && a.fromIdx >= i);
  let spanEnd = i;
  const inSpan: RegionAlt[] = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of competeAlts) {
      if (inSpan.includes(a)) continue;
      if (a.fromIdx <= spanEnd) { // overlaps the span so far
        // boundary extras: gate by trigger at the span-start state (approximation)
        if (a.boundary && !a.boundary.test(state, { prevMove })) continue;
        inSpan.push(a);
        spanEnd = Math.max(spanEnd, a.toIdx);
        grew = true;
      }
    }
  }
  if (inSpan.length > 0) {
    const dp = solveSpanDP(i, spanEnd, state, prevMove, ctx, inSpan);
    if (dp) {
      return {
        segments: dp.segments,
        endState: dp.endState,
        lastMove: dp.lastMove,
        nextIdx: spanEnd + 1,
      };
    }
    // DP failed — fall through to a plain step.
  }

  // 3. Plain Step at i, with lookahead.
  const cand = chooseStepCand(i, state, prevMove, ctx);
  if (!cand) return null;
  const step = ctx.def.steps[i];
  const spliced = spliceCheckpointExtras(i, cand, prevMove, ctx);
  if (spliced) return spliced;
  return {
    segments: [toSegment(step.id, "step", cand, undefined)],
    endState: cand.endState,
    lastMove: cand.lastMove,
    nextIdx: i + 1,
  };
}

/** Cost of solving plain steps `[fromIdx, toIdx]` from `start` (baseline finish). */
function regionTailCost(
  fromIdx: number,
  toIdx: number,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
): number | null {
  let cost = 0;
  let state = start;
  let prev = prevMove;
  for (let j = fromIdx; j <= toIdx; j++) {
    const c = chooseStepCand(j, state, prev, ctx);
    if (!c) return null;
    cost += c.cost;
    state = c.endState;
    prev = c.lastMove;
  }
  return cost;
}

/**
 * A checkpoint-triggered extra splices its own continuation *into the middle of*
 * the chosen step's algorithm, consuming the rest of its region. For each enabled
 * checkpoint extra whose region starts at `i`, this collects every candidate
 * splice point in `cand` — at a variant's named `checkpoints` entry when the
 * trigger has a `label`, or (no label) at EVERY move prefix where the extra's
 * first phase recognizes a case — and races them against the normal finish of the
 * region (`cand` + the plain steps after it) by cost. Returns the cheapest spliced
 * {@link WalkStep}, or `null` when the normal finish is at least as cheap (or no
 * splice recognizes) — in which case the caller proceeds with `cand` as usual.
 */
function spliceCheckpointExtras(
  i: number,
  cand: Cand,
  prevMove: Move | null,
  ctx: RunCtx,
): WalkStep | null {
  const extrasHere = ctx.checkpointExtras.filter((e) => e.fromIdx === i);
  if (extrasHere.length === 0) return null;

  let best: { step: WalkStep; cost: number } | null = null;

  for (const extra of extrasHere) {
    // Baseline: the normal finish of the region — this step's run plus the plain
    // steps after it, up to the region end. A splice only wins if it beats this.
    const tail = regionTailCost(i + 1, extra.toIdx, cand.endState, cand.lastMove, ctx);
    const baseline = tail === null ? Infinity : cand.cost + tail;

    for (let p = 0; p < cand.phaseSegs.length; p++) {
      const seg = cand.phaseSegs[p];
      if (seg.kind !== "algorithmic") continue;
      // Candidate split indices within this phase's moves: the named checkpoints
      // for a labeled trigger, otherwise every prefix (auto-scan).
      const indices = extra.label !== undefined
        ? (seg.checkpoints ?? []).filter((cp) => cp.label === extra.label).map((cp) => cp.index)
        : Array.from({ length: seg.moves.length + 1 }, (_, k) => k);

      for (const idx of indices) {
        const prefix = seg.moves.slice(0, idx);
        const stateAtCp = applyMoves(seg.startState, prefix);
        const prefixPrev = prefix.at(-1) ?? cand.phaseSegs[p - 1]?.moves.at(-1) ?? prevMove;
        const cont = regionAltCands(
          {
            id: extra.id,
            kind: "extra",
            fromIdx: extra.fromIdx,
            toIdx: extra.toIdx,
            strategies: extra.strategies,
            mode: "force",
          },
          stateAtCp,
          prefixPrev,
          ctx,
        );
        if (cont.length === 0) continue;
        const chosen = cont[0];
        // moves = phases before this one + this phase's prefix + the extra's continuation.
        const before = cand.phaseSegs.slice(0, p).flatMap((s: PhaseSegment) => s.moves);
        const moves = [...before, ...prefix, ...chosen.moves];
        const cost = costOf(moves, prevMove, ctx.costModel);
        // Fire when the splice is at least as cheap as the normal finish (a tie is
        // a valid win for the variation); among splices, the cheapest-first wins.
        if (cost > baseline || (best && cost >= best.cost)) continue;
        // Keep the split phase's kept prefix as its own segment so the phase
        // breakdown still sums to the whole (it is the extra's "setup" — e.g. the
        // moves that bring the last pair on top before WV/SV inserts it).
        const prefixSeg: PhaseSegment[] = prefix.length === 0 ? [] : [{
          phaseId: seg.phaseId,
          kind: "algorithmic",
          moves: prefix,
          cost: costOf(prefix, cand.phaseSegs[p - 1]?.moves.at(-1) ?? prevMove, ctx.costModel),
          startState: seg.startState,
          endState: stateAtCp,
        }];
        const seg2: SolveSegment = {
          unitId: extra.id,
          kind: "extra",
          strategyId: chosen.strategyId,
          moves,
          cost,
          phases: [...cand.phaseSegs.slice(0, p), ...prefixSeg, ...chosen.phaseSegs],
        };
        best = {
          step: {
            segments: [seg2],
            endState: chosen.endState,
            lastMove: chosen.lastMove,
            nextIdx: extra.toIdx + 1,
          },
          cost,
        };
      }
    }
  }
  return best?.step ?? null;
}
