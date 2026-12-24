import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  cornerSignature,
  type CubeState,
  type Move,
  regionSolvedLRHome,
  solvedCube,
} from "@moishy/cubing-core";
import { assertValidAlgSet } from "../validate.ts";
import { cmll } from "./index.ts";

const U4: Move[][] = [
  [],
  ...([1, 2, 3] as const).map((amount) => [{ family: "U", amount }]),
] as Move[][];
const BLOCKS = regionSolvedLRHome({ corners: [4, 5, 6, 7], edges: [4, 6, 8, 9, 10, 11] });
const corners = cornerSignature();
const SOLVED = new Set(U4.map((u) => corners(applyMoves(solvedCube(), u))));

Deno.test("cmll is valid: every alg solves its case's corners and keeps both blocks", () => {
  assertValidAlgSet(cmll, { goal: (s: CubeState) => BLOCKS(s) && SOLVED.has(corners(s)) });
  assertEquals(cmll.cases.length, 42);
});

Deno.test("cmll covers every corner state but the solved one, each by one case", () => {
  const seen = new Map<string, string>();
  for (const c of cmll.cases) {
    for (const post of U4) {
      for (const pre of U4) {
        // A pre-AUF after the case's state, a post-AUF before it.
        const s = applyMoves(solvedCube(), post);
        const alg = c.algs[0].moves;
        const at = applyMoves(
          applyMoves(s, [...alg].reverse().map((m) => ({ ...m, amount: 4 - m.amount }) as Move)),
          pre,
        );
        const key = corners(at);
        assert((seen.get(key) ?? c.id) === c.id, `${c.id} and ${seen.get(key)} overlap`);
        seen.set(key, c.id);
      }
    }
  }
  // 4! permutations times 3^3 orientations, less the four that need only a U turn.
  assertEquals(seen.size, 648 - 4);
});
