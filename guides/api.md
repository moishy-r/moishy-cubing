# The API, end to end

How the five packages fit together, what you call to solve a cube, what you configure, and what you
build a method from. Every signature here is current as of the versions listed in
[the reference](./api-reference.md). The reference is generated from the code (`deno task api-doc`)
and lists every exported symbol with its full doc comment; this page is the map.

The last section, [Before 1.0](#before-10-what-to-decide), lists what I would still look at before
freezing it.

## Contents

1. [The packages](#1-the-packages)
2. [Solving](#2-solving)
3. [Settings](#3-settings)
4. [What APB and CFOP offer](#4-what-apb-and-cfop-offer)
5. [Defining a method](#5-defining-a-method)
6. [Cube, notation and cost](#6-cube-notation-and-cost)
7. [Search, regions and recognition](#7-search-regions-and-recognition)
8. [Algorithm sets](#8-algorithm-sets)
9. [The shared steps](#9-the-shared-steps)
10. [Errors](#10-errors)
11. [Before 1.0: what to decide](#before-10-what-to-decide)

---

## 1. The packages

```
@moishy/cubing-core  →  @moishy/algsets  →  @moishy/steps  →  @moishy/apb
                                                          ↘  @moishy/cfop
```

| package               | what it is                                                                                                                                                               | exports |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| `@moishy/cubing-core` | Cube state, notation, cost models, the search engines, and the runner that turns a method definition into a solve. Knows nothing about any method.                       | 99      |
| `@moishy/algsets`     | Algorithm case data (19 sets, one subpath each), `defineAlgSet`, validation, and the adapters that turn a set into a recognizer.                                         | 19      |
| `@moishy/steps`       | Reusable steps built from the two above: block searches (cross, X/XX/XXX-cross, 2x2x3), F2L, last slot, last layer. Takes case data as arguments; imports no set itself. | 85      |
| `@moishy/apb`         | The APB method, as configuration.                                                                                                                                        | 11      |
| `@moishy/cfop`        | The CFOP method, as configuration.                                                                                                                                       | 4       |

Someone who only wants solutions needs `apb` or `cfop`, and occasionally a type from `cubing-core`.
Someone building a method needs all of `cubing-core`'s composition types, `steps` for the pieces,
and `algsets` for the data.

---

## 2. Solving

```ts
import { cfop } from "@moishy/cfop";

const res = await cfop.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
res.solutionString; // the moves, as a string
res.segments; // what each step did
```

`apb` and `cfop` are both instances of `Method`:

```ts
class Method {
  constructor(definition: MethodDefinition);
  readonly definition: MethodDefinition;
  solve(scramble: string, settings?: SolverSettings, opts?: SolveOptions): Promise<SolveResult>;
}
```

- **`settings`** — what to solve with: cost model, colour neutrality, which strategies and options
  are on. See [§3](#3-settings).
- **`opts`** — how long to try: `{ signal?, timeBudgetMs?, maxDepth? }`. When `timeBudgetMs` runs
  out the promise _resolves_ with whatever was solved so far and `solved: false`; an abort through
  `signal` _rejects_. (See [Before 1.0](#before-10-what-to-decide) on when `signal` can actually
  land.)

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
  unitId: string; // step, replacement or extra id: "cross", "xxcross", "zbll", …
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
Both shipped methods price everything in trangium's algSpeed (lower is faster to execute).

---

## 3. Settings

```ts
interface SolverSettings {
  moveCostModel?: MoveCostModel;
  colorNeutrality?: "fixed" | "full" | Move[][];
  stepOptions?: Record<stepId, StepOptions>;
  replacements?: Record<replacementId, ReplacementOptions>;
  extras?: Record<extraId, ReplacementOptions>;
  lookahead?: { depth: number; scope?: [fromId, toId][] };
  maxDepth?: number;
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
interface ReplacementOptions {
  enabled?: boolean; // default false, always
  mode?: "compete" | "force" | "prefer"; // overrides the unit's own default
  searchMaxDepth?: Record<phaseId, number>; // caps for the unit's own searches
  searchTimeBudgetMs?: Record<phaseId, number>;
}
```

The three modes (`UnitMode`):

| mode      | when it is used                                                      | if it produces nothing                     |
| --------- | -------------------------------------------------------------------- | ------------------------------------------ |
| `compete` | only if the **whole solve** comes out cheaper (solves twice to know) | the region is solved normally              |
| `force`   | every solve                                                          | `SettingsError` — you said it must be used |
| `prefer`  | every solve where it finds a solution                                | the region is solved normally              |

Two `force`/`prefer` replacements whose regions overlap cannot both be enabled (`SettingsError`).

**Giving up.** A search that hits its depth cap, node cap or time budget produces nothing. Within a
unit that moves the race to the next strategy **tier**; in `prefer` mode, when everything has given
up, the region is solved the ordinary way. Depth caps are the deterministic knob; time budgets make
results machine-dependent.

```ts
// XXcross if one is found within 12 moves on the FR+FL slots; otherwise the fallbacks.
await cfop.solve(scramble, {
  replacements: { xxcross: { enabled: true, searchMaxDepth: { "xxcross-fr-fl": 12 } } },
});
```

**`lookahead`** — when choosing a step's candidate, also count the cheapest continuation `depth`
steps on. Both methods use depth 1 on a fixed scope of adjacent pairs. Depth 2+ exists and is not
worth it (see CLAUDE.md); something that genuinely needs search should be strategies instead.

**`maxDepth`** — default search depth for phases that set none. (Also on `SolveOptions`; see
[Before 1.0](#before-10-what-to-decide).)

---

## 4. What APB and CFOP offer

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
| `winterSummerVariation` | extra       | lxs … zbll   | force        | WV/SV spliced into the last slot      |

Also exported: `apbDefinition`, and its piece groups `AFTER_BR`, `BLOCK223`, `BR_PAIR`,
`EO_EDGE_SLOTS`, `F2L`, `LAST_SLOT`.

### `@moishy/cfop`

Steps: `cross` · `f2l` (24 pair orders plus a greedy walk, raced) · `oll` · `pll`.

| unit                    | kind        | region    | default mode | what                                                   |
| ----------------------- | ----------- | --------- | ------------ | ------------------------------------------------------ |
| `xcross`                | replacement | cross     | prefer       | cross + 1 pair in one search                           |
| `xxcross`               | replacement | cross     | prefer       | cross + 2 pairs, falling back to X-cross, then a cross |
| `xxxcross`              | replacement | cross     | prefer       | cross + 3 pairs, falling back through XX and X         |
| `f2lPseudo`             | replacement | f2l       | compete      | pseudo-slotting (wired, never wins)                    |
| `zbls`                  | replacement | f2l       | compete      | three pairs, then ZBLS                                 |
| `twoLookOll`            | replacement | oll       | force        | EOLL then OCLL                                         |
| `zbll`                  | extra       | oll … pll | compete      | ZBLL, when the edges are already oriented              |
| `collEpll`              | extra       | oll … pll | compete      | COLL + EPLL, same condition                            |
| `winterSummerVariation` | extra       | f2l … oll | compete      | WV/SV spliced into the last insert                     |

Measured costs for each are in `packages/cfop/README.md`.

---

## 5. Defining a method

A method is data:

```ts
interface MethodDefinition {
  id: string;
  label?: string;
  steps: Step[]; // the core sequence, always solved in order
  replacements?: Replacement[]; // alternative routes through a range of steps
  extras?: Extra[]; // conditional alternatives
  recommendedSettings?: MethodDefaults; // same shape as SolverSettings, minus maxDepth
}

const myMethod = new Method(myDefinition);
```

The model is **Step → Strategy → Phase**:

```ts
interface Step {
  id: string;
  label?: string;
  strategies: Strategy[]; // raced on cost; the cheapest (with lookahead) wins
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

**Replacements and Extras** cover a range of core steps with different strategies:

```ts
interface Replacement {
  id: string;
  label?: string;
  region: [fromStepId, toStepId]; // inclusive
  strategies: Strategy[]; // each solves the whole region
  mode: UnitMode; // the author's default; callers can override
}

// The same fields as a Replacement, plus:
interface Extra {
  trigger:
    | { kind: "boundary"; test(state, { prevMove }): boolean } // checked at the region start
    | { kind: "checkpoint"; label?: string }; // spliced part-way through an alg
}
```

Nothing a method author defines is on by default except core steps and their default-enabled
strategies. By convention (DESIGN.md, not enforced), `recommendedSettings` may switch on a `compete`
unit, which cannot make a solve worse, but never a `force` or `prefer` one. Neither shipped method
switches any on.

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
- `createBlockCostModel()` — fewest moves first, MCC as tiebreak.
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
home too), `regionSolvedLRHome` (Roux's L–R drift allowed), `regionSolvedUpToD` (pseudo-slotting),
`regionSolvedAndEO`.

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

The data is one subpath per set — `@moishy/algsets/oll`, `/pll`, `/zbll`, `/f2l`, … — 19 in all,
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

**F2L** — `f2lOrderedStep(slotCases, greedyCases)` is the whole step. The pieces:
`f2lSlotLookups(sets)`, `f2lLookup(sets)`, `insertOrderStrategies`, `greedyInsertStrategy`,
`insertSequenceStrategy/Phases`, `insertSetupPhase`, `slotOrders`. Geometry: `F2L`, `F2L_SLOTS`,
`F2L_SLOT`, `slotSolved`, `openSlots`, `solvedSlotCount`, `slotAt`, `crossPlus`, `f2lGoal`.
Pseudo-slotting: `f2lPseudoReplacement`, `pseudoProgress`, `dCorrectionPhase`.

**Last slot** — `zblsReplacement`, `zblsPhase`, `wvSvExtra`, `lastSlotSignature`,
`alignSlotToFront`, `alignOpenSlotToFront`.

**Last layer** — steps `ollStep(oll)`, `pllStep(pll)`; strategies `twoLookOllStrategy`,
`ocllPllStrategy`, `collEpllStrategy`, `ollPllStrategy`, `zbllStrategy`; lookups `ollLookup`,
`pllLookup`, `ocllLookup`, `eollLookup`, `collLookup`, `epllLookup`; goals `edgesOriented`,
`cornersOriented`, `llOriented`, `cornersSolved`, `cornersSolvedUpToAUF`.

---

## 10. Errors

| error           | thrown when                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `NotationError` | a move string does not parse                                                                                  |
| `SettingsError` | settings conflict (overlapping `force`/`prefer` regions, an unknown step id), or a `force` unit finds nothing |
| `AlgSetError`   | `defineAlgSet` gets a malformed definition                                                                    |

A solve that runs out of `timeBudgetMs` is not an error: it resolves with `solved: false`.

---

## Before 1.0: what to decide

Things I found while writing this that a 1.0 would freeze. None is a bug in what the solver returns;
each is about the surface. My recommendation first, in bold.

1. **`signal` cannot interrupt a solve once it has started.** `solve()` returns a promise, but the
   work runs synchronously in one task, so an `abort()` issued mid-solve only lands after it has
   finished. It works if the signal is already aborted, and `timeBudgetMs` works throughout (it
   reads the clock). The demos cancel by terminating their Web Worker. **Say so in the docs and keep
   the option**, or yield to the event loop between steps so an abort can land between them.
2. **Two block cost models.** `cubing-core`'s `createBlockCostModel()` and `steps`'
   `BLOCK_COST_MODEL` do the same job differently, and only the second is used by anything. **Drop
   the core one**, or make `BLOCK_COST_MODEL` an instance of it.
3. **`steps` exports a type named `Step`** that is just `MethodDefinition["steps"][number]` — the
   same thing as `cubing-core`'s `Step`. Importing both is a name clash for nothing. **Remove it.**
4. **APB re-exports things it does not own.** `F2L` (identical to `steps`' `F2L`), `BLOCK223`
   (`steps`'), and the `PieceRegion` type (`cubing-core`'s). **Keep APB's own groups (`AFTER_BR`,
   `BR_PAIR`, `EO_EDGE_SLOTS`, `LAST_SLOT`) and drop the three duplicates.**
5. **`CUBING_CORE_VERSION_USED`** on `apb` and `cfop` is a build detail on the public surface.
   **Drop it**; `VERSION` stays.
6. **`maxDepth` is in two places**: `SolverSettings.maxDepth` and `SolveOptions.maxDepth` (options
   win). **Keep it in `SolveOptions` only** — it is a "how hard to try" knob, like the time budget.
7. **`ReplacementOptions` also configures Extras.** **Rename to `UnitOptions`** (keeping the old
   name as a deprecated alias is pointless before 1.0).
8. **"MCC" in doc comments that now mean "cost".** `runPhase` "cheapest by MCC", the core module doc
   ("a pluggable ergonomic cost model (MCC)"), and the module doc's list of unexported plumbing
   still names `homingRotation`, which _is_ exported. Wording only; **fix in the same pass**.
9. **Stale wording from the four-step F2L.** `f2lGoal` says "goal for the Nth F2L step" and
   `zblsReplacement` says "over a method's F2L steps"; there is one F2L step now. Wording only.
10. **The search engines are four public functions** (`search`, `searchMany`, `searchAStar`,
    `searchAStarMany`) with overlapping parameter types. Freezing them is a real commitment. **Keep
    them** — a method author does call them — but it is the largest surface here a 1.0 would lock.
11. **Signature functions are typed two ways**: `regionLookup` takes `(s: CubeState) => string`,
    `algsets` also exports the same thing as `StateSignature`. **Use `StateSignature` in the
    signatures**, cosmetic.

Items 2–7 are breaking changes, which is the argument for doing them now rather than after 1.0.
