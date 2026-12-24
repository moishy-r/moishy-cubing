/**
 * A solver for the Roux method (first block, second block, CMLL, last six edges).
 *
 * The blocks and the last six edges are searched, CMLL is an alg. EOLR, finishing F2L and then
 * a CFOP last layer (RouxFOP), and orienting the edges on the way there for a ZBLL (ZBRoux) are
 * opt-in replacements; the last two let you pick the last layer you know.
 *
 * ```ts
 * import { roux } from "@moishy/roux";
 *
 * const res = await roux.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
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
import { rouxDefinition } from "./src/roux.ts";

/** This package's version; kept equal to `deno.json` by a test. */
export const VERSION = "1.0.0";

export { rouxDefinition } from "./src/roux.ts";

/** The Roux method, ready to `.solve()`. */
export const roux: Method = new Method(rouxDefinition);
