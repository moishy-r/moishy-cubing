# @moishy/algsets

Algorithm case data for [moishy-cubing](https://github.com/moishy-r/moishy-cubing), authored as
typed TypeScript modules.

The distinguishing idea: **a case stores only its algorithms.** Recognition is _derived_ by applying
the primary alg to a solved cube and inverting — never hand-written, so it cannot drift out of sync
with the algs, and authoring a set means transcribing algs and nothing else.

```sh
deno add jsr:@moishy/algsets    # Deno — https://jsr.io/@moishy/algsets
npm  install @moishy/algsets    # Node — https://www.npmjs.com/package/@moishy/algsets
```

## Use

Every set is its own subpath export, so you only pull in the data you need:

```ts
import { pll } from "@moishy/algsets/pll";

pll.cases.length; // 21
const c = pll.get("t-perm");
c?.algs[0].moves; // primary alg, parsed
c?.algs.length; // interchangeable alternatives

// AlgSet implements CaseLookup, so it drops straight into an AlgorithmicPhase
pll.find(someCubeState); // the matching case, or null
```

Each case carries **one or more interchangeable algs**, primary first. That matters: the solver
tries every variant and keeps whichever leaves the cheapest continuation, which is what makes
lookahead worth having.

## Sets

| Import                          | Cases | Set                          |
| ------------------------------- | ----- | ---------------------------- |
| `@moishy/algsets/zbll`          | 472   | ZBLL                         |
| `@moishy/algsets/f2l`           | 41x4  | F2L, all four slots          |
| `@moishy/algsets/advanced-f2l`  | 136   | Advanced F2L (all slots)     |
| `@moishy/algsets/generated-f2l` | 474   | Generated F2L (all slots)    |
| `@moishy/algsets/zz-f2l`        | 83x4  | ZZ F2L (EO-preserving)       |
| `@moishy/algsets/ocls`          | 502   | OCLS (ZZ-C)                  |
| `@moishy/algsets/cpls`          | 114   | CPLS (ZZ-D)                  |
| `@moishy/algsets/tsle`          | 98    | TSLE (ZZ-CT)                 |
| `@moishy/algsets/ttll`          | 72    | TTLL (ZZ-CT)                 |
| `@moishy/algsets/dfdb`          | 527   | DF/DB pair (APB block223)    |
| `@moishy/algsets/zbls`          | 302   | ZBLS                         |
| `@moishy/algsets/eo-pair`       | 148   | EO Pair                      |
| `@moishy/algsets/lxs`           | 116   | Last Extended Slot           |
| `@moishy/algsets/lxs-back-slot` | 116   | Last Extended Slot (back)    |
| `@moishy/algsets/br-pair`       | 89    | BR Pair                      |
| `@moishy/algsets/fr-pair`       | 89    | FR Pair                      |
| `@moishy/algsets/oll`           | 57    | OLL                          |
| `@moishy/algsets/eodr`          | 55    | EODR                         |
| `@moishy/algsets/coll-epll`     | 40    | COLL + EPLL                  |
| `@moishy/algsets/cmll`          | 42    | CMLL (Roux)                  |
| `@moishy/algsets/zblse`         | 247   | ZBLSE (Roux to ZBLL)         |
| `@moishy/algsets/ble`           | 27    | BLE (last-slot edge + OCLL)  |
| `@moishy/algsets/ejls`          | 16    | EJLS (twisted corner + OCLL) |
| `@moishy/algsets/l5ep`          | 12    | L5EP (last five edges)       |
| `@moishy/algsets/sv`            | 27    | Summer Variation             |
| `@moishy/algsets/wv`            | 27    | Winter Variation             |
| `@moishy/algsets/pll`           | 21    | PLL                          |
| `@moishy/algsets/eoll`          | 3     | EOLL (two-look OLL, edges)   |

Notes:

- **`f2l`** and **`advanced-f2l`** each export **four** `AlgSet`s, not one — `f2lFr` / `f2lFl` /
  `f2lBl` / `f2lBr`, plus an `f2lBySlot` record — because recognition is derived per case and the
  same case in a different slot is a different cube state. SpeedCubeDB publishes genuinely
  slot-specific algs (not mirrors), so all four are kept.
- **Alg order is load-bearing in both sets.** Each slot's primary is rotation-free and derives a
  fixed-frame state for _that_ slot; later variants may contain `y` rotations, which CFOP uses
  freely. A rotated primary would derive a state for a _different_ slot and silently mis-recognize —
  the defect that broke 32 `zbls` cases.
- **`advanced-f2l` does not follow the source's case numbering.** SpeedCubeDB groups Advanced cases
  by case _shape_, and the algs under one heading solve different states (the piece is trapped in
  different slots), so they are not interchangeable variants. Cases here are one-per-state: 54
  headings become 42/35/28/31 states for fr/fl/bl/br. Case counts therefore differ per slot.
- A method consuming these must recognize on the pair's location+orientation **plus whichever cubies
  occupy the target slot**. On the pair alone, an advanced case whose pair sits in an ordinary
  position (blocked slot) collides with the plain case for that position, whose alg cannot solve it
  — 5-6 collisions per slot, and 0 once the occupant is in the key.
- **`generated-f2l` fills the F2L placements SpeedCubeDB does not solve** — a pair with a piece in
  another slot, mostly — with one generated alg each: `R L U F u` plus at most one `y`/`y'`, ranked
  by trangium's algSpeed plus 1.0 per `u` (`createAlgSpeedCostModel`). A case is included only if no
  `f2l`/`advanced-f2l` alg for that slot solves it, so loading all three never puts a generated alg
  in competition with a SpeedCubeDB one. Generated by `scripts/generate_generated_f2l.ts`; FL/BR/BL
  are derived from the FR search by mirroring and a leading `y`/`y'`, which is also why it uses the
  `"centres"` frame derivation.
- There is no `ocll-pll` set. OCLL + PLL needs no data of its own: OCLL is the seven `oll` cases
  21-27 and PLL is the `pll` set, which is how APB's `ocllPll` replacement builds it. An empty
  placeholder export existed until 0.2.0 and was removed.
- **`zbls`** cases are authored for the **front-right** slot; a consumer whose last slot is
  elsewhere must rotate to bring it there. It covers every last-slot state: 302 cases, all from the
  community spreadsheet except the algs of `f2l-34-2`, whose sheet alg solves `f2l-33-2`.

- **`cmll`** and **`zblse`** start from both Roux blocks. `cmll` is recognized by the last-layer
  corners alone. `zblse` places DF and DB and orients the last-layer edges, and starts with the
  centers home, so the step adds an `M` turn when they have drifted. Its source sheet has 242 of the
  247 cases; the other five are marked `source: "generated"`. Each set's test covers its whole state
  space.
- **`ble`**, **`ejls`** and **`l5ep`** are front-right sets, transcribed from the ZZ community's
  last-slot and ZZ-Zipper sheets. A brute force over each one's whole state space finds every state
  covered (`zz-last-slot_fixture_test.ts`): BLE's 27 are the corner in, the edge anywhere on top and
  the corners unoriented, EJLS's 16 the edge in and the corner twisted either way with the last
  layer's corners making it orientable, and L5EP's 12 the last-layer corners solved and the slot
  edge on top, with the four EPLLs and the solved state left to PLL.

## Authoring a Set

```ts
import { type AlgSet, defineAlgSet } from "@moishy/algsets";

export const mySet: AlgSet = defineAlgSet({
  id: "my-set",
  name: "My Set",
  cases: [
    { id: "sune", name: "Sune", algs: ["R U R' U R U2 R'", "L' U2 L U L' U L"] },
    { id: "case-2", algs: ["F R U R' U' F'"] },
  ],
});
```

That is the entire contract — ids and algs. No recognition state, no AUF, no cost: all three are
computed. `defineAlgSet` enforces unique ids, parses every alg, and derives each case's recognition
state.

Then validate. The harness re-derives each case and checks its algs actually solve it, and that no
two cases collide under the recognition signature:

```ts
import { assertValidAlgSet } from "@moishy/algsets";

Deno.test("my set is valid", () => assertValidAlgSet(mySet));
```

Signature collisions are the failure mode that matters — two cases projecting to the same key means
one of them will be silently mis-recognized at solve time. The harness catches it; don't skip it.

Full brief, including per-set conventions and sourcing notes:
[AUTHORING.md](https://github.com/moishy-r/moishy-cubing/blob/main/packages/algsets/AUTHORING.md).

## Changelog

[CHANGELOG.md](https://github.com/moishy-r/moishy-cubing/blob/main/CHANGELOG.md) — release history
for all four packages.

## License

MIT © Moshe Rosenberg. Algorithms themselves are community knowledge; where a source is known it is
recorded on the individual alg variant.
