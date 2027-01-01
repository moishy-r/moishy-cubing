// F2L: the four first-two-layers slots, and the pieces every F2L step is built from.
//
// The step itself lives in ./f2l-order.ts (`f2lOrderedStep`): one Step whose strategies
// are the 24 pair orders plus a greedy any-order walk. This module supplies what those
// strategies are made of:
//
//   * slot geometry, tracked by *cubie*, so a mid-solve rotation never changes which pair
//     a phase is talking about; {@link slotAt} maps back to the physical position for
//     display, which is what a solver holding the cube sees;
//   * the count goal {@link f2lGoal} — "the cross is intact and at least N slots are
//     solved" — so for the greedy walk any slot may be the one that advances it, and an
//     Advanced F2L alg that frees a trapped piece without netting a slot is rejected;
//   * the per-slot lookups ({@link f2lSlotLookups}) and their merge ({@link f2lLookup}),
//     whose case offers every slot's algs at once, so `runPhase`'s "try every alg, keep
//     the cheapest that reaches the goal" is the pair race.
//
// Every insert is one alg. There is no search to fall back on and none is needed: the `f2l`,
// `advanced-f2l` and `generated-f2l` sets together hold an alg for every place a pair's two
// pieces can be, in every slot, up to AUF, and it leaves every other finished pair alone
// (proved exhaustively in ./f2l_test.ts). Pass a method's F2L all three, or a set that covers
// as much: a pair with no case is a step with no answer.
//
// A slot that is already solved costs nothing: `runPhase` treats a phase whose goal is met
// as a zero-move skip.

import { type AlgSet, regionLookup } from "@moishy/algsets";
import {
  type AlgCase,
  type AlgVariant,
  applyMoves,
  type CaseLookup,
  compose,
  type CubeState,
  homingRotation,
  invert,
  type PieceRegion,
  pieceSignature,
  regionSolved,
  solvedCube,
} from "@moishy/cubing-core";
import { CROSS } from "./blocks.ts";

/** The four F2L slots, named by their home position in the fixed frame. */
export type F2lSlot = "fr" | "fl" | "bl" | "br";

/** Every slot, in a fixed canonical order. */
export const F2L_SLOTS: readonly F2lSlot[] = ["fr", "fl", "bl", "br"];

/**
 * The order slots are *offered* in when several could be solved — back slots first.
 *
 * This is a real solving preference, not a formality. Where two slots are equally
 * cheap, filling a back one is better: it leaves the FRONT slots open, and those are
 * the ones you can see. Keeping a back slot open puts the next pair in your blind spot.
 *
 * It costs nothing to implement because `runPhase` replaces its best candidate only on
 * a strict improvement, so the first-offered wins a tie — and ties are common here
 * rather than hypothetical, since mirrored algs are exactly equal under the cost model
 * (`R U R'` and `L' U' L` are both 0.8 + 1.0 + 0.8).
 *
 * It also happens to line up with what a last-slot alg set wants: solving the back
 * slots early leaves a FRONT slot last, and the front slots are the ones that are at
 * most a single `y` from FR, where sets like `zbls` are authored. BL — the one that
 * would need a `y2` — is the first to be filled, not the last.
 */
export const F2L_OFFER_ORDER: readonly F2lSlot[] = ["bl", "br", "fr", "fl"];

/** The corner and edge each slot holds (Kociemba indices). */
export const F2L_SLOT: Readonly<Record<F2lSlot, PieceRegion>> = {
  fr: { corners: [4], edges: [8] }, // DFR + FR
  fl: { corners: [5], edges: [9] }, // DLF + FL
  bl: { corners: [6], edges: [10] }, // DBL + BL
  br: { corners: [7], edges: [11] }, // DRB + BR
};

/** The whole first two layers: the cross plus all four slots. */
export const F2L: PieceRegion = {
  corners: [4, 5, 6, 7],
  edges: [4, 5, 6, 7, 8, 9, 10, 11],
};

const slotSolvedFns = Object.fromEntries(
  F2L_SLOTS.map((s) => [s, regionSolved(F2L_SLOT[s])]),
) as Record<F2lSlot, (s: CubeState) => boolean>;

/** True iff `slot` holds its own corner and edge, correctly oriented. */
export function slotSolved(slot: F2lSlot): (s: CubeState) => boolean {
  return slotSolvedFns[slot];
}

/** How many of the four slots are solved. */
export function solvedSlotCount(s: CubeState): number {
  let n = 0;
  for (const slot of F2L_SLOTS) if (slotSolvedFns[slot](s)) n++;
  return n;
}

/** The slots still open, in fixed order. */
export function openSlots(s: CubeState): F2lSlot[] {
  return F2L_SLOTS.filter((slot) => !slotSolvedFns[slot](s));
}

/**
 * Where a slot's pair currently *is*, as a physical position — for display.
 *
 * A slot is identified internally by the cubies it holds, so a mid-solve rotation
 * never changes which pair a step means. But a solver holding a cube that an alg's
 * `y` has turned sees the "back-right" pair sitting at back-left, so anything shown
 * to a human should be named by position. This maps the one to the other: given the
 * live state, the physical slot that `slot`'s home currently occupies.
 */
export function slotAt(s: CubeState, slot: F2lSlot): F2lSlot {
  // The centers say how the cube is held. Reproduce that orientation on a solved
  // cube and read off where this slot's own corner sits: that is the physical
  // position a solver sees it in.
  const back = homingRotation(s);
  if (back.length === 0) return slot;
  const held = applyMoves(solvedCube(), invert(back));
  const position = held.cp.indexOf(F2L_SLOT[slot].corners[0]);
  return F2L_SLOTS.find((k) => F2L_SLOT[k].corners[0] === position) ?? slot;
}

/**
 * Recognition key for one slot: where the pair's two pieces are, and nothing else.
 *
 * Deliberately *not* keyed on what currently occupies the slot. Doing so looks
 * attractive — a few Advanced cases have their pair in an ordinary position and are
 * "advanced" only because a foreign piece blocks the slot, so they share a pair
 * signature with a plain case — but it is wrong twice over:
 *
 *   * It is unnecessary. That blocker always belongs to another, still-unsolved slot,
 *     so evicting it costs nothing, and the plain alg does exactly that while placing
 *     the pair. Measured: of the 42 advanced FR cases, 6 share a pair position with a
 *     plain case and the plain alg solves all 6.
 *   * It breaks every pair but the last. Both sets' recognition states have the other
 *     three slots solved, so the slot's occupant is always a U-layer cubie there —
 *     while in a live post-cross state it is usually another slot's piece, a value no
 *     stored case has. Keying on it stalled 7 of 10 real scrambles on the FIRST pair.
 *
 * So the two sets are *merged* per position rather than chained: both algs become
 * variants of the same case and the cost race picks between them.
 */
export function slotSignature(slot: F2lSlot): (s: CubeState) => string {
  return pieceSignature(F2L_SLOT[slot].corners, F2L_SLOT[slot].edges);
}

/**
 * Merges per-slot lookups into one, returning a synthetic case whose `algs` are every
 * slot's candidates for the live state.
 *
 * This is what makes "check all four pairs, take the cheapest" work with no new
 * mechanism: `runPhase` already tries every alg a case carries and keeps the cheapest
 * that reaches the goal, so handing it all four slots' options *is* the race. Each
 * variant is tagged `"<slot>:<caseId>"` in `source`, so the chosen one is still
 * traceable back to the slot and case it came from.
 */
export function anySlotLookup(bySlot: Partial<Record<F2lSlot, CaseLookup>>): CaseLookup {
  return {
    find(state) {
      const algs: AlgVariant[] = [];
      // Back slots first, so they win a tie — see F2L_OFFER_ORDER.
      for (const slot of F2L_OFFER_ORDER) {
        const lookup = bySlot[slot];
        if (!lookup) continue;
        const hit = lookup.find(state);
        if (!hit) continue;
        for (const v of hit.algs) algs.push({ ...v, source: `${slot}:${hit.id}` });
      }
      return algs.length === 0 ? null : { id: "f2l", algs } satisfies AlgCase;
    },
  };
}

/** The slot and case id a chosen variant came from (see {@link anySlotLookup}). */
export function variantSlot(v: AlgVariant): { slot: F2lSlot; caseId: string } | null {
  const [slot, ...rest] = (v.source ?? "").split(":");
  if (!F2L_SLOTS.includes(slot as F2lSlot) || rest.length === 0) return null;
  return { slot: slot as F2lSlot, caseId: rest.join(":") };
}

/**
 * Goal after `n` F2L inserts: the cross intact, and at least `n` slots solved.
 *
 * Count-based rather than slot-specific, which is what lets the pairs be solved in
 * whatever order is cheapest for this scramble. It also makes a wrong answer
 * impossible to accept: an alg that fills one slot by emptying another nets zero and
 * simply fails the goal.
 */
export function f2lGoal(n: number): (s: CubeState) => boolean {
  const crossSolved = regionSolved(CROSS);
  return (s) => crossSolved(s) && solvedSlotCount(s) >= n;
}

/**
 * One lookup per slot, each offering every set's algs for that pair's position.
 *
 * The sets are *merged* rather than chained: several can offer an alg for the same pair
 * position (a plain one and a shorter Advanced one), both correct, and the cost race
 * should see both. Chaining would let the first-listed set shadow the other. See
 * {@link slotSignature}.
 *
 * A pair is looked up as the cube is *held*. After an insert that turned the cube by a `y`, the
 * pair needs the algs of the slot it now sits at ({@link slotAt}), on a state named from that
 * hold. Looking it up by its home slot would give algs that only work once the cube is turned
 * back, so every pair after a rotation would cost another one.
 *
 * A step that does not care which pair it takes wants {@link f2lLookup}, the merge of
 * all four. A step that has *named* its slot — the exhaustive pair-order search — wants
 * the one lookup, which is both more meaningful and about four times less work per
 * recognition.
 */
export function f2lSlotLookups(
  sets: readonly Readonly<Record<F2lSlot, AlgSet>>[],
): Record<F2lSlot, CaseLookup> {
  const byPosition: Partial<Record<F2lSlot, CaseLookup>> = {};
  for (const slot of F2L_SLOTS) {
    const sig = slotSignature(slot);
    const lookups = sets.map((bySet) => regionLookup(bySet[slot], sig));
    byPosition[slot] = lookups.length === 1 ? lookups[0] : {
      find(s) {
        const algs: AlgVariant[] = [];
        let id = "";
        for (const l of lookups) {
          const hit = l.find(s);
          if (!hit) continue;
          if (!id) id = hit.id;
          algs.push(...hit.algs);
        }
        return algs.length === 0 ? null : { id, algs } satisfies AlgCase;
      },
    };
  }
  return Object.fromEntries(F2L_SLOTS.map((slot) => [slot, {
    find: (s: CubeState) => byPosition[slotAt(s, slot)]!.find(asHeld(s)),
  }])) as Record<F2lSlot, CaseLookup>;
}

/** The same cube with its pieces named from how it is held, so that its centers are home. */
function asHeld(s: CubeState): CubeState {
  return compose(applyMoves(solvedCube(), homingRotation(s)), s);
}

/**
 * The lookup an F2L step uses when it does not care which pair it takes: all four slots'
 * candidates, merged into one case (see {@link anySlotLookup}).
 *
 * `sets` supplies the per-slot case data, so a method passes its plain F2L set and its
 * advanced one and gets both competing.
 */
export function f2lLookup(sets: readonly Readonly<Record<F2lSlot, AlgSet>>[]): CaseLookup {
  return anySlotLookup(f2lSlotLookups(sets));
}
