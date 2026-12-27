import { assert, assertEquals, assertRejects } from "@std/assert";
import { ble } from "@moishy/algsets/ble";
import { collEpll } from "@moishy/algsets/coll-epll";
import { ejls } from "@moishy/algsets/ejls";
import { l5ep } from "@moishy/algsets/l5ep";
import {
  applyMoves,
  type CubeState,
  formatAlg,
  invert,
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
  type Mirror,
  MIRROR_SLOTS,
  openSlots,
  tsleAnySlotGoal,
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
  // ZZ F2L is listed once per `f2l` technique; a solve keeps one of them.
  assertEquals(zzDefinition.steps.map((s) => [s.id, s.technique?.f2l]), [
    ["eoCross", undefined],
    ["zzF2l", "pairs"],
    ["zzF2l", "blocks"],
    ["zbll", undefined],
  ]);
  assertEquals(zzDefinition.replacements?.map((r) => [r.id, r.region, r.mode]), [
    ["eoLine", ["eoCross", "eoCross"], "force"],
    ["ocllPll", ["zbll", "zbll"], "force"],
    ["collEpll", ["zbll", "zbll"], "force"],
    ["zzC", ["zzF2l", "zbll"], "force"],
    ["zzD", ["zzF2l", "zbll"], "force"],
    ["zzCT", ["zzF2l", "zbll"], "force"],
  ]);
  // The half-done last slot, each spliced into the F2L step and raced over F2L and ZBLL.
  assertEquals(zzDefinition.extras?.map((e) => [e.id, e.region, e.mode, e.trigger.kind]), [
    ["winterSummerVariation", ["zzF2l", "zbll"], "compete", "checkpoint"],
    ["ble", ["zzF2l", "zbll"], "compete", "checkpoint"],
    ["ejls", ["zzF2l", "zbll"], "compete", "checkpoint"],
    ["collL5ep", ["zzF2l", "zbll"], "compete", "checkpoint"],
  ]);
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

// Block-built F2L is searched; pair inserts are algs. That tells the two techniques apart.
const builtAsBlocks = (seg: SolveResult["segments"][number]) =>
  seg.phases.every((p) => p.kind === "search") &&
  seg.moves.every((m) => "RUL".includes(m.family));

Deno.test("EOLine replaces EOCross and switches ZZ F2L to blocks", async () => {
  assertEquals(zz.techniques().f2l, "pairs");
  assertEquals(zz.techniques(on("eoLine")).f2l, "blocks");
  for (const scramble of SCRAMBLES.slice(0, 8)) {
    const res = await zz.solve(scramble, on("eoLine"));
    assertSolves(scramble, res, "eoLine");
    assertEquals(res.segments.map((s) => s.unitId), ["eoLine", "zzF2l", "zbll"]);
    assertEquals(res.segments.map((s) => s.stepId), ["eoLine", "zzF2l", "zbll"]);
    const first = end(res, "eoLine");
    assert(regionSolved(EO_LINE)(first) && allEdgesOriented(first), `EOLine: "${scramble}"`);
    assert(f2lDone(end(res, "zzF2l")), `EOLine then ZZ F2L: "${scramble}"`);
    assert(builtAsBlocks(res.segments[1]), `F2L not blocks over R U L: "${scramble}"`);
  }
});

// The technique comes from the settings, never from the cube. Here the cross is already in, so
// EOLine has nothing to do and pair inserts would work, but EOLine is on: F2L is blocks.
Deno.test("an EOLine that leaves the cross solved is still followed by blocks", async () => {
  const scramble = "R U R' U' L' U' L U2 R U' R'";
  const res = await zz.solve(scramble, on("eoLine"));
  assertSolves(scramble, res, "eoLine");
  assert(regionSolved(CROSS)(end(res, "eoLine")));
  assert(builtAsBlocks(res.segments[1]), "F2L fell back to pair inserts");
});

Deno.test("EOLine in prefer mode is EOLine forced", async () => {
  const prefer = await zz.solve(SCRAMBLES[0], {
    replacements: { eoLine: { enabled: true, mode: "prefer" } },
  });
  assertEquals(prefer.solution, (await zz.solve(SCRAMBLES[0], on("eoLine"))).solution);
});

Deno.test("EOLine competing keeps the cheaper of EOCross + pairs and EOLine + blocks", async () => {
  const compete: SolverSettings = { replacements: { eoLine: { enabled: true, mode: "compete" } } };
  const won = { eoCross: 0, eoLine: 0 };
  for (const scramble of SCRAMBLES.slice(0, 6)) {
    const pairs = await zz.solve(scramble);
    const blocks = await zz.solve(scramble, on("eoLine"));
    const raced = await zz.solve(scramble, compete);
    assertSolves(scramble, raced, "eoLine compete");
    const winner = blocks.cost < pairs.cost - 1e-9 ? blocks : pairs;
    assertEquals(raced.solution, winner.solution, scramble);
    won[raced.segments[0].unitId as keyof typeof won]++;
  }
  // Neither way wins every time, or the race would be decorative.
  assert(won.eoCross > 0 && won.eoLine > 0, JSON.stringify(won));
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
// ZZ cannot rotate, so each set's mirroring says which slots the three pairs may leave: the
// front-right, the front-left too (mirrored), or any. Defaults: OCLS and TSLE left, CPLS off.
const LAST_SLOT = {
  zzC: { steps: ["zzF2l3c", "ocls", "pll"], leaves: llOriented, key: "oclsMirror", mirror: "left" },
  zzD: {
    steps: ["zzF2l3d", "cpls", "2gll"],
    leaves: cornersPermutedUpToAUF,
    key: "cplsMirror",
    mirror: "off",
  },
  zzCT: {
    steps: ["zzF2l3ct", "tsle", "ttll"],
    leaves: tsleAnySlotGoal,
    key: "tsleMirror",
    mirror: "left",
  },
} as const;
/** At most one slot open, and that one a slot `mirror` takes. */
const leftOpen = (s: CubeState, mirror: Mirror) =>
  openSlots(s).length <= 1 && openSlots(s).every((x) => MIRROR_SLOTS[mirror].includes(x));

Deno.test("each last-slot set's mirroring is a choosable technique with the cubers' defaults", () => {
  assertEquals(zz.techniques(), {
    f2l: "pairs",
    oclsMirror: "left",
    cplsMirror: "off",
    tsleMirror: "left",
    wvSvMirror: "off",
    bleMirror: "off",
    ejlsMirror: "off",
    l5epMirror: "off",
  });
  assertEquals(zz.techniques({ techniques: { cplsMirror: "all" } }).cplsMirror, "all");
});

for (const [id, { steps, leaves, mirror }] of Object.entries(LAST_SLOT)) {
  for (const n of [0, 1]) {
    Deno.test(`${id} replaces F2L and ZBLL, lookahead ${n}`, async () => {
      for (const scramble of SCRAMBLES.slice(0, 10)) {
        const res = await zz.solve(scramble, { ...on(id), ...depth(n) });
        assertSolves(scramble, res, id);
        assertEquals(res.segments.map((s) => s.unitId), ["eoCross", id, id, id]);
        assertEquals(res.segments.slice(1).map((s) => s.stepId), [...steps]);
        const three = end(res, steps[0]);
        assert(leftOpen(three, mirror), `${id} left another slot: "${scramble}"`);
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

// Every mirror of every set: the three pairs keep to its slots and the mirrored alg finishes. At
// `all` a back slot is actually used, not merely allowed. (At `left` the front-left is offered
// but not always taken: the mirrored algs are left-handed, and algSpeed prices them higher.)
for (const [id, { steps, leaves, key }] of Object.entries(LAST_SLOT)) {
  Deno.test(`${id} at every mirroring keeps to its slots and uses them`, async () => {
    for (const r of ["off", "left", "all"] as const) {
      const seen = new Set<string>();
      for (const scramble of SCRAMBLES.slice(0, 10)) {
        const res = await zz.solve(scramble, { ...on(id), techniques: { [key]: r } });
        assertSolves(scramble, res, `${id} ${r}`);
        const three = end(res, steps[0]);
        assert(leftOpen(three, r), `${id} ${r} left another slot: "${scramble}"`);
        assert(leaves(end(res, steps[1])), `${id} ${r} ${steps[1]}: "${scramble}"`);
        seen.add(openSlots(three)[0] ?? "none");
      }
      if (r === "all") {
        assert(seen.has("bl") || seen.has("br"), `${id} all never used a back slot: ${[...seen]}`);
      }
    }
  });
}

// EOLine overlaps no last-slot region: with it on, their F2L-1 is blocks too, one block stopping
// at its square so a slot the mirror takes stays open for the last-slot alg.
for (const [id, { steps, leaves, mirror }] of Object.entries(LAST_SLOT)) {
  Deno.test(`EOLine combines with ${id}; its F2L-1 is blocks`, async () => {
    for (const scramble of SCRAMBLES.slice(0, 4)) {
      const res = await zz.solve(scramble, {
        replacements: { eoLine: { enabled: true }, [id]: { enabled: true } },
      });
      assertSolves(scramble, res, `eoLine+${id}`);
      assertEquals(res.segments.map((s) => s.unitId), ["eoLine", id, id, id]);
      assertEquals(res.segments.map((s) => s.stepId), ["eoLine", ...steps]);
      assert(builtAsBlocks(res.segments[1]), `${id} F2L-1 not blocks: "${scramble}"`);
      const three = end(res, steps[0]);
      assert(leftOpen(three, mirror), `${id} left another slot: "${scramble}"`);
      assert(allEdgesOriented(three), `${id} F2L-1 flipped an edge: "${scramble}"`);
      assert(leaves(end(res, steps[1])), `${steps[1]}: "${scramble}"`);
    }
  });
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

// --- Extras ----------------------------------------------------------------------
//
// A scramble that is one of the set's own cases at the last slot: the extra's alg undone (for
// COLL + L5EP, a COLL alg and an L5EP alg undone). The F2L step's last insert starts on it, the
// extra splices in there, and comes back as Steps of its own, apart from the F2L step.

const undo = (...algs: string[]) => formatAlg(invert(parseAlg(algs.join(" "))));
const firstAlg = (c: { algs: { moves: ReturnType<typeof parseAlg> }[] }) =>
  formatAlg(c.algs[0].moves);
const EXTRA_CASES = {
  ble: { steps: "ble>pll", scrambles: ble.cases.map((c) => undo(firstAlg(c))) },
  ejls: { steps: "ejls>pll", scrambles: ejls.cases.map((c) => undo(firstAlg(c))) },
  collL5ep: {
    steps: "coll>l5ep",
    scrambles: l5ep.cases.map((c, i) =>
      undo(firstAlg(collEpll.cases[(i * 3) % collEpll.cases.length]), firstAlg(c))
    ),
  },
};

for (const [id, { steps, scrambles }] of Object.entries(EXTRA_CASES)) {
  Deno.test(`${id} splices into the last insert as its own steps, under ZZ-OP`, async () => {
    let fired = 0;
    for (const scramble of scrambles) {
      const res = await zz.solve(scramble, {
        colorNeutrality: "fixed",
        replacements: { ocllPll: { enabled: true } },
        extras: { [id]: { enabled: true } },
      });
      assertSolves(scramble, res, id);
      const own = res.segments.filter((g) => g.unitId === id).map((g) => g.stepId);
      if (own.length === 0) continue;
      fired++;
      assertEquals(own.join(">"), steps, `"${scramble}"`);
    }
    // It races finishing normally, so it need not win every time; on its own cases it mostly does.
    assert(fired >= scrambles.length * 0.8, `${fired} of ${scrambles.length}`);
  });
}

Deno.test("every phase of a step with several has a label", () => {
  const { steps, replacements = [], extras = [] } = zzDefinition;
  const units = [...replacements, ...extras].flatMap((unit) => unit.variants ?? unit);
  const unlabelled = [{ steps }, ...units]
    .flatMap(({ steps }) => steps.flatMap(({ strategies }) => strategies))
    .flatMap(({ phases }) => phases.length > 1 ? phases.filter(({ label }) => !label) : []);
  assertEquals(unlabelled.map(({ id }) => id), []);
});
