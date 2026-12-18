# Getting Started

Install a method package and solve a scramble. This guide covers installation, your first solve, and
how to read what comes back.

> Prefer to poke at it first? The [browser demo](https://cubing.moishy.dev/apb-demo/) exposes every
> setting described here, with no install.

## Install

Every package is published to both [JSR](https://jsr.io/@moishy) and
[npm](https://www.npmjs.com/org/moishy). Install the method you want; it pulls in
`@moishy/cubing-core` and `@moishy/algsets` itself.

**Deno** — [jsr.io/@moishy/apb](https://jsr.io/@moishy/apb)

```sh
deno add jsr:@moishy/apb
```

**Node** — [npmjs.com/package/@moishy/apb](https://www.npmjs.com/package/@moishy/apb). Dual ESM/CJS,
so `import` and `require` both work.

```sh
npm install @moishy/apb
```

pnpm, yarn and bun take the same package name. To pull the JSR build instead of the npm one, use
`npx jsr add @moishy/apb` (see
[JSR's npm compatibility notes](https://jsr.io/docs/npm-compatibility)).

**Browser** — bundle it yourself; the library is dependency-free and runs client-side:

```sh
deno bundle --platform browser --minify -o apb.bundle.js entry.ts
```

## Your First Solve

`apb.solve()` takes a scramble in [SiGN notation](#notation) and returns a `Promise<SolveResult>`.

```ts
import { apb } from "@moishy/apb";

const res = await apb.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");

console.log(res.solved); // true
console.log(res.solutionString); // "r2 U R2 U F B2 M' D' U M' R U' R' f' R' U' R U2 f ..."
console.log(res.solution.length); // 40   (moves)
console.log(res.cost); // 45.33 (ergonomic cost — see below)
```

Nothing is required beyond the scramble; every setting has a default, and each method ships its own
recommended ones.

## Reading the Result

The interesting part is `segments` — one entry per solved step, in execution order. A replacement or
extra contributes one per step of its own, each with the unit's id as `unitId` and its step's as
`stepId`:

```ts
for (const seg of res.segments) {
  console.log(
    seg.unitId, // "block223" | "brPair" | "eo" | "lxs" | "zbll"
    seg.strategyId, // which strategy won the race for this step
    seg.caseId, // for algorithmic steps: which case was recognized
    seg.moves.length,
    seg.cost,
  );
}
```

For the scramble above:

| unit       | strategy | moves                            |
| ---------- | -------- | -------------------------------- |
| `block223` | `fbDfdb` | `r2 U R2 U F B2 M' D' U M'`      |
| `brPair`   | `brPair` | `R U' R' f' R' U' R f`           |
| `eo`       | `eo`     | `f' U2 f`                        |
| `lxs`      | `lxs`    | `U2 R' U2 R U2 R2 U R'`          |
| `zbll`     | `zbll`   | `U f R f' R' U' R U R2 F R F' R` |

Each segment also carries `phases` (the sub-steps inside a strategy, e.g. the FB search and the DFDB
algorithm that make up `block223`), `startState`/`endState` snapshots, and `alternatives` — the
strategies that lost the race and what they would have cost. That last one is what makes the result
useful for a trainer UI: you can show the road not taken.

`solution` is the segments' moves joined the way you would turn them: where one step ends on the
face the next begins with, the two merge (`F` then `F` is `F2`; `R'` then `R` is nothing). Each
segment keeps its own unmerged moves, so it still ends exactly where its step's goal holds, and
`solution.length` can be a move or two less than the segments' total. Above, `brPair` ends on `f`
and `eo` begins with `f'`, so they cancel: 42 segment moves, 40 in `solution`.

### `cost` Is Not Move Count

`cost` is an ergonomic estimate of how hard the sequence is to execute, not how long it is. Regrips,
awkward faces and wide/slice moves cost more than a clean `R` or `U`. The solver minimizes _this_,
so it will happily return a longer solution that turns better.

All shipped methods price their algorithm steps with **algSpeed**, a port of trangium's finger
simulation (plus 1.0 per `u` turn), which scores a whole sequence at once. Searches can't use a
whole-sequence score while they expand, so they run on the per-move **MCC** model and have their
results re-priced; a few block-building searches rank by move count instead (see
[Solver Settings](./solver-settings.md#move-cost-model)). Score any sequence yourself:

```ts
import { algSpeed, createDefaultMoveCostModel, parseAlg, scoreAlg } from "@moishy/cubing-core";

algSpeed("R U R' U'"); // 4.4
scoreAlg(parseAlg("R U R' U'"), createDefaultMoveCostModel()); // 3.60 (MCC)
```

To optimize for one-handed instead, pass a different model — see
[Solver Settings](./solver-settings.md#move-cost-model).

### Verifying a Solution

`orientation` is the free pre-rotation color neutrality picked. It is **not** part of the solution
and costs nothing — it models turning the cube over during inspection. To check a solution against
the original scramble, conjugate by it:

```ts
import { applyMoves, invert, isSolved, parseAlg, solvedCube } from "@moishy/cubing-core";

const scramble = parseAlg("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
const framed = applyMoves(solvedCube(), [
  ...invert(res.orientation),
  ...scramble,
  ...res.orientation,
]);
isSolved(applyMoves(framed, res.solution)); // true
```

If you solve with `colorNeutrality: "fixed"` the orientation is always empty and you can skip this.

## Cube Primitives

`@moishy/cubing-core` is usable on its own for cube manipulation, independent of any solver:

```ts
import {
  applyAlg,
  formatAlg,
  invert,
  isSolved,
  parseAlg,
  solvedCube,
  toFacelets,
} from "@moishy/cubing-core";

const state = applyAlg(solvedCube(), "R U R' U'");
isSolved(state); // false
toFacelets(state); // 54-char facelet string
formatAlg(invert(parseAlg("R U R' U'"))); // "U R U' R'"
```

State is stored at the **cubie** level (corner/edge permutation + orientation + center orientation),
so slice and wide moves and whole-cube rotations are all first-class.

### Notation

SiGN style: `R L U D F B` faces, `M E S` slices, lowercase `r l u d f b` wides, `x y z` rotations,
with `'` for counter-clockwise and `2` for a half turn. `parseAlg` throws `NotationError` on
anything it doesn't recognize.

## Bounding the Work

Searching is capped so a solve cannot run away:

```ts
const res = await apb.solve(scramble, {}, {
  timeBudgetMs: 10_000, // give up after 10s and return solved: false
  signal: controller.signal, // AbortSignal — only an abort before the solve starts lands
  maxDepth: 20, // default search-depth bound for phases without their own
});
```

On budget exhaustion the solver returns a `SolveResult` with `solved: false` and whatever segments
it committed, rather than throwing.

## Next

- [Solver Settings](./solver-settings.md) — every knob: color neutrality, strategy selection,
  lookahead, replacements, extras
- [Adding a Method](./adding-a-method.md) — build a Roux/ZZ/… plugin on the same engine
