// Browser entry for the /zz-demo page. Re-exports the minimal API the page
// needs; bundled to zz.bundle.js via `deno bundle` (see BUILD comment in HTML).
// `zzDefinition` is exported so the options form can be generated from the
// method itself — guaranteeing every step / strategy / replacement / extra /
// recommended-setting is represented, and stays in sync with the library.
export { zz, zzDefinition } from "@moishy/zz";
export {
  applyAlg,
  createDefaultMoveCostModel,
  formatAlg,
  isSolved,
  parseAlg,
  solvedCube,
} from "@moishy/cubing-core";
