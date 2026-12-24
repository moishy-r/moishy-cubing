# @moishy/steps

Reusable solver steps for speedsolving methods — the _step_ side of "don't write this twice".

```sh
deno add jsr:@moishy/steps    # Deno — https://jsr.io/@moishy/steps
npm  install @moishy/steps    # Node — https://www.npmjs.com/package/@moishy/steps
```

Building a method rather than a step? Start from [`@moishy/apb`](https://jsr.io/@moishy/apb) and
[the guide](../../guides/adding-a-method.md); this package is what such a method composes.

[`@moishy/algsets`](../algsets) already does this for algorithm data: a PLL case is a PLL case
whoever is solving it, so the data lives in one package and every method imports it. Steps are the
same. A Roux first block, a 2x2x2, a 2x2x3, a cross are the same _search_ each time, with only the
cubies in the goal changing; F2L is the same four slots whoever is filling them. This package holds
those searches, the standard targets and the assembled steps, so a method is composition rather than
re-derivation.

```ts
import {
  block223Step,
  blockSearch,
  CROSS,
  f2lLookup,
  f2lOrderedStep,
  f2lSlotLookups,
} from "@moishy/steps";
import { dfdb } from "@moishy/algsets/dfdb";
import { f2lBySlot } from "@moishy/algsets/f2l";
import { advancedF2lBySlot } from "@moishy/algsets/advanced-f2l";
import { generatedF2lBySlot } from "@moishy/algsets/generated-f2l";

// CFOP's cross: the four D-layer cross edges, pruning-guided A*.
const cross = blockSearch("cross", CROSS, { maxDepth: 8 });

// ...and its F2L, raced over every pair order.
const sets = [f2lBySlot, advancedF2lBySlot, generatedF2lBySlot];
const f2l = f2lOrderedStep(f2lSlotLookups(sets), f2lLookup(sets)); // one Step, 24 pair orders

// Roux's first block, on its own.
const fb = blockSearch("rouxFB", ROUX_FB, { lrHome: true, maxDepth: 9 });

// Or the whole 2x2x3 step, six strategies raced against each other.
const block = block223Step(dfdb);
```

## What's here

**`blockSearch(id, goal, opts)`** — a block-building search phase. Wires the goal, the move set, an
admissible pruning table, A\*, axis canonicalization and region-coordinate keying, plus the optional
whole-block guard heuristic and phase-chaining pool key. This is the piece worth sharing: getting a
slice/wide-inclusive search to be both cost-optimal and fast took all of those together.

**Standard targets** — `ROUX_FB`, `CROSS` (the four D-layer edges), `CROSS3` (the three-edge region
of APB's 2x2x3, not a method's cross), `FRONT_222`, `BACK_222`, `BLOCK223`, `CROSS_PAIR_FRONT`,
`CROSS_PAIR_BACK`, and `DIRECT_GROUPS` (the overlapping sub-regions that make a single whole-block
search tractable).

**Move sets and the block cost model** — `BLOCK_MOVES` (outer + slices + wides), `FB_MOVES` (the
Roux-FB generator that fixes L and R), and `BLOCK_COST_MODEL`, which ranks by move count first with
a small ergonomic tiebreak. Blockbuilders optimize move count; the last layer optimizes ergonomics.

**Six 2x2x3 strategies** — `rouxFbDfdb`, `direct`, `cornerFirstFront`, `cornerFirstBack`,
`cross1Front`, `cross1Back`, exported individually so a method can take one, and as `block223Step()`
for a method that wants the whole race.

**X-cross, XXcross, XXXcross** — `crossPairsSearch(slots)` searches the cross plus the pairs of the
given slots in one search (chaining one pair at a time was measured and is much worse), in
outer-face moves only (`XCROSS_MOVES`): with slices and wides it finds X-crosses like
`R' E L2 D R2 B' u R`, which no one would plan in inspection. `crossPairsStrategies(pairs)` is one
strategy per choice of slots, for a race; with `fallback: true` the smaller sizes follow as higher
strategy tiers, so a forced Replacement built on it (one that searches falls back) tries XXXcross,
then XXcross, then X-cross. `xcrossSearch` and `xcrossStrategies` are the one-pair forms. F2L needs
nothing special afterwards: its inserts find the placed pairs and skip them.

**F2L** — `f2lOrderedStep` is the whole of F2L as one Step, racing 24 strategies (one per pair
_order_, every one fully executed and compared on real cost) plus a greedy any-order strategy as a
safety net. Each pair is one alg and there is no search behind it, so pass sets that cover every
case: `f2l`, `advanced-f2l` and `generated-f2l` together do. Worth about a tenth of F2L over
deciding a pair at a time. The pieces it is built from — `insertOrderStrategies`,
`greedyInsertStrategy`, `f2lLookup` — are exported for a method that wants the search in another
shape; with lookahead into the next step, leave `branchVariants` off (see
`InsertSequenceOptions.branchVariants`).

**ZZ** — `eoCrossStep`, `eoArrowStep` and `eoLineStep` orient all twelve edges while placing the
cross, the line plus DL or DR, or just the line (DF and DB). Each is one search over the outer faces
(`eoSearch`), guided by `cubing-core`'s `eoHeuristic`. `zzF2lStep` builds F2L with `R U L` only
(`ZZ_F2L_MOVES`), so the orientation survives: a left and a right block, each its cross edge, a
square, then the other pair, racing which side and square go first. It follows any of the three
first steps, since every goal names only what has to be in by then. `leave` stops it one pair short,
leaving one of the given slots open for a last-slot set.

ZZ's last-slot steps are `oclsStep` (ZZ-C), `cplsStep` (ZZ-D) and `tsleStep` (ZZ-CT). Two last-layer
steps go with them: `ttllStep`, and `twoGllStep`, which is ZBLL filtered to the corners already
permuted. The sets are authored for the front-right and ZZ cannot rotate, so each takes a `mirror`
(`Mirror`). At `off` it follows
`f2lThreePairStep(..., { slots: ["bl", "br", "fl"], endCondition: frontRightOpen })`. At `left`
(front-right or front-left) and `all` (any slot) the three pairs end on
`openWithin(MIRROR_SLOTS[mirror])` and the alg is mirrored onto the open slot (`mirroredToSlot`; a
mirror keeps edge orientation, a `y` does not), recognized on the slot as the cube is held
(`mirroredLookup`, `heldOpenSlot`). TTLL off the front-right is conjugated by the D-layer turn that
brings that slot's corner there (`adjustedToSlot`). `zblsStep` and `wvSvExtra` take the same
`mirror`, where `off` aligns with a `y` instead, and `mirrorSteps` lists a step once per value for a
technique. Where the slot is already full, each one falls through to the last-layer set its source
defers to. `zz-last-slot_test.ts` runs every step over its whole state space.

**Roux** (`roux.ts`) — `rouxFbStep` and `rouxSbStep` search the blocks, the second over `R r M U` as
a square and then the other pair, front and back raced (`whole` searches it in one go and is off by
default). `cmllStep` looks the corners up. `lseStep` is LSE with 4a, 4b and 4c as its phases, and
`eolrStep` is LSE with the first two in one. They search over `M U`, guided by exact tables over the
184,320 states those moves reach. `rouxDfdbStep` (a search) and `zblseStep` (algs) finish F2L from
the blocks instead, for a CFOP or ZB last layer. The centers drift about the L–R axis from the first
block to the end, so every phase is `frameRelative`: homing them would rotate the cube and carry the
blocks off the bottom.

**Last-slot and mid-insert variants** — `zblsReplacement` (two steps: three pairs in a searched
order, then an alg that inserts the fourth and orients the last-layer edges) and `wvSvExtra`
(Winter/Summer Variation, spliced part-way through the last insert). `bleExtra`, `ejlsExtra` and
`collL5epExtra` (`last-slot-extras.ts`) take the last slot half done with the edges oriented: BLE
inserts the edge and orients the corners, EJLS twists the corner in place and orients them, COLL +
L5EP solves the corners and then the last five edges. Each is a checkpoint extra of separate Steps,
takes `mirror` by `technique` like `wvSvExtra`, and `rotate: false` (ZZ, APB) makes `off` take the
front-right only rather than aligning with a `y`. For a method where ZBLS is a step rather than an
option, `f2lThreePairStep` and `zblsStep` are the same route cut in two: the first guarantees the
slot it leaves open is one ZBLS can reach, so the pair works with lookahead on or off.

**Last layer** — one step per look: `ollStep`, `pllStep`, `eollStep` and `ocllStep` (two-look OLL,
for a method that reaches the last layer with edges unoriented), `collStep` and `epllStep` (COLL
needs the edges already oriented), and `zbllStep`. A multi-look last layer is these in a row, as a
method's core steps or as a replacement's. Each lookup keys on only what its step reads —
orientation for OLL, the U-layer edges for EOLL, the corners for COLL — and recognizes up to both
pre- and post-AUF.

## Why it depends on @moishy/algsets

Every step solved by algorithm takes its case data as an `AlgSet` argument and builds its
recognition with algsets' `CaseLookup` adapters (`regionLookup`, `aufInvariantLookup`) — the F2L,
last-slot and last-layer steps, and `rouxFbDfdb`, whose second phase places DF/DB by algorithm. The
data itself is never imported: a method chooses which sets to pass, so steps ships no case data of
its own.

Dependency order across the workspace is `cubing-core → algsets → steps → methods`; nothing points
back up.

## What isn't here

Method wiring. Which pieces _your_ steps target, which algset backs each one, the signatures your
recognition keys on — that is the method's business, and it is what a method package is. See
[`@moishy/apb`](../apb) for a worked example and [the guide](../../guides/adding-a-method.md) for
the recipe.
