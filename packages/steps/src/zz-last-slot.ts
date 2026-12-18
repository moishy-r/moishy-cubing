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
// steps can align with a `y`; these cannot.) So each follows {@link f2lThreePairStep} with
// {@link frontRightOpen} as its end condition. Recognition reads the case in the front-right
// frame ({@link frontFrame}) like the other last-slot sets; with the slot already there that is
// the state as it stands.
//
// Each set covers every state its step can meet, proved by brute force over the whole state space
// in `zz-last-slot_test.ts`, except for the states with nothing left in the slot to insert. Those
// are a plain last-layer case and fall through to the set the sources themselves defer to: OCLL
// after OCLS and TSLE, a corner-permuting PLL after CPLS, PLL after TTLL.

import { type AlgSet, aufInvariantLookup } from "@moishy/algsets";
import {
  type AlgorithmicPhase,
  type CaseLookup,
  type CubeState,
  fallThrough,
  isSolved,
  normalizeOrientation,
  regionSolvedAndEO,
  type Step,
} from "@moishy/cubing-core";
import { cornersSolvedUpToAUF, ocllLookup, pllLookup } from "./last-layer.ts";
import { frontFrame } from "./last-slot.ts";
import { F2L, openSlots, slotAt } from "./f2l.ts";

const FR_CORNER = 4, FR_EDGE = 8;
/** The five corner positions a last-slot alg moves: the U layer and the slot's own. */
const FIVE = [0, 1, 2, 3, 4];

type StepOpts = { id?: string; label?: string };

// --- Goals ---------------------------------------------------------------------

/**
 * Where ZZ's last-slot steps can take over: the cube upright and at most one slot open, that
 * one physically at the front-right. The end condition for the three pairs before them.
 */
export function frontRightOpen(s: CubeState): boolean {
  if (s.cn[0] !== 0) return false;
  const open = openSlots(s);
  return open.length === 0 || (open.length === 1 && slotAt(s, open[0]) === "fr");
}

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

// --- Recognition -----------------------------------------------------------------

/** Where the open pair's corner and edge are, read in the front-right frame. */
function pair(t: CubeState): string {
  const cs = t.cp.indexOf(FR_CORNER);
  return `${cs}.${t.co[cs]}/${t.ep.indexOf(FR_EDGE)}`;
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
function cornerCycle(t: CubeState, positions: readonly number[]): string {
  let best = "";
  for (let k = 0; k < 4; k++) {
    const key = positions.map((p) => t.cp[p] === FR_CORNER ? "x" : String((t.cp[p] + k) % 4))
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

/** OCLS as a step (ZZ-C): the last pair in and the corners oriented, after three pairs. */
export function oclsStep(ocls: AlgSet, oll: AlgSet, opts: StepOpts = {}): Step {
  return lastSlotStep(
    opts.id ?? "ocls",
    opts.label ?? "OCLS",
    oclsGoal,
    aufInvariantLookup(ocls, oclsSignature()),
    ocllLookup(oll),
  );
}

/**
 * CPLS as a step (ZZ-D): the last pair in and the corners permuted, after three pairs.
 *
 * With the pair already in there is nothing to insert, and the source has no case for it; any
 * corner-permuting PLL does the job, keyed here on the same corner order.
 */
export function cplsStep(cpls: AlgSet, pll: AlgSet, opts: StepOpts = {}): Step {
  const order = (s: CubeState) => cornerCycle(normalizeOrientation(s), [0, 1, 2, 3]);
  return lastSlotStep(
    opts.id ?? "cpls",
    opts.label ?? "CPLS",
    cplsGoal,
    aufInvariantLookup(cpls, cplsSignature()),
    aufInvariantLookup(pll, order, (c) => !cornersSolvedUpToAUF(pll.recognitionState(c.id))),
  );
}

/**
 * TSLE as a step (ZZ-CT): the last edge in and every corner oriented, after three pairs.
 *
 * Six of its cases are OCLL (edge in, slot corner untwisted), and the source defers to OCLL for
 * them; so does this.
 */
export function tsleStep(tsle: AlgSet, oll: AlgSet, opts: StepOpts = {}): Step {
  return lastSlotStep(
    opts.id ?? "tsle",
    opts.label ?? "TSLE",
    tsleGoal,
    aufInvariantLookup(tsle, tsleSignature()),
    ocllLookup(oll),
  );
}

/**
 * TTLL as a step (ZZ-CT): the last layer and the slot's corner in one alg, after TSLE. With the
 * corner already home it is a PLL.
 */
export function ttllStep(ttll: AlgSet, pll: AlgSet, opts: StepOpts = {}): Step {
  return lastSlotStep(
    opts.id ?? "ttll",
    opts.label ?? "TTLL",
    isSolved,
    aufInvariantLookup(ttll, ttllSignature()),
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
