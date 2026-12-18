/**
 * CPLS (ZZ-D) — algorithm case data for `@moishy/algsets`.
 *
 * Corner Permutation while inserting the Last Slot: with every edge already oriented (ZZ), the
 * last F2L pair goes in and the last-layer corners come out permuted relative to each other, so
 * what is left is a 2GLL (2-generator last layer). Authored for the front-right slot.
 *
 * Every pair placement times every corner-permutation class is a case: 114 up to AUF, all here,
 * ids as in the source (`<case><class>`: S solved, D diagonal, R/B/L/F the four adjacent swaps,
 * A adjacent for the three cases where those collapse). The two states with the pair already in
 * and the corners unpermuted are not in the source; a step falls through to a corner-permuting PLL.
 *
 * Transcribed from itsrrraven's CPLS sheet (algs by PapaSmurf, itsrrraven and Jæzzy), December
 * 2026: two-handed algs first, then one-handed ones where they differ.
 *
 * Corrections, each found by running the alg against its case:
 *
 * - `8F`'s one-handed alg, `U2 R' D' r U2 r' D`, is missing its final `R`; restored.
 * - Two algs solve nothing and are dropped: `13L`'s first two-handed alg
 *   (`U2 F R' D R U2 R' D' R' U2 F'`) and `19A`'s one-handed one (`R2 U2 D R' U' R U' D' R' U2 R`).
 *   Both cases keep their other algs.
 *
 * ```ts
 * import { cpls } from "@moishy/algsets/cpls";
 * cpls.cases.length; // 114
 * ```
 *
 * @module
 */

import { type AlgSet, defineAlgSet } from "../define.ts";

/** CPLS: 114 cases. */
export const cpls: AlgSet = defineAlgSet({
  id: "cpls",
  name: "CPLS",
  cases: [
    { id: "1S", algs: ["U R U' R'"] },
    { id: "1D", algs: ["U L' U2 R U R' U2 L", "R B R' U' R U R B' R2"] },
    { id: "1R", algs: ["U F' R U R' U' R' F R2 U' R'"] },
    { id: "1B", algs: ["R' F R U R U' R' F'"] },
    { id: "1L", algs: ["U R2 D R' U' R D' R2"] },
    { id: "1F", algs: ["L' U R U' R' L", "R' F' R U2 R U2 R' F"] },
    { id: "2S", algs: ["R' U' R2 U' R' U R' U R2 U' R'", "R U R' U2 R U' R' U R U' R'"] },
    {
      id: "2D",
      algs: [
        "U2 R U R' U' R' D' R U R' D R",
        "U2 F' U' F R B U' B' U' R'",
        "L' U2 L U' R U L' U2 L U' R'",
      ],
    },
    {
      id: "2R",
      algs: [
        "U2 R U R' U2 R' D' R U2 R' D R",
        "U2 R U B' R' F' R B R' F",
        "U R' U L U' R U R L' U R'",
      ],
    },
    {
      id: "2B",
      algs: [
        "U R U2 R' U R' D' R U' R' D R",
        "U' R' F' U' F U R F R' F' R",
        "R U2 R' U L U' R U R' L'",
      ],
    },
    { id: "2L", algs: ["R' D' R U' R' D R U R U' R'"] },
    { id: "2F", algs: ["U2 R U R' U R' D' R U' R' D R", "U2 R U R D R' U' R D' R' U R'"] },
    { id: "3S", algs: ["U' R U2 R' U2 R U' R'"] },
    { id: "3D", algs: ["U2 R U2 F R' U R U' F' R'", "U2 R U' L U' R' U R L' U' R'"] },
    {
      id: "3R",
      algs: [
        "R U R' S U R U' R2 F R f'",
        "R U R' U R' D' R U2 R' D R2 U2 R'",
        "U2 R L U2 R' U2 R U2 R' L'",
      ],
    },
    { id: "3B", algs: ["U2 R U2 R2 F' R U R U' R' F", "R U R' U' L U' R U L' U2 R'"] },
    {
      id: "3L",
      algs: [
        "R U R' U R U' R2 F R U R U' R' F'",
        "U R F R' U R U' F' R' U R U' R'",
        "U' R U2 R' U' R U L' U R' U' L",
      ],
    },
    { id: "3F", algs: ["U2 F' R U R' U' R' F R2 U R'"] },
    { id: "4S", algs: ["U' R U R' U2 R U' R'"] },
    { id: "4D", algs: ["U2 F R U R' U' R' F' R2 U' R'", "U R L U' R' U R L' U' R'"] },
    { id: "4R", algs: ["U' F R U R' U' R' F' R2 U2 R'", "R' D' R U R' D R U R U' R'"] },
    { id: "4B", algs: ["U' F' R U R' U' R' F R2 U2 R'", "U' R U R' U2 R2 D R' U' R D' R2"] },
    {
      id: "4L",
      algs: [
        "U' R U R' U' R2 D R' U2 R D' R2",
        "U' R F U R' U' R F' U2 R'",
        "U2 R U2 R' U R' F' R U R U' R' F",
      ],
    },
    { id: "4F", algs: ["F U R U' R' U R U' R2 F' R", "U' R U R' U' R U L' U R' U' L"] },
    { id: "5S", algs: ["U' R U' R' U R U R'"] },
    { id: "5D", algs: ["U' R2 D R' U R D' R2"] },
    { id: "5R", algs: ["R U R2 F' R U R U' R' F", "U' R U2 L' U R' U R U R' U2 L"] },
    { id: "5B", algs: ["U' R2 D R' U2 R D' R' U' R'"] },
    { id: "5L", algs: ["R' D' R U' R' D R2 U R'"] },
    { id: "5F", algs: ["U' R U' F R' U R U' F' U2 R'", "U' R L U' R' U R L' U R'"] },
    { id: "6S", algs: ["R' U2 R2 U R2 U R"] },
    { id: "6D", algs: ["R' D' R U2 R' D R2 U R'"] },
    { id: "6R", algs: ["D R2 U2 R' U R U R2 D'"] },
    {
      id: "6B",
      algs: [
        "R U R' U' R U' R' U R' D' R U' R' D R",
        "U R' F' R U2 R U2 R' F U' R U R'",
        "R' U' R2 U R' D' R2 U R2 U' R2 D",
      ],
    },
    { id: "6L", algs: ["R U' R' D' R' D R U2 R' D' R D", "R F U' R' U2 R U F' U' R'"] },
    {
      id: "6F",
      algs: [
        "R U' R' D R' U' R U2 R' U' R D'",
        "F' U' L' U' L U L' U2 L U' F",
        "R' U2 R2 D U R' U' R D' R2 U2 R",
      ],
    },
    { id: "7S", algs: ["U' R U R' U R U R'"] },
    { id: "7D", algs: ["U' R U' R2 D' R U R' D R"] },
    { id: "7R", algs: ["R' D' R U R' D R2 U R'"] },
    { id: "7B", algs: ["U R U R2 D' R U2 R' D R"] },
    {
      id: "7L",
      algs: [
        "U2 R2 D R' U' R D' R2 U' R U R'",
        "U' R U R' U' R' D' r U2 r' D R",
        "U2 R U2 L' U R' U' R L U R'",
      ],
    },
    { id: "7F", algs: ["R U R' F' R U R' U' R' F R", "L U' R' U L' U' R2 U' R'"] },
    { id: "8S", algs: ["R U R'"] },
    { id: "8D", algs: ["U' R U R D R' U R D' R2"] },
    { id: "8R", algs: ["U2 R U' R2 D' R U' R' D R", "U2 L R U' R' U L'"] },
    {
      id: "8B",
      algs: ["R U' R2 D' R U' R' D R2 U' R'", "R F U' R' U' R U F' U2 R'", "R' U L U' R2 U R' L'"],
    },
    { id: "8L", algs: ["R U' R D R' U2 R D' R2", "U2 R' D' R U' R' D R U' R U R'"] },
    { id: "8F", algs: ["L' R U R' U' L", "U2 R' D' r U2 r' D R"] },
    { id: "9S", algs: ["R U2 R' U' R U R'"] },
    { id: "9D", algs: ["R U' R' U R U' R2 D' R U R' D R", "R U2 L' U R' U R U' R' U2 L"] },
    {
      id: "9R",
      algs: [
        "R U2 R' U R' D' r U2 r' D R",
        "U R2 D R' U2 R D' R2 U' R U2 R'",
        "U2 D R2 U2 R U2 R U2 R D'",
      ],
    },
    {
      id: "9B",
      algs: [
        "R U2 R' U L R U' R' U L'",
        "R U2 R' U R U' R2 D' R U' R' D R",
        "U2 R2 D R' U R D' R2 U' R U2 R'",
      ],
    },
    { id: "9L", algs: ["R U R' U' R U R2 D' R U' R' D R", "F R U R' U' R U R2 U' F' U R"] },
    {
      id: "9F",
      algs: [
        "U2 R' D' R U2 R' D R2 U R' U' R U R'",
        "U' R U R' U' F' R U R' U R U2 R' F",
        "U' R U L' U R' U' L U' R U R'",
      ],
    },
    {
      id: "10S",
      algs: [
        "U2 R' U2 R U R' U R2 U R'",
        "U2 R U R' U' R U' R' U2 R U' R'",
        "U2 R2 U2 R' U' R U' R2",
      ],
    },
    { id: "10D", algs: ["R U' R' U R' D' R U R' D R"] },
    {
      id: "10R",
      algs: [
        "R' F' R U R U' R' F U2 R U R'",
        "R' D' R U R' D R2 U' R' U2 R U R'",
        "U2 R L' U R U' L U R2",
      ],
    },
    { id: "10B", algs: ["R U' R' U' R' D' R U' R' D R"] },
    { id: "10L", algs: ["R U' R2 D' R U2 R' D R", "R F R' U R U' F' U' R'"] },
    {
      id: "10F",
      algs: [
        "U F R' F' R F' U2 F R' F R F'",
        "U2 R U R' U D' R' D R U' R' D' R D",
        "U2 R2 U2 D R' U' R U' D' R2",
      ],
    },
    { id: "11S", algs: ["R U' R' U2 R U R'", "U2 R U R' U R U' R'"] },
    {
      id: "11D",
      algs: ["R U2 R' U2 R' D' R U R' D R", "F' R B' R' F R B U2 R'", "R2 U' L' U R' U' L U' R'"],
    },
    { id: "11R", algs: ["U2 L U' R U R' L'", "U2 L U' R U L' R'"] },
    { id: "11B", algs: ["U F R U R' U' R' F' R"] },
    { id: "11L", algs: ["U2 R U R2 F R U R U' R' F'", "R U' R' U2 R L' U R' U' L"] },
    { id: "11F", algs: ["R U2 R2 D' R U' R' D R"] },
    { id: "12S", algs: ["U R U2 R' U R U' R'"] },
    { id: "12D", algs: ["R U' R' U R2 D R' U R D' R2"] },
    { id: "12R", algs: ["U R U2 R2 F R U R U' R' F'", "L' U' L U' R U' L' U2 R' U2 L"] },
    { id: "12B", algs: ["U R U2 R' U R2 D R' U' R D' R2"] },
    { id: "12L", algs: ["U R U2 R2 F' R U2 R U2 R' F"] },
    { id: "12F", algs: ["U R U' R2 D' R U R' D R2 U' R'"] },
    { id: "13S", algs: ["U R U' R' U R U' R' U R U' R'"] },
    {
      id: "13D",
      algs: [
        "U2 F U R' D R U R' D' R U2 F'",
        "R U' R' U2 R' D' R U2 R' D R2 U R'",
        "U F R U R' U' R' F2 R U R U' R' F",
        "U R' U2 R U R' U D' R U R' D R",
        "U2 R2 L' U' L U R2 U' L' U L",
      ],
    },
    { id: "13R", algs: ["U2 F' R U R' U R U2 R' F"] },
    {
      id: "13B",
      algs: [
        "R U R' U2 R U R2 D' R U' R' D R",
        "U R U' R' U R U' R2 F R U R U' R' F'",
        "U2 L U L' U' F' U2 L U2 L' F",
        "U' R2 U' R' U2 R U' R2 D' R U' R' D",
      ],
    },
    { id: "13L", algs: ["U R2 U2 R D R' U2 R D' R", "U2 L' U R2 U' L U R2"] },
    {
      id: "13F",
      algs: [
        "U2 F' R U R' U' R' F R U R U' R'",
        "R' F R F' R' F R F' R' F R F'",
        "U2 R2 U R D R' U' R D' R",
      ],
    },
    { id: "14S", algs: ["U R U R' U2 R U R'"] },
    { id: "14D", algs: ["U' R' D' R U R' D R"] },
    { id: "14R", algs: ["D R' U R U R' U2 R D'"] },
    {
      id: "14B",
      algs: ["R' U2 R U2 F' U2 R' U2 R F", "U R U R2 D' r U2 r' D R", "U R U R' U2 R L' U R' U' L"],
    },
    { id: "14L", algs: ["U R' D' R U' R' D R"] },
    { id: "14F", algs: ["U2 R' D' R U2 R' D R"] },
    { id: "15S", algs: ["U' R U' R' U2 R U' R'"] },
    { id: "15D", algs: ["U' D' R' D R U R' D' R D", "U R U' F U R' U' R F' R'"] },
    { id: "15R", algs: ["D R' U2 R U' R' U' R D'"] },
    {
      id: "15B",
      algs: [
        "R U' R' U2 R U' R2 D' R U2 R' D R",
        "U2 R' F' R U R U' R' F U2 R U' R'",
        "U' R' D' r U2 r' D R2 U' R'",
        "U' R U' R' U' R U L' U R' U' L",
      ],
    },
    { id: "15L", algs: ["U D' R' D R U' R' D' R D"] },
    { id: "15F", algs: ["U2 D' R' D R U2 R' D' R D"] },
    { id: "16S", algs: ["R U R' U2 R U R' U2 R U' R'", "U' R' U' S R2 S' R2 U R"] },
    { id: "16D", algs: ["U' R F U R' U' R F' R'", "U R2 U' R U D' R U' R' D R2"] },
    { id: "16R", algs: ["S' R U R' U' F' U' F U2 S", "R U R' U' R' D' R U R' D R U R U' R'"] },
    { id: "16B", algs: ["U' F' R U R' U' R' F R"] },
    { id: "16L", algs: ["U R U' R' U R' D' R U' R' D R"] },
    { id: "16F", algs: ["R' F' R U R U' R' F", "l' U' l U l F' l' F"] },
    { id: "17S", algs: ["R U' R' U R U' R'"] },
    { id: "17D", algs: ["R' D' R U' R' D R U2 R U' R'"] },
    { id: "17R", algs: ["R U' R2 F R U R U' R' F'", "R D R2 U' R' U R2 D' R U' R2"] },
    { id: "17B", algs: ["R U' R' U R2 D R' U' R D' R2", "R U' R' U' L' U2 R U' R' U2 L"] },
    { id: "17L", algs: ["R' D' R U2 R' D R2 U2 R'", "U' S U R U' R2 F R f'"] },
    { id: "17F", algs: ["R' D' R U R' D R2 U' R'"] },
    { id: "18S", algs: ["R U R' U' R U R'"] },
    { id: "18D", algs: ["U' R U R' U2 R' D' R U R' D R", "U2 R U2 R' U R' D' R U R' D R"] },
    { id: "18R", algs: ["F R U R' U' R' F' R2 U R'", "R L' U R' U' R L U R'"] },
    { id: "18B", algs: ["U' R U R2 D' R U' R' D R"] },
    {
      id: "18L",
      algs: [
        "U R' F R U R U' R' F' R U' R'",
        "U' R U R' U R' D' R U2 R' D R",
        "U' R U' R' U2 L U' R U L' R'",
      ],
    },
    { id: "18F", algs: ["U2 R U2 R2 D' R U2 R' D R"] },
    { id: "19S", algs: ["R U' R' U' R U R' U2 R U' R'"] },
    { id: "19D", algs: ["R2 D R' U' R D' R2 U' R U2 R'"] },
    { id: "19A", algs: ["U' R U' R2 D' R U R' D R U R U' R'"] },
    { id: "20S", algs: ["R U R' U2 R U' R' U R U R'"] },
    { id: "20D", algs: ["R U2 R' U R2 D R' U R D' R2"] },
    { id: "20A", algs: ["R U R' U' R' D' R U' R' D R2 U R'", "U R U2 R U D R' U R U2 D' R2"] },
  ],
});
