import { assertEquals, assertRejects, assertStrictEquals } from "@std/assert";
import { applyAlg, applyMoves, isSolved, solvedCube, toFacelets } from "./cube-state.ts";
import { parseAlg } from "./notation.ts";
import {
  type AlgCase,
  type CaseLookup,
  runPhase,
  runPhaseCandidates,
  type SearchPhase,
  type Step,
} from "./step.ts";
import {
  type Extra,
  Method,
  type MethodDefinition,
  type Replacement,
  SettingsError,
  unitVariants,
} from "./method.ts";

const SEXY = "R U R' U'";
const nothing: CaseLookup = { find: () => null };

/** A step that turns the state `from` leaves (from solved) into the one `to` leaves, by `alg`. */
const step = (id: string, from: string, alg: string): Step => {
  const at = toFacelets(applyAlg(solvedCube(), from));
  const to = toFacelets(applyAlg(applyAlg(solvedCube(), from), alg));
  return {
    id,
    strategies: [{
      id,
      phases: [{
        kind: "algorithmic",
        id,
        goal: (s) => toFacelets(s) === to,
        cases: {
          find: (s) =>
            toFacelets(s) === at ? { id: "c", algs: [{ moves: parseAlg(alg) }] } as AlgCase : null,
        },
      }],
    }],
  };
};
const broken: Step = {
  id: "broken",
  strategies: [{
    id: "broken",
    phases: [{ kind: "algorithmic", id: "b", goal: isSolved, cases: nothing }],
  }],
};

const variants = unitVariants([
  { id: "one", label: "One look", steps: [step("whole", SEXY, "U R U' R'")] },
  { id: "two", steps: [step("a", SEXY, "U R"), step("b", `${SEXY} U R`, "U' R'")] },
  { id: "gap", steps: [broken], fallback: true },
]);
const unit: Replacement = { id: "unit", region: ["ll", "ll"], mode: "force", ...variants };
const extra: Extra = {
  ...unit,
  id: "extra",
  trigger: { kind: "boundary", test: () => true },
};
const def = (over: Partial<MethodDefinition> = {}): MethodDefinition => ({
  id: "t",
  steps: [step("ll", SEXY, "U R D D' U' R'")],
  replacements: [unit],
  extras: [extra],
  ...over,
});

const ids = async (kind: "replacements" | "extras", id: string, variant?: string) => {
  const r = await new Method(def()).solve(SEXY, {
    [kind]: { [id]: { enabled: true, ...(variant ? { variant } : {}) } },
  });
  assertEquals(r.solved, true);
  return r.segments.map((s) => s.stepId);
};

Deno.test("variants: the first is the default, and one with other steps can be picked", async () => {
  assertStrictEquals(unit.steps, unit.variants![0].steps);
  for (const [kind, id] of [["replacements", "unit"], ["extras", "extra"]] as const) {
    assertEquals(await ids(kind, id), ["whole"]);
    assertEquals(await ids(kind, id, "one"), ["whole"]);
    assertEquals(await ids(kind, id, "two"), ["a", "b"]);
  }
});

Deno.test("variants: a variant may set its own fallback", async () => {
  assertEquals(await ids("replacements", "unit", "gap"), ["ll"]);
});

Deno.test("variants: a method may recommend one, and the caller overrides it", async () => {
  const m = new Method(def({
    recommendedSettings: { replacements: { unit: { enabled: true, variant: "two" } } },
  }));
  assertEquals((await m.solve(SEXY)).segments.length, 2);
  const picked = await m.solve(SEXY, { replacements: { unit: { variant: "one" } } });
  assertEquals(picked.segments.map((s) => s.stepId), ["whole"]);
});

Deno.test("variants: picking one that is not there is a SettingsError", async () => {
  await assertRejects(
    () => new Method(def()).solve(SEXY, { replacements: { unit: { variant: "three" } } }),
    SettingsError,
    `has no variant "three"; it offers ["one","two","gap"]`,
  );
  const plain: Replacement = {
    id: "plain",
    region: ["ll", "ll"],
    mode: "force",
    steps: variants.steps,
  };
  await assertRejects(
    () =>
      new Method(def({ replacements: [plain] }))
        .solve(SEXY, { replacements: { plain: { variant: "one" } } }),
    SettingsError,
    `"plain" has no variants`,
  );
  await assertRejects(
    () => new Method(def({ replacements: [{ ...unit, steps: [broken] }] })).solve(SEXY),
    SettingsError,
    "not those of its first variant",
  );
});

Deno.test("a frameRelative search works from drifted centers without rotating the cube", () => {
  const drifted = applyAlg(solvedCube(), "U M");
  const phase: SearchPhase = {
    kind: "search",
    id: "s",
    goal: (s) => toFacelets(s) === toFacelets(solvedCube()),
    moves: ["U", "M"],
    maxDepth: 4,
    useAStar: true,
    frameRelative: true,
  };
  for (
    const seg of [
      runPhase(phase, drifted),
      runPhaseCandidates(phase, drifted, {}, { searchSlack: 0 })[0],
    ]
  ) {
    assertEquals(seg?.moves, parseAlg("M' U'"));
    assertEquals(isSolved(applyMoves(drifted, seg!.moves)), true);
  }
  // Homed first, the same search opens with a rotation.
  const byM = applyAlg(solvedCube(), "M");
  const homed = runPhase({ ...phase, goal: isSolved, frameRelative: false }, byM);
  assertEquals(homed?.moves[0].family, "x");
});
