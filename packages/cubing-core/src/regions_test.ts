import { assert, assertEquals } from "@std/assert";
import { applyMoves, solvedCube } from "./cube-state.ts";
import { parseAlg } from "./notation.ts";
import { regionCoordinate } from "./regions.ts";

Deno.test("regionCoordinate keys regions past nine pieces without collisions", () => {
  // Ten pieces: the cross and three F2L pairs. One packed number would overflow.
  const region = { corners: [4, 5, 6], edges: [4, 5, 6, 7, 8, 9, 10] };
  const key = regionCoordinate(region);
  const at = (alg: string) => key(applyMoves(solvedCube(), parseAlg(alg)), null);
  // Every one of these moves the region's pieces differently, so every key is distinct.
  const algs = ["", "R", "R'", "R2", "R U R'", "R U", "F", "B'", "L D", "D L", "F2 B2"];
  assertEquals(new Set(algs.map(at)).size, algs.length);
  // U never touches the region: same pieces, same key.
  assertEquals(at("U"), at(""));
  // The previous move's family is part of the key.
  const s = applyMoves(solvedCube(), parseAlg("U"));
  assert(key(s, parseAlg("U")[0]) !== key(s, null));
});
