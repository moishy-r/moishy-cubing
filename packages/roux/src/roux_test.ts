import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  applyMoves,
  isSolved,
  parseAlg,
  SettingsError,
  solvedCube,
  type SolveResult,
  type SolverSettings,
} from "@moishy/cubing-core";
import {
  cmllGoal,
  edgesOriented,
  lseEdgesOriented,
  lseUlUrSolved,
  rouxBlocksSolved,
  rouxF2lSolved,
} from "@moishy/steps";
import { roux, rouxDefinition } from "../mod.ts";

// The other methods' twenty, so they are comparable.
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

const LOOKAHEAD = rouxDefinition.recommendedSettings!.lookahead!;
// One orientation instead of eight, for tests about what follows the first block.
const FIXED: SolverSettings = { colorNeutrality: "fixed" };
const depth0: SolverSettings = { lookahead: { ...LOOKAHEAD, depth: 0 } };

function assertSolves(scramble: string, res: SolveResult, what: string) {
  assert(res.solved, `unsolved (${what}): "${scramble}"`);
  const framed = applyMoves(applyMoves(solvedCube(), parseAlg(scramble)), res.orientation);
  assert(isSolved(applyMoves(framed, res.solution)), `wrong solution (${what}): "${scramble}"`);
}
const stepIds = (res: SolveResult) => res.segments.map((s) => s.stepId);
const end = (res: SolveResult, stepId: string) =>
  res.segments.find((s) => s.stepId === stepId)!.phases.at(-1)!.endState;
const phases = (res: SolveResult, stepId: string) =>
  res.segments.find((s) => s.stepId === stepId)!.phases;

const CORE = ["fb", "sb", "cmll", "lse"];

Deno.test("the method definition is the shape Roux describes", () => {
  assertEquals(rouxDefinition.steps.map((s) => s.id), CORE);
  assertEquals(
    rouxDefinition.replacements!.map((r) => [r.id, r.region, r.mode, r.variants?.map((v) => v.id)]),
    [
      ["eolr", ["lse", "lse"], "force", undefined],
      ["rouxFop", ["cmll", "lse"], "force", ["ollPll", "twoLookOll"]],
      ["zbRoux", ["cmll", "lse"], "force", ["zbll", "ocllPll", "collEpll"]],
    ],
  );
  assertEquals(rouxDefinition.extras!.map((e) => [e.id, e.mode, e.variants?.map((v) => v.id)]), [
    ["lastLayer", "compete", ["ollPll", "twoLookOll"]],
    ["orientedLastLayer", "compete", ["zbll", "ocllPll", "collEpll"]],
  ]);
});

for (const [what, settings] of [["lookahead 1", {}], ["lookahead 0", depth0]] as const) {
  Deno.test(`solves, each step reaching its goal, with no rotation (${what})`, async () => {
    for (const scramble of SCRAMBLES) {
      const res = await roux.solve(scramble, settings);
      assertSolves(scramble, res, what);
      assertEquals(stepIds(res), CORE);
      assert(rouxBlocksSolved(end(res, "sb")));
      assert(cmllGoal(end(res, "cmll")));
      const lse = phases(res, "lse");
      assertEquals(lse.map((p) => p.phaseId), ["lse4a", "lse4b", "lse4c"]);
      assert(lseEdgesOriented(lse[0].endState));
      assert(lseUlUrSolved(lse[1].endState));
      // The centers drift all the way through; homing them would have shown up as a rotation.
      assert(!res.solution.some((m) => ["x", "y", "z"].includes(m.family)), res.solutionString);
      assert(lse.every((p) => p.moves.every((m) => m.family === "M" || m.family === "U")));
    }
  });
}

/** Every option in every variant, and the steps a solve with it comes back as. */
const UNITS: [id: string, variant: string | undefined, steps: string[]][] = [
  ["eolr", undefined, ["cmll", "eolr"]],
  ["rouxFop", undefined, ["rouxDfdb", "oll", "pll"]],
  ["rouxFop", "twoLookOll", ["rouxDfdb", "eoll", "ocll", "pll"]],
  ["zbRoux", undefined, ["zblse", "zbll"]],
  ["zbRoux", "ocllPll", ["zblse", "ocll", "pll"]],
  ["zbRoux", "collEpll", ["zblse", "coll", "epll"]],
];
for (const [id, variant, steps] of UNITS) {
  Deno.test(`${id}${variant ? ` (${variant})` : ""}, forced, solves with its own steps`, async () => {
    const replacements = { [id]: { enabled: true, ...(variant ? { variant } : {}) } };
    for (const settings of [{ ...FIXED, replacements }, { ...FIXED, ...depth0, replacements }]) {
      for (const scramble of SCRAMBLES.slice(0, 8)) {
        const res = await roux.solve(scramble, settings);
        assertSolves(scramble, res, id);
        assertEquals(stepIds(res), ["fb", "sb", ...steps]);
        if (id === "eolr") {
          const eolr = phases(res, "eolr");
          assertEquals(eolr.map((p) => p.phaseId), ["eolr", "lse4c"]);
          assert(lseUlUrSolved(eolr[0].endState));
        }
        if (id === "rouxFop") assert(rouxF2lSolved(end(res, "rouxDfdb")));
        if (id === "zbRoux") {
          assert(rouxF2lSolved(end(res, "zblse")) && edgesOriented(end(res, "zblse")));
        }
      }
    }
  });
}

Deno.test("EOLR is cheaper than 4a and 4b apart", async () => {
  let apart = 0, together = 0;
  for (const scramble of SCRAMBLES) {
    apart += (await roux.solve(scramble, FIXED)).cost;
    together +=
      (await roux.solve(scramble, { ...FIXED, replacements: { eolr: { enabled: true } } })).cost;
  }
  assert(together < apart, `EOLR ${together}, apart ${apart}`);
});

Deno.test("competing options never make a solve dearer", async () => {
  const compete = { enabled: true, mode: "compete" as const };
  for (const scramble of SCRAMBLES.slice(0, 6)) {
    const plain = await roux.solve(scramble, FIXED);
    const res = await roux.solve(scramble, {
      ...FIXED,
      replacements: { eolr: compete, rouxFop: compete, zbRoux: compete },
    });
    assertSolves(scramble, res, "compete");
    assert(res.cost <= plain.cost + 1e-6);
  }
});

Deno.test("RouxFOP and ZBRoux cannot both be forced", async () => {
  await assertRejects(
    () =>
      roux.solve("R U F", {
        replacements: { rouxFop: { enabled: true }, zbRoux: { enabled: true } },
      }),
    SettingsError,
    "overlapping",
  );
});

Deno.test("the last-layer extras fire when the blocks leave F2L done, and only then", async () => {
  const forced = (id: string, variant?: string): SolverSettings => ({
    colorNeutrality: "fixed",
    extras: { [id]: { enabled: true, mode: "force", ...(variant ? { variant } : {}) } },
  });
  // Already-built F2L: an OLL case with misoriented edges, and one with them oriented.
  const flipped = "F R U R' U' F' U", oriented = "R U R' U R U2 R' U";
  const cases: [string, SolverSettings, string[]][] = [
    [flipped, forced("lastLayer"), ["oll", "pll"]],
    [flipped, forced("lastLayer", "twoLookOll"), ["eoll", "ocll", "pll"]],
    [flipped, forced("orientedLastLayer"), CORE.slice(2)],
    [oriented, forced("orientedLastLayer"), ["zbll"]],
    [oriented, forced("orientedLastLayer", "ocllPll"), ["ocll", "pll"]],
    [oriented, forced("orientedLastLayer", "collEpll"), ["coll", "epll"]],
    // DF and DB out of place.
    [`${oriented} M U M'`, forced("lastLayer"), CORE.slice(2)],
  ];
  for (const [scramble, settings, steps] of cases) {
    const res = await roux.solve(scramble, settings);
    assertSolves(scramble, res, "extra");
    assertEquals(stepIds(res), ["fb", "sb", ...steps], scramble);
  }
});

Deno.test("every phase of a step with several has a label", () => {
  const { steps, replacements = [], extras = [] } = rouxDefinition;
  const units = [...replacements, ...extras].flatMap((unit) => unit.variants ?? unit);
  const unlabelled = [{ steps }, ...units]
    .flatMap(({ steps }) => steps.flatMap(({ strategies }) => strategies))
    .flatMap(({ phases }) => phases.length > 1 ? phases.filter(({ label }) => !label) : []);
  assertEquals(unlabelled.map(({ id }) => id), []);
});
