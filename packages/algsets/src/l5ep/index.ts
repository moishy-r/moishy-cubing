/**
 * L5EP (ZZ-Zipper) — algorithm case data for `@moishy/algsets`.
 *
 * Last Five Edges Permutation: every corner solved (by COLL, the last slot's corner having been
 * solved already) and every edge oriented, with the last slot's edge in the U layer. One alg
 * permutes the four last-layer edges and that one, solving the cube. 12 cases up to AUF, all
 * here; the states with the slot's edge already home are EPLL and are not repeated. Authored for
 * the front-right slot.
 *
 * Transcribed from a "ZZ-Zipper algs" spreadsheet (L5EP tab), December 2026: ids `l5ep-<n>`
 * reading the sheet's two columns row by row, alternatives after the primary. Checked by brute
 * force over the whole state space (see `index_test.ts`). Every case is present and every alg
 * solves its case; nothing needed correcting.
 *
 * ```ts
 * import { l5ep } from "@moishy/algsets/l5ep";
 * l5ep.cases.length; // 12
 * ```
 *
 * @module
 */
import { type AlgSet, defineAlgSet } from "../define.ts";

/** L5EP: permute the last five edges, the corners solved and the slot's edge in the U layer. */
export const l5ep: AlgSet = defineAlgSet({
  id: "l5ep",
  name: "L5EP",
  cases: [
    { id: "l5ep-1", algs: ["R U2 R' U R U R' U2 R U' R'"] },
    { id: "l5ep-2", algs: ["R U R' U2 R U' R' U' R U2 R'"] },
    { id: "l5ep-3", algs: ["U R' U' R' U' R' U R U R", "r' S2 r U' r' S2 r"] },
    { id: "l5ep-4", algs: ["U' R' U' R' U' R U R U R", "U2 r' S2 r U r' S2 r"] },
    {
      id: "l5ep-5",
      algs: ["U2 R2 U R' U' R' U2' R U R U' R2'", "R' U' S R2' S' R2 U R", "U2 r' S2 r U2 r' S2 r"],
    },
    {
      id: "l5ep-6",
      algs: [
        "U' r M' U M2 U2 M2 U M2 R'",
        "U' R U' R2 S2 R2 U R2 S2 R",
        "U' R' U2 R U2 R2 U2 R2 U2 R U2 R",
      ],
    },
    { id: "l5ep-7", algs: ["U' R' F' R U2 R U' R' U' R' F R2 U R'"] },
    { id: "l5ep-8", algs: ["U R' F' R U R U R' U2 R' F R U R U' R'", "M' U R U' r' S' R U R' S"] },
    {
      id: "l5ep-9",
      algs: [
        "U' R' D' R' F2 R2 U' R2 F2 R2 U' R' D R",
        "U R U R' U R U R' U2 R U' R' U' R U R'",
        "U R' U' R' U R2 U2 R' U R U' R2 U2 R2 U2 R",
      ],
    },
    {
      id: "l5ep-10",
      algs: ["R' D' R U R2 F2 R2 U R2 F2 R D R", "U2 R U' R' U R U R' U2 R U' R' U' R U' R'"],
    },
    { id: "l5ep-11", algs: ["U2 R U' R' U' R U2 R' U R U R'"] },
    { id: "l5ep-12", algs: ["U R U R' U2 R U R' U' R' U' R2 U' R2 U2 R"] },
  ],
});
