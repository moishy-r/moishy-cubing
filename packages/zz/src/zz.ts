// The ZZ method, wired on @moishy/cubing-core mechanisms, @moishy/steps steps and
// @moishy/algsets data.
//
// EOCross -> ZZ F2L -> ZBLL (ZZ-A). Orient every edge with the cross, insert the four pairs
// with algs that never break that orientation, and the last layer arrives with its edges
// oriented, so one ZBLL finishes it. Configuration only; every step is assembled in
// `@moishy/steps`.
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
} from "@moishy/cubing-core";
import { collEpll as collSet } from "@moishy/algsets/coll-epll";
import { oll as ollSet } from "@moishy/algsets/oll";
import { pll as pllSet } from "@moishy/algsets/pll";
import { zbll as zbllSet } from "@moishy/algsets/zbll";
import { zzF2lBySlot } from "@moishy/algsets/zz-f2l";
import {
  collStep,
  eoCrossStep,
  eoLineStep,
  epllStep,
  f2lLookup,
  f2lOrderedStep,
  f2lSlotLookups,
  ocllStep,
  pllStep,
  zbllStep,
  zzF2lStep,
} from "@moishy/steps";

// One cost unit for the whole solve: trangium's algSpeed, as in CFOP and ZB. The EO and F2L
// searches expand on its per-move `searchModel` (MCC) and are re-priced whole.
const SPEED = createAlgSpeedCostModel();
const SEARCH = { costModel: SPEED };

// --- Core steps ----------------------------------------------------------------

const eoCross: Step = eoCrossStep(SEARCH);

// After an EOCross, F2L is four pair inserts from `zz-f2l`, which has an EO-preserving alg for
// every placement of a pair in every slot (its tests walk the whole state space), raced over
// every pair order plus a greedy walk, exactly as CFOP's F2L is. No search behind it.
const ZZ_F2L_SETS = [zzF2lBySlot];
const zzF2l: Step = f2lOrderedStep(f2lSlotLookups(ZZ_F2L_SETS), f2lLookup(ZZ_F2L_SETS), {
  id: "zzF2l",
  label: "ZZ F2L",
});

const zbll: Step = zbllStep(zbllSet, pllSet);

// --- Replacements --------------------------------------------------------------
//
// EOLine covers `[eoCross, zzF2l]`, not just `[eoCross]`: with only the line in, F2L is block
// building rather than pair inserts — a left and a right block searched over `R U L`, each
// placing its own cross edge. That is the unit's own step, so it looks ahead from EOLine.
//
// All three are `force`: each says how the solver solves, which a cost race would answer
// for them. The two last-layer ones share a region; enable one at a time.

const eoLine: Replacement = {
  id: "eoLine",
  label: "EOLine",
  region: ["eoCross", "zzF2l"],
  mode: "force",
  steps: [eoLineStep(SEARCH), zzF2lStep(SEARCH)],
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
  steps: [eoCross, zzF2l, zbll],
  replacements: [eoLine, ocllPll, collEpll],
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
      ],
    },
  },
};
