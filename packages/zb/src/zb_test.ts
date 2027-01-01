import { ble as bleCases } from "@moishy/algsets/ble";
import { collEpll as collCases } from "@moishy/algsets/coll-epll";
import { ejls as ejlsCases } from "@moishy/algsets/ejls";
import { l5ep as l5epCases } from "@moishy/algsets/l5ep";
import { formatAlg, invert } from "@moishy/cubing-core";
import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  isSolved,
  parseAlg,
  regionSolved,
  regionSolvedAndEO,
  solvedCube,
  type SolveResult,
  type SolverSettings,
} from "@moishy/cubing-core";
import {
  CROSS,
  F2L,
  heldOpenSlot,
  lastSlotReachable,
  llOriented,
  MIRROR_SLOTS,
  solvedSlotCount,
} from "@moishy/steps";
import { zb, zbDefinition } from "../mod.ts";

// CFOP's twenty, fixed so a failure is reproducible and the two methods are comparable.
const SCRAMBLES = [
  "D2 F2 U2 R2 B2 D B2 U' L2 D' L2 F' R' U2 B U2 F' L' B2 R2",
  "B2 L2 D' B2 D2 R2 U B2 U2 R2 F2 L' U' F' L2 B U2 R' D' F2",
  "F' L2 U2 F2 D2 F R2 F' U2 B' R2 U' L' B2 D2 R' F2 D2 L U'",
  "U2 R2 B2 U' F2 D' F2 U2 R2 U' B' L' D2 B2 R U' L2 F' R2 D",
  "R2 F2 U R2 D' B2 D F2 U' R2 B2 L' B' D2 F U' L2 B' R U2 L",
  "L2 D2 B2 R2 D' L2 U B2 U2 F2 D' R' F' U B2 L D' B' R2 U2 F",
  "B2 D2 L2 F2 U' B2 U2 F2 U' R2 U L D B' L2 F' R' U2 B D' L'",
  "F2 U2 R2 D B2 D' F2 R2 U' L2 F2 R' D' B U2 L F' U B2 R' D2",
  "U' R2 D2 F2 L2 U' B2 U2 L2 D R2 F' L D' R B2 U' F2 L' B' U2",
  "D B2 U2 F2 R2 U' L2 D' B2 U2 R2 F' D L' B D2 R U2 F' L2 D'",
  "R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'",
  "U F2 D2 L2 B2 U' F2 D' R2 U2 B2 L' F' D B2 R' U L2 D2 F' R",
  "B2 R2 F2 D' L2 D B2 U' F2 L2 U2 R' B U2 L' D F2 R' B2 D' L",
  "D2 L2 F2 U B2 U' R2 D' F2 U2 L2 B' R D2 F' L U' B2 R2 F D",
  "F2 D2 B2 L' U2 L' B2 R B2 R2 U2 B U' F' D2 R B' U L2 F2 D",
  "U2 B2 L2 D R2 U' B2 D2 F2 L2 D' R' U F' R2 B D2 L' F U B2",
  "L2 U2 F2 R' D2 R' F2 L B2 L2 D2 F' U B' D2 L U2 R' F2 D L'",
  "R2 D2 F2 L2 U' F2 D B2 U2 R2 D' L' B U2 F R' D' B2 L F2 U",
  "B2 U' L2 D' F2 U2 B2 R2 U B2 L2 F' D R' B2 U2 L' D2 F U' R",
  "F2 R2 D B2 U' L2 U2 F2 D' R2 B2 L' D' F R2 U B' L2 D2 R U2",
];

// A scramble where Winter/Summer Variation fires and wins.
const WV_SCRAMBLE = "L' D' L' U2 D2 R D F2 R' U2 R' D' B' D F U2 R' B' L2 D";

const crossSolved = regionSolved(CROSS);
const zblsDone = regionSolvedAndEO(F2L);

const LOOKAHEAD = zbDefinition.recommendedSettings!.lookahead!;
const depth = (n: number): SolverSettings => ({ lookahead: { ...LOOKAHEAD, depth: n } });

function assertSolves(scramble: string, res: SolveResult, what: string) {
  assert(res.solved, `unsolved (${what}): "${scramble}"`);
  const framed = applyMoves(applyMoves(solvedCube(), parseAlg(scramble)), res.orientation);
  assert(isSolved(applyMoves(framed, res.solution)), `wrong solution (${what}): "${scramble}"`);
}

const segment = (res: SolveResult, id: string) => res.segments.find((s) => s.unitId === id);

Deno.test("the method definition is the shape ZB describes", () => {
  assertEquals(zbDefinition.id, "zb");
  // ZBLS and ZBLL are core steps here, and separate ones. In CFOP they are opt-ins. F2L-1 and
  // ZBLS are listed once per value of the `zblsMirror` technique; a solve keeps one of each.
  assertEquals(
    [...new Set(zbDefinition.steps.map((s) => s.id))],
    ["cross", "f2l", "zbls", "zbll"],
  );
  assertEquals(zb.techniques(), {
    zblsMirror: "off",
    wvSvMirror: "off",
    bleMirror: "off",
    ejlsMirror: "off",
    l5epMirror: "off",
  });
  assertEquals(zbDefinition.replacements?.map((r) => [r.id, r.mode]), [
    ["xcross", "force"],
    ["xxcross", "force"],
    ["ocllPll", "force"],
    ["collEpll", "force"],
  ]);
  // WV/SV splices into ZBLS; the half-done-slot extras into F2L-1, whose routes end where ZBLS
  // starts (see zb.ts).
  assertEquals(zbDefinition.extras?.map((e) => [e.id, e.region]), [
    ["winterSummerVariation", ["zbls", "zbll"]],
    ["ble", ["f2l", "zbll"]],
    ["ejls", ["f2l", "zbll"]],
    ["collL5ep", ["f2l", "zbll"]],
  ]);
  // How far to look ahead is the caller's decision; the default stays where every method's is.
  assertEquals(LOOKAHEAD.depth, 1);
});

// Lookahead is a preference, so every depth has to solve, off included: with it off nothing
// steers F2L-1 towards a slot ZBLS can reach, and only that step's own goal guarantees it.
for (const n of [0, 1, 2, 3]) {
  Deno.test(`ZB solves with lookahead ${n}, and every step does the job it claims`, async () => {
    for (const scramble of SCRAMBLES) {
      const res = await zb.solve(scramble, depth(n));
      assertSolves(scramble, res, `lookahead ${n}`);
      assertEquals(res.segments.map((s) => s.unitId), ["cross", "f2l", "zbls", "zbll"]);
      const after = (id: string) => segment(res, id)!.phases.at(-1)!.endState;
      assert(crossSolved(after("cross")), `cross not solved: "${scramble}"`);
      assert(crossSolved(after("f2l")), `F2L-1 broke the cross: "${scramble}"`);
      assertEquals(segment(res, "f2l")!.phases.length, 3, "three pairs, one alg each");
      assert(solvedSlotCount(after("f2l")) >= 3, `F2L-1 left a pair out: "${scramble}"`);
      assert(lastSlotReachable(after("f2l")), `F2L-1 left a slot out of reach: "${scramble}"`);
      assert(zblsDone(after("zbls")), `ZBLS left the slot or an edge: "${scramble}"`);
    }
  });
}

// One of 120 random solves with lookahead off ended F2L-1 with the cube tipped on its side,
// where no `y` reaches the slot, and stopped there.
Deno.test("F2L-1 never hands ZBLS a tipped cube", async () => {
  const scramble = "R D L' F L' U R F2 U' L2 D' R B' F2 U' F2 L B F' R'";
  assertSolves(scramble, await zb.solve(scramble, depth(0)), "lookahead 0");
});

// Nothing to insert and edges still flipped: no ZBLS case exists for it, so EOLL answers.
Deno.test("inputs with the first two layers already done solve", async () => {
  const fixed: SolverSettings = { colorNeutrality: "fixed" };
  for (const scramble of ["", "U", "F R U R' U' F'", "R U R' U R U2 R'", "R U R'", "L U L'"]) {
    assertSolves(scramble, await zb.solve(scramble, fixed), "nearly solved");
  }
  const res = await zb.solve("F R U R' U' F'", fixed);
  assertEquals(segment(res, "zbls")?.strategyId, "eoll");
});

Deno.test("ocllPll and collEpll replace ZBLL on every solve, in two looks", async () => {
  const looks = { ocllPll: ["ocll", "pll"], collEpll: ["coll", "epll"] };
  for (const [id, phases] of Object.entries(looks)) {
    for (const scramble of SCRAMBLES) {
      const res = await zb.solve(scramble, { replacements: { [id]: { enabled: true } } });
      assertSolves(scramble, res, id);
      // The unit's two looks are steps of its own, one segment each.
      assertEquals(res.segments.map((s) => s.unitId), ["cross", "f2l", "zbls", id, id]);
      assertEquals(res.segments.slice(3).map((s) => s.stepId), phases);
      assert(llOriented(res.segments[3].phases[0].endState), `${id}: "${scramble}"`);
    }
  }
});

Deno.test("X-cross and XXcross build their pairs, and F2L-1 fills in the rest", async () => {
  // These check what the units build, so drop the expensive peek from the cross into F2L-1.
  const lookahead = {
    ...LOOKAHEAD,
    scope: LOOKAHEAD.scope!.filter(([a]) => a !== "cross"),
  };
  for (const [id, pairs, count] of [["xcross", 1, 4], ["xxcross", 2, 2]] as const) {
    for (const scramble of SCRAMBLES.slice(0, count)) {
      const res = await zb.solve(scramble, {
        lookahead,
        replacements: { [id]: { enabled: true } },
      });
      assertSolves(scramble, res, id);
      const first = res.segments[0];
      assertEquals(first.unitId, id);
      const built = first.strategyId.startsWith("xxcross") ? 2 : 1;
      assert(built <= pairs && solvedSlotCount(first.phases[0].endState) >= built);
      assertEquals(res.segments.slice(1).map((s) => s.unitId), ["f2l", "zbls", "zbll"]);
    }
  }
});

// Needs the edges oriented before the last insert and then has to be cheaper: 2 solves of
// 120. So one scramble where it is known to win, and "never dearer" over a few more.
Deno.test("Winter/Summer Variation finishes the solve when it is cheaper, and only then", async () => {
  const on: SolverSettings = { extras: { winterSummerVariation: { enabled: true } } };
  const res = await zb.solve(WV_SCRAMBLE, on);
  assertSolves(WV_SCRAMBLE, res, "WV/SV");
  const segs = res.segments.filter((s) => s.unitId === "winterSummerVariation");
  assert(segs.length > 0, "WV/SV did not fire");
  // The interrupted ZBLS (when the split is not at its very start), then WV/SV, then PLL.
  assertEquals(segs.map((s) => s.stepId).filter((s) => s !== "zbls"), ["wvSv", "pll"]);
  for (const scramble of [WV_SCRAMBLE, ...SCRAMBLES.slice(0, 6)]) {
    const [off, with_] = [await zb.solve(scramble), await zb.solve(scramble, on)];
    assertSolves(scramble, with_, "WV/SV");
    assert(with_.cost <= off.cost + 1e-9, `WV/SV made "${scramble}" dearer`);
  }
});

// ZBLS mirroring: at `left` and `all` it mirrors the alg onto the open slot rather than turning the
// cube, so no `y` appears between the cross and ZBLL's own alg, and F2L-1 leaves only a slot the
// mirror takes.
for (const mirror of ["left", "all"] as const) {
  Deno.test(`ZBLS mirrored ${mirror} instead of rotating`, async () => {
    const seen = new Set<string>();
    for (const scramble of SCRAMBLES.slice(0, 10)) {
      const res = await zb.solve(scramble, { techniques: { zblsMirror: mirror } });
      assertSolves(scramble, res, `zbls ${mirror}`);
      const f2l = segment(res, "f2l")!, zbls = segment(res, "zbls")!;
      const held = heldOpenSlot(f2l.phases.at(-1)!.endState);
      if (held) {
        assert(MIRROR_SLOTS[mirror].includes(held.slot), `${held.slot} open: "${scramble}"`);
        seen.add(held.slot);
      }
      assert(zbls.phases.every((p) => p.phaseId !== "align"), `aligned: "${scramble}"`);
      assert(zblsDone(zbls.phases.at(-1)!.endState), `ZBLS unfinished: "${scramble}"`);
    }
    assert([...seen].some((s) => s !== "fr"), `only ${[...seen]} open`);
  });
}

// --- BLE, EJLS and COLL + L5EP ---------------------------------------------------
//
// A scramble that is one of the set's own cases at the last slot: the extra's alg undone (for
// COLL + L5EP, a COLL alg and an L5EP alg undone). The last insert starts on it, the extra
// splices in there and comes back as Steps of its own, every segment under the extra's id.

const undoAlgs = (...algs: string[]) => formatAlg(invert(parseAlg(algs.join(" "))));
const firstAlgOf = (c: { algs: { moves: ReturnType<typeof parseAlg> }[] }) =>
  formatAlg(c.algs[0].moves);
const HALF_DONE_SLOT = {
  ble: { steps: ["ble>pll"], scrambles: bleCases.cases.map((c) => undoAlgs(firstAlgOf(c))) },
  ejls: { steps: ["ejls>pll"], scrambles: ejlsCases.cases.map((c) => undoAlgs(firstAlgOf(c))) },
  collL5ep: {
    steps: ["coll>l5ep"],
    scrambles: l5epCases.cases.map((c, i) =>
      undoAlgs(firstAlgOf(collCases.cases[(i * 3) % collCases.cases.length]), firstAlgOf(c))
    ),
  },
};

for (const [id, { steps, scrambles }] of Object.entries(HALF_DONE_SLOT)) {
  Deno.test(`${id} splices into the last insert as its own steps`, async () => {
    let fired = 0;
    for (const scramble of scrambles) {
      const res = await zb.solve(scramble, {
        colorNeutrality: "fixed",
        extras: { [id]: { enabled: true } },
      });
      assert(res.solved && isSolved(res.finalState), `${id}: "${scramble}"`);
      const own = res.segments.filter((g) => g.unitId === id).map((g) => g.stepId).join(">");
      if (own === "") continue;
      fired++;
      assert(steps.includes(own), `${id} came back as ${own}: "${scramble}"`);
    }
    // It races finishing normally, so it need not win on every one of its own cases.
    assert(fired >= scrambles.length / 2, `${id} fired on ${fired} of ${scrambles.length}`);
  });
}

Deno.test("every phase of a step with several has a label", () => {
  const { steps, replacements = [], extras = [] } = zbDefinition;
  const units = [...replacements, ...extras].flatMap((unit) => unit.variants ?? unit);
  const unlabelled = [{ steps }, ...units]
    .flatMap(({ steps }) => steps.flatMap(({ strategies }) => strategies))
    .flatMap(({ phases }) => phases.length > 1 ? phases.filter(({ label }) => !label) : []);
  assertEquals(unlabelled.map(({ id }) => id), []);
});
