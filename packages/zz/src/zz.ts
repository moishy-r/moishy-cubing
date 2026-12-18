// The ZZ method, wired on @moishy/cubing-core mechanisms, @moishy/steps steps and
// @moishy/algsets data.
//
// EOCross -> ZZ F2L -> ZBLL (ZZ-A). Orient every edge with the cross, build F2L with
// `R U L` alone, which never breaks that orientation, and the last layer arrives with its
// edges oriented, so one ZBLL finishes it. Configuration only; every step is assembled in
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
import {
  collStep,
  eoArrowStep,
  eoCrossStep,
  eoLineStep,
  epllStep,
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
const zzF2l: Step = zzF2lStep(SEARCH);
const zbll: Step = zbllStep(zbllSet, pllSet);

// --- Replacements --------------------------------------------------------------
//
// The first-step ones cover `[eoCross, zzF2l]`, not just `[eoCross]`: with less of the
// cross in, F2L has more to build. The F2L step is the same one, since it builds whatever
// the first step left out, but it is the unit's own step, so it looks ahead from the
// unit's first step and not from EOCross.
//
// All four are `force`: each says how the solver solves, which a cost race would answer
// for them. Each region holds one at a time.

const eoLine: Replacement = {
  id: "eoLine",
  label: "EOLine",
  region: ["eoCross", "zzF2l"],
  mode: "force",
  steps: [eoLineStep(SEARCH), zzF2lStep(SEARCH)],
};

const eoArrow: Replacement = {
  id: "eoArrow",
  label: "EOArrow",
  region: ["eoCross", "zzF2l"],
  mode: "force",
  steps: [eoArrowStep(SEARCH), zzF2lStep(SEARCH)],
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
 * ZBLL. A first step's options are searches, so that look is a real F2L solve per
 * candidate, which is where most of a solve's time goes.
 */
export const zzDefinition: MethodDefinition = {
  id: "zz",
  label: "ZZ",
  steps: [eoCross, zzF2l, zbll],
  replacements: [eoLine, eoArrow, ocllPll, collEpll],
  extras: [],
  recommendedSettings: {
    moveCostModel: SPEED,
    colorNeutrality: DUAL_CN_BOTTOM,
    lookahead: {
      depth: 1,
      scope: [
        ["eoCross", "zzF2l"],
        ["eoLine", "zzF2l"],
        ["eoArrow", "zzF2l"],
        ["zzF2l", "zbll"],
        ["ocll", "pll"],
        ["coll", "epll"],
      ],
    },
  },
};
