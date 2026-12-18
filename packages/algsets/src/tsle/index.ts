/**
 * TSLE (ZZ-CT) — algorithm case data for `@moishy/algsets`.
 *
 * Twist and Solve the Last Edge: with every edge oriented and F2L done but for the front-right
 * slot's edge — its corner free, anywhere in the U layer or in the slot — insert the edge and
 * orient every corner, the free one included (D colour up if it is in the U layer). TTLL follows.
 *
 * The state space is the edge's five places times every corner-orientation pattern: 104 cases up
 * to AUF. 98 are here — the 81 with the edge in the U layer (ids `U<twist><oriented>-<n>`), the 16
 * with it in the slot and the slot corner twisted (`SCw-`, `SCcw-`), and `OLL-23` — and the other
 * six are OCLL, which the source defers to and a step takes from OLL.
 *
 * Transcribed from Swagrid's ZZ-CT document (after SoncScoot's), December 2026.
 *
 * Corrections, each found by running the alg against its case: two algs open with a D-layer
 * adjust and never undo it — `SCw-1`'s second (`U' D' R' D R U R' D' R`) and `SCcw-7`'s first
 * (`D2 B' R2 U2 R2 U R2 U R2 B`) — and are kept with the closing `D` / `D2`, after the case's
 * other alg.
 *
 * ```ts
 * import { tsle } from "@moishy/algsets/tsle";
 * tsle.cases.length; // 98
 * ```
 *
 * @module
 */

import { type AlgSet, defineAlgSet } from "../define.ts";

/** TSLE: 98 cases. */
export const tsle: AlgSet = defineAlgSet({
  id: "tsle",
  name: "TSLE",
  cases: [
    { id: "UN3-1", algs: ["U R U' R' U' R U' R' U R U' R'", "L' U2 R U R' U2 L"] },
    { id: "UN2-1", algs: ["R U' R'"] },
    {
      id: "UN2-2",
      algs: ["U' R U2 R' U2 R U2 R'", "U' l' U' l U l F' l' F", "U' R' F R U R U' R' F'"],
    },
    { id: "UN2-3", algs: ["R2 D R' U' R D' R2"] },
    { id: "UN2-4", algs: ["R U' R' U R' U' R U' R' U2 R"] },
    { id: "UN2-5", algs: ["R U R' U2 R U' R' U' R U R'"] },
    { id: "UN2-6", algs: ["R U R' U' R U' R'"] },
    { id: "UN1-1", algs: ["U R U' R' U R U2 R'"] },
    { id: "UN1-2", algs: ["U2 R U2 R' U R U2 R'"] },
    { id: "UN1-3", algs: ["U' R U' R' U R U R' U' R U' R'"] },
    { id: "UN1-4", algs: ["U R' U' R2 U' R2 U2 R"] },
    { id: "UN1-5", algs: ["R U R' U2 R U2 R' U R U' R'"] },
    { id: "UN1-6", algs: ["U' R U' R' U R U' R'"] },
    { id: "UN1-7", algs: ["U' R U R' U2 R U2 R'"] },
    { id: "UN1-8", algs: ["U' L' U R U' R' L", "U R U2 R' U' R U2 R' U' R U' R'"] },
    { id: "UN1-9", algs: ["R U2 R' U R U' R' U R U' R'"] },
    { id: "UN1-10", algs: ["U R U2 R'"] },
    { id: "UN1-11", algs: ["U' R U2 R' U R U' R'"] },
    { id: "UN1-12", algs: ["U' R U R' U' R U R'"] },
    { id: "UN0-1", algs: ["R U' R' U' R U R' U R U2 R'"] },
    { id: "UN0-2", algs: ["R U' R2 U2 R U R' U R"] },
    { id: "UN0-3", algs: ["R U R D R' U2 R D' R2"] },
    { id: "UN0-4", algs: ["U R U' R' U R U' R' U R U2 R'"] },
    { id: "UN0-5", algs: ["U R U' R' U' R U' R' U' R U R' U"] },
    { id: "UN0-6", algs: ["U2 R U R' U' R U R' U2 R U R'"] },
    { id: "UN0-7", algs: ["R U' R' U R U2 R' U' R U' R'"] },
    { id: "UN0-8", algs: ["R U R' U' R U R' U' R U' R'"] },
    { id: "UCw4-1", algs: ["U R U' R' U2 R U R'"] },
    { id: "UCw3-1", algs: ["U' R U R' U R U' R'"] },
    { id: "UCw3-2", algs: ["U' L U' R U R' L'", "R U R' U R U R' U R U' R' U' R U2 R'"] },
    { id: "UCw3-3", algs: ["U R U' R' U' R U R' U R U' R'"] },
    { id: "UCw3-4", algs: ["U2 R U R' U' R U' R' U2 R U' R'"] },
    { id: "UCw3-5", algs: ["U2 F R U R' U' R' F' R", "R' U2 R U R' U R U' R U R'"] },
    { id: "UCw3-6", algs: ["R' D' r U2 r' D R"] },
    { id: "UCw2-1", algs: ["U2 R U2 R' U2 R U R'"] },
    { id: "UCw2-2", algs: ["R' D' R U R' D R U R U R'", "U R U2 R' U2 R U R' U2 R U R'"] },
    { id: "UCw2-3", algs: ["R U R' U R U' R' U' R U' R'"] },
    {
      id: "UCw2-4",
      algs: ["U2 R U R D R' U R D' R' U' R'", "R U' R' U R U2 R' U' R U R' U R U R'"],
    },
    { id: "UCw2-5", algs: ["U2 R U' R' U2 R U R' U R U' R'"] },
    { id: "UCw2-6", algs: ["L R U' R' U L'"] },
    { id: "UCw2-7", algs: ["U2 F' R U R' U' R' F R", "R U' R U R' U R U2 R' U R'"] },
    { id: "UCw2-8", algs: ["U2 R U R'"] },
    { id: "UCw2-9", algs: ["U R U' R' U R U' R' U2 R U R'"] },
    { id: "UCw2-10", algs: ["U' R U R' U' R U' R' U R U R'"] },
    { id: "UCw2-11", algs: ["R U2 R' U' R U R' U2 R U' R'"] },
    { id: "UCw2-12", algs: ["U2 R U R2 D' R U2 R' D R", "R U' R' U2 R U R' U2 R U R'"] },
    { id: "UCw1-1", algs: ["R U' R' U R U R' U2 R U R'"] },
    { id: "UCw1-2", algs: ["U' R U R' U R U2 R' U' R U2 R'"] },
    { id: "UCw1-3", algs: ["U R U R' U' R U R' U2 R U' R'"] },
    {
      id: "UCw1-4",
      algs: ["U R U R D R' U2 R D' R' U' R'", "U R U2 R' U2 R U2 R' U2 R U R' U R U' R'"],
    },
    { id: "UCw1-5", algs: ["U2 R U R' U R U2 R' U R U R'"] },
    { id: "UCw1-6", algs: ["R' D' R U R' D R2 U R'", "R U2 R' U' R U R' U' R U2 R'"] },
    { id: "UCw1-7", algs: ["R U R' U R U R'"] },
    { id: "UCw1-8", algs: ["U R U R' U' R U R' U' R U2 R'"] },
    {
      id: "UCcw3-1",
      algs: ["R U' R2 D' R U2 R' D R", "R U' R' R' D' R U2 R' D R", "R U R' U' R U2 R' U' R U2 R'"],
    },
    { id: "UCcw2-1", algs: ["U' R F R' U R U' F' R'", "R U2 R' U R U R' U R U' R'"] },
    { id: "UCcw2-2", algs: ["U' R U' R' U2 R U2 R'"] },
    { id: "UCcw2-3", algs: ["R U2 R' U R U2 R' U R U' R'"] },
    { id: "UCcw2-4", algs: ["U' R' U' R U' R U R2 U R"] },
    { id: "UCcw2-5", algs: ["U' R U R' U2 R U' R' U R U2 R'"] },
    { id: "UCcw2-6", algs: ["R U' R' U' R U' R' U2 R U' R'"] },
    { id: "UCcw1-1", algs: ["R' U' R U' R' U2 R2 U2 R'"] },
    { id: "UCcw1-2", algs: ["R U R' U R U' R' U R U R'"] },
    { id: "UCcw1-3", algs: ["R U' R' U2 R U' R' U2 R U' R'"] },
    { id: "UCcw1-4", algs: ["U' R U2 R' U' R U2 R' U2 R U R'"] },
    { id: "UCcw1-5", algs: ["U R U R' U2 R U' R'"] },
    { id: "UCcw1-6", algs: ["U R' U2 R U R' U R2 U' R'", "R U' R2 D' R U' R' D R"] },
    { id: "UCcw1-7", algs: ["U2 R U' R' U R U R'"] },
    { id: "UCcw1-8", algs: ["U' R U' R' U R U2 R' U' R U2 R'"] },
    { id: "UCcw1-9", algs: ["R U' R' U' R U' R' U' R U2 R'"] },
    { id: "UCcw1-10", algs: ["R U2 R' U' R U2 R'"] },
    { id: "UCcw1-11", algs: ["R U2 R D R' U R D' R2", "R U' R' U R U' R' U R U R' U R U' R'"] },
    { id: "UCcw1-12", algs: ["U R2 U R' U R U2 R2"] },
    { id: "UCcw0-1", algs: ["U R U R' U R U2 R' U R U' R'"] },
    { id: "UCcw0-2", algs: ["U R U R' U' R U2 R'"] },
    { id: "UCcw0-3", algs: ["R U2 R' U2 R U' R'"] },
    { id: "UCcw0-4", algs: ["U2 R U2 R' U' R U R' U' R U R'", "U R U R D R' U R D' R2"] },
    { id: "UCcw0-5", algs: ["U R U' R' U R U R' U' R U2 R'"] },
    { id: "UCcw0-6", algs: ["U' R U2 R' U' R U' R' U R U R'"] },
    { id: "UCcw0-7", algs: ["U2 R' U2 R U R' U R U' R U2 R'"] },
    { id: "UCcw0-8", algs: ["U2 R U R' U' R U2 R' U' R U' R'"] },
    { id: "OLL-23", algs: ["R U R' U' R U' R' U R U' R'", "U' R U' R' U R U' R' U R U' R' U"] },
    { id: "SCw-1", algs: ["R U R' U' R U R' U R U' R'", "U' D' R' D R U R' D' R D"] },
    { id: "SCw-2", algs: ["R U2 R' U2 R U R' U R U' R'"] },
    { id: "SCw-3", algs: ["R U2 R' U R U2 R' U2 R U R'"] },
    { id: "SCw-4", algs: ["U' R U2 R' U R U R'"] },
    { id: "SCw-5", algs: ["U2 R U' R' U' R U R' U' R U2 R'"] },
    { id: "SCw-6", algs: ["R U2 R' U' R U R' U R U R'"] },
    { id: "SCw-7", algs: ["R U' R' U' R U' R' U R U2 R'"] },
    { id: "SCw-8", algs: ["U R U R' U2 R U R'"] },
    { id: "SCcw-1", algs: ["R U' R' U R U R' U R U' R'", "U R' D' R U' R' D R"] },
    { id: "SCcw-2", algs: ["U2 R U' R' U' R U2 R'"] },
    { id: "SCcw-3", algs: ["R U R' U' R U' R' U2 R U2 R'"] },
    { id: "SCcw-4", algs: ["U' R U' R' U2 R U' R'"] },
    { id: "SCcw-5", algs: ["U' R U' R' U R U2 R' U R U' R'"] },
    { id: "SCcw-6", algs: ["U2 R U R' U R U R' U' R U2 R'"] },
    {
      id: "SCcw-7",
      algs: ["R U2 R' U R U R' U R U2 R' U' R U' R'", "D2 B' R2 U2 R2 U R2 U R2 B D2"],
    },
    { id: "SCcw-8", algs: ["U2 R U' R' U R U R' U' R U R'"] },
  ],
});
