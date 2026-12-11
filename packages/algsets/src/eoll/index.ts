/**
 * EOLL — algorithm case data for `@moishy/algsets`.
 *
 * Edge Orientation of the Last Layer: the first look of two-look OLL. Orients the four
 * last-layer edges and ignores the corners, which the second look (OCLL, the
 * all-edges-oriented OLL cases 21–27) then orients. Three cases by the shape the
 * misoriented edges make on top: a line, an L, and a dot (all four). Every alg
 * preserves F2L.
 *
 * Recognition is derived from each case's primary alg, like every set; a last-layer step
 * should look the cases up by edge orientation only (`eoSignature` over the U-layer edge
 * slots), since the corners are not this step's business.
 *
 * ```ts
 * import { eoll } from "@moishy/algsets/eoll";
 * eoll.cases.length; // 3
 * ```
 *
 * @module
 */

import { type AlgSet, defineAlgSet } from "../define.ts";

/** EOLL. Recognition is derived from each case's primary alg. */
export const eoll: AlgSet = defineAlgSet({
  id: "eoll",
  name: "EOLL",
  cases: [
    {
      id: "line",
      name: "Line",
      algs: ["F R U R' U' F'", "f U R U' R' f'", "R U R' U' M' U R U' r'"],
    },
    {
      id: "l-shape",
      name: "L-shape",
      algs: [
        "f R U R' U' f'",
        "F U R U' R' F'",
        "M' U M U2 M' U M",
        "M U M' U2 M U M'",
        "r U R' U' M U R U' R'",
      ],
    },
    {
      id: "dot",
      name: "Dot",
      algs: [
        "F R U R' U' F' f R U R' U' f'",
        "F R U R' U' S R U R' U' f'",
        "R U2 R2 F R F' U2 R' F R F'",
        "M' U2 M U2 M' U M U2 M' U2 M",
      ],
    },
  ],
});
