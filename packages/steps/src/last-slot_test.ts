import { assertEquals } from "@std/assert";
import {
  applyMoves,
  compose,
  type CubeState,
  parseAlg,
  type Phase,
  runPhase,
  solvedCube,
} from "@moishy/cubing-core";
import type { AlgSet } from "@moishy/algsets";
import { sv } from "@moishy/algsets/sv";
import { wv } from "@moishy/algsets/wv";
import { zbls } from "@moishy/algsets/zbls";
import { openSlots, slotAt } from "./f2l.ts";
import { wvSvExtra, zblsPhase } from "./last-slot.ts";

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
  const phase = wvSvExtra(wv, sv).strategies[0].phases[1];
  assertSolvedAtEverySlot(wv, phase);
  assertSolvedAtEverySlot(sv, phase);
});
