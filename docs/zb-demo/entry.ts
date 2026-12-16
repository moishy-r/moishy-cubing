// Browser entry for the /zb-demo page. Re-exports the minimal API the page
// needs; bundled to zb.bundle.js via `deno bundle` (see BUILD comment in HTML).
// `zbDefinition` is exported so the options form can be generated from the
// method itself — guaranteeing every step / strategy / replacement / extra /
// recommended-setting is represented, and stays in sync with the library.
export { zb, zbDefinition } from "@moishy/zb";
export {
  applyAlg,
  createDefaultMoveCostModel,
  formatAlg,
  isSolved,
  parseAlg,
  solvedCube,
} from "@moishy/cubing-core";
