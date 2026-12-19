// ZZ's last-slot variants: the last pair goes in with every edge already oriented, and the alg
// does one more thing on the way, chosen so that what is left is a smaller last layer.
//
//   ZZ-C   OCLS  pair in, corners oriented          -> PLL
//   ZZ-D   CPLS  pair in, corners permuted          -> 2GLL
//   ZZ-CT  TSLE  edge in, every corner oriented     -> TTLL (last layer + the slot's corner)
//
// All three sets are authored for the front-right slot, and in ZZ that slot has to be the one
// left open: **no `y` to bring another round.** Edge orientation is relative to the F/B axis,
// and after a `y` every `R` of the alg is a `B` and flips four edges. (CFOP's and ZB's last-slot
// steps can align with a `y`; these cannot.) So with `mirror: "off"`, the default, each follows
// {@link f2lThreePairStep} with {@link frontRightOpen} as its end condition. With `"left"` or
// `"all"` it mirrors instead ({@link mirroredToSlot}): the front-left slot too, or every slot.
// Recognition reads the case in the front-right frame ({@link frontFrame}) like the other
// last-slot sets; with the slot already there that is the state as it stands.
//
// Each set covers every state its step can meet, proved by brute force over the whole state space
// in `zz-last-slot_test.ts`, except for the states with nothing left in the slot to insert. Those
// are a plain last-layer case and fall through to the set the sources themselves defer to: OCLL
// after OCLS and TSLE, a corner-permuting PLL after CPLS, PLL after TTLL.

import { type AlgSet, aufInvariantLookup, defineAlgSet } from "@moishy/algsets";
import {
  type AlgorithmicPhase,
  applyMoves,
  type CaseLookup,
  type CubeState,
  fallThrough,
  formatAlg,
  invert,
  isSolved,
  normalizeOrientation,
  parseAlg,
  regionSolvedAndEO,
  solvedCube,
  type Step,
} from "@moishy/cubing-core";
import { cornersSolvedUpToAUF, ocllLookup, pllLookup } from "./last-layer.ts";
import { frontFrame } from "./last-slot.ts";
import { F2L, F2L_SLOT, F2L_SLOTS, type F2lSlot } from "./f2l.ts";
import {
  bySlot,
  type Mirror,
  MIRROR_SLOTS,
  mirroredToSlot,
  onlyOpen,
  openWithin,
} from "./mirror.ts";

const FR_CORNER = 4, FR_EDGE = 8;
/** The five corner positions a last-slot alg moves: the U layer and the slot's own. */
const FIVE = [0, 1, 2, 3, 4];

type StepOpts = { id?: string; label?: string };
/** `mirror`: which slots the step takes the last slot in (see {@link Mirror}). Default off. */
type MirrorOpts = StepOpts & { mirror?: Mirror };

// --- Goals ---------------------------------------------------------------------

/**
 * Where ZZ's last-slot steps can take over: the cube upright and at most one slot open, that
 * one physically at the front-right. The end condition for the three pairs before them.
 */
export const frontRightOpen: (s: CubeState) => boolean = openWithin(["fr"]);

const allCornersOriented = (s: CubeState) => normalizeOrientation(s).co.every((o) => o === 0);

/** The last-layer corners in a cycle a U turn solves, ignoring their twist: a 2GLL is left. */
export function cornersPermutedUpToAUF(s: CubeState): boolean {
  const n = normalizeOrientation(s);
  return [0, 1, 2, 3].some((k) => [0, 1, 2, 3].every((p) => n.cp[p] === (p + k) % 4));
}

const f2lAndEO = regionSolvedAndEO(F2L);
/** OCLS's goal: F2L, every edge and every corner oriented. */
export const oclsGoal = (s: CubeState): boolean => f2lAndEO(s) && allCornersOriented(s);
/** CPLS's goal: F2L, every edge oriented, the last-layer corners permuted. */
export const cplsGoal = (s: CubeState): boolean => f2lAndEO(s) && cornersPermutedUpToAUF(s);

const f2lButCorner = regionSolvedAndEO({ corners: [5, 6, 7], edges: [4, 5, 6, 7, 8, 9, 10, 11] });
/**
 * TSLE's goal: F2L but for the front-right corner, and every corner oriented — the free one too,
 * so it is either home or in the U layer with its D colour up.
 */
export const tsleGoal = (s: CubeState): boolean => f2lButCorner(s) && allCornersOriented(s);

const f2lEdges = regionSolvedAndEO({ corners: [], edges: [4, 5, 6, 7, 8, 9, 10, 11] });
/** The D-layer corner position not holding its own corner, if exactly one; null if none or more. */
function hole(n: CubeState): number | null {
  const out = [4, 5, 6, 7].filter((p) => n.cp[p] !== p);
  return out.length === 1 ? out[0] : null;
}
/**
 * TSLE's goal when mirrored: every F2L edge in, every corner oriented, and every D-layer
 * corner home but at most one — the open slot's, free in the U layer or in any one D-layer slot.
 */
export const tsleAnySlotGoal = (s: CubeState): boolean => {
  const n = normalizeOrientation(s);
  return f2lEdges(n) && allCornersOriented(n) &&
    [4, 5, 6, 7].filter((p) => n.cp[p] !== p).length <= 1;
};

// --- Recognition -----------------------------------------------------------------

/** Where the open pair's corner and edge are, read in the front-right frame. */
function pair(t: CubeState): string {
  return pairAt(t, FR_CORNER, FR_EDGE);
}
function pairAt(t: CubeState, corner: number, edge: number): string {
  const cs = t.cp.indexOf(corner);
  return `${cs}.${t.co[cs]}/${t.ep.indexOf(edge)}`;
}

function inFrontFrame(read: (t: CubeState) => string): (s: CubeState) => string {
  return (s) => {
    const t = frontFrame(s);
    return t ? read(t) : "?";
  };
}

/**
 * The last-layer corners' arrangement up to a relabelling that a U turn makes. Two arrangements
 * a U turn of the corners alone tells apart are the same CPLS case: what the alg has to fix is the
 * corners' order round the layer, not which of them is at the front.
 */
function cornerCycle(t: CubeState, positions: readonly number[], slotCorner = FR_CORNER): string {
  let best = "";
  for (let k = 0; k < 4; k++) {
    const key = positions.map((p) => t.cp[p] === slotCorner ? "x" : String((t.cp[p] + k) % 4))
      .join("");
    if (!best || key < best) best = key;
  }
  return best;
}

/** OCLS: the pair, and the twist of every corner it can disturb. */
export const oclsSignature = (): (s: CubeState) => string =>
  inFrontFrame((t) => `${pair(t)}/${FIVE.map((p) => t.co[p]).join("")}`);

/** CPLS: the pair, and the order of the last-layer corners. */
export const cplsSignature = (): (s: CubeState) => string =>
  inFrontFrame((t) => `${pair(t)}/${cornerCycle(t, FIVE)}`);

/** TSLE: where the edge is, and the twist of all five free corners. Which corner is where is TTLL's. */
export const tsleSignature = (): (s: CubeState) => string =>
  inFrontFrame((t) => `${t.ep.indexOf(FR_EDGE)}/${FIVE.map((p) => t.co[p]).join("")}`);

/** TTLL: which of the five corners and four edges is where. */
export const ttllSignature = (): (s: CubeState) => string =>
  inFrontFrame((t) => `${FIVE.map((p) => t.cp[p]).join("")}/${t.ep.slice(0, 4).join("")}`);

// --- Other slots -----------------------------------------------------------------
//
// The sets are carried onto another slot by a mirror ({@link mirroredToSlot}). After TSLE on
// another slot that slot's corner is the only piece out of F2L, and a D-layer turn brings its
// slot round to the front-right: TTLL is then the front-right TTLL conjugated by that turn,
// `D2 <ttll> D2` for the back-left.

/** The D-layer turn that brings `slot`'s corner position round to the front-right. */
export function adfFor(slot: F2lSlot): string {
  const at = F2L_SLOT[slot].corners[0];
  if (at === FR_CORNER) return "";
  return ["D", "D'", "D2"].find((m) => applyMoves(solvedCube(), parseAlg(m)).cp[FR_CORNER] === at)!;
}

/** `set` with every alg conjugated by the D-layer turn for `slot` ({@link adfFor}). */
export function adjustedToSlot(set: AlgSet, slot: F2lSlot): AlgSet {
  const adf = adfFor(slot);
  if (!adf) return set;
  const undo = formatAlg(invert(parseAlg(adf)));
  return defineAlgSet({
    id: `${set.id}-${slot}`,
    name: `${set.name ?? set.id} (${slot})`,
    cases: set.cases.map((c) => ({
      id: c.id,
      algs: c.algs.map((v) => `${adf} ${formatAlg(v.moves)} ${undo}`),
    })),
  });
}

/** OCLS at `slot`, read where it stands: the pair, and the twist of the five free corners. */
const oclsAt = (slot: F2lSlot) => (t: CubeState) => {
  const c = F2L_SLOT[slot].corners[0], e = F2L_SLOT[slot].edges[0];
  return `${pairAt(t, c, e)}/${[0, 1, 2, 3, c].map((p) => t.co[p]).join("")}`;
};

/** CPLS at `slot`, read where it stands: the pair, and the order of the last-layer corners. */
const cplsAt = (slot: F2lSlot) => (t: CubeState) => {
  const c = F2L_SLOT[slot].corners[0], e = F2L_SLOT[slot].edges[0];
  return `${pairAt(t, c, e)}/${cornerCycle(t, [0, 1, 2, 3, c], c)}`;
};

/** TSLE at `slot`, read where it stands: the slot's edge, and the twist of the five free corners. */
const tsleAt = (slot: F2lSlot) => (t: CubeState) => {
  const c = F2L_SLOT[slot].corners[0], e = F2L_SLOT[slot].edges[0];
  return `${t.ep.indexOf(e)}/${[0, 1, 2, 3, c].map((p) => t.co[p]).join("")}`;
};

/** TTLL with the hole at `slot`: which of the five corners and four edges is where. */
const ttllAt = (slot: F2lSlot) => (t: CubeState) => {
  const c = F2L_SLOT[slot].corners[0];
  return `${[0, 1, 2, 3, c].map((p) => t.cp[p]).join("")}/${t.ep.slice(0, 4).join("")}`;
};

const holeSlot = (n: CubeState): F2lSlot | null => {
  const p = hole(n);
  return p === null ? null : F2L_SLOTS.find((s) => F2L_SLOT[s].corners[0] === p)!;
};

// --- Steps ---------------------------------------------------------------------

function phase(id: string, goal: (s: CubeState) => boolean, cases: CaseLookup): AlgorithmicPhase {
  return { kind: "algorithmic", id, goal, cases, auf: ["U"] };
}

/**
 * A last-slot step: one alg from the set, or, with nothing left in the slot to insert, from the
 * last-layer set that takes over. The two never both match, since only one of them recognizes a
 * state with the slot open.
 */
function lastSlotStep(
  id: string,
  label: string,
  goal: (s: CubeState) => boolean,
  cases: CaseLookup,
  skip: CaseLookup,
): Step {
  return {
    id,
    label,
    strategies: [{ id, label, phases: [phase(id, goal, fallThrough(cases, skip))] }],
  };
}

/**
 * The set's lookup at `mirror`: as authored for `off`, else one mirrored lookup per slot the
 * mirror takes, chosen by `which` slot the state has open.
 */
function mirroredAt(
  mirror: Mirror | undefined,
  front: CaseLookup,
  at: (slot: F2lSlot) => CaseLookup,
  which: (n: CubeState) => F2lSlot | null,
): CaseLookup {
  return !mirror || mirror === "off" ? front : bySlot(MIRROR_SLOTS[mirror], at, which);
}

/**
 * OCLS as a step (ZZ-C): the last pair in and the corners oriented, after three pairs. With
 * `mirror`, on the front-left slot too, or any slot, by mirroring.
 */
export function oclsStep(ocls: AlgSet, oll: AlgSet, opts: MirrorOpts = {}): Step {
  return lastSlotStep(
    opts.id ?? "ocls",
    opts.label ?? "OCLS",
    oclsGoal,
    mirroredAt(
      opts.mirror,
      aufInvariantLookup(ocls, oclsSignature()),
      (slot) => aufInvariantLookup(mirroredToSlot(ocls, slot), oclsAt(slot)),
      onlyOpen,
    ),
    ocllLookup(oll),
  );
}

/**
 * CPLS as a step (ZZ-D): the last pair in and the corners permuted, after three pairs. With
 * `mirror`, on the front-left slot too, or any slot, by mirroring.
 *
 * With the pair already in there is nothing to insert, and the source has no case for it; any
 * corner-permuting PLL does the job, keyed here on the same corner order.
 */
export function cplsStep(cpls: AlgSet, pll: AlgSet, opts: MirrorOpts = {}): Step {
  const order = (s: CubeState) => cornerCycle(normalizeOrientation(s), [0, 1, 2, 3]);
  return lastSlotStep(
    opts.id ?? "cpls",
    opts.label ?? "CPLS",
    cplsGoal,
    mirroredAt(
      opts.mirror,
      aufInvariantLookup(cpls, cplsSignature()),
      (slot) => aufInvariantLookup(mirroredToSlot(cpls, slot), cplsAt(slot)),
      onlyOpen,
    ),
    aufInvariantLookup(pll, order, (c) => !cornersSolvedUpToAUF(pll.recognitionState(c.id))),
  );
}

/**
 * TSLE as a step (ZZ-CT): the last edge in and every corner oriented, after three pairs.
 *
 * Six of its cases are OCLL (edge in, slot corner untwisted), and the source defers to OCLL for
 * them; so does this.
 *
 * With `mirror` the open slot may be the front-left too, or any slot: the alg is the front-right
 * one mirrored onto it, and {@link ttllStep} at the same mirror turns the D layer to finish.
 */
export function tsleStep(tsle: AlgSet, oll: AlgSet, opts: MirrorOpts = {}): Step {
  const front = !opts.mirror || opts.mirror === "off";
  return lastSlotStep(
    opts.id ?? "tsle",
    opts.label ?? "TSLE",
    front ? tsleGoal : tsleAnySlotGoal,
    mirroredAt(
      opts.mirror,
      aufInvariantLookup(tsle, tsleSignature()),
      (slot) => aufInvariantLookup(mirroredToSlot(tsle, slot), tsleAt(slot)),
      onlyOpen,
    ),
    ocllLookup(oll),
  );
}

/**
 * TTLL as a step (ZZ-CT): the last layer and the slot's corner in one alg, after TSLE. With the
 * corner already home it is a PLL.
 *
 * With `mirror` the hole may be at another D-layer corner: the alg turns the D layer to bring it
 * to the front-right, does the TTLL, and turns it back (`D2 <ttll> D2` for the back-left).
 */
export function ttllStep(ttll: AlgSet, pll: AlgSet, opts: MirrorOpts = {}): Step {
  return lastSlotStep(
    opts.id ?? "ttll",
    opts.label ?? "TTLL",
    isSolved,
    mirroredAt(
      opts.mirror,
      aufInvariantLookup(ttll, ttllSignature()),
      (slot) => aufInvariantLookup(adjustedToSlot(ttll, slot), ttllAt(slot)),
      holeSlot,
    ),
    pllLookup(pll),
  );
}

/**
 * 2GLL as a step (ZZ-D): the ZBLL cases whose corners are already permuted, which is what CPLS
 * leaves — 84 of the 472, plus the four EPLLs for the corners-solved states ZBLL omits.
 */
export function twoGllStep(zbll: AlgSet, pll: AlgSet, opts: StepOpts = {}): Step {
  const id = opts.id ?? "2gll";
  const permuted = (set: AlgSet) => (c: AlgSet["cases"][number]) =>
    cornersPermutedUpToAUF(set.recognitionState(c.id));
  return {
    id,
    label: opts.label ?? "2GLL",
    strategies: [{
      id,
      phases: [phase(
        id,
        isSolved,
        fallThrough(
          aufInvariantLookup(zbll, zbll.signature, permuted(zbll)),
          aufInvariantLookup(pll, pll.signature, permuted(pll)),
        ),
      )],
    }],
  };
}
