// Roux's steps: two blocks, CMLL, and the last six edges.
//
// **The centers drift, and nothing here homes them.** Roux builds with `M` and `r`, so from the
// first block on the U/F/D/B centers may be turned about the L-R axis while both blocks stay
// where they are. Every phase below therefore reads the raw frame (`frameRelative`): homing a
// drifted cube would emit a whole-cube rotation and carry the blocks off the bottom. Whatever
// drift is left is taken out by the step that needs the centers: LSE's last, or DF/DB.
//
// **LSE is searched, over `M` and `U` alone.** That group has 184,320 states, few enough that a
// small table per goal guides each search to an answer in well under a millisecond, and every
// solution it can return is one a person could turn. EOLR is searched too, not looked up: it has
// 3,840 cases, and what matters is the many near-equal solutions of each, one of which leaves a
// good 4c.

import { type AlgSet, regionLookupRaw } from "@moishy/algsets";
import {
  type AlgorithmicPhase,
  applyMove,
  applyMoves,
  axisCanonical,
  type BoundaryTrigger,
  type CaseLookup,
  cornerSignature,
  type CubeState,
  invert,
  isSolved,
  type Move,
  type MoveCostModel,
  type MoveFamily,
  type PieceRegion,
  regionCoordinate,
  regionSolvedLRHome,
  regionSolvedStrict,
  type SearchPhase,
  solvedCube,
  type Step,
  type Strategy,
  toFacelets,
} from "@moishy/cubing-core";
import { BLOCK_COST_MODEL, blockSearch, FB_MOVES, ROUX_FB } from "./blocks.ts";
import { edgesOriented } from "./last-layer.ts";

// --- Regions and move sets ------------------------------------------------------

/** Roux's second block, the right 1x2x3: corners DFR, DRB, edges DR, FR, BR. */
export const ROUX_SB: PieceRegion = { corners: [4, 7], edges: [4, 8, 11] };
/** Both Roux blocks: everything but the last layer, DF and DB. */
export const ROUX_BLOCKS: PieceRegion = { corners: [4, 5, 6, 7], edges: [4, 6, 8, 9, 10, 11] };
/** The second block's 1x2x2 squares, front and back: DR with one of the pairs. */
const SB_SQUARES: Record<"front" | "back", PieceRegion> = {
  front: { corners: [4], edges: [4, 8] },
  back: { corners: [7], edges: [4, 11] },
};

/** The second block's moves. None of them touches the first block. */
export const SB_MOVES: MoveFamily[] = ["R", "r", "M", "U"];
/** The last six edges' moves. */
export const LSE_MOVES: MoveFamily[] = ["U", "M"];

/**
 * A 1x2x3 block's pruning tables: both corners with each two of its edges. One table over all
 * five pieces is tighter, and took ten seconds to build for the first block against one for
 * these three; a search this short does not need it.
 */
const blockTables = ({ corners, edges: [a, b, c] }: PieceRegion): PieceRegion[] =>
  [[a, b], [a, c], [b, c]].map((edges) => ({ corners, edges }));

const AUF4: Move[][] = [
  [],
  [{ family: "U", amount: 1 }],
  [{ family: "U", amount: 2 }],
  [{ family: "U", amount: 3 }],
];

// --- Goals ----------------------------------------------------------------------

/** Both Roux blocks solved, the U/F/D/B centers wherever `M` left them. */
export const rouxBlocksSolved: (s: CubeState) => boolean = regionSolvedLRHome(ROUX_BLOCKS);

const corners = cornerSignature();
/** Corner signature of the solved corners at each AUF, to the slots UL and UR belong in then. */
const HOME_AT_AUF = new Map(AUF4.map((u) => {
  const s = applyMoves(solvedCube(), u);
  return [corners(s), { ur: s.ep.indexOf(0), ul: s.ep.indexOf(2) }];
}));

/** CMLL's goal: both blocks, and the corners solved up to a U turn. */
export const cmllGoal = (s: CubeState): boolean =>
  HOME_AT_AUF.has(corners(s)) && rouxBlocksSolved(s);

/**
 * LSE 4a's goal: every edge oriented, the U and D centers each on U or D. Orientation is about
 * the U/D stickers, so it only means anything once those centers are on that axis.
 */
export const lseEdgesOriented = (s: CubeState): boolean =>
  (s.cn[0] === 0 || s.cn[0] === 3) && s.eo.every((o) => o === 0);

/** LSE 4b's goal, and EOLR's: 4a's, with UL and UR solved against the corners. */
export const lseUlUrSolved = (s: CubeState): boolean => {
  if (!lseEdgesOriented(s)) return false;
  const home = HOME_AT_AUF.get(corners(s));
  return home !== undefined && s.ep[home.ur] === 0 && s.ep[home.ul] === 2;
};

/** F2L finished from the blocks: DF, DB and the centers home. */
export const rouxF2lSolved: (s: CubeState) => boolean = regionSolvedStrict({
  corners: ROUX_BLOCKS.corners,
  edges: [4, 5, 6, 7, 8, 9, 10, 11],
});

// --- LSE tables -----------------------------------------------------------------

const LSE_TURNS: Move[] = LSE_MOVES.flatMap((family) =>
  ([1, 2, 3] as const).map((amount) => ({ family, amount }))
);

/**
 * An exact cost-to-goal table over a projection of the `M`/`U` states, as an admissible bound.
 *
 * `key` must carry everything about the projected pieces that a turn's effect on them depends on,
 * so that turns act on keys. Costs are those of single moves out of context, a floor on their
 * cost in any sequence (as in cubing-core's pruning tables). Built on first use: a walk out from
 * solved over every key, then cheapest-first back from the keys that meet `goal`.
 */
function lseTable(
  key: (s: CubeState) => number,
  goal: (s: CubeState) => boolean,
  model: MoveCostModel,
): (s: CubeState) => number {
  let table: Map<number, number> | null = null;
  const build = () => {
    const start = solvedCube();
    const index = new Map([[key(start), 0]]);
    const states = [start];
    // from[t][j]: the state turn `t` takes to `j`. Turns permute the keys, so there is one.
    const from: number[][] = LSE_TURNS.map(() => []);
    const reached: number[] = [];
    for (let i = 0; i < states.length; i++) {
      LSE_TURNS.forEach((move, t) => {
        const next = applyMove(states[i], move);
        const k = key(next);
        let j = index.get(k);
        if (j === undefined) {
          j = states.length;
          index.set(k, j);
          states.push(next);
        }
        from[t][j] = i;
      });
      if (goal(states[i])) reached.push(i);
    }
    const costs = LSE_TURNS.map((m) => model.cost(m, { prevMove: null, index: 0 }));
    // A few dozen distinct sums at most, so a sorted list of buckets does for a queue.
    const dist = new Array<number>(states.length).fill(Infinity);
    const buckets = new Map<number, number[]>([[0, reached]]);
    for (const i of reached) dist[i] = 0;
    while (buckets.size > 0) {
      const d = Math.min(...buckets.keys());
      const here = buckets.get(d)!;
      buckets.delete(d);
      for (const j of here) {
        if (dist[j] < d) continue;
        for (let t = 0; t < LSE_TURNS.length; t++) {
          const i = from[t][j];
          // Rounded so that equal sums reached in another order share a bucket.
          const c = Math.round((d + costs[t]) * 1e6) / 1e6;
          if (c >= dist[i]) continue;
          dist[i] = c;
          const b = buckets.get(c);
          if (b) b.push(i);
          else buckets.set(c, [i]);
        }
      }
    }
    // The rounding can add at most 5e-7 a move; take it off, so the bound never overestimates.
    table = new Map([...index].map(([k, i]) => [k, Math.max(0, dist[i] - 1e-4)]));
  };
  return (s) => {
    if (!table) build();
    // A state outside the M/U group (a broken block) can reach no goal here.
    return table!.get(key(s)) ?? Infinity;
  };
}

/** Which slots hold a misoriented edge, and the centers: what 4a's goal depends on. */
const eoKey = (s: CubeState): number => {
  let k = s.cn[0] * 6 + s.cn[2];
  for (let i = 0; i < 12; i++) k = k * 2 + s.eo[i];
  return k;
};
/** {@link eoKey} with the AUF of the corners and the places of two edges. */
const eoPairKey = (a: number, b: number) => (s: CubeState): number =>
  ((eoKey(s) * 4 + s.cp.indexOf(0)) * 12 + s.ep.indexOf(a)) * 12 + s.ep.indexOf(b);

// --- Steps ----------------------------------------------------------------------

/** Cost model and depth caps for a Roux search. */
export interface RouxSearchOptions {
  /** The model the searches rank on. Defaults to the block search's move-count-first one. */
  costModel?: MoveCostModel;
  /** Depth cap, in moves. Each step has its own default, above the longest it can need. */
  maxDepth?: number;
}

/** A pool key that keeps apart any two states a later step could tell apart. */
const everything = (s: CubeState): string => toFacelets(s);

/** The first block: DL and the two left pairs, by one search. */
export function rouxFbStep(opts: RouxSearchOptions = {}): Step {
  const id = "fb";
  return {
    id,
    label: "First block",
    strategies: [{
      id,
      phases: [blockSearch(id, ROUX_FB, {
        lrHome: true,
        moves: FB_MOVES,
        maxDepth: opts.maxDepth ?? 10,
        costModel: opts.costModel,
        heuristicGroups: blockTables(ROUX_FB),
        // Tells apart blocks that leave DR or a second-block corner in different places.
        poolStateKey: regionCoordinate({ corners: [5, 6, 4, 7], edges: [6, 9, 10, 4] }),
      })],
    }],
  };
}

/**
 * The second block, over `R r M U`, so the first one is never touched. Two strategies race: a
 * 1x2x2 square at the front or the back, then the other pair, as people build it. A third,
 * `whole`, searches the block in one go. It is off by default: shorter, and nothing a person
 * would see.
 */
export function rouxSbStep(opts: RouxSearchOptions = {}): Step {
  const search = (id: string, label: string, goal: PieceRegion, final: boolean): SearchPhase =>
    blockSearch(id, goal, {
      label,
      lrHome: true,
      frameRelative: true,
      moves: SB_MOVES,
      maxDepth: opts.maxDepth ?? 16,
      costModel: opts.costModel,
      ...(final ? { heuristicGroups: blockTables(ROUX_SB), poolStateKey: everything } : {}),
    });
  const squareThenPair = (side: "front" | "back"): Strategy => ({
    id: side === "front" ? "squareFront" : "squareBack",
    label: side === "front" ? "Front square, back pair" : "Back square, front pair",
    phases: [
      {
        ...(side === "front"
          ? search("squareFront", "Front square", SB_SQUARES.front, false)
          : search("squareBack", "Back square", SB_SQUARES.back, false)),
        poolStateKey: regionCoordinate(ROUX_SB),
      },
      side === "front"
        ? search("pairBack", "Back pair", ROUX_SB, true)
        : search("pairFront", "Front pair", ROUX_SB, true),
    ],
  });
  return {
    id: "sb",
    label: "Second block",
    strategies: [
      squareThenPair("back"),
      squareThenPair("front"),
      {
        id: "whole",
        label: "Whole block in one search",
        phases: [search("sbWhole", "Second block", ROUX_SB, true)],
        enabledByDefault: false,
      },
    ],
  };
}

/** CMLL, on the raw corners: up to a U turn before the alg and one left after it. */
export function cmllLookup(cmll: AlgSet): CaseLookup {
  const byCorners = new Map<string, AlgSet["cases"][number]>();
  for (const c of cmll.cases) {
    const undo = invert(c.algs[0].moves);
    for (const post of AUF4) {
      const state = applyMoves(applyMoves(solvedCube(), post), undo);
      const key = corners(state);
      if (!byCorners.has(key)) byCorners.set(key, c);
    }
  }
  return { find: (s) => byCorners.get(corners(s)) ?? null };
}

/**
 * CMLL as a step: solve the last-layer corners, both blocks kept and the six other edges
 * ignored. The U turn the corners may still need is left to LSE, which ends with one anyway.
 */
export function cmllStep(cmll: AlgSet): Step {
  const phase: AlgorithmicPhase = {
    kind: "algorithmic",
    id: "cmll",
    goal: cmllGoal,
    cases: cmllLookup(cmll),
    auf: ["U"],
    frameRelative: true,
  };
  return { id: "cmll", label: "CMLL", strategies: [{ id: "cmll", phases: [phase] }] };
}

/** One search over `M` and `U`. Its bound is the largest of one table per key. */
function lsePhase(
  id: string,
  label: string,
  goal: (s: CubeState) => boolean,
  keys: ((s: CubeState) => number)[],
  maxDepth: number,
  costModel: MoveCostModel,
): SearchPhase {
  const tables = keys.map((key) => lseTable(key, goal, costModel));
  return {
    kind: "search",
    id,
    label,
    goal,
    moves: LSE_MOVES,
    heuristic: (s) => Math.max(...tables.map((t) => t(s))),
    costModel,
    canFollow: axisCanonical,
    maxDepth,
    useAStar: true,
    poolStateKey: everything,
    frameRelative: true,
  };
}

/** 4c: permute the M slice, which finishes the solve. */
const mSlicePhase = (costModel: MoveCostModel): SearchPhase =>
  lsePhase(
    "lse4c",
    "M slice (4c)",
    isSolved,
    [eoPairKey(0, 2), eoPairKey(1, 3), eoPairKey(5, 7)],
    22,
    costModel,
  );

/** What the LSE steps take. To cap a phase's depth, use `StepOptions.searchMaxDepth`. */
export type LseOptions = Omit<RouxSearchOptions, "maxDepth"> & { id?: string; label?: string };

/**
 * The last six edges, in three phases: `lse4a` orients them and brings the U/D centers back to
 * U/D, `lse4b` places UL and UR, `lse4c` permutes the M slice.
 */
export function lseStep(opts: LseOptions = {}): Step {
  const id = opts.id ?? "lse";
  const costModel = opts.costModel ?? BLOCK_COST_MODEL;
  return {
    id,
    label: opts.label ?? "LSE",
    strategies: [{
      id,
      phases: [
        lsePhase("lse4a", "EO (4a)", lseEdgesOriented, [eoKey], 14, costModel),
        lsePhase("lse4b", "UL/UR (4b)", lseUlUrSolved, [eoPairKey(0, 2)], 18, costModel),
        mSlicePhase(costModel),
      ],
    }],
  };
}

/**
 * The last six edges with EOLR, in two phases: `eolr` does 4a and 4b in one, then `lse4c`. The
 * first pools near-equal solutions, and the one kept is the one that leaves the cheapest 4c.
 */
export function eolrStep(opts: LseOptions = {}): Step {
  const id = opts.id ?? "eolr";
  const costModel = opts.costModel ?? BLOCK_COST_MODEL;
  return {
    id,
    label: opts.label ?? "LSE with EOLR",
    strategies: [{
      id,
      phases: [
        lsePhase("eolr", "EOLR", lseUlUrSolved, [eoPairKey(0, 2)], 18, costModel),
        mSlicePhase(costModel),
      ],
    }],
  };
}

/**
 * DF and DB, and the centers, by search over `M` and `U`: finishes F2L from the two blocks,
 * leaving a last layer as CFOP does. At most nine moves in move count.
 */
export function rouxDfdbStep(
  opts: RouxSearchOptions & { id?: string; label?: string } = {},
): Step {
  const id = opts.id ?? "rouxDfdb";
  const costModel = opts.costModel ?? BLOCK_COST_MODEL;
  const phase: SearchPhase = {
    ...blockSearch(id, { corners: [], edges: [5, 7] }, {
      moves: LSE_MOVES,
      maxDepth: opts.maxDepth ?? 12,
      costModel,
      frameRelative: true,
      poolStateKey: everything,
    }),
    // The blocks cannot be disturbed by these moves; asking for them says what the step is for.
    goal: rouxF2lSolved,
  };
  return { id, label: opts.label ?? "DF/DB", strategies: [{ id, phases: [phase] }] };
}

/**
 * ZBLSE as a step: DF, DB and every last-layer edge's orientation in one alg, leaving a ZBLL.
 * The set starts with the centers home, so an `M` turn may come before the alg, as a U turn does.
 */
export function zblseStep(zblse: AlgSet, opts: { id?: string; label?: string } = {}): Step {
  const id = opts.id ?? "zblse";
  const phase: AlgorithmicPhase = {
    kind: "algorithmic",
    id,
    goal: (s) => rouxF2lSolved(s) && edgesOriented(s),
    cases: regionLookupRaw(zblse, zblse.signature),
    auf: ["M", "U"],
    frameRelative: true,
  };
  return { id, label: opts.label ?? "ZBLSE", strategies: [{ id, phases: [phase] }] };
}

// --- Triggers -------------------------------------------------------------------

/** F2L came out finished: the second block left DF, DB and the centers solved. */
export const rouxF2lDone: BoundaryTrigger = { kind: "boundary", test: rouxF2lSolved };

/** {@link rouxF2lDone}, with the last-layer edges oriented as well. */
export const rouxF2lDoneOriented: BoundaryTrigger = {
  kind: "boundary",
  test: (s) => rouxF2lSolved(s) && edgesOriented(s),
};
