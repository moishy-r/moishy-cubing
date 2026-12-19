// Last-slot sets on another slot by mirroring rather than rotating.
//
// Every last-slot set here is authored for the front-right slot. A method can reach another
// slot two ways: turn the cube so that slot is at the front-right (a `y`, which ZZ cannot
// afford: it swaps the F/B axis its edge orientation is relative to), or reflect the alg onto
// the slot. A left-right reflection carries front-right to front-left, a front-back one to
// back-right, and both together (a `y2`) to back-left; each keeps the F/B axis, so each keeps
// edge orientation. The sets below are derived from the source set's algs, and their recognition
// derived from those algs in turn, as for any set.
//
// Whether a step mirrors, and onto which slots, is its `mirror`: `off` (the front-right only, or
// whichever slot the method turns there with a `y`), `left` (the front-right, or the front-left
// mirrored), `all` (any slot, mirrored).

import { type AlgSet, defineAlgSet } from "@moishy/algsets";
import {
  type AlgCase,
  applyMoves,
  type AxisSigns,
  type CaseLookup,
  compose,
  type CubeState,
  formatAlg,
  mirrorAlg,
  normalizeOrientation,
  parseAlg,
  solvedCube,
  type Step,
  techniqueSteps,
} from "@moishy/cubing-core";
import { F2L_SLOTS, type F2lSlot, openSlots, slotAt } from "./f2l.ts";

/** Whether a last-slot step mirrors, and onto which slots: see the module comment. */
export type Mirror = "off" | "left" | "all";

/** Every `Mirror` value, in order: the values of a method's mirror technique. */
export const MIRRORS: readonly Mirror[] = ["off", "left", "all"];

/**
 * One version of a step per `Mirror` value, for a method's mirror technique `key` (see `techniqueSteps`
 * in cubing-core): `make` builds the step, or the versions another technique already split it
 * into, for each mirror.
 */
export function mirrorSteps(
  key: string,
  id: string,
  label: string | undefined,
  make: (mirror: Mirror) => Step | Step[],
): Step[] {
  return techniqueSteps(key, id, label, Object.fromEntries(MIRRORS.map((r) => [r, make(r)])));
}

/** The slots each mirror takes. */
export const MIRROR_SLOTS: Readonly<Record<Mirror, readonly F2lSlot[]>> = {
  off: ["fr"],
  left: ["fr", "fl"],
  all: F2L_SLOTS,
};

/** The axis signs that carry the front-right slot onto each slot. */
const TO_SLOT: Record<F2lSlot, AxisSigns> = {
  fr: [1, 1, 1],
  fl: [-1, 1, 1],
  br: [1, 1, -1],
  bl: [-1, 1, -1],
};

/** `set` with every alg carried from the front-right slot onto `slot`, by a mirror or a `y2`. */
export function mirroredToSlot(set: AlgSet, slot: F2lSlot): AlgSet {
  if (slot === "fr") return set;
  return defineAlgSet({
    id: `${set.id}-${slot}`,
    name: `${set.name ?? set.id} (${slot})`,
    cases: set.cases.map((c) => ({
      id: c.id,
      algs: c.algs.map((v) => formatAlg(mirrorAlg(v.moves, TO_SLOT[slot]))),
    })),
  });
}

/**
 * The cube upright and at most one slot open, that one physically among `slots`: where a
 * last-slot step of that mirror can take over, and so the end condition for the pairs before it.
 */
export function openWithin(slots: readonly F2lSlot[]): (s: CubeState) => boolean {
  return (s) => {
    if (s.cn[0] !== 0) return false;
    const open = openSlots(s);
    return open.length === 0 || (open.length === 1 && slots.includes(slotAt(s, open[0])));
  };
}

/**
 * One lookup per slot in `slots`, each asked only for the states `which` assigns to its slot
 * (read on the normalized state); any other state finds nothing.
 */
export function bySlot(
  slots: readonly F2lSlot[],
  make: (slot: F2lSlot) => CaseLookup,
  which: (n: CubeState) => F2lSlot | null,
): CaseLookup {
  const lookups = new Map(slots.map((s) => [s, make(s)]));
  return {
    find(s) {
      const slot = which(normalizeOrientation(s));
      return slot ? lookups.get(slot)?.find(s) ?? null : null;
    },
  };
}

/** The one open slot, if exactly one. */
export function onlyOpen(n: CubeState): F2lSlot | null {
  const open = openSlots(n);
  return open.length === 1 ? open[0] : null;
}

// Each y-power paired with its inverse, as states.
const Y_CONJUGATES: [CubeState, CubeState][] = [["", ""], ["y", "y'"], ["y'", "y"], ["y2", "y2"]]
  .map(([a, b]) => [at(a), at(b)]);
function at(moves: string): CubeState {
  return moves ? applyMoves(solvedCube(), parseAlg(moves)) : solvedCube();
}

/**
 * The one open slot as the cube is **held**, and the state relabelled so that what sits at each
 * physical position reads as that position's own pieces: what an alg applied as held acts on.
 * In ZB and CFOP an insert with a `y` in it can leave the pair of one slot held at another; in
 * ZZ, with no rotations, the two coincide. Null unless the cube is upright with one slot open.
 */
export function heldOpenSlot(s: CubeState): { slot: F2lSlot; view: CubeState } | null {
  if (s.cn[0] !== 0) return null;
  const n = normalizeOrientation(s);
  const open = openSlots(n);
  if (open.length !== 1) return null;
  const slot = slotAt(s, open[0]);
  for (const [y, yInv] of Y_CONJUGATES) {
    const view = compose(compose(y, n), yInv);
    if (openSlots(view)[0] === slot) return { slot, view };
  }
  return null;
}

/**
 * `set` recognized and solved on whichever of `slots` is open as the cube is held: the set
 * mirrored onto that slot ({@link mirroredToSlot}), keyed by `sigAt(slot)` on the held view
 * ({@link heldOpenSlot}). Its phase runs `frameRelative`, so it never adds a rotation.
 *
 * Cases are indexed on the same held view, not on the normalized state as `aufInvariantLookup`
 * does: a case whose alg turns the cube derives a state held turned, and only the held view
 * reads that the same way as a live state with the same pieces in front of the solver.
 */
export function mirroredLookup(
  set: AlgSet,
  slots: readonly F2lSlot[],
  sigAt: (slot: F2lSlot) => (s: CubeState) => string,
): CaseLookup {
  const index = new Map<string, AlgCase>();
  for (const slot of slots) {
    const sig = sigAt(slot);
    const m = mirroredToSlot(set, slot);
    for (const c of m.cases) {
      const r = m.recognitionState(c.id);
      for (const pre of U_STATES) {
        for (const post of U_STATES) {
          const held = heldOpenSlot(compose(compose(pre, r), post));
          if (!held || held.slot !== slot) continue;
          const key = `${slot}:${sig(held.view)}`;
          if (!index.has(key)) index.set(key, c);
        }
      }
    }
  }
  return {
    find(s) {
      const held = heldOpenSlot(s);
      return held ? index.get(`${held.slot}:${sigAt(held.slot)(held.view)}`) ?? null : null;
    },
  };
}

const U_STATES = ["", "U", "U2", "U'"].map(at);
