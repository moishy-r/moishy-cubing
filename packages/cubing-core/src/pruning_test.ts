import { assert, assertEquals } from "@std/assert";
import { applyMoves, solvedCube } from "./cube-state.ts";
import type { MoveCostModel } from "./move-cost.ts";
import { parseAlg } from "./notation.ts";
import { eoHeuristic } from "./pruning.ts";
import { search } from "./search.ts";

const UNIT: MoveCostModel = { cost: () => 1 };
const FACES = ["U", "D", "L", "R", "F", "B"] as const;

// With the goal exactly "every edge oriented, DF and DB home", the table's projection IS the
// goal, so it must be the true optimum, not just a bound. Checked against a blind search.
Deno.test("eoHeuristic is exact for the EOLine goal under unit costs", () => {
  const h = eoHeuristic([5, 7], [...FACES], UNIT);
  const goal = (s: ReturnType<typeof solvedCube>) =>
    s.ep[5] === 5 && s.ep[7] === 7 && s.eo.every((o) => o === 0);
  for (
    const alg of ["", "F", "B'", "R U F", "F R B", "L F' U2 B", "D F2 R B'", "F U R' B D"]
  ) {
    const s = applyMoves(solvedCube(), parseAlg(alg));
    const optimum = search({
      start: s,
      goal,
      moves: [...FACES],
      costModel: UNIT,
      maxDepth: 6,
      maxNodes: 20_000_000,
    });
    assert(optimum.found, alg);
    assertEquals(h(s), optimum.cost, `"${alg}"`);
  }
});

Deno.test("eoHeuristic refuses moves that turn the centres, and more than two edges", () => {
  let threw = 0;
  try {
    eoHeuristic([5], ["R", "M"], UNIT);
  } catch {
    threw++;
  }
  try {
    eoHeuristic([4, 5, 6], [...FACES], UNIT);
  } catch {
    threw++;
  }
  assertEquals(threw, 2);
});
