/**
 * A solver for the ZB method (Cross, F2L-1, ZBLS, ZBLL).
 *
 * CFOP up to the last pair; then ZBLS inserts it and orients the last-layer edges in one
 * alg, and ZBLL solves the whole last layer in another. Both are core steps. OCLL+PLL and
 * COLL+EPLL are opt-in replacements for ZBLL, alongside X-cross, XXcross and
 * Winter/Summer Variation.
 *
 * ```ts
 * import { zb } from "@moishy/zb";
 *
 * const res = await zb.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
 * res.solutionString;
 * for (const seg of res.segments) console.log(seg.unitId, seg.strategyId);
 * ```
 *
 * Built on `@moishy/cubing-core`, the shared steps in `@moishy/steps` and the case data in
 * `@moishy/algsets`, and ranked by trangium's algSpeed throughout.
 *
 * @module
 */

import { Method } from "@moishy/cubing-core";
import { zbDefinition } from "./src/zb.ts";

/** This package's version; kept equal to `deno.json` by a test. */
export const VERSION = "2.0.0";

export { zbDefinition } from "./src/zb.ts";

/** The ZB method, ready to `.solve()`. */
export const zb: Method = new Method(zbDefinition);
