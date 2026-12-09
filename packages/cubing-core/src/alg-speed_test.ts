import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { algSpeed, createAlgSpeedCostModel } from "./alg-speed.ts";
import { applyAlg, isSolved, solvedCube } from "./cube-state.ts";
import { Method } from "./method.ts";
import { createDefaultMoveCostModel, scoreAlg } from "./move-cost.ts";
import { formatAlg, invert, parseAlg } from "./notation.ts";
import { regionSolved } from "./regions.ts";
import { type AlgorithmicPhase, runPhase, type SearchPhase } from "./step.ts";

// Pins the port. These are the port's own outputs at BatchSolver's default parameters,
// recorded when it was written; a change means the simulation changed, not a tuning.
Deno.test("algSpeed scores known algs as recorded", () => {
  const cases: [string, number][] = [
    ["R U R'", 3.4],
    ["F' U' F", 5],
    ["R2 u R2 u' R2", 6.9],
    ["U R S' R' U R S R'", 8.8],
    ["U' R' F R F' R U' R'", 8.9],
    ["y' R' U2 R U R' U' R", 10.4],
    ["R U' R' F' U2 F", 10.5],
    ["F' U2 F U F' U' F", 11.6],
    ["R U' L U' R' U L'", 13.1],
    ["R' u L u' R u L' u'", 14.7],
  ];
  for (const [alg, want] of cases) assertEquals(algSpeed(alg), want, alg);
});

Deno.test("algSpeed scores a wide move as its outer move, and rejects unknown moves", () => {
  assertEquals(algSpeed("R u R'"), algSpeed("R U R'"));
  assertThrows(() => algSpeed("R Q R'"));
});

Deno.test("the cost model adds uPremium per u turn and nothing else", () => {
  const m = createAlgSpeedCostModel();
  assertAlmostEquals(m.sequenceCost!(parseAlg("R2 u R2 u' R2"), null), 6.9 + 2);
  assertAlmostEquals(m.sequenceCost!(parseAlg("R U R'"), null), 3.4);
  const flat = createAlgSpeedCostModel({ uPremium: 0 });
  assertAlmostEquals(flat.sequenceCost!(parseAlg("R2 u R2 u' R2"), null), 6.9);
  assertEquals(m.sequenceCost!([], null), 0);
});

Deno.test("scoreAlg prices a sequence model whole, not move by move", () => {
  const m = createAlgSpeedCostModel();
  assertEquals(scoreAlg(parseAlg("y' R' U2 R U R' U' R"), m), 10.4);
});

Deno.test("cost() is the search proxy: the default MCC unless given another", () => {
  const mcc = createDefaultMoveCostModel();
  const m = createAlgSpeedCostModel();
  const move = parseAlg("F")[0];
  assertEquals(
    m.cost(move, { prevMove: null, index: 0 }),
    mcc.cost(move, { prevMove: null, index: 0 }),
  );
});

// The case that motivated the switch: the same F2L case solved F-heavy or with a y' and
// R moves. MCC prefers the F-heavy alg; algSpeed (and a human) prefer the rotation.
const F_HEAVY = "F' U2 F U F' U' F";
const ROTATED = "y' R' U2 R U R' U' R";
const f2lSolved = regionSolved({ corners: [4, 5, 6, 7], edges: [4, 5, 6, 7, 8, 9, 10, 11] });
const twoWays: AlgorithmicPhase = {
  kind: "algorithmic",
  id: "pair",
  goal: f2lSolved,
  cases: {
    find: () => ({
      id: "pair",
      algs: [{ moves: parseAlg(F_HEAVY) }, { moves: parseAlg(ROTATED) }],
    }),
  },
};
const pairState = applyAlg(solvedCube(), formatAlg(invert(parseAlg(F_HEAVY))));

Deno.test("an algorithmic phase picks its variant by sequenceCost when the model has one", () => {
  assert(f2lSolved(applyAlg(pairState, ROTATED)), "both algs solve the case");
  const mcc = runPhase(twoWays, pairState)!;
  assertEquals(formatAlg(mcc.moves), F_HEAVY);
  const speed = runPhase(twoWays, pairState, { costModel: createAlgSpeedCostModel() })!;
  assertEquals(formatAlg(speed.moves), ROTATED);
  assertEquals(speed.cost, 10.4);
});

Deno.test("a search result is re-priced whole with a sequence model", () => {
  const phase: SearchPhase = {
    kind: "search",
    id: "solve",
    goal: isSolved,
    moves: ["U", "R"],
    maxDepth: 4,
  };
  const seg = runPhase(phase, applyAlg(solvedCube(), "R U'"), {
    costModel: createAlgSpeedCostModel(),
  })!;
  assertEquals(formatAlg(seg.moves), "U R'");
  assertEquals(seg.cost, algSpeed("U R'"));
});

Deno.test("a method's recommended moveCostModel applies when the caller passes none", async () => {
  const def = {
    id: "pair-only",
    steps: [{ id: "pair", strategies: [{ id: "pair", phases: [twoWays] }] }],
  };
  const scramble = formatAlg(invert(parseAlg(F_HEAVY)));
  const plain = await new Method(def).solve(scramble);
  assertEquals(plain.solutionString, F_HEAVY);
  const rec = await new Method({
    ...def,
    recommendedSettings: { moveCostModel: createAlgSpeedCostModel() },
  })
    .solve(scramble);
  assertEquals(rec.solutionString, ROTATED);
  // ...and an explicit setting still wins over the recommendation.
  const explicit = await new Method({
    ...def,
    recommendedSettings: { moveCostModel: createAlgSpeedCostModel() },
  })
    .solve(scramble, { moveCostModel: createDefaultMoveCostModel() });
  assertEquals(explicit.solutionString, F_HEAVY);
});
