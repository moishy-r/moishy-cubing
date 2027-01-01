import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  applyAlg,
  applyMoves,
  isSolved,
  solvedCube,
  statesEqual,
  toFacelets,
} from "./cube-state.ts";
import { formatAlg, parseAlg } from "./notation.ts";
import type { AlgCase, CaseLookup, Step, Strategy } from "./step.ts";
import { allOrientations, Method, type Replacement, SettingsError } from "./method.ts";

type State = ReturnType<typeof solvedCube>;
const st = (alg: string) => applyAlg(solvedCube(), alg);
const eq = (target: State) => (s: State) => statesEqual(s, target);
const oneOf = (...targets: State[]) => (s: State) => targets.some((t) => statesEqual(s, t));

function lookup(entries: { state: State; case: AlgCase }[]): CaseLookup {
  const map = new Map(entries.map((e) => [toFacelets(e.state), e.case]));
  return { find: (s) => map.get(toFacelets(s)) ?? null };
}
function algPhase(id: string, goal: (s: State) => boolean, entries: Parameters<typeof lookup>[0]) {
  return { kind: "algorithmic" as const, id, goal, cases: lookup(entries) };
}

const FACES = ["U", "D", "L", "R", "F", "B"] as const;
const SEXY = "R U R' U'";
const scrambledLL = st(SEXY);

// Two ways to solve the LL: a free search vs. a padded known alg (same result,
// higher cost). Reused across the racing and pinning tests.
const searchStrategy: Strategy = {
  id: "search",
  phases: [{ kind: "search", id: "s", goal: isSolved, moves: [...FACES], maxDepth: 6 }],
};
const algStrategy: Strategy = {
  id: "alg",
  // Padded so it loses the race. The padding is `D U D' U'` — state-neutral (D and U are
  // on the same axis, so they commute and it is the identity) with no two adjacent moves
  // of the same family. That matters: `runPhase` merges same-family adjacencies where it
  // assembles a candidate, so padding built from `U U'` or `U2 U2` is silently removed and
  // the "expensive" route stops being expensive. These fixtures were written that way and
  // six of them started passing for the wrong reason.
  phases: [algPhase("a", isSolved, [{
    state: scrambledLL,
    case: { id: "sexy", algs: [{ moves: parseAlg("U R U' R' D U D' U'") }] },
  }])],
};

Deno.test("strategies race by MCC: the cheaper one wins", async () => {
  const method = new Method({
    id: "demo",
    steps: [{ id: "ll", strategies: [searchStrategy, algStrategy] }],
  });
  const r = await method.solve(SEXY);
  assertEquals(r.segments[0].strategyId, "search");
  assert(r.solved);
  assert(isSolved(applyMoves(scrambledLL, r.solution)));
});

Deno.test("pinning: stepOptions.forceStrategy pins a strategy (demo mode)", async () => {
  const method = new Method({
    id: "demo",
    steps: [{ id: "ll", strategies: [searchStrategy, algStrategy] }],
  });
  const r = await method.solve(SEXY, { stepOptions: { ll: { forceStrategy: "alg" } } });
  assertEquals(r.segments[0].strategyId, "alg");
  assert(r.solved);
});

Deno.test("enabledStrategies narrows the racing pool", async () => {
  const method = new Method({
    id: "demo",
    steps: [{ id: "ll", strategies: [searchStrategy, algStrategy] }],
  });
  const r = await method.solve(SEXY, { stepOptions: { ll: { enabledStrategies: ["alg"] } } });
  assertEquals(r.segments[0].strategyId, "alg");
});

// A two-step region solved either as two padded sub-steps or by one combined
// (cheaper) replacement alg. Deterministic — fixed algs, no search.
const caseState = st("U R U' R'");
const midState = applyMoves(caseState, parseAlg("R U"));
function regionMethod() {
  const steps: Step[] = [
    {
      id: "half1",
      strategies: [{
        id: "h1",
        phases: [
          algPhase("p", eq(midState), [{
            state: caseState,
            case: { id: "part1", algs: [{ moves: parseAlg("R U") }] },
          }]),
        ],
      }],
    },
    {
      id: "half2",
      strategies: [{
        id: "h2",
        phases: [
          algPhase("p", isSolved, [{
            state: midState,
            case: { id: "part2", algs: [{ moves: parseAlg("R' U' D U D' U'") }] },
          }]),
        ],
      }],
    },
  ];
  const combined: Replacement = {
    id: "combined",
    region: ["half1", "half2"],
    mode: "compete",
    steps: [{
      id: "combined",
      strategies: [{
        id: "combined-alg",
        phases: [
          algPhase("p", isSolved, [{
            state: caseState,
            case: { id: "sexy", algs: [{ moves: parseAlg("R U R' U'") }] },
          }]),
        ],
      }],
    }],
  };
  return new Method({ id: "demo", steps, replacements: [combined] });
}

Deno.test("replacement is disabled by default: the region dissolves into its steps", async () => {
  const r = await regionMethod().solve("U R U' R'");
  assertEquals(r.segments.map((s) => s.unitId), ["half1", "half2"]);
  assert(r.solved);
});

Deno.test("replacement (compete, opted in): the cheaper replacement wins the region", async () => {
  const r = await regionMethod().solve("U R U' R'", {
    replacements: { combined: { enabled: true } },
  });
  assertEquals(r.segments[0].kind, "replacement");
  assertEquals(r.segments[0].strategyId, "combined-alg");
  assertEquals(r.solutionString, "R U R' U'");
  assert(r.solved);
});

Deno.test("replacement (force, opted in): the replacement is used without racing baseline", async () => {
  const r = await regionMethod().solve("U R U' R'", {
    replacements: { combined: { enabled: true, mode: "force" } },
  });
  assertEquals(r.segments[0].strategyId, "combined-alg");
  assertEquals(r.segments[0].alternatives?.some((a) => a.strategyId === "<original>"), false);
  assert(r.solved);
});

Deno.test("color neutrality: picks the cheapest orientation and commits early", async () => {
  const method = new Method({
    id: "demo",
    steps: [{
      id: "solve",
      strategies: [{
        id: "s",
        phases: [{ kind: "search", id: "p", goal: isSolved, moves: [...FACES], maxDepth: 3 }],
      }],
    }],
  });
  const r = await method.solve("F", { colorNeutrality: [[], parseAlg("y'")] });
  assertEquals(r.orientation, parseAlg("y'"));
  assertEquals(r.cost, 0.8);
  assert(r.solved && isSolved(r.finalState));
});

Deno.test("color neutrality: full mode has 24 orientations and still solves", async () => {
  assertEquals(allOrientations().length, 24);
  const method = new Method({
    id: "demo",
    steps: [{
      id: "solve",
      strategies: [{
        id: "s",
        phases: [{ kind: "search", id: "p", goal: isSolved, moves: [...FACES], maxDepth: 2 }],
      }],
    }],
  });
  const r = await method.solve("R", { colorNeutrality: "full" });
  assert(r.solved);
});

Deno.test("time budget: a tiny budget yields a partial (unsolved) result", async () => {
  const method = new Method({
    id: "demo",
    steps: [{
      id: "solve",
      strategies: [{
        id: "s",
        phases: [{ kind: "search", id: "p", goal: isSolved, moves: [...FACES], maxDepth: 10 }],
      }],
    }],
  });
  const r = await method.solve("R U2 D' B2 F'", {}, { timeBudgetMs: 1 });
  assertEquals(r.solved, false);
});

// --- Phase-chaining -----------------------------------------------------------
// One strategy [SearchPhase, AlgorithmicPhase]. The search can reach P (cheaply)
// or Q (a touch dearer); the alg from P is padded-expensive, from Q is cheap.
// Committing the cheapest search first (P) is a trap; phase-chaining should keep
// Q alive and win on the FB+insert total.
Deno.test("phase-chaining: keeping a dearer upstream branch wins on the joint total", async () => {
  // P and Q differ by an R turn (not a U turn) so the downstream phase's pre-AUF
  // can't cross-recognize one as the other — the branch choice is genuine.
  const P = st("R"); // reached by "R"
  const Q = st("R2"); // reached by "R2"
  const chained: Strategy = {
    id: "chain",
    phases: [
      { kind: "search", id: "reach", goal: oneOf(P, Q), moves: ["R"], maxDepth: 1 },
      algPhase("finish", isSolved, [
        { state: P, case: { id: "fromP", algs: [{ moves: parseAlg("R' D U D' U'") }] } }, // padded
        { state: Q, case: { id: "fromQ", algs: [{ moves: parseAlg("R2") }] } }, // cheap
      ]),
    ],
  };
  const method = new Method({ id: "demo", steps: [{ id: "s", strategies: [chained] }] });

  const off = await method.solve("", { stepOptions: { s: { phaseChaining: { enabled: false } } } });
  const on = await method.solve("", {
    stepOptions: { s: { phaseChaining: { enabled: true, slack: 1 } } },
  });
  assert(off.solved && on.solved, "both should solve");
  assert(on.cost < off.cost, `expected chaining cheaper: on=${on.cost} off=${off.cost}`);
  // Chaining lands on the Q branch (cheap finish); no-chaining takes the P trap.
  assertEquals(on.segments[0].phases[1].caseId, "fromQ");
  assertEquals(off.segments[0].phases[1].caseId, "fromP");
});

// --- Lookahead ----------------------------------------------------------------
// stepA's case has two variants: vX ("R", cheap) leaving X, vY ("R2", dearer)
// leaving Y. stepB from X needs a padded-expensive alg; from Y a cheap one.
// Local-greedy picks vX and pays downstream; lookahead should flip to vY.
function lookaheadMethod() {
  const X = st("R");
  const Y = st("R2");
  const stepA: Step = {
    id: "a",
    strategies: [{
      id: "sa",
      phases: [
        algPhase("pa", oneOf(X, Y), [{
          state: solvedCube(),
          case: { id: "ca", algs: [{ moves: parseAlg("R") }, { moves: parseAlg("R2") }] },
        }]),
      ],
    }],
  };
  const stepB: Step = {
    id: "b",
    strategies: [{
      id: "sb",
      phases: [algPhase("pb", isSolved, [
        { state: X, case: { id: "fromX", algs: [{ moves: parseAlg("R' D U D' U'") }] } }, // padded
        { state: Y, case: { id: "fromY", algs: [{ moves: parseAlg("R2") }] } }, // cheap
      ])],
    }],
  };
  return new Method({ id: "demo", steps: [stepA, stepB] });
}

Deno.test("lookahead: picks the upstream variant with the cheaper continuation", async () => {
  const m = lookaheadMethod();
  const off = await m.solve("", { lookahead: { depth: 0 } });
  const on = await m.solve("", { lookahead: { depth: 1, scope: [["a", "b"]] } });
  assert(off.solved && on.solved);
  assert(on.cost < off.cost, `expected lookahead cheaper: on=${on.cost} off=${off.cost}`);
  // Without lookahead: local-cheapest variant vX -> caseX downstream.
  assertEquals(off.segments[0].phases[0].variantIndex, 0);
  assertEquals(off.segments[1].phases[0].caseId, "fromX");
  // With lookahead: flips to vY -> caseY downstream.
  assertEquals(on.segments[0].phases[0].variantIndex, 1);
  assertEquals(on.segments[1].phases[0].caseId, "fromY");
});

Deno.test("beamWidth: whole solves are compared, past what one step of lookahead sees", async () => {
  // `b` costs the same from X and Y. Only `c`, two steps after the choice, tells them apart.
  const [a] = lookaheadMethod().definition.steps;
  const afterX = st("R D");
  const afterY = st("R2 D");
  const b: Step = {
    id: "b",
    strategies: [{
      id: "sb",
      phases: [algPhase("pb", oneOf(afterX, afterY), [
        { state: st("R"), case: { id: "x", algs: [{ moves: parseAlg("D") }] } },
        { state: st("R2"), case: { id: "y", algs: [{ moves: parseAlg("D") }] } },
      ])],
    }],
  };
  const c: Step = {
    id: "c",
    strategies: [{
      id: "sc",
      phases: [algPhase("pc", isSolved, [
        { state: afterX, case: { id: "x", algs: [{ moves: parseAlg("D' R' U D U' D'") }] } },
        { state: afterY, case: { id: "y", algs: [{ moves: parseAlg("D' R2") }] } },
      ])],
    }],
  };
  const m = new Method({ id: "demo", steps: [a, b, c] });
  const near = await m.solve("", { lookahead: { depth: 1 } });
  const whole = await m.solve("", { lookahead: { depth: 1 }, beamWidth: 10 });
  assert(near.solved && whole.solved);
  assertEquals(near.segments[0].phases[0].variantIndex, 0);
  assertEquals(whole.segments[0].phases[0].variantIndex, 1);
  assert(whole.cost < near.cost);
  assert(isSolved(applyMoves(solvedCube(), whole.solution)));
});

Deno.test("beamWidth: a forced unit replaces its region, and a competing one only if it helps", async () => {
  const unit = (mode: "force" | "compete", strategy: Strategy): Replacement => ({
    id: "r",
    region: ["ll", "ll"],
    mode,
    steps: [{ id: "own", strategies: [strategy] }],
  });
  const solve = (core: Strategy, replacement: Replacement) =>
    new Method({
      id: "demo",
      steps: [{ id: "ll", strategies: [core] }],
      replacements: [replacement],
    }).solve(SEXY, { beamWidth: 10, replacements: { r: { enabled: true } } });
  const unitOf = async (result: ReturnType<typeof solve>) => (await result).segments[0].unitId;
  assertEquals(await unitOf(solve(searchStrategy, unit("force", algStrategy))), "r");
  assertEquals(await unitOf(solve(searchStrategy, unit("compete", algStrategy))), "ll");
  assertEquals(await unitOf(solve(algStrategy, unit("compete", searchStrategy))), "r");
});

// --- A unit's own Steps ------------------------------------------------------------
// The same a -> b pair as above, as the two Steps of one forced Replacement standing in for
// a single core step. They must behave exactly like core Steps: a segment each, settings of
// their own, and lookahead from one to the next under the same scope rule.
function unitOfSteps(extraA: Strategy[] = []) {
  const [a, b] = lookaheadMethod().definition.steps;
  return new Method({
    id: "demo",
    steps: [{ id: "ll", strategies: [{ id: "s", phases: [algPhase("p", isSolved, [])] }] }],
    replacements: [{
      id: "r",
      region: ["ll", "ll"],
      mode: "force",
      steps: [{ ...a, strategies: [...a.strategies, ...extraA] }, b],
    }],
  });
}
const R_ON = { replacements: { r: { enabled: true } } };

Deno.test("a unit's steps each come back as a segment of their own", async () => {
  const res = await unitOfSteps().solve("", { ...R_ON, lookahead: { depth: 0 } });
  assert(res.solved);
  assertEquals(res.segments.map((s) => [s.unitId, s.stepId, s.kind]), [
    ["r", "a", "replacement"],
    ["r", "b", "replacement"],
  ]);
  // Without lookahead `a` takes its cheaper alg, R, and `b` then pays for it.
  assertEquals(res.segments.map((s) => formatAlg(s.moves)), ["R", "R' D U D' U'"]);
});

Deno.test("lookahead runs between a unit's steps, under the same scope rule", async () => {
  const m = unitOfSteps();
  const off = await m.solve("", { ...R_ON, lookahead: { depth: 0 } });
  const on = await m.solve("", { ...R_ON, lookahead: { depth: 1, scope: [["a", "b"]] } });
  const unscoped = await m.solve("", { ...R_ON, lookahead: { depth: 1, scope: [["ll", "x"]] } });
  assertEquals(off.segments[0].phases[0].variantIndex, 0);
  assertEquals(on.segments[0].phases[0].variantIndex, 1, "a must weigh b");
  assertEquals(unscoped.segments[0].phases[0].variantIndex, 0, "not without the pair");
  assert(on.cost < off.cost);
});

Deno.test("a unit's steps take their own options, apart from core steps of the same id", async () => {
  const onlyR2: Strategy = {
    id: "alt",
    phases: [algPhase("pa", isSolved, [])],
    enabledByDefault: false,
  };
  const m = unitOfSteps([{
    ...onlyR2,
    phases: [
      algPhase("pa", (s) => statesEqual(s, st("R2")), [{
        state: solvedCube(),
        case: { id: "ca", algs: [{ moves: parseAlg("R2") }] },
      }]),
    ],
  }]);
  const own = await m.solve("", {
    lookahead: { depth: 0 },
    replacements: { r: { enabled: true, stepOptions: { a: { forceStrategy: "alt" } } } },
  });
  assertEquals(own.segments[0].strategyId, "alt");
  // `stepOptions` at the top level keys core steps only.
  const core = await m.solve("", {
    ...R_ON,
    lookahead: { depth: 0 },
    stepOptions: { a: { forceStrategy: "alt" } },
  });
  assertEquals(core.segments[0].strategyId, "sa");
});

Deno.test("a step peeks a forced unit whole, at depth 1: every one of its steps", async () => {
  // The unit's first step costs the same from X and from Y; only its second tells them
  // apart. Counting the unit's steps as levels, depth 1 saw only the first and could not.
  const [a] = lookaheadMethod().definition.steps;
  const b1: Step = {
    id: "b1",
    strategies: [{
      id: "sb1",
      phases: [
        algPhase("pb1", oneOf(st("R U"), st("R2 U")), [
          { state: st("R"), case: { id: "fromX", algs: [{ moves: parseAlg("U") }] } },
          { state: st("R2"), case: { id: "fromY", algs: [{ moves: parseAlg("U") }] } },
        ]),
      ],
    }],
  };
  const b2: Step = {
    id: "b2",
    strategies: [{
      id: "sb2",
      phases: [algPhase("pb2", isSolved, [
        { state: st("R U"), case: { id: "fromX", algs: [{ moves: parseAlg("U' R' D U D' U'") }] } },
        { state: st("R2 U"), case: { id: "fromY", algs: [{ moves: parseAlg("U' R2") }] } },
      ])],
    }],
  };
  const plainB: Step = { id: "b", strategies: [{ id: "sb", phases: [fromXY("R'", "R2")] }] };
  const m = new Method({
    id: "demo",
    steps: [a, plainB],
    replacements: [{ id: "r", region: ["b", "b"], mode: "force", steps: [b1, b2] }],
  });
  const res = await m.solve("", {
    ...R_ON,
    lookahead: { depth: 1, scope: [["a", "b"], ["b1", "b2"]] },
  });
  assert(res.solved);
  assertEquals(res.segments[0].phases[0].variantIndex, 1, "a must leave Y, for b2's sake");
  assertEquals(res.segments.map((s) => s.stepId), ["a", "b1", "b2"]);
});

Deno.test("a unit with no steps, or two of one id, is a settings error", async () => {
  const [a] = lookaheadMethod().definition.steps;
  const mk = (steps: Step[]) =>
    new Method({
      id: "demo",
      steps: [{ id: "ll", strategies: [{ id: "s", phases: [algPhase("p", isSolved, [])] }] }],
      replacements: [{ id: "r", region: ["ll", "ll"], mode: "force", steps }],
    });
  await assertRejects(() => mk([]).solve("", R_ON), SettingsError, "has no steps");
  await assertRejects(() => mk([a, a]).solve("", R_ON), SettingsError, "two steps with id");
});

// --- Lookahead across a region's boundary --------------------------------------
// The same a -> b shape, with one of the two Steps replaced by a forced unit. Scope pairs
// name Steps, and a pair holds whatever covers them.
const fromXY = (x: string, y: string) =>
  algPhase("pr", isSolved, [
    { state: st("R"), case: { id: "fromX", algs: [{ moves: parseAlg(x) }] } },
    { state: st("R2"), case: { id: "fromY", algs: [{ moves: parseAlg(y) }] } },
  ]);

Deno.test("lookahead: a step peeks a forced region with the region's own strategies", async () => {
  const base = lookaheadMethod().definition;
  // The plain step b prefers X; the forced unit that actually runs prefers Y. Peeking b's
  // plain Steps would pick X — the old behaviour was to not peek at all, which also does.
  const plainB: Step = {
    id: "b",
    strategies: [{ id: "sb", phases: [fromXY("R'", "R2 D U D' U'")] }],
  };
  const m = new Method({
    ...base,
    steps: [base.steps[0], plainB],
    replacements: [{
      id: "rb",
      region: ["b", "b"],
      mode: "force",
      steps: [{ id: "rb", strategies: [{ id: "srb", phases: [fromXY("R' D U D' U'", "R2")] }] }],
    }],
  });
  const res = await m.solve("", {
    lookahead: { depth: 1, scope: [["a", "b"]] },
    replacements: { rb: { enabled: true } },
  });
  assert(res.solved);
  assertEquals(
    res.segments[0].phases[0].variantIndex,
    1,
    "a must leave Y, which rb solves cheaply",
  );
  assertEquals(res.segments[1].unitId, "rb");
  assertEquals(res.segments[1].phases[0].caseId, "fromY");
});

Deno.test("lookahead: a dead end ranks last, not first", async () => {
  // The forced unit cannot solve X at all. Counting that dead end as a free continuation
  // made a step steer straight into it, and the solve then threw.
  const base = lookaheadMethod().definition;
  const m = new Method({
    ...base,
    replacements: [{
      id: "rb",
      region: ["b", "b"],
      mode: "force",
      steps: [{
        id: "rb",
        strategies: [{
          id: "srb",
          phases: [algPhase("pr", isSolved, [
            { state: st("R2"), case: { id: "fromY", algs: [{ moves: parseAlg("R2 D U D' U'") }] } },
          ])],
        }],
      }],
    }],
  });
  const res = await m.solve("", {
    lookahead: { depth: 1, scope: [["a", "b"]] },
    replacements: { rb: { enabled: true } },
  });
  assert(res.solved);
  assertEquals(res.segments[1].phases[0].caseId, "fromY");
});

Deno.test("lookahead: a region's own choice weighs the step after it", async () => {
  // Step a replaced by a forced unit with the same two variants. Its exit boundary is the
  // Step pair [a, b], so it must pick the dearer variant that leaves b cheap.
  const base = lookaheadMethod().definition;
  const m = new Method({
    ...base,
    replacements: [{
      id: "ra",
      region: ["a", "a"],
      mode: "force",
      steps: [{
        id: "ra",
        strategies: [{ id: "sra", phases: [...base.steps[0].strategies[0].phases] }],
      }],
    }],
  });
  const res = await m.solve("", {
    lookahead: { depth: 1, scope: [["a", "b"]] },
    replacements: { ra: { enabled: true } },
  });
  assert(res.solved);
  assertEquals(res.segments[0].unitId, "ra");
  assertEquals(res.segments[0].phases[0].variantIndex, 1);
  assertEquals(res.segments[1].phases[0].caseId, "fromY");
});

// --- Region-covering DP (overlapping compete replacements) --------------------
// Steps a,b,c. R1 covers [a,b] cheaply; R2 covers [b,c] cheaply; they overlap at
// b so at most one applies. The DP should cover the span with the best mix.
Deno.test("overlapping compete replacements: the region DP picks the cheapest cover", async () => {
  const s0 = st("R");
  const s1 = applyMoves(s0, parseAlg("U"));
  const s2 = applyMoves(s1, parseAlg("F"));
  const step = (id: string, from: State, to: State, alg: string): Step => ({
    id,
    strategies: [{
      id: `${id}s`,
      phases: [
        algPhase("p", eq(to), [{ state: from, case: { id, algs: [{ moves: parseAlg(alg) }] } }]),
      ],
    }],
  });
  const steps: Step[] = [
    step("a", s0, s1, "U"),
    step("b", s1, s2, "F"),
    // c solves back to the cube state we scrambled from (s0) then to solved:
    {
      id: "c",
      strategies: [{
        id: "cs",
        phases: [
          algPhase("p", isSolved, [{
            state: s2,
            case: { id: "c", algs: [{ moves: parseAlg("F' U' R'") }] },
          }]),
        ],
      }],
    },
  ];
  // R1 [a,b]: one alg s0 -> s2 (cheap). R2 [b,c]: one alg s1 -> solved (cheap).
  const r1: Replacement = {
    id: "r1",
    region: ["a", "b"],
    mode: "compete",
    steps: [{
      id: "r1",
      strategies: [{
        id: "r1s",
        phases: [
          algPhase("p", eq(s2), [{
            state: s0,
            case: { id: "r1", algs: [{ moves: parseAlg("U F") }] },
          }]),
        ],
      }],
    }],
  };
  const r2: Replacement = {
    id: "r2",
    region: ["b", "c"],
    mode: "compete",
    steps: [{
      id: "r2",
      strategies: [{
        id: "r2s",
        phases: [
          algPhase("p", isSolved, [{
            state: s1,
            case: { id: "r2", algs: [{ moves: parseAlg("U' R' D U D' U'") }] },
          }]),
        ],
      }],
    }],
  };
  const method = new Method({ id: "demo", steps, replacements: [r1, r2] });

  const r = await method.solve("R", {
    replacements: { r1: { enabled: true }, r2: { enabled: true } },
  });
  assert(r.solved, "span cover should solve");
  // Every unit is either a plain step or one of the two replacements, covering a,b,c once.
  const ids = r.segments.map((s) => s.unitId);
  assert(ids.length >= 2 && ids.length <= 3, `unexpected cover: ${ids}`);
});

Deno.test("two enabled force replacements with overlapping regions is a settings error", async () => {
  const mk = (id: string, region: [string, string]): Replacement => ({
    id,
    region,
    mode: "force",
    steps: [{
      id,
      strategies: [{
        id: `${id}s`,
        phases: [
          algPhase("p", isSolved, [{
            state: st("R"),
            case: { id, algs: [{ moves: parseAlg("R'") }] },
          }]),
        ],
      }],
    }],
  });
  const steps: Step[] = [
    {
      id: "a",
      strategies: [{
        id: "as",
        phases: [
          algPhase("p", isSolved, [{
            state: st("R"),
            case: { id: "a", algs: [{ moves: parseAlg("R'") }] },
          }]),
        ],
      }],
    },
    {
      id: "b",
      strategies: [{
        id: "bs",
        phases: [
          algPhase("p", isSolved, [{
            state: st("R"),
            case: { id: "b", algs: [{ moves: parseAlg("R'") }] },
          }]),
        ],
      }],
    },
  ];
  const method = new Method({
    id: "demo",
    steps,
    replacements: [mk("x", ["a", "b"]), mk("y", ["b", "b"])],
  });
  await assertRejects(
    () => method.solve("R", { replacements: { x: { enabled: true }, y: { enabled: true } } }),
    SettingsError,
    "overlapping regions",
  );
});

// --- Extras -------------------------------------------------------------------
Deno.test("boundary extra (opt-in, force): a triggered extra replaces its region", async () => {
  // Step "s" normally solved by a padded alg; the extra solves it cheaper when
  // its boundary trigger passes.
  const method = new Method({
    id: "demo",
    steps: [{
      id: "s",
      strategies: [{
        id: "base",
        phases: [
          algPhase("p", isSolved, [{
            state: st("R"),
            case: { id: "base", algs: [{ moves: parseAlg("R' D U D' U'") }] },
          }]),
        ],
      }],
    }],
    extras: [{
      id: "shortcut",
      region: ["s", "s"],
      mode: "force",
      trigger: { kind: "boundary", test: (s) => !isSolved(s) },
      steps: [{
        id: "shortcut",
        strategies: [{
          id: "short",
          phases: [
            algPhase("p", isSolved, [{
              state: st("R"),
              case: { id: "short", algs: [{ moves: parseAlg("R'") }] },
            }]),
          ],
        }],
      }],
    }],
  });
  const off = await method.solve("R"); // extra disabled by default
  assertEquals(off.segments[0].kind, "step");
  const on = await method.solve("R", { extras: { shortcut: { enabled: true } } });
  assertEquals(on.segments[0].kind, "extra");
  assertEquals(on.segments[0].unitId, "shortcut");
  assert(on.solved && on.cost < off.cost);
});

Deno.test("checkpoint extra (opt-in): splices its continuation mid-alg", async () => {
  const sexyCase: AlgCase = {
    id: "sexy",
    // Padded: `D U' D'` is `U'` the long way, so the splice (`R U` + the search's `R' U'`) is
    // cheaper. An exact tie would go to the normal finish: a checkpoint extra competes.
    algs: [{ moves: parseAlg("R U R' D U' D'"), checkpoints: [{ label: "insert", index: 2 }] }],
  };
  const method = new Method({
    id: "demo",
    steps: [{
      id: "ll",
      strategies: [{
        id: "s",
        phases: [algPhase("p", isSolved, [{ state: caseState, case: sexyCase }])],
      }],
    }],
    extras: [{
      id: "mid",
      region: ["ll", "ll"],
      mode: "compete",
      trigger: { kind: "checkpoint", label: "insert" },
      steps: [{
        id: "mid",
        strategies: [{
          id: "cont",
          phases: [{ kind: "search", id: "p", goal: isSolved, moves: [...FACES], maxDepth: 5 }],
        }],
      }],
    }],
  });
  const off = await method.solve("U R U' R'");
  assertEquals(off.segments[0].kind, "step");
  const on = await method.solve("U R U' R'", { extras: { mid: { enabled: true } } });
  assertEquals(on.segments[0].kind, "extra");
  assertEquals(on.segments[0].unitId, "mid");
  assert(on.solved && isSolved(on.finalState));
  // The spliced solution keeps the alg's prefix (first 2 moves) then the extra's continuation.
  assertEquals(formatAlg(on.segments[0].moves.slice(0, 2)), "R U");
});

Deno.test("checkpoint extra with no label auto-scans alg prefixes for the splice", async () => {
  // The step alg declares NO checkpoints and the trigger has NO label: the runner
  // must scan every prefix and find the point where the extra's first phase
  // recognizes. The continuation recognizes ONLY at the "R U" prefix (midState),
  // so a splice can only be found by scanning — not from any pre-declared index.
  // Padded so the splice is strictly cheaper; see the labelled test above.
  const method = autoScanMethod();
  const off = await method.solve("U R U' R'");
  assertEquals(off.segments[0].kind, "step");
  const on = await method.solve("U R U' R'", { extras: { mid: { enabled: true } } });
  assertEquals(on.segments[0].kind, "extra");
  assertEquals(on.segments[0].unitId, "mid");
  assert(on.solved && isSolved(on.finalState));
  // Found the mid-alg splice by scanning: kept the "R U" prefix, then continued. The cut
  // step and the extra's own step are separate segments, both the extra's.
  assert(on.segments.every((s) => s.unitId === "mid"));
  assertEquals(formatAlg(on.segments.flatMap((s) => s.moves).slice(0, 2)), "R U");
});

function autoScanMethod(at?: "move" | "phase") {
  const bareSexy: AlgCase = { id: "sexy", algs: [{ moves: parseAlg("R U R' D U' D'") }] };
  const contCase: AlgCase = { id: "cont", algs: [{ moves: parseAlg("R' U'") }] };
  return new Method({
    id: "demo",
    steps: [{
      id: "ll",
      strategies: [{
        id: "s",
        phases: [algPhase("p", isSolved, [{ state: caseState, case: bareSexy }])],
      }],
    }],
    extras: [{
      id: "mid",
      region: ["ll", "ll"],
      mode: "compete",
      trigger: { kind: "checkpoint", ...(at ? { at } : {}) }, // no label -> auto-scan
      steps: [{
        id: "mid",
        strategies: [{
          id: "cont",
          phases: [algPhase("c", isSolved, [{ state: midState, case: contCase }])],
        }],
      }],
    }],
  });
}

// Two steps from `U R U' R'`'s scramble: `a` takes the cube to X1 (`U R U'`, cheap) or Q
// (`U R U' D`, dearer), and `b` finishes from X1 only. A splice must beat the region's normal
// finish, and both tests below are about what "normal" means.
const SPLICE_START = st("R U R' U'");
const X1 = applyAlg(SPLICE_START, "U R U'");
const Q = applyAlg(SPLICE_START, "U R U' D");
const algStep = (id: string, goal: (s: State) => boolean, from: State, alg: string): Step => ({
  id,
  strategies: [{
    id,
    phases: [algPhase(id, goal, [{ state: from, case: { id, algs: [{ moves: parseAlg(alg) }] } }])],
  }],
});
const spliceMethod = (
  bAlg: string,
  extra: { from: State; alg: string },
  slowB = false,
  at?: "move" | "phase",
) =>
  new Method({
    id: "demo",
    steps: [
      {
        id: "a",
        strategies: [
          algStep("one", oneOf(X1, Q), SPLICE_START, "U R U'").strategies[0],
          algStep("two", oneOf(X1, Q), SPLICE_START, "U R U' D").strategies[0],
        ],
      },
      algStep("b", isSolved, X1, bAlg),
    ],
    // `R'` padded with `D U D' U'` twice, the identity: no two adjacent moves share a family.
    replacements: slowB
      ? [{
        id: "slowB",
        region: ["b", "b"],
        mode: "force",
        steps: [algStep("slowB", isSolved, X1, "R' D U D' U' D U D' U'")],
      }]
      : [],
    extras: [{
      id: "x",
      region: ["a", "b"],
      mode: "compete",
      trigger: { kind: "checkpoint", ...(at ? { at } : {}) },
      steps: [algStep("x", isSolved, extra.from, extra.alg)],
    }],
  });

Deno.test("a splice is judged against the normal finish, forced units included", async () => {
  // From `U R` the extra finishes in 6 moves (`U' R'` then the identity `D U D' U'`): 8 in all.
  // The plain finish, `U R U'` + `R'`, is 4, so the extra loses. But with `slowB` forced over
  // `b` the normal finish is `U R U'` + 9 = 12, and it wins. Judged against the plain `b`, which
  // this solver never runs, it would lose there too.
  const mid = { from: applyAlg(SPLICE_START, "U R"), alg: "U' R' D U D' U'" };
  const on = { extras: { x: { enabled: true } }, replacements: { slowB: { enabled: true } } };
  const plain = await spliceMethod("R'", mid).solve("R U R' U'", on);
  assert(plain.solved && plain.segments.every((g) => g.kind !== "extra"));
  const forced = await spliceMethod("R'", mid, true).solve("R U R' U'", on);
  assert(forced.solved);
  assertEquals(forced.segments.map((g) => g.unitId), ["x", "x"]);
});

Deno.test("a splice is looked for in every route the step raced, not only the one it chose", async () => {
  // The extra recognizes only Q, which only `two` reaches, and `a` chooses `one`: `b` cannot
  // finish from Q. From Q the extra is `D' R'`, so `two` + it is 6 moves against `one` + a
  // 9-move `b`. It is also the end of `two`'s run: a split point, since the extra moves there.
  const res = await spliceMethod("R' D U D' U' D U D' U'", { from: Q, alg: "D' R'" })
    .solve("R U R' U'", { extras: { x: { enabled: true } } });
  assert(res.solved);
  assertEquals(res.segments.map((g) => [g.unitId, g.stepId]), [["x", "a"], ["x", "x"]]);
  assertEquals(formatAlg(res.segments[0].moves), "U R U' D");
});

Deno.test("a checkpoint extra at phase boundaries never splits an insert", async () => {
  // In the auto-scan test above, the case the extra takes exists only two moves into the step's
  // alg. With `at: "phase"` the extra is not offered it, even forced: it fires only on a state a
  // route hands over.
  const method = autoScanMethod("phase");
  for (const mode of ["compete", "force"] as const) {
    const res = await method.solve("U R U' R'", { extras: { mid: { enabled: true, mode } } });
    assert(res.solved && res.segments.every((g) => g.kind !== "extra"));
  }
  // But a state between two phases (here the end of `two`'s run) is one it takes.
  const res = await spliceMethod(
    "R' D U D' U' D U D' U'",
    { from: Q, alg: "D' R'" },
    false,
    "phase",
  )
    .solve("R U R' U'", { extras: { x: { enabled: true } } });
  assertEquals(res.segments.map((g) => [g.unitId, g.stepId]), [["x", "a"], ["x", "x"]]);
});

Deno.test("a forced checkpoint extra splices whenever its case comes up, dearer or not", async () => {
  // As in the test above: from `U R` the extra makes 8 moves against a normal 4, so competing it
  // loses. Forced, a solver who always does it when they get it, it fires all the same.
  const mid = { from: applyAlg(SPLICE_START, "U R"), alg: "U' R' D U D' U'" };
  const method = spliceMethod("R'", mid);
  const compete = await method.solve("R U R' U'", { extras: { x: { enabled: true } } });
  assert(compete.solved && compete.segments.every((g) => g.kind !== "extra"));
  for (const mode of ["force", "prefer"] as const) {
    const forced = await method.solve("R U R' U'", { extras: { x: { enabled: true, mode } } });
    assert(forced.solved && forced.cost > compete.cost);
    assertEquals(forced.segments.map((g) => g.unitId), ["x", "x"]);
  }
  // With no case anywhere, forcing it is not an error: the region is solved normally.
  const none = await spliceMethod("R'", { from: st("F"), alg: "F'" }).solve("R U R' U'", {
    extras: { x: { enabled: true, mode: "force" } },
  });
  assert(none.solved && none.segments.every((g) => g.kind !== "extra"));
});

Deno.test("recommendedSettings apply by default and are overridable by the caller", async () => {
  const method = new Method({
    id: "demo",
    steps: [{ id: "ll", strategies: [searchStrategy, algStrategy] }],
    recommendedSettings: { stepOptions: { ll: { forceStrategy: "alg" } } },
  });
  // Default: the method's recommended forceStrategy applies.
  const def = await method.solve(SEXY);
  assertEquals(def.segments[0].strategyId, "alg");
  // Caller override wins.
  const overridden = await method.solve(SEXY, { stepOptions: { ll: { forceStrategy: "search" } } });
  assertEquals(overridden.segments[0].strategyId, "search");
});

// A force-mode unit whose case table cannot match must fail loudly. The runner
// used to fall through to the region's normal solving, which defeats the point of
// `force`: the mode exists for the curriculum case (ZBLL -> OCLL+PLL for someone
// who does not know full ZBLL), so quietly solving the region with the very Step
// the caller excluded hands back a solution they cannot execute and reports
// success. It also hid three real data gaps in @moishy/algsets — every solve
// still verified, so nothing surfaced until the case tables were audited.
Deno.test("a force replacement that cannot solve its region throws, never falls back", async () => {
  const steps: Step[] = [{
    id: "s",
    strategies: [{
      id: "core",
      phases: [algPhase("p", isSolved, [{
        state: scrambledLL,
        case: { id: "core", algs: [{ moves: parseAlg("U R U' R'") }] },
      }])],
    }],
  }];
  // The replacement's lookup only knows a state this solve never reaches.
  const blind: Replacement = {
    id: "blind",
    region: ["s", "s"],
    mode: "force",
    steps: [{
      id: "blind",
      strategies: [{
        id: "blindS",
        phases: [algPhase("p", isSolved, [{
          state: st("F"),
          case: { id: "nope", algs: [{ moves: parseAlg("F'") }] },
        }])],
      }],
    }],
  };
  const method = new Method({ id: "demo", steps, replacements: [blind] });

  // Sanity: the core step alone solves this scramble, so a fallback would look
  // like success — which is exactly the failure mode being guarded.
  const baseline = await method.solve(SEXY);
  assert(baseline.solved, "core step should solve the scramble on its own");

  await assertRejects(
    () => method.solve(SEXY, { replacements: { blind: { enabled: true, mode: "force" } } }),
    SettingsError,
    "produced no solution",
  );

  // In `compete` mode the same replacement is a no-op, not an error: it simply
  // loses the race and the core steps solve the region.
  const competed = await method.solve(SEXY, {
    replacements: { blind: { enabled: true, mode: "compete" } },
  });
  assert(competed.solved, "compete mode must fall back to the core steps, not throw");
  assertEquals(competed.segments.map((s) => s.unitId), ["s"]);
});

// `compete` means "use this only if it helps", so it must be judged on the whole
// solve, not just its own region. The span DP picks the cheapest cover of the
// region and the runner then continues greedily, so a cheaper region can leave a
// dearer remainder — measured on APB before this was fixed: enabling `eoPair`
// alone made the total worse on 14 of 60 scrambles (worst +7.9).
//
// Setup: the replacement covers step "a" in 1 move where the core step needs 4,
// but it lands in a state that costs step "b" 6 moves instead of 1. Region cover
// 1 < 4, whole solve 7 > 5.
Deno.test("a compete unit that wins its region but loses the solve is not used", async () => {
  const SCRAMBLE = "U R F R' F'";
  const viaCore = st("U"); // core "a" lands here; "b" finishes in one move
  // Replacement lands here; "b" needs ten. Its alg opens on `R'`, which cancels the
  // replacement's `R` at the boundary, so it is padded with `D U D' U'` (the identity, no
  // same-family neighbours) to stay genuinely dearer after that merge.
  const viaRepl = st("U R F R' F' R");

  const method = new Method({
    id: "demo",
    steps: [
      {
        id: "a",
        strategies: [{
          id: "aCore",
          phases: [algPhase("p", eq(viaCore), [{
            state: st(SCRAMBLE),
            case: { id: "aCore", algs: [{ moves: parseAlg("F R F' R'") }] },
          }])],
        }],
      },
      {
        id: "b",
        strategies: [{
          id: "bStep",
          phases: [algPhase("p", isSolved, [
            { state: viaCore, case: { id: "cheap", algs: [{ moves: parseAlg("U'") }] } },
            {
              state: viaRepl,
              case: { id: "dear", algs: [{ moves: parseAlg("R' F R F' R' U' D U D' U'") }] },
            },
          ])],
        }],
      },
    ],
    replacements: [{
      id: "shortcut",
      region: ["a", "a"],
      mode: "compete",
      steps: [{
        id: "shortcut",
        strategies: [{
          id: "shortcutS",
          phases: [algPhase("p", eq(viaRepl), [{
            state: st(SCRAMBLE),
            case: { id: "shortcut", algs: [{ moves: parseAlg("R") }] },
          }])],
        }],
      }],
    }],
  });

  const off = await method.solve(SCRAMBLE);
  const forced = await method.solve(SCRAMBLE, {
    replacements: { shortcut: { enabled: true, mode: "force" } },
  });
  const competed = await method.solve(SCRAMBLE, {
    replacements: { shortcut: { enabled: true, mode: "compete" } },
  });
  assert(off.solved && forced.solved && competed.solved);

  // The premise: the replacement really is cheaper over its own region ...
  const regionCost = (r: typeof off) =>
    r.segments.filter((s) => s.unitId === "a" || s.unitId === "shortcut")
      .reduce((a, s) => a + s.cost, 0);
  assert(
    regionCost(forced) < regionCost(off) - 1e-9,
    `premise: replacement should win its region (${regionCost(forced)} vs ${regionCost(off)})`,
  );
  // ... and really does make the whole solve dearer.
  assert(
    forced.cost > off.cost + 1e-9,
    `premise: replacement should lose the solve (${forced.cost} vs ${off.cost})`,
  );

  // So compete must decline it, and match the leave-it-off solve exactly.
  assertEquals(competed.cost, off.cost);
  assert(
    !competed.segments.some((s) => s.unitId === "shortcut"),
    "compete used a unit that made the whole solve dearer",
  );
});

Deno.test("a compete unit that improves the solve is still used", async () => {
  // The mirror of the above: when the shortcut genuinely wins, compete takes it.
  const SCRAMBLE = "R U R' U'";
  const method = new Method({
    id: "demo",
    steps: [{
      id: "s",
      strategies: [{
        id: "padded",
        phases: [algPhase("p", isSolved, [{
          state: st(SCRAMBLE),
          case: { id: "padded", algs: [{ moves: parseAlg("U R U' R' D U D' U'") }] },
        }])],
      }],
    }],
    replacements: [{
      id: "short",
      region: ["s", "s"],
      mode: "compete",
      steps: [{
        id: "short",
        strategies: [{
          id: "shortS",
          phases: [algPhase("p", isSolved, [{
            state: st(SCRAMBLE),
            case: { id: "short", algs: [{ moves: parseAlg("U R U' R'") }] },
          }])],
        }],
      }],
    }],
  });
  const competed = await method.solve(SCRAMBLE, {
    replacements: { short: { enabled: true, mode: "compete" } },
  });
  assert(competed.solved);
  assert(
    competed.segments.some((s) => s.unitId === "short"),
    "compete declined a unit that improves the solve",
  );
});

// Two steps meeting on the same face: step A's only route ends in `F`, step B's opens
// with `F'`. A human turns neither. The finished solution must cancel them, while each
// segment keeps its own moves so its step's goal still holds at its own boundary, and
// B's cost must refund the `F` that A charged for, so `cost` describes what is executed.
Deno.test("moves that meet at a step boundary cancel in the solution, not in the segments", async () => {
  const afterA = st("F"); // A takes the scramble `R` to `F`; B takes `F` to solved
  const method = new Method({
    id: "demo",
    steps: [
      {
        id: "a",
        strategies: [{
          id: "a",
          phases: [algPhase("a", eq(afterA), [{
            state: st("R"),
            case: { id: "a", algs: [{ moves: parseAlg("R' F") }] },
          }])],
        }],
      },
      {
        id: "b",
        strategies: [{
          id: "b",
          phases: [algPhase("b", isSolved, [{
            state: afterA,
            case: { id: "b", algs: [{ moves: parseAlg("F'") }] },
          }])],
        }],
      },
    ],
  });
  const r = await method.solve("R");
  assert(r.solved);
  assertEquals(formatAlg(r.segments[0].moves), "R' F");
  assertEquals(formatAlg(r.segments[1].moves), "F'");
  assert(statesEqual(applyMoves(st("R"), r.segments[0].moves), afterA), "A's goal holds at A");
  assertEquals(r.solutionString, "R'");
  assert(r.segments[1].cost < 0, `B should refund A's F, got ${r.segments[1].cost}`);
});

// --- falling back, strategy tiers, unit search caps --------------------------

// A replacement whose only strategy recognizes nothing on the test scramble.
const neverAnswers: Strategy = {
  id: "never",
  phases: [algPhase("n", isSolved, [{
    state: st("F"),
    case: { id: "f", algs: [{ moves: parseAlg("F'") }] },
  }])],
};
const llMethod = (replacement: Replacement) =>
  new Method({
    id: "demo",
    steps: [{ id: "ll", strategies: [algStrategy] }],
    replacements: [replacement],
  });

Deno.test("force: used when it answers", async () => {
  const method = llMethod({
    id: "r",
    region: ["ll", "ll"],
    mode: "force",
    steps: [{ id: "r", strategies: [searchStrategy] }],
  });
  const r = await method.solve(SEXY, { replacements: { r: { enabled: true } } });
  assertEquals(r.segments[0].unitId, "r");
  assert(r.solved);
});

Deno.test("a forced unit that only looks algs up throws when nothing answers; prefer is force", async () => {
  // An alg table with no alg for the state is a data gap, not an outcome to route around.
  const unit: Replacement = {
    id: "r",
    region: ["ll", "ll"],
    mode: "force",
    steps: [{ id: "r", strategies: [neverAnswers] }],
  };
  for (const mode of ["force", "prefer"] as const) {
    await assertRejects(
      () => llMethod(unit).solve(SEXY, { replacements: { r: { enabled: true, mode } } }),
      SettingsError,
      "produced no solution",
    );
  }
  // Unless its author says its region may be solved normally instead.
  const r = await llMethod({ ...unit, fallback: true }).solve(SEXY, {
    replacements: { r: { enabled: true } },
  });
  assertEquals(r.segments[0].unitId, "ll");
  assert(r.solved);
});

Deno.test("tiers: a higher tier is used only when every lower one fails, whatever it costs", async () => {
  // The padded alg is dearer than the search; in a lower tier it still wins.
  const tiered = (first: Strategy) =>
    llMethod({
      id: "r",
      region: ["ll", "ll"],
      mode: "force",
      steps: [{ id: "r", strategies: [first, { ...searchStrategy, tier: 1 }] }],
    });
  const preferred = await tiered(algStrategy).solve(SEXY, {
    replacements: { r: { enabled: true } },
  });
  assertEquals(preferred.segments[0].strategyId, "alg");
  const fellBack = await tiered(neverAnswers).solve(SEXY, {
    replacements: { r: { enabled: true } },
  });
  assertEquals(fellBack.segments[0].strategyId, "search");
});

Deno.test("a unit's searchMaxDepth override makes its search give up, and a forced search falls back", async () => {
  // A search finding nothing within its caps is an ordinary outcome: the region is solved
  // normally, as an XXcross that is not there gives way to the cross and pairs.
  const unit: Replacement = {
    id: "r",
    region: ["ll", "ll"],
    mode: "force",
    steps: [{ id: "r", strategies: [searchStrategy] }],
  };
  const capped = { replacements: { r: { enabled: true, searchMaxDepth: { s: 2 } } } }; // SEXY needs 4
  const r = await llMethod(unit).solve(SEXY, capped);
  assertEquals(r.segments[0].unitId, "ll");
  assert(r.solved);
  // Unless its author says its fallback is no use to this solver.
  await assertRejects(
    () => llMethod({ ...unit, fallback: false }).solve(SEXY, capped),
    SettingsError,
    "produced no solution",
  );
});

Deno.test("a prefer replacement (an alias of force) overlapping a force one is a settings error", async () => {
  const method = new Method({
    id: "demo",
    steps: [{ id: "ll", strategies: [algStrategy] }],
    replacements: [
      {
        id: "p",
        region: ["ll", "ll"],
        mode: "prefer",
        steps: [{ id: "p", strategies: [searchStrategy] }],
      },
      {
        id: "f",
        region: ["ll", "ll"],
        mode: "force",
        steps: [{ id: "f", strategies: [searchStrategy] }],
      },
    ],
  });
  await assertRejects(
    () => method.solve(SEXY, { replacements: { p: { enabled: true }, f: { enabled: true } } }),
    SettingsError,
    "overlapping regions",
  );
});
