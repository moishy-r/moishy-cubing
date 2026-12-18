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
- **`zzF2l`** — F2L with `R U L` only, which never flips an edge, so the orientation from the first
  step survives to the last layer. Built as two blocks, left and right, each its cross edge, a 1x2x2
  square and the remaining pair; the step races which side goes first and which pair each side
  starts with. After an EOCross the edges are already in, so each square is a plain pair insert.
- **`zbll`** — the whole last layer in one alg. The edges are always oriented by now, so it always
  applies.

No rotations: a `y` would move the orientation axis. Colour neutrality picks the orientation once,
up front, exactly as in the other methods (either bottom colour, four fronts).

The package is configuration only. Every step is assembled in [`@moishy/steps`](../steps), and the
cost model is trangium's algSpeed, as in [`@moishy/cfop`](../cfop) and [`@moishy/zb`](../zb).

## Options

All off by default; enable them through `settings.replacements`. Every one is `force`: each says how
you solve rather than offering a route to race. Enable one per row at a time.

| option     | replaces           | with                                |
| ---------- | ------------------ | ----------------------------------- |
| `eoLine`   | `[eoCross, zzF2l]` | EOLine (DF, DB and EO), then F2L    |
| `eoArrow`  | `[eoCross, zzF2l]` | EOArrow (line + DL or DR), then F2L |
| `ocllPll`  | `[zbll]`           | OCLL + PLL (ZZ-OP)                  |
| `collEpll` | `[zbll]`           | COLL + EPLL                         |

The first-step options cover F2L too, since F2L has more to build after a line or an arrow. It is
the same `zzF2l` step: it places whatever cross edge is missing with that side's first square.

Measured on 40 random scrambles at lookahead 1, all solved:

| route      | moves | cost  | s/solve | first step | F2L   | last layer |
| ---------- | ----- | ----- | ------- | ---------- | ----- | ---------- |
| **ZZ-A**   | 44.55 | 59.86 | 0.18    | 7.50       | 23.27 | 14.15      |
| `eoLine`   | 40.40 | 55.03 | 0.16    | 6.35       | 21.98 | 12.57      |
| `eoArrow`  | 41.30 | 56.16 | 0.26    | 7.03       | 21.70 | 13.22      |
| `ocllPll`  | 48.42 | 64.95 | 0.18    | 7.50       | 23.82 | 17.95      |
| `collEpll` | 47.05 | 65.69 | 0.18    | 7.50       | 24.50 | 16.47      |

F2L comes out shorter after a line than after a whole cross. The block searches are cost-optimal per
block, and with DL and DR still free they have more room. These are optimal searches, not a person's
plan, so F2L in particular is shorter than a human ZZ F2L.

## Not yet

- **An EO-preserving F2L algset.** F2L is searched for now. The set will come in as data, and the
  step will race its inserts against the searches.
- **ZZ-C, ZZ-D and ZZ-CT** (`[zzF2l, zbll]` replaced by F2L-1 + OCLS + PLL, F2L-1 + CPLS + 2GLL, and
  F2L minus the last edge + TSLE + TTLL). They wait on the OCLS, CPLS, TSLE and TTLL algsets.
- **Extras.** None yet; they will be shared with CFOP where they apply to both.

This package follows semver.
