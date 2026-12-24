// Generates guides/api-reference.md from the packages' own doc comments, via `deno doc --json`.
//
//   deno task api-doc
//
// The reference is generated rather than written so it cannot drift from the code: every
// exported symbol, its signature, and its doc comment, package by package. The hand-written
// tour of how the pieces fit together is guides/api.md.

// deno-lint-ignore-file no-explicit-any

const PACKAGES = ["cubing-core", "algsets", "steps", "apb", "cfop", "zb", "zz", "roux"];
const ROOT = new URL("../", import.meta.url);

async function docJson(entry: string): Promise<any[]> {
  const out = await new Deno.Command(Deno.execPath(), {
    args: ["doc", "--json", entry],
    cwd: ROOT,
    stdout: "piped",
  }).output();
  if (!out.success) throw new Error(`deno doc failed for ${entry}`);
  const json = JSON.parse(new TextDecoder().decode(out.stdout));
  return (Object.values(json.nodes) as any[]).flatMap((n) => n.symbols ?? []);
}

/** Renders a deno-doc type node as TypeScript. */
function ty(t: any): string {
  if (!t) return "unknown";
  switch (t.kind) {
    case "keyword":
      return t.value;
    case "literal": {
      const v = t.value;
      if (v.kind === "string") return JSON.stringify(v.string);
      if (v.kind === "number") return String(v.number);
      if (v.kind === "boolean") return String(v.boolean);
      return t.repr ?? "literal";
    }
    case "typeRef": {
      const args = t.value.typeParams?.length ? `<${t.value.typeParams.map(ty).join(", ")}>` : "";
      return t.value.typeName + args;
    }
    case "array":
      return `${wrap(t.value)}[]`;
    case "union":
      return t.value.map(ty).join(" | ");
    case "intersection":
      return t.value.map(ty).join(" & ");
    case "parenthesized":
      return `(${ty(t.value)})`;
    case "optional":
      return `${ty(t.value)}?`;
    case "tuple":
      return `[${t.value.map(ty).join(", ")}]`;
    case "typeOperator":
      return `${t.value.operator} ${ty(t.value.tsType)}`;
    case "indexedAccess":
      return `${ty(t.value.objType)}[${ty(t.value.indexType)}]`;
    case "fnOrConstructor":
      return `(${params(t.value.params)}) => ${ty(t.value.tsType)}`;
    case "typeLiteral":
      return objectLiteral(t.value);
    case "typeQuery":
      return `typeof ${typeof t.value === "string" ? t.value : t.repr}`;
    case "mapped":
      return t.repr || "{ … }";
    default:
      return t.repr || t.kind;
  }
}
const wrap = (
  t: any,
) => (["union", "intersection", "fnOrConstructor"].includes(t?.kind) ? `(${ty(t)})` : ty(t));

function objectLiteral(v: any): string {
  const parts = [
    ...(v.properties ?? []).map((p: any) => `${p.name}${p.optional ? "?" : ""}: ${ty(p.tsType)}`),
    ...(v.methods ?? []).map((m: any) =>
      `${m.name}${m.optional ? "?" : ""}(${params(m.params)}): ${ty(m.returnType)}`
    ),
    ...(v.indexSignatures ?? []).map((i: any) => `[${params(i.params)}]: ${ty(i.tsType)}`),
  ];
  return parts.length ? `{ ${parts.join("; ")} }` : "{}";
}

function param(p: any): string {
  if (p.kind === "identifier") return `${p.name}${p.optional ? "?" : ""}: ${ty(p.tsType)}`;
  // A defaulted parameter reads as optional; deno doc does not render the default itself.
  if (p.kind === "assign") {
    return param({ ...p.left, optional: true, tsType: p.left.tsType ?? p.tsType });
  }
  if (p.kind === "rest") return `...${param({ ...p.arg, tsType: p.arg.tsType ?? p.tsType })}`;
  if (p.kind === "object") return `{ … }: ${ty(p.tsType)}`;
  return p.name ?? "arg";
}
const params = (ps: any[] = []) => ps.map(param).join(", ");

function typeParams(tps: any[] = []): string {
  if (!tps.length) return "";
  return `<${
    tps.map((t) => t.name + (t.constraint ? ` extends ${ty(t.constraint)}` : "")).join(", ")
  }>`;
}

/** Doc text with `{@link X}` turned into code spans. */
const doc = (d: any) =>
  (d?.doc ?? "").replace(
    /\{@link\s+([^}\s]+)(?:\s+([^}]*))?\}/g,
    (_: string, a: string, b?: string) => b ? `${b} (\`${a}\`)` : `\`${a}\``,
  ).trim();

function member(sig: string, jsDoc: any): string {
  const d = doc(jsDoc);
  return `- \`${sig}\`${d ? ` — ${d.replace(/\n(?!\n)/g, " ").replace(/\n\n/g, "\n\n  ")}` : ""}`;
}

function render(s: any, pkg: string): string {
  const dec = s.declarations[0];
  const def = dec.def ?? dec[dec.kind + "Def"] ?? {};
  const out: string[] = [`### \`${s.name}\``, ""];
  let sig = "";
  const members: string[] = [];
  switch (dec.kind) {
    case "function":
      sig = `function ${s.name}${typeParams(def.typeParams)}(${params(def.params)}): ${
        ty(def.returnType)
      }`;
      break;
    case "variable":
      sig = `const ${s.name}: ${ty(def.tsType)}`;
      break;
    case "typeAlias":
      sig = `type ${s.name}${typeParams(def.typeParams)} = ${ty(def.tsType)}`;
      break;
    case "interface": {
      const ext = def.extends?.length ? ` extends ${def.extends.map(ty).join(", ")}` : "";
      sig = `interface ${s.name}${typeParams(def.typeParams)}${ext}`;
      for (const p of def.properties ?? []) {
        members.push(
          member(
            p.name,
            `${p.readonly ? "readonly " : ""}${p.name}${p.optional ? "?" : ""}: ${ty(p.tsType)}`,
            p.jsDoc,
          ),
        );
      }
      for (const m of def.methods ?? []) {
        members.push(
          member(
            m.name,
            `${m.name}${m.optional ? "?" : ""}(${params(m.params)}): ${ty(m.returnType)}`,
            m.jsDoc,
          ),
        );
      }
      break;
    }
    case "class": {
      const ext = def.extends ? ` extends ${def.extends}` : "";
      sig = `class ${s.name}${ext}`;
      for (const c of def.constructors ?? []) {
        members.push(member(`new ${s.name}(${params(c.params)})`, c.jsDoc));
      }
      for (const p of def.properties ?? []) {
        if (p.accessibility === "private") continue;
        members.push(
          member(`${p.readonly ? "readonly " : ""}${p.name}: ${ty(p.tsType)}`, p.jsDoc),
        );
      }
      for (const m of def.methods ?? []) {
        if (m.accessibility === "private") continue;
        const f = m.functionDef;
        members.push(
          member(`${m.name}(${params(f.params)}): ${ty(f.returnType)}`, m.jsDoc),
        );
      }
      break;
    }
    default:
      sig = `${dec.kind} ${s.name}`;
  }
  out.push("```ts", sig, "```", "");
  const d = doc(dec.jsDoc);
  if (d) out.push(d, "");
  if (members.length) out.push(...members, "");
  const file = dec.location.filename.replace(/^.*\/packages\//, "packages/");
  out.push(
    `<sub>${pkg} · [${file}:${dec.location.line}](../${file}#L${dec.location.line})</sub>`,
    "",
  );
  return out.join("\n");
}

const KIND_ORDER = ["class", "function", "variable", "interface", "typeAlias"];
const KIND_TITLE: Record<string, string> = {
  class: "Classes",
  function: "Functions",
  variable: "Constants",
  interface: "Interfaces",
  typeAlias: "Types",
};

const parts: string[] = [
  "# API Reference",
  "",
  "<!-- Generated by `deno task api-doc` from the packages' doc comments. Do not edit by hand. -->",
  "",
  "Every exported symbol of every package, with its signature and doc comment. For how the pieces fit",
  "together, read [the API guide](./api.md) first.",
  "",
];
const toc: string[] = [];
const body: string[] = [];
for (const pkg of PACKAGES) {
  const manifest = JSON.parse(await Deno.readTextFile(new URL(`packages/${pkg}/deno.json`, ROOT)));
  const entries: [string, string][] = typeof manifest.exports === "string"
    ? [[".", manifest.exports]]
    : Object.entries(manifest.exports);
  toc.push(`- [\`@moishy/${pkg}\`](#moishy${pkg.replace(/-/g, "")}) ${manifest.version}`);
  body.push(`## \`@moishy/${pkg}\``, "", `Version ${manifest.version}.`, "");
  const main = entries.find(([k]) => k === ".")!;
  const symbols = await docJson(`packages/${pkg}/${main[1].replace(/^\.\//, "")}`);
  const moduleDoc = symbols.find((s) => s.declarations?.[0]?.kind === "moduleDoc");
  if (moduleDoc) body.push(doc(moduleDoc.declarations[0].jsDoc), "");
  for (const kind of KIND_ORDER) {
    const of = symbols
      .filter((s) => s.declarations?.[0]?.kind === kind)
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!of.length) continue;
    body.push(`### ${KIND_TITLE[kind]}`, "");
    body.push(of.map((s) => render(s, `@moishy/${pkg}`).replace(/^### /, "#### ")).join("\n"));
  }
  const subpaths = entries.filter(([k]) => k !== ".");
  if (subpaths.length) {
    body.push("### Subpath exports", "", "| import | cases | exports |", "| --- | --- | --- |");
    for (const [k, file] of subpaths) {
      const mod = await import(new URL(`packages/${pkg}/${file.replace(/^\.\//, "")}`, ROOT).href);
      const names = Object.keys(mod).sort();
      const cases = names.map((n) => mod[n]).filter((v) => v && Array.isArray(v.cases)).map((v) =>
        v.cases.length
      );
      const bySlot = names.map((n) => mod[n]).filter((v) =>
        v && typeof v === "object" && !Array.isArray(v.cases) &&
        Object.values(v).every((x: any) => Array.isArray(x?.cases))
      );
      const count = cases.length
        ? cases.join(", ")
        : bySlot.length
        ? bySlot.map((v) => Object.values(v).map((x: any) => x.cases.length).join("/")).join(", ")
        : "—";
      body.push(
        `| \`@moishy/${pkg}${k.slice(1)}\` | ${count} | ${
          names.map((n) => `\`${n}\``).join(", ")
        } |`,
      );
    }
    body.push("");
  }
}
parts.push(...toc, "", ...body);
const outFile = new URL("guides/api-reference.md", ROOT);
await Deno.writeTextFile(outFile, parts.join("\n"));
await new Deno.Command(Deno.execPath(), { args: ["fmt", "-q", outFile.pathname] }).output();
console.log(`wrote guides/api-reference.md`);
