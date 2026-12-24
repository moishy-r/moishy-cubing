// Browser entry for the /roux-demo page. Re-exports the minimal API the page
// needs; bundled to roux.bundle.js via `deno bundle` (see BUILD comment in HTML).
// `rouxDefinition` is exported so the options form can be generated from the
// method itself — guaranteeing every step / strategy / replacement / extra /
// recommended-setting is represented, and stays in sync with the library.
export { roux, rouxDefinition } from "@moishy/roux";
export {
  applyAlg,
  createDefaultMoveCostModel,
  formatAlg,
  isSolved,
  parseAlg,
  solvedCube,
} from "@moishy/cubing-core";
