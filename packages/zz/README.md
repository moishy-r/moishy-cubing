# @moishy/zz

A solver for the **ZZ** method — EOCross, ZZ F2L, ZBLL — producing human-executable solutions ranked
by turning ergonomics.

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
you solve rather than offering a route to race. The two last-layer ones share a region; enable one
at a time.

| option     | replaces           | with                                       |
| ---------- | ------------------ | ------------------------------------------ |
| `eoLine`   | `[eoCross, zzF2l]` | EOLine (DF, DB and EO), then F2L as blocks |
| `ocllPll`  | `[zbll]`           | OCLL + PLL (ZZ-OP)                         |
| `collEpll` | `[zbll]`           | COLL + EPLL                                |

`eoLine` covers F2L too, because F2L after a line is block building rather than pair inserts: a left
and a right block, each its cross edge, a 1x2x2 square and the other pair, searched over `R U L`
with the side and square order raced. These are cost-optimal searches, so that F2L is shorter and
less human than a person's.

## Speed

Measured on 40 random scrambles at lookahead 1, all solved. The first solve in a process also builds
the pruning tables, about 0.3 s; the times below are after that.

| route      | moves | cost  | s/solve (mean) | slowest | first step | F2L   | last layer |
| ---------- | ----- | ----- | -------------- | ------- | ---------- | ----- | ---------- |
| **ZZ-A**   | 40.90 | 53.10 | 0.034          | 0.042   | 7.55       | 22.65 | 12.50      |
| `eoLine`   | 40.40 | 55.03 | 0.156          | 0.276   | 6.35       | 21.98 | 12.57      |
| `ocllPll`  | 44.65 | 57.54 | 0.036          | 0.044   | 7.55       | 23.52 | 14.96      |
| `collEpll` | 42.90 | 56.67 | 0.035          | 0.043   | 7.55       | 23.32 | 13.45      |

## Not yet

- **ZZ-C, ZZ-D and ZZ-CT** (`[zzF2l, zbll]` replaced by F2L-1 + OCLS + PLL, F2L-1 + CPLS + 2GLL, and
  F2L minus the last edge + TSLE + TTLL). They wait on the OCLS, CPLS, TSLE and TTLL algsets.
- **Extras.** None yet; they will be shared with CFOP where they apply to both.

This package follows semver.
