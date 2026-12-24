/**
 * CMLL — algorithm case data for `@moishy/algsets`.
 *
 * Solves the last-layer corners with both Roux blocks built, leaving the six edges of the last
 * step (and the M-slice centers) anywhere: 42 cases, in the groups O (corners already oriented),
 * H, Pi, U, T, Sune, Antisune and L. The case with the corners already solved is a skip and is
 * not listed.
 *
 * Recognition is on the corners alone, so an alg may leave the centers turned about the L–R axis.
 * AUFs in the source are kept as part of each alg: they line it up with the case's first alg.
 *
 * ```ts
 * import { cmll } from "@moishy/algsets/cmll";
 * cmll.cases.length; // 42
 * ```
 *
 * @module
 */

import { cornerSignature } from "@moishy/cubing-core";
import { type AlgSet, defineAlgSet } from "../define.ts";

/** CMLL. Recognized by the last-layer corners alone. */
export const cmll: AlgSet = defineAlgSet({
  id: "cmll",
  name: "CMLL",
  signature: cornerSignature(),
  cases: [
    {
      id: "o1",
      name: "O 1",
      subset: "o",
      algs: [
        "R U R' F' R U R' U' R' F R2 U' R'",
        "R U' F U' R' U' R U F' U2 R'",
        "R U R' U' R' F R2 U' R' U' R U R' F'",
        "R' F R F' R U2 r' U r U2 R'",
      ],
    },
    {
      id: "o2",
      name: "O 2",
      subset: "o",
      algs: [
        "R' U R U' R' f' U' R U2 R' U' R U' R' f R",
        "F R' F R2 U' R' U' R U R' F' R U R' U' F'",
        "R2 D r' U r D' R2 U' F' U' F",
        "F R' F' R U R U' R2 U' R U R f' U' f",
        "R U2 R' U2 F' R U' R' F R' F' R F",
        "r2 D r' U r D' r2 B r U' r' B'",
        "F R U' R' U' R U R' F' R U R' U' R' F R F'",
      ],
    },
    {
      id: "h1",
      name: "H 1",
      subset: "h",
      algs: [
        "U R U R' U R U' R' U R U2 R'",
        "R U2 R' U' R U R' U' R U' R'",
        "R' U2 R U R' U' R U R' U R",
        "U' R' U' R U' R' U R U' R' U2 R",
      ],
    },
    {
      id: "h2",
      name: "H 2",
      subset: "h",
      algs: ["F U R U' R' U R U' R' U R U' R' F'", "F R U R' U' R U R' U' R U R' U' F'"],
    },
    {
      id: "h3",
      name: "H 3",
      subset: "h",
      algs: [
        "U2 r U' r2 D' r U' r' D r2 U r'",
        "U' R U R' U R U r' F R' F' r",
        "U' R' U' R U' R' U' L U' R U L'",
        "r U' r' F U2 r2 F r U' r",
      ],
    },
    {
      id: "h4",
      name: "H 4",
      subset: "h",
      algs: [
        "U R U2 R2 F R F' U2 R' F R F'",
        "U' F R U R' U' R U' R' U R U R' F'",
        "R' F2 D R2 U R2 D' F2 R",
        "U2 R' F' R U2 R' F2 R U' F U F'",
      ],
    },
    {
      id: "p1",
      name: "Pi 1",
      subset: "pi",
      algs: [
        "r U' r2 U r2 U r2 U' r",
        "F R U R' U' R U R' U' F'",
        "R U2 R2 U' R2 U' R2 U2 R",
        "U2 F U R U' R' U R U' R' F'",
        "r' U r2 U' r2 U' r2 U r'",
      ],
    },
    {
      id: "p2",
      name: "Pi 2",
      subset: "pi",
      algs: [
        "U2 R' U' R U' R' U F' U F R",
        "R' F' U' F U' R U R' U R",
        "U' R' U' R' F R F' R U' R' U2 R",
        "U2 R U R' U R U' B U' B' R'",
      ],
    },
    {
      id: "p3",
      name: "Pi 3",
      subset: "pi",
      algs: [
        "U F R' F' R U2 R U' R' U R U2 R'",
        "R' U2 R U R' U' R U2 R f' U' f",
        "U F U R U' R2 F' R U2 R U2 R'",
        "R' F2 R U2 R U2 R' F2 U' R U' R'",
      ],
    },
    {
      id: "p4",
      name: "Pi 4",
      subset: "pi",
      algs: [
        "R' F2 D R2 U' R2 D' F2 R",
        "U F R U' R' U' R U2 R' U' R U R' U' F'",
        "U' F R U' R' U' R U R' U R U' R' F'",
        "U' R' F R U F U' R U R' U' F'",
        "U D' F R2 U' R2 U R2 U R2 F' D",
      ],
    },
    {
      id: "p5",
      name: "Pi 5",
      subset: "pi",
      algs: ["R U2 R' U2 R' F R2 U R' U' F'", "R U2 R' U' R U R' U2 R' F R F'"],
    },
    {
      id: "p6",
      name: "Pi 6",
      subset: "pi",
      algs: [
        "U' r U' r2 D' r U r' D r2 U r'",
        "U2 R' U R U' R2 F R2 U R' U' F' R",
        "U2 L' U R U' L U' R' U' R U' R'",
        "U2 R' F R F' r U' R' U' R U' r'",
      ],
    },
    {
      id: "u1",
      name: "U 1",
      subset: "u",
      algs: [
        "R' U' R U' R' U2 R2 U R' U R U2 R'",
        "U' R U R' U' R U' R' U2 R U' R' U2 R U R'",
        "U2 R U R' U R U2 R2 U' R U' R' U2 R",
        "R2 F U' F U F2 R2 U' R' F R",
      ],
    },
    {
      id: "u2",
      name: "U 2",
      subset: "u",
      algs: ["U' F R U R' U' F'", "U F U R U' R' F'", "U' f R U R' U' f'"],
    },
    {
      id: "u3",
      name: "U 3",
      subset: "u",
      algs: [
        "F U R2 D R' U' R D' R2 F'",
        "U2 F R U R' U' R' U R U' F' U R' U' R",
        "U' F R2 D R' U R D' R2 U' F'",
        "R' F' U2 F R U2 R' F R' F' R2",
        "U R' U R U' F U R' U' R U R U' R' F'",
        "U' R2 F R F' R U2 R' F' U2 F R",
      ],
    },
    {
      id: "u4",
      name: "U 4",
      subset: "u",
      algs: [
        "L2 D L' U2 L D' L' U2 L'",
        "U2 R2 D R' U2 R D' R' U2 R'",
        "r U' r' U' r U' r' U' F' U2 F",
        "R' U2 R U2 F U' R' U R U F'",
      ],
    },
    {
      id: "u5",
      name: "U 5",
      subset: "u",
      algs: [
        "F R U' R' U R U R' U R U' R' F'",
        "U2 r U' r' U r' D' r U' r' D r",
        "U' R' D R U' R U' R' U R' D' R",
        "R' U2 R U F U' R' U2 R U F'",
      ],
    },
    {
      id: "u6",
      name: "U 6",
      subset: "u",
      algs: ["R2 D' R U2 R' D R U2 R", "R' U R U2 R U2 R' U' R U' f' U' f"],
    },
    {
      id: "t1",
      name: "T 1",
      subset: "t",
      algs: [
        "F R' F R2 U' R' U' R U R' F2",
        "R U2 R' U' R U' R2 U2 R U R' U R",
        "U2 R' U2 R U R' U R2 U2 R' U' R U' R'",
      ],
    },
    {
      id: "t2",
      name: "T 2",
      subset: "t",
      algs: [
        "U2 r U' r2 D' r U2 r' D r2 U r'",
        "U r' D' r U' r' D r2 U' r' U r U r'",
        "U2 R' U' R U' R' U R U' F U' R' U' R U F'",
        "R' U' R U' R' U R U' R' U F' U F R",
        "R2 U' R F R' U R2 U' R' F' R",
        "U2 r2 D' r U r' D r2 U' r' U' r",
      ],
    },
    {
      id: "t3",
      name: "T 3",
      subset: "t",
      algs: ["r' U r U2 R2 F R F' R", "R U R2 F R F' U r U r'"],
    },
    {
      id: "t4",
      name: "T 4",
      subset: "t",
      algs: [
        "U L' U' L U r U' r' F",
        "U' F R U' R' U R U R' F'",
        "U' R' U' R U R f' U' f",
        "U l' U' L U R U' r' F",
        "U2 R' U' R' D' R U R' D R2",
      ],
    },
    {
      id: "t5",
      name: "T 5",
      subset: "t",
      algs: [
        "r' D' r U r' D r U' r U r'",
        "U2 F R U R' U' R U' R' U' R U R' F'",
        "U R' D R U' R U R' U R' D' R",
        "R' U' R' F R2 U' R' U2 R U R' F' R",
      ],
    },
    { id: "t6", name: "T 6", subset: "t", algs: ["U' R U R' U' R' F R F'"] },
    { id: "s1", name: "Sune 1", subset: "sune", algs: ["U R U R' U R U2 R'", "R' U2 R U R' U R"] },
    { id: "s2", name: "Sune 2", subset: "sune", algs: ["U' R U R' U R' F R F' R U2 R'"] },
    { id: "s3", name: "Sune 3", subset: "sune", algs: ["U F R' F' R U2 R U2 R'"] },
    {
      id: "s4",
      name: "Sune 4",
      subset: "sune",
      algs: [
        "U2 R' F2 R2 U2 R' F R U2 R2 F2 R",
        "R U R' U R U' R D R' U' R D' R2",
        "U R U R' U' R' F R F' R U R' U R U2 R'",
        "U2 R' U' R U' R' U2 F R F' r U r'",
      ],
    },
    { id: "s5", name: "Sune 5", subset: "sune", algs: ["U r U' r' F R' F' R"] },
    {
      id: "s6",
      name: "Sune 6",
      subset: "sune",
      algs: ["U L' U2 L U2 r U' r' F", "U' R' U2 R U2 R f' U' f", "U F U R U2 R' U' R U R' F'"],
    },
    {
      id: "a1",
      name: "Antisune 1",
      subset: "antisune",
      algs: [
        "U2 R U2 R' U' R U' R'",
        "U' L' U' L U' L' U2 L",
        "U R' U' R U' R' U2 R",
        "U2 r U2 R' U' R U' R'",
      ],
    },
    {
      id: "a2",
      name: "Antisune 2",
      subset: "antisune",
      algs: [
        "U R U2 R' F R' F' R U' R U' R'",
        "R' U' R U' R' U R' F R F' U R",
        "R U2 R' U' R U R2 F R F' R U2 R'",
      ],
    },
    {
      id: "a3",
      name: "Antisune 3",
      subset: "antisune",
      algs: ["U' F' r U r' U2 L' U2 L", "U2 F R U' R' U R U2 R' U' F'"],
    },
    { id: "a4", name: "Antisune 4", subset: "antisune", algs: ["U' R U2 R' U2 R' F R F'"] },
    {
      id: "a5",
      name: "Antisune 5",
      subset: "antisune",
      algs: ["U' R' F R F' r U r'", "U' L' U R U' L U R'"],
    },
    {
      id: "a6",
      name: "Antisune 6",
      subset: "antisune",
      algs: [
        "U2 R' F2 R2 U2 R' F' R U2 R2 F2 R",
        "U' R2 D R' U R D' R' U R' U' R U' R'",
        "r U' r' F R' F' U2 R U R' U R",
      ],
    },
    {
      id: "l1",
      name: "L 1",
      subset: "l",
      algs: [
        "U2 R U2 R' U' R U R' U' R U R' U' R U' R'",
        "U2 R U R' U R U' R' U R U' R' U R U2 R'",
        "U R' U2 R U R' U' R U R' U' R U R' U R",
        "U R' U' R U' R' U R U' R' U R U' R' U2 R",
      ],
    },
    {
      id: "l2",
      name: "L 2",
      subset: "l",
      algs: ["R U2 R2 F R F' R U2 R'", "U2 R' U' R U' F U' R' U' R U F'"],
    },
    {
      id: "l3",
      name: "L 3",
      subset: "l",
      algs: [
        "R U2 R D R' U2 R D' R2",
        "R' U' R U2 L' U R' U' L U' R",
        "U' R' F' R U R' U' R' F R2 U' R' U2 R",
        "U F U' R' U' R U F' U2 R' U2 R",
      ],
    },
    { id: "l4", name: "L 4", subset: "l", algs: ["F R' F' R U R U' R'", "F R' F' r U R U' r'"] },
    {
      id: "l5",
      name: "L 5",
      subset: "l",
      algs: [
        "F R U' R' U' R U R' F'",
        "U F' r U r' U' r' F r",
        "U' f' U f R' U' R' U R",
        "U F' r U R' U' r' F R",
      ],
    },
    {
      id: "l6",
      name: "L 6",
      subset: "l",
      algs: [
        "U' R' U2 R' D' R U2 R' D R2",
        "U' R U R' U2 L U' R U L' U R'",
        "U R' U' R U' R U R' U R U2 f' U' f",
      ],
    },
  ],
});
