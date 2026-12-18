/**
 * A solver for the ZZ method (EOCross, ZZ F2L, ZBLL).
 *
 * The first step orients every edge along with the cross. F2L is then built with `R U L`
 * alone, which keeps them oriented, so the last layer is always a ZBLL. EOLine and EOArrow
 * (a lighter first step, more blocks to build in F2L), OCLL + PLL (ZZ-OP) and COLL + EPLL
 * are opt-in replacements.
 *
 * ```ts
 * import { zz } from "@moishy/zz";
 *
 * const res = await zz.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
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
import { zzDefinition } from "./src/zz.ts";

/** This package's version; kept equal to `deno.json` by a test. */
export const VERSION = "1.0.0";

export { zzDefinition } from "./src/zz.ts";

/** The ZZ method, ready to `.solve()`. */
export const zz: Method = new Method(zzDefinition);
