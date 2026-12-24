import { assert, assertEquals } from "@std/assert";
import { cmll } from "@moishy/algsets/cmll";
import { zblse } from "@moishy/algsets/zblse";
import {
  applyAlg,
  applyMove,
  applyMoves,
  type CubeState,
  isSolved,
  type Move,
  runPhase,
  solvedCube,
  type Step,
  toFacelets,
} from "@moishy/cubing-core";
import {
  BLOCK_COST_MODEL,
  cmllGoal,
  cmllStep,
  edgesOriented,
  eolrStep,
  lseEdgesOriented,
  lseStep,
  lseUlUrSolved,
  rouxBlocksSolved,
  rouxDfdbStep,
  rouxF2lSolved,
  rouxSbStep,
  zblseStep,
} from "../mod.ts";

const TURNS: Move[] = (["U", "M"] as const).flatMap((family) =>
  ([1, 2, 3] as const).map((amount) => ({ family, amount }))
);

/** Every state `M` and `U` reach from solved, with what each turn does to it. */
const LSE = (() => {
  const index = new Map([[toFacelets(solvedCube()), 0]]);
  const states = [solvedCube()];
  const next: number[][] = [];
  for (let i = 0; i < states.length; i++) {
    next.push(TURNS.map((m) => {
      const t = applyMove(states[i], m);
      const k = toFacelets(t);
      let j = index.get(k);
      if (j === undefined) index.set(k, j = states.length), states.push(t);
      return j;
    }));
  }
  return { states, next };
})();

/** The fewest turns from every state to one that meets `goal`. */
function distances(goal: (s: CubeState) => boolean): Int8Array {
  const d = new Int8Array(LSE.states.length).fill(-1);
  const queue: number[] = [];
  LSE.states.forEach((s, i) => goal(s) && (d[i] = 0, queue.push(i)));
  for (let h = 0; h < queue.length; h++) {
    for (const j of LSE.next[queue[h]]) if (d[j] < 0) d[j] = d[queue[h]] + 1, queue.push(j);
  }
  return d;
}

const only = (step: Step) => step.strategies[0].phases[0];
const phaseOf = (step: Step, id: string) => step.strategies[0].phases.find((p) => p.id === id)!;
const every = (n: number) => LSE.states.map((_, i) => i).filter((i) => i % n === 0);

Deno.test("the last six edges are 184,320 states", () => {
  assertEquals(LSE.states.length, 184_320);
});

for (
  const [phase, goal, longest] of [
    [phaseOf(lseStep(), "lse4a"), lseEdgesOriented, 11],
    [phaseOf(lseStep(), "lse4b"), lseUlUrSolved, 15],
    [phaseOf(eolrStep(), "eolr"), lseUlUrSolved, 15],
    [phaseOf(lseStep(), "lse4c"), isSolved, 20],
    [only(rouxDfdbStep()), rouxF2lSolved, 9],
  ] as const
) {
  Deno.test(`${phase.id}: reaches its goal in the fewest turns, from anywhere`, () => {
    const d = distances(goal);
    assertEquals(d.reduce((a, b) => Math.max(a, b), 0), longest);
    assert(phase.kind === "search" && phase.maxDepth! >= longest);
    // A prime stride, so the sample is spread over the space rather than lined up with it; and
    // every state at the longest distance there is, which is where a cap would show.
    const far = LSE.states.map((_, i) => i).filter((i) => d[i] === longest).slice(0, 20);
    for (const i of [...every(977), ...far]) {
      // BLOCK_COST_MODEL ranks by move count first, so the answer's length is the distance.
      const seg = runPhase(phase, LSE.states[i], { costModel: BLOCK_COST_MODEL });
      assert(seg && goal(seg.endState), `${phase.id}: state ${i} unsolved`);
      assertEquals(seg.moves.length, d[i], `${phase.id}: state ${i}`);
      assert(seg.moves.every((m) => m.family === "M" || m.family === "U"));
    }
  });
}

Deno.test("LSE's bounds never exceed the turns left", () => {
  for (
    const [phase, goal] of [
      [phaseOf(lseStep(), "lse4c"), isSolved],
      [phaseOf(eolrStep(), "eolr"), lseUlUrSolved],
    ] as const
  ) {
    assert(phase.kind === "search");
    // The dearest single turn under this model, so a true distance in cost is at most d times it.
    const top = Math.max(
      ...TURNS.map((m) => BLOCK_COST_MODEL.cost(m, { prevMove: null, index: 0 })),
    );
    const d = distances(goal);
    for (const i of every(97)) assert(phase.heuristic!(LSE.states[i]) <= d[i] * top + 1e-9);
  }
});

Deno.test("cmll solves every corner state, from drifted centers and with the edges anywhere", () => {
  const phase = only(cmllStep(cmll));
  const drift = ["", "M", "M2", "M'"];
  let n = 0;
  for (const c of cmll.cases) {
    for (let k = 0; k < 16; k++) {
      // A post-AUF, the case, a pre-AUF, and the centers and M-slice edges stirred.
      const post = ["", "U", "U2", "U'"][k % 4], pre = ["", "U", "U2", "U'"][k >> 2];
      const inverse = applyMoves(
        applyAlg(solvedCube(), `${drift[(k + n) % 4]} ${post}`.trim()),
        [...c.algs[0].moves].reverse().map((m) => ({ ...m, amount: 4 - m.amount }) as Move),
      );
      const start = pre ? applyAlg(inverse, pre) : inverse;
      const seg = runPhase(phase, start);
      assert(seg && cmllGoal(seg.endState), `${c.id} at ${k}`);
      assert(rouxBlocksSolved(seg.endState));
      n++;
    }
  }
  assertEquals(n, 42 * 16);
  assertEquals(runPhase(phase, applyAlg(solvedCube(), "M U M' U2"))?.moves, []);
});

Deno.test("zblse finishes F2L with the edges oriented from every M/U state", () => {
  const phase = only(zblseStep(zblse));
  const seen = new Set<string>();
  for (const s of LSE.states) {
    const key = `${s.eo.join("")}|${s.ep.indexOf(5)},${s.ep.indexOf(7)}|${s.cn.join("")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const seg = runPhase(phase, s);
    assert(seg, `no alg for ${key}`);
    assert(rouxF2lSolved(seg.endState) && edgesOriented(seg.endState));
  }
  assertEquals(seen.size, 3840);
});

Deno.test("the second block is built with R r M U, whichever way, and keeps the first", () => {
  const { strategies } = rouxSbStep();
  assertEquals(strategies.map((s) => [s.id, s.enabledByDefault ?? true]), [
    ["squareBack", true],
    ["squareFront", true],
    ["whole", false],
  ]);
  for (const scramble of ["R U r2 U' M R2 U r", "r U R' M U2 R U' r2 U M'", "U R2 U' r U M2 R"]) {
    const start = applyAlg(solvedCube(), scramble);
    const length: Record<string, number> = {};
    for (const s of strategies) {
      let state = start;
      length[s.id] = 0;
      for (const phase of s.phases) {
        const seg = runPhase(phase, state);
        assert(seg, `${s.id}/${phase.id} found nothing for ${scramble}`);
        assert(seg.moves.every((m) => ["R", "r", "M", "U"].includes(m.family)));
        state = seg.endState;
        length[s.id] += seg.moves.length;
      }
      assert(rouxBlocksSolved(state), `${s.id}: ${scramble}`);
    }
    // One search for the block is no longer than building it in two.
    assert(length.whole <= Math.min(length.squareBack, length.squareFront));
  }
});
