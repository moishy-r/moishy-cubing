/**
 * Reusable solver steps, shared across speedsolving methods.
 *
 * `@moishy/algsets` is the data side of "don't write this twice"; this is the
 * *step* side — searches and whole steps both. A block-building search is the same
 * search whatever method is calling it, and F2L is the same four slots whoever is
 * filling them, so the machinery, the standard targets and the assembled steps live
 * here and a method composes them.
 *
 * ```ts
 * import {
 *   block223Step, blockSearch, CROSS, f2lLookup, f2lOrderedStep, f2lSlotLookups,
 * } from "@moishy/steps";
 * import { dfdb } from "@moishy/algsets/dfdb";
 * import { f2lBySlot } from "@moishy/algsets/f2l";
 * import { advancedF2lBySlot } from "@moishy/algsets/advanced-f2l";
 * import { generatedF2lBySlot } from "@moishy/algsets/generated-f2l";
 *
 * const cross = blockSearch("cross", CROSS, { maxDepth: 8 }); // CFOP's cross
 * const sets = [f2lBySlot, advancedF2lBySlot, generatedF2lBySlot];
 * const f2l = f2lOrderedStep(f2lSlotLookups(sets), f2lLookup(sets)); // one Step, 24 pair orders
 * const block = block223Step(dfdb); // the whole 2x2x3 step, six strategies raced
 * ```
 *
 * Everything here is configuration over `@moishy/cubing-core`: it owns the search
 * engines, the goal predicates and the pattern databases. See
 * /guides/adding-a-method.md.
 *
 * @module
 */

/** This package's version; kept equal to `deno.json` by a test. */
export const VERSION = "3.2.0";

export {
  BACK_222,
  BLOCK223,
  BLOCK_COST_MODEL,
  BLOCK_MOVES,
  blockSearch,
  CROSS,
  CROSS3,
  CROSS_PAIR_BACK,
  CROSS_PAIR_FRONT,
  DIRECT_GROUPS,
  FB_MOVES,
  FRONT_222,
  ROUX_FB,
} from "./src/blocks.ts";

export {
  crossPlus,
  exactProgress,
  f2lOrderedStep,
  greedyInsertStrategy,
  insertOrderStrategies,
  type InsertSequenceOptions,
  insertSequencePhases,
  insertSequenceStrategy,
  slotOrders,
} from "./src/f2l-order.ts";

export {
  type CrossPairsOptions,
  crossPairsSearch,
  crossPairsStrategies,
  XCROSS_MOVES,
  xcrossSearch,
  xcrossStrategies,
} from "./src/xcross.ts";

export {
  alignOpenSlotToFront,
  alignSlotToFront,
  f2lThreePairStep,
  lastSlotReachable,
  lastSlotSignature,
  threePairsFor,
  wvSvExtra,
  wvSvSignature,
  zblsPhase,
  zblsReplacement,
  zblsStep,
} from "./src/last-slot.ts";

export {
  bleExtra,
  collL5epExtra,
  ejlsExtra,
  type LastSlotExtraOptions,
} from "./src/last-slot-extras.ts";

export {
  adjustedToSlot,
  cornersPermutedUpToAUF,
  cplsGoal,
  cplsSignature,
  cplsStep,
  frontRightOpen,
  oclsGoal,
  oclsSignature,
  oclsStep,
  tsleAnySlotGoal,
  tsleGoal,
  tsleSignature,
  tsleStep,
  ttllSignature,
  ttllStep,
  twoGllStep,
} from "./src/zz-last-slot.ts";

export {
  bySlot,
  heldOpenSlot,
  type Mirror,
  MIRROR_SLOTS,
  mirroredLookup,
  mirroredToSlot,
  MIRRORS,
  mirrorSteps,
  onlyOpen,
  openWithin,
} from "./src/mirror.ts";

export {
  collLookup,
  collStep,
  cornersOriented,
  cornersSolved,
  cornersSolvedUpToAUF,
  edgesOriented,
  eollLookup,
  eollStep,
  epllLookup,
  epllStep,
  llOriented,
  ocllLookup,
  ocllStep,
  ollLookup,
  ollStep,
  pllLookup,
  pllPhase,
  pllStep,
  zbllStep,
} from "./src/last-layer.ts";

export {
  anySlotLookup,
  F2L,
  F2L_OFFER_ORDER,
  F2L_SLOT,
  F2L_SLOTS,
  f2lGoal,
  f2lLookup,
  type F2lSlot,
  f2lSlotLookups,
  openSlots,
  slotAt,
  slotSignature,
  slotSolved,
  solvedSlotCount,
  variantSlot,
} from "./src/f2l.ts";

export {
  allEdgesOriented,
  EO_LINE,
  eoArrowStep,
  eoCrossStep,
  eoLineStep,
  eoSearch,
  type EoSearchOptions,
  ZZ_F2L_MOVES,
  type ZzF2lOptions,
  zzF2lStep,
} from "./src/zz.ts";

export {
  cmllGoal,
  cmllLookup,
  cmllStep,
  eolrStep,
  LSE_MOVES,
  lseEdgesOriented,
  type LseOptions,
  lseStep,
  lseUlUrSolved,
  ROUX_BLOCKS,
  ROUX_SB,
  rouxBlocksSolved,
  rouxDfdbStep,
  rouxF2lDone,
  rouxF2lDoneOriented,
  rouxF2lSolved,
  rouxFbStep,
  rouxSbStep,
  type RouxSearchOptions,
  SB_MOVES,
  zblseStep,
} from "./src/roux.ts";

export {
  block223Step,
  BLOCK_STRATEGIES,
  cornerFirstBack,
  cornerFirstFront,
  cross1Back,
  cross1Front,
  dfdbSignature,
  direct,
  rouxFbDfdb,
} from "./src/block223.ts";
