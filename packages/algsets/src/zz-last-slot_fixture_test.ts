// Shared checks for the ZZ last-slot sets (ocls, cpls, tsle, ttll, ble, ejls, l5ep). No tests of its own: each
// set's `index_test.ts` runs these against its data. Named `_test.ts` so it is never published.

import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  compose,
  type CubeState,
  normalizeOrientation,
  parseAlg,
  solvedCube,
} from "@moishy/cubing-core";
import type { AlgSet } from "./define.ts";
import { assertValidAlgSet } from "./validate.ts";

const AUF = ["", "U", "U2", "U'"].map((a) =>
  a ? applyMoves(solvedCube(), parseAlg(a)) : solvedCube()
);

/**
 * Cross and three slots solved, centres home, every edge oriented: what any of these sets may
 * start from. The front-right slot's two pieces, and the last layer, are free.
 */
export function lastSlotStart(s: CubeState): boolean {
  if (s.cn.some((c, i) => c !== i)) return false;
  if (![4, 5, 6, 7, 9, 10, 11].every((e) => s.ep[e] === e)) return false;
  if (![5, 6, 7].every((c) => s.cp[c] === c && s.co[c] === 0)) return false;
  return s.eo.every((o) => o === 0);
}

export interface SetSpec {
  /** Where the set's cases start; checked on every alg's derived state. */
  start: (s: CubeState) => boolean;
  /** What every alg must reach (on the home-framed state). */
  goal: (s: CubeState) => boolean;
  /** Everything about a start state that decides which case it is. */
  key: (s: CubeState) => string;
  /** A terminal set also gets a post-AUF; the others leave it to the next step. */
  terminal: boolean;
  cases: number;
  /**
   * Every start state the set is meant to cover, when that space is small enough to list: then
   * a test checks each is one of the set's cases, so the set is complete.
   */
  space?: () => CubeState[];
}

/** `s`'s key up to AUF on either side: equal for two states of the same case. */
function caseKey(spec: SetSpec, s0: CubeState): string {
  const s = normalizeOrientation(s0);
  let best = "";
  for (const a of AUF) {
    for (const b of AUF) {
      const k = spec.key(compose(compose(a, s), b));
      if (!best || k < best) best = k;
    }
  }
  return best;
}

export function checkSet(set: AlgSet, spec: SetSpec): void {
  Deno.test(`${set.id}: structurally valid, ${spec.cases} cases`, () => {
    assertValidAlgSet(set);
    assertEquals(set.cases.length, spec.cases);
  });

  // Every alg, primary or not, must solve the case its primary defines. Recognition comes from
  // the primary alone, so an alternative that solves some other case would be offered for a
  // state it cannot do.
  Deno.test(`${set.id}: every alg starts where the set starts and reaches its goal`, () => {
    const bad: string[] = [];
    for (const c of set.cases) {
      const r = normalizeOrientation(set.recognitionState(c.id));
      if (!spec.start(r)) bad.push(`${c.id}: primary does not start from a last-slot state`);
      c.algs.forEach((v, i) => {
        const ok = AUF.some((pre) =>
          (spec.terminal ? AUF : [AUF[0]]).some((post) =>
            spec.goal(normalizeOrientation(compose(applyMoves(compose(r, pre), v.moves), post)))
          )
        );
        if (!ok) bad.push(`${c.id} alg ${i + 1}`);
      });
    }
    assertEquals(bad, []);
  });

  if (spec.space) {
    const space = spec.space;
    Deno.test(`${set.id}: covers every state it starts from`, () => {
      const have = new Set(set.cases.map((c) => caseKey(spec, set.recognitionState(c.id))));
      const all = new Set(space().filter(spec.start).map((s) => caseKey(spec, s)));
      assertEquals([...all].filter((k) => !have.has(k)), []);
      assertEquals(all.size, set.cases.length);
    });
  }

  // Distinct cases, not one case under several names: then `cases` really counts cases.
  Deno.test(`${set.id}: no two cases are the same case up to AUF`, () => {
    const seen = new Map<string, string>();
    for (const c of set.cases) {
      const k = caseKey(spec, set.recognitionState(c.id));
      assert(!seen.has(k), `${c.id} is ${seen.get(k)}`);
      seen.set(k, c.id);
    }
  });
}

// --- Goals and keys --------------------------------------------------------------

const FIVE = [0, 1, 2, 3, 4];
const f2l = (s: CubeState) => lastSlotStart(s) && s.cp[4] === 4 && s.co[4] === 0 && s.ep[8] === 8;
export const pairKey = (s: CubeState) =>
  `${s.cp.indexOf(4)}.${s.co[s.cp.indexOf(4)]}/${s.ep.indexOf(8)}`;
export const twists = (s: CubeState) => FIVE.map((p) => s.co[p]).join("");

export const oclsSpec: Omit<SetSpec, "cases"> = {
  start: lastSlotStart,
  goal: (s) => f2l(s) && s.co.every((o) => o === 0),
  key: (s) => `${pairKey(s)}/${twists(s)}`,
  terminal: false,
};

/** The last-layer corners' order, ignoring twist and which of them is in front. */
const cornerOrder = (s: CubeState) => {
  let best = "";
  for (let k = 0; k < 4; k++) {
    const t = FIVE.map((p) => s.cp[p] === 4 ? "x" : String((s.cp[p] + k) % 4)).join("");
    if (!best || t < best) best = t;
  }
  return best;
};
export const cplsSpec: Omit<SetSpec, "cases"> = {
  start: lastSlotStart,
  goal: (s) =>
    f2l(s) && [0, 1, 2, 3].some((k) => [0, 1, 2, 3].every((p) => s.cp[p] === (p + k) % 4)),
  key: (s) => `${pairKey(s)}/${cornerOrder(s)}`,
  terminal: false,
};

export const tsleSpec: Omit<SetSpec, "cases"> = {
  start: lastSlotStart,
  goal: (s) => lastSlotStart(s) && s.ep[8] === 8 && s.co.every((o) => o === 0),
  key: (s) => `${s.ep.indexOf(8)}/${twists(s)}`,
  terminal: false,
};

export const ttllSpec: Omit<SetSpec, "cases"> = {
  start: (s) => lastSlotStart(s) && s.ep[8] === 8 && s.co.every((o) => o === 0),
  goal: (s) =>
    s.cp.every((c, i) => c === i) && s.co.every((o) => !o) && s.ep.every((e, i) => e === i) &&
    s.eo.every((o) => !o),
  key: (s) => `${FIVE.map((p) => s.cp[p]).join("")}/${s.ep.slice(0, 4).join("")}`,
  terminal: true,
};

// --- The smaller sets, whose whole space is listed ---------------------------------

/** Every ordering of `xs`. */
function orderings<T>(xs: T[]): T[][] {
  return xs.length <= 1
    ? [xs]
    : xs.flatMap((x, i) =>
      orderings([...xs.slice(0, i), ...xs.slice(i + 1)]).map((o) => [x, ...o])
    );
}
const oddOrdering = (p: number[]) => {
  let n = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) n++;
  return n % 2 === 1;
};
/** Every twist of the four last-layer corners. */
const LL_TWISTS = Array.from(
  { length: 81 },
  (_, n) => [n % 3, (n / 3 | 0) % 3, (n / 9 | 0) % 3, (n / 27 | 0) % 3],
);
/** The four last-layer edges and the front-right one, in the U layer and that slot (positions 0-3, 8). */
const FIVE_EDGES = [0, 1, 2, 3, 8];

/** A solved cube with these last-layer and slot pieces; corners swapped to keep it legal. */
function withPieces(twist: number[], slotTwist: number, edges: number[]): CubeState {
  const s = solvedCube();
  twist.forEach((t, i) => s.co[i] = t);
  s.co[4] = slotTwist;
  FIVE_EDGES.forEach((pos, i) => s.ep[pos] = edges[i]);
  if (oddOrdering(edges)) [s.cp[0], s.cp[1]] = [s.cp[1], s.cp[0]];
  return s;
}
const legalTwist = (twist: number[], slotTwist: number) =>
  (twist.reduce((a, b) => a + b, 0) + slotTwist) % 3 === 0;

export const bleSpec: Omit<SetSpec, "cases"> = {
  start: (s) => lastSlotStart(s) && s.cp[4] === 4 && s.co[4] === 0 && s.ep.indexOf(8) < 4,
  goal: oclsSpec.goal,
  key: (s) => `${s.ep.indexOf(8)}/${twists(s)}`,
  terminal: false,
  space: () =>
    LL_TWISTS.filter((t) => legalTwist(t, 0)).flatMap((t) =>
      orderings(FIVE_EDGES).map((e) => withPieces(t, 0, e))
    ),
};

export const ejlsSpec: Omit<SetSpec, "cases"> = {
  start: (s) => lastSlotStart(s) && s.cp[4] === 4 && s.co[4] !== 0 && s.ep[8] === 8,
  goal: oclsSpec.goal,
  key: twists,
  terminal: false,
  space: () =>
    [1, 2].flatMap((slot) =>
      LL_TWISTS.filter((t) => legalTwist(t, slot)).map((t) => withPieces(t, slot, FIVE_EDGES))
    ),
};

export const l5epSpec: Omit<SetSpec, "cases"> = {
  // Corners solved up to a U turn: a terminal case's state carries the turn its alg ends on.
  start: (s) =>
    lastSlotStart(s) && s.cp[4] === 4 && s.co.every((o) => !o) && s.ep.indexOf(8) < 4 &&
    [0, 1, 2, 3].some((k) => [0, 1, 2, 3].every((p) => s.cp[p] === (p + k) % 4)),
  goal: ttllSpec.goal,
  key: (s) => `${s.cp.slice(0, 4).join("")}/${FIVE_EDGES.map((p) => s.ep[p]).join(",")}`,
  terminal: true,
  space: () =>
    orderings(FIVE_EDGES).filter((e) => !oddOrdering(e)).map((e) => withPieces([0, 0, 0, 0], 0, e)),
};
