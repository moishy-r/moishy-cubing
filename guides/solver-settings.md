# Solver Settings

Everything you can change about how a solve is produced. `solve()` takes two objects:

```ts
apb.solve(scramble, settings, options);
//                  ^^^^^^^^  ^^^^^^^ SolveOptions
//                  SolverSettings
```

`SolverSettings` shapes **what solution you get**; `SolveOptions` bounds **how much work is spent
finding it**. Both are optional, and every method ships recommended defaults for the first.

```ts
const res = await apb.solve(scramble, {
  moveCostModel, // how solutions are ranked
  colorNeutrality, // which starting orientations to race
  stepOptions, // per-step strategy selection + phase chaining
  lookahead, // peek at the next step when choosing this one
  replacements, // opt-in alternative routes spanning several steps
  extras, // opt-in insertions at a step boundary or mid-alg
}, {
  timeBudgetMs,
  signal,
  maxDepth,
});
```

---

## Move Cost Model

The objective function. `MethodSettings` falls back to the built-in two-handed MCC model, but both
shipped methods recommend `createAlgSpeedCostModel()` — trangium's algSpeed finger simulation plus
1.0 per `u` turn — and that is what `apb.solve()`, `cfop.solve()`, `zb.solve()`, `zz.solve()` and
`roux.solve()` use unless you pass another.

algSpeed scores a whole sequence at once, so searches can't expand on it: they run on the model's
per-move `searchModel` (MCC by default) and their results are re-priced by algSpeed.

```ts
import { createAlgSpeedCostModel, createDefaultMoveCostModel } from "@moishy/cubing-core";

// The previous ranking: per-move MCC throughout
await apb.solve(scramble, { moveCostModel: createDefaultMoveCostModel() });

// One-handed, left hand: MCC's OH mode (algSpeed has no one-handed mode)
await apb.solve(scramble, {
  moveCostModel: createDefaultMoveCostModel({ mode: "OH", handedness: "left" }),
});

// algSpeed with its own tuning knobs, e.g. a different u-turn premium
await apb.solve(scramble, { moveCostModel: createAlgSpeedCostModel({ uPremium: 0.5 }) });
```

MCC's `mode` is `"2H"` (default) or `"OH"`. It prices each move by base difficulty plus transition
penalties (regrips, awkward same-axis sequences). Any object with a `cost(move, context)` method
works, so you can supply your own; give it an optional `sequenceCost(moves)` to price whole
segments.

Note that some steps deliberately override this: APB's block-building phases rank by _move count_
(matching how blockbuilders think). That's a property of the method, not something you set here —
and it means an APB solve's `cost` adds move-count units for its blocks to ergonomic units for the
rest. CFOP's is one unit throughout.

## Color Neutrality

Which starting orientations to race. The winner is chosen on the **first step only** — its cost plus
the lookahead into the next step, when the method looks ahead across that boundary — and then
committed, so the cost is one extra first-step search per orientation, not a full extra solve.

```ts
await apb.solve(scramble, { colorNeutrality: "fixed" }); //  1 — the orientation given
await apb.solve(scramble, { colorNeutrality: "full" }); // 24 — every orientation
await apb.solve(scramble, { colorNeutrality: [[], parseAlg("y"), parseAlg("z2")] }); // custom
```

APB recommends **dual-CN** by default: 8 orientations — either of the two opposite colors of one
axis on the bottom, times the four choices of front face.

Widening this is usually the cheapest way to get a better first block. Measured on APB, mean 2x2x3
length: 11.2 moves fixed → 9.8 dual → 8.9 full, for `fbDfdb` — a bigger gain than switching to a
more expensive strategy. The chosen rotation comes back as `res.orientation` and is free (it models
inspection, not turning).

## Step Options

Keyed by step id. For APB: `block223`, `brPair`, `eo`, `lxs`, `zbll`.

```ts
await apb.solve(scramble, {
  stepOptions: {
    block223: {
      enabledStrategies: ["fbDfdb", "direct"], // race exactly these
      forceStrategy: "fbDfdb", // or pin one, skipping the race entirely
      phaseChaining: { enabled: true, slack: 2 },
      searchMaxDepth: { rouxFB: 12 }, // per-phase depth cap override
    },
  },
});
```

**`enabledStrategies`** overrides which of a step's registered strategies compete. Some ship
disabled by default because they're slow or rarely win — APB's `block223` registers six and enables
only `fbDfdb`:

| Strategy                               | Note                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| `fbDfdb`                               | Roux first block search + a 527-case DF/DB algorithm — the only one on by default |
| `direct`                               | one search for the whole 2x2x3; shortest blocks, ~70× the time                    |
| `cornerFirstFront` / `cornerFirstBack` | 2x2x2 first, then extend                                                          |
| `cross1Front` / `cross1Back`           | bottom line first, then two pairs                                                 |

**`forceStrategy`** pins one, skipping racing entirely — useful for demos and for comparing
strategies head to head.

**`phaseChaining`** applies to multi-phase strategies. Instead of committing the cheapest output of
phase 1 and then solving phase 2, it keeps a pool of phase-1 candidates within `slack` of optimum
and picks the pair with the best _combined_ cost. `slack` defaults to 2.

**`searchMaxDepth`** overrides a specific search phase's built-in depth cap, keyed by phase id.
Raise it to let a hard scramble through; lower it to bound an experiment. Note that a cap admitting
no solution makes the search exhaust everything reachable within it before giving up — that is
bounded by `maxNodes` (see below), not by the depth itself.

**`maxNodes`** is a per-phase ceiling on retained search states, set on the phase rather than in
`stepOptions`. It exists so an unsatisfiable depth cap cannot exhaust the heap: on exhaustion the
search reports no solution, exactly as if none existed. It defaults high enough that only a runaway
search meets it, and unlike a wall-clock budget it is deterministic, so which strategies answer does
not depend on the machine.

**`searchTimeBudgetMs`** overrides a search phase's wall-clock budget, same keying. A phase that
runs out of budget drops out of its step's race rather than failing the solve — which means the
outcome depends on how fast your machine is. Raise it when you need a slow strategy to answer
_deterministically_ rather than merely quickly:

```ts
await apb.solve(scramble, {
  stepOptions: {
    block223: { forceStrategy: "direct", searchTimeBudgetMs: { full: 120_000 } },
  },
});
```

## Lookahead

Choose this step's solution by what it leaves for the _next_ step, not just its own cost.

```ts
await apb.solve(scramble, { lookahead: { depth: 0 } }); // off
await apb.solve(scramble, { lookahead: { depth: 1 } }); // peek one step ahead, every pair
await apb.solve(scramble, {
  lookahead: {
    depth: 1,
    scope: [["block223", "brPair"], ["lxs", "zbll"]], // only these pairs
  },
});
```

This is what makes multiple algs per case pay off: when a case has several interchangeable
solutions, the runner tries each and keeps the one whose _successor_ is cheapest. APB recommends
`depth: 1` scoped to its adjacent step pairs.

Every method defaults to depth 1, and every depth from 0 up solves. What more depth buys depends on
the method: in ZB each step sets up the next so directly that depths 2 and 3 keep paying (44.5 →
43.0 → 41.0 moves), while in CFOP depth 2 was measured to cost a lot of time for nothing. Deeper
also means planning further ahead than most people do, so judge the solves, not just the count.

Scope pairs name **steps**, and a pair holds whatever covers those steps. With a replacement over
`[cross, cross]`, `["cross", "f2l"]` makes the X-cross weigh the F2L it leaves; with a forced
`ocllPll` over `[zbll, zbll]`, `["lxs", "zbll"]` makes LXS look ahead into OCLL, the route that will
actually run. A replacement's own steps pair by their own ids: `["ocll", "pll"]` makes OCLL weigh
the PLL it leaves.

Lookahead costs real time — it solves the next step once per candidate — so scope it rather than
enabling it everywhere if solves feel slow. A replacement with many candidates costs the most: an
X-cross race has one per slot, and each peeks the whole F2L.

## Replacements

An alternative route through a _range_ of steps, replacing the normal per-step solving. All are
opt-in.

```ts
await apb.solve(scramble, { replacements: { eoPair: { enabled: true, mode: "compete" } } });
```

- **`compete`** (default): solve **the whole scramble** both ways — once with the replacement off,
  once on — and keep whichever total is cheaper. It genuinely cannot make a solve worse, which is
  why it is judged on the total rather than on its own region: a replacement that wins its region
  can still leave a dearer remainder, since the runner commits greedily afterwards. The cost is a
  second solve, paid only when a compete unit is enabled.
- **`force`**: always take the replacement, even when it loses: "this is how I solve". What happens
  when it _cannot_ solve the region depends on the replacement, not on you. One that searches, such
  as CFOP's `xxcross`, solves the region normally when its search finds nothing within its caps: an
  XXcross when there is one, an ordinary cross otherwise. One that only looks algs up, such as
  `ocllPll`, throws `SettingsError`: its case table not covering the state is a data gap, and
  quietly falling back would hand you the ZBLL you excluded. (A definition can override this with
  `fallback`; ZZ-C, ZZ-D and ZZ-CT search their F2L-1 as blocks but still never fall back.)
- **`prefer`**: deprecated, the same as `force`. It used to be the falling-back kind of `force`,
  which is now the replacement's to say.

Some replacements and extras offer **variants**, whole alternative lists of steps for you to pick
from by what you know. Roux's `zbRoux` ends on ZBLL unless told otherwise:

```ts
await roux.solve(scramble, {
  replacements: { zbRoux: { enabled: true, variant: "ocllPll" } }, // or "collEpll"
});
```

One variant is used per solve; they are not raced. `unit.variants` in the method's definition lists
them, the default first, and naming one that is not there throws `SettingsError`.

A replacement's own searches take the same caps a step's do, per solve, keyed by search id. Lowering
a depth cap is the deterministic way to make a search give up sooner; in a forced replacement that
searches, giving up means falling back:

```ts
await cfop.solve(scramble, {
  replacements: { xxcross: { enabled: true, searchMaxDepth: { "xxcross-fr-fl": 12 } } },
});
```

A replacement is made of **steps**, as a method is — OCLL+PLL is two, EOPair one — and each comes
back as a segment of its own, with the replacement's id as `unitId` and its own as `stepId`. Its
steps take the same `StepOptions` a core step does, under the replacement:

```ts
await apb.solve(scramble, {
  replacements: { backSlotEoLxs: { enabled: true, stepOptions: { eoBackSlot: {/* … */} } } },
});
```

The top-level `stepOptions` is for core steps only, even where a replacement's step has the same id.

`force` replacements over overlapping regions cannot both be enabled — that throws `SettingsError`.
Enable one at a time.

APB registers `ocllPll`, `collEpll`, `eoPair`, `eodrLs`, and `backSlotEoLxs`.

## Extras

An optional insertion at a step boundary or mid-algorithm, fired only when its trigger matches —
e.g. Winter Variation, applied part-way through the last slot when the case allows.

```ts
await apb.solve(scramble, { extras: { winterSummerVariation: { enabled: true } } });
```

Same `enabled` / `mode` shape as replacements. APB registers `oll`, `zbls`, and
`winterSummerVariation`.

## Bounding the Work (`SolveOptions`)

```ts
await apb.solve(scramble, settings, {
  timeBudgetMs: 10_000,
  signal: abortController.signal,
  maxDepth: 20,
});
```

- **`timeBudgetMs`** — wall-clock budget for the whole solve. On exhaustion the solver returns
  `solved: false` with the segments it had committed, rather than throwing.
- **`signal`** — an `AbortSignal`. The solve runs synchronously in one task, so only an abort that
  happened before it started takes effect; an `abort()` issued while it runs cannot fire until it
  has finished. To stop a running solve, run it in a Worker and terminate the worker, as the demos
  do.
- **`maxDepth`** — default search-depth bound in moves, for phases that don't set their own.

A phase may also declare its own `timeBudgetMs`; when that expires the _phase_ drops out of its
step's race and the other strategies still answer, rather than the solve failing. APB's `direct`
uses this so a pathological scramble costs one strategy, not the solve.

## Recommended Defaults

Omitting a setting takes the method's recommendation, not a library-wide default. APB recommends
dual-CN plus `depth: 1` lookahead across its adjacent step pairs. Passing `{}` gets you those;
passing an explicit value overrides just that one. Read them programmatically:

```ts
import { apbDefinition } from "@moishy/apb";
apbDefinition.recommendedSettings;
```
