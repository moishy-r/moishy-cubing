import { assertEquals } from "@std/assert";
import {
  applyMoves,
  compose,
  type CubeState,
  parseAlg,
  runPhase,
  solvedCube,
} from "@moishy/cubing-core";
import { zbls } from "@moishy/algsets/zbls";
import { openSlots, slotAt } from "./f2l.ts";
import { zblsPhase } from "./last-slot.ts";

const at = (m: string): CubeState => applyMoves(solvedCube(), parseAlg(m));

// Every ZBLS case, moved to each slot and then turned back to the front with the `y`-power a
// solver would use. The FR-authored data must solve all of them. `y2` is not something the
// alignment ever emits, but recognition is frame-normalized and must not care.
//
// The two quarter turns are the ones that broke: `lastSlotSignature` relabelled positions into
// the front frame but read edge orientation as the home frame had it, and a quarter `y` changes
// the reading of an E-slice edge sitting in the U layer. Every case was still *matched* — to
// the wrong case — so 62 of 302 solved at FL and at BR, and all 302 at FR and BL.
Deno.test("zbls recognizes and solves every case at every slot", () => {
  const phase = zblsPhase(zbls);
  for (
    const [slot, toSlot, back, align] of [
      ["fr", "", "", ""],
      ["fl", "y'", "y", "y'"],
      ["br", "y", "y'", "y"],
      ["bl", "y2", "y2", "y2"],
    ] as const
  ) {
    let solved = 0;
    for (const c of zbls.cases) {
      const r = zbls.recognitionState(c.id);
      const s = toSlot ? compose(compose(at(toSlot), r), at(back)) : r;
      assertEquals(openSlots(s), [slot]);
      const aligned = align ? applyMoves(s, parseAlg(align)) : s;
      assertEquals(slotAt(aligned, slot), "fr");
      if (runPhase(phase, aligned)) solved++;
    }
    assertEquals(solved, zbls.cases.length, `zbls cases solved with the ${slot} slot open`);
  }
});
