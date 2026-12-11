// X-cross, XXcross, XXXcross: the cross and one, two or three F2L pairs, solved together
// by one search.
//
// What an advanced CFOP solver plans in inspection instead of a plain cross, and — with
// more pairs — a block-building way into F2L. It is the same block search as the cross
// with a bigger goal, so it lives with the other block searches rather than in a method
// package.
//
// **One search, not a chain.** Building an X-cross and then searching the second pair on
// top of it was measured and is much worse: 14–17 moves for an XXcross against 9–11 for
// the single search, and one scramble took 54 s. The single search can trade the two
// pairs against each other; the chain commits to the first before it sees the second.

import type {
  MoveCostModel,
  MoveFamily,
  PieceRegion,
  SearchPhase,
  Strategy,
} from "@moishy/cubing-core";
import { blockSearch, CROSS } from "./blocks.ts";
import { F2L_SLOT, F2L_SLOTS, type F2lSlot } from "./f2l.ts";
import { crossPlus } from "./f2l-order.ts";

/**
 * The X-cross move set: the six outer faces, nothing else.
 *
 * Narrower than `BLOCK_MOVES` on purpose. With slices and wides allowed the search
 * finds X-crosses like `R' E L2 D R2 B' u R` — nothing a person plans in fifteen
 * seconds of inspection. Outer faces keep it something one would actually do,
 * and the smaller branching factor makes it faster too.
 */
export const XCROSS_MOVES: MoveFamily[] = ["U", "D", "L", "R", "F", "B"];

/** Search caps for a cross-plus-pairs search. */
export interface CrossPairsOptions {
  /** The cost model the search runs and builds its pruning tables on. */
  costModel?: MoveCostModel;
  /** Depth cap (STM). Default 12 for one pair, 14 for two, 16 for three. */
  maxDepth?: number;
  /** Ceiling on states retained; a search that reaches it gives up and produces nothing. */
  maxNodes?: number;
  /** Wall-clock budget (ms); machine-dependent — prefer `maxDepth`/`maxNodes`. */
  timeBudgetMs?: number;
}

const DEFAULT_DEPTH = [8, 12, 14, 16, 18];

/**
 * A search for the cross plus the pairs of `slots`.
 *
 * No single pruning table covers that many pieces, so the heuristic is the max of tables
 * that fit: the four cross edges; each slot's corner and edge with each half of the cross;
 * and each two slots' pieces together. Each is a lower bound, so their max is too (summing
 * them would not be — see `regionHeuristicMulti`). Pass the method's cost model: the
 * tables are built on it, and a heuristic built for another model is not admissible.
 */
export function crossPairsSearch(
  slots: readonly F2lSlot[],
  opts: CrossPairsOptions & { id?: string } = {},
): SearchPhase {
  const groups: PieceRegion[] = [CROSS];
  for (const slot of slots) {
    const { corners: [c], edges: [e] } = F2L_SLOT[slot];
    groups.push({ corners: [c], edges: [e, 4, 5] }, { corners: [c], edges: [e, 6, 7] });
  }
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = F2L_SLOT[slots[i]], b = F2L_SLOT[slots[j]];
      groups.push({ corners: [a.corners[0], b.corners[0]], edges: [a.edges[0], b.edges[0]] });
    }
  }
  return blockSearch(
    opts.id ?? `${"x".repeat(slots.length)}cross-${slots.join("-")}`,
    crossPlus(slots),
    {
      moves: XCROSS_MOVES,
      maxDepth: opts.maxDepth ?? DEFAULT_DEPTH[slots.length],
      maxNodes: opts.maxNodes,
      timeBudgetMs: opts.timeBudgetMs,
      costModel: opts.costModel,
      heuristicGroups: groups,
    },
  );
}

/** Every way to choose `n` of the four slots, in F2L_SLOTS order. */
function slotSets(n: number): F2lSlot[][] {
  const out: F2lSlot[][] = [];
  const pick = (from: number, acc: F2lSlot[]) => {
    if (acc.length === n) return void out.push(acc);
    for (let i = from; i < F2L_SLOTS.length; i++) pick(i + 1, [...acc, F2L_SLOTS[i]]);
  };
  pick(0, []);
  return out;
}

/**
 * One strategy per choice of `pairs` slots — 4 for an X-cross, 6 for an XXcross, 4 for an
 * XXXcross — raced on cost, since which pairs are cheapest to take with the cross depends
 * on the scramble. Ids are `xcross-fr`, `xxcross-fr-fl`, `xxxcross-fr-fl-bl`, ….
 *
 * With `fallback: true`, the smaller blocks are added behind it as higher
 * {@link Strategy.tier}s: XXXcross first, then XXcross if no XXXcross was found within the
 * caps, then X-cross. A cost race could not do this — a bigger block always costs more on
 * its own than a smaller one — so the order is a preference, not a price. `caps` may give
 * different caps per size, keyed by the number of pairs.
 */
export function crossPairsStrategies(
  pairs: 1 | 2 | 3,
  opts: CrossPairsOptions & {
    fallback?: boolean;
    caps?: Partial<Record<1 | 2 | 3, Omit<CrossPairsOptions, "costModel">>>;
  } = {},
): Strategy[] {
  const sizes = opts.fallback ? [pairs, ...[3, 2, 1].filter((n) => n < pairs)] : [pairs];
  return sizes.flatMap((n, tier) =>
    slotSets(n).map((slots) => {
      const search = crossPairsSearch(slots, { ...opts, ...opts.caps?.[n as 1 | 2 | 3] });
      return {
        id: search.id,
        label: `${"X".repeat(n)}-cross (${slots.map((s) => s.toUpperCase()).join(", ")})`,
        phases: [search],
        ...(tier > 0 ? { tier } : {}),
      };
    })
  );
}

/** A search for the cross plus the pair of `slot` — {@link crossPairsSearch} with one slot. */
export function xcrossSearch(
  slot: F2lSlot,
  opts: CrossPairsOptions & { id?: string } = {},
): SearchPhase {
  return crossPairsSearch([slot], opts);
}

/** One X-cross strategy per slot — {@link crossPairsStrategies} with one pair. */
export function xcrossStrategies(opts: CrossPairsOptions = {}): Strategy[] {
  return crossPairsStrategies(1, opts);
}
