import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  type CubeState,
  Method,
  type MoveCostModel,
  parseAlg,
  regionSolved,
  search,
  solvedCube,
} from "@moishy/cubing-core";
import { F2L } from "./f2l.ts";
import {
  allEdgesOriented,
  EO_LINE,
  eoArrowStep,
  eoCrossStep,
  eoLineStep,
  eoSearch,
  zzF2lStep,
} from "./zz.ts";

const SCRAMBLES = [
  "R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'",
  "D2 F2 U' B2 R2 D' L2 U2 F2 U' R B' L' D' F2 R' B U' F' L2",
  "B2 U2 L2 F2 D R2 D' F2 U2 B2 L B' U' F R' D' B L2 F' R U'",
  "F2 R2 D B2 U' L2 U2 F2 D' R2 B2 L' D' F R2 U B' L2 D2 R U2",
];
const UNIT: MoveCostModel = { cost: () => 1 };
const at = (alg: string) => applyMoves(solvedCube(), parseAlg(alg));
const lineAndEo = (s: CubeState) => regionSolved(EO_LINE)(s) && allEdgesOriented(s);

// The heuristic maxes several tables; a blind search over the same goal says whether that max
// ever overshoots. Short scrambles, so the blind search finishes.
Deno.test("the EOLine search is optimal: it matches a blind search", () => {
  const phase = eoSearch("eoLine", EO_LINE, { costModel: UNIT });
  for (const alg of ["F", "R F' U", "B L F2 D", "F R' B U L'"]) {
    const s = at(alg);
    const guided = search({ start: s, ...phase, costModel: UNIT });
    const blind = search({
      start: s,
      goal: phase.goal,
      moves: phase.moves,
      costModel: UNIT,
      maxDepth: 6,
      maxNodes: 20_000_000,
    });
    assert(guided.found && blind.found, alg);
    assertEquals(guided.cost, blind.cost, `"${alg}"`);
  }
});

Deno.test("EOCross, EOArrow and ZZ F2L each leave what they claim", async () => {
  const cross = regionSolved({ corners: [], edges: [4, 5, 6, 7] });
  const zz = (first: ReturnType<typeof eoLineStep>) =>
    new Method({ id: "t", label: "t", steps: [first, zzF2lStep()] });
  for (
    const [first, check] of [
      [eoCrossStep(), (s: CubeState) => cross(s) && allEdgesOriented(s)],
      [eoArrowStep(), (s: CubeState) => lineAndEo(s) && (s.ep[4] === 4 || s.ep[6] === 6)],
      [eoLineStep(), lineAndEo],
    ] as const
  ) {
    for (const scramble of SCRAMBLES) {
      const res = await zz(first).solve(scramble);
      // A method with no last layer: "solved" is never true, so judge each segment.
      const [eo, f2l] = res.segments;
      assert(eo && f2l, `${first.id}: "${scramble}"`);
      assert(check(eo.phases.at(-1)!.endState), `${first.id} goal: "${scramble}"`);
      const end = f2l.phases.at(-1)!.endState;
      assert(regionSolved(F2L)(end) && allEdgesOriented(end), `F2L: "${scramble}"`);
      // `R U L` only: nothing that could flip an edge or disturb the line.
      assert(f2l.moves.every((m) => "RUL".includes(m.family)), `F2L moves: "${scramble}"`);
    }
  }
});
