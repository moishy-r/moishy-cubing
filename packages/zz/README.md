# @moishy/zz

A solver for the **ZZ** method — EOCross, ZZ F2L, ZBLL, with the ZZ-C, ZZ-D, ZZ-CT and ZZ-OP
variants — producing human-executable solutions ranked by turning ergonomics.

```sh
deno add jsr:@moishy/zz    # Deno
npm  install @moishy/zz    # Node
```

```ts
import { zz } from "@moishy/zz";

const res = await zz.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
res.solutionString;
for (const seg of res.segments) console.log(seg.unitId, seg.stepId, seg.strategyId, seg.cost);
```

## What it does

Three core steps, which make ZZ-A:

- **`eoCross`** — the cross, with all twelve edges oriented (relative to F/B: none needs an F or B
  quarter turn to get home). A search over the six outer faces.
- **`zzF2l`** — the four pairs, each one alg from
  [`@moishy/algsets/zz-f2l`](../algsets/src/zz-f2l/index.ts). Every alg keeps edge orientation, so
  the orientation from the first step survives to the last layer. The set has an alg for every place
  a pair can be in every slot, so there is no search behind it. Every pair order is raced on real
  cost, plus a greedy any-order walk, as in CFOP.
- **`zbll`** — the whole last layer in one alg. The edges are always oriented by now, so it always
  applies.

No rotations: a `y` would move the orientation axis. Colour neutrality picks the orientation once,
up front, exactly as in the other methods (either bottom colour, four fronts).

The package is configuration only. Every step is assembled in [`@moishy/steps`](../steps), and the
cost model is trangium's algSpeed, as in [`@moishy/cfop`](../cfop) and [`@moishy/zb`](../zb).

## Options

All off by default; enable them through `settings.replacements`. Every one is `force`: each says how
you solve rather than offering a route to race. Regions overlap, and enabling two force options that
overlap is a `SettingsError`: pick at most one last-layer option, or one last-slot option, and the
last-slot options also exclude `eoLine`.

| option     | replaces           | with                                       |
| ---------- | ------------------ | ------------------------------------------ |
| `eoLine`   | `[eoCross, zzF2l]` | EOLine (DF, DB and EO), then F2L as blocks |
| `ocllPll`  | `[zbll]`           | OCLL + PLL (ZZ-OP)                         |
| `collEpll` | `[zbll]`           | COLL + EPLL                                |
| `zzC`      | `[zzF2l, zbll]`    | F2L-1, OCLS, PLL (ZZ-C)                    |
| `zzD`      | `[zzF2l, zbll]`    | F2L-1, CPLS, 2GLL (ZZ-D)                   |
| `zzCT`     | `[zzF2l, zbll]`    | F2L-1, TSLE, TTLL (ZZ-CT)                  |

`eoLine` covers F2L too, because F2L after a line is block building rather than pair inserts: a left
and a right block, each its cross edge, a 1x2x2 square and the other pair, searched over `R U L`
with the side and square order raced. These are cost-optimal searches, so that F2L is shorter and
less human than a person's.

The last-slot options insert three pairs, then run one alg for the last slot, then a smaller last
layer:

- **ZZ-C**: OCLS inserts the pair and orients the corners. PLL follows.
- **ZZ-D**: CPLS inserts the pair and permutes the corners. 2GLL follows, which is the 84 ZBLLs with
  the corners already permuted.
- **ZZ-CT**: TSLE inserts the edge, leaving the slot's corner anywhere, and orients every corner.
  TTLL then solves the last layer and that corner together.

All three sets are authored for the front-right slot, and ZZ cannot rotate another slot round to it:
after a `y`, every `R` would be a `B` and flip edges. So the three pairs always leave front-right
open. Each set covers every state its step can meet. `@moishy/steps`' `zz-last-slot_test.ts` runs
each step over its whole state space. The states with nothing left to insert fall through to OCLL,
to a corner-permuting PLL, or to PLL, as the sources do.

## Speed

Measured on 40 random scrambles at lookahead 1, all solved. The first solve in a process also builds
the pruning tables, about 0.3 s; the times below are after that.

| route      | moves | cost  | s/solve (mean) | slowest |
| ---------- | ----- | ----- | -------------- | ------- |
| **ZZ-A**   | 41.63 | 53.96 | 0.035          | 0.052   |
| `eoLine`   | 41.83 | 56.94 | 0.183          | 0.338   |
| `ocllPll`  | 44.38 | 57.88 | 0.036          | 0.054   |
| `collEpll` | 43.45 | 57.28 | 0.036          | 0.052   |
| `zzC`      | 47.02 | 60.42 | 0.036          | 0.047   |
| `zzD`      | 44.08 | 57.10 | 0.039          | 0.049   |
| `zzCT`     | 45.15 | 58.90 | 0.029          | 0.040   |

## Not yet

- **Extras.** None yet; they will be shared with CFOP where they apply to both.
- **EOLine with a last-slot option.** The regions overlap, so the two cannot be combined yet. That
  needs a block-building F2L-1 that leaves the front-right slot open.

This package follows semver.
