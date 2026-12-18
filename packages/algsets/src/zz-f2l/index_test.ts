import { assert, assertEquals } from "@std/assert";
import {
  applyAlg,
  applyMoves,
  centersSolved,
  type CubeState,
  normalizeOrientation,
  pieceSignature,
  regionSolved,
  solvedCube,
} from "@moishy/cubing-core";
import { assertValidAlgSet } from "../validate.ts";
import { type F2lSlot, zzF2lBySlot } from "./index.ts";

const SLOTS: F2lSlot[] = ["fr", "fl", "bl", "br"];
const SC: Record<F2lSlot, number> = { fr: 4, fl: 5, bl: 6, br: 7 };
const SE: Record<F2lSlot, number> = { fr: 8, fl: 9, bl: 10, br: 11 };
const CROSS = [4, 5, 6, 7];
const AUFS = ["", "U", "U2", "U'"];
const oriented = (s: CubeState) => normalizeOrientation(s).eo.every((o) => o === 0);
/** The cross, `slot`, and every slot in `keep` solved, with every edge oriented. */
const goal = (slot: F2lSlot, keep: F2lSlot[]) => {
  const solved = regionSolved({
    corners: [SC[slot], ...keep.map((k) => SC[k])],
    edges: [...CROSS, SE[slot], ...keep.map((k) => SE[k])],
  });
  return (s: CubeState) => solved(s) && oriented(s);
};
const slotOf = (table: Record<F2lSlot, number>, pos: number) => SLOTS.find((k) => table[k] === pos);
/** The slots other than `slot` that the pair's pieces do not sit in. */
const untouched = (slot: F2lSlot, s: CubeState) => {
  const c = slotOf(SC, s.cp.indexOf(SC[slot])), e = slotOf(SE, s.ep.indexOf(SE[slot]));
  return SLOTS.filter((k) => k !== slot && k !== c && k !== e);
};

Deno.test("zz-f2l is structurally valid, 83 cases in every slot", () => {
  for (const slot of SLOTS) {
    assertValidAlgSet(zzF2lBySlot[slot]);
    assertEquals(zzF2lBySlot[slot].cases.length, 83, slot);
  }
});

// Every alg must preserve edge orientation: that is the whole point of ZZ F2L.
Deno.test("every alg leaves edge orientation intact", () => {
  for (const slot of SLOTS) {
    for (const c of zzF2lBySlot[slot].cases) {
      for (const v of c.algs) assert(oriented(applyMoves(solvedCube(), v.moves)), `${c.id}`);
    }
  }
});

// The primary is what a case is recognized from, so it must solve the case with every slot
// the pair is not in left alone: then recognition puts the case where the algs apply.
Deno.test("every primary derives a fixed-frame state: cross in, other slots untouched", () => {
  const bad: string[] = [];
  for (const slot of SLOTS) {
    for (const c of zzF2lBySlot[slot].cases) {
      const r = zzF2lBySlot[slot].recognitionState(c.id);
      if (!centersSolved(r)) bad.push(`${c.id}: centres`);
      if (!oriented(r)) bad.push(`${c.id}: an edge flipped`);
      const keep = untouched(slot, r);
      const rest = regionSolved({
        corners: keep.map((k) => SC[k]),
        edges: [...CROSS, ...keep.map((k) => SE[k])],
      });
      if (!rest(r)) bad.push(`${c.id}: disturbs the cross or another slot`);
    }
  }
  assertEquals(bad, []);
});

Deno.test("cases are distinct under the pair signature, up to AUF", () => {
  for (const slot of SLOTS) {
    const sig = pieceSignature([SC[slot]], [SE[slot]]);
    const seen = new Map<string, string>();
    for (const c of zzF2lBySlot[slot].cases) {
      const r = zzF2lBySlot[slot].recognitionState(c.id);
      const key = AUFS.map((a) => sig(a ? applyAlg(r, a) : r)).sort()[0];
      assertEquals(seen.get(key), undefined, `${c.id} collides with ${seen.get(key)}`);
      seen.set(key, c.id);
    }
  }
});

// Over the state space, not the stored cases: every place the pair's corner (8 slots, 3
// twists) and oriented edge (8 slots) can be, in every slot, has an alg that solves it with
// the cross, edge orientation and every slot the pair is not in intact, at some pre-AUF.
Deno.test("every pair placement after an EOCross is solved, in every slot", () => {
  const missing: string[] = [];
  for (const slot of SLOTS) {
    const algs = zzF2lBySlot[slot].cases.flatMap((c) => c.algs.map((v) => v.moves));
    for (let cp = 0; cp < 8; cp++) {
      for (let co = 0; co < 3; co++) {
        for (const ep of [0, 1, 2, 3, 8, 9, 10, 11]) {
          const s = solvedCube();
          const ic = s.cp.indexOf(SC[slot]);
          [s.cp[ic], s.cp[cp]] = [s.cp[cp], s.cp[ic]];
          s.co[cp] = co;
          const ie = s.ep.indexOf(SE[slot]);
          [s.ep[ie], s.ep[ep]] = [s.ep[ep], s.ep[ie]];
          if (cp === SC[slot] && co === 0 && ep === SE[slot]) continue;
          const g = goal(slot, untouched(slot, s));
          const ok = AUFS.some((a) => {
            const t = a ? applyAlg(s, a) : s;
            return algs.some((m) => g(applyMoves(t, m)));
          });
          if (!ok) missing.push(`${slot}: corner ${cp}/${co}, edge ${ep}`);
        }
      }
    }
  }
  assertEquals(missing, []);
});
