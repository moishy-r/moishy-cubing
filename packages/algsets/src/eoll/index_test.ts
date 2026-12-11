import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  eoSignature,
  formatAlg,
  invert,
  normalizeOrientation,
  solvedCube,
} from "@moishy/cubing-core";
import { assertValidAlgSet } from "../validate.ts";
import { eoll } from "./index.ts";

Deno.test("eoll is structurally valid", () => {
  assertValidAlgSet(eoll);
});

Deno.test("eoll has the expected case count", () => {
  assertEquals(eoll.cases.length, 3);
});

// The U-layer edge orientation pattern, up to AUF (rotations of the four slots).
const U_EDGES = eoSignature([0, 1, 2, 3]);
const upToAuf = (k: string) => [0, 1, 2, 3].map((i) => k.slice(i) + k.slice(0, i)).sort()[0];

// Every alg — not just the primary the case is recognized from — must produce its case's
// edge pattern and touch nothing outside the last layer. Corners are free to move: they
// are the next look's job.
Deno.test("every eoll alg orients its case's edges and preserves F2L", () => {
  const expected: Record<string, string> = { line: "0101", "l-shape": "0011", dot: "1111" };
  for (const c of eoll.cases) {
    for (const v of c.algs) {
      const alg = formatAlg(v.moves);
      const state = applyMoves(solvedCube(), invert(v.moves));
      assertEquals(upToAuf(U_EDGES(state)), expected[c.id], `${c.id}: ${alg}`);
      const n = normalizeOrientation(state);
      // Edge slots 4-11 are the D and middle layers; corner slots 4-7 the D layer.
      for (let e = 4; e < 12; e++) {
        assert(n.ep[e] === e && n.eo[e] === 0, `${c.id}: ${alg} disturbs edge ${e}`);
      }
      for (let k = 4; k < 8; k++) {
        assert(n.cp[k] === k && n.co[k] === 0, `${c.id}: ${alg} disturbs corner ${k}`);
      }
    }
  }
});
