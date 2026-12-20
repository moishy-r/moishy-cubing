/**
 * BLE (ZZ) — algorithm case data for `@moishy/algsets`.
 *
 * The last slot's corner is already solved and its edge is in the U layer: one alg inserts the
 * edge and orients the last-layer corners, leaving PLL. Every edge is already oriented, so the
 * case is the corner-orientation pattern and where the edge sits: 27 cases up to AUF, all here.
 * Authored for the front-right slot. Subsets are the seven OCLL shapes and `O` (corners already
 * oriented), as the source groups them.
 *
 * Transcribed from a "ZZ last slot cases" spreadsheet (BLE tab), December 2026: ids
 * `<shape>-<n>` in the sheet's column order, alternatives after the primary. Checked by brute
 * force over the whole state space (see `index_test.ts`). Every case is present and every alg
 * solves its case; nothing needed correcting.
 *
 * ```ts
 * import { ble } from "@moishy/algsets/ble";
 * ble.cases.length; // 27
 * ```
 *
 * @module
 */
import { type AlgSet, defineAlgSet } from "../define.ts";

/** BLE: insert the last edge, its corner solved, and orient the last-layer corners. */
export const ble: AlgSet = defineAlgSet({
  id: "ble",
  name: "BLE",
  cases: [
    { id: "o-1", subset: "O", algs: ["R' U' S R2 S' R2 U R"] },
    { id: "h-1", subset: "H", algs: ["R U' R' U' R U R' U R U R'"] },
    { id: "h-2", subset: "H", algs: ["R' S R2 S' R U2 R' U2 R2", "R U' R' U' R U' R' U R U R'"] },
    { id: "t-1", subset: "T", algs: ["U R' F' R U R U' R' F"] },
    { id: "t-2", subset: "T", algs: ["U F' R' F R U' R' F' R F"] },
    { id: "t-3", subset: "T", algs: ["U2 R F U F' R' U F U2 F'"] },
    { id: "t-4", subset: "T", algs: ["U2 r' U2 f' U' f U2 r"] },
    { id: "u-1", subset: "U", algs: ["U R F R' U R U' F' R'"] },
    { id: "u-2", subset: "U", algs: ["U' R F U R' U' R F' R'"] },
    { id: "u-3", subset: "U", algs: ["R f' U f R' U f R' f' U' R'"] },
    { id: "u-4", subset: "U", algs: ["R D' R U' R' U' R U2 R' D R'"] },
    { id: "l-1", subset: "L", algs: ["R' D' R U2 R' D R U2 R U R'"] },
    { id: "l-2", subset: "L", algs: ["U' r' U2 f' U f U2 r"] },
    { id: "l-3", subset: "L", algs: ["U2 F' R U R' U' R' F R"] },
    { id: "l-4", subset: "L", algs: ["U2 S' R U' R' U' F' U f"] },
    { id: "pi-1", subset: "Pi", algs: ["R U' R2 D' R U R' D R2 U R'"] },
    { id: "pi-2", subset: "Pi", algs: ["U2 R U R' U2 R U2 R' U2 R U' R'"] },
    { id: "pi-3", subset: "Pi", algs: ["U R U2 R' U R U' R' U2 R U' R'"] },
    { id: "pi-4", subset: "Pi", algs: ["R U' R D R' U2 R D' R' U R'"] },
    { id: "s-1", subset: "S", algs: ["U' R' U2 R U R S R2 S' U R"] },
    { id: "s-2", subset: "S", algs: ["R2 U R2 U R U' R U' R2", "S' R U' R' f R' F' R"] },
    { id: "s-3", subset: "S", algs: ["U' R' S2 U2 R U R' U S2 R", "r2 U R' U' r' U2 F R F' r'"] },
    { id: "s-4", subset: "S", algs: ["R U' R2 U2 R2 U R2 U R"] },
    { id: "as-1", subset: "AS", algs: ["U' r' F' r2 F U2 F' r'"] },
    { id: "as-2", subset: "AS", algs: ["U' R' F R f' R U R' S", "U2 R2 U R' U R' U' R2 U' R2"] },
    { id: "as-3", subset: "AS", algs: ["R U' R' U2 R U' R' U' R U R'"] },
    { id: "as-4", subset: "AS", algs: ["U R' U' R2 U' R2 U2 R2 U R'"] },
  ],
});
