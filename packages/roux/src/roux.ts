// The Roux method, as configuration: first block, second block, CMLL, then the last six edges
// (LSE), one step of three phases. The steps are @moishy/steps' (roux.ts there has the searches and the goals),
// the case data @moishy/algsets'. What this file decides is which options there are, what each
// replaces, and the defaults.

import {
  createAlgSpeedCostModel,
  type Extra,
  type MethodDefinition,
  type Move,
  parseAlg,
  type Replacement,
  type Step,
  type UnitVariant,
  unitVariants,
} from "@moishy/cubing-core";
import { cmll as cmllSet } from "@moishy/algsets/cmll";
import { collEpll as collSet } from "@moishy/algsets/coll-epll";
import { eoll as eollSet } from "@moishy/algsets/eoll";
import { oll as ollSet } from "@moishy/algsets/oll";
import { pll as pllSet } from "@moishy/algsets/pll";
import { zbll as zbllSet } from "@moishy/algsets/zbll";
import { zblse as zblseSet } from "@moishy/algsets/zblse";
import {
  cmllStep,
  collStep,
  eollStep,
  eolrStep,
  epllStep,
  lseStep,
  ocllStep,
  ollStep,
  pllStep,
  rouxDfdbStep,
  rouxF2lDone,
  rouxF2lDoneOriented,
  rouxFbStep,
  rouxSbStep,
  zbllStep,
  zblseStep,
} from "@moishy/steps";

// One cost unit for the whole solve: trangium's algSpeed. Searches expand on its per-move
// `searchModel` (MCC) and are re-priced whole, so every segment is in the same unit.
const SPEED = createAlgSpeedCostModel();
const SEARCH = { costModel: SPEED };

// --- Core steps ----------------------------------------------------------------

const steps: Step[] = [
  rouxFbStep(SEARCH),
  rouxSbStep(SEARCH),
  cmllStep(cmllSet),
  lseStep(SEARCH),
];

// --- Last layers ----------------------------------------------------------------
//
// The last layers a solver may know, for the units that finish F2L instead of doing CMLL and LSE.
// Each unit offers them as variants, so the caller says which they know.

/** For any last layer. */
const LAST_LAYERS: [UnitVariant, UnitVariant] = [
  { id: "ollPll", label: "OLL + PLL", steps: [ollStep(ollSet), pllStep(pllSet)] },
  {
    id: "twoLookOll",
    label: "2-look OLL + PLL",
    steps: [eollStep(eollSet), ocllStep(ollSet), pllStep(pllSet)],
  },
];

/** For a last layer whose edges are oriented. */
const ORIENTED_LAST_LAYERS: [UnitVariant, UnitVariant, UnitVariant] = [
  { id: "zbll", label: "ZBLL", steps: [zbllStep(zbllSet, pllSet)] },
  { id: "ocllPll", label: "OCLL + PLL", steps: [ocllStep(ollSet), pllStep(pllSet)] },
  { id: "collEpll", label: "COLL + EPLL", steps: [collStep(collSet, pllSet), epllStep(pllSet)] },
];

/** The same last layers with a step before each. */
const after = <T extends UnitVariant[]>(first: Step, variants: T): T =>
  variants.map((v) => ({ ...v, steps: [first, ...v.steps] })) as T;

// --- Replacements ----------------------------------------------------------------
//
// All `force`: each says what the solver knows, not a route to race. `compete` is the caller's to
// choose. RouxFOP and ZBRoux cover CMLL and LSE, and EOLR covers LSE, so force one at a time.

/** EOLR: LSE with 4a and 4b in one search, taking whichever M/U solution sets up 4c best. */
const eolr: Replacement = {
  id: "eolr",
  label: "EOLR",
  region: ["lse", "lse"],
  mode: "force",
  steps: [eolrStep(SEARCH)],
};

/** RouxFOP: finish F2L with DF and DB, then the last layer as in CFOP. */
const rouxFop: Replacement = {
  id: "rouxFop",
  label: "RouxFOP",
  region: ["cmll", "lse"],
  mode: "force",
  // DF/DB is a search that always answers, so finding nothing would be a gap in a last-layer set.
  fallback: false,
  ...unitVariants(after(rouxDfdbStep(SEARCH), LAST_LAYERS)),
};

/** ZBRoux: finish F2L and orient the last-layer edges in one alg (ZBLSE), then a ZBLL. */
const zbRoux: Replacement = {
  id: "zbRoux",
  label: "ZBRoux",
  region: ["cmll", "lse"],
  mode: "force",
  ...unitVariants(after(zblseStep(zblseSet), ORIENTED_LAST_LAYERS)),
};

// --- Extras ----------------------------------------------------------------------
//
// The second block now and then leaves DF, DB and the centers solved as well: about 1 time in 480,
// and 1 in 3,840 with the edges oriented too. These take the last layer from there.

const lastLayer: Extra = {
  id: "lastLayer",
  label: "Last layer (F2L already done)",
  region: ["cmll", "lse"],
  mode: "compete",
  trigger: rouxF2lDone,
  ...unitVariants(LAST_LAYERS),
};

const orientedLastLayer: Extra = {
  id: "orientedLastLayer",
  label: "Oriented last layer (F2L and edges already done)",
  region: ["cmll", "lse"],
  mode: "compete",
  trigger: rouxF2lDoneOriented,
  ...unitVariants(ORIENTED_LAST_LAYERS),
};

// --- Colour neutrality ----------------------------------------------------------

/** Either bottom colour times the four fronts, as in the other methods: Roux's "x2 y". */
const DUAL_CN_BOTTOM: Move[][] = ["", "y", "y2", "y'", "z2", "z2 y", "z2 y2", "z2 y'"]
  .map((a) => a ? parseAlg(a) : []);

// --- The Method definition ------------------------------------------------------

/** The Roux method: first block, second block, CMLL, and LSE in its three phases. */
export const rouxDefinition: MethodDefinition = {
  id: "roux",
  label: "Roux",
  steps,
  replacements: [eolr, rouxFop, zbRoux],
  extras: [lastLayer, orientedLastLayer],
  recommendedSettings: {
    moveCostModel: SPEED,
    colorNeutrality: DUAL_CN_BOTTOM,
    lookahead: {
      depth: 1,
      scope: [
        ["fb", "sb"],
        ["sb", "cmll"],
        ["cmll", "lse"],
        ["rouxDfdb", "oll"],
        ["rouxDfdb", "eoll"],
        ["zblse", "zbll"],
        ["zblse", "ocll"],
        ["zblse", "coll"],
        ["oll", "pll"],
        ["eoll", "ocll"],
        ["ocll", "pll"],
        ["coll", "epll"],
      ],
    },
  },
};
