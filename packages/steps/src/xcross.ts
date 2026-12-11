// X-cross: the cross and one F2L pair, solved together by one search.
//
// What an advanced CFOP solver plans in inspection instead of a plain cross. It is the
// same block search as the cross with a bigger goal, so it lives with the other block
// searches rather than in a method package.

import type { MoveCostModel, MoveFamily, SearchPhase, Strategy } from "@moishy/cubing-core";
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

/**
 * A search for the cross plus the pair of `slot`.
 *
 * No single pruning table covers six pieces, so the heuristic is the max of three that
 * fit: the four cross edges, and the slot's corner and edge with each half of the cross.
 * Each is a lower bound, so their max is too (summing them would not be — see
 * `regionHeuristicMulti`). Pass the method's cost model: the tables are built on it, and
 * a heuristic built for another model is not admissible.
 */
export function xcrossSearch(
  slot: F2lSlot,
  opts: { costModel?: MoveCostModel; maxDepth?: number; id?: string } = {},
): SearchPhase {
  const { corners: [corner], edges: [edge] } = F2L_SLOT[slot];
  return blockSearch(opts.id ?? `xcross-${slot}`, crossPlus([slot]), {
    moves: XCROSS_MOVES,
    maxDepth: opts.maxDepth ?? 12,
    costModel: opts.costModel,
    heuristicGroups: [
      CROSS,
      { corners: [corner], edges: [edge, 4, 5] },
      { corners: [corner], edges: [edge, 6, 7] },
    ],
  });
}

/**
 * One strategy per slot — `xcross-fr`, `xcross-fl`, `xcross-bl`, `xcross-br` — for a Step
 * or Replacement that races them. Which pair is cheapest to take with the cross depends
 * on the scramble, so all four are searched and the runner keeps the cheapest.
 */
export function xcrossStrategies(
  opts: { costModel?: MoveCostModel; maxDepth?: number } = {},
): Strategy[] {
  return F2L_SLOTS.map((slot) => ({
    id: `xcross-${slot}`,
    label: `X-cross (${slot.toUpperCase()})`,
    phases: [xcrossSearch(slot, opts)],
  }));
}
