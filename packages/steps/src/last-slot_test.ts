import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  compose,
  type CubeState,
  parseAlg,
  type Phase,
  regionSolvedAndEO,
  runPhase,
  solvedCube,
} from "@moishy/cubing-core";
import type { AlgSet } from "@moishy/algsets";
import { eoll } from "@moishy/algsets/eoll";
import { sv } from "@moishy/algsets/sv";
import { wv } from "@moishy/algsets/wv";
import { zbls } from "@moishy/algsets/zbls";
import { F2L, openSlots, slotAt } from "./f2l.ts";
import { lastSlotReachable, wvSvExtra, zblsPhase, zblsStep } from "./last-slot.ts";

const at = (m: string): CubeState => applyMoves(solvedCube(), parseAlg(m));

const SLOTS = [
  ["fr", "", "", ""],
  ["fl", "y'", "y", "y'"],
  ["br", "y", "y'", "y"],
  ["bl", "y2", "y2", "y2"],
] as const;

// Every case of `set`, moved to each slot and then turned back to the front with the `y`-power
// a solver would use. FR-authored data must solve all of them. `y2` is not something the
// alignment ever emits, but recognition is frame-normalized and must not care.
function assertSolvedAtEverySlot(set: AlgSet, phase: Phase) {
  for (const [slot, toSlot, back, align] of SLOTS) {
    let solved = 0;
    for (const c of set.cases) {
      const r = set.recognitionState(c.id);
      const s = toSlot ? compose(compose(at(toSlot), r), at(back)) : r;
      assertEquals(openSlots(s), [slot]);
      const aligned = align ? applyMoves(s, parseAlg(align)) : s;
      assertEquals(slotAt(aligned, slot), "fr");
      if (runPhase(phase, aligned)) solved++;
    }
    assertEquals(solved, set.cases.length, `${set.id} cases solved with the ${slot} slot open`);
  }
}

// The two quarter turns are the ones that broke: `lastSlotSignature` relabelled positions into
// the front frame but read edge orientation as the home frame had it, and a quarter `y` changes
// the reading of an E-slice edge sitting in the U layer. Every case was still *matched* — to
// the wrong case — so 62 of 302 solved at FL and at BR, and all 302 at FR and BL.
Deno.test("zbls recognizes and solves every case at every slot", () => {
  assertSolvedAtEverySlot(zbls, zblsPhase(zbls));
});

// WV/SV read the FR *cubies*, so they worked only when the FR pair itself was last: 0 of 27
// each at FL and at BR.
Deno.test("wv and sv recognize and solve every case at every slot", () => {
  const phase = wvSvExtra(wv, sv).steps[0].strategies[0].phases[1];
  assertSolvedAtEverySlot(wv, phase);
  assertSolvedAtEverySlot(sv, phase);
});

// As a core Step, ZBLS has nothing to fall back on: a state it cannot finish fails the solve.
// So cover the whole space rather than the cases the set happens to list. With the cross and
// three pairs in, what ZBLS reads is where the last corner and edge are and how they and the
// four last-layer edges are turned: 15 corner placements x 5 edge slots x 16 even flips.
Deno.test("zblsStep finishes every last-slot state, the last pair already in included", () => {
  const CORNER_SLOTS = [0, 1, 2, 3, 4], EDGE_SLOTS = [0, 1, 2, 3, 8];
  const done = regionSolvedAndEO(F2L);
  const step = zblsStep(zbls, eoll);
  const missed: string[] = [];
  let states = 0, viaEoll = 0;
  for (const cs of CORNER_SLOTS) {
    for (const twist of [0, 1, 2]) {
      for (const es of EDGE_SLOTS) {
        for (let flips = 0; flips < 32; flips++) {
          const flip = EDGE_SLOTS.map((_, i) => (flips >> i) & 1);
          if (flip.reduce((a, b) => a + b, 0) % 2 !== 0) continue;
          const s = solvedCube();
          const cp = [...s.cp], co = [...s.co], ep = [...s.ep], eo = [...s.eo];
          [cp[cs], cp[4]] = [cp[4], cp[cs]];
          [ep[es], ep[8]] = [ep[8], ep[es]];
          co[cs] = twist;
          // Keep the twist total legal with a last-layer corner, which ZBLS does not read.
          co[cs === 0 ? 1 : 0] = (3 - twist) % 3;
          EDGE_SLOTS.forEach((slot, i) => eo[slot] = flip[i]);
          // ...and the permutation parity, likewise: swap two last-layer corners.
          if ((cs !== 4) !== (es !== 8)) {
            const [a, b] = [0, 1, 2, 3].filter((i) => i !== cs);
            [cp[a], cp[b]] = [cp[b], cp[a]];
          }
          const state: CubeState = { ...s, cp, co, ep, eo };
          states++;
          let ok = false;
          for (const strategy of step.strategies) {
            let at: CubeState | null = state;
            for (const phase of strategy.phases) at = at && (runPhase(phase, at)?.endState ?? null);
            if (at && done(at)) {
              ok = true;
              if (strategy.id === "eoll") viaEoll++;
            }
          }
          if (!ok) missed.push(`corner ${cs}.${twist} edge ${es} flips ${flip.join("")}`);
        }
      }
    }
  }
  assertEquals(states, 1200);
  assertEquals(missed, []);
  // Exactly the states whose pair is home: 8 of the 16 flips leave the FR edge itself good.
  assertEquals(viaEoll, 8);
});

Deno.test("lastSlotReachable is one open slot within a y of the front, or none", () => {
  assert(lastSlotReachable(solvedCube()));
  // The inverse of an insert opens its slot and nothing else.
  assert(lastSlotReachable(at("R U R'")), "FR");
  assert(lastSlotReachable(at("L' U L")), "FL");
  assert(lastSlotReachable(at("R' U R")), "BR");
  assert(!lastSlotReachable(at("L U L'")), "BL needs a y2");
  // Physical, not which pair it is: the same BL pair one `y` later is in reach.
  assert(lastSlotReachable(at("L U L' y")), "BL pair, held at a side");
  assert(!lastSlotReachable(at("R U R' L' U L")), "two open");
  assert(!lastSlotReachable(at("R U R' x")), "not held upright");
});
