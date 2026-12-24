# Working in This Repo

Conventions and traps that aren't obvious from the code. For what the project _is_, see
[README.md](./README.md); for why it's built this way, [DESIGN.md](./DESIGN.md).

## Packages and What Belongs Where

Dependency order is **`cubing-core` → `algsets` → `steps` → `apb`, `cfop`, `zb`, `zz`, `roux`**;
nothing may point back up.

- **`@moishy/cubing-core`** — cube state, notation, MCC cost models, the search engines, the
  Step/Strategy/Phase runner, plus the generic geometry every method needs: piece regions, goal
  predicates, recognition-signature primitives, and the pruning tables. Knows nothing about any
  method.
- **`@moishy/algsets`** — algorithm case data plus `defineAlgSet`/validation, and the `AlgSet` →
  `CaseLookup` adapters. It owns the `AlgSet` type, which is why those adapters cannot live in
  cubing-core (that would cycle).
- **`@moishy/steps`** — reusable _steps_: `blockSearch` and the standard block targets (Roux FB,
  2x2x2, 2x2x3, cross), the block cost model, the six 2x2x3 strategies, F2L (one Step raced over
  pair orders), the last-slot and last-layer steps. What algsets is for data, this is for the
  solving side. Note `CROSS` is the four D-layer edges; APB's 2x2x3 uses the three-edge `CROSS3`.
  Depends on algsets for the `AlgSet` type and its lookup adapters: every alg-solved step takes its
  case data as an argument, so steps itself imports no set.
- **`@moishy/apb`**, **`@moishy/cfop`**, **`@moishy/zb`**, **`@moishy/zz`**, **`@moishy/roux`** —
  the methods. Pure configuration on top of the other three, and independent of each other.

Before writing a search in a method package, check whether `steps` already has it — a first block, a
2x2x2, a cross are the same search whoever is calling them. A method package should be _wiring_:
which algset backs each step, what its recognition keys on, how the steps sequence.

`apb`'s public surface is deliberately small. `src/geometry.ts` keeps only what is genuinely APB's —
its piece groups, and the two-line compositions of the shared signature primitives that its own
Steps recognize on (`zblsSignature`, `eodrSignature`, `wvSvSignature`). Everything generic that used
to sit there moved out; see the CHANGELOG entry for the extraction.

## The Demo, and Testing Every Setting

`docs/apb-demo/index.html` generates its whole options form from `apbDefinition` at runtime, so a
Step/Strategy/Replacement/Extra **`label` in `apb.ts` is what the site displays** — fix labels
there, not in the HTML. The solve runs in `solver.worker.js`; `moveCostModel` cannot cross the
worker boundary (structured clone drops its `cost` method), so the page sends a description and the
worker rebuilds it.

Two things that look like bugs when sweeping the settings space and are not:

- **Two enabled `force`-mode Replacements with overlapping regions throw `SettingsError`** — by
  design. `ocllPll` and `collEpll` both cover `[zbll]`, so enabling both in force mode is a hard
  conflict, and CFOP's `xcross`, `xxcross` and `xxxcross` all cover `[cross]`. ZZ's `zzC`, `zzD` and
  `zzCT` all cover `[zzF2l, zbll]`. Sweep them one at a time, or use `compete`. Roux's `rouxFop` and
  `zbRoux` both cover `[cmll, lse]`, and `eolr` covers `[lse]`. (ZZ's `eoLine` covers only
  `[eoCross]` and combines with any of them.)
- **A definition lists some steps several times**, once per value of each technique they follow:
  ZZ's `zzF2l` per `f2l` technique (`pairs`, `blocks`), each last-slot unit's F2L-1 per pairing of
  `f2l` and its set's mirroring (six versions), ZB's `f2l` and `zbls` per `zblsMirror` value. That
  is how a technique is declared, not a duplicate: a solve keeps the version the settings select.
  Code that walks a definition's steps, as the demos' options forms do, has to pick the version in
  use (`Method.techniques(settings)`). A technique-setting unit (`eoLine`) in `compete` mode is
  raced as two whole solves, one with it off and one with it forced, so it costs both solves' time;
  choosing a non-`choosable` technique is a `SettingsError` by design.
- **BLE, EJLS and COLL + L5EP fire on almost no random scramble.** They are situational
  (`at: "phase"`): they take a half-done last slot only where a route hands one over between
  inserts, never one an insert passes through. Measured over 40 ZZ scrambles they fired 0 times
  competing and EJLS once forced, and never in CFOP, which seldom has every edge oriented. Their
  fixture tests build the case directly. `force` takes their case whenever one comes up, dearer or
  not.
- **There are two modes, `compete` and `force`; `prefer` is a deprecated alias of `force`.** Whether
  a forced unit that comes up empty falls back or throws is the unit's `fallback`, defaulting to
  whether it searches: X-cross falls back, OCLL + PLL throws (a data gap). ZZ-C/D/CT set it `false`
  explicitly: their blocks versions search, but their fallback is a ZBLL.
- **Roux's last-layer extras fire on ~0 random scrambles.** The second block leaves DF, DB and the
  centers solved 1 time in 480, and 1 in 3,840 with the edges oriented too. Their test starts from a
  finished F2L.
- **The `oll` extra fires on ~0 random scrambles.** Its boundary trigger wants F2L already solved,
  which in APB only happens for last-layer-only inputs. There is a test covering that case.

## Before You Finish

```sh
deno task ok        # check · lint · fmt --check · test  — must be green
```

CI runs exactly this, plus a `deno publish` dry run and an npm build/install smoke test.

You do **not** need to rebuild the demo bundle. `docs/apb-demo/apb.bundle.js` is gitignored and
compiled at deploy time by `.github/workflows/pages.yml`, so cubing.moishy.dev always runs the
solver that is on `main`. It used to be committed, and a change once shipped without a rebuild — the
live site ran an old solver until someone noticed.

To preview the page locally, build it once and serve `docs/`:

```sh
deno task bundle
```

## Releasing: Bump Three Things, Not One

A version lives in **three** places per package. Changing only the manifest ships a broken release.

1. `packages/<pkg>/deno.json` → `version`
2. `packages/<pkg>/mod.ts` → the exported `VERSION` constant
3. **Every dependent's dependency range**, in their `deno.json` `imports`

Point 3 is the trap. Since 1.0, **`^1.0.0` means `>=1.0.0 <2.0.0`** — so minor and patch bumps need
no dependent changes, but `1.x → 2.0.0` strands every dependent on a version that no longer exists.
(Before 1.0 it was tighter: `^0.1.0` admitted only `0.1.*`.)

**A range has to admit the _lowest_ version that has what you use, not just the version you tested
against.** `deno publish` validates every subpath import against the actual floor of the declared
range, not against "latest" — so a range that's technically wide enough to resolve to the new
version is not the same as a range that's _correct_. Concretely: `apb.ts` started importing
`@moishy/algsets/form-pair`, a subpath that exists only from `algsets@0.3.3` on, but `apb`'s
`deno.json` still said `^0.3.2` (true — 0.3.3 satisfies that range — but 0.3.2 itself, the floor,
does not have that export). Publishing failed with
`invalid 'jsr:' dependency subpath
'@moishy/algsets@^0.3.2/form-pair', resolved to 0.3.2, has no export './form-pair'`
— repeatably, across three attempts over two hours and two different `apb` versions, because the
range itself was wrong, not stale. `deno publish --dry-run` does not run this check, so it looks
fine locally and only fails for real. The fix is to bump the dependent's range to the actual minimum
version that has the new export (here, `^0.3.3`), not to retry or re-bump the dependent's own
version.

Dependency order is `cubing-core → algsets → steps → apb`; both registries reject a package whose
dependencies don't resolve. The Release workflow's `all` publishes in exactly that order.

`deno task ok` fails if any of the three drift apart — see
`packages/cubing-core/src/version_test.ts`. Trust that test over your memory.

Then merge to `main` and either push a tag `<pkg>-v<version>` or run the **Release** workflow from
the Actions tab (choose a package, or `all`). **Don't publish by hand** — JSR and npm both
authenticate the workflow over OIDC, there are no tokens, and a manual publish burns the version
number for the automated path. Neither registry lets you republish a version, so the workflow
**skips any version a registry already has** — `all` is safe when only some packages were bumped,
and a partial failure is fixed by re-running, not by bumping again. The catch: a package you changed
but forgot to bump is skipped silently. Check the run summary, which lists published vs skipped.

Both registries attach Sigstore provenance automatically — no flag. Don't be misled by JSR's API
reporting `rekorLogId: null` and `hasProvenance: false`: the attestation is real and in the public
transparency log (the publish step prints its `search.sigstore.dev` link, and the Rekor entry
resolves), JSR just isn't surfacing it. Nothing to fix on our side; the score is 100 regardless.

Separately: Deno 2.9 added a default 24h **minimum-dependency-age** (a version published in the last
day is skipped during resolution even if it satisfies the range — a supply-chain guard against a
freshly-published malicious release). It's a real thing this workflow's own publish-in-order flow
could in principle trigger — publishing `algsets` and then `apb` minutes later depends on a version
of `algsets` younger than 24h — so `release.yml` passes `--min-dep-age=0` to both the JSR publish
and the npm build (`dnt` resolves the same `jsr:` dependencies) as a standing precaution; there's no
real supply-chain risk between this workflow's own back-to-back publishes of its own packages. **It
was not, however, the cause of the `form-pair` failure above** — that was a genuinely wrong range,
and disabling this guard changed nothing until the range itself was fixed. Don't let a superficially
similar error send you down this path first; check the dependent's actual subpath imports against
the range's floor before suspecting the age guard.

## Lookahead Depth Is Not a Search

`lookahead.depth` looks like the general knob for "consider more than one step at a time" and is
not. `peekCost` returns the **minimum** achievable cost over the next few steps, which the greedy
walk that follows then routinely fails to achieve — its candidate pool is re-derived, re-capped at
`BRANCH_CAP = 12` and re-chosen under a different window — so the adjustment misleads. Measured on
F2L: depth 2 costs ~13x depth 1 for a slightly _worse_ result, depth 3 does not finish. So every
method's default stays at 1.

That was CFOP's F2L, not a law. In ZB, where three pairs, ZBLS and ZBLL each come from one lookup,
depths 2 and 3 cost little and keep helping (120 scrambles: 44.5 → 43.0 → 41.0 moves). The default
is 1 there too, by decision: depth is the caller's to set, **including 0**. So a step must never
rely on lookahead to avoid a dead end; put the requirement in its own goal, as `f2lThreePairStep`
does with `lastSlotReachable`, and test at depth 0.

When something genuinely has to be searched rather than estimated, make it a **Strategy** (or a
Replacement offering one strategy per alternative) so the runner's ordinary race compares real
executed costs. CFOP's F2L is the worked example: one Step, 24 strategies (one per pair order) plus
a greedy any-order strategy, no estimate anywhere. Three things shape any such fan-out:

- **`phaseChaining: false`** on strategies whose non-final phases are searches, or each gets pooled
  within its slack and the pools multiply level over level.
- **Variant pooling and exit lookahead are substitutes, and you rarely want both.**
  `AlgorithmicPhase.branchVariants` stops a phase committing to its own cheapest alg; lookahead into
  the next Step does much the same thing from the other side. Measured over 6 scrambles, either
  alone recovers ~3.5 of the ~4.6 available, and the second adds 0.71 for **4x the wall clock**. A
  Step gets lookahead for free, so it should pool nothing — and a Replacement's or Extra's steps are
  Steps, so neither should theirs. Join a unit's looks with scope pairs of their step ids, not with
  pooling or with two phases in one strategy.
- **Fan-out is not free and the race is not a formality.** In CFOP's F2L the greedy any-order
  strategy wins 14 of 20 races and the 24 exhaustive orders win 6 — and the combination still beats
  greedy alone in aggregate. Do not assume the elaborate strategy is the one doing the work; count.
- **Judge a Step on the solve, not on the region it covers.** With lookahead into the next Step, a
  Step minimises its own cost _plus_ the peek, so it will knowingly take a dearer region to leave a
  better next one. CFOP's F2L pool is measurably dearer than a greedy walk on the F2L span (27.06 vs
  26.70) and cheaper on the whole solve (54.11 vs 54.65). A test asserting the span fails for the
  right reason. But over a handful of scrambles the whole solve is decided by last-layer skips — two
  PLL skips flipped a 10-scramble comparison — so a fixture test judges through the step the
  lookahead sees (here OLL), and whole-solve claims are measured on 40+ scrambles.

**A checkpoint extra is raced against the finish the solver would really make.** Its splice points
are scanned in every route the step raced, not only the one it chose, and its baseline
(`regionTailCost`) runs an enabled `force` unit where one covers part of the region. Both were once
missing: ZZ-OP's splices were judged against a ZBLL it never runs, and ZB's EJLS never fired,
because the three-pair step it splices after finishes a half-done slot itself whenever that looks
cheaper. An extra that "never fires" may be scanning the wrong route; build a scramble that is one
of its cases (the alg undone) and check it fires there before concluding it never pays.

A cost-optimal search whose **goal is expensive** wants `useAStar: true`, not the IDA\* default.
IDA\* re-expands its whole tree per cost threshold, and with real-valued MCC costs there are many
thresholds, so the same states get their goal re-evaluated over and over. One such search (F2L's
setup fallback, since removed) went 88x fewer nodes with byte-identical results.

**F2L has no search, and should not get one back.** `f2l` + `advanced-f2l` + `generated-f2l` hold an
alg for all 384 placements of a pair in every slot (`f2l_test.ts` proves it), so an insert that
finds nothing is a data or goal bug, not a state needing a setup. The old setup search hid exactly
that: it never recognized a pair that was already in, so it ran to exhaustion, and CFOP's X-cross
took 11 s a solve instead of 0.25.

## Roux's Centers Drift

From Roux's first block to its last move the U/F/D/B centers may be turned about the L–R axis while
the blocks sit still. That is not a rotated cube, but `homingRotation` cannot tell the difference:
any phase that homes its input would emit an `x` and carry the blocks off the bottom. So every Roux
phase, search or alg, sets `frameRelative`, and its goal and keys read raw state. A lookup built
with `regionLookup` or `aufInvariantLookup` normalizes and is wrong there; use `regionLookupRaw`, or
key on the corners as `cmllLookup` does. The last-layer steps are safe after `rouxDfdb` or `zblse`,
which bring the centers home.

## Wall-Clock Budgets Make Tests Machine-Dependent

`SearchPhase.timeBudgetMs` lets an expensive phase drop out of its step's race instead of hanging a
solve. The cost is that _which strategies answer_ now depends on machine speed — a budget tuned on a
fast laptop dropped APB's `direct` on a slower CI runner and failed a release.

Any test that asserts a specific strategy ran must lift the budget with
`stepOptions.<step>.searchTimeBudgetMs.<phaseId>`, so a failure means "the strategy is broken", not
"the runner was busy".

## Search Heuristics Must Never Overestimate

Every `SearchPhase.heuristic` is an admissible lower bound on remaining cost. Undershoot and the
search just does more work; **overshoot and it silently returns non-optimal solutions** — no error,
no test failure unless you compare against a known optimum.

Maxing several admissible bounds stays admissible. Summing them does **not**: it was measured here
and is wrong for cube regions, because one slice/wide move can advance two disjoint piece groups at
once (see `regionHeuristicMulti` in `packages/cubing-core/src/pruning.ts`).

A heuristic must be built for the same cost model as the phase that uses it, or admissibility is
lost.

## Algset Data: Only Algs

A case stores `id` + `algs` and nothing else. Recognition is _derived_ by inverting the primary alg;
cost and AUF are computed. Never hand-write recognition state, AUF or cost — see
[AUTHORING.md](./packages/algsets/AUTHORING.md).

Two things to check whenever you touch a set:

- **Signature collisions.** Two cases projecting to the same recognition key means one is silently
  mis-recognized and solved with the wrong alg. `assertValidAlgSet` catches collisions within a set;
  a coarser _phase_ signature can still collide across the AUF/rotation coset, which is how 27 zbls
  cases were quietly broken.
- **Slot convention.** APB recognizes last-slot sets on the **FR** slot (DFR corner 4, FR edge 8).
  Algs transcribed for another slot look fine in isolation — they solve their own case — but their
  derived recognition state has the wrong slot open. That was the actual zbls bug, long mis-recorded
  as bad transcription.

  **A last-slot set constrains the slot's PHYSICAL position, not which cubie pair is in it.** FR
  data applies to whichever slot the cuber currently holds at front-right, so a state with the FL or
  BR pair left open is solved by an ordinary FR alg after a single `y'`/`y`; only BL, needing a
  `y2`, is out of reach. Measured by brute force over the whole zbls set on 88 real
  post-three-insert states: solvable at BR by `y` (17), at FL by `y'` (20), at FR with no rotation
  (17), plus 8 more where a mid-insert rotation had already drifted the open slot onto BR/FL/FR — 45
  of 88 within one `y`, against 22 if you require the open pair to be cubie-FR.

  **Except in ZZ.** There a `y` turns every `R` of the alg into a `B` and flips four edges, so ZZ's
  OCLS and CPLS need the open slot physically at FR, and the three pairs before them end on
  `frontRightOpen`. A test that builds an FL-open case by conjugating with `y` passes and proves
  nothing: the conjugation re-labels edge orientation, which a real solve does not do. A _mirror_
  (or a `y2`) does keep edge orientation, which is how a set's `left` or `all` mirroring takes
  another slot: the alg reflected onto it with `mirrorAlg` (ZZ-CT's TTLL then conjugated by a
  D-layer turn). `zz-last-slot_test.ts` checks every state at every slot.

  **A mirrored set covers mirrored cases, not rotated ones.** A front-right case turned onto the
  front-left by a `y` is a different case from the same case reflected there. ZBLS and the ZZ sets
  cover their whole state space, so every state at every slot solves either way. WV and SV hold only
  the right-hand insert's 27 cases each, so mirrored they take left-hand inserts at the front-left,
  and a test that places a WV case on another slot by conjugation expects the wrong thing.

  **Do not read a recognition failure as "no alg applies".** That mistake was made here, in this
  file, and was wrong by a factor of two: the cubie-keyed `lastSlotSignature("fr")` matches none of
  those 45 states, and a frame-aware signature bolted on top matched none either — but the algs
  solve them regardless. Recognition and solvability are separate questions. To ask the second one,
  offer every alg and let the phase goal judge; `runPhase` already goal-checks every candidate, so a
  brute-force probe over the set is a few lines and settles it.

## Verify Claims Against the Code

Comments here are unusually load-bearing and several have been wrong. Measure before you write a
number down, and prefer a test over a comment. When a doc and the behavior disagree, fix the doc in
the same change.

Throwaway experiment scripts go in `packages/apb/_*.ts` and are deleted before committing.
