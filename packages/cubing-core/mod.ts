/**
 * Cube engine and solver framework for speedsolving methods.
 *
 * Cubie-level cube state (corner/edge permutation + orientation + center
 * orientation, so slices, wides and rotations are first-class), SiGN notation,
 * a pluggable ergonomic cost model (MCC), guided search (IDA*, A*, and a
 * near-optimal solution pool), and the Step -> Strategy -> Phase composition
 * model plus the pipeline runner that turns a method definition into a solve.
 *
 * Methods themselves are pure configuration built on top of this — see
 * `@moishy/apb` for a complete worked example.
 *
 * ```ts
 * import { applyAlg, createDefaultMoveCostModel, parseAlg, scoreAlg, solvedCube } from "@moishy/cubing-core";
 *
 * const state = applyAlg(solvedCube(), "R U R' U'");
 * scoreAlg(parseAlg("R U R' U'"), createDefaultMoveCostModel()); // 3.6
 * ```
 *
 * See /DESIGN.md in the repository for the architecture and its rationale.
 *
 * Note on surface: the runner's own plumbing (`movesFromFamilies`,
 * `runPhaseCandidates`, `PhaseCandidateOptions`, `homingRotation`) is deliberately
 * not exported — `Method` drives those, and a method author never calls them.
 * `runPhase` *is* exported: unit-testing one phase in isolation is a real workflow,
 * and this repository's own suites rely on it.
 *
 * @module
 */

/** This package's version; kept equal to `deno.json` by a test. */
export const VERSION = "0.3.5";

export {
  formatAlg,
  formatMove,
  invert,
  isDouble,
  isPrime,
  mergeAdjacent,
  mergeAdjacentWithPrefixes,
  type Move,
  type MoveFamily,
  NotationError,
  parseAlg,
  parseMove,
} from "./src/notation.ts";

export {
  applyAlg,
  applyMove,
  applyMoves,
  cloneState,
  compose,
  type CubeState,
  homingRotation,
  isSolved,
  normalizeOrientation,
  SOLVED,
  solvedCube,
  statesEqual,
  stripRotations,
  toFacelets,
} from "./src/cube-state.ts";

// Piece regions: goals, recognition signatures and search keys over a set of
// tracked cubies. Method-agnostic — a method names its own regions over these.
export {
  axisCanonical,
  centersSolved,
  cornerSignature,
  eoSignature,
  orientationSignature,
  type PieceRegion,
  pieceSignature,
  regionCoordinate,
  regionSolved,
  regionSolvedAndEO,
  regionSolvedLRHome,
  regionSolvedStrict,
  regionSolvedUpToD,
} from "./src/regions.ts";

// Pattern databases: admissible, cost-based, centre-aware heuristics over a
// region. What makes a slice/wide-inclusive block search affordable.
export { regionHeuristic, regionHeuristicMulti } from "./src/pruning.ts";

export {
  createBlockCostModel,
  createDefaultMoveCostModel,
  type DefaultMoveCostOptions,
  type MccMode,
  type MoveCostContext,
  type MoveCostModel,
  type OhHandedness,
  scoreAlg,
} from "./src/move-cost.ts";

// trangium's finger-simulation scorer, and a cost model that prices segments with it.
export {
  algSpeed,
  type AlgSpeedCostOptions,
  type AlgSpeedOptions,
  createAlgSpeedCostModel,
} from "./src/alg-speed.ts";

export {
  search,
  searchAStar,
  searchAStarMany,
  type SearchAStarManyParams,
  searchMany,
  type SearchManyParams,
  type SearchParams,
  type SearchResult,
} from "./src/search.ts";

export {
  type AlgCase,
  type AlgorithmicPhase,
  type AlgVariant,
  aufOptions,
  type CaseLookup,
  type Checkpoint,
  fallThrough,
  type Phase,
  type PhaseKind,
  type PhaseSegment,
  runPhase,
  type SearchPhase,
  type SolveContext,
  type Step,
  type Strategy,
} from "./src/step.ts";

export {
  allOrientations,
  type BoundaryTrigger,
  type CheckpointTrigger,
  type ColorNeutrality,
  type Extra,
  type ExtraContext,
  type ExtraTrigger,
  type LookaheadOptions,
  Method,
  type MethodDefaults,
  type MethodDefinition,
  type PhaseChainingOptions,
  type Region,
  type Replacement,
  type ReplacementOptions,
  SettingsError,
  type SolveOptions,
  type SolveResult,
  type SolverSettings,
  type SolveSegment,
  type StepOptions,
  type UnitMode,
} from "./src/method.ts";
