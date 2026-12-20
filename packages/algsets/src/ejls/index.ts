/**
 * EJLS (ZZ) — algorithm case data for `@moishy/algsets`.
 *
 * The last slot's edge is solved and its corner is in place but twisted: one alg twists it home
 * and orients the last-layer corners, leaving PLL. Every edge is already oriented, so the case is
 * the twist and the last-layer corner-orientation pattern: 8 cases for each twist up to AUF, 16 in
 * all, all here. Authored for the front-right slot. Subset `I` has the corner twisted clockwise,
 * `Im` (its mirror) counter-clockwise, as the source groups them.
 *
 * Transcribed from a "ZZ last slot cases" spreadsheet (EJLS tab), December 2026: ids
 * `<subset>-<n>` by row. Checked by brute force over the whole state space (see
 * `index_test.ts`). Every case is present and every alg solves its case; nothing needed
 * correcting.
 *
 * ```ts
 * import { ejls } from "@moishy/algsets/ejls";
 * ejls.cases.length; // 16
 * ```
 *
 * @module
 */
import { type AlgSet, defineAlgSet } from "../define.ts";

/** EJLS: twist the last slot's corner home, its edge solved, and orient the last-layer corners. */
export const ejls: AlgSet = defineAlgSet({
  id: "ejls",
  name: "EJLS",
  cases: [
    { id: "i-1", subset: "I", algs: ["R2 D R' U' R D' R2 U' R U2 R'"] },
    { id: "i-2", subset: "I", algs: ["R U' R' U' R U R' U2 R U' R'"] },
    { id: "i-3", subset: "I", algs: ["R U2 R' U2 R U2 R' U' R U R'"] },
    { id: "i-4", subset: "I", algs: ["R U R' U' R U2 R' U' R U R'"] },
    { id: "i-5", subset: "I", algs: ["R U' R' U' R U R' U' R U2 R'"] },
    { id: "i-6", subset: "I", algs: ["R U' R2 D' R U R' D R U2 R U2 R'"] },
    { id: "i-7", subset: "I", algs: ["R U2 R' U R U' R' U2 R U2 R' U R U' R'"] },
    { id: "i-8", subset: "I", algs: ["R U2 R' U2 R U R' U' R U2 R' U2 R U R'"] },
    { id: "im-1", subset: "Im", algs: ["R U2 R' U R2 D R' U R D' R2"] },
    { id: "im-2", subset: "Im", algs: ["R U R' U2 R U' R' U R U R'"] },
    { id: "im-3", subset: "Im", algs: ["R U' R' U R U2 R' U2 R U2 R'"] },
    { id: "im-4", subset: "Im", algs: ["R U' R' U R U2 R' U R U' R'"] },
    { id: "im-5", subset: "Im", algs: ["R U2 R' U R U' R' U R U R'"] },
    { id: "im-6", subset: "Im", algs: ["R U R' U R2 U R' U R U2 R2"] },
    { id: "im-7", subset: "Im", algs: ["R U' R' U2 R U2 R' U R U' R' U R U' R'"] },
    { id: "im-8", subset: "Im", algs: ["R U' R' U2 R U2 R' U R U' R' U2 R U2 R'"] },
  ],
});
