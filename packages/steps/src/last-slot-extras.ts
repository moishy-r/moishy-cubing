// Shortcuts for a last slot that is half done, as checkpoint Extras.
//
// With every edge oriented (ZZ and APB always, CFOP and ZB when it happens), a last slot that
// happens to be half done has algs of its own:
//
// - **BLE**: the slot's corner is solved and its edge is in the U layer. One alg inserts the edge
//   and orients the last-layer corners; PLL follows.
// - **EJLS**: the slot's edge is solved and its corner is in place but twisted. One alg twists it
//   and orients the last-layer corners; PLL follows.
// - **COLL + L5EP** (ZZ-Zipper): the slot's corner is solved and its edge is in the U layer. COLL
//   solves the corners, leaving the slot's edge where it was, then L5EP permutes the last five
//   edges and the cube is solved.
//
// Each is a situational checkpoint Extra (`at: "phase"`): it fires only where the last slot is
// handed over half done, between two inserts of a route the step raced — typically because the
// solver left the slot whose corner was already home for last. It never splits an insert that
// merely passes through such a state on its way. Unlike Winter/Summer Variation, which takes over
// part of an insert, these replace the last insert outright. In `compete` mode a splice is raced
// against finishing normally; in `force` mode it is taken whenever its case comes up. Each of its Steps is an ordinary
// Step with its own segment: COLL and L5EP are two, as are BLE and the PLL after it where the
// region ends on a one-look last layer.
//
// The sets are authored for the front-right slot. `mirror` (see `mirror.ts`) says how another is
// taken: `off` brings it to the front-right with a `y`, or, with `rotate: false` (ZZ, whose edge
// orientation a `y` would break, and APB, whose last slot is fixed), takes the front-right only;
// `left` and `all` mirror the alg onto the open slot instead.

import type { AlgSet } from "@moishy/algsets";
import {
  type AlgorithmicPhase,
  type CaseLookup,
  type CubeState,
  type Extra,
  isSolved,
  regionSolved,
  type Step,
} from "@moishy/cubing-core";
import { collLookup, cornersSolved, llOriented, pllStep } from "./last-layer.ts";
import { alignOpenSlotToFront, frontFrame, lastSlotReachable } from "./last-slot.ts";
import { F2L, F2L_SLOT, type F2lSlot } from "./f2l.ts";
import { heldOpenSlot, type Mirror, MIRROR_SLOTS, mirroredLookup, mirrorSteps } from "./mirror.ts";

/** Options shared by the half-done last-slot Extras. */
export interface LastSlotExtraOptions {
  /** The Extra's id; each has its own default. */
  id?: string;
  /** Core-step region it finishes, e.g. CFOP's `["f2l", "oll"]` or ZZ's `["zzF2l", "zbll"]`. */
  region: [string, string];
  /**
   * For BLE and EJLS: a PLL step of their own, for a region that ends on a one-look last layer
   * (ZBLL) rather than on the step before PLL.
   */
  pll?: AlgSet;
  /** A mirror technique key the method declares: the steps are then listed once per value. */
  technique?: string;
  /**
   * Whether `off` may bring the open slot to the front-right with a `y` (default true). False
   * for a method that does not rotate: `off` then takes the front-right slot only.
   */
  rotate?: boolean;
}

const LL = [0, 1, 2, 3];
const piecesOf = (slot: F2lSlot) => ({ c: F2L_SLOT[slot].corners[0], e: F2L_SLOT[slot].edges[0] });

/** BLE and EJLS at `slot`: the slot's pair, and the twist and flip of everything they orient. */
const orientedAt = (slot: F2lSlot) => (t: CubeState) => {
  const { c, e } = piecesOf(slot);
  const cs = t.cp.indexOf(c);
  return `${cs}.${t.co[cs]}/${t.ep.indexOf(e)}/${[...LL, c].map((p) => t.co[p]).join("")}/${
    [...LL, e].map((p) => t.eo[p]).join("")
  }`;
};

/** L5EP at `slot`: the corners, and which of the five edges is where. */
const l5epAt = (slot: F2lSlot) => (t: CubeState) => {
  const { c, e } = piecesOf(slot);
  return `${[...LL, c].map((p) => `${t.cp[p]}.${t.co[p]}`).join(",")}/${
    [...LL, e].map((p) => `${t.ep[p]}.${t.eo[p]}`).join(",")
  }`;
};

/** F2L solved and the last layer oriented: what BLE and EJLS leave for PLL. */
const f2lAndLlOriented = (s: CubeState) => regionSolved(F2L)(s) && llOriented(s);

/**
 * The phases for one of these sets at `mirror`: a `y` to the front-right first, when `off` may
 * rotate, then the alg, recognized on the open slot as the cube is held.
 */
function slotPhases(
  id: string,
  label: string,
  set: AlgSet,
  goal: (s: CubeState) => boolean,
  sigAt: (slot: F2lSlot) => (t: CubeState) => string,
  mirror: Mirror,
  rotate: boolean,
): AlgorithmicPhase[] {
  const aligned = rotate && mirror === "off";
  const main: AlgorithmicPhase = {
    kind: "algorithmic",
    id,
    label,
    goal,
    cases: mirroredLookup(set, aligned ? ["fr"] : MIRROR_SLOTS[mirror], sigAt),
    auf: ["U"],
    frameRelative: true,
  };
  return aligned ? [alignOpenSlotToFront(`${id}Align`, label), main] : [main];
}

/** One Step, or one per mirror value under `opts.technique`. */
function versions(
  opts: LastSlotExtraOptions,
  id: string,
  label: string,
  make: (mirror: Mirror) => Step,
): Step[] {
  return opts.technique ? mirrorSteps(opts.technique, id, label, make) : [make("off")];
}

function oneStep(id: string, label: string, phases: AlgorithmicPhase[]): Step {
  return { id, label, strategies: [{ id, label, phases }] };
}

function extra(id: string, label: string, opts: LastSlotExtraOptions, steps: Step[]): Extra {
  return {
    id: opts.id ?? id,
    label,
    region: opts.region,
    // Situational: used only when its case comes up, and by default only where that beats
    // finishing normally. `force` takes it whenever it comes up.
    mode: "compete",
    trigger: { kind: "checkpoint", at: "phase" },
    steps,
  };
}

/** BLE: the slot's corner solved and its edge in the U layer; insert it and orient the corners. */
export function bleExtra(ble: AlgSet, opts: LastSlotExtraOptions): Extra {
  const rotate = opts.rotate ?? true;
  return extra("ble", "BLE", opts, [
    ...versions(
      opts,
      "ble",
      "BLE",
      (m) =>
        oneStep(
          "ble",
          "BLE",
          slotPhases("ble", "BLE", ble, f2lAndLlOriented, orientedAt, m, rotate),
        ),
    ),
    ...(opts.pll ? [pllStep(opts.pll)] : []),
  ]);
}

/** EJLS: the slot's edge solved and its corner twisted in place; twist it and orient the corners. */
export function ejlsExtra(ejls: AlgSet, opts: LastSlotExtraOptions): Extra {
  const rotate = opts.rotate ?? true;
  return extra("ejls", "EJLS", opts, [
    ...versions(
      opts,
      "ejls",
      "EJLS",
      (m) =>
        oneStep(
          "ejls",
          "EJLS",
          slotPhases("ejls", "EJLS", ejls, f2lAndLlOriented, orientedAt, m, rotate),
        ),
    ),
    ...(opts.pll ? [pllStep(opts.pll)] : []),
  ]);
}

/**
 * Where L5EP can take over: one slot open, its edge in the U layer and every edge oriented, read
 * where L5EP will read it. For `null` (a `y` to come) that is in the frame with the slot at the
 * front-right, which must be within a `y`: a turn re-labels the slot edge's orientation. Otherwise
 * it is the slot as held, which must be among `slots`.
 */
function l5epReady(slots: readonly F2lSlot[] | null): (s: CubeState) => boolean {
  const ready = (t: CubeState, slot: F2lSlot) =>
    t.eo.every((o) => o === 0) && t.ep.indexOf(piecesOf(slot).e) < 4;
  return (s) => {
    if (slots === null) {
      const t = lastSlotReachable(s) ? frontFrame(s) : null;
      return t !== null && ready(t, "fr");
    }
    const held = heldOpenSlot(s);
    return held !== null && slots.includes(held.slot) && ready(held.view, held.slot);
  };
}

/**
 * COLL + L5EP (ZZ-Zipper): the slot's corner solved and its edge in the U layer. COLL solves the
 * corners, which leaves every F2L position as it was, the slot's edge included; then L5EP. Two
 * Steps. COLL's goal requires a state L5EP can take, so it never commits to one it cannot.
 */
export function collL5epExtra(
  coll: AlgSet,
  pll: AlgSet,
  l5ep: AlgSet,
  opts: LastSlotExtraOptions,
): Extra {
  const rotate = opts.rotate ?? true;
  const cornersLookup: CaseLookup = collLookup(coll, pll);
  return extra("collL5ep", "COLL + L5EP", opts, [
    ...versions(opts, "coll", "COLL", (m) => {
      const ready = l5epReady(rotate && m === "off" ? null : MIRROR_SLOTS[m]);
      return oneStep("coll", "COLL", [{
        kind: "algorithmic",
        id: "coll",
        goal: (s) => cornersSolved(s) && ready(s),
        cases: cornersLookup,
        auf: ["U"],
      }]);
    }),
    ...versions(
      opts,
      "l5ep",
      "L5EP",
      (m) => oneStep("l5ep", "L5EP", slotPhases("l5ep", "L5EP", l5ep, isSolved, l5epAt, m, rotate)),
    ),
  ]);
}
