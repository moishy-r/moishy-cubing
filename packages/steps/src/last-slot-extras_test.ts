import { assert, assertEquals } from "@std/assert";
import {
  applyMoves,
  compose,
  type CubeState,
  type Extra,
  isSolved,
  parseAlg,
  regionSolved,
  runPhase,
  solvedCube,
  type Step,
} from "@moishy/cubing-core";
import { ble } from "@moishy/algsets/ble";
import { collEpll } from "@moishy/algsets/coll-epll";
import { ejls } from "@moishy/algsets/ejls";
import { l5ep } from "@moishy/algsets/l5ep";
import { pll } from "@moishy/algsets/pll";
import { F2L, F2L_SLOT, F2L_SLOTS, type F2lSlot, openSlots } from "./f2l.ts";
import { llOriented } from "./last-layer.ts";
import { bleExtra, collL5epExtra, ejlsExtra } from "./last-slot-extras.ts";
import type { Mirror } from "./mirror.ts";

// Every state each extra can start from, built directly at each slot, run through the extra's
// real Steps: its alignment, its mirrored lookup, and for COLL + L5EP both Steps in turn. So "the
// set covers every case at every slot it may take" is checked end to end.

const parity = (p: number[]) => {
  let n = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) n++;
  return n & 1;
};
function perms(a: number[]): number[][] {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]));
}
/** Twists of the four last-layer corners. */
const LL_TWISTS = Array.from(
  { length: 81 },
  (_, n) => [n % 3, Math.floor(n / 3) % 3, Math.floor(n / 9) % 3, Math.floor(n / 27) % 3],
);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * The cube with the last layer's corners `corners` twisted `twists`, the slot's corner twisted
 * `slotTwist` in place, and the four last-layer edges plus the slot's edge at the U positions and
 * the slot as `edges` gives (8 standing for the slot's edge); parity fixed with two U edges.
 */
function at(
  slot: F2lSlot,
  corners: number[],
  twists: number[],
  slotTwist: number,
  edges: number[],
): CubeState {
  const { corners: [c], edges: [e] } = F2L_SLOT[slot];
  const s = solvedCube();
  corners.forEach((k, i) => (s.cp[i] = k, s.co[i] = twists[i]));
  s.co[c] = slotTwist;
  [0, 1, 2, 3, e].forEach((p, i) => s.ep[p] = edges[i] === 8 ? e : edges[i]);
  if (parity(s.cp) !== parity(s.ep)) {
    const [a, b] = [0, 1, 2, 3].filter((p) => s.ep[p] < 4);
    [s.ep[a], s.ep[b]] = [s.ep[b], s.ep[a]];
  }
  return s;
}
/** The four last-layer edges with the slot's edge put at U position `u`, the displaced one in the slot. */
const edgeUp = (u: number) => {
  const e = [0, 1, 2, 3, 8];
  [e[u], e[4]] = [8, e[u]];
  return e;
};

const bleStates = (slot: F2lSlot) =>
  LL_TWISTS.filter((t) => sum(t) % 3 === 0).flatMap((t) =>
    [0, 1, 2, 3].map((u) => at(slot, [0, 1, 2, 3], t, 0, edgeUp(u)))
  );
const ejlsStates = (slot: F2lSlot) =>
  [1, 2].flatMap((tw) =>
    LL_TWISTS.filter((t) => (sum(t) + tw) % 3 === 0).map((t) =>
      at(slot, [0, 1, 2, 3], t, tw, [0, 1, 2, 3, 8])
    )
  );
const collStates = (slot: F2lSlot) =>
  perms([0, 1, 2, 3]).flatMap((corners) =>
    LL_TWISTS.filter((t) => sum(t) % 3 === 0).flatMap((t) =>
      [0, 1, 2, 3].map((u) => at(slot, corners, t, 0, edgeUp(u)))
    )
  );

/** Each state turned round the U-D axis, as the cube is relabelled, so its open slot is `slot`. */
function turnedTo(slot: F2lSlot, states: CubeState[]): CubeState[] {
  return states.map((s) => {
    for (const [y, yInv] of Y_PAIRS) {
      const t = compose(compose(yInv, s), y);
      if (openSlots(t).length === 1 && openSlots(t)[0] === slot) return t;
    }
    throw new Error(`no turn takes the open slot to ${slot}`);
  });
}
const Y_PAIRS = [["y", "y'"], ["y'", "y"], ["y2", "y2"], ["", ""]].map(([a, b]) =>
  [a, b].map((m) => m ? applyMoves(solvedCube(), parseAlg(m)) : solvedCube())
);

/** The extra's Steps for `mirror`: each Step's version, listed under technique `m`. */
const stepsFor = (extra: Extra, mirror: Mirror) =>
  extra.steps.filter((s) => !s.technique || s.technique.m === mirror);

/** Runs the Steps in turn, each by its first strategy that finishes; then checks `goal`. */
function solves(steps: Step[], s: CubeState, goal: (s: CubeState) => boolean): boolean {
  let cur = s;
  for (const step of steps) {
    let next: CubeState | null = null;
    for (const strategy of step.strategies) {
      let c: CubeState | null = cur;
      for (const phase of strategy.phases) {
        const seg = runPhase(phase, c!);
        c = seg ? seg.endState : null;
        if (!c) break;
      }
      if (c) {
        next = c;
        break;
      }
    }
    if (!next) return false;
    cur = next;
  }
  return goal(cur);
}

const llDone = (s: CubeState) => regionSolved(F2L)(s) && llOriented(s);
const unsolved = (steps: Step[], states: CubeState[], goal: (s: CubeState) => boolean) =>
  states.filter((s) => !solves(steps, s, goal)).length;

const CASES = [
  {
    name: "BLE",
    extra: bleExtra(ble, { region: ["a", "b"], technique: "m" }),
    states: bleStates,
    goal: llDone,
  },
  {
    name: "BLE without rotating",
    extra: bleExtra(ble, { region: ["a", "b"], technique: "m", rotate: false }),
    states: bleStates,
    goal: llDone,
  },
  {
    name: "EJLS",
    extra: ejlsExtra(ejls, { region: ["a", "b"], technique: "m" }),
    states: ejlsStates,
    goal: llDone,
  },
  {
    name: "EJLS without rotating",
    extra: ejlsExtra(ejls, { region: ["a", "b"], technique: "m", rotate: false }),
    states: ejlsStates,
    goal: llDone,
  },
  {
    name: "COLL + L5EP",
    extra: collL5epExtra(collEpll, pll, l5ep, { region: ["a", "b"], technique: "m" }),
    states: collStates,
    goal: isSolved,
  },
  {
    name: "COLL + L5EP without rotating",
    extra: collL5epExtra(collEpll, pll, l5ep, {
      region: ["a", "b"],
      technique: "m",
      rotate: false,
    }),
    states: collStates,
    goal: isSolved,
  },
];

for (const { name, extra, states, goal } of CASES) {
  const rotates = !name.endsWith("without rotating");
  Deno.test(`${name}: mirrored to all, every state at every slot is solved`, () => {
    for (const slot of F2L_SLOTS) {
      assertEquals(unsolved(stepsFor(extra, "all"), states(slot), goal), 0, slot);
    }
  });
  Deno.test(`${name}: mirrored left, the front slots and no back one`, () => {
    for (const slot of ["fr", "fl"] as const) {
      assertEquals(unsolved(stepsFor(extra, "left"), states(slot), goal), 0, slot);
    }
    for (const slot of ["br", "bl"] as const) {
      assertEquals(
        unsolved(stepsFor(extra, "left"), states(slot), goal),
        states(slot).length,
        slot,
      );
    }
  });
  Deno.test(`${name}: off, ${rotates ? "within a y of the front-right" : "the front-right only"}`, () => {
    const off = stepsFor(extra, "off");
    if (!rotates) {
      for (const slot of F2L_SLOTS) {
        const n = unsolved(off, states(slot), goal);
        assertEquals(n, slot === "fr" ? 0 : states(slot).length, slot);
      }
      return;
    }
    // A `y` takes the case round with it: front-right cases turned onto a slot within a `y` of
    // the front-right are solved, which is a different set of states from the same case mirrored
    // there (a turn re-labels the slot edge's orientation; a mirror does not).
    for (const slot of ["fr", "fl", "br"] as const) {
      assertEquals(unsolved(off, turnedTo(slot, states("fr")), goal), 0, slot);
    }
    // The back-left needs a `y2`. Only a step whose own alg turns the cube can still get there:
    // a few COLL algs end on a `y2`, leaving the back-left slot held at the front-right.
    const bl = states("fr").length - unsolved(off, turnedTo("bl", states("fr")), goal);
    assert(bl < states("fr").length / 20, `${bl} back-left states solved`);
  });
}

Deno.test("each extra's steps are its own, in order", () => {
  const names = (e: Extra) => [...new Set(e.steps.map((s) => s.id))];
  assertEquals(names(bleExtra(ble, { region: ["a", "b"] })), ["ble"]);
  assertEquals(names(bleExtra(ble, { region: ["a", "b"], pll })), ["ble", "pll"]);
  assertEquals(names(ejlsExtra(ejls, { region: ["a", "b"], pll })), ["ejls", "pll"]);
  assertEquals(names(collL5epExtra(collEpll, pll, l5ep, { region: ["a", "b"] })), ["coll", "l5ep"]);
  const e = collL5epExtra(collEpll, pll, l5ep, { region: ["a", "b"] });
  assert(e.trigger.kind === "checkpoint" && e.mode === "compete");
});
