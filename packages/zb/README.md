# @moishy/zb

A solver for the **ZB** method — cross, three F2L pairs, ZBLS, ZBLL — producing human-executable
solutions ranked by turning ergonomics.

```sh
deno add jsr:@moishy/zb    # Deno
npm  install @moishy/zb    # Node
```

```ts
import { zb } from "@moishy/zb";

const res = await zb.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
res.solutionString;
for (const seg of res.segments) console.log(seg.unitId, seg.strategyId, seg.cost);
```

## What it does

Four core steps:

- **`cross`** — the four D-layer edges, by search.
- **`f2l`** (F2L-1) — three pairs. Every choice of three and every order is raced on real cost, plus
  a greedy any-order walk. It always leaves a slot ZBLS can take (see mirroring below).
- **`zbls`** — the last pair, with an alg that also orients the last-layer edges. If the fourth pair
  went in by itself, the edges are oriented with EOLL instead.
- **`zbll`** — the whole last layer in one alg.

ZBLS is authored for the front-right slot. Its **mirroring**, the choosable technique `zblsMirror`,
says how another slot is taken: `off` (the default) turns it to the front-right with a `y`, so
back-left is never left open; `left` mirrors the alg onto the front-left instead, and `all` onto any
slot, with no rotation. `wvSvMirror` is the same choice for Winter/Summer Variation.

```ts
await zb.solve(scramble, { techniques: { zblsMirror: "all" } });
```

Over 40 scrambles (moves at lookahead 1 / cost / moves at lookahead 0): `off` 44.27 / 60.49 / 46.95,
`left` 44.58 / 59.71 / 46.50, `all` 44.50 / 59.75 / 46.67.

The package is configuration only. Every step is assembled in [`@moishy/steps`](../steps), and the
cost model (trangium's algSpeed), colour neutrality and treatment of rotations are the same as in
[`@moishy/cfop`](../cfop).

## Lookahead

How far ahead to look is up to you. It defaults to 1: each step weighs the one after it. 0 turns it
off and solves each step on its own.

```ts
await zb.solve(scramble, { lookahead: { depth: 0 } }); // off
await zb.solve(scramble, { lookahead: { depth: 3 } }); // from the cross, all the way to ZBLL
```

Over 120 random scrambles, all solved at every depth:

| lookahead       | moves | cost  | s/solve |
| --------------- | ----- | ----- | ------- |
| 0 (off)         | 47.4  | 66.27 | 0.04    |
| **1 (default)** | 44.5  | 60.87 | 0.11    |
| 2               | 43.0  | 58.65 | 0.13    |
| 3               | 41.0  | 57.30 | 0.18    |

CFOP on the same scrambles: 48.3 moves, cost 62.56. The steps are ordinary ones at every depth; what
2 and 3 add is choosing between them with more foresight than most people have mid-solve.

## Options

All off by default; enable them through `settings.replacements` / `settings.extras`. Measured at
lookahead 1.

- **`ocllPll`** — OCLL + PLL instead of ZBLL. 49.9 moves.
- **`collEpll`** — COLL + EPLL instead of ZBLL. 47.2 moves. Both are `force`, since they describe
  what you know rather than a route to race. Enable one at a time.
- **`xcross`**, **`xxcross`** — the cross and one or two pairs in a single search, falling back to
  less when none is found. Enable one at a time. X-cross: 39.0 moves at 0.2 s a solve (40
  scrambles). XXcross: 37.8 at 5 s (12 scrambles).
- **`winterSummerVariation`** — finish the last pair and orient the corners together, leaving a PLL.
  `compete`, and rare: it needs the edges already oriented, and won 2 solves of 120.
- **`ble`**, **`ejls`**, **`collL5ep`** — the last slot half done with the last-layer edges
  oriented, which an ordinary insert would finish and leave a last layer after:

  - **`ble`**: the corner is in and the edge on top. BLE inserts the edge and orients the corners
    (27 cases).
  - **`ejls`**: the edge is in and the corner twisted. EJLS twists it and orients the corners (16).
  - **`collL5ep`**: the corner is in. COLL solves the last-layer corners, the edges left alone, and
    L5EP then solves the last five edges (12) and the cube. Each covers `[f2l, zbll]`, `compete`,
    and is scanned in every route F2L-1 raced: a half-done slot is often one the three-pair step
    finishes itself, as a fourth pair. BLE and EJLS end with PLL. Mirroring: `bleMirror`,
    `ejlsMirror`, `l5epMirror`. Against ZBLS + ZBLL they rarely win on random scrambles; on
    scrambles built to be their cases they fire on 25 of 27, 14 of 16 and 7 of
  12.

This package follows semver.
