// The ZB method, wired on @moishy/cubing-core mechanisms, @moishy/steps steps and
// @moishy/algsets data.
//
// Cross -> F2L-1 -> ZBLS -> ZBLL. CFOP with the last two steps changed: the fourth pair goes
// in with an alg that also orients the last-layer edges, and that is what lets one ZBLL alg
// solve everything left. Configuration only; every step is assembled in `@moishy/steps`.
//
// CFOP offers the same two algsets as opt-ins that race against OLL and PLL. Here they are the
// method, and the multi-look last layers are what a solver opts into.

import {
  createAlgSpeedCostModel,
  type Extra,
  type MethodDefinition,
  type Move,
  parseAlg,
  type Replacement,
  type Step,
} from "@moishy/cubing-core";
import { advancedF2lBySlot } from "@moishy/algsets/advanced-f2l";
import { ble as bleSet } from "@moishy/algsets/ble";
import { collEpll as collSet } from "@moishy/algsets/coll-epll";
import { ejls as ejlsSet } from "@moishy/algsets/ejls";
import { l5ep as l5epSet } from "@moishy/algsets/l5ep";
import { eoll as eollSet } from "@moishy/algsets/eoll";
import { f2lBySlot } from "@moishy/algsets/f2l";
import { generatedF2lBySlot } from "@moishy/algsets/generated-f2l";
import { oll as ollSet } from "@moishy/algsets/oll";
import { pll as pllSet } from "@moishy/algsets/pll";
import { sv as svSet } from "@moishy/algsets/sv";
import { wv as wvSet } from "@moishy/algsets/wv";
import { zbll as zbllSet } from "@moishy/algsets/zbll";
import { zbls as zblsSet } from "@moishy/algsets/zbls";
import {
  bleExtra,
  blockSearch,
  collL5epExtra,
  collStep,
  CROSS,
  crossPairsStrategies,
  ejlsExtra,
  epllStep,
  f2lLookup,
  f2lSlotLookups,
  MIRRORS,
  mirrorSteps,
  ocllStep,
  pllStep,
  threePairsFor,
  wvSvExtra,
  zbllStep,
  zblsStep,
} from "@moishy/steps";

// One cost unit for the whole solve: trangium's algSpeed. Searches expand on its per-move
// `searchModel` (MCC) and are re-priced whole, so every segment is in the same unit.
const SPEED = createAlgSpeedCostModel();

// --- Core steps ----------------------------------------------------------------

/** The four D-layer edges by search, exactly CFOP's. */
const cross: Step = {
  id: "cross",
  label: "Cross",
  strategies: [{
    id: "cross",
    phases: [blockSearch("cross", CROSS, { maxDepth: 8, costModel: SPEED })],
  }],
};

// Three pairs, raced over every choice and order of them, then ZBLS. ZBLS is authored for the
// front-right slot, and its mirroring (the choosable `zblsMirror` technique) says how another slot is
// taken: `off` turns it there with a `y` (so the back-left is out), `left` mirrors it onto the
// front-left, `all` onto any slot, with no rotation. The three pairs guarantee to leave a slot
// that mirror takes, so ZBLS always has an alg — including with lookahead off, when nothing here
// can see ZBLS coming.
const F2L_SETS = [f2lBySlot, advancedF2lBySlot, generatedF2lBySlot];
const F2L_CASES = f2lSlotLookups(F2L_SETS), F2L_ANY = f2lLookup(F2L_SETS);
const f2l: Step[] = mirrorSteps(
  "zblsMirror",
  "f2l",
  "F2L-1 (three pairs)",
  (r) => threePairsFor(r, F2L_CASES, F2L_ANY),
);

const zbls: Step[] = mirrorSteps(
  "zblsMirror",
  "zbls",
  "ZBLS",
  (mirror) => zblsStep(zblsSet, eollSet, { mirror }),
);

const zbll: Step = zbllStep(zbllSet, pllSet);

// --- Replacements --------------------------------------------------------------
//
// The two last-layer ones are `force`: they say what the solver knows. Someone still learning
// the 472 ZBLLs cannot use one because it happened to be cheaper. They need the edges already
// oriented, which ZBLS guarantees, so they always apply. Enable one at a time.

const ocllPll: Replacement = {
  id: "ocllPll",
  label: "OCLL + PLL",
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

/**
 * X-cross and XXcross: the cross and one or two pairs in a single search, as in CFOP. `force`,
 * and since they search, falling back through the smaller size to a plain cross.
 *
 * No XXXcross. It solves all three pairs this method's F2L step would, with nothing left to
 * choose which slot stays open, and one that leaves the slot ZBLS cannot reach would have to
 * be taken apart again.
 */
const crossPairs = (pairs: 1 | 2, id: string, label: string): Replacement => ({
  id,
  label,
  region: ["cross", "cross"],
  mode: "force",
  steps: [{
    id,
    label,
    strategies: crossPairsStrategies(pairs, { costModel: SPEED, fallback: true }),
  }],
});
const xcross = crossPairs(1, "xcross", "X-cross");
const xxcross = crossPairs(2, "xxcross", "XXcross");

// --- Extras --------------------------------------------------------------------

/**
 * Winter/Summer Variation: part-way through the ZBLS alg, finish the pair and orient the
 * last-layer corners instead, leaving a PLL. It needs the edges already oriented before the
 * insert, so it applies to a minority of solves, and races ZBLS + ZBLL when it does.
 */
const winterSummerVariation: Extra = wvSvExtra(wvSet, svSet, {
  region: ["zbls", "zbll"],
  pll: pllSet,
  technique: "wvSvMirror",
});

/**
 * The half-done last slot, with the edges happening to be oriented before ZBLS (see
 * `last-slot-extras.ts` in @moishy/steps): BLE and EJLS finish the pair and orient the corners,
 * then PLL; COLL + L5EP solves the corners, then the last five edges. Each races ZBLS + ZBLL.
 *
 * Their region starts at F2L-1, not at ZBLS as WV/SV's does. The state they take is where ZBLS
 * starts, so it is the end of the three-pair step, and that step races several routes there: a
 * half-done slot is often one it finishes itself, as a fourth pair, when the ZBLS after it would
 * cost more. Scanning only the ZBLS step sees the route F2L-1 chose; scanning F2L-1 sees them all.
 */
const ble: Extra = bleExtra(bleSet, {
  region: ["f2l", "zbll"],
  pll: pllSet,
  technique: "bleMirror",
});
const ejls: Extra = ejlsExtra(ejlsSet, {
  region: ["f2l", "zbll"],
  pll: pllSet,
  technique: "ejlsMirror",
});
const collL5ep: Extra = collL5epExtra(collSet, pllSet, l5epSet, {
  region: ["f2l", "zbll"],
  technique: "l5epMirror",
});

// --- Colour neutrality ----------------------------------------------------------

/** Either bottom colour times the four front faces, the same default as APB and CFOP. */
const DUAL_CN_BOTTOM: Move[][] = ["", "y", "y2", "y'", "z2", "z2 y", "z2 y2", "z2 y'"]
  .map((a) => a ? parseAlg(a) : []);

// --- The Method definition ------------------------------------------------------

/**
 * The ZB method: cross, three F2L pairs, ZBLS, ZBLL.
 *
 * Lookahead defaults to depth 1, as in every method here, so each step weighs the one after
 * it. How far ahead to look is the caller's choice, and it matters more in ZB than in CFOP;
 * see the README for what each depth, and none, measures at.
 */
export const zbDefinition: MethodDefinition = {
  id: "zb",
  label: "ZB",
  techniques: {
    zblsMirror: { label: "ZBLS mirroring", values: [...MIRRORS], default: "off", choosable: true },
    wvSvMirror: { label: "WV/SV mirroring", values: [...MIRRORS], default: "off", choosable: true },
    bleMirror: { label: "BLE mirroring", values: [...MIRRORS], default: "off", choosable: true },
    ejlsMirror: { label: "EJLS mirroring", values: [...MIRRORS], default: "off", choosable: true },
    l5epMirror: { label: "L5EP mirroring", values: [...MIRRORS], default: "off", choosable: true },
  },
  steps: [cross, ...f2l, ...zbls, zbll],
  replacements: [xcross, xxcross, ocllPll, collEpll],
  extras: [winterSummerVariation, ble, ejls, collL5ep],
  recommendedSettings: {
    moveCostModel: SPEED,
    colorNeutrality: DUAL_CN_BOTTOM,
    lookahead: {
      depth: 1,
      scope: [
        ["cross", "f2l"],
        ["f2l", "zbls"],
        ["zbls", "zbll"],
        // The two-look last layers' own steps, each first look weighing the second.
        ["ocll", "pll"],
        ["coll", "epll"],
        ["coll", "l5ep"],
        ["ble", "pll"],
        ["ejls", "pll"],
      ],
    },
  },
};
