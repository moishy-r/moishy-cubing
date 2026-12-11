import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  createAlgSpeedCostModel,
  parseAlg,
  regionSolved,
  runPhase,
  solvedCube,
} from "@moishy/cubing-core";
import { crossPlus, F2L_SLOTS, slotSolved, XCROSS_MOVES, xcrossStrategies } from "../mod.ts";

const SPEED = createAlgSpeedCostModel();
const SCRAMBLE = "B2 L2 D' B2 D2 R2 U B2 U2 R2 F2 L' U' F' L2 B U2 R' D' F2";

Deno.test("xcrossStrategies: one per slot, each building the cross plus its own pair", () => {
  const strategies = xcrossStrategies({ costModel: SPEED });
  assertEquals(strategies.map((s) => s.id), F2L_SLOTS.map((s) => `xcross-${s}`));
  const start = applyMoves(solvedCube(), parseAlg(SCRAMBLE));
  for (const [i, slot] of F2L_SLOTS.entries()) {
    const seg = runPhase(strategies[i].phases[0], start, { costModel: SPEED });
    assert(seg, `no X-cross found for ${slot}`);
    assert(regionSolved(crossPlus([slot]))(seg.endState), `${slot}: goal not reached`);
    assert(slotSolved(slot)(seg.endState), `${slot}: its own pair is not the one placed`);
    assert(seg.moves.every((m) => XCROSS_MOVES.includes(m.family)), `${slot}: off-set move`);
    // 12 is the search cap.
    assert(seg.moves.length <= 12, `${slot}: ${seg.moves.length} moves`);
  }
});
