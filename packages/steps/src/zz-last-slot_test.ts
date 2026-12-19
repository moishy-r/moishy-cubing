import { assert, assertEquals } from "@std/assert";
import { type CubeState, isSolved, runPhase, solvedCube, type Step } from "@moishy/cubing-core";
import { cpls } from "@moishy/algsets/cpls";
import { ocls } from "@moishy/algsets/ocls";
import { oll } from "@moishy/algsets/oll";
import { pll } from "@moishy/algsets/pll";
import { tsle } from "@moishy/algsets/tsle";
import { ttll } from "@moishy/algsets/ttll";
import { zbll } from "@moishy/algsets/zbll";
import { F2L_SLOT, F2L_SLOTS } from "./f2l.ts";
import { openWithin } from "./mirror.ts";
import {
  adfFor,
  cornersPermutedUpToAUF,
  cplsGoal,
  cplsStep,
  oclsGoal,
  oclsStep,
  tsleAnySlotGoal,
  tsleGoal,
  tsleStep,
  ttllStep,
  twoGllStep,
} from "./zz-last-slot.ts";

// Every state each step can meet, built directly: the cross, the other three slots and every
// edge's orientation solved; the front-right pair's pieces and the last layer free within what the
// step's precondition allows. Each test runs the real step — its alignment, its lookup, its
// fall-through — on every one of them, so "the set covers every case" is checked end to end.

const parity = (p: number[]) => {
  let n = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) n++;
  return n & 1;
};
function perms(a: number[]): number[][] {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]));
}
/** Twists of the five free corner positions that a real cube can have. */
const TWISTS: number[][] = [];
for (let a = 0; a < 243; a++) {
  const v = [0, 1, 2, 3, 4].map((i) => Math.floor(a / 3 ** i) % 3);
  if (v.reduce((x, y) => x + y, 0) % 3 === 0) TWISTS.push(v);
}
const EDGE_POS = [0, 1, 2, 3, 8];

/** Corners for positions 0-4, twists for them, edges for positions 0-3 and 8; parity fixed up. */
function state(corners: number[], twists: number[], edges: number[]): CubeState {
  const s = solvedCube();
  corners.forEach((c, i) => (s.cp[i] = c, s.co[i] = twists[i]));
  EDGE_POS.forEach((p, i) => s.ep[p] = edges[i]);
  if (parity(s.cp) !== parity(s.ep)) {
    const [a, b] = [0, 1, 2, 3].filter((p) => s.ep[p] !== 8);
    [s.ep[a], s.ep[b]] = [s.ep[b], s.ep[a]];
  }
  return s;
}
/** `pieces` with `piece` put at index `at`. */
const placed = (pieces: number[], piece: number, at: number) => [
  ...pieces.slice(0, at),
  piece,
  ...pieces.slice(at),
];

/** The pair anywhere, every twist; with `orders`, every arrangement of the LL corners too. */
function lastSlotStates(orders: boolean): CubeState[] {
  const out: CubeState[] = [];
  for (let c = 0; c < 5; c++) {
    for (let e = 0; e < 5; e++) {
      for (const ll of orders ? perms([0, 1, 2, 3]) : [[0, 1, 2, 3]]) {
        for (const tw of orders ? TWISTS.filter((t) => t.every((x, i) => i === c || !x)) : TWISTS) {
          out.push(state(placed(ll, 4, c), tw, placed([0, 1, 2, 3], 8, e)));
        }
      }
    }
  }
  return out;
}

/** Runs each strategy's phases in turn; true if any strategy reaches `goal`. */
function solves(step: Step, s: CubeState, goal: (s: CubeState) => boolean): boolean {
  if (goal(s)) return true;
  for (const strategy of step.strategies) {
    let cur: CubeState | null = s;
    for (const phase of strategy.phases) {
      const seg = runPhase(phase, cur);
      if (!seg) {
        cur = null;
        break;
      }
      cur = seg.endState;
    }
    if (cur && goal(cur)) return true;
  }
  return false;
}

function coverage(step: Step, states: CubeState[], goal: (s: CubeState) => boolean) {
  const failed = states.filter((s) => !solves(step, s, goal));
  assertEquals(failed.length, 0, `${failed.length} of ${states.length} unsolved`);
}

Deno.test("OCLS: every last-slot state ends with F2L in and the corners oriented", () => {
  coverage(oclsStep(ocls, oll), lastSlotStates(false), oclsGoal);
});

Deno.test("CPLS: every last-slot state ends with F2L in and the corners permuted", () => {
  coverage(cplsStep(cpls, pll), lastSlotStates(true), cplsGoal);
});

Deno.test("TSLE: every state with the edge and corner free ends with every corner oriented", () => {
  coverage(tsleStep(tsle, oll), lastSlotStates(false), tsleGoal);
});

Deno.test("TTLL: every post-TSLE state is solved", () => {
  const states: CubeState[] = [];
  for (const corners of perms([0, 1, 2, 3, 4])) {
    for (const edges of perms([0, 1, 2, 3])) {
      if (parity(corners) === parity(edges)) {
        states.push(state(corners, [0, 0, 0, 0, 0], [...edges, 8]));
      }
    }
  }
  assertEquals(states.length, 1440);
  coverage(ttllStep(ttll, pll), states, isSolved);
});

Deno.test("2GLL: every last layer with the corners permuted is solved", () => {
  const states: CubeState[] = [];
  for (let k = 0; k < 4; k++) {
    for (const tw of TWISTS.filter((t) => t[4] === 0)) {
      const corners = [0, 1, 2, 3].map((p) => (p + k) % 4).concat(4);
      for (const edges of perms([0, 1, 2, 3])) {
        if (parity(corners) === parity(edges)) states.push(state(corners, tw, [...edges, 8]));
      }
    }
  }
  assert(states.every(cornersPermutedUpToAUF));
  const step = twoGllStep(zbll, pll);
  assertEquals(states.filter((s) => !solves(step, s, isSolved)).length, 0);
});

// --- Any slot (ZZ-CT) ------------------------------------------------------------
//
// The same state spaces with the open slot at each of the four: the slot's corner and edge, the
// last layer's corners and edges, free. A mirrored or turned set is only right if it solves every
// one of them, so this is the check on the mirroring itself, not just on recognition.

/** `state`, with the slot's corner and edge positions in place of the front-right's. */
function stateAt(slot: string, corners: number[], twists: number[], edges: number[]): CubeState {
  const { corners: [c], edges: [e] } = F2L_SLOT[slot as keyof typeof F2L_SLOT];
  const cpos = [0, 1, 2, 3, c], epos = [0, 1, 2, 3, e];
  const s = solvedCube();
  corners.forEach((k, i) => (s.cp[cpos[i]] = k === 4 ? c : k, s.co[cpos[i]] = twists[i]));
  edges.forEach((k, i) => s.ep[epos[i]] = k === 8 ? e : k);
  if (parity(s.cp) !== parity(s.ep)) {
    const [a, b] = [0, 1, 2, 3].filter((p) => s.ep[p] < 4);
    [s.ep[a], s.ep[b]] = [s.ep[b], s.ep[a]];
  }
  return s;
}

Deno.test("adfFor: the D turn that brings each slot's corner to the front-right", () => {
  assertEquals(F2L_SLOTS.map(adfFor), ["", "D", "D2", "D'"]);
});

/** {@link lastSlotStates} with the open slot at `slot`. */
function lastSlotStatesAt(slot: string, orders: boolean): CubeState[] {
  const out: CubeState[] = [];
  for (let c = 0; c < 5; c++) {
    for (let e = 0; e < 5; e++) {
      for (const ll of orders ? perms([0, 1, 2, 3]) : [[0, 1, 2, 3]]) {
        for (const tw of orders ? TWISTS.filter((t) => t.every((x, i) => i === c || !x)) : TWISTS) {
          out.push(stateAt(slot, placed(ll, 4, c), tw, placed([0, 1, 2, 3], 8, e)));
        }
      }
    }
  }
  return out;
}

for (const slot of F2L_SLOTS) {
  Deno.test(`OCLS mirrored to all: every state with the ${slot} slot free ends oriented`, () => {
    coverage(oclsStep(ocls, oll, { mirror: "all" }), lastSlotStatesAt(slot, false), oclsGoal);
  });
  Deno.test(`CPLS mirrored to all: every state with the ${slot} slot free ends permuted`, () => {
    coverage(cplsStep(cpls, pll, { mirror: "all" }), lastSlotStatesAt(slot, true), cplsGoal);
  });
}

Deno.test("mirroring left takes the front slots and no back one", () => {
  const step = tsleStep(tsle, oll, { mirror: "left" });
  const front = lastSlotStatesAt("fl", false), back = lastSlotStatesAt("bl", false);
  coverage(step, front, tsleAnySlotGoal);
  // A back slot is out of reach: only the states with nothing to insert (OCLL) solve.
  const solved = back.filter((s) => solves(step, s, tsleAnySlotGoal));
  assert(solved.length > 0 && solved.length < back.length / 10, `${solved.length} solved`);
});

for (const slot of F2L_SLOTS) {
  Deno.test(`TSLE any slot: every state with the ${slot} slot free ends with every corner oriented`, () => {
    const states: CubeState[] = [];
    for (let c = 0; c < 5; c++) {
      for (let e = 0; e < 5; e++) {
        for (const tw of TWISTS) {
          states.push(stateAt(slot, placed([0, 1, 2, 3], 4, c), tw, placed([0, 1, 2, 3], 8, e)));
        }
      }
    }
    assert(states.every(openWithin(F2L_SLOTS)));
    coverage(tsleStep(tsle, oll, { mirror: "all" }), states, tsleAnySlotGoal);
  });

  Deno.test(`TTLL any slot: every post-TSLE state with the ${slot} corner free is solved`, () => {
    const states: CubeState[] = [];
    for (const corners of perms([0, 1, 2, 3, 4])) {
      for (const edges of perms([0, 1, 2, 3])) {
        if (parity(corners) === parity(edges)) {
          states.push(stateAt(slot, corners, [0, 0, 0, 0, 0], [...edges, 8]));
        }
      }
    }
    assertEquals(states.length, 1440);
    coverage(ttllStep(ttll, pll, { mirror: "all" }), states, isSolved);
  });
}
