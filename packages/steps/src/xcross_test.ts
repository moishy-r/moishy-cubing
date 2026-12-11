import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  createAlgSpeedCostModel,
  parseAlg,
  regionSolved,
  runPhase,
  solvedCube,
} from "@moishy/cubing-core";
import {
  crossPairsSearch,
  crossPairsStrategies,
  crossPlus,
  F2L_SLOTS,
  slotSolved,
  XCROSS_MOVES,
  xcrossStrategies,
} from "../mod.ts";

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

Deno.test("crossPairsStrategies: every choice of slots, and the fallback sizes as higher tiers", () => {
  assertEquals(crossPairsStrategies(2).map((s) => s.id), [
    "xxcross-fr-fl",
    "xxcross-fr-bl",
    "xxcross-fr-br",
    "xxcross-fl-bl",
    "xxcross-fl-br",
    "xxcross-bl-br",
  ]);
  const tiers = crossPairsStrategies(3, { fallback: true }).map((
    s,
  ) => [s.id.split("-")[0], s.tier ?? 0]);
  assertEquals(tiers.filter(([, t]) => t === 0).length, 4);
  assert(tiers.every(([id, t]) => id === ["xxxcross", "xxcross", "xcross"][t as number]));
});

Deno.test("crossPairsSearch: an XXcross places both its pairs", () => {
  const start = applyMoves(solvedCube(), parseAlg(SCRAMBLE));
  const seg = runPhase(crossPairsSearch(["fr", "bl"], { costModel: SPEED }), start, {
    costModel: SPEED,
  });
  assert(seg, "no XXcross found");
  assert(regionSolved(crossPlus(["fr", "bl"]))(seg.endState));
});
