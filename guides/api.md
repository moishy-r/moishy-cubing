# The API, end to end

How the six packages fit together, what you call to solve a cube, what you configure, and what you
build a method from. Every signature here is current as of the versions listed in
[the reference](./api-reference.md). The reference is generated from the code (`deno task api-doc`)
and lists every exported symbol with its full doc comment; this page is the map. Every method's
steps, replacements, extras and techniques are listed in
[the methods reference](./methods-reference.md), generated from the definitions
(`deno task methods-doc`).

The last section, [Settled before 1.0](#settled-before-10), records the surface decisions made while
writing this.

## Contents

1. [The packages](#1-the-packages)
2. [Solving](#2-solving)
3. [Settings](#3-settings)
4. [What each method offers](#4-what-each-method-offers)
5. [Defining a method](#5-defining-a-method)
6. [Cube, notation and cost](#6-cube-notation-and-cost)
7. [Search, regions and recognition](#7-search-regions-and-recognition)
8. [Algorithm sets](#8-algorithm-sets)
9. [The shared steps](#9-the-shared-steps)
10. [Errors](#10-errors)
11. [Settled before 1.0](#settled-before-10)

---

## 1. The packages

```
@moishy/cubing-core  →  @moishy/algsets  →  @moishy/steps  →  @moishy/apb
                                                          ↘  @moishy/cfop
                                                          ↘  @moishy/zb
                                                          ↘  @moishy/zz
                                                          ↘  @moishy/roux
```

| package               | what it is                                                                                                                                                               | exports |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| `@moishy/cubing-core` | Cube state, notation, cost models, the search engines, and the runner that turns a method definition into a solve. Knows nothing about any method.                       | 104     |
| `@moishy/algsets`     | Algorithm case data (26 sets, one subpath each), `defineAlgSet`, validation, and the adapters that turn a set into a recognizer.                                         | 19      |
| `@moishy/steps`       | Reusable steps built from the two above: block searches (cross, X/XX/XXX-cross, 2x2x3), F2L, last slot, last layer. Takes case data as arguments; imports no set itself. | 144     |
| `@moishy/apb`         | The APB method, as configuration.                                                                                                                                        | 7       |
| `@moishy/cfop`        | The CFOP method, as configuration.                                                                                                                                       | 3       |
| `@moishy/zb`          | The ZB method, as configuration.                                                                                                                                         | 3       |
| `@moishy/zz`          | The ZZ method, as configuration.                                                                                                                                         | 3       |
| `@moishy/roux`        | The Roux method, as configuration.                                                                                                                                       | 3       |

Someone who only wants solutions needs `apb`, `cfop`, `zb`, `zz` or `roux`, and occasionally a type
from `cubing-core`. Someone building a method needs all of `cubing-core`'s composition types,
`steps` for the pieces, and `algsets` for the data.

---

## 2. Solving

```ts
import { cfop } from "@moishy/cfop";

const res = await cfop.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
res.solutionString; // the moves, as a string
res.segments; // what each step did
```

`apb`, `cfop`, `zb`, `zz` and `roux` are all instances of `Method`:

```ts
class Method {
  constructor(definition: MethodDefinition);
  readonly definition: MethodDefinition;
  solve(scramble: string, settings?: SolverSettings, opts?: SolveOptions): Promise<SolveResult>;
}
```

- **`settings`** — what to solve with: cost model, colour neutrality, which strategies and options
  are on. See [§3](#3-settings).
- **`opts`** — how hard to try: `{ timeBudgetMs?, maxDepth?, signal? }`.
  - `timeBudgetMs`: when it runs out the promise _resolves_ with whatever was solved so far and
    `solved: false`.
  - `maxDepth`: the default search depth for phases that set none.
  - `signal`: an abort _rejects_ — but the solve runs synchronously in one task, so only an abort
    that happened before it started lands. To stop a solve that is running, run it in a Worker and
    terminate the worker, as the demos do.

### The result

```ts
interface SolveResult {
  scramble: string;
  orientation: Move[]; // the rotation chosen by colour neutrality, applied before the solution
  solution: Move[];
  solutionString: string;
  cost: number; // in the method's cost unit (algSpeed for both shipped methods)
  solved: boolean;
  segments: SolveSegment[];
  finalState: CubeState;
}

interface SolveSegment {
  unitId: string; // step, replacement or extra id: "cross", "xxcross", "ocllPll", …
  stepId: string; // the step solved: the unit's own step ("ocll", "pll"); for a core step, unitId
  kind: "step" | "replacement" | "extra";
  strategyId: string; // which strategy won: "orderBRFRFLBL", "xxcross-fr-fl", …
  moves: Move[];
  cost: number;
  phases: PhaseSegment[]; // finer still: one per phase of that strategy
  alternatives?: { strategyId: string; cost: number }[]; // what else was raced
}

interface PhaseSegment {
  phaseId: string;
  kind: "search" | "algorithmic";
  moves: Move[];
  cost: number;
  startState: CubeState;
  endState: CubeState;
  caseId?: string; // for an alg phase: which case was recognized
  variantIndex?: number; // …and which of its algs was used
}
```

The solution is executed with the cube **held in `orientation`**. Rotations inside the solution
(CFOP's F2L uses them) are real and meant to be performed.

`cost` is comparable between solves of the same method with the same cost model, and not otherwise.
All shipped methods price everything in trangium's algSpeed (lower is faster to execute).

---

## 3. Settings

```ts
interface SolverSettings {
  moveCostModel?: MoveCostModel;
  colorNeutrality?: "fixed" | "full" | Move[][];
  stepOptions?: Record<stepId, StepOptions>;
  replacements?: Record<replacementId, UnitOptions>;
  extras?: Record<extraId, UnitOptions>;
  lookahead?: { depth: number; scope?: [fromId, toId][] };
  techniques?: Record<techniqueKey, string>; // a value for each choosable technique
}
```

Every field is optional. Precedence is **caller → method's `recommendedSettings` → library
default**, field by field.

**`moveCostModel`** — how moves are priced, and so what "best" means. Both methods recommend
`createAlgSpeedCostModel()`. Alternatives: `createDefaultMoveCostModel({ mode: "2H" | "OH" })` (MCC,
two-handed or one-handed), or any object with a `cost(move, ctx)` method. See
[§6](#6-cube-notation-and-cost).

**`colorNeutrality`** — which starting orientations to race. `"fixed"` (library default), `"full"`
(all 24), or a list of rotations. Both methods recommend 8: either colour of one axis on the bottom,
times four fronts. The winner is chosen on the first unit **plus the lookahead into the step after
it**, then committed — not kept alive through the solve.

**`stepOptions`**, keyed by step id:

```ts
interface StepOptions {
  forceStrategy?: string; // pin one strategy, no race
  enabledStrategies?: string[]; // race only these
  phaseChaining?: { enabled?: boolean; slack?: number };
  searchMaxDepth?: Record<phaseId, number>; // per-search depth cap
  searchTimeBudgetMs?: Record<phaseId, number>; // per-search wall-clock budget
}
```

**`replacements`** and **`extras`**, keyed by unit id — every one is **off unless enabled**:

```ts
interface UnitOptions {
  enabled?: boolean; // default false, always
  mode?: "compete" | "force"; // overrides the unit's own default ("prefer": deprecated, = force)
  searchMaxDepth?: Record<phaseId, number>; // caps for the unit's own searches
  searchTimeBudgetMs?: Record<phaseId, number>;
  stepOptions?: Record<stepId, StepOptions>; // the unit's own steps, like stepOptions above
  variant?: string; // for a unit that offers variants, which one; default its first
}
```

The two modes (`UnitMode`):

| mode      | when it is used                                                                         |
| --------- | --------------------------------------------------------------------------------------- |
| `compete` | where it comes up, only if the **whole solve** comes out cheaper (solves twice to know) |
| `force`   | wherever it comes up, dearer or not                                                     |

`"prefer"` is still accepted, as a deprecated alias of `force`.

What a forced unit does when it comes up empty belongs to the unit (`fallback`), not the mode: one
that searches (X-cross and the like) solves its region normally when its search finds nothing; one
that only looks algs up (OCLL + PLL, ZZ-C) throws `SettingsError`, since an alg table with no alg is
a data gap and the normal route is a step the solver does not know. An extra whose trigger does not
fire, or whose case never comes up, is never a failure.

Two `force` replacements whose regions overlap cannot both be enabled (`SettingsError`).

**Giving up.** A search that hits its depth cap, node cap or time budget produces nothing. Within a
unit that moves the race to the next strategy **tier**; in a forced unit that falls back, when
everything has given up, the region is solved the ordinary way. Depth caps are the deterministic
knob; time budgets make results machine-dependent.

```ts
// XXcross if one is found within 12 moves on the FR+FL slots; otherwise the fallbacks.
await cfop.solve(scramble, {
  replacements: { xxcross: { enabled: true, searchMaxDepth: { "xxcross-fr-fl": 12 } } },
});
```

**`lookahead`** — when choosing a step's candidate, also count the cheapest continuation `depth`
steps on. Both methods use depth 1 on a fixed scope of adjacent pairs. Depth 2+ exists and is not
worth it (see CLAUDE.md); something that genuinely needs search should be strategies instead.

---

## 4. What each method offers

### `@moishy/apb`

Steps: `block223` (six strategies, only `rouxFbDfdb` on by default) · `brPair` · `eo` · `lxs` ·
`zbll`.

| unit                    | kind        | region       | default mode | what                                  |
| ----------------------- | ----------- | ------------ | ------------ | ------------------------------------- |
| `ocllPll`               | replacement | zbll         | force        | OCLL + PLL instead of ZBLL            |
| `collEpll`              | replacement | zbll         | force        | COLL + EPLL instead of ZBLL           |
| `eoPair`                | replacement | brPair … eo  | compete      | pair and EO in one alg                |
| `eodrLs`                | replacement | eo … lxs     | compete      | EO + DR edge, then last slot          |
| `backSlotEoLxs`         | replacement | brPair … lxs | compete      | build the back slot last              |
| `oll`                   | extra       | eo … zbll    | force        | OLL + PLL, when F2L is already solved |
| `zbls`                  | extra       | eo … lxs     | force        | ZBLS, when its case applies           |
| `winterSummerVariation` | extra       | lxs … zbll   | compete      | WV/SV spliced into the last slot      |

Also exported: `apbDefinition`, and the piece groups only APB has: `AFTER_BR`, `BR_PAIR`,
`EO_EDGE_SLOTS`, `LAST_SLOT`. Its 2x2x3 and F2L regions are `steps`' `BLOCK223` and `F2L`.

### `@moishy/cfop`

Steps: `cross` · `f2l` (24 pair orders plus a greedy walk, raced) · `oll` · `pll`.

| unit                    | kind        | region    | default mode | what                                                   |
| ----------------------- | ----------- | --------- | ------------ | ------------------------------------------------------ |
| `xcross`                | replacement | cross     | force        | cross + 1 pair in one search                           |
| `xxcross`               | replacement | cross     | force        | cross + 2 pairs, falling back to X-cross, then a cross |
| `xxxcross`              | replacement | cross     | force        | cross + 3 pairs, falling back through XX and X         |
| `zbls`                  | replacement | f2l       | compete      | three pairs, then ZBLS                                 |
| `twoLookOll`            | replacement | oll       | force        | EOLL then OCLL                                         |
| `zbll`                  | extra       | oll … pll | compete      | ZBLL, when the edges are already oriented              |
| `collEpll`              | extra       | oll … pll | compete      | COLL + EPLL, same condition                            |
| `winterSummerVariation` | extra       | f2l … oll | compete      | WV/SV spliced into the last insert                     |

Measured costs for each are in `packages/cfop/README.md`.

### `@moishy/zb`

Steps: `cross` · `f2l` (three pairs, every choice and order raced) · `zbls` · `zbll`.

| unit                    | kind        | region      | default mode | what                                                   |
| ----------------------- | ----------- | ----------- | ------------ | ------------------------------------------------------ |
| `xcross`                | replacement | cross       | force        | cross + 1 pair in one search                           |
| `xxcross`               | replacement | cross       | force        | cross + 2 pairs, falling back to X-cross, then a cross |
| `ocllPll`               | replacement | zbll        | force        | OCLL + PLL instead of ZBLL                             |
| `collEpll`              | replacement | zbll        | force        | COLL + EPLL instead of ZBLL                            |
| `winterSummerVariation` | extra       | zbls … zbll | compete      | WV/SV spliced into the last insert, then PLL           |

Measured costs, and what each lookahead depth buys, are in `packages/zb/README.md`.

### `@moishy/zz`

Steps: `eoCross` · `zzF2l` (four pair inserts from `zz-f2l`, every order raced) · `zbll`.

| unit       | kind        | region       | default mode | what                                    |
| ---------- | ----------- | ------------ | ------------ | --------------------------------------- |
| `eoLine`   | replacement | eoCross      | force        | EOLine; sets F2L to blocks over `R U L` |
| `ocllPll`  | replacement | zbll         | force        | OCLL + PLL instead of ZBLL (ZZ-OP)      |
| `collEpll` | replacement | zbll         | force        | COLL + EPLL instead of ZBLL             |
| `zzC`      | replacement | zzF2l … zbll | force        | F2L-1, OCLS, PLL (ZZ-C)                 |
| `zzD`      | replacement | zzF2l … zbll | force        | F2L-1, CPLS, 2GLL (ZZ-D)                |
| `zzCT`     | replacement | zzF2l … zbll | force        | F2L-1, TSLE, TTLL (ZZ-CT)               |

The last-slot sets are authored for the front-right slot. ZZ cannot rotate another slot round to it,
because a `y` turns every `R` into a `B`, so the three pairs before them leave front-right open.
Measured costs are in `packages/zz/README.md`.

### `@moishy/roux`

Steps: `fb` · `sb` (a square then the other pair, front and back raced) · `cmll` · `lse` (phases
`lse4a`, `lse4b`, `lse4c`).

| unit                | kind        | region     | default mode | what                                             | variants                      |
| ------------------- | ----------- | ---------- | ------------ | ------------------------------------------------ | ----------------------------- |
| `eolr`              | replacement | lse        | force        | LSE as two phases: EOLR (4a and 4b in one), 4c   | —                             |
| `rouxFop`           | replacement | cmll … lse | force        | DF/DB by search, then a last layer               | `ollPll`, `twoLookOll`        |
| `zbRoux`            | replacement | cmll … lse | force        | DF/DB and edge orientation by alg, then the rest | `zbll`, `ocllPll`, `collEpll` |
| `lastLayer`         | extra       | cmll … lse | compete      | the last layer, when the blocks leave F2L done   | `ollPll`, `twoLookOll`        |
| `orientedLastLayer` | extra       | cmll … lse | compete      | the same, when the edges are oriented too        | `zbll`, `ocllPll`, `collEpll` |

Measured costs are in `packages/roux/README.md`.

---

## 5. Defining a method

A method is data:

```ts
interface MethodDefinition {
  id: string;
  label?: string;
  steps: Step[]; // the core sequence, always solved in order
  techniques?: Record<string, Technique>; // steps the method does more than one way
  replacements?: Replacement[]; // alternative routes through a range of steps
  extras?: Extra[]; // conditional alternatives
  recommendedSettings?: MethodDefaults; // same shape as SolverSettings
}

const myMethod = new Method(myDefinition);
```

The model is **Step → Strategy → Phase**:

```ts
interface Step {
  id: string;
  label?: string;
  strategies: Strategy[]; // raced on cost; the cheapest (with lookahead) wins
  technique?: Record<string, string>; // one version of a step done more than one way
}

interface Strategy {
  id: string;
  label?: string;
  phases: Phase[]; // run in order, each from where the last left off
  enabledByDefault?: boolean; // default true
  phaseChaining?: boolean; // opt out of pooling a search phase's near-optimal solutions
  tier?: number; // default 0; higher tiers run only if every lower one produced nothing
}

type Phase = SearchPhase | AlgorithmicPhase;
```

**A search phase** finds moves:

```ts
interface SearchPhase {
  kind: "search";
  id: string;
  goal: (s: CubeState) => boolean;
  moves: MoveFamily[]; // what it may turn
  heuristic?: (s: CubeState) => number; // must never overestimate (see §7)
  costModel?: MoveCostModel; // its own ranking, if not the solve's
  maxDepth?: number;
  maxNodes?: number;
  timeBudgetMs?: number;
  useAStar?: boolean;
  canFollow?;
  stateKey?;
  poolStateKey?; // search tuning; see the reference
}
```

**An algorithmic phase** recognizes a case and applies its alg:

```ts
interface AlgorithmicPhase {
  kind: "algorithmic";
  id: string;
  goal: (s: CubeState) => boolean; // checked against every candidate alg
  cases: CaseLookup; // { find(state): AlgCase | null }
  auf?: MoveFamily[]; // alignment tried before/after, e.g. ["U"]
  branchVariants?: boolean; // keep every alg as a candidate, not just the cheapest
}
```

**Replacements and Extras** cover a range of core steps with steps of their own — any number in
place of any number:

```ts
interface Replacement {
  id: string;
  label?: string;
  region: [fromStepId, toStepId]; // inclusive
  steps: Step[]; // run in order; together they solve the whole region
  mode: UnitMode; // the author's default; callers can override
  sets?: Record<string, string>; // techniques it switches; force, or compete (raced both ways)
}

// The same fields as a Replacement, plus:
interface Extra {
  trigger:
    | { kind: "boundary"; test(state, { prevMove }): boolean } // checked at the region start
    | { kind: "checkpoint"; label?: string; at?: "move" | "phase" }; // spliced into a step's alg
}
```

A checkpoint Extra fires only when a route the step raced passes through one of its cases: after any
move (`at: "move"`, the default, for Winter/Summer Variation, which takes over part of an insert),
or only between phases (`at: "phase"`, for BLE, EJLS and COLL + L5EP, which take a half-done last
slot only when one is handed over). In `compete` mode a splice must be no dearer than finishing
normally; in `force` mode it is taken whenever a case comes up, and the region is solved normally
when none does.

**Techniques** are for a step a method does more than one way, such as ZZ's F2L by pair inserts or
by blocks. Declare `techniques: { f2l: { values: ["pairs", "blocks"], default: "pairs" } }`, list
the step once per value with `techniqueSteps("f2l", "zzF2l", "ZZ F2L", { pairs, blocks })`, in the
core or in any unit, and let a Replacement `sets: { f2l: "blocks" }`. Forced, it sets it outright;
in `compete` mode the solve is run once with it off and once with it forced, and the cheaper kept.
Mark one `choosable: true` and the caller sets it in `SolverSettings.techniques` instead. A step two
techniques shape is listed per combination: pass `techniqueSteps` a list of versions already split
by the other key. Before solving, each such step is resolved to its version for the active values,
so the choice depends on the settings alone, or on that race. `method.techniques(settings)` reports
it, leaving out a competing setter. Two setters that disagree, a choice a setter contradicts,
choosing a non-choosable technique, and a step lacking a version are `SettingsError`s.

**Variants** are for a whole unit that can be done more than one way, when the ways differ in how
many steps they take: a ZBLL, or OCLL then PLL. Spread `unitVariants([{ id, label, steps }, …])`
into the Replacement or Extra; the first is the default, and the caller picks another with
`UnitOptions.variant`. They are not raced against each other. An unknown variant is a
`SettingsError`.

The choosable techniques shipped are last-slot **mirroring**: ZZ's `oclsMirror`, `cplsMirror`,
`tsleMirror`, and ZB's and CFOP's `zblsMirror`, `wvSvMirror`, each `off`, `left` or `all` (see
`mirror.ts` in `@moishy/steps`).

Nothing a method author defines is on by default except core steps and their default-enabled
strategies. By convention (DESIGN.md, not enforced), `recommendedSettings` may switch on a `compete`
unit, which cannot make a solve worse, but never a `force` one. Neither shipped method switches any
on.

`guides/adding-a-method.md` walks through building one, with CFOP as the example.

---

## 6. Cube, notation and cost

**State.** `CubeState` is cubie-level: `cp`/`co` (corners), `ep`/`eo` (edges), `cn` (centers, so
slices, wides and rotations are first-class). Functions return new states; nothing mutates.

| function                                                        | does                                           |
| --------------------------------------------------------------- | ---------------------------------------------- |
| `solvedCube()`, `SOLVED`                                        | a fresh solved state / a frozen one            |
| `applyMove(s, m)`, `applyMoves(s, ms)`, `applyAlg(s, "R U R'")` | turn                                           |
| `isSolved(s)`, `centersSolved(s)`, `statesEqual(a, b)`          | test (`isSolved` is up to whole-cube rotation) |
| `normalizeOrientation(s)`, `homingRotation(s)`                  | bring to / the rotation to the home frame      |
| `compose(s, m)`, `cloneState(s)`, `toFacelets(s)`               | utilities                                      |

**Notation** is SiGN: `R L U D F B`, slices `M E S`, wides `r l u d f b`, rotations `x y z`, with
`2` and `'`.

```ts
interface Move { family: MoveFamily; amount: 1 | 2 | 3 } // 3 = prime
parseAlg("R U R' U'"): Move[]          // throws NotationError
formatAlg(moves): string
invert(moves), mergeAdjacent(moves), stripRotations(moves)
isDouble(m), isPrime(m), parseMove, formatMove
```

**Cost.** A `MoveCostModel` prices moves; the runner ranks everything by it.

```ts
interface MoveCostModel {
  cost(move: Move, ctx: { prevMove: Move | null; index: number }): number;
  sequenceCost?(moves: Move[], prevMove: Move | null): number; // whole-segment price
}
```

- `createAlgSpeedCostModel(opts?)` — trangium's algSpeed, a finger simulation. Scores whole
  sequences (`sequenceCost`), so searches expand on its per-move MCC `cost` and the result is
  re-priced whole. Both methods use it. `algSpeed("R U R' U'")` = 4.4.
- `createDefaultMoveCostModel({ mode: "2H" | "OH", handedness? })` — MCC.
- `BLOCK_COST_MODEL` (in `@moishy/steps`) — fewest moves first, MCC as tiebreak.
- `scoreAlg(moves, model)` — price a sequence in isolation.

---

## 7. Search, regions and recognition

Mostly for method authors; `steps` wraps the common cases (`blockSearch`, `crossPairsSearch`).

**Engines** — all cost-optimal under the given model:

- `search(params)` — IDA*. `searchMany` — a pool of near-optimal solutions.
- `searchAStar(params)` — A*; better when the goal test is expensive or costs are real-valued.
  `searchAStarMany` — A* pool.
- `runPhase(phase, start, ctx?)` — run one phase as the runner would; useful in tests.

**Regions** — `PieceRegion = { corners: number[]; edges: number[] }`, slots that must hold their own
piece, oriented. Goals over a region: `regionSolved` (up to rotation), `regionSolvedStrict` (centers
home too), `regionSolvedLRHome` (Roux's L–R drift allowed), `regionSolvedAndEO`.

**Heuristics** — `regionHeuristic(corners, edges, moves, model)` builds a pruning table;
`regionHeuristicMulti(groups, moves, model)` maxes several. A heuristic **must never overestimate**,
or searches silently return non-optimal answers; maxing admissible tables is safe, summing them is
not. `regionCoordinate(region)` is the A* state key over a region (any size).

**Recognition keys** — project a state to a string; two states with the same key are the same case:
`pieceSignature(corners, edges)`, `orientationSignature`, `cornerSignature`, `eoSignature(slots)`.
`axisCanonical` is a move-ordering filter for searches with slices and wides.

---

## 8. Algorithm sets

A set stores **only algs**. Recognition, AUF and cost are derived.

```ts
import { defineAlgSet } from "@moishy/algsets";

export const eoll = defineAlgSet({
  id: "eoll",
  name: "EOLL",
  cases: [
    { id: "line", name: "Line", algs: ["F R U R' U' F'", "f U R U' R' f'"] },
    // …
  ],
});
```

`AlgSet` is itself a `CaseLookup` (exact recognition), and adds `cases`, `get(id)` and
`recognitionState(id)` — the state its first alg solves, computed by inverting it.

To recognize on less than the whole cube, wrap it:

| adapter                                       | recognizes                                       |
| --------------------------------------------- | ------------------------------------------------ |
| `regionLookup(set, signature, filter?)`       | by a custom key, up to rotation                  |
| `aufInvariantLookup(set, signature, filter?)` | the same, matching any pre- and post-AUF         |
| `regionLookupRaw(set, signature, filter?)`    | by a custom key, without normalizing orientation |

`validateAlgSet(set, opts?)` reports problems — empty algs, two cases with the same recognition key,
and, opted in, disallowed moves, AUF ambiguity, and algs that do not reach a given goal;
`assertValidAlgSet` throws on errors. Bad notation is already rejected by `defineAlgSet`.

The data is one subpath per set — `@moishy/algsets/oll`, `/pll`, `/zbll`, `/f2l`, … — 20 in all,
with case counts in the reference. F2L-family sets come per slot (`f2lFr`, …) and as `f2lBySlot`.

---

## 9. The shared steps

`@moishy/steps`, grouped by what they build. Each alg-solved builder takes its `AlgSet` as an
argument.

**Blocks** — `blockSearch(id, goal, opts)` (the general block search phase), targets `CROSS`,
`CROSS3`, `BLOCK223`, `FRONT_222`, `BACK_222`, `ROUX_FB`, `CROSS_PAIR_FRONT/BACK`; APB's 2x2x3 as
`block223Step(dfdb)` or its six strategies individually; move sets `BLOCK_MOVES`, `FB_MOVES`; the
move-count-first `BLOCK_COST_MODEL`.

**Cross with pairs** — `crossPairsSearch(slots, opts)` and
`crossPairsStrategies(1 | 2 | 3, {
fallback?, caps?, costModel?, maxDepth?, maxNodes?, timeBudgetMs? })`;
`xcrossSearch`, `xcrossStrategies`; `XCROSS_MOVES` (outer faces only).

**Roux** — `rouxFbStep`, `rouxSbStep`, `cmllStep(cmll)`, `lseStep`, `eolrStep`; `rouxDfdbStep` and
`zblseStep(zblse)`, which finish F2L from the blocks; the goals `rouxBlocksSolved`, `cmllGoal`,
`lseEdgesOriented`, `lseUlUrSolved`, `rouxF2lSolved`; the triggers `rouxF2lDone` and
`rouxF2lDoneOriented`; `ROUX_SB`, `ROUX_BLOCKS`, `SB_MOVES`, `LSE_MOVES`. All read the raw frame,
since `M` and `r` leave the centers drifted.

**ZZ** — `eoCrossStep`, `eoArrowStep`, `eoLineStep` (searches for the cross edges named plus all
twelve edges oriented, built on `eoSearch(id, region, opts)`), and `zzF2lStep(opts)`, F2L as left
and right blocks over `ZZ_F2L_MOVES` (`R U L`); `leave` stops it one pair short, leaving one of the
given slots open, for a block-built F2L-1. `EO_LINE`, `allEdgesOriented`. The orientation table they
search with is `cubing-core`'s `eoHeuristic`. The last-slot variants are `oclsStep`, `cplsStep` and
`tsleStep`, each with a goal and a signature. Then come `ttllStep` and `twoGllStep` (ZBLL filtered
by `cornersPermutedUpToAUF`). Each takes a `mirror` (`Mirror`: `off`, `left`, `all`; so does
`zblsStep`), which fixes the slots it may find open, `MIRROR_SLOTS[mirror]`. At `off` they follow
`f2lThreePairStep` with `frontRightOpen` as its `endCondition` and slots `bl`, `br`, `fl`; mirrored,
the three pairs end on `openWithin(MIRROR_SLOTS[mirror])` (`threePairsFor(mirror, ...)` builds
either for ZBLS). Off the front-right the set is mirrored: `mirroredToSlot(set, slot)` reflects a
front-right set onto another slot, `mirroredLookup` recognizes it on the slot open as the cube is
held (`heldOpenSlot`), and `adjustedToSlot(set, slot)` conjugates TTLL by the D-layer turn that
brings that slot's corner to the front-right. `cubing-core`'s `mirrorAlg(moves, signs)` does the
reflecting. `mirrorSteps(key, id, label, make)` lists a step once per `Mirror` value, for a
technique.

**F2L** — `f2lOrderedStep(slotCases, greedyCases)` is the whole step. The pieces:
`f2lSlotLookups(sets)`, `f2lLookup(sets)`, `insertOrderStrategies`, `greedyInsertStrategy`,
`insertSequenceStrategy/Phases`, `slotOrders`. Geometry: `F2L`, `F2L_SLOTS`, `F2L_SLOT`,
`slotSolved`, `openSlots`, `solvedSlotCount`, `slotAt`, `crossPlus`, `f2lGoal`, `exactProgress`.

**Last slot** — `f2lThreePairStep`, `zblsStep`, `zblsReplacement`, `zblsPhase`, `lastSlotReachable`,
`wvSvExtra`, `lastSlotSignature`, `alignSlotToFront`, `alignOpenSlotToFront`.

**Last layer** — steps `ollStep(oll)`, `pllStep(pll)`, `eollStep(eoll)`, `ocllStep(oll)`,
`collStep(coll, pll)`, `epllStep(pll)`, `zbllStep(zbll, pll)` — a multi-look last layer is several
of these in a row, as core steps or as a unit's steps; lookups `ollLookup`, `pllLookup`,
`ocllLookup`, `eollLookup`, `collLookup`, `epllLookup`; goals `edgesOriented`, `cornersOriented`,
`llOriented`, `cornersSolved`, `cornersSolvedUpToAUF`.

---

## 10. Errors

| error           | thrown when                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `NotationError` | a move string does not parse                                                                                  |
| `SettingsError` | settings conflict (overlapping `force` regions, an unknown step id), or a forced alg-table unit finds nothing |
| `AlgSetError`   | `defineAlgSet` gets a malformed definition                                                                    |

A solve that runs out of `timeBudgetMs` is not an error: it resolves with `solved: false`.

---

## Settled before 1.0

Found while writing this guide and resolved before freezing the surface; each is in the CHANGELOG.

- **Removed duplicates.** `cubing-core`'s `createBlockCostModel` (unused; `steps`'
  `BLOCK_COST_MODEL` is the block model); `steps`' `Step` type (the same as `cubing-core`'s);
  `apb`'s re-exports of `F2L`, `BLOCK223` and `PieceRegion` (they belong to `steps` and
  `cubing-core`); `CUBING_CORE_VERSION_USED` on `apb` and `cfop`.
- **`maxDepth` lives on `SolveOptions` only.** It is a how-hard-to-try knob, like the time budget.
- **`ReplacementOptions` is now `UnitOptions`**, since it configures Extras too.
- **`signal` is documented as it behaves**: only an abort before the solve starts lands.
- **Wording.** Doc comments that said "MCC" where they meant whatever cost model is in use; stale
  four-step-F2L phrasing; the lookup adapters take a `StateSignature`.

One thing deliberately kept: the four search engines (`search`, `searchMany`, `searchAStar`,
`searchAStarMany`) stay public with their overlapping parameter types. A method author does call
them, and they are the largest piece of surface 1.0 locks.
