import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  applyMoves,
  isSolved,
  parseAlg,
  regionSolved,
  SettingsError,
  solvedCube,
  type SolveResult,
  type SolverSettings,
} from "@moishy/cubing-core";
import {
  allEdgesOriented,
  cornersPermutedUpToAUF,
  CROSS,
  EO_LINE,
  F2L,
  llOriented,
  openSlots,
  tsleGoal,
} from "@moishy/steps";
import { zz, zzDefinition } from "../mod.ts";

// CFOP's and ZB's twenty, so the methods are comparable.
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

const LOOKAHEAD = zzDefinition.recommendedSettings!.lookahead!;
const depth = (n: number): SolverSettings => ({ lookahead: { ...LOOKAHEAD, depth: n } });
const on = (id: string): SolverSettings => ({ replacements: { [id]: { enabled: true } } });

function assertSolves(scramble: string, res: SolveResult, what: string) {
  assert(res.solved, `unsolved (${what}): "${scramble}"`);
  const framed = applyMoves(applyMoves(solvedCube(), parseAlg(scramble)), res.orientation);
  assert(isSolved(applyMoves(framed, res.solution)), `wrong solution (${what}): "${scramble}"`);
}

const end = (res: SolveResult, stepId: string) =>
  res.segments.find((s) => s.stepId === stepId)!.phases.at(-1)!.endState;
const f2lDone = (s: Parameters<typeof allEdgesOriented>[0]) =>
  regionSolved(F2L)(s) && allEdgesOriented(s);

Deno.test("the method definition is the shape ZZ describes", () => {
  assertEquals(zzDefinition.id, "zz");
  assertEquals(zzDefinition.steps.map((s) => s.id), ["eoCross", "zzF2l", "zbll"]);
  assertEquals(zzDefinition.replacements?.map((r) => [r.id, r.region, r.mode]), [
    ["eoLine", ["eoCross", "zzF2l"], "force"],
    ["ocllPll", ["zbll", "zbll"], "force"],
    ["collEpll", ["zbll", "zbll"], "force"],
    ["zzC", ["zzF2l", "zbll"], "force"],
    ["zzD", ["zzF2l", "zbll"], "force"],
    ["zzCT", ["zzF2l", "zbll"], "force"],
  ]);
  assertEquals(zzDefinition.extras, []);
  assertEquals(LOOKAHEAD.depth, 1);
});

// Lookahead is a preference: with it off every step still has to do its own job.
for (const n of [0, 1]) {
  Deno.test(`ZZ-A solves with lookahead ${n}, and every step does the job it claims`, async () => {
    for (const scramble of SCRAMBLES) {
      const res = await zz.solve(scramble, depth(n));
      assertSolves(scramble, res, `lookahead ${n}`);
      assertEquals(res.segments.map((s) => s.unitId), ["eoCross", "zzF2l", "zbll"]);
      const eo = end(res, "eoCross");
      assert(regionSolved(CROSS)(eo) && allEdgesOriented(eo), `EOCross: "${scramble}"`);
      assert(f2lDone(end(res, "zzF2l")), `ZZ F2L: "${scramble}"`);
      // Four pair inserts, one alg each, from the EO-preserving set; no search.
      const f2l = res.segments[1];
      assertEquals(f2l.phases.length, 4);
      assert(f2l.phases.every((p) => p.kind === "algorithmic"), `F2L searched: "${scramble}"`);
    }
  });
}

Deno.test("EOLine replaces EOCross and ZZ F2L builds the rest as blocks", async () => {
  for (const scramble of SCRAMBLES.slice(0, 8)) {
    const res = await zz.solve(scramble, on("eoLine"));
    assertSolves(scramble, res, "eoLine");
    assertEquals(res.segments.map((s) => s.unitId), ["eoLine", "eoLine", "zbll"]);
    assertEquals(res.segments.map((s) => s.stepId), ["eoLine", "zzF2l", "zbll"]);
    const first = end(res, "eoLine");
    assert(regionSolved(EO_LINE)(first) && allEdgesOriented(first), `EOLine: "${scramble}"`);
    assert(f2lDone(end(res, "zzF2l")), `EOLine then ZZ F2L: "${scramble}"`);
    const f2l = res.segments[1];
    assert(f2l.moves.every((m) => "RUL".includes(m.family)), `F2L left R U L: "${scramble}"`);
  }
});

Deno.test("ocllPll and collEpll replace ZBLL on every solve, in two looks", async () => {
  const looks = { ocllPll: ["ocll", "pll"], collEpll: ["coll", "epll"] };
  for (const [id, steps] of Object.entries(looks)) {
    for (const scramble of SCRAMBLES.slice(0, 8)) {
      const res = await zz.solve(scramble, on(id));
      assertSolves(scramble, res, id);
      assertEquals(res.segments.map((s) => s.unitId), ["eoCross", "zzF2l", id, id]);
      assertEquals(res.segments.slice(2).map((s) => s.stepId), steps);
      assert(llOriented(res.segments[2].phases[0].endState), `${id}: "${scramble}"`);
    }
  }
});

// Three pairs, then a last-slot alg that leaves a smaller last layer. The sets are FR-only and
// ZZ cannot rotate, so the three pairs must leave exactly the front-right slot open.
const LAST_SLOT = {
  zzC: { steps: ["zzF2l3c", "ocls", "pll"], leaves: llOriented },
  zzD: { steps: ["zzF2l3d", "cpls", "2gll"], leaves: cornersPermutedUpToAUF },
  zzCT: { steps: ["zzF2l3ct", "tsle", "ttll"], leaves: tsleGoal },
};
for (const [id, { steps, leaves }] of Object.entries(LAST_SLOT)) {
  for (const n of [0, 1]) {
    Deno.test(`${id} replaces F2L and ZBLL, lookahead ${n}`, async () => {
      for (const scramble of SCRAMBLES.slice(0, 10)) {
        const res = await zz.solve(scramble, { ...on(id), ...depth(n) });
        assertSolves(scramble, res, id);
        assertEquals(res.segments.map((s) => s.unitId), ["eoCross", id, id, id]);
        assertEquals(res.segments.slice(1).map((s) => s.stepId), steps);
        const three = end(res, steps[0]);
        assert(openSlots(three).every((s) => s === "fr"), `${id} left another slot: "${scramble}"`);
        assert(allEdgesOriented(three), `${id} F2L-1 flipped an edge: "${scramble}"`);
        const ls = end(res, steps[1]);
        assert(leaves(ls) && allEdgesOriented(ls), `${steps[1]}: "${scramble}"`);
        // No rotation before the last layer: a y would flip edges under every later R.
        const beforeLL = res.segments.slice(0, 3).flatMap((s) => s.moves);
        assert(beforeLL.every((m) => !"xyz".includes(m.family)), `rotated: "${scramble}"`);
      }
    });
  }
}

Deno.test("two last layers at once are a settings error", async () => {
  await assertRejects(
    () =>
      zz.solve(SCRAMBLES[0], {
        replacements: { ocllPll: { enabled: true }, collEpll: { enabled: true } },
      }),
    SettingsError,
  );
  await assertRejects(
    () =>
      zz.solve(SCRAMBLES[0], { replacements: { zzC: { enabled: true }, zzCT: { enabled: true } } }),
    SettingsError,
  );
});

Deno.test("inputs that are already mostly solved solve", async () => {
  const fixed: SolverSettings = { colorNeutrality: "fixed" };
  for (const scramble of ["", "U", "R U R' U R U2 R'", "R U R'", "L U L'", "F"]) {
    assertSolves(scramble, await zz.solve(scramble, fixed), "nearly solved");
  }
});
