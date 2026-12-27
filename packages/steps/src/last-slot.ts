// Last-slot variants: solve the final F2L pair while doing something extra.
//
// ZBLS inserts the last pair *and* orients the last-layer edges, so the OLL that
// follows is guaranteed to be one of the seven OCLL shapes. OLS goes further and
// orients the corners too. They share a shape and a problem.
//
// **The problem is the slot.** These sets are authored for the front-right slot,
// because that is the one solvers learn — a few know FL as well, and otherwise they
// rotate so the pair is at FR. But a method's last slot is whichever one its earlier
// steps did not take, so the data only applies once the open slot is *physically* at FR.
//
// So the three inserts before it are run as a pair-*order* search (see ./f2l-order.ts):
// one strategy per choice of which three pairs go in and in what order, each required to
// leave the open slot where the last-slot step can reach it ({@link lastSlotReachable}).
// Which slot is left open is then something the order named rather than something the walk
// happened to leave. The cost race picks among all 24.
//
// Alignment is at most a single `y` ({@link alignOpenSlotToFront}). A slot two quarter
// turns away (the one diagonally opposite) is deliberately unreachable: `y2` to set up a
// last slot is not something a solver does, so the phase offers only `y` and `y'`. That is also why the back-slot tie-break in
// ./f2l.ts matters here — it makes an equal-cost order leave a FRONT slot last, and both
// front slots are within one `y` of FR.

import { type AlgSet, aufInvariantLookup } from "@moishy/algsets";
import {
  type AlgorithmicPhase,
  applyMoves,
  type CaseLookup,
  compose,
  type CubeState,
  type Extra,
  fallThrough,
  normalizeOrientation,
  orientationSignature,
  parseAlg,
  pieceSignature,
  regionSolved,
  regionSolvedAndEO,
  type Replacement,
  solvedCube,
  type Step,
} from "@moishy/cubing-core";
import { eollLookup, llOriented, pllStep } from "./last-layer.ts";
import {
  greedyInsertStrategy,
  insertOrderStrategies,
  type InsertSequenceOptions,
} from "./f2l-order.ts";
import { F2L, F2L_SLOT, type F2lSlot, openSlots, slotAt } from "./f2l.ts";
import { type Mirror, MIRROR_SLOTS, mirroredLookup, mirrorSteps, openWithin } from "./mirror.ts";

// Each y-power paired with its inverse, as states. Conjugating by one of these turns the
// whole case round the U-D axis: positions, cubie identities and edge orientations together.
const Y_CONJUGATES: [CubeState, CubeState][] = [["", ""], ["y", "y'"], ["y'", "y"], ["y2", "y2"]]
  .map(([a, b]) => [at(a), at(b)]);

function at(moves: string): CubeState {
  return moves ? applyMoves(solvedCube(), parseAlg(moves)) : solvedCube();
}

/**
 * `s` as the same case with its one open slot at the front-right — the frame a last-slot set
 * is authored in — or `null` if `s` is not a last-slot state.
 *
 * These sets are authored for the front-right slot, and that constrains the slot's *physical*
 * position, not which cubie pair is in it: an FR-authored alg solves whichever slot the cuber
 * holds at front-right, so a state with the FL or BR pair open is an ordinary FR case after one
 * `y'`/`y`. Conjugating by the `y`-power that brings the open slot round (`y⁻¹ · s · y`)
 * produces exactly that case, so a signature can read the FR pieces off the result and mean
 * the same thing at every slot.
 *
 * Two hand-written versions of this were wrong before it, and both failed silently. Keying on
 * the FR *cubies* rejected every FL- and BR-open state. Relabelling positions but not edge
 * orientation still matched every case — to the wrong case, because a quarter `y` changes how
 * an E-slice edge up in the U layer reads, and that is where the last pair's edge waits; the
 * wrong alg then failed the goal and the route was dropped (62 of 302 ZBLS cases solved at FL
 * and at BR). Conjugation carries the orientation along by construction.
 */
export function frontFrame(s: CubeState): CubeState | null {
  const n = normalizeOrientation(s);
  if (openSlots(n).length !== 1) return null;
  for (const [y, yInv] of Y_CONJUGATES) {
    const t = compose(compose(y, n), yInv);
    if (openSlots(t)[0] === "fr") return t;
  }
  return null;
}

const FR_CORNER = F2L_SLOT.fr.corners[0], FR_EDGE = F2L_SLOT.fr.edges[0];

/**
 * Recognition for a last-slot set: the open pair and the edge-orientation pattern, both
 * read **in the frame where that pair's slot is at the front-right** ({@link frontFrame}).
 *
 * The pair alone is not enough — ZBLS both inserts the pair and orients the edges, so the
 * same pair position with a different edge-orientation state is a different case. And the
 * set's own full-facelet signature is too much: it pins the last-layer permutation that OLL
 * and PLL still have to fix, so it never matches a live state.
 *
 * Do not quote a recognition-match count as if it were a solve count: a match says a key was
 * found, not that it was the right one. That error has been made here three times.
 * `last-slot_test.ts` places every case at every slot and checks it *solves*.
 *
 * Rotation-invariant by construction, since it normalizes the frame first — so it reads the
 * same whether it runs before or after the alignment rotation. The alignment's job is to
 * *emit* that rotation for execution, not to make recognition work.
 */
export function lastSlotSignature(): (s: CubeState) => string {
  return (s) => {
    const t = frontFrame(s);
    if (!t) return "?"; // not a last-slot state; matches no case
    const cs = t.cp.indexOf(FR_CORNER), es = t.ep.indexOf(FR_EDGE);
    return `${cs}.${t.co[cs]}/${es}.${t.eo[es]}/${t.eo.join("")}`;
  };
}

/** {@link lastSlotSignature} for the pair of `slot`, read on a state already in its frame. */
function lastSlotSignatureAt(slot: F2lSlot): (t: CubeState) => string {
  const c = F2L_SLOT[slot].corners[0], e = F2L_SLOT[slot].edges[0];
  return (t) => {
    const cs = t.cp.indexOf(c), es = t.ep.indexOf(e);
    return `${cs}.${t.co[cs]}/${es}.${t.eo[es]}/${t.eo.join("")}`;
  };
}

// A rotation offered as a case, so the phase can emit `y` or `y'` and nothing else. A
// search over the `y` family would also reach `y2` (one move, three amounts), which is
// exactly what must not happen.
const Y_TURNS: CaseLookup = {
  find: () => ({
    id: "align",
    algs: [{ moves: parseAlg("y") }, { moves: parseAlg("y'") }],
  }),
};

/**
 * Bring the one remaining open slot round to the physical front-right, in at most a
 * single `y`.
 *
 * `runPhase` tries the zero-move option first, so this costs nothing when the slot is
 * already there. It yields no candidate at all when the slot is diagonally opposite,
 * dropping its strategy from the race rather than spending a `y2`.
 *
 * `label` is the set's own, since the rotation is part of doing its alg.
 */
export function alignOpenSlotToFront(id = "align", label?: string): AlgorithmicPhase {
  return {
    kind: "algorithmic",
    id,
    label,
    goal: (s) => {
      const open = openSlots(s);
      return open.length === 1 && slotAt(s, open[0]) === "fr";
    },
    cases: Y_TURNS,
    // No AUF: a U turn cannot move a slot, and offering one would only add noise.
    auf: [],
  };
}

/** Bring a *named* slot round to the physical front-right, in at most a single `y`. */
export function alignSlotToFront(
  slot: F2lSlot,
  id = "align",
): AlgorithmicPhase {
  return {
    kind: "algorithmic",
    id,
    goal: (s) => slotAt(s, slot) === "fr",
    cases: Y_TURNS,
    auf: [],
  };
}

/** The ZBLS phase itself: last slot in, every edge oriented. */
function zblsPhase(set: AlgSet, id = "zbls"): AlgorithmicPhase {
  return {
    kind: "algorithmic",
    id,
    label: "ZBLS",
    goal: regionSolvedAndEO(F2L),
    cases: aufInvariantLookup(set, lastSlotSignature()),
    auf: ["U"],
  };
}

/**
 * ZBLS as a `compete` Replacement over a method's F2L step: the two Steps a ZB solve has
 * there, {@link f2lThreePairStep} and then {@link zblsStep} — three pairs, then the fourth
 * with an alg that orients the last-layer edges on the way.
 *
 * The first Step races every order of every three pairs, each required to leave a slot
 * ZBLS can reach: within one `y` of the front. **That is all of them but the diagonal.** A
 * last-slot set constrains the slot's *physical* position, not which cubie pair sits in it,
 * so an FL- or BR-open state is an ordinary FR case after one `y'`/`y` — see
 * {@link lastSlotSignature}, which reads the pair in the frame where its slot is at the
 * front. Only BL, needing a `y2`, is out of reach.
 *
 * That is worth stating because the opposite was concluded here first, from a recognition
 * failure: the old cubie-keyed signature matched none of those states, which was read as "no
 * alg applies". Brute-forced over the whole set on 88 real post-three-insert states, 45 are
 * solvable within a single `y` against the 22 the cubie-keyed signature could see. A
 * recognition miss is not evidence that no alg applies.
 *
 * `compete` rather than `force`: ZBLS costs more moves than a plain insert and pays for
 * itself only in the last layer, so whether it is worth it is a genuine cost question —
 * and the runner judges a compete unit on the *whole* solve, which is exactly that
 * comparison. Opt-in and off by default like every replacement.
 *
 * `region` is the whole F2L step, because the constraint is on the pair *order*: which slot
 * is left open is decided by the three inserts, not by the last one. Its Steps are `f2l` and
 * `zbls`; pair them in the lookahead scope for the first to weigh the second.
 */
export function zblsReplacement(
  zbls: AlgSet,
  eoll: AlgSet,
  f2lCases: Readonly<Record<F2lSlot, CaseLookup>>,
  greedyCases: CaseLookup,
  opts: { id?: string; region?: [string, string]; technique?: string } = {},
): Replacement {
  const key = opts.technique;
  return {
    id: opts.id ?? "zbls",
    label: "ZBLS",
    region: opts.region ?? ["f2l", "f2l"],
    mode: "compete",
    // With `technique`, both Steps are listed once per mirror under that key, which the
    // method declares (values `MIRRORS`); see `mirror.ts`.
    steps: key
      ? [
        ...mirrorSteps(key, "f2l", "F2L-1 (three pairs)", (r) =>
          threePairsFor(r, f2lCases, greedyCases)),
        ...mirrorSteps(key, "zbls", "ZBLS", (mirror) =>
          zblsStep(zbls, eoll, { mirror })),
      ]
      : [f2lThreePairStep(f2lCases, greedyCases), zblsStep(zbls, eoll)],
  };
}

/** Exported for a method that wants to assemble its own last-slot strategy. */
export { zblsPhase };

// --- ZBLS as a core step -------------------------------------------------------
//
// A method built on ZBLS has "three pairs" and "ZBLS" as steps of its own, each with its own
// settings and its own place in the lookahead scope. `zblsReplacement` is the same two Steps
// standing in for a method's whole F2L step.
//
// What the cut must not lose is the guarantee that the second step can always run. Inside one
// strategy, an order that leaves the open slot a `y2` away fails its alignment and drops out
// of the race. Across a step boundary it would already have been committed. Lookahead steers
// around that dead end, but lookahead is the caller's to turn off, so the first step carries
// the condition in its own goal instead.

/**
 * Whether a last-slot alg can take over from here: the cube held upright, at most one slot
 * open, and that slot physically no further than a single `y` from the front-right. No slot
 * open counts — see {@link zblsStep}.
 *
 * Upright, because a few inserts end with the cube tipped over, where no `y` brings a slot
 * to the front. One of 120 solves with lookahead off stopped there before this asked.
 */
export function lastSlotReachable(s: CubeState): boolean {
  if (s.cn[0] !== 0) return false;
  const open = openSlots(s);
  return open.length === 0 || (open.length === 1 && slotAt(s, open[0]) !== "bl");
}

/**
 * The cross's three-pair continuation ("F2L-1") as a core Step, for a method whose next step
 * is a last-slot set: every order of every three pairs, plus a greedy any-order walk, each
 * required to leave a slot {@link lastSlotReachable}.
 *
 * All 24 orders stay in, including those that leave the BL pair: an insert containing a `y`
 * can leave it held somewhere reachable.
 *
 * `endCondition` replaces that requirement and `slots` narrows which pairs go in — ZZ, which
 * cannot rotate, passes {@link frontRightOpen} and the other three slots.
 */
export function f2lThreePairStep(
  cases: Readonly<Record<F2lSlot, CaseLookup>>,
  greedyCases: CaseLookup,
  opts: InsertSequenceOptions & { id?: string; label?: string; slots?: readonly F2lSlot[] } = {},
): Step {
  const endCondition = opts.endCondition ?? lastSlotReachable;
  return {
    id: opts.id ?? "f2l",
    label: opts.label ?? "F2L-1 (three pairs)",
    strategies: [
      ...insertOrderStrategies(cases, {
        branchVariants: false,
        ...opts,
        endCondition,
        take: 3,
      }),
      greedyInsertStrategy(greedyCases, "greedy", { pairs: 3, endCondition }),
    ],
  };
}

/**
 * {@link f2lThreePairStep} leaving a slot a last-slot step at `mirror` can take: within a `y` of
 * the front for `"off"` (the step aligns), else one of the mirror's slots as the cube is held.
 */
export function threePairsFor(
  mirror: Mirror,
  cases: Readonly<Record<F2lSlot, CaseLookup>>,
  greedyCases: CaseLookup,
  opts: { id?: string; label?: string } = {},
): Step {
  return f2lThreePairStep(cases, greedyCases, {
    ...opts,
    endCondition: mirror === "off" ? lastSlotReachable : openWithin(MIRROR_SLOTS[mirror]),
  });
}

/**
 * ZBLS as a core Step: the last slot in and every edge oriented, after
 * {@link f2lThreePairStep}.
 *
 * Two strategies, of which exactly one applies. `zbls` aligns the open slot and inserts the
 * pair. `eoll` is for the fourth pair having gone in by itself: there is no slot to insert
 * into and so no ZBLS case, and the edges are oriented with one of EOLL's three algs.
 *
 * With `mirror` `"left"` or `"all"` it does not rotate: the alg is mirrored onto the open slot
 * as the cube is held, the front-left only or any of the four (see `mirror.ts`). Follow it with
 * {@link threePairsFor} at the same mirror.
 */
export function zblsStep(
  zbls: AlgSet,
  eoll: AlgSet,
  opts: { id?: string; label?: string; mirror?: Mirror } = {},
): Step {
  const mirrored = opts.mirror && opts.mirror !== "off";
  return {
    id: opts.id ?? "zbls",
    label: opts.label ?? "ZBLS",
    strategies: [
      mirrored
        ? {
          id: "zbls",
          label: "ZBLS",
          phases: [{
            kind: "algorithmic",
            id: "zbls",
            goal: regionSolvedAndEO(F2L),
            cases: mirroredLookup(zbls, MIRROR_SLOTS[opts.mirror!], lastSlotSignatureAt),
            auf: ["U"],
            frameRelative: true,
          }],
        }
        : {
          id: "zbls",
          label: "ZBLS",
          phases: [alignOpenSlotToFront("align", "ZBLS"), zblsPhase(zbls)],
        },
      {
        id: "eoll",
        label: "EOLL (last pair already in)",
        phases: [{
          kind: "algorithmic",
          id: "eoll",
          goal: regionSolvedAndEO(F2L),
          cases: eollLookup(eoll),
          auf: ["U"],
        }],
      },
    ],
  };
}

// --- Winter / Summer Variation ------------------------------------------------

/**
 * WV/SV recognition: last-layer orientation, plus the last pair's position.
 *
 * Read *mid-insert*, at the moment the pair is set up on top and about to go in. These
 * algs insert the pair while orienting the last-layer corners, landing on PLL — so
 * recognition keys on the orientation (like OLL) plus the pair setup that distinguishes
 * the pre-insert positions, and must NOT pin the last-layer permutation, which PLL
 * still fixes. The sets' own full-facelet signature does pin it, and so never matches.
 *
 * Read in the frame where the open slot is at the front-right ({@link frontFrame}), like
 * {@link lastSlotSignature}. It used to read the FR *cubies* wherever they were, so it
 * recognized a case only when the FR pair itself was the last one in: with FL or BR last, 0
 * of the 27 WV and 27 SV cases solved, even after the alignment `y`.
 */
export function wvSvSignature(): (s: CubeState) => string {
  const pair = pieceSignature(F2L_SLOT.fr.corners, F2L_SLOT.fr.edges);
  const orientation = orientationSignature();
  return (s) => {
    const t = frontFrame(s);
    return t ? `${orientation(t)}/${pair(t)}` : "?";
  };
}

/**
 * Winter/Summer Variation as a checkpoint Extra: part-way through the last insert,
 * splice an alg that finishes the pair *and* orients the last-layer corners.
 *
 * The runner scans every prefix of the chosen last-slot alg for a point where the pair
 * is set up on top and a WV/SV case is recognized, then races that splice against
 * finishing normally — no hand-placed checkpoints needed.
 *
 * It fires rarely, and the arithmetic is worth stating rather than discovering. WV
 * requires the last-layer **edges already oriented** before the insert, which with F2L
 * otherwise complete happens on about 1 solve in 8 (the four LL edges must have an even
 * number misoriented, giving 8 states, one of which is all-oriented). On top of that the
 * data is authored for the front-right slot, so the last slot has to be there or within
 * a single `y` — hence the alignment phase, which costs nothing when it is already
 * right and drops the extra when a `y2` would be needed.
 *
 * Unlike ZBLS its payoff lands *inside* OLL rather than merely reshaping it: the last
 * layer comes out fully oriented, so the region covers the OLL step outright.
 *
 * A method with no PLL step of its own to land on — one whose last layer is a single ZBLL
 * step — passes `pll`, and the splice finishes the solve with a PLL step of its own:
 * `region: ["zbls", "zbll"]`.
 */
export function wvSvExtra(
  wv: AlgSet,
  sv: AlgSet,
  opts: {
    id?: string;
    region?: [string, string];
    pll?: AlgSet;
    technique?: string;
    /**
     * Whether `off` may bring the open slot to the front-right with a `y` (default true). False
     * for a method that does not rotate (ZZ): `off` then takes the front-right slot only.
     */
    rotate?: boolean;
  } = {},
): Extra {
  const sig = wvSvSignature();
  const goal = (s: CubeState) => regionSolved(F2L)(s) && llOriented(s);
  const orientation = orientationSignature();
  const sigAt = (slot: F2lSlot) => {
    const pair = pieceSignature(F2L_SLOT[slot].corners, F2L_SLOT[slot].edges);
    return (t: CubeState) => `${orientation(t)}/${pair(t)}`;
  };
  /**
   * The WV/SV step at `mirror`: aligned by a `y` for off (unless the method does not rotate),
   * else mirrored with no rotation.
   */
  const wvSvAt = (mirror: Mirror): Step => ({
    id: "wvSv",
    label: "WV/SV",
    strategies: [{
      id: "wvSv",
      phases: mirror === "off" && opts.rotate !== false
        ? [
          alignOpenSlotToFront("wvSvAlign", "WV/SV"),
          {
            kind: "algorithmic",
            id: "wvSv",
            label: "WV/SV",
            // The pair goes in AND the last layer ends fully oriented, so the next
            // thing is PLL.
            goal,
            cases: fallThrough(aufInvariantLookup(wv, sig), aufInvariantLookup(sv, sig)),
            auf: ["U"],
          },
        ]
        : [{
          kind: "algorithmic",
          id: "wvSv",
          goal,
          cases: fallThrough(
            mirroredLookup(wv, MIRROR_SLOTS[mirror], sigAt),
            mirroredLookup(sv, MIRROR_SLOTS[mirror], sigAt),
          ),
          auf: ["U"],
          frameRelative: true,
        }],
    }],
  });
  return {
    id: opts.id ?? "winterSummerVariation",
    label: "Winter/Summer Variation",
    region: opts.region ?? ["f2l", "oll"],
    // `compete`, not `force`. This is an opportunistic shortcut, so "use it only if it
    // helps" is exactly right — and it is not always cheaper: splicing WV mid-insert
    // buys a solved OLL but spends a longer insert to get it, which does not always
    // repay. Forced, it fired and made a measured solve worse (55.75 -> 58.58).
    mode: "compete",
    trigger: { kind: "checkpoint" },
    // With `technique`, the WV/SV step is listed once per mirror under that key, which the
    // method declares (values `MIRRORS`); see `mirror.ts`.
    steps: [
      ...(opts.technique ? mirrorSteps(opts.technique, "wvSv", "WV/SV", wvSvAt) : [wvSvAt("off")]),
      ...(opts.pll ? [pllStep(opts.pll)] : []),
    ],
  };
}
