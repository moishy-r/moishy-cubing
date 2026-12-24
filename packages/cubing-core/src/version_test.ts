// Each package exports a `VERSION` constant that duplicates the `version` field
// in its deno.json — the one the registry actually publishes. Nothing keeps the
// two in step, and a release bump touches the manifest, so the constant is the
// half that silently rots. This asserts they agree for every workspace member,
// and doubles as a guard that inter-package dependency ranges still admit the
// versions being published: `^1.0.0` admits only 1.x.x (and on 0.x, `^0.1.0` only
// 0.1.x), so a major bump that updates only the `version` fields would leave
// dependents pinned to a version that no longer exists.

import { assertEquals } from "@std/assert";
import { VERSION as CORE } from "../mod.ts";
import { VERSION as ALGSETS } from "../../algsets/mod.ts";
import { VERSION as STEPS } from "../../steps/mod.ts";
import { VERSION as APB } from "../../apb/mod.ts";
import { VERSION as CFOP } from "../../cfop/mod.ts";
import { VERSION as ZB } from "../../zb/mod.ts";
import { VERSION as ZZ } from "../../zz/mod.ts";
import { VERSION as ROUX } from "../../roux/mod.ts";

const read = async (pkg: string) =>
  JSON.parse(await Deno.readTextFile(new URL(`../../${pkg}/deno.json`, import.meta.url)));

const PACKAGES: [name: string, exported: string][] = [
  ["cubing-core", CORE],
  ["algsets", ALGSETS],
  ["steps", STEPS],
  ["apb", APB],
  ["cfop", CFOP],
  ["zb", ZB],
  ["zz", ZZ],
  ["roux", ROUX],
];

Deno.test("each package's exported VERSION matches its deno.json", async () => {
  for (const [pkg, exported] of PACKAGES) {
    const manifest = await read(pkg);
    assertEquals(
      exported,
      manifest.version,
      `${pkg}: exported VERSION "${exported}" != deno.json "${manifest.version}" — bump both`,
    );
  }
});

Deno.test("workspace dependency ranges admit the versions being published", async () => {
  const versions = new Map<string, string>();
  for (const [pkg] of PACKAGES) versions.set(`@moishy/${pkg}`, (await read(pkg)).version);

  for (const [pkg] of PACKAGES) {
    const imports: Record<string, string> = (await read(pkg)).imports ?? {};
    for (const [dep, specifier] of Object.entries(imports)) {
      const published = versions.get(dep);
      if (published === undefined) continue; // an external dep, not ours
      const range = specifier.replace(/^jsr:.*@\^?/, "");
      // Caret semantics: ^a.b.c admits only a.*.* from 1.0 on, but on 0.x ^0.a.b admits
      // only 0.a.* — so the major must match, and below 1.0 the minor too.
      const [rMajor, rMinor] = range.split(".");
      const [pMajor, pMinor] = published.split(".");
      const line = (major: string, minor: string) => major === "0" ? `0.${minor}` : major;
      assertEquals(
        line(rMajor, rMinor),
        line(pMajor, pMinor),
        `${pkg} depends on ${dep}@${specifier}, which cannot resolve to the ` +
          `${published} being published — update the range alongside the version`,
      );
    }
  }
});
