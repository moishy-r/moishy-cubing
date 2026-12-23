import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { applyAlg, isSolved, solvedCube, toFacelets } from "./cube-state.ts";
import { parseAlg } from "./notation.ts";
import type { AlgCase, Step, Strategy } from "./step.ts";
import {
  Method,
  type MethodDefinition,
  type Replacement,
  SettingsError,
  techniqueSteps,
} from "./method.ts";

const SEXY = "R U R' U'";
const scrambled = applyAlg(solvedCube(), SEXY);
const FACES = ["U", "D", "L", "R", "F", "B"] as const;

// Two ways to solve the same state: a search and a padded alg, so each version of the
// step is identifiable by the strategy that answered, whatever it costs.
const search: Strategy = {
  id: "search",
  phases: [{ kind: "search", id: "s", goal: isSolved, moves: [...FACES], maxDepth: 6 }],
};
const alg: Strategy = {
  id: "alg",
  phases: [{
    kind: "algorithmic",
    id: "a",
    goal: isSolved,
    cases: {
      find: (s) =>
        toFacelets(s) === toFacelets(scrambled)
          ? { id: "c", algs: [{ moves: parseAlg("U R U' R' D U D' U'") }] } as AlgCase
          : null,
    },
  }],
};
// Solves nothing: a stand-in for a first step that a Replacement swaps out.
const noop = (id: string): Step => ({
  id,
  strategies: [{
    id: `${id}-noop`,
    phases: [{ kind: "search", id: `${id}-s`, goal: () => true, moves: [...FACES], maxDepth: 0 }],
  }],
});

const ll = techniqueSteps("ll", "ll", "Last layer", {
  pairs: { id: "x", strategies: [search] },
  blocks: { id: "x", strategies: [alg] },
});

function def(extra: Partial<MethodDefinition> = {}): MethodDefinition {
  const setter: Replacement = {
    id: "line",
    region: ["first", "first"],
    mode: "force",
    steps: [noop("line")],
    sets: { ll: "blocks" },
  };
  return {
    id: "t",
    techniques: { ll: { values: ["pairs", "blocks"], default: "pairs" } },
    steps: [noop("first"), ...ll],
    replacements: [setter],
    ...extra,
  };
}

Deno.test("techniqueSteps lists one Step per value under one id and label", () => {
  assertEquals(ll.map((s) => [s.id, s.label, s.technique]), [
    ["ll", "Last layer", { ll: "pairs" }],
    ["ll", "Last layer", { ll: "blocks" }],
  ]);
});

Deno.test("technique: the default version runs when nothing sets it", async () => {
  const m = new Method(def());
  assertEquals(m.techniques(), { ll: "pairs" });
  const r = await m.solve(SEXY);
  assert(r.solved);
  assertEquals(r.segments.map((s) => [s.stepId, s.strategyId]), [
    ["first", "first-noop"],
    ["ll", "search"],
  ]);
});

Deno.test("technique: an enabled force Replacement switches a core step's version", async () => {
  const m = new Method(def());
  const settings = { replacements: { line: { enabled: true } } };
  assertEquals(m.techniques(settings), { ll: "blocks" });
  const r = await m.solve(SEXY, settings);
  assert(r.solved);
  // The alg is dearer than the search, so it answered only because it is the sole version.
  assertEquals(r.segments.map((s) => [s.stepId, s.strategyId]), [
    ["line", "line-noop"],
    ["ll", "alg"],
  ]);
});

Deno.test("technique: the setting reaches steps inside another unit", async () => {
  const other: Replacement = {
    id: "other",
    region: ["ll", "ll"],
    mode: "force",
    steps: techniqueSteps("ll", "ll2", undefined, {
      pairs: { id: "x", strategies: [search] },
      blocks: { id: "x", strategies: [alg] },
    }),
  };
  const m = new Method(def({ replacements: [...def().replacements!, other] }));
  const on = await m.solve(SEXY, {
    replacements: { line: { enabled: true }, other: { enabled: true } },
  });
  assertEquals(on.segments.at(-1)!.stepId, "ll2");
  assertEquals(on.segments.at(-1)!.strategyId, "alg");
  const off = await m.solve(SEXY, { replacements: { other: { enabled: true } } });
  assertEquals(off.segments.at(-1)!.strategyId, "search");
});

Deno.test("technique: a prefer setter is a force one", async () => {
  const m = new Method(def());
  const settings = { replacements: { line: { enabled: true, mode: "prefer" as const } } };
  assertEquals(m.techniques(settings), { ll: "blocks" });
  assertEquals((await m.solve(SEXY, settings)).segments.at(-1)!.strategyId, "alg");
});

Deno.test("technique: a competing setter is raced as a whole solve, both ways", async () => {
  const compete = { replacements: { line: { enabled: true, mode: "compete" as const } } };
  // Here blocks is the padded alg, dearer than the pairs search: the setter loses.
  const dear = new Method(def());
  assertEquals(dear.techniques(compete), { ll: "pairs" });
  const lost = await dear.solve(SEXY, compete);
  assertEquals(lost.segments.map((s) => [s.stepId, s.strategyId]), [
    ["first", "first-noop"],
    ["ll", "search"],
  ]);
  // Swap them and the setter wins, carrying its technique with it.
  const cheap = new Method(def({
    steps: [
      noop("first"),
      ...techniqueSteps("ll", "ll", undefined, {
        pairs: { id: "x", strategies: [alg] },
        blocks: { id: "x", strategies: [search] },
      }),
    ],
  }));
  const won = await cheap.solve(SEXY, compete);
  assertEquals(won.segments.map((s) => [s.stepId, s.strategyId]), [
    ["line", "line-noop"],
    ["ll", "search"],
  ]);
  const forced = await cheap.solve(SEXY, { replacements: { line: { enabled: true } } });
  assertEquals(won.cost, forced.cost);
});

Deno.test("technique: two enabled setters must agree", async () => {
  const twin = (value: string): Replacement => ({
    id: "twin",
    region: ["ll", "ll"],
    mode: "force",
    steps: [{ id: "twin", strategies: [search] }],
    sets: { ll: value },
  });
  const both = { replacements: { line: { enabled: true }, twin: { enabled: true } } };
  const clash = new Method(def({ replacements: [...def().replacements!, twin("pairs")] }));
  await assertRejects(() => clash.solve(SEXY, both), SettingsError, "enable at most one");
  const agree = new Method(def({ replacements: [...def().replacements!, twin("blocks")] }));
  assert((await agree.solve(SEXY, both)).solved);
});

Deno.test("technique: a malformed definition is a SettingsError before any solving", () => {
  const bad = (d: MethodDefinition, msg: string) =>
    assertThrows(() => new Method(d).techniques(), SettingsError, msg);
  bad(def({ steps: [noop("first"), ll[0]] }), `no version for technique "ll" = "blocks"`);
  bad(def({ steps: [noop("first"), ...ll, { id: "ll", strategies: [search] }] }), "both with");
  bad(def({ techniques: { ll: { values: ["pairs", "blocks"], default: "x" } } }), "defaults to");
  bad(def({ techniques: {} }), `undeclared technique "ll"`);
  bad(
    def({
      steps: [noop("first"), ...ll, { ...ll[0], strategies: [alg] }],
    }),
    `two versions for "pairs"`,
  );
});

Deno.test("technique: pinning a strategy of the version not in use says so", async () => {
  const m = new Method(def());
  await assertRejects(
    () =>
      m.solve(SEXY, {
        replacements: { line: { enabled: true } },
        stepOptions: { ll: { forceStrategy: "search" } },
      }),
    SettingsError,
    `belongs to its "pairs" version, but technique "ll" is "blocks" (set by "line")`,
  );
});

const choosable = (): MethodDefinition =>
  def({ techniques: { ll: { values: ["pairs", "blocks"], default: "pairs", choosable: true } } });

Deno.test("technique: the caller chooses a choosable one in settings.techniques", async () => {
  const m = new Method(choosable());
  const settings = { techniques: { ll: "blocks" } };
  assertEquals(m.techniques(settings), { ll: "blocks" });
  const r = await m.solve(SEXY, settings);
  assertEquals(r.segments.map((s) => s.strategyId), ["first-noop", "alg"]);
});

Deno.test("technique: only a choosable one can be chosen, and only with a value it offers", async () => {
  await assertRejects(
    () => new Method(def()).solve(SEXY, { techniques: { ll: "blocks" } }),
    SettingsError,
    "not choosable",
  );
  await assertRejects(
    () => new Method(choosable()).solve(SEXY, { techniques: { ll: "rows" } }),
    SettingsError,
    `offers ["pairs","blocks"]`,
  );
  await assertRejects(
    () => new Method(choosable()).solve(SEXY, { techniques: { nope: "x" } }),
    SettingsError,
    `undeclared technique "nope"`,
  );
});

Deno.test("technique: a choice and a setter must agree", async () => {
  const m = new Method(choosable());
  const on = { line: { enabled: true } };
  await assertRejects(
    () => m.solve(SEXY, { techniques: { ll: "pairs" }, replacements: on }),
    SettingsError,
    `chosen as "pairs", but replacement "line" sets it to "blocks"`,
  );
  // The same value is no conflict.
  assertEquals(m.techniques({ techniques: { ll: "blocks" }, replacements: on }), { ll: "blocks" });
});

Deno.test("technique: a step two techniques shape has a version per combination", async () => {
  const versions = (tag: string) =>
    techniqueSteps("ll", "ll", "Last layer", {
      pairs: { id: "x", strategies: [{ ...search, id: `search-${tag}` }] },
      blocks: { id: "x", strategies: [{ ...alg, id: `alg-${tag}` }] },
    });
  const both = techniqueSteps("reach", "ll", undefined, {
    near: versions("near"),
    far: versions("far"),
  });
  assertEquals(both.map((s) => s.technique), [
    { ll: "pairs", reach: "near" },
    { ll: "blocks", reach: "near" },
    { ll: "pairs", reach: "far" },
    { ll: "blocks", reach: "far" },
  ]);
  const techniques = {
    ll: { values: ["pairs", "blocks"], default: "pairs" },
    reach: { values: ["near", "far"], default: "near", choosable: true },
  };
  const m = new Method(def({ techniques, steps: [noop("first"), ...both] }));
  const r = await m.solve(SEXY, {
    techniques: { reach: "far" },
    replacements: { line: { enabled: true } },
  });
  assertEquals(r.segments.map((s) => s.strategyId), ["line-noop", "alg-far"]);
  assertThrows(
    () => new Method(def({ techniques, steps: [noop("first"), ...both.slice(1)] })).techniques(),
    SettingsError,
    `no version for technique "ll" = "pairs" and technique "reach" = "near"`,
  );
});
