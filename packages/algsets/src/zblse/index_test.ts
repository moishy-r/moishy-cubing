import { assertEquals } from "@std/assert";
import {
  applyMoves,
  type CubeState,
  type Move,
  regionSolvedStrict,
  solvedCube,
} from "@moishy/cubing-core";
import { assertValidAlgSet } from "../validate.ts";
import { zblse, zblseSignature } from "./index.ts";

const F2L = regionSolvedStrict({ corners: [4, 5, 6, 7], edges: [4, 5, 6, 7, 8, 9, 10, 11] });
const goal = (s: CubeState) => F2L(s) && s.eo.every((o) => o === 0);
const turn = (family: "U" | "M", amount: 1 | 2 | 3): Move => ({ family, amount });

Deno.test("zblse is valid: every alg finishes F2L with the edges oriented", () => {
  assertValidAlgSet(zblse, { goal, auf: ["U"] });
  assertEquals(zblse.cases.length, 247);
});

Deno.test("zblse covers every M/U state with the centers home", () => {
  const all = new Map([[zblseSignature(solvedCube()), solvedCube()]]);
  for (const s of all.values()) {
    for (const m of [turn("U", 1), turn("M", 1)]) {
      const t = applyMoves(s, [m]);
      if (!all.has(zblseSignature(t))) all.set(zblseSignature(t), t);
    }
  }
  const home = [...all.values()].filter((s) => s.cn.every((c, i) => c === i));
  // 16 orientations of an even number of 6 slots' edges, doubled, times 30 placements.
  assertEquals(home.length, 960);
  const missing = home.filter((s) =>
    !goal(s) &&
    ![0, 1, 2, 3].some((a) => zblse.find(a === 0 ? s : applyMoves(s, [turn("U", a as 1)])))
  );
  assertEquals(missing.length, 0);
});
