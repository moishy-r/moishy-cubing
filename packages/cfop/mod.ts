/**
 * A solver for the CFOP method (Cross, F2L, OLL, PLL).
 *
 * Wires the cross, F2L (one step whose strategies are the pair orders), OLL and PLL
 * as core steps, plus opt-in ZBLS, ZBLL, COLL+EPLL, Winter/Summer Variation and
 * pseudo-slotting, on top of `@moishy/cubing-core`, the shared steps in
 * `@moishy/steps` and the case data in `@moishy/algsets`. Solutions are ranked by
 * trangium's algSpeed, the cross included.
 *
 * ```ts
 * import { cfop } from "@moishy/cfop";
 *
 * const res = await cfop.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
 * res.solutionString;
 * for (const seg of res.segments) console.log(seg.unitId, seg.strategyId);
 * ```
 *
 * Unlike APB, this method uses rotations: its F2L data contains them and they are
 * executed as written, with the frame an alg leaves carried into the next step.
 *
 * Pre-1.0. Not here yet: X-cross and two-look OLL; see src/cfop.ts.
 *
 * @module
 */

import { Method, VERSION as CUBING_CORE_VERSION } from "@moishy/cubing-core";
import { cfopDefinition } from "./src/cfop.ts";

export const VERSION = "0.5.0";
export const CUBING_CORE_VERSION_USED = CUBING_CORE_VERSION;

export { cfopDefinition } from "./src/cfop.ts";

/** The CFOP method, ready to `.solve()`. */
export const cfop: Method = new Method(cfopDefinition);
