/**
 * TTLL (ZZ-CT) — algorithm case data for `@moishy/algsets`.
 *
 * The last layer and the last F2L corner together: after TSLE every corner is oriented and the
 * front-right corner is somewhere in the U layer, an LL corner sitting in its slot. One alg
 * permutes all five corners and the four LL edges. 72 cases up to AUF, all here; with the corner
 * already home it is a PLL, which a step takes from the PLL set.
 *
 * Merged from two sources that disagree on names, order and algs: the TTLL sheet by 𝝅 (ids from
 * its groups: front-opp, right-opp, double-opp, front-bar, right-bar, double-bar) and Swagrid's
 * ZZ-CT document. Cases were matched by the state their algs solve, not by name, and every one of
 * the 72 is in both. The sheet's alg is primary; the document's follow where they differ.
 *
 * Corrections, each found by running the alg against its case:
 *
 * - `double-bar-2`'s first alg has `F` where it needs `F'` (`... R U R' F U' R2`); fixed.
 * - Eleven of the document's algs open with `D` (`(U'D) R' U2 ...`): the slot is turned round
 *   rather than the cube. They solve their case only with the D layer turned back, so each is
 *   kept with a closing `D'`.
 * - Algs that tip the cube over (`x'`, `z'`) are closed with the inverse rotation. A last-layer
 *   alg is terminal: its AUF comes after it, and an AUF on a tipped cube turns the wrong face.
 * - Dropped: one of the document's algs that solves nothing (`F2 U' R2 U2 R2 U' R2 U' R2 F2`),
 *   and two entries written as prose.
 *
 * ```ts
 * import { ttll } from "@moishy/algsets/ttll";
 * ttll.cases.length; // 72
 * ```
 *
 * @module
 */

import { type AlgSet, defineAlgSet } from "../define.ts";

/** TTLL: 72 cases. */
export const ttll: AlgSet = defineAlgSet({
  id: "ttll",
  name: "TTLL",
  cases: [
    {
      id: "front-opp-1",
      algs: ["R2 U2 R' U2 R' U' R' U' R2 U R' U' R2", "R U' R' U' R U' R' U2 R U' R' U' R U' R'"],
    },
    { id: "front-opp-2", algs: ["U R U' R' U R U2 R' U' R U R'"] },
    {
      id: "front-opp-3",
      algs: ["R2 U' R2 U R2 U2 R2 U R2 U R2 U R2 U R2", "R2 U2 R2 U R2 U2 R2 U' S R2 S' U2 R2"],
    },
    { id: "front-opp-4", algs: ["U2 R2 U R2 U R2 U2 R2"] },
    { id: "front-opp-5", algs: ["R2 U2 R2 U' R2 U' R2"] },
    {
      id: "front-opp-6",
      algs: ["U2 R2 U R2 U' R2 U R2 U2 R2 U2 R2", "U R2 U R2 U R2 U' R2 U R2 U2 R2"],
    },
    { id: "front-opp-7", algs: ["R U2 R' U' R U2 R2 U2 R U R' U R2 U R'"] },
    { id: "front-opp-8", algs: ["R U' R' U' R U2 R' U2 R U2 R' U R U R'"] },
    { id: "front-opp-9", algs: ["U2 R U2 R' U' R' U2 R2 U R2 U R", "U S R2 S' U' R2 U' R2 U R2"] },
    {
      id: "front-opp-10",
      algs: ["U R' U2 R U R U' R2 U2 R U2 R U R'", "U' R2 U2 R2 U' R2 U R2 U' R2 U' R2"],
    },
    {
      id: "front-opp-11",
      algs: [
        "R2 U2 R' U' R' U R U2 R' U' R U R U' R2",
        "U R U' R' U R2 U R' U R' U' R2 U' R' U2 R'",
      ],
    },
    { id: "front-opp-12", algs: ["U R' U' R2 U' R2 U2 R U R U2 R'", "R2 U' R2 U R2 U S R2 S'"] },
    {
      id: "right-opp-1",
      algs: [
        "y' R U2 R' U R2 U R2 U2 R U2 R U' R' U R'",
        "U' D R' U2 R U R' U2 R2 U2 R' U' R U' R2 U' R D'",
      ],
    },
    {
      id: "right-opp-2",
      algs: [
        "y' U' R2 U' R2 U R2 U2 R2 U' R2 U R2",
        "U' D R' U R U R' U2 R U2 R' U2 R U' R' U' R D'",
      ],
    },
    {
      id: "right-opp-3",
      algs: ["y' U R2 U2 R' U R U' R U2 R2 U' R' U' R", "R2 F2 U2 R2 U' R2 U' F2 R2"],
    },
    {
      id: "right-opp-4",
      algs: ["y' U2 R' U2 R U R U2 R2 U' R2 U' R'", "U' R U2 R' U2 R U2 R2 F' R U R U' R' F"],
    },
    { id: "right-opp-5", algs: ["U' D R2 U2 R2 U R2 U R2 D'", "y' R2 U2 R2 U R2 U R2"] },
    {
      id: "right-opp-6",
      algs: ["y' R2 U2 R U R U' R' U2 R U R' U' R' U R2", "U2 R2 F2 U R2 U R2 U2 F2 R2"],
    },
    {
      id: "right-opp-7",
      algs: [
        "y' R' U R U R' U R U2 R' U R U R' U R",
        "U' D R' U R U R' U R U2 R' U R U R' U R D'",
        "U' D R2 U2 R2 U S R2 S' U R2 D'",
      ],
    },
    {
      id: "right-opp-8",
      algs: ["y' U' R' U R U' R' U2 R U R' U' R", "U2 D R' U R U' R' U2 R U R' U' R D'"],
    },
    { id: "right-opp-9", algs: ["y' U2 R2 U' R2 U' R2 U2 R2", "U' D U2 R2 U' R2 U' R2 U2 R2 D'"] },
    {
      id: "right-opp-10",
      algs: ["y' U R2 U2 R2 U R2 U' R2 U R2 U R2", "U2 D R U R U' R' U2 R' U2 R2 U R' U' R' D'"],
    },
    {
      id: "right-opp-11",
      algs: ["y' U2 R' U R U2 R U2 R2 U' R U R U2 R'", "D R U R U' R2 U2 R U2 R U R' U' R' D'"],
    },
    {
      id: "right-opp-12",
      algs: ["y' U' R U R2 U R2 U2 R' U' R' U2 R", "U' F' R U R' U' R' F R2 U2 R' U2 R U2 R'"],
    },
    {
      id: "double-opp-1",
      algs: [
        "U R2 U2 R2 F2 U2 R2 U' R2 U' F2 U2 R2 U' R2",
        "U' R U' R' U R' U' F' U F R U R U' R' F' U' F",
      ],
    },
    { id: "double-opp-2", algs: ["F2 U' r2 U' r2 U r2 U r2 F2"] },
    { id: "double-opp-3", algs: ["R U2 R' U2 R' U' R2 U' R2 U2 F R U R U' R' F'"] },
    { id: "double-opp-4", algs: ["F2 U' R2 U2 R2 U' R2 U' R2 U' F2"] },
    {
      id: "double-opp-5",
      algs: [
        "R' D' U' R U' R' U2 R U2 R' U2 R U R' D U R",
        "U' R U' R' U R U' R2 F2 R2 U' R' U' R U R' F2",
      ],
    },
    {
      id: "double-opp-6",
      algs: ["R2 U R2 U2 F2 U R2 U R2 U2 F2 R2 U2 R2", "F' R U R' U R' D' R U R' D R U' R U2 R' F"],
    },
    {
      id: "double-opp-7",
      algs: ["U2 R2 U2 R2 U F2 U2 R2 U' R2 U' F2", "R2 D R2 U' D' F2 R2 U' R2 U' F2"],
    },
    { id: "double-opp-8", algs: ["R2 D r2 U r2 U' r2 U' r2 U D' R2"] },
    { id: "double-opp-9", algs: ["F2 r2 U' r2 U' r2 U r2 U F2"] },
    {
      id: "double-opp-10",
      algs: ["U2 x R' U R U' R' U R U' R' U R U' x'", "U2 R' F R F' R' F R F' R' F R F'"],
    },
    {
      id: "double-opp-11",
      algs: [
        "U F2 U R2 U R2 U2 F2 U' R2 U2 R2",
        "R2 U' R2 U' R2 U' R2 B2 U2 R2 U R2 U B2",
        "z U D R U' R2 D' R2 U R2 D R U' D' z'",
      ],
    },
    { id: "double-opp-12", algs: ["R2 U R2 D R2 D' R2 U' R2 D R2 D'"] },
    {
      id: "front-bar-1",
      algs: ["U F2 U R2 U2 R2 U' R2 U' R2 U2 F2", "U' D R' U R' D' R U2 R' D R U2 R U R' U2 R D'"],
    },
    { id: "front-bar-2", algs: ["U' R U2 R' U R U2 R D R' U2 R D' R' U R'"] },
    {
      id: "front-bar-3",
      algs: [
        "U' R2 F2 R' U' R' U R U2 R' U' R2 F2 R' U R'",
        "U2 R' D' R U2 R' D R U2 R U' R' U R U R' U R U' R'",
      ],
    },
    {
      id: "front-bar-4",
      algs: ["U' R2 U2 R2 D U' R2 U' R2 U R2 D' R2", "R F' R U R2 U' R' F R' S R2 S'"],
    },
    { id: "front-bar-5", algs: ["R U R' U' R U' R' U' R U R' U' R' D' R U R' D R"] },
    {
      id: "front-bar-6",
      algs: ["U F2 U' R2 U R2 U F2 R2 U2 R2", "F R U R' U' R' F' R2 U2 R' U2 R U2 R'"],
    },
    {
      id: "front-bar-7",
      algs: ["F2 R2 U' F2 U R2 U' R2 U R2 U F2 U2 R2", "f R2 S' R2 F R U' R F2 R' U R' F2 R2"],
    },
    {
      id: "front-bar-8",
      algs: [
        "U' R2 U2 R2 U2 R2 F2 U' R2 U R2 U F2 U2 R2",
        "U2 R' F R2 U' R' U R U R' F' R U' R2 F R F'",
      ],
    },
    {
      id: "front-bar-9",
      algs: [
        "D R2 U2 R2 U D' R2 D R2 U R2 D' R2",
        "U' R U R' U' R U' R2 D' R U' R' D R U2 R U' R'",
      ],
    },
    { id: "front-bar-10", algs: ["z' R' D2 R U2 R' D2 R U2 z", "D' r2 U R2 U' r2 D R2"] },
    {
      id: "front-bar-11",
      algs: ["D R2 U' R2 U R2 D' U2 R2 U R2 U' R2", "U R U2 R' S U R' F R F' R U' R2 F R f'"],
    },
    { id: "front-bar-12", algs: ["U2 R2 D R' U2 R D' R2 U2 R U R' U2 R U2 R'"] },
    {
      id: "right-bar-1",
      algs: ["R2 U2 F2 U' R2 U' R2 U R2 U' F2 U R2 F2", "R U2 r' F R' F' r U2 R U R' U2 R U2 R'"],
    },
    {
      id: "right-bar-2",
      algs: [
        "B' U R2 U R' U R' U' B R U' R2 U' R' U R",
        "R' U R' U' D R2 U' R U' R' U R' U R2 U D' R2",
      ],
    },
    {
      id: "right-bar-3",
      algs: [
        "R U R' U2 R2 D R' U R D' R' U2 R' U R U R'",
        "R' D' R U' R' D R U R U' R' U R U R' U R U' R'",
      ],
    },
    {
      id: "right-bar-4",
      algs: ["U' R2 U2 R2 F2 U' R2 U' R2 U F2", "U R U2 R' U2 R U2 R2 F R U R U' R' F'"],
    },
    { id: "right-bar-5", algs: ["R U' R F2 R2 U R U2 R' U' R U R F2 R2"] },
    { id: "right-bar-6", algs: ["R U2 R' U2 R U' R' U2 R2 D r' U2 r D' R2"] },
    { id: "right-bar-7", algs: ["R U' R D R' U2 R D' R' U2 R' U' R U2 R'"] },
    {
      id: "right-bar-8",
      algs: ["U' F2 U2 R2 U R2 U R2 U2 R2 U' F2", "U R2 D' R2 U R2 U' R' U2 R' r U2 r' D"],
    },
    {
      id: "right-bar-9",
      algs: ["U' R2 D R2 U' R2 U R2 D' U R2 U2 R2", "U S R2 S' D' R2 U R2 U' R2 D"],
    },
    { id: "right-bar-10", algs: ["x' D' R U' R' D2 R U R' D' x"] },
    {
      id: "right-bar-11",
      algs: ["U R2 U R2 D U R2 U' R2 U R2 D' U2 R2", "R U R' U2 R' D' R U R' D R2 U R' U R U' R'"],
    },
    { id: "right-bar-12", algs: ["R U2 R' U2 R U' R' U2 R2 D R' U2 R D' R2"] },
    {
      id: "double-bar-1",
      algs: [
        "R' D' U R U' R' D R2 U' R U' R U R' U R'",
        "U' D R2 r U' r' F2 R2 U' R' F R' F2 R2 D'",
      ],
    },
    {
      id: "double-bar-2",
      algs: [
        "R2 U R U R' U' R' F R2 U' R' U' R U R' F' U' R2",
        "R2 D U R2 U' R2 U R2 D' R2 U R2 U R2 U' R2",
      ],
    },
    {
      id: "double-bar-3",
      algs: [
        "B2 R2 U' R' U R' B2 U R' U' R' U R2 U2 R'",
        "R' U2 R U' R' F R2 U' R' U' R U R' F' R U R2 U2 R",
      ],
    },
    {
      id: "double-bar-4",
      algs: [
        "R' U R' U R' U' R2 D' R U R' D2 R' U2 R D'",
        "R U' R2 U' R U R U R' U R D R' U2 R D' R2 U R",
      ],
    },
    {
      id: "double-bar-5",
      algs: ["R2 U R2 U' R2 B2 R' U R' B2 R U' R B2", "R2 U R2 D' F2 D R2 F2 U R2 U' F2 R2"],
    },
    {
      id: "double-bar-6",
      algs: [
        "U R U R2 B2 R U' R U R2 B2 R U R U' R'",
        "R' D' R U R' D R U2 R U' R' U R U' R' U2 R U2 R'",
      ],
    },
    {
      id: "double-bar-7",
      algs: ["R U' R U' R' U R' U R2 D' R U R' D U' R", "U' D R2 F2 R F' R U R2 F2 r U r' R2 D'"],
    },
    {
      id: "double-bar-8",
      algs: [
        "R' U2 R U' R2 D U R' U' R D' R2 U R2 U2 R",
        "R' D' R U R' D R U' R U' R' U R U R' U R U' R'",
      ],
    },
    {
      id: "double-bar-9",
      algs: ["B2 R2 U' R' U R' B2 U' R' U' R' U R", "U' R' U' D' R2 U R' D R U' D' R2 D R U R"],
    },
    { id: "double-bar-10", algs: ["R2 U R2 U' R2 D R2 U' R2 U R2 D'"] },
    {
      id: "double-bar-11",
      algs: [
        "U R U R' U' R' B2 R2 U' R' U R' B2 R2 U' R'",
        "R U' R' D R' U R U' R' U' R D' R2 U R U' R2",
        "U' R U2 R' U2 R U R' U' R U R' U2 R' D' R U' R' D R",
      ],
    },
    {
      id: "double-bar-12",
      algs: [
        "U' B2 R' U R' B2 R U' R B2 R2 U R2 U' R2",
        "R' U' R U' R' U2 F R U R U' R' F' U R U' R' U R U' R'",
      ],
    },
  ],
});
