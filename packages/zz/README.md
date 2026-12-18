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
you solve rather than offering a route to race. Enable at most one last-layer option and at most one
last-slot option; two force options with overlapping regions are a `SettingsError`. `eoLine`
combines with either.

| option     | replaces        | with                                       |
| ---------- | --------------- | ------------------------------------------ |
| `eoLine`   | `[eoCross]`     | EOLine (DF, DB and EO); F2L becomes blocks |
| `ocllPll`  | `[zbll]`        | OCLL + PLL (ZZ-OP)                         |
| `collEpll` | `[zbll]`        | COLL + EPLL                                |
| `zzC`      | `[zzF2l, zbll]` | F2L-1, OCLS, PLL (ZZ-C)                    |
| `zzD`      | `[zzF2l, zbll]` | F2L-1, CPLS, 2GLL (ZZ-D)                   |
| `zzCT`     | `[zzF2l, zbll]` | F2L-1, TSLE, TTLL (ZZ-CT)                  |

F2L is done one of two ways, the `f2l` technique: pair inserts after an EOCross, or block building
after an EOLine. `eoLine` sets it to blocks, and every F2L step follows: the core one, or a
last-slot option's F2L-1. Block building means a left and a right block, each its cross edge, a
1x2x2 square and the other pair, searched over `R U L` with the side and square order raced. In an
F2L-1 the right block stops at its back pair and leaves front-right open. The settings alone decide
this: an EOLine that happens to solve the whole cross is still followed by blocks. These are
cost-optimal searches, so that F2L is shorter and less human than a person's.
`zz.techniques(settings)` reports which technique is in effect.

The last-slot options insert three pairs, then run one alg for the last slot, then a smaller last
layer:

- **ZZ-C**: OCLS inserts the pair and orients the corners. PLL follows.
- **ZZ-D**: CPLS inserts the pair and permutes the corners. 2GLL follows, which is the 84 ZBLLs with
  the corners already permuted.
- **ZZ-CT**: TSLE inserts the edge, leaving the slot's corner anywhere, and orients every corner.
  TTLL then solves the last layer and that corner together.

All three sets are authored for the front-right slot, and ZZ cannot rotate another slot round to it:
after a `y`, every `R` would be a `B` and flip edges. So for ZZ-C and ZZ-D the three pairs leave
front-right open. ZZ-CT takes the last slot wherever it is. A mirror keeps edge orientation where a
`y` does not, so TSLE is the front-right alg reflected onto the open slot: left-right for
front-left, front-back for back-right, both (a `y2`) for back-left. Then only that slot's corner is
out, and a D-layer turn brings its slot to the front-right for TTLL, undone after it: back-left is
`D2 <ttll> D2`. Over the 40 solves below the last slot was front-right 13 times, and another slot
27. Each set covers every state its step can meet. `@moishy/steps`' `zz-last-slot_test.ts` runs each
step over its whole state space. The states with nothing left to insert fall through to OCLL, to a
corner-permuting PLL, or to PLL, as the sources do.

## Speed

Measured on 40 random scrambles, all solved. The first solve in a process also builds the pruning
tables, about 0.3 s; the times below are after that, at lookahead 1.

| route           | moves (lookahead 1) | cost  | s/solve (mean) | slowest | moves (lookahead 0) |
| --------------- | ------------------- | ----- | -------------- | ------- | ------------------- |
| **ZZ-A**        | 41.63               | 53.96 | 0.035          | 0.052   | 45.05               |
| `eoLine`        | 42.23               | 58.26 | 0.188          | 0.347   | 45.80               |
| `ocllPll`       | 44.38               | 57.88 | 0.036          | 0.054   | 51.85               |
| `collEpll`      | 43.45               | 57.28 | 0.036          | 0.052   | 49.33               |
| `zzC`           | 47.02               | 60.42 | 0.036          | 0.047   | 49.55               |
| `zzD`           | 44.08               | 57.10 | 0.039          | 0.049   | 49.92               |
| `zzCT`          | 45.50               | 59.62 | 0.043          | 0.060   | 49.23               |
| `eoLine`+`zzC`  | 44.58               | 59.90 | 0.027          | 0.042   | 49.70               |
| `eoLine`+`zzD`  | 43.48               | 58.81 | 0.028          | 0.040   | 48.60               |
| `eoLine`+`zzCT` | 44.88               | 59.51 | 0.114          | 0.218   | 48.73               |

**At lookahead 1 the comparison flatters the last-layer options.** From F2L, a replacement counts as
one level, so at depth 1 F2L looks ahead to both OCLL and PLL (or COLL and EPLL). Among its couple
of dozen candidates it finds PLL skips: `ocllPll` skipped PLL on 13 of 40 solves, where a skip
happens about 1 in 72 by chance. ZZ-C's three pairs are inside their own unit, so they see OCLS and
not PLL. At lookahead 0 nothing hunts for skips, and ZZ-C beats ZZ-OP by 2.3 moves, as theory says
it should. At depth 2 ZZ-C hunts too, skipping PLL on 19 of 40, and the two tie.

**Any-slot ZZ-CT is a little worse at lookahead 1.** Inside a unit each step is a level, so at depth
1 the three pairs see TSLE but not the D-layer turns that TTLL adds when the slot is not
front-right. Front-right-only ZZ-CT measured 45.15 moves at depth 1, against 45.50 for any slot. At
depth 0 any slot wins (49.23 against 49.60), and at depth 2, which sees TTLL, by more (43.00 against
43.90).

## Not yet

- **Extras.** None yet; they will be shared with CFOP where they apply to both.

This package follows semver.
