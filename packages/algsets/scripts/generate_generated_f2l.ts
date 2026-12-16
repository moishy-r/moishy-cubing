// Generates packages/algsets/src/generated-f2l/index.ts.
//
// See that module's header for what the set is and why. This script:
//  1. Enumerates every FR pair placement (DFR corner + FR edge anywhere outside the D-layer
//     cross), canonical up to pre-AUF: 167 classes. A case's goal is the cross, FR, and every
//     slot the pair is NOT occupying kept solved; whatever sits in an occupied slot is free.
//  2. For each, a bidirectional search over R L U F u (u = Uw) plus at most one y/y':
//     forward FDEPTH moves from the case, backward BDEPTH moves from every y-rotation of
//     solved (u turns the centres), meeting on a projection of the tracked pieces and the
//     centres. A rotation may sit at the meeting point or at the very start (forward
//     RDEPTH moves after it), so each alg has at most one. Every alg found is verified.
//  3. Ranks candidates by `createAlgSpeedCostModel()`'s `sequenceCost` — trangium's algSpeed
//     plus 1.0 per `u` — and keeps the cheapest.
//  4. Derives the other three slots from the FR pick: FL by mirroring (R<->L, every move
//     inverted), BR by a leading `y`, BL by a leading `y'` on the mirror. Where that would
//     give an alg two rotations (an FR pick with a mid-alg y), the next-cheapest FR alg
//     that stays within one is derived instead. Then, per slot,
//     drops every case some SpeedCubeDB alg (f2l + advanced-f2l, with pre-AUF) already
//     solves — this set fills gaps, it never competes with the source data.
//  5. Writes the four case lists as a `defineAlgSet` module.
//
// Run (about 15 minutes, ~10 GB):
//   deno run --v8-flags=--max-old-space-size=14000 -A packages/algsets/scripts/generate_generated_f2l.ts

import {
  applyAlg,
  applyMove,
  applyMoves,
  createAlgSpeedCostModel,
  type CubeState,
  formatAlg,
  homingRotation,
  invert,
  type Move,
  type MoveFamily,
  parseAlg,
  regionSolved,
  solvedCube,
} from "@moishy/cubing-core";
import { f2lBySlot } from "../src/f2l/index.ts";
import { advancedF2lBySlot } from "../src/advanced-f2l/index.ts";

const OUT = new URL("../src/generated-f2l/index.ts", import.meta.url);
const FDEPTH = 6, RDEPTH = 5, BDEPTH = 5, CAP = 10;
const FAMS: MoveFamily[] = ["R", "L", "U", "F", "u"];
const SPEED = createAlgSpeedCostModel();
const score = (alg: string) => SPEED.sequenceCost!(parseAlg(alg), null);

type Slot = "fr" | "fl" | "bl" | "br";
const SLOTS: Slot[] = ["fr", "fl", "bl", "br"];
const SC: Record<Slot, number> = { fr: 4, fl: 5, bl: 6, br: 7 };
const SE: Record<Slot, number> = { fr: 8, fl: 9, bl: 10, br: 11 };
const CN = "URF UFL ULB UBR DFR DLF DBL DRB".split(" ");
const EN = "UR UF UL UB DR DF DL DB FR FL BL BR".split(" ");
const AUFS = ["", "U", "U2", "U'"];
const CROSS_EDGES = [4, 5, 6, 7];

// --- 1. The 167 FR cases ----------------------------------------------------

const place = (cp: number, co: number, ep: number, eo: number): CubeState => {
  const s = solvedCube();
  const ic = s.cp.indexOf(4);
  [s.cp[ic], s.cp[cp]] = [s.cp[cp], s.cp[ic]];
  s.co[cp] = co;
  const ie = s.ep.indexOf(8);
  [s.ep[ie], s.ep[ep]] = [s.ep[ep], s.ep[ie]];
  s.eo[ep] = eo;
  return s;
};
const where = (s: CubeState, slot: Slot) => {
  const cp = s.cp.indexOf(SC[slot]), ep = s.ep.indexOf(SE[slot]);
  return { cp, co: s.co[cp], ep, eo: s.eo[ep] };
};
const wkey = (w: ReturnType<typeof where>) => `${w.cp}.${w.co}.${w.ep}.${w.eo}`;
const slotOfC = (p: number) => SLOTS.find((k) => SC[k] === p);
const slotOfE = (p: number) => SLOTS.find((k) => SE[k] === p);
const goalFor = (target: Slot, keep: Slot[]) =>
  regionSolved({
    corners: [SC[target], ...keep.map((k) => SC[k])],
    edges: [...CROSS_EDGES, SE[target], ...keep.map((k) => SE[k])],
  });

interface Case {
  s: CubeState;
  keep: Slot[];
  cat: string;
}
const cases: Case[] = [];
const seen = new Set<string>();
for (let cp = 0; cp < 8; cp++) {
  for (let co = 0; co < 3; co++) {
    for (const ep of [0, 1, 2, 3, 8, 9, 10, 11]) {
      for (let eo = 0; eo < 2; eo++) {
        if (cp === 4 && co === 0 && ep === 8 && eo === 0) continue;
        const s = place(cp, co, ep, eo);
        const canon = AUFS.map((a) => wkey(where(a ? applyAlg(s, a) : s, "fr"))).sort()[0];
        if (seen.has(canon)) continue;
        seen.add(canon);
        const cs = slotOfC(cp), es = slotOfE(ep);
        const cO = !!cs && cs !== "fr", eO = !!es && es !== "fr";
        const involved = new Set([cs, es].filter((x): x is Slot => !!x && x !== "fr"));
        const keep = SLOTS.filter((k) => k !== "fr" && !involved.has(k));
        const cat = !cO && !eO
          ? "basic"
          : cO && eO
          ? (cs === es ? "both-same" : "split")
          : cO
          ? "corner"
          : "edge";
        cases.push({ s, keep, cat });
      }
    }
  }
}
console.error(`FR cases: ${cases.length}`);

// --- 2. Search ----------------------------------------------------------------

const MOVES: Move[] = FAMS.flatMap((f) =>
  ([1, 2, 3] as const).map((amount) => ({ family: f, amount }))
);
const AXIS: Record<string, string> = { R: "x", L: "x", U: "y", u: "y", F: "z" };
// Same-axis neighbours: none, except R then L (one order of the commuting pair).
const allowed = (last: Move | null, m: Move) =>
  !last || AXIS[last.family] !== AXIS[m.family] || (last.family === "R" && m.family === "L");
const projFor = (keep: Slot[]) => {
  const cs = [4, ...keep.map((k) => SC[k])], es = [...CROSS_EDGES, 8, ...keep.map((k) => SE[k])];
  return (s: CubeState) => {
    let k = String.fromCharCode(48 + s.cn[0], 48 + s.cn[1], 48 + s.cn[2]);
    for (const c of cs) {
      const p = s.cp.indexOf(c);
      k += String.fromCharCode(65 + p * 3 + s.co[p]);
    }
    for (const e of es) {
      const p = s.ep.indexOf(e);
      k += String.fromCharCode(97 + p * 2 + s.eo[p]);
    }
    return k;
  };
};
const enc = (i: number) => String.fromCharCode(48 + i);
const dec = (p: string) => [...p].map((c) => MOVES[c.charCodeAt(0) - 48]);
type PathMap = Map<string, string[]>;
const push = (map: PathMap, k: string, p: string) => {
  const l = map.get(k);
  if (!l) map.set(k, [p]);
  else if (l.length < CAP) l.push(p);
};
function bfs(starts: CubeState[], depth: number, visit: (s: CubeState, p: string) => void) {
  let frontier: [CubeState, string][] = starts.map((s) => [s, ""]);
  for (const [s, p] of frontier) visit(s, p);
  for (let d = 0; d < depth; d++) {
    const next: [CubeState, string][] = [];
    for (const [s, p] of frontier) {
      const last = p.length ? MOVES[p.charCodeAt(p.length - 1) - 48] : null;
      for (let i = 0; i < MOVES.length; i++) {
        if (!allowed(last, MOVES[i])) continue;
        const t = applyMove(s, MOVES[i]), np = p + enc(i);
        visit(t, np);
        if (d < depth - 1) next.push([t, np]);
      }
    }
    frontier = next;
  }
}
const Y = parseAlg("y")[0], YP = parseAlg("y'")[0];
// Backward maps, one per rotation at the meeting point: the rotated variants undo the
// rotation on each backward state, so a forward hit means S·A·rot·B is solved.
const ROTS: { rot: string; undo: Move | null }[] = [
  { rot: "", undo: null },
  { rot: "y", undo: YP },
  {
    rot: "y'",
    undo: Y,
  },
];
const solvedRots = ["", "y", "y2", "y'"].map((r) => (r ? applyAlg(solvedCube(), r) : solvedCube()));
const backCache = new Map<string, PathMap[]>();
const stripTrailingU = (alg: string) => alg.replace(/( U2| U'| U)+$/, "");

// Every case's candidates, cheapest first: FR takes the first; a derived slot takes the first
// whose derived form still has at most one rotation (see step 4).
const frRanked: string[][] = [];
for (const c of cases) {
  const proj = projFor(c.keep);
  const kk = c.keep.join(",");
  if (!backCache.has(kk)) {
    const maps = ROTS.map(() => new Map() as PathMap);
    bfs(solvedRots, BDEPTH, (s, p) => {
      ROTS.forEach(({ undo }, i) => push(maps[i], proj(undo ? applyMove(s, undo) : s), p));
    });
    backCache.set(kk, maps);
  }
  const backs = backCache.get(kk)!;
  const fwd: PathMap = new Map();
  bfs([c.s], FDEPTH, (s, p) => push(fwd, proj(s), p));
  const goal = goalFor("fr", c.keep);
  const found = new Map<string, { speed: number; htm: number }>();
  const consider = (alg: string) => {
    if (!alg || found.has(alg)) return;
    if (!goal(applyAlg(c.s, alg))) throw new Error(`verify failed: ${alg}`);
    found.set(alg, {
      speed: score(alg),
      htm: parseAlg(alg).filter((m) => !"xyz".includes(m.family)).length,
    });
  };
  ROTS.forEach(({ rot }, i) => {
    for (const [k, ps] of backs[i]) {
      const as = fwd.get(k);
      if (!as) continue;
      for (const ap of as) {
        for (const bp of ps) {
          const a = dec(ap), b = invert(dec(bp));
          if (rot && !b.length) continue;
          if (!rot && a.length && b.length && !allowed(a[a.length - 1], b[0])) continue;
          consider(stripTrailingU([formatAlg(a), rot, formatAlg(b)].filter(Boolean).join(" ")));
        }
      }
    }
  });
  // A rotation at the very start (an AUF before it is the same as one after it).
  for (const r of ["y", "y'"]) {
    const m: PathMap = new Map();
    bfs([applyAlg(c.s, r)], RDEPTH, (s, p) => push(m, proj(s), p));
    for (const [k, ps] of backs[0]) {
      const as = m.get(k);
      if (!as) continue;
      for (const ap of as) {
        for (const bp of ps) {
          const a = dec(ap), b = invert(dec(bp));
          if (a.length && b.length && !allowed(a[a.length - 1], b[0])) continue;
          const alg = stripTrailingU([r, formatAlg(a), formatAlg(b)].filter(Boolean).join(" "));
          if (alg !== r) consider(alg);
        }
      }
    }
  }
  const ranked = [...found].sort((x, y) => x[1].speed - y[1].speed || x[1].htm - y[1].htm);
  const best = ranked[0];
  if (!best) throw new Error(`no alg for case ${cases.indexOf(c)}`);
  frRanked.push(ranked.map(([alg]) => alg));
  console.error(`${c.cat.padEnd(9)} ${best[0]} [${best[1].speed}]`);
}

// --- 4. Other slots, and the SpeedCubeDB filter ---------------------------------

const mirror = (moves: Move[]): Move[] =>
  moves.map((m) => ({
    family: (m.family === "R" ? "L" : m.family === "L" ? "R" : m.family) as MoveFamily,
    amount: (4 - m.amount) as 1 | 2 | 3,
  }));
const withLeadingY = (amount: 1 | 3, moves: Move[]): Move[] => {
  if (moves[0]?.family === "y") {
    const n = (amount + moves[0].amount) % 4;
    return n === 0 ? moves.slice(1) : [{ family: "y", amount: n as 1 | 2 | 3 }, ...moves.slice(1)];
  }
  return [{ family: "y", amount }, ...moves];
};
const derive: Record<Slot, (m: Move[]) => Move[]> = {
  fr: (m) => m,
  fl: (m) => mirror(m),
  br: (m) => withLeadingY(1, m),
  bl: (m) => withLeadingY(3, mirror(m)),
};
const SUBSET: Record<string, string> = {
  basic: "Basic",
  edge: "Trapped Edge",
  corner: "Trapped Corner",
  "both-same": "Both Trapped (same slot)",
  split: "Both Trapped (split)",
};

const bySlot = {} as Record<Slot, { id: string; name: string; subset: string; alg: string }[]>;
for (const slot of SLOTS) {
  const scdb = [...f2lBySlot[slot].cases, ...advancedF2lBySlot[slot].cases].flatMap((c) =>
    c.algs.map((v) => v.moves)
  );
  bySlot[slot] = [];
  cases.forEach((c, i) => {
    // An FR alg with a mid-alg y gains a second rotation from BR/BL's leading y; skip to the
    // next-cheapest FR alg that stays within the one-rotation rule.
    const moves = frRanked[i].map((a) => derive[slot](parseAlg(a)))
      .find((m) => m.filter((x) => x.family === "y").length <= 1);
    if (!moves) throw new Error(`no one-rotation ${slot} alg for case ${i}`);
    // The state this alg solves, held in the home frame — derived exactly as defineAlgSet's
    // "centres" frame derivation does, so this is the case the module will recognize.
    const p = invert(homingRotation(applyMoves(solvedCube(), moves)));
    const s = applyMoves(applyMoves(solvedCube(), p), invert(moves));
    const keep = SLOTS.filter((k) =>
      k !== slot && regionSolved({ corners: [SC[k]], edges: [SE[k]] })(s)
    );
    const goal = goalFor(slot, keep);
    if (!goal(applyMoves(s, moves))) {
      throw new Error(`derived ${slot} alg fails: ${formatAlg(moves)}`);
    }
    const covered = AUFS.some((a) => {
      const t = a ? applyAlg(s, a) : s;
      return scdb.some((alg) => goal(applyMoves(t, alg)));
    });
    if (covered) return;
    const w = where(s, slot);
    bySlot[slot].push({
      id: `c${w.cp}o${w.co}-e${w.ep}o${w.eo}`,
      name: `corner ${CN[w.cp]} co${w.co} · edge ${EN[w.ep]} ${w.eo ? "flip" : "ok"}`,
      subset: SUBSET[c.cat],
      alg: formatAlg(moves),
    });
  });
  console.error(`${slot}: ${bySlot[slot].length} cases not covered by SpeedCubeDB`);
}

// --- 5. Write the module ------------------------------------------------------

const list = (slot: Slot) =>
  bySlot[slot].map((c) =>
    `  { id: ${JSON.stringify(c.id)}, name: ${JSON.stringify(c.name)}, subset: ${
      JSON.stringify(c.subset)
    }, algs: [${JSON.stringify(c.alg)}] },`
  ).join("\n");
const counts = SLOTS.map((s) => `${s} ${bySlot[s].length}`).join(", ");

const src = `/**
 * Generated F2L — algorithm case data for \`@moishy/algsets\`.
 *
 * Every F2L pair placement that SpeedCubeDB's F2L and Advanced F2L sets do not solve, with a
 * generated alg. ${counts} cases. A gap-filler, not a competitor: a case is here only if
 * no alg in \`f2l\` or \`advanced-f2l\` for the same slot solves it at any pre-AUF, so a method
 * that loads all three gets SpeedCubeDB's alg wherever one exists and this set's alg only where
 * none does. With all three, every pair has an alg wherever its pieces are, which is what lets
 * \`@moishy/steps\`' F2L be four inserts with no search to fall back on.
 *
 * Generated by scripts/generate_generated_f2l.ts — do not hand-edit; re-run the script instead.
 *
 * **How the algs were chosen.** For each of the 167 FR placements (canonical up to pre-AUF),
 * every alg of up to 11 moves over \`R L U F u\` (\`u\` = Uw) with at most one \`y\`/\`y'\` that solves
 * it — cross, FR and every unoccupied slot intact — is ranked by
 * \`createAlgSpeedCostModel()\` (trangium's algSpeed, plus 1.0 per \`u\`), and the cheapest is kept.
 * The move set and ranking were settled by reviewing the output by hand: MCC preferred F-heavy
 * algs and never a rotation, and pure algSpeed spent \`u\` as if it were free.
 *
 * **The other slots are derived, not searched**: FL is the FR alg mirrored (R<->L, every move
 * inverted), BR is the FR alg after a \`y\`, BL the mirror after a \`y'\` — except where an FR alg
 * with a mid-alg \`y\` would end up with two rotations, in which case the next-cheapest FR alg
 * that stays within one is used. Because SpeedCubeDB's
 * per-slot coverage differs, so does each slot's list here.
 *
 * Case ids name the pair's own placement in that slot's terms (\`c<corner pos>o<twist>-e<edge
 * pos>o<flip>\`, Kociemba indices); \`name\` says the same in words.
 *
 * \`\`\`ts
 * import { generatedF2lBySlot } from "@moishy/algsets/generated-f2l";
 * generatedF2lBySlot.fr.cases.length;
 * \`\`\`
 *
 * @module
 */

import { type AlgCaseInput, type AlgSet, defineAlgSet } from "../define.ts";

/** The four F2L slots, named by position. */
export type F2lSlot = "fr" | "fl" | "bl" | "br";

${
  SLOTS.map((s) => `const ${s.toUpperCase()}_CASES: AlgCaseInput[] = [\n${list(s)}\n];`).join(
    "\n\n",
  )
}

const BY_SLOT: Record<F2lSlot, AlgCaseInput[]> = {
  fr: FR_CASES,
  fl: FL_CASES,
  bl: BL_CASES,
  br: BR_CASES,
};

const forSlot = (slot: F2lSlot, id: string, name: string): AlgSet =>
  defineAlgSet({ id, name, cases: BY_SLOT[slot], frameDerivation: "centres" });

/** Generated F2L, front-right slot (DFR corner 4 + FR edge 8). */
export const generatedF2lFr: AlgSet = forSlot("fr", "generatedF2lFr", "Generated F2L (front-right)");
/** Generated F2L, front-left slot (DLF corner 5 + FL edge 9). */
export const generatedF2lFl: AlgSet = forSlot("fl", "generatedF2lFl", "Generated F2L (front-left)");
/** Generated F2L, back-left slot (DBL corner 6 + BL edge 10). */
export const generatedF2lBl: AlgSet = forSlot("bl", "generatedF2lBl", "Generated F2L (back-left)");
/** Generated F2L, back-right slot (DRB corner 7 + BR edge 11). */
export const generatedF2lBr: AlgSet = forSlot("br", "generatedF2lBr", "Generated F2L (back-right)");

/** All four slots, keyed by slot — for a method that wires the slots generically. */
export const generatedF2lBySlot: Readonly<Record<F2lSlot, AlgSet>> = {
  fr: generatedF2lFr,
  fl: generatedF2lFl,
  bl: generatedF2lBl,
  br: generatedF2lBr,
};
`;
Deno.writeTextFileSync(OUT, src);
console.error(`wrote ${OUT.pathname}`);
