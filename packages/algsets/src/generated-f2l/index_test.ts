import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  centersSolved,
  type CubeState,
  type Move,
  pieceSignature,
  regionSolved,
  solvedCube,
} from "@moishy/cubing-core";
import { assertValidAlgSet } from "../validate.ts";
import { regionLookup } from "../lookup.ts";
import { f2lBySlot } from "../f2l/index.ts";
import { advancedF2lBySlot } from "../advanced-f2l/index.ts";
import { type F2lSlot, generatedF2lBySlot } from "./index.ts";

const SLOTS = ["fr", "fl", "bl", "br"] as const;
const SC: Record<F2lSlot, number> = { fr: 4, fl: 5, bl: 6, br: 7 };
const SE: Record<F2lSlot, number> = { fr: 8, fl: 9, bl: 10, br: 11 };
const CROSS_EDGES = [4, 5, 6, 7];
const slotSolved = (k: F2lSlot) => regionSolved({ corners: [SC[k]], edges: [SE[k]] });
const AUF: Move[][] = [[], [{ family: "U", amount: 1 }], [{ family: "U", amount: 2 }], [{
  family: "U",
  amount: 3,
}]];

/** Cross + this slot + every other slot that is solved in `s` — the goal an insert has. */
const insertGoal = (slot: F2lSlot, s: CubeState) => {
  const keep = SLOTS.filter((k) => k !== slot && slotSolved(k)(s));
  return regionSolved({
    corners: [SC[slot], ...keep.map((k) => SC[k])],
    edges: [...CROSS_EDGES, SE[slot], ...keep.map((k) => SE[k])],
  });
};

Deno.test("each slot's set is structurally valid", () => {
  for (const slot of SLOTS) {
    const goal = (s: CubeState) =>
      regionSolved({ corners: [], edges: CROSS_EDGES })(s) && slotSolved(slot)(s);
    assertValidAlgSet(generatedF2lBySlot[slot], { goal });
  }
});

// The counts are whatever SpeedCubeDB leaves uncovered per slot; a change means the
// generator, its ranking, or the SpeedCubeDB data moved — all things that should fail here.
Deno.test("generated-f2l has the expected per-slot case counts", () => {
  assertEquals(SLOTS.map((s) => [s, generatedF2lBySlot[s].cases.length]), [
    ["fr", 117],
    ["fl", 119],
    ["bl", 120],
    ["br", 118],
  ]);
});

Deno.test("every primary solves its own derived state: cross, its slot, and every slot it keeps", () => {
  const bad: string[] = [];
  for (const slot of SLOTS) {
    for (const c of generatedF2lBySlot[slot].cases) {
      const r = generatedF2lBySlot[slot].recognitionState(c.id);
      if (!centersSolved(r)) bad.push(`${slot}/${c.id}: state not in the home frame`);
      if (!insertGoal(slot, r)(applyMoves(r, c.algs[0].moves))) {
        bad.push(`${slot}/${c.id}: does not solve`);
      }
    }
  }
  assertEquals(bad, []);
});

// The move rules the generated algs were held to (see the module doc): R L U F u, plus at
// most one y/y'. FL/BL are mirrors, so they read with L where FR has R.
Deno.test("every alg stays inside the generated move set, with at most one rotation", () => {
  const ok = new Set(["R", "L", "U", "F", "u", "y"]);
  for (const slot of SLOTS) {
    for (const c of generatedF2lBySlot[slot].cases) {
      const moves = c.algs[0].moves;
      assert(moves.every((m) => ok.has(m.family)), `${slot}/${c.id}: outside the move set`);
      assert(
        moves.filter((m) => m.family === "y").length <= 1,
        `${slot}/${c.id}: more than one rotation`,
      );
    }
  }
});

// The point of the set: it never competes with SpeedCubeDB. No case here may be one that
// an f2l/advanced-f2l alg for the same slot already solves, at any pre-AUF.
Deno.test("no case is one SpeedCubeDB already solves", () => {
  const overlap: string[] = [];
  for (const slot of SLOTS) {
    const scdb = [...f2lBySlot[slot].cases, ...advancedF2lBySlot[slot].cases].flatMap((c) =>
      c.algs.map((v) => v.moves)
    );
    for (const c of generatedF2lBySlot[slot].cases) {
      const r = generatedF2lBySlot[slot].recognitionState(c.id);
      const goal = insertGoal(slot, r);
      if (AUF.some((pre) => scdb.some((alg) => goal(applyMoves(r, [...pre, ...alg]))))) {
        overlap.push(`${slot}/${c.id}`);
      }
    }
  }
  assertEquals(overlap, []);
});

// Coverage over the state space, through recognition as a method does it: every pair
// placement in every slot, looked up on the pair signature in all three sets at every
// pre-AUF, has an alg that solves it with every unoccupied slot kept.
Deno.test("together with f2l and advanced-f2l, every pair placement in every slot is solved", () => {
  const missing: string[] = [];
  for (const slot of SLOTS) {
    const sig = pieceSignature([SC[slot]], [SE[slot]]);
    const lookups = [f2lBySlot, advancedF2lBySlot, generatedF2lBySlot].map((by) =>
      regionLookup(by[slot], sig)
    );
    for (let cp = 0; cp < 8; cp++) {
      for (let co = 0; co < 3; co++) {
        for (const ep of [0, 1, 2, 3, 8, 9, 10, 11]) {
          for (let eo = 0; eo < 2; eo++) {
            const s = solvedCube();
            const ic = s.cp.indexOf(SC[slot]);
            [s.cp[ic], s.cp[cp]] = [s.cp[cp], s.cp[ic]];
            s.co[cp] = co;
            const ie = s.ep.indexOf(SE[slot]);
            [s.ep[ie], s.ep[ep]] = [s.ep[ep], s.ep[ie]];
            s.eo[ep] = eo;
            if (slotSolved(slot)(s)) continue;
            const goal = insertGoal(slot, s);
            const solved = AUF.some((pre) => {
              const t = applyMoves(s, pre);
              return lookups.some((l) =>
                l.find(t)?.algs.some((v) =>
                  AUF.some((post) => goal(applyMoves(t, [...v.moves, ...post])))
                )
              );
            });
            if (!solved) missing.push(`${slot}: c${cp}o${co}-e${ep}o${eo}`);
          }
        }
      }
    }
  }
  assertEquals(missing, []);
});
