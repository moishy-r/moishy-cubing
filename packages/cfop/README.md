# @moishy/cfop

A solver for the **CFOP** method — cross, F2L, OLL, PLL — producing human-executable solutions
ranked by turning ergonomics.

```sh
deno add jsr:@moishy/cfop    # Deno
npm  install @moishy/cfop    # Node
```

```ts
import { cfop } from "@moishy/cfop";

const res = await cfop.solve("R U2 F' L D B2 R' U F2 D' L2 B R2 U' F D2 B' L U2 R'");
res.solutionString;
for (const seg of res.segments) console.log(seg.unitId, seg.strategyId, seg.cost);
```

## What it does

Four core steps: `cross`, `f2l`, `oll`, `pll`. The package is configuration only — every step is
assembled in [`@moishy/steps`](../steps), because none of them is CFOP's alone.

**F2L is one step whose strategies are the pair orders** — all 24, plus a greedy any-order walk as a
safety net — and the runner's ordinary race picks the cheapest. Four separate pair steps would
commit to each pair before looking at the next; searching the order is worth about 3 moves of F2L.
No step names a slot, so an already-solved pair simply costs nothing. What comes back is four
inserts, one alg each: every pair has an alg wherever its pieces are, so there is never a setup.

**Ranked by algSpeed.** `recommendedSettings.moveCostModel` is trangium's algSpeed finger
simulation, so alg choice and pair order are priced as a person would execute them. The cross is a
search, which algSpeed cannot price move by move, so it expands on MCC and the cross it finds is
then priced in algSpeed — `cost` is one unit for the whole solve.

**Rotations are used.** CFOP's F2L data contains them and they are executed as written; the frame an
alg leaves is the state the next step continues from. Slots are tracked by cubie so a rotation never
changes which pair a step means, and `slotAt` maps back to the physical position for display.

## Options

All off by default; enable them through `settings.replacements` / `settings.extras`.

- **`xcross`**, **`xxcross`**, **`xxxcross`** — the cross and one, two or three F2L pairs in a
  single search, every choice of slots raced, outer-face moves only. `force`: used when found, and,
  since they search, falling back through the smaller sizes to a plain cross. Enable one at a time.
  Measured (40 scrambles; XXXcross 6), cost against plain CFOP's 62.45: X-cross 57.39 at 0.3 s a
  solve, XXcross 54.09 at 6 s, XXXcross 53.75 at ~80 s. The bigger the block, the less it looks like
  something planned in inspection — see `src/cfop.ts`.
- **`zbls`** — insert three pairs, then the last with an alg that orients the last-layer edges.
  `compete`; measured under MCC it never paid for itself alone, since full OLL was already cheap.
  Its mirroring is the choosable technique `zblsMirror`: `off` (default) turns the open slot to the
  front-right with a `y`; `left` and `all` mirror the alg onto the front-left or any slot instead.
  Forced, over 40 scrambles (moves / cost at lookahead 1): `off` 49.85 / 66.53, `left` 50.23 /
  65.83, `all` 49.08 / 64.88.
- **`zbll`** — the whole last layer in one alg, when the edges are oriented. With `zbls`, this is
  ZB.
- **`collEpll`** — corners in one alg, then an edge permutation; same condition as `zbll`.
- **`winterSummerVariation`** — Winter/Summer Variation: finish the last pair and orient the corners
  together. Its mirroring is the choosable technique `wvSvMirror`, as for `zbls`.
- **`ble`**, **`ejls`**, **`collL5ep`** — the last slot half done with the last-layer edges
  oriented, which an ordinary insert would finish and leave a last layer after:

  - **`ble`**: the corner is in and the edge on top. BLE inserts the edge and orients the corners
    (27 cases).
  - **`ejls`**: the edge is in and the corner twisted. EJLS twists it and orients the corners (16).
  - **`collL5ep`**: the corner is in. COLL solves the last-layer corners, the edges left alone, and
    L5EP then solves the last five edges (12) and the cube. Each splices into the F2L step,
    `compete`. BLE and EJLS cover `[f2l, oll]`, so PLL follows as usual; COLL + L5EP covers
    `[f2l, pll]`. Mirroring: `bleMirror`, `ejlsMirror`, `l5epMirror`, as for `zbls`. Over 40 random
    scrambles none of them fired, against full OLL or two-look OLL: the state is rare, and full OLL
    is cheap. On scrambles built to be their cases they fire on 27 of 27, 14 of 16 and 12 of 12.
- **`twoLookOll`** — two-look OLL: orient the edges (3 cases), then the corners (7), instead of one
  of 57. `force`, since it describes what you know rather than a route to race. Measured over 40
  random scrambles: OLL 7.8 → 14.6 moves, the whole solve 50.3 → 58.4.

1.0: the public API follows semver, so breaking changes mean a major bump.
