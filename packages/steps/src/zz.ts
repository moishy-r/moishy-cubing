// ZZ's first two steps: edge orientation with part of the cross, then F2L without ever
// breaking that orientation.
//
// **Edge orientation is about the F/B axis.** An edge is oriented when it can reach home
// without a quarter turn of F or B — the cube state's `eo` vector, with the centres home.
// Once all twelve are, the rest of F2L is solvable with `R U L` alone and the last layer
// arrives with its edges oriented, which is what lets ZZ finish with a single ZBLL.
//
// **The EO steps are searches, not lookups.** EOLine, EOArrow and EOCross are planned in
// inspection, and the search is what plans them: the goal is "these cross edges home, every
// edge oriented", over the six outer faces. No region table sees all twelve orientations,
// so the heuristic maxes {@link eoHeuristic} tables (the whole orientation pattern times two
// named edges) with a region table over the cross edges.
//
// **ZZ F2L is block building, and one step serves every first step.** Whatever the first
// step left — a line, an arrow or a whole cross — F2L is a left block and a right block: the
// side's cross edge, then one of its pairs (a 1x2x2 square, or just a pair if the edge was
// already in), then the other pair. Each of those is a search over `R U L`, and the step's
// strategies are which side goes first and which pair each side starts with. After an
// EOCross the square searches degenerate into pair inserts on their own.

import {
  axisCanonical,
  type CubeState,
  eoHeuristic,
  type Move,
  type MoveCostModel,
  type MoveFamily,
  type PieceRegion,
  regionCoordinate,
  regionHeuristic,
  regionSolvedStrict,
  type SearchPhase,
  type Step,
  type Strategy,
} from "@moishy/cubing-core";
import { blockSearch } from "./blocks.ts";
import type { F2lSlot } from "./f2l.ts";
import { XCROSS_MOVES } from "./xcross.ts";

// --- Regions -------------------------------------------------------------------

/** ZZ's line: the DF and DB edges. The part of the cross every EO step solves. */
export const EO_LINE: PieceRegion = { corners: [], edges: [5, 7] };

/**
 * The cross edges an EOArrow can leave out: DL or DR. Never DF or DB — `R U L` cannot move
 * either, so ZZ F2L could never place one later.
 */
const ARROW_OMITS: Record<"dr" | "dl", number> = { dr: 4, dl: 6 };

/** "Every edge oriented": the EO half of an EO step's goal. Centres must be home. */
export function allEdgesOriented(s: CubeState): boolean {
  for (let i = 0; i < 12; i++) if (s.eo[i]) return false;
  return true;
}

// --- EO searches ----------------------------------------------------------------

/** Caps and cost model for an EO search. */
export interface EoSearchOptions {
  /** The cost model the search runs and builds its tables on. */
  costModel?: MoveCostModel;
  /** Depth cap (STM). Default 10 for a line, 11 for an arrow, 12 for a cross. */
  maxDepth?: number;
  /** Ceiling on states retained. */
  maxNodes?: number;
}

/**
 * A search for `region` (cross edges only) with every edge oriented, over the six outer
 * faces. The goal is strict — centres home — which outer faces never disturb, and which
 * is what makes "oriented" mean the F/B axis of the fixed frame.
 *
 * Heuristic: one {@link eoHeuristic} per pair of the region's edges, maxed with a region
 * table over all of them. The visited-state key adds the orientation pattern to the
 * region coordinate, since two states with the same line but different EO are not the
 * same search state.
 */
export function eoSearch(
  id: string,
  region: PieceRegion,
  opts: EoSearchOptions = {},
): SearchPhase {
  const edges = [...region.edges];
  const moves: MoveFamily[] = XCROSS_MOVES;
  const costModel = opts.costModel;
  const tables = [regionHeuristic([], edges, moves, costModel)];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      tables.push(eoHeuristic([edges[i], edges[j]], moves, costModel));
    }
  }
  if (edges.length === 1) tables.push(eoHeuristic(edges, moves, costModel));
  const heuristic = (s: CubeState) => {
    let best = 0;
    for (const t of tables) {
      const c = t(s);
      if (c > best) best = c;
    }
    return best;
  };
  const solved = regionSolvedStrict(region);
  const coord = regionCoordinate(region);
  const stateKey = (s: CubeState, last: Move | null): string | number => {
    let mask = 0;
    for (let i = 0; i < 12; i++) if (s.eo[i]) mask |= 1 << i;
    const k = coord(s, last);
    return typeof k === "number" ? k * 4096 + mask : `${k}:${mask}`;
  };
  return {
    kind: "search",
    id,
    goal: (s) => solved(s) && allEdgesOriented(s),
    moves,
    heuristic,
    costModel,
    useAStar: true,
    canFollow: axisCanonical,
    stateKey,
    maxDepth: opts.maxDepth ?? 8 + edges.length,
    maxNodes: opts.maxNodes,
  };
}

/** EOLine: orient every edge and place DF and DB. */
export function eoLineStep(opts: EoSearchOptions = {}): Step {
  return {
    id: "eoLine",
    label: "EOLine",
    strategies: [{ id: "eoLine", phases: [eoSearch("eoLine", EO_LINE, opts)] }],
  };
}

/**
 * EOArrow: orient every edge and place the line plus one of DL and DR. One strategy per
 * edge left out, raced on cost — which one is cheapest to skip depends on the scramble,
 * and ZZ F2L places it with its side's block either way.
 */
export function eoArrowStep(opts: EoSearchOptions = {}): Step {
  const strategies: Strategy[] = (Object.keys(ARROW_OMITS) as (keyof typeof ARROW_OMITS)[]).map(
    (omit) => {
      const edges = [4, 5, 6, 7].filter((e) => e !== ARROW_OMITS[omit]);
      const id = `eoArrow-no-${omit}`;
      return {
        id,
        label: `EOArrow (no ${omit.toUpperCase()})`,
        phases: [eoSearch(id, { corners: [], edges }, opts)],
      };
    },
  );
  return { id: "eoArrow", label: "EOArrow", strategies };
}

/** EOCross: orient every edge and solve the whole cross. */
export function eoCrossStep(opts: EoSearchOptions = {}): Step {
  return {
    id: "eoCross",
    label: "EOCross",
    strategies: [{
      id: "eoCross",
      phases: [eoSearch("eoCross", { corners: [], edges: [4, 5, 6, 7] }, opts)],
    }],
  };
}

// --- ZZ F2L ---------------------------------------------------------------------

/**
 * ZZ F2L's move set: `R U L`. Each preserves edge orientation and the centres, and an
 * oriented cube with a line is solvable to the end of F2L within them — the reason ZZ
 * orients edges first. No `D`: it would break the line on every use.
 */
export const ZZ_F2L_MOVES: MoveFamily[] = ["R", "U", "L"];

type Side = "left" | "right";
type Half = "front" | "back";

/** Each side's cross edge and its two pairs, as Kociemba slots. */
const SIDE: Record<Side, { edge: number; pairs: Record<Half, { corner: number; edge: number }> }> =
  {
    left: { edge: 6, pairs: { front: { corner: 5, edge: 9 }, back: { corner: 6, edge: 10 } } },
    right: { edge: 4, pairs: { front: { corner: 4, edge: 8 }, back: { corner: 7, edge: 11 } } },
  };

/** Caps and cost model for ZZ F2L's searches. */
export interface ZzF2lOptions {
  /** The cost model the searches run and build their tables on. */
  costModel?: MoveCostModel;
  /** Depth cap per search (STM). Default 14. */
  maxDepth?: number;
  /** Step id, and the prefix of every strategy and phase id. Default `"zzF2l"`. */
  id?: string;
  label?: string;
  /**
   * Stop one pair short for a last-slot set, leaving one of these slots open: `["fr"]` for
   * ZZ-C and ZZ-D, any of the four for ZZ-CT. The block that leaves it is its cross edge and its
   * other pair only. Default none: the whole of F2L.
   */
  leave?: readonly F2lSlot[];
}

function union(a: PieceRegion, b: PieceRegion): PieceRegion {
  return { corners: [...a.corners, ...b.corners], edges: [...a.edges, ...b.edges] };
}

/**
 * One block-building search: reach `done ∪ add` from a state where `done` is in place.
 * The heuristic maxes a table over the pieces added, one over each of them with the line,
 * and one per pair already placed — enough to keep the search from breaking what it was
 * given, which a table over the new pieces alone does not see.
 */
function addSearch(
  id: string,
  label: string,
  done: PieceRegion,
  add: PieceRegion,
  opts: ZzF2lOptions,
): SearchPhase {
  const goal = union(done, add);
  const groups: PieceRegion[] = [add];
  for (const c of add.corners) groups.push({ corners: [c], edges: [...EO_LINE.edges] });
  for (const side of Object.values(SIDE)) {
    for (const pair of Object.values(side.pairs)) {
      if (done.corners.includes(pair.corner)) {
        groups.push({ corners: [pair.corner], edges: [pair.edge, ...EO_LINE.edges] });
      }
    }
  }
  return blockSearch(id, goal, {
    label,
    moves: ZZ_F2L_MOVES,
    heuristicGroups: groups,
    costModel: opts.costModel,
    maxDepth: opts.maxDepth ?? 14,
  });
}

/**
 * ZZ F2L as one Step: two blocks, each its cross edge plus two pairs, over `R U L`.
 *
 * Eight strategies — which side first, and which pair each side starts with — each four
 * searches, raced on cost. Every goal includes the line, and from the first side on the
 * side's cross edge, so the same step follows EOLine, EOArrow (the missing edge goes in
 * with its side's first square) and EOCross (where the square searches are plain pair
 * inserts, the edges being in already).
 *
 * With `leave` it is F2L-1 for a last-slot set: one block is its cross edge and its square,
 * without the other pair, and which one is raced too — four strategies for `["fr"]`, sixteen for
 * all four slots, three searches each.
 *
 * `phaseChaining: false` on every strategy, as for any chain of searches: pooling would
 * multiply the pools level over level.
 */
export function zzF2lStep(opts: ZzF2lOptions = {}): Step {
  const id = opts.id ?? "zzF2l";
  const leave = opts.leave ?? [];
  const strategies: Strategy[] = [];
  const slotOf = (side: Side, half: Half) => `${half[0]}${side[0]}` as F2lSlot;
  for (const first of ["left", "right"] as const) {
    const second: Side = first === "left" ? "right" : "left";
    for (const h1 of ["back", "front"] as const) {
      for (const h2 of ["back", "front"] as const) {
        const tag = `${first[0]}${h1[0]}-${second[0]}${h2[0]}`;
        // Which side stops at its square, leaving its other pair's slot open: none for the
        // whole of F2L, else each side whose other slot may stay open.
        const opens: (Side | null)[] = leave.length === 0
          ? [null]
          : ([[first, h1], [second, h2]] as const)
            .filter(([side, half]) =>
              leave.includes(slotOf(side, half === "front" ? "back" : "front"))
            )
            .map(([side]) => side);
        for (const open of opens) {
          const otherOf = (half: Half): Half => half === "front" ? "back" : "front";
          const left = open ? slotOf(open, otherOf(open === first ? h1 : h2)) : null;
          const sid = left ? `${id}-${tag}-${left}` : `${id}-${tag}`;
          const phases: SearchPhase[] = [];
          let done: PieceRegion = EO_LINE;
          for (const [side, half] of [[first, h1], [second, h2]] as const) {
            const s = SIDE[side];
            const other = otherOf(half);
            const label = (h: Half) => slotOf(side, h).toUpperCase();
            const square: PieceRegion = {
              corners: [s.pairs[half].corner],
              edges: [s.edge, s.pairs[half].edge],
            };
            phases.push(
              addSearch(`${sid}-${side}-${half}`, `${label(half)} square`, done, square, opts),
            );
            done = union(done, square);
            if (side === open) continue;
            const pair: PieceRegion = {
              corners: [s.pairs[other].corner],
              edges: [s.pairs[other].edge],
            };
            phases.push(
              addSearch(`${sid}-${side}-${other}`, `${label(other)} pair`, done, pair, opts),
            );
            done = union(done, pair);
          }
          strategies.push({
            id: sid,
            label: `${first} block first (${h1} square), then ${second} (${h2} square)` +
              (left ? `, ${left} open` : ""),
            phases,
            phaseChaining: false,
          });
        }
      }
    }
  }
  return { id, label: opts.label ?? "ZZ F2L", strategies };
}
