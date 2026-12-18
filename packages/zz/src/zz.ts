// The ZZ method, wired on @moishy/cubing-core mechanisms, @moishy/steps steps and
// @moishy/algsets data.
//
// EOCross -> ZZ F2L -> ZBLL (ZZ-A). Orient every edge with the cross, insert the four pairs
// with algs that never break that orientation, and the last layer arrives with its edges
// oriented, so one ZBLL finishes it. Configuration only; every step is assembled in
// `@moishy/steps`.
//
// The variants are Replacements: EOLine for the first step, ZZ-OP and COLL+EPLL for the last,
// and ZZ-C, ZZ-D and ZZ-CT for the last two, each a different way to split the last slot and
// last layer. EOLine also switches the `f2l` technique from pair inserts to block building,
// which every F2L step follows, so it combines with any of the others.
//
// **No rotations anywhere.** Edge orientation is relative to the F/B axis, and a `y` would
// swap that axis for R/L and undo the whole point of the first step. Colour neutrality
// still picks the orientation up front; after that the cube is held as it is.

import {
  createAlgSpeedCostModel,
  type MethodDefinition,
  type Move,
  parseAlg,
  type Replacement,
  type Step,
  techniqueSteps,
} from "@moishy/cubing-core";
import { collEpll as collSet } from "@moishy/algsets/coll-epll";
import { cpls as cplsSet } from "@moishy/algsets/cpls";
import { ocls as oclsSet } from "@moishy/algsets/ocls";
import { oll as ollSet } from "@moishy/algsets/oll";
import { pll as pllSet } from "@moishy/algsets/pll";
import { tsle as tsleSet } from "@moishy/algsets/tsle";
import { ttll as ttllSet } from "@moishy/algsets/ttll";
import { zbll as zbllSet } from "@moishy/algsets/zbll";
import { zzF2lBySlot } from "@moishy/algsets/zz-f2l";
import {
  collStep,
  cplsStep,
  eoCrossStep,
  eoLineStep,
  epllStep,
  f2lLookup,
  f2lOrderedStep,
  f2lSlotLookups,
  f2lThreePairStep,
  frontRightOpen,
  ocllStep,
  oclsStep,
  oneSlotOpen,
  pllStep,
  tsleStep,
  ttllStep,
  twoGllStep,
  zbllStep,
  zzF2lStep,
} from "@moishy/steps";

// One cost unit for the whole solve: trangium's algSpeed, as in CFOP and ZB. The EO and F2L
// searches expand on its per-move `searchModel` (MCC) and are re-priced whole.
const SPEED = createAlgSpeedCostModel();
const SEARCH = { costModel: SPEED };

// --- Core steps ----------------------------------------------------------------

const eoCross: Step = eoCrossStep(SEARCH);

// F2L is done one of two ways, the `f2l` technique (see `Technique` in cubing-core):
//
// - `pairs`, after an EOCross: four pair inserts from `zz-f2l`, which has an EO-preserving alg
//   for every placement of a pair in every slot (its tests walk the whole state space), raced
//   over every pair order plus a greedy walk, exactly as CFOP's F2L is. No search behind it.
// - `blocks`, after an EOLine, which sets it: a left and a right block searched over `R U L`,
//   each placing its own cross edge.
//
// Which one runs is decided by the settings alone, never by the cube: an EOLine that happens to
// leave the whole cross solved is still followed by blocks.
const ZZ_F2L_SETS = [zzF2lBySlot];
const ZZ_F2L_SLOTS = f2lSlotLookups(ZZ_F2L_SETS), ZZ_F2L_ANY = f2lLookup(ZZ_F2L_SETS);
const zzF2l: Step[] = techniqueSteps("f2l", "zzF2l", "ZZ F2L", {
  pairs: f2lOrderedStep(ZZ_F2L_SLOTS, ZZ_F2L_ANY, { id: "zzF2l" }),
  blocks: zzF2lStep(SEARCH),
});

const zbll: Step = zbllStep(zbllSet, pllSet);

// --- Replacements --------------------------------------------------------------
//
// EOLine replaces only `[eoCross]`, and sets the `f2l` technique to `blocks`: with only the line
// in, F2L is block building rather than pair inserts, in the core F2L step or in a last-slot
// variant's F2L-1 alike.
//
// All are `force`: each says how the solver solves, which a cost race would answer for them.
// (A technique can only be set by a force unit anyway.) Two enabled force units with
// overlapping regions are a settings error: the two last-layer ones share `[zbll]` and the
// three last-slot ones `[zzF2l, zbll]`. Enable one per region; EOLine overlaps none of them.

const eoLine: Replacement = {
  id: "eoLine",
  label: "EOLine",
  region: ["eoCross", "eoCross"],
  mode: "force",
  steps: [eoLineStep(SEARCH)],
  sets: { f2l: "blocks" },
};

/** ZZ-OP: orient the corners, then PLL. The edges are already oriented, so OCLL, not OLL. */
const ocllPll: Replacement = {
  id: "ocllPll",
  label: "OCLL + PLL (ZZ-OP)",
  region: ["zbll", "zbll"],
  mode: "force",
  steps: [ocllStep(ollSet), pllStep(pllSet)],
};

const collEpll: Replacement = {
  id: "collEpll",
  label: "COLL + EPLL",
  region: ["zbll", "zbll"],
  mode: "force",
  steps: [collStep(collSet, pllSet), epllStep(pllSet)],
};

// --- Last-slot variants ---------------------------------------------------------
//
// Each replaces F2L and ZBLL with three pairs, one last-slot alg and a smaller last layer. The
// last-slot sets are authored for the front-right slot and ZZ cannot rotate one there — a `y`
// would turn every `R` into a `B` and flip edges. For OCLS and CPLS the three pairs therefore
// leave exactly that slot open. ZZ-CT takes any slot: a mirror or a `y2` keeps edge
// orientation, so TSLE is mirrored onto the open slot, and a D-layer turn brings that slot's
// corner round to the front-right for TTLL, undone after it. Pair the first two in the
// lookahead scope so the inserts see the last slot coming.

/**
 * F2L but one pair, by the `f2l` technique: three slots' pairs in every order, or the two blocks
 * with one stopping at its square. The pair left out is the front-right one, or with `anySlot`
 * whichever is cheapest.
 */
const threePairs = (id: string, anySlot = false): Step[] =>
  techniqueSteps("f2l", id, "ZZ F2L-1", {
    pairs: anySlot
      ? f2lThreePairStep(ZZ_F2L_SLOTS, ZZ_F2L_ANY, { id, endCondition: oneSlotOpen })
      : f2lThreePairStep(ZZ_F2L_SLOTS, ZZ_F2L_ANY, {
        id,
        slots: ["bl", "br", "fl"],
        endCondition: frontRightOpen,
      }),
    blocks: zzF2lStep({ ...SEARCH, id, leave: anySlot ? ["fr", "fl", "bl", "br"] : ["fr"] }),
  });

/** ZZ-C: the last pair in with the corners oriented (OCLS), then PLL. */
const zzC: Replacement = {
  id: "zzC",
  label: "ZZ-C (OCLS + PLL)",
  region: ["zzF2l", "zbll"],
  mode: "force",
  steps: [...threePairs("zzF2l3c"), oclsStep(oclsSet, ollSet), pllStep(pllSet)],
};

/** ZZ-D: the last pair in with the corners permuted (CPLS), then 2GLL. */
const zzD: Replacement = {
  id: "zzD",
  label: "ZZ-D (CPLS + 2GLL)",
  region: ["zzF2l", "zbll"],
  mode: "force",
  steps: [...threePairs("zzF2l3d"), cplsStep(cplsSet, pllSet), twoGllStep(zbllSet, pllSet)],
};

/**
 * ZZ-CT: the last edge in with every corner oriented (TSLE), the slot's corner left free; then
 * TTLL, the last layer and that corner in one alg. The last slot can be any of the four: TSLE
 * mirrored onto it, then TTLL between a D-layer turn and its undo (`D2 <ttll> D2` for back-left).
 */
const zzCT: Replacement = {
  id: "zzCT",
  label: "ZZ-CT (TSLE + TTLL)",
  region: ["zzF2l", "zbll"],
  mode: "force",
  steps: [
    ...threePairs("zzF2l3ct", true),
    tsleStep(tsleSet, ollSet, { anySlot: true }),
    ttllStep(ttllSet, pllSet, { anySlot: true }),
  ],
};

// --- Colour neutrality ----------------------------------------------------------

/** Either bottom colour times the four front faces, the same default as the other methods. */
const DUAL_CN_BOTTOM: Move[][] = ["", "y", "y2", "y'", "z2", "z2 y", "z2 y2", "z2 y'"]
  .map((a) => a ? parseAlg(a) : []);

// --- The Method definition ------------------------------------------------------

/**
 * The ZZ method (ZZ-A): EOCross, ZZ F2L, ZBLL.
 *
 * Lookahead defaults to depth 1, so the first step weighs the F2L it leaves and F2L the
 * ZBLL it leaves.
 */
export const zzDefinition: MethodDefinition = {
  id: "zz",
  label: "ZZ",
  techniques: {
    f2l: { label: "F2L", values: ["pairs", "blocks"], default: "pairs" },
  },
  steps: [eoCross, ...zzF2l, zbll],
  replacements: [eoLine, ocllPll, collEpll, zzC, zzD, zzCT],
  extras: [],
  recommendedSettings: {
    moveCostModel: SPEED,
    colorNeutrality: DUAL_CN_BOTTOM,
    lookahead: {
      depth: 1,
      scope: [
        ["eoCross", "zzF2l"],
        ["eoLine", "zzF2l"],
        ["zzF2l", "zbll"],
        ["ocll", "pll"],
        ["coll", "epll"],
        ["zzF2l3c", "ocls"],
        ["ocls", "pll"],
        ["zzF2l3d", "cpls"],
        ["cpls", "2gll"],
        ["zzF2l3ct", "tsle"],
        ["tsle", "ttll"],
      ],
    },
  },
};
