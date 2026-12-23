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
import { ble as bleSet } from "@moishy/algsets/ble";
import { collEpll as collSet } from "@moishy/algsets/coll-epll";
import { cpls as cplsSet } from "@moishy/algsets/cpls";
import { ejls as ejlsSet } from "@moishy/algsets/ejls";
import { l5ep as l5epSet } from "@moishy/algsets/l5ep";
import { ocls as oclsSet } from "@moishy/algsets/ocls";
import { oll as ollSet } from "@moishy/algsets/oll";
import { pll as pllSet } from "@moishy/algsets/pll";
import { sv as svSet } from "@moishy/algsets/sv";
import { tsle as tsleSet } from "@moishy/algsets/tsle";
import { ttll as ttllSet } from "@moishy/algsets/ttll";
import { wv as wvSet } from "@moishy/algsets/wv";
import { zbll as zbllSet } from "@moishy/algsets/zbll";
import { zzF2lBySlot } from "@moishy/algsets/zz-f2l";
import {
  bleExtra,
  collL5epExtra,
  collStep,
  cplsStep,
  ejlsExtra,
  eoCrossStep,
  eoLineStep,
  epllStep,
  f2lLookup,
  f2lOrderedStep,
  f2lSlotLookups,
  f2lThreePairStep,
  type Mirror,
  MIRROR_SLOTS,
  MIRRORS,
  mirrorSteps,
  ocllStep,
  oclsStep,
  openWithin,
  pllStep,
  tsleStep,
  ttllStep,
  twoGllStep,
  wvSvExtra,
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
// EOLine may compete too: the solve then runs both ways, EOCross + pairs and EOLine + blocks,
// and keeps the cheaper. Two enabled force units with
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
// last-slot sets are authored for the front-right slot and ZZ cannot rotate another slot there —
// a `y` would turn every `R` into a `B` and flip edges. It can mirror, which keeps edge
// orientation, so each set has a choosable technique of its own, its mirroring:
//
// - `off`: the three pairs leave the front-right slot open.
// - `left`: the front-right or the front-left, the alg mirrored left-right for the latter.
// - `all`: any slot, mirrored front-back for back-right and both ways (a `y2`) for back-left.
//
// TSLE leaves the slot's corner out, and off the front-right TTLL turns the D layer to bring it
// round and turns it back. The defaults are what cubers use: OCLS and TSLE mirrored to the left,
// CPLS on the front-right only, its mirrored recognition being the hard one. Pair the first two
// steps in the lookahead scope so the inserts see the last slot coming.

/**
 * F2L but one pair, by the `f2l` technique: three slots' pairs in every order, or the two blocks
 * with one stopping at its square, leaving open a slot `mirror` takes.
 */
const threePairs = (id: string, mirror: Mirror): Step[] => {
  const slots = MIRROR_SLOTS[mirror];
  return techniqueSteps("f2l", id, "ZZ F2L-1", {
    pairs: f2lThreePairStep(ZZ_F2L_SLOTS, ZZ_F2L_ANY, {
      id,
      ...(mirror === "off" ? { slots: ["bl", "br", "fl"] } : {}),
      endCondition: openWithin(slots),
    }),
    blocks: zzF2lStep({ ...SEARCH, id, leave: slots }),
  });
};

/** ZZ-C: the last pair in with the corners oriented (OCLS), then PLL. */
const zzC: Replacement = {
  id: "zzC",
  label: "ZZ-C (OCLS + PLL)",
  region: ["zzF2l", "zbll"],
  mode: "force",
  // Its blocks version searches, but falling back would end on a ZBLL this solver does not know.
  fallback: false,
  steps: [
    ...mirrorSteps("oclsMirror", "zzF2l3c", "ZZ F2L-1", (r) => threePairs("zzF2l3c", r)),
    ...mirrorSteps("oclsMirror", "ocls", "OCLS", (mirror) => oclsStep(oclsSet, ollSet, { mirror })),
    pllStep(pllSet),
  ],
};

/** ZZ-D: the last pair in with the corners permuted (CPLS), then 2GLL. */
const zzD: Replacement = {
  id: "zzD",
  label: "ZZ-D (CPLS + 2GLL)",
  region: ["zzF2l", "zbll"],
  mode: "force",
  // Its blocks version searches, but falling back would end on a ZBLL this solver does not know.
  fallback: false,
  steps: [
    ...mirrorSteps("cplsMirror", "zzF2l3d", "ZZ F2L-1", (r) => threePairs("zzF2l3d", r)),
    ...mirrorSteps("cplsMirror", "cpls", "CPLS", (mirror) => cplsStep(cplsSet, pllSet, { mirror })),
    twoGllStep(zbllSet, pllSet),
  ],
};

/**
 * ZZ-CT: the last edge in with every corner oriented (TSLE), the slot's corner left free; then
 * TTLL, the last layer and that corner in one alg, between a D-layer turn and its undo when the
 * slot is not the front-right (`D2 <ttll> D2` for back-left).
 */
const zzCT: Replacement = {
  id: "zzCT",
  label: "ZZ-CT (TSLE + TTLL)",
  region: ["zzF2l", "zbll"],
  mode: "force",
  // Its blocks version searches, but falling back would end on a ZBLL this solver does not know.
  fallback: false,
  steps: [
    ...mirrorSteps("tsleMirror", "zzF2l3ct", "ZZ F2L-1", (r) => threePairs("zzF2l3ct", r)),
    ...mirrorSteps("tsleMirror", "tsle", "TSLE", (mirror) => tsleStep(tsleSet, ollSet, { mirror })),
    ...mirrorSteps("tsleMirror", "ttll", "TTLL", (mirror) => ttllStep(ttllSet, pllSet, { mirror })),
  ],
};

// --- Extras ----------------------------------------------------------------------
//
// Shortcuts for a last slot that happens to be half done, each spliced in where the F2L step's
// last insert (or the start of it) reaches a state it recognizes, and raced against finishing
// normally (see `last-slot-extras.ts` in @moishy/steps). They finish the last slot and the last
// layer, so their region is `[zzF2l, zbll]`, and the ones that leave PLL bring a PLL step of their
// own. No rotations: `off` takes the front-right slot only, and each has a mirror technique of its
// own, like the last-slot sets.
//
// - Winter/Summer Variation: the pair set up on top; insert it and orient the corners.
// - BLE: the corner in and the edge in the U layer; insert the edge and orient the corners.
// - EJLS: the edge in and the corner twisted in place; twist it and orient the corners.
// - COLL + L5EP (ZZ-Zipper): the corner in and the edge in the U layer; COLL, then the last five
//   edges.
//
// They work inside pair inserts, so with EOLine's block-built F2L, a search, they never fire.

const EXTRA = { region: ["zzF2l", "zbll"] as [string, string], rotate: false };
const winterSummerVariation = wvSvExtra(wvSet, svSet, {
  ...EXTRA,
  pll: pllSet,
  technique: "wvSvMirror",
});
const ble = bleExtra(bleSet, { ...EXTRA, pll: pllSet, technique: "bleMirror" });
const ejls = ejlsExtra(ejlsSet, { ...EXTRA, pll: pllSet, technique: "ejlsMirror" });
const collL5ep = collL5epExtra(collSet, pllSet, l5epSet, { ...EXTRA, technique: "l5epMirror" });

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
    oclsMirror: { label: "OCLS mirroring", values: [...MIRRORS], default: "left", choosable: true },
    cplsMirror: { label: "CPLS mirroring", values: [...MIRRORS], default: "off", choosable: true },
    tsleMirror: { label: "TSLE mirroring", values: [...MIRRORS], default: "left", choosable: true },
    wvSvMirror: { label: "WV/SV mirroring", values: [...MIRRORS], default: "off", choosable: true },
    bleMirror: { label: "BLE mirroring", values: [...MIRRORS], default: "off", choosable: true },
    ejlsMirror: { label: "EJLS mirroring", values: [...MIRRORS], default: "off", choosable: true },
    l5epMirror: { label: "L5EP mirroring", values: [...MIRRORS], default: "off", choosable: true },
  },
  steps: [eoCross, ...zzF2l, zbll],
  replacements: [eoLine, ocllPll, collEpll, zzC, zzD, zzCT],
  extras: [winterSummerVariation, ble, ejls, collL5ep],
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
        ["coll", "l5ep"],
        ["wvSv", "pll"],
        ["ble", "pll"],
        ["ejls", "pll"],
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
