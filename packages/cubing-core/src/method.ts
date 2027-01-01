// Method: the composition of Steps into a solvable method, plus the solver
// pipeline runner. See /DESIGN.md ("Step -> Strategy -> Phase", "Replacements",
// "Extras", "Color neutrality", "Solver settings", "Solver API shape").
//
// A `Method` is a base class: real methods (APB, CFOP, ...) construct one with
// their step list, replacements, and extras. The runner walks the step list
// greedily, one Step at a time, racing each Step's strategies by (lookahead-adjusted)
// cost and keeping the cheapest, threading cube state and `prevMove` continuously
// across the solve. A Replacement or Extra is a run of Steps of its own standing in
// for a region of the core ones, and its Steps are walked the same way.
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
  segmentCost,
  type Step,
  type Strategy,
} from "./step.ts";

// --- Method definition types ---

/**
 * How an enabled Replacement or Extra is used.
 *
 * - `"compete"` — used where it comes up and the whole solve comes out cheaper with it.
 * - `"force"` — used wherever it comes up, dearer or not: what a solver *does* (only
 *   two-look OLL, say, or an XXcross whenever there is one).
 *
 * What happens when a forced unit comes up empty is the unit's, not the caller's: see
 * {@link Replacement.fallback}.
 *
 * - `"prefer"` — **deprecated**, the same as `"force"`. It used to be a `force` that falls
 *   back to the region's normal solving when the unit finds nothing, and that is now decided
 *   by the unit: a unit that searches falls back, one that only looks algs up does not.
 */
export type UnitMode = "compete" | "force" | "prefer";

/** `"prefer"` is an alias of `"force"`. */
const normMode = (m: UnitMode): "compete" | "force" => m === "compete" ? "compete" : "force";

/** Whether any of `steps` searches, which makes a forced unit fall back by default. */
const searches = (steps: Step[]) =>
  steps.some((s) => s.strategies.some((st) => st.phases.some((p) => p.kind === "search")));

/** A region of the core-step sequence, `[fromStepId, toStepId]` inclusive. */
export type Region = [fromStepId: string, toStepId: string];

/**
 * One way of carrying out a {@link Replacement} or {@link Extra} that offers several: its own
 * list of Steps, under an id the caller picks by ({@link UnitOptions.variant}). The variants
 * may differ in how many Steps they have, which a technique's versions of one Step cannot:
 * an edge-oriented last layer is one ZBLL, or OCLL then PLL.
 */
export interface UnitVariant {
  /** Identifier-safe key, e.g. `ocllPll`. */
  id: string;
  /** Human-facing display label (e.g. `"OCLL + PLL"`). */
  label?: string;
  /** The Steps solved in the region's place under this variant. */
  steps: Step[];
  /** Overrides the unit's own {@link Replacement.fallback} under this variant. */
  fallback?: boolean;
}

/**
 * The `steps` and `variants` of a unit that offers several, the first being the default,
 * ready to spread into its definition: `{ id, region, mode, ...unitVariants([a, b]) }`.
 */
export function unitVariants(
  variants: [UnitVariant, ...UnitVariant[]],
): { steps: Step[]; variants: UnitVariant[] } {
  return { steps: variants[0].steps, variants };
}

/**
 * Steps of its own that stand in for a contiguous range of the method's core steps (its
 * `region`): raced against the region's normal solving, or replacing it outright, by
 * {@link UnitMode}. See /DESIGN.md "Replacements".
 *
 * Its Steps are ordinary Steps, solved one after another exactly as core Steps are: each
 * races its own strategies, takes its own settings (`UnitOptions.stepOptions`), looks
 * ahead to the next under the same lookahead scope, and comes back as its own
 * {@link SolveSegment}. The last one must leave what the region's last core Step would
 * have. Defined against core steps only; no nesting.
 */
export interface Replacement {
  id: string;
  label?: string;
  /** Inclusive core-step region this replaces. Single-step region = `[x, x]`. */
  region: Region;
  /** The Steps solved in the region's place, in order: at least one, ids distinct. */
  steps: Step[];
  /**
   * The ways of doing this unit the caller may pick between, the default first and holding
   * the same `steps` as the unit (use {@link unitVariants}). The caller picks one with
   * {@link UnitOptions.variant}, before the solve; they are not raced against each other.
   */
  variants?: UnitVariant[];
  /**
   * Author default, always caller-overridable via settings. See {@link UnitMode}.
   */
  mode: UnitMode;
  /**
   * When forced and it finds nothing, whether the region is solved normally instead (true) or
   * that is a {@link SettingsError} (false). Defaults to whether any of its Steps searches.
   *
   * A search that finds nothing within its caps is an ordinary outcome, and the normal route
   * is what anyone wants then: an XXcross when there is one, the cross and pairs otherwise. An
   * alg table that has no alg is a data gap, and falling back would hand a solver who knows
   * only OCLL + PLL a ZBLL: so it throws, which is how gaps in two shipped sets surfaced. Set
   * it to `false` on a unit that searches but whose fallback the solver cannot execute either:
   * ZZ-C built as blocks searches its F2L-1, but falling back would end on a ZBLL that a ZZ-C
   * solver does not know.
   */
  fallback?: boolean;
  /**
   * Techniques this Replacement switches when enabled, by key (see
   * {@link MethodDefinition.techniques}): ZZ's EOLine replaces only EOCross but sets
   * `{ f2l: "blocks" }`, so every F2L step downstream, core or in another unit, is built as
   * blocks. A `force` setter always sets it, and a `compete` one is raced both ways; see
   * {@link Technique}.
   */
  sets?: Record<string, string>;
}

/**
 * A way of doing some step that a method offers more than one way of, such as ZZ's F2L by
 * pair inserts or by block building. The method declares it under a key, and each step it
 * affects is listed once per value, as Steps sharing an id and carrying
 * `technique: { key, value }` (see {@link techniqueSteps}). Before solving, the solver keeps
 * each such step's version for the active value: the default, unless the caller chooses
 * another (`SolverSettings.techniques`, for a `choosable` technique) or an enabled Replacement
 * `sets` it. So it is decided by the settings and nothing else, never by the cube.
 *
 * A technique has to be known before the solve starts, so a setter cannot race inside the walk
 * like other units. A `force` setter sets it outright. A `compete` setter is raced as a whole
 * solve: once with it off and once with it forced, keeping the cheaper. It is a
 * {@link SettingsError} for two enabled setters to disagree, and for a step to lack a version
 * for some value of its key.
 */
export interface Technique {
  label?: string;
  /** The ways the method offers, e.g. `["pairs", "blocks"]`. */
  values: string[];
  /** The one used unless the caller chooses or an enabled Replacement sets another. */
  default: string;
  /**
   * Whether the caller may choose it directly, in `SolverSettings.techniques`. Default false:
   * a technique that follows from another option (ZZ's F2L by blocks after an EOLine) is set
   * by that option alone. A caller's choice and a Replacement that `sets` another value is a
   * {@link SettingsError}.
   */
  choosable?: boolean;
}

/**
 * One Step per value of technique `key`, under one `id` and `label`, ready to spread into a
 * step list: `techniqueSteps("f2l", "zzF2l", "ZZ F2L", { pairs, blocks })`.
 *
 * A value may map to a list of versions already split by another technique, for a step two
 * techniques shape: `techniqueSteps("ocls", id, label, { front: techniqueSteps("f2l", ...),
 * ... })` tags each with both keys.
 */
export function techniqueSteps(
  key: string,
  id: string,
  label: string | undefined,
  by: Record<string, Step | Step[]>,
): Step[] {
  return Object.entries(by).flatMap(([value, steps]) =>
    (Array.isArray(steps) ? steps : [steps]).map((step) => ({
      ...step,
      id,
      ...(label ?? step.label) !== undefined ? { label: label ?? step.label } : {},
      technique: { ...step.technique, [key]: value },
    }))
  );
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
  /**
   * Where an unlabeled trigger may split the step (default `"move"`):
   *
   * - `"move"` — after any move of the step's alg. For a shortcut that is *part of* an insert:
   *   Winter/Summer Variation takes over once the insert has brought the pair on top.
   * - `"phase"` — only where one of the step's phases starts or ends, so the case has to come up
   *   on its own: the state the solver is handed between two inserts, never one an insert passes
   *   through on its way. For a situational shortcut such as BLE, which a solver uses when the
   *   last slot is half done, not as a way of finishing an insert they had already started.
   */
  at?: "move" | "phase";
}

/** What gates an {@link Extra}: a test at its region's start, or a split point mid-alg. */
export type ExtraTrigger = BoundaryTrigger | CheckpointTrigger;

/**
 * A Replacement with one addition — a `trigger` gating whether it is even a
 * candidate for this solve. Same region/steps/mode/settings shape and the same
 * opt-in-only default. See /DESIGN.md "Extras".
 *
 * A checkpoint Extra's Steps continue from the split point in the interrupted Step's alg
 * to the end of the region; "recognizes a case there" means they can be solved from it.
 */
export interface Extra {
  id: string;
  label?: string;
  region: Region;
  /** The Steps solved in place of (the rest of) the region, in order. See {@link Replacement}. */
  steps: Step[];
  /** As {@link Replacement.variants}. */
  variants?: UnitVariant[];
  /** Author default, always caller-overridable via settings. See {@link UnitMode}. */
  mode: UnitMode;
  /** As {@link Replacement.fallback}. A trigger that does not fire is never a failure. */
  fallback?: boolean;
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
  /** Techniques the method offers, by key. See {@link Technique}. */
  techniques?: Record<string, Technique>;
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
   * Restrict to specific adjacent id pairs: two Step ids — core Steps, or two Steps in
   * a row inside one Replacement or Extra — or two algorithmic-phase ids within one
   * Strategy. A unit's last Step looks past its region when the region's last core Step
   * and the one after it are a pair. Omit = every adjacent pair.
   */
  scope?: [fromId: string, toId: string][];
}

/** Per-unit (Replacement or Extra) opt-in. `enabled` always defaults to `false`. */
export interface UnitOptions {
  enabled?: boolean;
  /** Overrides the unit's own {@link UnitMode}. */
  mode?: UnitMode;
  /** Which of the unit's {@link Replacement.variants} to use, by id. Defaults to the first. */
  variant?: string;
  /**
   * Options for the unit's own Steps, keyed by their ids — the same shape as
   * {@link SolverSettings.stepOptions}, which keys core Steps only. A unit Step may share
   * an id with a core Step (`pll` in OCLL + PLL, say); they are configured apart.
   */
  stepOptions?: Record<string, StepOptions>;
  /**
   * Per-search-phase depth cap (STM), keyed by phase id — the same knob as
   * {@link StepOptions.searchMaxDepth}, for every one of the unit's Steps (a Step's own
   * `stepOptions` entry wins for that Step). Lowering it is
   * the deterministic way to make a search give up sooner: one that finds nothing
   * within the cap produces no candidate, and the next {@link Strategy.tier} (or, for a
   * forced unit that falls back, the region's normal solving) takes over.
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
  /**
   * Chooses between whole solves instead of step by step: every phase's alternatives are
   * carried on side by side, in every orientation of `colorNeutrality`, and the cheapest
   * finished solve is kept. This is how many of them are carried. The more there are, the
   * shorter the solve and the longer it takes. Never dearer than without it. Checkpoint
   * {@link Extra}s are not carried. Off by default.
   */
  beamWidth?: number;
  /**
   * The value of each `choosable` technique the method declares, by key, e.g.
   * `{ cpls: "left" }`. Unset keys keep the method's default.
   */
  techniques?: Record<string, string>;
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
 * Thrown when settings are structurally invalid (e.g. two enabled `force` units with
 * overlapping regions, an unknown step id), or when a `force`-mode unit that does not
 * {@link Replacement.fallback | fall back} cannot solve the state it was forced onto. One
 * that falls back (a search finding nothing within its caps) is not an error: its region is
 * solved normally.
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

/**
 * One committed Step of a solve, with the strategy chosen and alternatives seen. A
 * Replacement or Extra contributes one segment per Step of its own, each with its
 * `unitId`.
 */
export interface SolveSegment {
  /** The core Step's id, or the id of the Replacement or Extra this Step belongs to. */
  unitId: string;
  /**
   * The Step's id: equal to `unitId` for a core Step, the unit's own Step's id otherwise.
   * A checkpoint Extra's first segment is the interrupted core Step, cut at the split.
   */
  stepId: string;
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
const BEAM_POOL = 30; // cap on a search phase's candidates when whole solves are compared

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

/**
 * An enabled Replacement or Extra as an index range of the core steps, with its own Steps
 * and their resolved options.
 */
interface RegionAlt {
  id: string;
  kind: "replacement" | "extra";
  fromIdx: number;
  toIdx: number;
  steps: Step[];
  mode: "compete" | "force";
  /** Forced and finding nothing: solve the region normally (true), or throw. */
  fallback: boolean;
  boundary?: BoundaryTrigger;
  /** Options for one of the unit's Steps: its `stepOptions` entry over the unit's own caps. */
  resolveStep: (stepId: string) => StepOptions;
}

/** An enabled checkpoint-triggered Extra. */
interface CheckpointExtra extends RegionAlt {
  /** Named checkpoint to splice at; when absent, auto-scan the splits `at` allows. */
  label?: string;
  at: "move" | "phase";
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

/** A search phase with the solve's own depth cap and time budget for it, if it has any. */
function withOverrides(
  phase: Phase,
  { searchMaxDepth, searchTimeBudgetMs }: Pick<
    StepOptions,
    "searchMaxDepth" | "searchTimeBudgetMs"
  >,
): Phase {
  const maxDepth = searchMaxDepth?.[phase.id];
  const timeBudgetMs = searchTimeBudgetMs?.[phase.id];
  if (phase.kind !== "search" || (maxDepth === undefined && timeBudgetMs === undefined)) {
    return phase;
  }
  return {
    ...phase,
    ...(maxDepth !== undefined ? { maxDepth } : {}),
    ...(timeBudgetMs !== undefined ? { timeBudgetMs } : {}),
  };
}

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
    const phase = withOverrides(phase0, {
      searchMaxDepth: phaseMaxDepth,
      searchTimeBudgetMs: phaseTimeBudgetMs,
    });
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

/** The enabled strategies of a Step, honoring `forceStrategy`/`enabledStrategies`. */
function enabledStrategies(step: Step, opts: StepOptions): Strategy[] {
  const { strategies } = step;
  if (opts.forceStrategy) return strategies.filter((s) => s.id === opts.forceStrategy);
  if (opts.enabledStrategies) {
    return strategies.filter((s) => opts.enabledStrategies!.includes(s.id));
  }
  return strategies.filter((s) => s.enabledByDefault ?? true);
}

/** Candidate runs for a plain Step: the union over its enabled strategies' pools. */
function stepCands(
  step: Step,
  opts: StepOptions,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
  branchTailVariants: boolean,
): Cand[] {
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
 * Whether the boundary out of `alt`'s region is under lookahead: the scope pairs the
 * region's last *core* Step with the Step after it. A region occupies its Steps, so the
 * boundary is the same one whatever covers it — plain Steps, this unit, or another.
 */
function regionExitLookahead(alt: RegionAlt, ctx: RunCtx): boolean {
  const after = ctx.def.steps[alt.toIdx + 1];
  return ctx.lookahead.depth > 0 && after !== undefined &&
    ctx.scopeHas(ctx.def.steps[alt.toIdx].id, after.id);
}

/** A unit's Steps solved in order: what it commits, and what it was chosen on. */
interface UnitRun {
  segments: SolveSegment[];
  cost: number;
  endState: CubeState;
  lastMove: Move | null;
  /** `cost` plus the lookahead past the region, when that boundary is in scope. */
  score: number;
}

/**
 * Solves a unit's Steps one after another, each exactly as the walk solves a core Step:
 * its strategies raced, the winner chosen on its own cost plus the lookahead into the next
 * Step — the unit's next one, or for its last, the core Step after the region when `exit`.
 * `null` when any of them has no candidate: a unit is used whole or not at all.
 */
function runUnit(
  alt: RegionAlt,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
  exit: boolean,
): UnitRun | null {
  const segments: SolveSegment[] = [];
  let state = start, prev = prevMove, cost = 0, exitAhead = 0;
  for (let k = 0; k < alt.steps.length; k++) {
    const step = alt.steps[k];
    const last = k === alt.steps.length - 1;
    const ahead = last
      ? exit
      : ctx.lookahead.depth > 0 && ctx.scopeHas(step.id, alt.steps[k + 1].id);
    const cands = stepCands(step, alt.resolveStep(step.id), state, prev, ctx, ahead);
    if (cands.length === 0) return null;
    let best = cands[0], bestAhead = 0;
    if (ahead) {
      let bestScore = Infinity;
      for (const c of cands) {
        const peek = aheadScore(
          last
            ? peekCost(alt.toIdx + 1, c.endState, c.lastMove, ctx.lookahead.depth, ctx)
            : peekUnit(alt, k + 1, c.endState, c.lastMove, ctx.lookahead.depth, ctx),
        );
        if (c.cost + peek < bestScore) {
          bestScore = c.cost + peek;
          best = c;
          bestAhead = peek;
        }
      }
    }
    if (last) exitAhead = bestAhead;
    segments.push(toSegment(alt.id, alt.kind, best, cands, step.id));
    cost += best.cost;
    state = best.endState;
    prev = best.lastMove;
  }
  return { segments, cost, endState: state, lastMove: prev, score: cost + exitAhead };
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
 * Peek cost: the minimum achievable cost of solving `depth` consecutive Steps
 * starting at core index `fromIdx`, from `state`. Used by lookahead to compare
 * continuations. Peeks *through* an enabled **compete** region using its plain
 * core Steps: those Steps are a genuine alternative there (the region races core
 * vs replacement in `solveSpanDP`), so estimating with them is accurate — and it
 * keeps merely enabling a compete replacement from perturbing/pessimizing
 * upstream choices like the very first block. Peeks a **force** region through the
 * unit's own Steps, since its plain Steps never run (one that produces nothing and falls
 * back runs them, as the walk does) — all of them, as
 * one level: see {@link peekUnit}. Returns 0 when nothing (more) to peek.
 */
function peekCost(
  fromIdx: number,
  state: CubeState,
  prevMove: Move | null,
  depth: number,
  ctx: RunCtx,
): number {
  if (depth <= 0 || fromIdx >= ctx.def.steps.length) return 0;
  // A forced region replaces its plain Steps, so peek with what will
  // actually run there: the unit's own Steps.
  const carved = ctx.regionAlts.filter((a) =>
    a.fromIdx === fromIdx && a.mode !== "compete" &&
    (a.boundary ? a.boundary.test(state, { prevMove }) : true)
  );
  if (carved.length > 0) {
    let best = Infinity;
    for (const alt of carved) {
      best = Math.min(best, peekUnit(alt, 0, state, prevMove, depth, ctx, true));
    }
    if (best < Infinity) return best;
    // Nothing answered. A unit that falls back leaves its plain Steps (below); one that does
    // not throws when the walk reaches it, so this continuation is a dead end.
    if (carved.some((a) => !a.fallback)) return Infinity;
  }
  const step = ctx.def.steps[fromIdx];
  const cands = stepCands(step, ctx.resolveStep(step.id), state, prevMove, ctx, depth > 1);
  if (cands.length === 0) return Infinity;
  let best = Infinity;
  for (const c of cands) {
    const rest = peekCost(fromIdx + 1, c.endState, c.lastMove, depth - 1, ctx);
    if (rest === Infinity) continue;
    best = Math.min(best, c.cost + rest);
  }
  return best === Infinity ? cands[0].cost : best;
}

/**
 * The peek through a unit's Steps from its `k`th on, then past its region: `depth` levels
 * in all. Infinity when its `k`th Step has no candidate; a dead end further on is
 * {@link DEAD_END}, as for a region peek before units had Steps.
 *
 * `whole`: the peek came from **outside** the unit, and then the whole unit is one level —
 * every one of its Steps is peeked, and `depth - 1` remain past its region. Seen from the
 * method's own step list a unit stands in one place, and counting its Steps instead made
 * a unit's mere shape decide how far the step before it could see: at depth 1, LXS in
 * front of a forced COLL+EPLL weighed COLL alone, and never the EPLL its choice left —
 * measured over 30 APB solves, cost 46.88 -> 51.80. Inside the unit (`whole` false) each
 * Step is a level, as core Steps are.
 */
function peekUnit(
  alt: RegionAlt,
  k: number,
  state: CubeState,
  prevMove: Move | null,
  depth: number,
  ctx: RunCtx,
  whole = false,
): number {
  if (depth <= 0) return 0;
  if (k >= alt.steps.length) {
    return peekCost(alt.toIdx + 1, state, prevMove, whole ? depth - 1 : depth, ctx);
  }
  const step = alt.steps[k];
  const more = whole ? k + 1 < alt.steps.length || depth > 1 : depth > 1;
  const cands = stepCands(step, alt.resolveStep(step.id), state, prevMove, ctx, more);
  let best = Infinity;
  for (const c of cands) {
    const rest = peekUnit(
      alt,
      k + 1,
      c.endState,
      c.lastMove,
      whole ? depth : depth - 1,
      ctx,
      whole,
    );
    best = Math.min(best, c.cost + aheadScore(rest));
  }
  return best;
}

/** A solve up to some step, one of those that {@link solveBeam} carries. */
interface PartialSolve {
  orientation: Move[];
  state: CubeState;
  lastMove: Move | null;
  cost: number;
  segments: SolveSegment[];
}

/** A {@link PartialSolve} and a candidate for its next step, as far as its phases are done. */
interface Branch {
  from: PartialSolve;
  cand: Cand;
  /** Of the whole solve so far. A phase can rank its own candidates by another cost model. */
  cost: number;
}

/** The cheapest of `items`, with only the cheapest of those that have the same key. */
function keepCheapest<Item>(
  items: Item[],
  width: number,
  costFor: (item: Item) => number,
  keyOf: (item: Item) => string,
): Item[] {
  const seen = new Set<string>();
  const kept: Item[] = [];
  for (const item of items.sort((a, b) => costFor(a) - costFor(b))) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(item);
    if (kept.length === width) break;
  }
  return kept;
}

const stateKey = ({ cp, co, ep, eo, cn }: CubeState): string =>
  String.fromCharCode(...cp, ...co, ...ep, ...eo, ...cn);

/** Carries partial solves through one Step, by every strategy of the lowest tier that works. */
function beamStep(
  partials: PartialSolve[],
  step: Step,
  opts: StepOptions,
  ctx: RunCtx,
  width: number,
  toSeg: (cand: Cand) => SolveSegment,
): PartialSolve[] {
  const slack = opts.phaseChaining?.slack ?? DEFAULT_SLACK;
  const byTier = Map.groupBy(enabledStrategies(step, opts), ({ tier = 0 }) => tier);
  const done: Branch[] = [];
  let left = partials;
  for (const [, strategies] of [...byTier].sort(([a], [b]) => a - b)) {
    // Only strategies with as many phases are as far along after each of them, to compare.
    for (const alike of Map.groupBy(strategies, ({ phases }) => phases.length).values()) {
      let branches = alike.flatMap(({ id }) =>
        left.map((from): Branch => ({
          from,
          cand: {
            strategyId: id,
            moves: [],
            cost: 0,
            endState: from.state,
            lastMove: from.lastMove,
            phaseSegs: [],
          },
          cost: from.cost,
        }))
      );
      const phasesOf = new Map(alike.map(({ id, phases }) => [id, phases]));
      for (let i = 0; i < alike[0].phases.length; i++) {
        const next = branches.flatMap(({ from, cand, cost }) => {
          const phase = withOverrides(phasesOf.get(cand.strategyId)![i], opts);
          const pool = phase.kind === "search" ? { searchSlack: slack, max: BEAM_POOL } : {};
          return runPhaseCandidates(phase, cand.endState, phaseCtx(ctx, cand.lastMove), pool)
            .map((seg): Branch => ({
              from,
              cand: {
                strategyId: cand.strategyId,
                moves: [...cand.moves, ...seg.moves],
                cost: cand.cost + seg.cost,
                endState: seg.endState,
                lastMove: seg.moves.at(-1) ?? cand.lastMove,
                phaseSegs: [...cand.phaseSegs, seg],
              },
              cost: cost + segmentCost(seg.moves, cand.lastMove, ctx.costModel),
            }));
        });
        branches = keepCheapest(
          next,
          width,
          ({ cost }) => cost,
          ({ cand }) => cand.strategyId + stateKey(cand.endState),
        );
      }
      done.push(...branches);
    }
    const answered = new Set(done.map(({ from }) => from));
    left = left.filter((from) => !answered.has(from));
    if (left.length === 0) break;
  }
  return done.map(({ from, cand, cost }) => ({
    orientation: from.orientation,
    state: cand.endState,
    lastMove: cand.lastMove,
    cost,
    segments: [...from.segments, toSeg(cand)],
  }));
}

/** The cheapest whole solve that carrying `width` partial ones finds. See `beamWidth`. */
function solveBeam(starts: PartialSolve[], ctx: RunCtx, width: number): PartialSolve | undefined {
  const { steps } = ctx.def;
  const trim = (partials: PartialSolve[]) =>
    keepCheapest(partials, width, ({ cost }) => cost, ({ state }) => stateKey(state));
  const waiting: PartialSolve[][] = steps.map(() => []);
  waiting[0] = starts;
  waiting.push([]);
  const runAlt = (alt: RegionAlt, partials: PartialSolve[]) =>
    alt.steps.reduce(
      (carried, step) =>
        trim(beamStep(
          carried,
          step,
          alt.resolveStep(step.id),
          ctx,
          width,
          (cand) => toSegment(alt.id, alt.kind, cand, undefined, step.id),
        )),
      partials,
    );
  for (const [i, step] of steps.entries()) {
    const here = trim(waiting[i]);
    let plain = here;
    for (const alt of ctx.regionAlts.filter(({ fromIdx }) => fromIdx === i)) {
      const fits = here.filter(({ state, lastMove }) =>
        alt.boundary?.test(state, { prevMove: lastMove }) ?? true
      );
      const carried = runAlt(alt, fits);
      waiting[alt.toIdx + 1].push(...carried);
      if (alt.mode !== "compete" && !(alt.fallback && carried.length === 0)) {
        plain = plain.filter((partial) => !fits.includes(partial));
      }
    }
    waiting[i + 1].push(
      ...beamStep(
        plain,
        step,
        ctx.resolveStep(step.id),
        ctx,
        width,
        (cand) => toSegment(step.id, "step", cand),
      ),
    );
  }
  return trim(waiting[steps.length])[0];
}

/** Picks the cheapest candidate for a plain Step, adjusted by lookahead if in scope. */
function chooseStepCand(
  stepIdx: number,
  start: CubeState,
  prevMove: Move | null,
  ctx: RunCtx,
  /** Receives every candidate the Step raced, the chosen one included. */
  raced?: Cand[],
): Cand | null {
  const step = ctx.def.steps[stepIdx];
  const nextIdx = stepIdx + 1;
  const nextStep = ctx.def.steps[nextIdx];
  // Look ahead into the next step whatever covers it: through a *compete* region's
  // plain Steps (a real alternative there, and peeking them keeps merely enabling a
  // replacement from changing this step's choice), and through a *force* region's own
  // strategies (its plain Steps never run). See `peekCost`.
  const lookaheadActive = ctx.lookahead.depth > 0 && nextStep !== undefined &&
    ctx.scopeHas(step.id, nextStep.id);

  const cands = stepCands(step, ctx.resolveStep(step.id), start, prevMove, ctx, lookaheadActive);
  raced?.push(...cands);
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

/**
 * Turns a committed {@link Cand} into a {@link SolveSegment}: `stepId` defaults to
 * `unitId`, as for a core Step; `alternatives` lists every candidate the Step raced.
 */
function toSegment(
  unitId: string,
  kind: SolveSegment["kind"],
  cand: Cand,
  alternatives?: Cand[],
  stepId = unitId,
): SolveSegment {
  return {
    unitId,
    stepId,
    kind,
    strategyId: cand.strategyId,
    moves: cand.moves,
    cost: cand.cost,
    phases: cand.phaseSegs,
    ...(alternatives
      ? { alternatives: alternatives.map((c) => ({ strategyId: c.strategyId, cost: c.cost })) }
      : {}),
  };
}

/**
 * Weighted-interval DP over a connected span `[fromIdx, toIdx]` of the core-step
 * sequence, covering it with non-overlapping blocks — each a single plain Step
 * or one enabled compete-mode unit's Steps standing in for its entire region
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
      const run = runUnit(alt, base.state, base.lastMove, ctx, regionExitLookahead(alt, ctx));
      if (!run) continue;
      const cell: Cell = {
        cost: base.cost + run.cost,
        state: run.endState,
        lastMove: run.lastMove,
        segments: [...base.segments, ...run.segments],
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
  /**
   * A Replacement that sets a technique changes which version of later steps the solve uses
   * (ZZ's EOLine: F2L by blocks rather than pairs), and that has to be known before the solve
   * starts. So one in `compete` mode cannot race inside the walk like other units: the solve is
   * run once per way it could go — each such setter off, or on and forced — and the cheapest
   * whole solve is kept. Each of those runs races its own compete units as usual (see
   * `solveCompeting`), so enabling the setter never makes a solve dearer.
   *
   * The whole solve, not only the steps the technique changes: those are its searches, which is
   * where the time goes anyway, while the steps after them are table lookups. Comparing only the
   * changed span would cost nearly as much and judge each route by a guess at its last layer.
   */
  private solveRaced(
    scramble: string,
    settings: SolverSettings,
    opts: SolveOptions,
  ): SolveResult {
    const setters = this.competingSetters(settings);
    if (setters.length === 0) return this.solveCompeting(scramble, settings, opts);

    const started = performance.now();
    let best: SolveResult | null = null;
    for (let mask = 0; mask < 1 << setters.length; mask++) {
      const replacements = { ...settings.replacements };
      setters.forEach((id, k) => {
        replacements[id] = mask & (1 << k)
          ? { ...replacements[id], enabled: true, mode: "force" }
          : { ...replacements[id], enabled: false };
      });
      // One shared budget, as in `solveCompeting`: the all-off run goes first, so a budget
      // that runs out still leaves the solve the setters were offered against.
      let rest = opts;
      if (opts.timeBudgetMs !== undefined) {
        const left = opts.timeBudgetMs - (performance.now() - started);
        if (left <= 0 && best) break;
        rest = { ...opts, timeBudgetMs: Math.max(left, 0) };
      }
      const run = this.solveCompeting(scramble, { ...settings, replacements }, rest);
      if (
        !best || (run.solved && !best.solved) ||
        (run.solved === best.solved && run.cost < best.cost - 1e-9)
      ) best = run;
    }
    return best!;
  }

  /** Ids of the enabled `compete`-mode Replacements that set a technique. */
  private competingSetters(settings: SolverSettings): string[] {
    const rec = this.definition.recommendedSettings?.replacements ?? {};
    return (this.definition.replacements ?? []).filter((r) => {
      if (!r.sets) return false;
      const o: UnitOptions = { ...rec[r.id], ...settings.replacements?.[r.id] };
      return o.enabled === true && (o.mode ?? r.mode) === "compete";
    }).map((r) => r.id);
  }

  private solveCompeting(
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

  /**
   * The technique in effect for each key under `settings`: the method's default, or what an
   * enabled `force` Replacement sets. A `compete` setter is left out: a solve tries it both ways
   * and keeps the cheaper, so which one applies is known only from the result. Throws
   * {@link SettingsError} as a solve would.
   */
  techniques(settings: SolverSettings = {}): Record<string, string> {
    return resolveTechniques(this.definition, settings).active;
  }

  private buildCtx(settings: SolverSettings, opts: SolveOptions): RunCtx {
    const def = resolveTechniques(this.definition, settings).def;
    const rec = def.recommendedSettings ?? {};
    const stepIndex = new Map(def.steps.map((s, i) => [s.id, i]));

    // Effective per-Step options: caller overrides Method-recommended.
    const resolveStep = (stepId: string): StepOptions => ({
      ...rec.stepOptions?.[stepId],
      ...settings.stepOptions?.[stepId],
    });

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

    // A unit's own Steps: each one's `stepOptions` entry, recommended then caller's, over
    // the unit-wide search caps.
    const unitBase = (id: string, kind: "replacements" | "extras", u: Replacement | Extra) => {
      if (u.steps.length === 0) {
        throw new SettingsError(`${kind.slice(0, -1)} ${JSON.stringify(id)} has no steps`);
      }
      const ids = u.steps.map((s) => s.id);
      const dup = ids.find((s, i) => ids.indexOf(s) !== i);
      if (dup !== undefined) {
        throw new SettingsError(
          `${kind.slice(0, -1)} ${JSON.stringify(id)} has two steps with id ${JSON.stringify(dup)}`,
        );
      }
      const o = optFor(id, kind);
      const [fromIdx, toIdx] = region(u.region);
      const resolve = (stepId: string): StepOptions => {
        const own = {
          ...rec[kind]?.[id]?.stepOptions?.[stepId],
          ...settings[kind]?.[id]?.stepOptions?.[stepId],
        };
        return {
          ...own,
          searchMaxDepth: { ...o.searchMaxDepth, ...own.searchMaxDepth },
          searchTimeBudgetMs: { ...o.searchTimeBudgetMs, ...own.searchTimeBudgetMs },
        };
      };
      return { o, fromIdx, toIdx, resolveStep: resolve };
    };

    const regionAlts: RegionAlt[] = [];
    for (const r of def.replacements ?? []) {
      if (!optFor(r.id, "replacements").enabled) continue;
      const { o, fromIdx, toIdx, resolveStep } = unitBase(r.id, "replacements", r);
      regionAlts.push({
        id: r.id,
        kind: "replacement",
        fromIdx,
        toIdx,
        steps: r.steps,
        mode: normMode(o.mode ?? r.mode),
        fallback: r.fallback ?? searches(r.steps),
        resolveStep,
      });
    }
    const checkpointExtras: CheckpointExtra[] = [];
    for (const e of def.extras ?? []) {
      if (!optFor(e.id, "extras").enabled) continue;
      const { o, fromIdx, toIdx, resolveStep } = unitBase(e.id, "extras", e);
      if (e.trigger.kind === "checkpoint") {
        // A checkpoint extra is situational: it is used only where the step's routes pass
        // through one of its cases, never steered into. `compete` splices where that beats
        // finishing normally; `force` splices wherever a case comes up, dearer or not, and
        // finishes normally where none does — a solver who always does BLE when they get it.
        const mode = normMode(o.mode ?? e.mode);
        checkpointExtras.push({
          id: e.id,
          kind: "extra",
          fromIdx,
          toIdx,
          steps: e.steps,
          mode,
          fallback: true,
          resolveStep,
          at: e.trigger.at ?? "move",
          ...(e.trigger.label !== undefined ? { label: e.trigger.label } : {}),
        });
      } else {
        regionAlts.push({
          id: e.id,
          kind: "extra",
          fromIdx,
          toIdx,
          steps: e.steps,
          mode: normMode(o.mode ?? e.mode),
          fallback: e.fallback ?? searches(e.steps),
          boundary: e.trigger,
          resolveStep,
        });
      }
    }

    // Settings validation: two enabled force-mode *Replacements* whose regions
    // overlap are a hard conflict (see /DESIGN.md "Overlapping regions").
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
    const byStep = this.solveByStep(scramble, settings, opts);
    if (!settings.beamWidth) return byStep;
    const ctx = this.buildCtx(settings, opts);
    const moves = parseAlg(scramble);
    const neutrality = settings.colorNeutrality ??
      this.definition.recommendedSettings?.colorNeutrality;
    const starts = resolveOrientations(neutrality).map((orientation): PartialSolve => ({
      orientation,
      state: applyMoves(solvedCube(), [...invert(orientation), ...moves, ...orientation]),
      lastMove: null,
      cost: 0,
      segments: [],
    }));
    const best = solveBeam(starts, ctx, settings.beamWidth);
    if (!best || !isSolved(best.state)) return byStep;
    const priced = byStep.segments.reduce((cost, { moves }, i) => {
      const before = byStep.segments.slice(0, i).flatMap((segment) => segment.moves).at(-1);
      return cost + segmentCost(moves, before ?? null, ctx.costModel);
    }, 0);
    if (byStep.solved && priced <= best.cost) return byStep;
    return this.assemble(scramble, best.orientation, best.segments, best.state, true);
  }

  private solveByStep(
    scramble: string,
    settings: SolverSettings,
    opts: SolveOptions,
  ): SolveResult {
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
    let best: { alt: RegionAlt; run: UnitRun } | null = null;
    for (const alt of forceHere) {
      const run = runUnit(alt, state, prevMove, ctx, regionExitLookahead(alt, ctx));
      if (run && (!best || run.score < best.run.score)) best = { alt, run };
    }
    if (best) {
      return {
        segments: best.run.segments,
        endState: best.run.endState,
        lastMove: best.run.lastMove,
        nextIdx: best.alt.toIdx + 1,
      };
    }
    // Nothing answered. A unit that falls back (a search that found nothing within its caps)
    // solves the region normally. One that does not is an error.
    const forced = forceHere.filter((a) => !a.fallback);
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
          `mode.`,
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
  const raced: Cand[] = [];
  const cand = chooseStepCand(i, state, prevMove, ctx, raced);
  if (!cand) return null;
  const step = ctx.def.steps[i];
  const spliced = spliceCheckpointExtras(i, cand, raced, prevMove, ctx);
  if (spliced) return spliced;
  return {
    segments: [toSegment(step.id, "step", cand)],
    endState: cand.endState,
    lastMove: cand.lastMove,
    nextIdx: i + 1,
  };
}

/**
 * Cost of finishing steps `[fromIdx, toIdx]` from `start` the normal way: the baseline a
 * checkpoint splice must beat. "Normal" is what the walk would do, so an enabled `force`
 * unit inside the span stands in for its region, as it would in the solve: a ZZ-OP
 * solver's normal finish is OCLL + PLL, not the core ZBLL they do not know. Otherwise each core
 * Step is solved plainly.
 */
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
  for (let j = fromIdx; j <= toIdx;) {
    const forced = ctx.regionAlts.filter((a) =>
      a.mode !== "compete" && a.fromIdx === j && a.toIdx <= toIdx &&
      (a.boundary ? a.boundary.test(state, { prevMove: prev }) : true)
    );
    let best: UnitRun | null = null;
    let next = j + 1;
    for (const alt of forced) {
      const run = runUnit(alt, state, prev, ctx, false);
      if (run && (!best || run.cost < best.cost)) (best = run), (next = alt.toIdx + 1);
    }
    if (best) {
      cost += best.cost;
      state = best.endState;
      prev = best.lastMove;
      j = next;
      continue;
    }
    if (forced.some((a) => !a.fallback)) return null;
    const c = chooseStepCand(j, state, prev, ctx);
    if (!c) return null;
    cost += c.cost;
    state = c.endState;
    prev = c.lastMove;
    j++;
  }
  return cost;
}

/**
 * A checkpoint-triggered extra splices its own continuation *into the middle of*
 * the chosen step's algorithm, consuming the rest of its region. For each enabled
 * checkpoint extra whose region starts at `i`, this collects every candidate
 * splice point in every candidate the step raced (`raced`, the chosen `cand` first) — at a
 * variant's named `checkpoints` entry when the trigger has a `label`, or (no label) wherever
 * the trigger's `at` allows and the extra recognizes a case: after every move, or only between
 * phases — and races them against the normal finish of the region (`cand` + the steps after it)
 * by cost. A `force` extra skips the race: whatever splice it finds is taken.
 *
 * Every candidate, not only the chosen one: a candidate the step would not pick on its own may
 * pass through a state the extra takes, and its prefix plus the extra is a route like any other —
 * one of the F2L race's 25 pair orders that leaves a half-done slot for last, say. Returns the cheapest spliced
 * {@link WalkStep} (a forced extra's first), or `null` when the normal finish is at least as
 * cheap (or no splice recognizes) — in which case the caller proceeds with `cand` as usual.
 */
function spliceCheckpointExtras(
  i: number,
  cand: Cand,
  raced: Cand[],
  prevMove: Move | null,
  ctx: RunCtx,
): WalkStep | null {
  const extrasHere = ctx.checkpointExtras.filter((e) => e.fromIdx === i);
  if (extrasHere.length === 0) return null;

  // A forced extra's splice wins whenever there is one, dearer than the normal finish or not;
  // a competing extra's only where it is no dearer. So the two are kept apart.
  let best: { step: WalkStep; cost: number } | null = null;
  let bestForced: { step: WalkStep; cost: number } | null = null;

  for (const extra of extrasHere) {
    const forced = extra.mode === "force";
    // Baseline: the normal finish of the region — this step's run plus the plain
    // steps after it, up to the region end. A splice only wins if it beats this.
    const tail = forced
      ? null
      : regionTailCost(i + 1, extra.toIdx, cand.endState, cand.lastMove, ctx);
    const baseline = tail === null ? Infinity : cand.cost + tail;

    for (const route of [cand, ...raced.filter((c) => c !== cand)]) {
      for (let p = 0; p < route.phaseSegs.length; p++) {
        const seg = route.phaseSegs[p];
        const last = p === route.phaseSegs.length - 1;
        // Candidate split indices within this phase's moves: the named checkpoints for a
        // labeled trigger; at `"phase"`, the phase's start (and the step's end), whatever kind
        // of phase it is; otherwise every prefix of an alg (auto-scan).
        let indices: number[];
        if (extra.label !== undefined) {
          if (seg.kind !== "algorithmic") continue;
          indices = (seg.checkpoints ?? []).filter((cp) => cp.label === extra.label)
            .map((cp) => cp.index);
        } else if (extra.at === "phase") {
          indices = last ? [0, seg.moves.length] : [0];
        } else {
          if (seg.kind !== "algorithmic") continue;
          indices = Array.from({ length: seg.moves.length + 1 }, (_, k) => k);
        }

        for (const idx of indices) {
          const prefix = seg.moves.slice(0, idx);
          const stateAtCp = applyMoves(seg.startState, prefix);
          const prefixPrev = prefix.at(-1) ?? route.phaseSegs[p - 1]?.moves.at(-1) ?? prevMove;
          const run = runUnit(extra, stateAtCp, prefixPrev, ctx, false);
          if (!run) continue;
          // At the end of the step (its whole run kept) the extra follows a finished step, which
          // is a real route only if the extra does something there: one whose first Step's goal
          // is already met would "fire" with no moves, a normal finish under the extra's name
          // (WV/SV on an OLL skip).
          const atEnd = last && idx === seg.moves.length;
          if (atEnd && (run.segments[0]?.moves.length ?? 0) === 0) continue;
          // The interrupted Step up to the split: its phases before this one, plus this
          // phase's prefix. Then the extra's own Steps.
          const before = route.phaseSegs.slice(0, p).flatMap((s: PhaseSegment) => s.moves);
          const cutMoves = [...before, ...prefix];
          const cutCost = costOf(cutMoves, prevMove, ctx.costModel);
          const cost = cutCost + run.cost;
          // Fire when the splice is at least as cheap as the normal finish (a tie is
          // a valid win for the variation), or at any cost when forced; among splices, the
          // cheapest-first wins.
          const held = forced ? bestForced : best;
          if ((!forced && cost > baseline) || (held && cost >= held.cost)) continue;
          // The split phase's kept prefix stays its own phase, so the cut Step's phases still
          // sum to its moves (it is the extra's "setup" — e.g. the moves that bring the last
          // pair on top before WV/SV inserts it).
          const prefixSeg: PhaseSegment[] = prefix.length === 0 ? [] : [{
            phaseId: seg.phaseId,
            kind: seg.kind,
            moves: prefix,
            cost: costOf(prefix, route.phaseSegs[p - 1]?.moves.at(-1) ?? prevMove, ctx.costModel),
            startState: seg.startState,
            endState: stateAtCp,
          }];
          const cutSeg: SolveSegment[] = cutMoves.length === 0 ? [] : [{
            unitId: extra.id,
            stepId: ctx.def.steps[i].id,
            kind: "extra",
            strategyId: route.strategyId,
            moves: cutMoves,
            cost: cutCost,
            phases: [...route.phaseSegs.slice(0, p), ...prefixSeg],
          }];
          const found = {
            step: {
              segments: [...cutSeg, ...run.segments],
              endState: run.endState,
              lastMove: run.lastMove,
              nextIdx: extra.toIdx + 1,
            },
            cost,
          };
          if (forced) bestForced = found;
          else best = found;
        }
      }
    }
  }
  return bestForced?.step ?? best?.step ?? null;
}

/**
 * Replaces the Steps of every unit that offers {@link Replacement.variants} with those of the
 * variant the settings pick. What is returned has one list of Steps per unit, so nothing
 * downstream knows variants exist. Checked for units that are off too, as techniques are.
 */
function resolveVariants(def: MethodDefinition, settings: SolverSettings): MethodDefinition {
  const q = JSON.stringify;
  const pick = <U extends Replacement | Extra>(kind: "replacements" | "extras", u: U): U => {
    const name = `${kind.slice(0, -1)} ${q(u.id)}`;
    const wanted = settings[kind]?.[u.id]?.variant ??
      def.recommendedSettings?.[kind]?.[u.id]?.variant;
    if (!u.variants) {
      if (wanted !== undefined) {
        throw new SettingsError(`${name} has no variants, but settings pick ${q(wanted)}`);
      }
      return u;
    }
    const ids = u.variants.map((v) => v.id);
    if (ids.length === 0 || new Set(ids).size !== ids.length) {
      throw new SettingsError(`${name} needs variants with distinct ids, and has ${q(ids)}`);
    }
    if (u.variants[0].steps !== u.steps) {
      throw new SettingsError(`${name}: its steps are not those of its first variant`);
    }
    const v = wanted === undefined ? u.variants[0] : u.variants.find((x) => x.id === wanted);
    if (!v) throw new SettingsError(`${name} has no variant ${q(wanted)}; it offers ${q(ids)}`);
    return { ...u, steps: v.steps, fallback: v.fallback ?? u.fallback };
  };
  return {
    ...def,
    ...(def.replacements
      ? { replacements: def.replacements.map((r) => pick("replacements", r)) }
      : {}),
    ...(def.extras ? { extras: def.extras.map((e) => pick("extras", e)) } : {}),
  };
}

/**
 * Works out the active technique per key and keeps, of each step listed once per value, the
 * version for that value: in the core steps and in every Replacement's and Extra's. What is
 * returned has only plain Steps, so nothing downstream knows techniques exist. See
 * {@link Technique} for the rules this enforces.
 */
function resolveTechniques(
  definition: MethodDefinition,
  settings: SolverSettings,
): { def: MethodDefinition; active: Record<string, string> } {
  const def = resolveVariants(definition, settings);
  const declared = def.techniques ?? {};
  const q = JSON.stringify;
  const active: Record<string, string> = {};
  for (const [key, t] of Object.entries(declared)) {
    if (!t.values.includes(t.default)) {
      throw new SettingsError(
        `technique ${q(key)} defaults to ${q(t.default)}, not one of its values`,
      );
    }
    active[key] = t.default;
  }
  const checkValue = (key: string, value: string, where: string) => {
    const t = declared[key];
    if (!t) throw new SettingsError(`${where} names undeclared technique ${q(key)}`);
    if (!t.values.includes(value)) {
      throw new SettingsError(
        `${where} names ${q(value)} for technique ${q(key)}, which offers ${q(t.values)}`,
      );
    }
  };

  const chosen: Record<string, true> = {};
  for (const [key, value] of Object.entries(settings.techniques ?? {})) {
    checkValue(key, value, "settings.techniques");
    if (!declared[key].choosable) {
      throw new SettingsError(
        `technique ${q(key)} is not choosable: it follows from the method's other options`,
      );
    }
    active[key] = value;
    chosen[key] = true;
  }

  const rec = def.recommendedSettings ?? {};
  const setBy: Record<string, string> = {};
  for (const r of def.replacements ?? []) {
    if (!r.sets) continue;
    const o: UnitOptions = { ...rec.replacements?.[r.id], ...settings.replacements?.[r.id] };
    if (!o.enabled) continue;
    const mode = normMode(o.mode ?? r.mode);
    for (const [key, value] of Object.entries(r.sets)) {
      checkValue(key, value, `replacement ${q(r.id)}`);
    }
    // A competing setter is decided by solving both ways (see `Method.solveRaced`), which runs
    // it off or forced; on its own it sets nothing yet.
    if (mode === "compete") continue;
    for (const [key, value] of Object.entries(r.sets)) {
      if (chosen[key] && active[key] !== value) {
        throw new SettingsError(
          `technique ${q(key)} is chosen as ${q(active[key])}, but replacement ${q(r.id)} ` +
            `sets it to ${q(value)}`,
        );
      }
      if (setBy[key] !== undefined && active[key] !== value) {
        throw new SettingsError(
          `replacements ${q(setBy[key])} and ${q(r.id)} set technique ${q(key)} to ` +
            `${q(active[key])} and ${q(value)}; enable at most one`,
        );
      }
      active[key] = value;
      setBy[key] = r.id;
    }
  }

  // Strategy ids a caller pins by `stepOptions`, so naming one that belongs only to a
  // version not in use is reported as that, rather than as a step with no strategy.
  const pinned = (o: StepOptions | undefined) => [
    ...(o?.forceStrategy ? [o.forceStrategy] : []),
    ...(o?.enabledStrategies ?? []),
  ];
  const pick = (
    steps: Step[],
    where: string,
    optsFor: (stepId: string) => (StepOptions | undefined)[],
  ): Step[] => {
    const groups = new Map<string, Step[]>();
    for (const st of steps) groups.set(st.id, [...(groups.get(st.id) ?? []), st]);
    const out: Step[] = [];
    for (const [id, group] of groups) {
      const tagged = group.filter((st) => st.technique);
      if (tagged.length === 0) {
        out.push(...group); // duplicate plain ids are reported where they always were
        continue;
      }
      if (tagged.length !== group.length) {
        throw new SettingsError(
          `${where}: step ${q(id)} is listed both with and without a technique`,
        );
      }
      const keys = Object.keys(tagged[0].technique!).sort();
      const combo = (t: Record<string, string>) => keys.map((k) => t[k]).join("|");
      const name = (t: Record<string, string>) =>
        keys.length === 1 ? q(t[keys[0]]) : keys.map((k) => `${k}=${t[k]}`).join(", ");
      const seen = new Set<string>();
      for (const st of tagged) {
        const t = st.technique!;
        const own = Object.keys(t).sort();
        if (own.join() !== keys.join()) {
          throw new SettingsError(
            `${where}: step ${q(id)} has versions for techniques ${q(keys)} and ${q(own)}`,
          );
        }
        for (const k of keys) checkValue(k, t[k], `${where}: step ${q(id)}`);
        if (seen.has(combo(t))) {
          throw new SettingsError(`${where}: step ${q(id)} has two versions for ${name(t)}`);
        }
        seen.add(combo(t));
      }
      // Every combination of the keys' values needs a version.
      let combos: Record<string, string>[] = [{}];
      for (const k of keys) {
        combos = combos.flatMap((c) => declared[k].values.map((v) => ({ ...c, [k]: v })));
      }
      const missing = combos.find((c) => !seen.has(combo(c)));
      if (missing) {
        throw new SettingsError(
          `${where}: step ${q(id)} has no version for ` +
            keys.map((k) => `technique ${q(k)} = ${q(missing[k])}`).join(" and "),
        );
      }
      const chosen = tagged.find((st) => keys.every((k) => st.technique![k] === active[k]))!;
      const own = new Set(chosen.strategies.map((x) => x.id));
      for (const sid of optsFor(id).flatMap(pinned)) {
        if (own.has(sid)) continue;
        const other = tagged.find((st) => st.strategies.some((x) => x.id === sid));
        if (other) {
          const now = keys.filter((k) => other.technique![k] !== active[k]).map((k) =>
            `technique ${q(k)} is ${q(active[k])}${setBy[k] ? ` (set by ${q(setBy[k])})` : ""}`
          );
          throw new SettingsError(
            `${where}: strategy ${q(sid)} of step ${q(id)} belongs to its ` +
              `${name(other.technique!)} version, but ${now.join(" and ")}`,
          );
        }
      }
      // The chosen version stands where the step's first version was listed.
      out.push(chosen);
    }
    // Keep list order: a group sits where its first member was.
    return out;
  };

  const unitOpts = (kind: "replacements" | "extras", unitId: string) => (stepId: string) => [
    rec[kind]?.[unitId]?.stepOptions?.[stepId],
    settings[kind]?.[unitId]?.stepOptions?.[stepId],
  ];
  return {
    active,
    def: {
      ...def,
      steps: pick(
        def.steps,
        "core steps",
        (id) => [rec.stepOptions?.[id], settings.stepOptions?.[id]],
      ),
      ...(def.replacements
        ? {
          replacements: def.replacements.map((r) => ({
            ...r,
            steps: pick(r.steps, `replacement ${q(r.id)}`, unitOpts("replacements", r.id)),
          })),
        }
        : {}),
      ...(def.extras
        ? {
          extras: def.extras.map((e) => ({
            ...e,
            steps: pick(e.steps, `extra ${q(e.id)}`, unitOpts("extras", e.id)),
          })),
        }
        : {}),
    },
  };
}
