# @moishy/roux

A solver for the **Roux** method — first block, second block, CMLL, last six edges, with EOLR,
RouxFOP and ZBRoux as options — producing human-executable solutions ranked by turning ergonomics.

```sh
deno add jsr:@moishy/roux    # Deno
npm  install @moishy/roux    # Node
```

```ts
import { roux } from "@moishy/roux";

const res = await roux.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
res.solutionString;
for (const seg of res.segments) console.log(seg.unitId, seg.stepId, seg.strategyId, seg.cost);
```

## What it does

Four core steps:

- **`fb`** — the first block, on the left: DL and the two left pairs. One search over
  `U D F B R r M`.
- **`sb`** — the second block, over `R r M U`. A 1x2x2 square and then the other pair, with the
  front and back squares raced. A third strategy, `whole`, searches the block in one go; it is off
  by default, being less like what a person sees.
- **`cmll`** — the last-layer corners in one alg, the edges ignored. The U turn they may still need
  is left to the last step.
- **`lse`** — the last six edges, in three phases: `lse4a` orients them, `lse4b` places UL and UR,
  `lse4c` finishes the M slice, and the solve.

LSE's phases are searches over `M U`, weighed together: a dozen ways to do 4a are each carried
through 4b and 4c, and the cheapest whole wins. `stepOptions.lse.phaseChaining: { enabled: false }`
does the shortest of each in turn instead. The U/F/D/B centers may be off by `M` turns from the
first block until the last step. No step rotates the cube to fix them. Colour neutrality picks the
orientation once, up front: either bottom colour, four fronts.

The package is configuration only. Every step is assembled in [`@moishy/steps`](../steps), and the
cost model is trangium's algSpeed, as in the other methods.

## Options

All off by default; enable them through `settings.replacements`. Each defaults to `force`, since it
says what you know, and takes `compete` as well.

| option    | replaces      | with                                          | variants (first is the default) |
| --------- | ------------- | --------------------------------------------- | ------------------------------- |
| `eolr`    | `lse`         | LSE as EOLR (4a and 4b in one), then 4c       |                                 |
| `rouxFop` | `[cmll, lse]` | DF and DB by search, then the last layer      | `ollPll`, `twoLookOll`          |
| `zbRoux`  | `[cmll, lse]` | ZBLSE: DF, DB and edge orientation by one alg | `zbll`, `ocllPll`, `collEpll`   |

```ts
await roux.solve(scramble, {
  replacements: { zbRoux: { enabled: true, variant: "ocllPll" } },
});
```

`rouxFop` and `zbRoux` cover the same steps, and `eolr` one of them, so force one at a time; two
forced options that overlap are a `SettingsError`.

**EOLR is a search, not an algset.** It has 3,840 cases before mirrors, and what matters is the
choice among each one's near-equal solutions: a small change to the `M` and `U` turns leaves a
different 4c. The step weighs a dozen of them against the 4c each leaves.

**ZBLSE** is an algset, [`@moishy/algsets/zblse`](../algsets/src/zblse/index.ts). Its algs start
with the centers home, so when they are not the step puts an `M` turn first.

## Extras

Opt-in through `settings.extras`, both `compete`. When the second block happens to leave DF, DB and
the centers solved, F2L is done, and these take the last layer from there:

- **`lastLayer`**: OLL + PLL (`ollPll`), or `twoLookOll`.
- **`orientedLastLayer`**: also needs the last-layer edges oriented. ZBLL (`zbll`), `ocllPll` or
  `collEpll`.

They are rare: about 1 solve in 480, and 1 in 3,840. `rouxFop` and `zbRoux` in `compete` mode find
the same cases, since finishing F2L then costs no moves.

## Measured

40 random scrambles, all solved. Lookahead 1 is the default; at 0 each step is solved on its own.

| route                  | moves / cost (lookahead 1) | moves / cost (lookahead 0) |
| ---------------------- | -------------------------- | -------------------------- |
| **Roux**               | 37.08 / 46.08              | 41.42 / 54.03              |
| `eolr`                 | 35.65 / 44.29              | 40.00 / 51.77              |
| `rouxFop`              | 41.45 / 49.22              | 48.02 / 61.97              |
| `rouxFop` `twoLookOll` | 43.77 / 51.91              |                            |
| `zbRoux`               | 37.00 / 47.77              | 42.58 / 57.53              |
| `zbRoux` `ocllPll`     | 42.80 / 53.80              |                            |
| `zbRoux` `collEpll`    | 40.42 / 53.42              |                            |

A default solve takes about 0.12 s, nearly all of it weighing second blocks for a dozen first blocks
in each of eight orientations; at lookahead 0 it takes about 0.01 s. The first solve also builds the
pruning tables.

**Lookahead makes these shorter than a person's solves.** At 1 the second block falls from 12.7
moves to 7.5, because the first block is chosen for it. At 2 the second block is chosen for its
CMLL, which is then usually a skip (2.2 moves on average), at 32.60 moves and about 1.3 s a solve.
Lookahead 0 is the closest to solving one step at a time.

This package follows semver.
