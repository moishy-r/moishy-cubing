// The CFOP method, wired on @moishy/cubing-core mechanisms, @moishy/steps steps and
// @moishy/algsets data.
//
// Cross -> F2L -> OLL -> PLL. This module is configuration only: every step it lists is
// assembled in `@moishy/steps`, because none of them is CFOP's alone — a cross is a
// cross, the four F2L slots are the same four slots whoever fills them, and OLL/PLL are
// shared with APB's opt-in two-look last layer.
//
// Two things worth knowing before changing anything here.
//
// **Rotations are used, not avoided.** Unlike APB, CFOP's F2L data is full of them, and
// they are executed as written. The
// frame an alg leaves is the state the next step continues from: `runPhase` evaluates
// a step in both the as-held and the homed frame and keeps the cheaper, and for a
// `y`-type frame the pre/post AUF absorbs the difference entirely, so nothing is ever
// emitted to undo a rotation. Slots are tracked by cubie, so a rotation never changes
// which pair a step means; `slotAt` maps back to the physical position for display.
//
// **F2L is ONE step, whose strategies are the pair orders.** Not four. Four Steps model F2L
// as four decisions, each committed before the next is looked at — and once the orders are
// searched exhaustively that structure does not exist: there is one decision, the order,
// taken once. Worth ~3 moves of F2L over deciding a pair at a time.
//
// The consequence to know: nothing can replace only the *last* slot, because no step names
// it. Nothing wants to — ZBLS already spans the whole of F2L, since which slot it leaves
// open is decided by the three inserts before the last one, not by the last one.

import {
  type BoundaryTrigger,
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
import { ejls as ejlsSet } from "@moishy/algsets/ejls";
import { l5ep as l5epSet } from "@moishy/algsets/l5ep";
import { f2lBySlot } from "@moishy/algsets/f2l";
import { generatedF2lBySlot } from "@moishy/algsets/generated-f2l";
import { eoll as eollSet } from "@moishy/algsets/eoll";
import { oll as ollSet } from "@moishy/algsets/oll";
import { pll as pllSet } from "@moishy/algsets/pll";
import {
  bleExtra,
  blockSearch,
  collL5epExtra,
  collStep,
  CROSS,
  crossPairsStrategies,
  edgesOriented,
  ejlsExtra,
  eollStep,
  epllStep,
  f2lLookup,
  f2lOrderedStep,
  f2lSlotLookups,
  MIRRORS,
  ocllStep,
  ollStep,
  pllStep,
  wvSvExtra,
  zbllStep,
  zblsReplacement,
} from "@moishy/steps";
import { zbls as zblsSet } from "@moishy/algsets/zbls";
import { collEpll as collSet } from "@moishy/algsets/coll-epll";
import { zbll as zbllSet } from "@moishy/algsets/zbll";
import { sv as svSet } from "@moishy/algsets/sv";
import { wv as wvSet } from "@moishy/algsets/wv";

// One cost unit for the whole solve: trangium's algSpeed (`SPEED`, the method's recommended
// `moveCostModel`) — a finger simulation that knows an `F'` straight after `R'` is an index
// flick and an F-heavy insert is worse than a `y` and R moves, which MCC got backwards.
//
// algSpeed only scores whole sequences, so a search cannot expand on it. Searches (the cross
// and the X-crosses) expand on the model's per-move `searchModel`, MCC, and `runPhase`
// re-prices what they find with algSpeed — so every segment's cost, the cross's included, is
// in the same unit and can be traded against the others.
const SPEED = createAlgSpeedCostModel();

// --- Step: cross -------------------------------------------------------------
//
// The four D-layer edges by search, and nearly free: a cross is 8 moves or fewer for
// any scramble, and `blockSearch` already wires the pruning table, A*, axis
// canonicalization and the region key. Colour neutrality is handled upstream by the
// runner's commit-early rotation choice, so this stays in the fixed frame.
//
// **Costed in algSpeed, not `blockSearch`'s move-count default.** That default exists for
// APB, whose block strategies mirror OnionHoney's analyzer and rank by fewest moves; CFOP
// has no such reference and ranks everything else by ergonomics. The search itself is
// MCC-optimal (the pruning table is built on `SPEED.cost`, which is MCC's per-move cost, so
// it stays admissible) and the found cross is then priced whole. It used to be priced in
// MCC, which left a solve's cost a sum of two units — harmless while nothing compared
// across the boundary, wrong the moment an X-cross trades cross moves against F2L ones.
const cross: Step = {
  id: "cross",
  label: "Cross",
  strategies: [{
    id: "cross",
    phases: [blockSearch("cross", CROSS, { maxDepth: 8, costModel: SPEED })],
  }],
};

// --- Step: f2l ---------------------------------------------------------------
//
// All three sets merge per pair position and compete on cost: `advanced-f2l` covers pairs
// with a piece trapped in another slot, which the classic 41 do not, and `generated-f2l`
// covers every placement neither SpeedCubeDB set solves — and only those, so it never
// displaces a SpeedCubeDB alg. Between them every pair has an alg wherever its pieces are, so
// F2L is four inserts and never a setup.
const F2L_SETS = [f2lBySlot, advancedF2lBySlot, generatedF2lBySlot];
const F2L_CASES = f2lSlotLookups(F2L_SETS);
// 24 order strategies plus the greedy any-order one as a safety net; the race picks.
const f2l = f2lOrderedStep(F2L_CASES, f2lLookup(F2L_SETS));

// --- Steps: oll, pll ---------------------------------------------------------
const oll = ollStep(ollSet);
const pll = pllStep(pllSet);

// --- Replacements ------------------------------------------------------------

/**
 * ZBLS over the whole F2L span, as two steps of its own — exactly ZB's: `f2l` inserts three
 * pairs, then `zbls` finishes the fourth with an alg that orients the last-layer edges on
 * the way, so OLL is guaranteed to be one of the seven OCLL shapes.
 *
 * The span is the whole `f2l` step, not just the last insert, because the constraint is
 * on the pair *order*: the data is authored for the front-right slot, so the three pairs
 * have to leave a slot open that a single `y` brings there. The `["f2l", "zbls"]` scope
 * pair has the three pairs weigh the ZBLS case they leave. Never a `y2`.
 *
 * `compete`, so the runner solves the span both ways and keeps the cheaper whole solve.
 * ZBLS spends moves in F2L to save them in the last layer, so whether it wins is a real
 * cost question rather than something to decide in advance. Opt-in and off by default.
 *
 * **Measured (under MCC, before the switch to algSpeed): it does not pay for itself in
 * CFOP, and `compete` correctly never fired it.** Over 8 scrambles a ZBLS route exists on 4 and is cheaper on none — mean cost
 * 58.87 -> 68.31. The reason is structural rather than a wiring fault: ZBLS's payoff is
 * that OLL becomes one of the seven OCLL shapes, and full OLL was already about that
 * cheap, so the longer insert is not repaid. One scramble even got an OLL *skip* and was
 * still 12.33 worse. The payoff ZBLS is built for is ZBLL, which solves the whole last
 * layer in one alg — a different method. Force it with
 * `replacements: { zbls: { enabled: true, mode: "force" } }` to see it regardless; it is
 * correct, just not cheaper.
 */
const zbls = zblsReplacement(zblsSet, eollSet, F2L_CASES, f2lLookup(F2L_SETS), {
  technique: "zblsMirror",
});

/**
 * X-cross, XXcross and XXXcross over `[cross, cross]`: the cross and one, two or three F2L
 * pairs in a single search, every choice of slots raced on cost. F2L needs nothing special
 * afterwards: its insert phases find the placed pairs and skip them at zero cost.
 *
 * All three are `prefer`: used whenever a block is found, and the bigger ones fall back
 * through the smaller — XXXcross, then XXcross, then X-cross, as strategy `tier`s —
 * and finally to a plain cross. Each size's search has its own caps, overridable per solve
 * with `replacements: { xxcross: { enabled: true, searchMaxDepth: { … } } }`, keyed by
 * search id (`xxcross-fr-fl`, …). They share a region, so enable one at a time.
 *
 * Measured on 40 random scrambles (XXXcross: 6), all solved, against plain CFOP at 48.05
 * moves / 62.45 cost / 0.14 s a solve:
 *
 * | option     | moves | cost  | s/solve |
 * | ---------- | ----- | ----- | ------- |
 * | `xcross`   | 44.05 | 57.39 | 0.26    |
 * | `xxcross`  | 41.05 | 54.09 | 5.8     |
 * | `xxxcross` | 40.67 | 53.75 | 78      |
 *
 * On an earlier sample of the same size an XXcross was found on all 40, and an XXXcross on
 * 2 of 6 within its cap ({@link XXX_MAX_NODES}), the rest falling back. Two cautions:
 *
 * - **Time.** XXXcross searches up to four slot triples in eight orientations, several
 *   seconds each; it is here for analysis, not for an interactive page.
 * - **Human-likeness.** These are optimal searches in outer-face moves, not plans a person
 *   makes in inspection — `B L F R U B' R F L F` is a real XXcross from a measured run. The
 *   further up the sizes, the further the first block is from what a solver would find.
 *
 * `force` rather than `compete`: a compete race needs a whole second solve with the unit
 * off, and the colour-neutrality choice already weighs each orientation's first block
 * against the F2L it leaves. They search, so a size that finds nothing within its caps falls
 * back to the plain cross (see `Replacement.fallback`).
 */
const crossPairs = (pairs: 1 | 2 | 3, id: string, label: string): Replacement => ({
  id,
  label,
  region: ["cross", "cross"],
  mode: "force",
  steps: [{
    id,
    label,
    strategies: crossPairsStrategies(pairs, {
      costModel: SPEED,
      fallback: true,
      caps: { 3: { maxNodes: XXX_MAX_NODES } },
    }),
  }],
});
/** XXXcross gives up after this many retained states (≈ several seconds a search). */
const XXX_MAX_NODES = 2_000_000;
const xcross = crossPairs(1, "xcross", "X-cross");
const xxcross = crossPairs(2, "xxcross", "XXcross");
const xxxcross = crossPairs(3, "xxxcross", "XXXcross");

// --- Extras ------------------------------------------------------------------
//
// Both of these are **Extras, not Replacements**, and the distinction is the one the
// model is built on rather than a label:
//
//   * a Strategy reaches the same result a different way;
//   * a Replacement covers a range of steps with a different route, and it is available
//     on every solve;
//   * an Extra is conditional — "if the case allows it, try this instead".
//
// ZBLL and COLL+EPLL are conditional. Both need the last-layer **edges already
// oriented**, and nothing in plain CFOP orients them: OLL is where that happens, and
// these replace OLL. So they apply only when something upstream did it (ZBLS) or the
// scramble happened to leave the edges oriented — about one solve in eight.
//
// Modelling that as a Replacement worked by accident: the lookup found no case and the
// unit quietly produced no candidate. Same outcome, wrong statement — and it cost a
// recognition attempt on every solve. A boundary trigger says the condition out loud,
// is checked once at the `oll` boundary, and skips the attempt entirely when false.

/** The condition both last-layer shortcuts need: OLL's edge half already done. */
const llEdgesOriented: BoundaryTrigger = { kind: "boundary", test: (s) => edgesOriented(s) };

/**
 * ZBLL over `[oll, pll]`: the whole last layer in one alg.
 *
 * Pair it with ZBLS and you have what ZB actually is — spend a few moves orienting the
 * edges during the last insert, collect the entire last layer in a single alg.
 *
 * `compete` once triggered, because "the case is right" does not mean "this is cheaper":
 * a one-alg last layer is not always better than the OLL/PLL pair it replaces, so the
 * runner races it on the whole solve and keeps the winner.
 */
const zbll: Extra = {
  id: "zbll",
  label: "ZBLL",
  region: ["oll", "pll"],
  mode: "compete",
  trigger: llEdgesOriented,
  steps: [zbllStep(zbllSet, pllSet)],
};

/**
 * COLL + EPLL over `[oll, pll]` — corners in one alg, then an edge permutation. Same
 * trigger as ZBLL, and like it a companion to ZBLS rather than something plain CFOP
 * reaches on its own.
 */
const collEpll: Extra = {
  id: "collEpll",
  label: "COLL + EPLL",
  region: ["oll", "pll"],
  mode: "compete",
  trigger: llEdgesOriented,
  steps: [collStep(collSet, pllSet), epllStep(pllSet)],
};

/**
 * Winter/Summer Variation: part-way through the last insert, splice an alg that
 * finishes the pair *and* orients the last-layer corners, so OLL is done too.
 *
 * Unlike ZBLS its payoff lands inside OLL rather than reshaping it — the region covers
 * `[f2l, oll]` outright and the next thing is PLL. It fires rarely by construction:
 * WV needs the last-layer edges already oriented, which happens on about 1 solve in 8,
 * and the data is FR-authored so the last slot must be there or a single `y` away.
 */
const winterSummerVariation = wvSvExtra(wvSet, svSet, {
  region: ["f2l", "oll"],
  technique: "wvSvMirror",
});

/**
 * The half-done last slot, with the edges happening to be oriented (see `last-slot-extras.ts`
 * in @moishy/steps): BLE (corner in, edge on top) and EJLS (edge in, corner twisted) finish the
 * pair and orient the corners, leaving PLL; COLL + L5EP solves the corners, then the last five
 * edges, and the cube. Each is spliced where the F2L step reaches its state and raced against
 * finishing normally.
 */
const ble = bleExtra(bleSet, { region: ["f2l", "oll"], technique: "bleMirror" });
const ejls = ejlsExtra(ejlsSet, { region: ["f2l", "oll"], technique: "ejlsMirror" });
const collL5ep = collL5epExtra(collSet, pllSet, l5epSet, {
  region: ["f2l", "pll"],
  technique: "l5epMirror",
});

/**
 * Two-look OLL over `[oll, oll]`: orient the edges (EOLL, 3 cases), then the corners
 * (OCLL, 7) — what most people learn before the full 57.
 *
 * APB's `ocllPll` and `collEpll` look like this but are not: OCLL and COLL both assume the
 * last-layer edges are already oriented, which APB guarantees with a core EO step and CFOP
 * does not. Two-look OLL earns that guarantee itself in its first look.
 *
 * `force`, because it describes what the solver *knows*: someone who has not learned full
 * OLL cannot use it, so racing the two and keeping the cheaper would answer the wrong
 * question. Opt-in and off by default.
 */
const twoLookOll: Replacement = {
  id: "twoLookOll",
  label: "Two-look OLL (EOLL + OCLL)",
  region: ["oll", "oll"],
  mode: "force",
  steps: [eollStep(eollSet), ocllStep(ollSet)],
};

// --- Colour neutrality --------------------------------------------------------
//
// Full neutrality is the CFOP norm and the cross search is cheap enough to race all 24
// orientations, but the shipped default is the same dual-CN set APB uses — either
// bottom colour times the four front faces. Override per solve with
// `settings.colorNeutrality`.
const DUAL_CN_BOTTOM: Move[][] = [
  [],
  parseAlg("y"),
  parseAlg("y2"),
  parseAlg("y'"),
  parseAlg("z2"),
  parseAlg("z2 y"),
  parseAlg("z2 y2"),
  parseAlg("z2 y'"),
];

// --- The Method definition ---------------------------------------------------

/**
 * The CFOP method: cross, F2L (raced over pair orders), OLL, PLL.
 *
 * Lookahead defaults to depth 1 across every adjacent pair of core steps. Across
 * `f2l → oll` it means the order race minimises F2L plus the OLL it leaves,
 * and will knowingly take a dearer F2L for a cheaper OLL.
 */
export const cfopDefinition: MethodDefinition = {
  id: "cfop",
  label: "CFOP",
  // How ZBLS, WV/SV, BLE, EJLS and L5EP, authored for the front-right slot, take another: `off` turns it there
  // with a `y`, `left` and `all` mirror the alg onto the front-left or any slot, no rotation.
  techniques: {
    zblsMirror: { label: "ZBLS mirroring", values: [...MIRRORS], default: "off", choosable: true },
    wvSvMirror: { label: "WV/SV mirroring", values: [...MIRRORS], default: "off", choosable: true },
    bleMirror: { label: "BLE mirroring", values: [...MIRRORS], default: "off", choosable: true },
    ejlsMirror: { label: "EJLS mirroring", values: [...MIRRORS], default: "off", choosable: true },
    l5epMirror: { label: "L5EP mirroring", values: [...MIRRORS], default: "off", choosable: true },
  },
  steps: [cross, f2l, oll, pll],
  replacements: [xcross, xxcross, xxxcross, zbls, twoLookOll],
  extras: [zbll, collEpll, winterSummerVariation, ble, ejls, collL5ep],
  recommendedSettings: {
    moveCostModel: SPEED,
    colorNeutrality: DUAL_CN_BOTTOM,
    lookahead: {
      depth: 1,
      scope: [
        ["cross", "f2l"],
        ["f2l", "oll"],
        ["oll", "pll"],
        // The units' own steps: two-look OLL's EOLL weighs the OCLL it leaves, COLL the EPLL,
        // and ZBLS's three pairs the ZBLS alg.
        ["eoll", "ocll"],
        ["coll", "epll"],
        ["coll", "l5ep"],
        ["f2l", "zbls"],
      ],
    },
  },
};
