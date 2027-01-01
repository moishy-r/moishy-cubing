# Design Spec

> **Audience: contributors.** Internal architecture notes, not user documentation. If you are
> _using_ the library, start with the [guides](./guides/getting-started.md) instead.

Living record of the architecture decisions behind this project. Update this alongside the code -
it's the source of truth for "why does it work this way," not the chat history that produced it.

## Packages

- `@moishy/cubing-core` - cube engine, base classes, generic search, MCC scoring, solver pipeline
  runner, and the geometry every method is defined against: piece regions, goal predicates,
  recognition-signature primitives, pruning tables. No algorithm data, no method-specific logic.
- `@moishy/algsets` - algorithm case data, authored as typed TS modules, plus the `AlgSet` ->
  `CaseLookup` adapters. It owns the `AlgSet` type, which is why those adapters cannot sit in
  cubing-core without a cycle. No solving logic.
- `@moishy/steps` - reusable _steps_: `blockSearch` and the standard block targets (Roux first
  block, 2x2x2, 2x2x3, cross), the block cost model, the six 2x2x3 strategies, F2L (one Step raced
  over pair orders), and the last-slot and last-layer steps. What `algsets` is for data, this is for
  the solving side — a first block is the same search whoever calls it, and F2L is the same four
  slots whoever is filling them.
- `@moishy/apb` - the APB method plugin. Reference implementation for "how to add a new method" -
  copy this package's shape for `@moishy/cfop`, `@moishy/roux`, etc. A method package should be
  mostly wiring: which algset backs each step, what its recognition keys on, how steps sequence.
- `@moishy/cfop`, `@moishy/zb`, `@moishy/zz`, `@moishy/roux` - the CFOP, ZB, ZZ and Roux methods,
  built the same way.

Deno workspace, one repo. Each package publishes independently to JSR (native) and npm (via `dnt`,
see `scripts/build_npm.ts`), triggered by pushing a tag `<package-dir>-v<version>`, or by running
the Release workflow and choosing `all`, which publishes in dependency order (see
`.github/workflows/release.yml`). Versions are NOT kept in lockstep across packages - `algsets` will
move much faster than `cubing-core`.

## Cube Representation

Cubie-level state: permutation + orientation vectors for corners/edges (and centers if a future
method needs them, e.g. for tracking mid-solve reduction). Facelet/sticker arrays are derived only
when something needs to render a picture - they are a view, not the source of truth.

A single generic IDA*-style search engine lives in `cubing-core`, parameterized per use by a goal
predicate and a pruning table. Search phases (see below) configure this engine rather than each
strategy hand-rolling its own search.

## Move Representation

One canonical `Move` type, shared by move application (permutation composition) and cost scoring
(MCC) - not two parallel representations that can drift:

```ts
type MoveFamily =
  | "R"
  | "L"
  | "U"
  | "D"
  | "F"
  | "B" // outer face turns
  | "M"
  | "E"
  | "S" // slice turns
  | "r"
  | "l"
  | "u"
  | "d"
  | "f"
  | "b" // wide turns (SiGN-style single letter, not WCA "Rw")
  | "x"
  | "y"
  | "z"; // rotations

interface Move {
  family: MoveFamily;
  amount: 1 | 2 | 3; // 1 = single CW quarter turn, 2 = double/180, 3 = single CCW quarter turn (prime)
}
```

`isDouble`/`isPrime` are derived (`amount === 2` / `amount === 3`), not stored separately. A
`parseAlg(input: string): Move[]` in `cubing-core` tokenizes a move string into this type
(SiGN-style wide-move convention, matching the project's existing `reference/mcc.ts`), throwing on
invalid tokens at the parse boundary - nothing downstream (search, cost scoring) needs to
defensively handle malformed input, since by the time a `Move[]` exists it's already valid. A
`formatMove`/`formatAlg` pair goes the other direction, for rendering.

## Step -> Strategy -> Phase

The composition model for "how a method is wired up":

- **Step** - a named slot in a method's step list, e.g. `2x2x3`, `ZBLL`. What shows up in the
  method's step sequence; what Replacements/Extras reference. A Step's `id` is an identifier-safe
  string (e.g. `block223`, not `2x2x3`) used as a settings/lookup key; a separate `label` (e.g.
  `"2x2x3"`) is what gets displayed. Same convention for Strategy ids (`fbDfdb`, `direct`,
  `cornerFirstFront`, ...) vs. their display labels.
- **Strategy** - one way to solve a Step, e.g. `RouxFB+DFDB` vs `DirectBlockbuilding` for `2x2x3`. A
  Step can register multiple Strategies; the solver runs all enabled ones and keeps the best by
  (lookahead-adjusted) MCC, unless a Strategy is pinned (see Solver settings below).
- **Phase** - the atomic unit inside a Strategy: `SearchPhase` (generic search engine + goal
  predicate + pruning table, no algs) or `AlgorithmicPhase` (case lookup + algs + AUF handling). A
  Strategy is just an ordered list of Phases. `RouxFB+DFDB` =
  `[SearchPhase(Roux FB),
  AlgorithmicPhase(DF/DB pair)]`. `DirectBlockbuilding` =
  `[SearchPhase(full 2x2x3)]`.

`Search` vs `Algorithmic` lives at the Phase level, which is what lets one Step blend both
approaches.

A `SearchPhase` may also declare a **`timeBudgetMs`** - a soft per-invocation wall-clock cap. On
expiry the phase yields no segment, so its Strategy simply drops out of the Step's race; this is
distinct from the solve-global time budget, which ends the whole solve. It exists for an opt-in
Strategy whose search is inherently deep (APB block223's `DirectBlockbuilding`, one search for all 7
pieces of the 2x2x3), so a pathological scramble costs that Strategy rather than the solve. The
budget is charged for _searching_ only: a pruning-table heuristic is warmed before the clock starts,
since building its tables is a one-time, process-wide cost unrelated to the scramble at hand. The
tradeoff to accept knowingly is that which Strategies finish becomes machine- and load-dependent, so
it belongs only on a Strategy the solve does not depend on.

A recognized case carries **one or more interchangeable algs** (`AlgCase.algs`), not a single alg.
`runPhase` tries every variant (and every AUF alignment) and keeps the cheapest that meets the
goal - this is the hook Lookahead uses: with all variants on the table, the pipeline runner can
prefer whichever leaves the cheapest _continuation_, not just the cheapest in isolation. `algs[0]`
is the primary; recognition is derived from it, not from every variant independently (see Algset
schema below - this has a real caveat worth reading before assuming all variants are freely
interchangeable).

`runPhase` also treats a phase as **skippable**: if the goal is already met after nothing but an AUF
alignment (no case alg needed), that zero-alg solution is a candidate - and, being the shortest,
usually the winner. This is what lets a step that a scramble happens to leave already-done just fall
away (EO already oriented, the last layer already permuted, ...) without every algset having to
carry an identity case. Recognition sets deliberately don't store one; the runner supplies it.

The pipeline runner walks the step list one _unit_ at a time (a unit is a single Step, or a
Replacement/Extra region, which is itself a short list of Steps) and commits greedily: it races each
Step's candidate Strategies by cost and keeps the cheapest before moving on. Lookahead (see Solver
settings below) makes this greedy choice smarter by peeking ahead, but it is still fundamentally a
greedy walk, not a global optimization across the whole solve. The `beamWidth` setting is the
alternative: it carries that many partial solves through every phase, in every orientation, prices
them all with the solve's own cost model, and keeps the cheapest that finishes. `prevMove` threads
continuously across units so cross-boundary MCC costs (destabilization, overwork) are real, not
reset at unit boundaries.

Implementation caveat: the search engine's default pruning forbids two moves of the same family in a
row, and this applies across phase/step boundaries too - so a unit that must _begin_ with the same
family the previous unit _ended_ on can be over-pruned. Safe in practice (same-family pairs are
dominated by a single combined move, e.g. `R R` by `R2`), revisit if a real method needs it.

## Algset Schema & Authoring

Cases are authored via `defineAlgSet({ id, cases: [{ id, algs, ... }] })`. Each case's `algs` is one
or more interchangeable solutions - a bare SiGN string (shorthand), or
`{ alg, source?, checkpoints? }` for one that needs metadata. Cases also take optional `name`,
`subset` (e.g. `eoPair`'s misoriented-R/misoriented-U/oriented-R/oriented-U groupings), and `tags`.

```ts
interface AlgVariant {
  alg: string; // SiGN-style move string
  source?: string; // attribution
  checkpoints?: { afterMoves: string; label: string }[]; // see Extras above
}

interface AlgCase {
  id: string; // stable, e.g. "zbll/pi/s1"
  algs: (string | AlgVariant)[]; // bare string = shorthand for { alg: <string> }
  name?: string;
  subset?: string;
  tags?: string[];
}
```

Notably **no `auf` field** - AUF is not stored data at all. `runPhase` computes both pre- and
post-AUF alignment dynamically at solve time (try the U-rotations, see which one matches / which one
leaves the cube actually solved), the same way case recognition itself is computed rather than
hand-stored. This is what keeps algsets from needing up to 4x as many entries to cover every
U-rotated presentation of what's really the same underlying case - safe to do for essentially every
`AlgorithmicPhase`, not just last-layer-like ones, since a U turn never disturbs whatever a prior
Step already solved (it only touches U-layer pieces) or edge orientation (only ever affected by F/B
quarter turns). Recognition matches live state against a case's derived state via a **signature
projection**, defaulting to the full facelet string (whole-cube exact match - correct because the
phases before an algorithmic phase have already solved everything the alg doesn't touch); an author
can pass a narrower `signature(state) => string` for phases that only care about a sub-region.

Recognition is derived from `algs[0]` (the primary) only, never every variant independently and
never hand-stored: the state a case solves is exactly the solved cube run through the inverse of
`algs[0]` (`applyMoves(solved, invert(algs[0]))`). This gives a free correctness test suite (every
stored alg can be verified against the core engine) and removes an entire category of hand-entry
error.

`defineAlgSet` itself stays deliberately lenient - it parses every alg of every variant eagerly
(throwing `NotationError` at authoring time on bad notation) and enforces only structural invariants
(valid notation, unique case ids, at least one alg per case). It returns an `AlgSet` that _is_ a
`CaseLookup`, dropping straight into an `AlgorithmicPhase`. Everything semantic is the job of the
separate **validation harness**, `validateAlgSet`, run from the set's own tests: always-on
`empty-alg` (warning, per variant) and `signature-collision` (two cases the set can't tell apart,
detected via self-recognition), plus opt-in checks via `ValidateOptions` - `allowedFamilies` (every
variant stays within a move set), `auf` (recognition stays unambiguous once AUF is added), and
`goal` (each variant of each case actually reaches the phase goal from that case's state).
`assertValidAlgSet` is the throw-on-error wrapper for a `Deno.test`.

**Real imported data has a caveat that directly matters for method wiring (i.e. what we're doing
right now writing the APB spec) - flagging this clearly rather than burying it:** case-sets store
each case's _alternative_ algs the way alg databases do, at whatever recognition AUF and cube
orientation they were originally sourced at - so in a fixed frame, only `algs[0]` is provably
guaranteed to solve the case's derived state. What relates an alternative to the primary is
_per-set_:

- ZBLL/PLL variants differ by a recognition-AUF (a _conjugation_ by `U`, not a simple prefix) and/or
  a net whole-cube rotation (some algs end tilted, e.g. an unbalanced `x`). APB's terminal ZBLL step
  handles both: it recognizes up to the two-sided `U`-coset and de-rotates any tilted alg into the
  fixed frame before use (see `packages/apb/SPEC.md`, ZBLL, and geometry.ts `aufInvariantLookup` /
  `stripRotations`). So for a fixed-frame solve, tilted primaries are no longer a blocker there.
- OLL variants only agree up to last-layer _permutation_ - each orients the case but leaves a
  different PLL, so "solves the primary's exact state" is meaningless for them; the right goal is
  orientation-only.
- Partial-step variants (BR pair, DF/DB, LXS, EOPair) only agree on their _region_; off-region
  pieces can differ between variants.

Reconciling this needs each phase's own goal predicate (orientation-only, permutation-up-to-AUF, or
region-masked) - which is exactly method wiring, so this was deliberately deferred to APB's `Method`
subclass rather than solved generically in `algsets` itself. **My explicit concern going into
this**: several places in the APB spec (the `dfdb` r/M substitution most directly, but also any
Lookahead-driven choice among `brPair`/`eo`/`lxs` `AlgVariant`s) assume any stored variant is freely
swappable for scoring purposes. That assumption is only actually safe once each of those phases'
goal predicates are confirmed to be scoped correctly for what their real variants do and don't agree
on - worth a real check during step 8, not an assumption to carry in silently.

ZBLL and PLL are stored as **separate sets**, not one folded table - ZBLL is 472 cases, PLL is its
own 21-case set (`ocllPll`/`collEpll` compose them rather than ZBLL containing them redundantly).

Subpath exports (real, already landed): `@moishy/algsets/zbll`, `/oll`, `/pll`, `/br-pair`,
`/eo-pair`, `/dfdb`, `/lxs`. Placeholders: `/coll-epll`, `/ocll-pll`, `/sv`, `/wv`, `/zbls`. Note
`/oll` and `/pll` already being real, full data is good news for the APB spec's `oll` and
`ocllPll`/`collEpll` - `ocll`/`epll` should be filtered subsets of these existing sets, not newly
authored, matching how the spec already treats `epll`. Still open/unconfirmed, not resolved by this
pass: plain `/eo` isn't in the landed list at all (worth double-checking that's not an oversight);
the naming layer is kebab-case for subpaths vs. camelCase for internal Step/Strategy ids (probably
fine as different layers, not yet explicitly confirmed); no placeholder yet for the `oll` _Extra_
(distinct from the `oll` data set), `eo-back-slot`, or `lxs-back-slot` (expected, these were only
discussed after this landed).

## Replacements

A Replacement is an alternative list of **Steps** registered against a contiguous range of the
method's core steps (its `region`): any number of steps standing in for any other number. OCLL+PLL
is two Steps in place of one ZBLL; APB's EOPair is one Step in place of two (BR pair, EO). A unit's
Steps are Steps in every respect: each races its own Strategies, takes its own options
(`UnitOptions.stepOptions`, keyed by the unit's step id), looks ahead into the next one under the
ordinary scope rule (pairs of step ids), and comes back as a `SolveSegment` of its own carrying the
unit's id and its own `stepId`. They are not core Steps: they run only inside their unit, and the
top-level `stepOptions` does not reach them even where an id coincides (both CFOP's F2L and its
`zbls` replacement have an `f2l` step).

This replaced an earlier shape in which a unit held Strategies that each solved the whole region in
one go, with the "steps" inside it as phases. That made a two-look last layer one opaque segment,
gave its looks no settings, and needed variant pooling to stand in for the lookahead a Step gets for
free.

Three selection modes, set by the method author but overridable per-solve in settings:

- `"compete"` - the Replacement's run is a candidate cover of its region alongside the region's
  original Steps; the cheaper one wins. The race is judged on the **whole solve**, not just the
  region: the span DP picks the cheapest cover of the region, but the runner continues greedily
  afterwards, so a cheaper region can leave a dearer remainder. Enabling a compete unit therefore
  solves twice — once with it off, once on — and keeps the cheaper, which is what makes "use it only
  if it helps" true rather than approximately true. Only paid when such a unit is enabled, and they
  are opt-in. Use this when the alternative is a genuine performance question (e.g. `BR Pair+EO` vs
  `EOPair`).
- `"force"` - the Replacement's Steps entirely replace the region's when enabled, no comparison. Use
  this when the alternative exists for a knowledge/curriculum reason, not a speed one (e.g. `ZBLL`
  -> `OCLL+PLL` for someone who doesn't know full ZBLL - ZBLL will ~always look cheaper by MCC, so
  racing it would defeat the point), or for what a solver would _rather_ do (CFOP's XXcross).

What a forced unit does when one of its Steps produces nothing is **the unit's**, not the caller's:
`Replacement.fallback`, defaulting to whether any of its Steps searches. A search that finds nothing
within its caps is an ordinary outcome, and solving the region normally is what anyone wants then -
an XXcross when there is one, the cross and pairs otherwise. An alg table with no alg is a data gap,
and falling back would hand a solver the very Steps they excluded, so that _errors_ - which is how
gaps in two shipped sets surfaced. A unit that searches but whose fallback is still unusable sets
`fallback: false`: ZZ-C, ZZ-D and ZZ-CT search their F2L-1 when built as blocks, and their fallback
ends on ZBLL.

A unit may offer **variants**: several lists of Steps, the first the default, one of which the
caller picks (`UnitOptions.variant`) before the solve. Roux's `zbRoux` places DF and DB with the
edges oriented and then does whichever last layer the solver knows: ZBLL, OCLL + PLL or COLL + EPLL.
A technique cannot say that, since it swaps one version of a Step for another and these differ in
how many Steps there are; nesting a Replacement in a Replacement would, at the price described under
"Techniques". Variants are not raced against each other, because which one applies is what the
solver knows. They are resolved where techniques are, so the runner never sees one.

There used to be a third mode, `"prefer"`: a `force` that falls back. Each unit made only one of the
two meaningful - forcing an XXcross that errors whenever the search comes up short is useless, and
preferring OCLL + PLL only hides data gaps - so the choice moved from the caller to the unit.
`"prefer"` is still accepted, as an alias of `force`, until the next major version.

Within any Step, core or a unit's own, Strategies race by cost, but a Strategy may declare a `tier`:
a higher tier is tried only when every Strategy of every lower tier produced nothing. That is for
alternatives cost cannot rank because they do different amounts of work - an XXcross always costs
more than an X-cross on its own, so a race would never pick it - and, in a forced unit that falls
back, it gives a fallback chain (XXXcross -> XXcross -> X-cross -> plain cross) that is a
preference, not a price. What makes a Strategy "produce nothing" is ordinary: a search that hits its
depth cap, node cap or time budget, or a lookup with no case. The depth and time caps are
overridable per solve for a unit's own searches (`UnitOptions.searchMaxDepth` /
`searchTimeBudgetMs`, across all its Steps, or per Step under `UnitOptions.stepOptions`), as they
already were for a core Step's.

```ts
interface UnitOptions {
  enabled?: boolean; // Defaults to false in the LIBRARY. A Method may recommend
  // a `compete` one on via `recommendedSettings.replacements`,
  // and the caller still overrides that - see the note below
  // for why `force` is different.
  mode?: "compete" | "force"; // default per the Replacement's own definition,
  // but always caller-overridable - a Method
  // author picks a sensible default mode, they
  // don't get to lock it.
  stepOptions?: Record<string, StepOptions>; // the unit's own Steps, by their ids
}
// settings.replacements: { [replacementId: string]: UnitOptions }
```

**On a Method recommending a Replacement ON.** The original rule here was absolute: no
per-Replacement "on by default", regardless of how good an idea the Method author thinks it is. That
is right for a `force` unit, where "on" changes what the solver is _allowed_ to do and a caller can
be handed a solution they cannot execute. It is the wrong rule for a `compete` unit, because
`compete` already carries the guarantee the rule was protecting - the runner solves once with the
unit off and once on and keeps the cheaper _whole_ solve, so enabling one cannot make a solve worse.
What it costs is time: a second solve, plus whatever the unit itself costs.

So the rule is now **a Method may recommend a `compete` Replacement on; a `force` one stays
caller-only.** No shipped method currently does. CFOP's exhaustive F2L pair-order search was the
first, until it stopped being a Replacement and became the F2L Step's own strategies; the trade it
made explicit is the general one - roughly 2x the wall clock for ~3 moves of F2L. A solver whose job
is to find the good solution should take that; one being driven interactively may not.

Replacements are defined against the base Method's core-step sequence only - no
replacement-of-a-replacement.

### Techniques

ZZ was the method that asked for nesting. EOLine replaces EOCross, and after a line F2L is block
building, not pair inserts. ZZ-C replaces F2L and ZBLL. With both on, ZZ-C's F2L-1 has to be blocks
too. Making EOLine cover `[eoCross, zzF2l]` and letting ZZ-C replace part of that would mean
splitting one unit with another. The runner assumes a unit is used whole in three places: lookahead
counts a unit as one level from outside, `compete` races the whole region, and a forced unit that
comes up empty falls back to it.

Two other routes were tried and rejected. A combined option per pairing (EOLine+ZZ-C, and so on)
multiplies with every option added. Letting the cube decide, with block strategies in a fallback
tier behind pair inserts that fail without the whole cross, gets the wrong answer: an EOLine that
happens to leave the cross solved would silently switch to pairs.

So a step that a method does more than one way is a **technique**. The method declares a key and its
values, `techniques: { f2l: { values: ["pairs", "blocks"], default: "pairs" } }`. Each step it
affects is listed once per value, as whole Steps sharing an id, each tagged
`technique: { f2l: "pairs" }` (`techniqueSteps` builds them). A step two techniques shape is listed
once per combination, tagged with both: ZZ-C's F2L-1 has a version for every pairing of `f2l` and
OCLS mirroring. A Replacement may `sets: { f2l: "blocks" }`. Before solving, one pass works out the
active value per key and keeps each step's version for it, in the core list and in every unit.
Everything after that pass sees plain Steps, so the runner, lookahead, scope pairs and `stepOptions`
are untouched.

- **A setter is forced or raced whole.** A `compete` unit does not always run, so the value would
  only be known mid-solve, and carrying it through the solve is the cost of nesting all over again.
  So a competing setter is raced as whole solves instead: once with it off, once with it forced,
  keeping the cheaper. It costs both solves' time (ZZ with EOLine raced: 270 ms a solve against 42
  and 233).
- **Settings, never the cube.** The value depends on which units are enabled, nothing else.
- **Step-level, not strategy-level.** Each value is a whole Step, because each is a whole different
  way of doing the step. The versions share an id, so scope pairs and options name the step once.
- **Static completeness.** A step without a version for some value of its key is a `SettingsError`
  whatever the settings, as are an undeclared key and two enabled setters that disagree. Pinning a
  strategy of a version not in use is reported as exactly that.
- **Chosen only where it is a choice.** A technique that follows from another option (ZZ's F2L by
  blocks after an EOLine) has no user setting: the caller enables the unit that implies it. One the
  method marks `choosable` is set directly in `SolverSettings.techniques`, and a choice that
  disagrees with a unit that `sets` it is a `SettingsError`.

The choosable ones so far are last-slot **mirroring**. Every last-slot set is authored for the
front-right slot. A method can take another slot by turning the cube (`off`: CFOP's and ZB's `y`
alignment, or in ZZ, which cannot rotate, leaving the front-right open), or by mirroring the alg
onto it, which keeps edge orientation (`left`: the front-left too; `all`: any slot). Which slots the
three pairs may leave open depends on it, and that has to be in their own goal rather than left to
lookahead, which is why mirroring is a technique on F2L-1 and the last-slot step together, and not a
strategy choice on the last-slot step. Each set has its own key, named for what it chooses
(`cplsMirror`, not `cpls`), because cubers mirror some sets and not others: ZZ's defaults are OCLS
and TSLE `left`, CPLS `off`; ZBLS and WV/SV default to `off`.

### Overlapping Regions

Two `compete`-mode Replacements can have regions that overlap without being identical (e.g. one
covering `[brPair, eo]`, another covering `[eo, lxs]`). When more than one enabled Replacement's
region overlaps another's, the solver cannot just race each region independently against baseline -
it has to find the cheapest way to **cover the whole connected span** using non-overlapping blocks,
where each block is either a single plain Step or one enabled Replacement used across its _entire_
declared region (no partial application). This is a small weighted-interval-scheduling DP over the
Method's step sequence: for each position, the best cost is either "plain Step here + best-so-far up
to the previous position," or "some Replacement ending exactly here + best-so-far up to just before
that Replacement's region starts" - take the minimum across both options at every position.

`force`-mode Replacements are simpler and sit outside this DP: they deterministically consume their
region when enabled, no comparison, and their region is carved out as a fixed block before the DP
runs on whatever remains. Two enabled `force`-mode Replacements are only a conflict if their regions
actually overlap each other (e.g. two different force-mode alternatives both registered against
`[zbll]` - the caller must enable at most one; this should be a settings-validation error, not
silent last-one-wins behavior).

Lookahead crosses a region's boundary by the Step ids it covers. A scope pair `["eo", "lxs"]` holds
whether `eo` was solved plainly, by `eoPair`, or by `EODR+LS`'s `eodr` step: a unit's last Step is
chosen on its cost plus the peek past its region, the same score a plain Step is chosen on, and a
peek that reaches a `force` region runs that region's own Steps rather than the plain Steps it
replaces. Between a unit's own Steps the pairs are their own ids - `["ocll", "pll"]`.

Seen from outside, a unit is **one level** of lookahead depth, however many Steps it has: a peek
into it runs all of them, then continues past the region with one level spent. Counting its Steps
instead let a unit's shape decide how far the step in front could see - at depth 1, LXS before a
forced COLL+EPLL weighed COLL alone and never the EPLL its choice left (APB, 30 solves: cost 46.88
-> 51.80). Inside the unit each Step is a level, as core Steps are. (This was an open question until
the measurements in the CHANGELOG: lookahead had stopped dead at a forced unit, so LXS chose blind
before a forced `collEpll`.)

## Extras

An Extra is a Replacement with one addition: a `trigger` gating whether it's even a candidate for
this particular solve. Same `region` (one or more contiguous core Steps - Extras are not limited to
a single Step any more than Replacements are), same `{enabled, mode}` settings shape, same
`compete`/`force` semantics once triggered, same opt-in-only default. The only new piece is the
trigger, which comes in two forms:

- **Boundary trigger**: `(state, ctx) => boolean`, evaluated once at the start of the Extra's
  `region` - "is this opportunistic shortcut even available right now." If false, the Extra simply
  isn't a candidate for this solve; the region falls back to its normal Steps (or whatever other
  enabled Replacement/Extra applies).
- **Checkpoint trigger**: scoped to a `checkpoints` label on an `AlgorithmicPhase`'s `AlgVariant`
  (see Algset schema above) for Extras that can only be recognized _partway through_ an alg already
  in progress (e.g. Winter/Summer Variation, recognizable only after the "pairing" portion of a
  last-slot insertion, before the "insertion" portion). The engine runs up to the checkpoint,
  evaluates any checkpoint-scoped Extras against current state, and either splices in the Extra's
  own Steps (for the rest of its `region`) or proceeds with the original alg. The cut-off step comes
  back as a segment of the Extra's with the core step's `stepId`, and the Extra's Steps follow it.
  Cases with no checkpoints just run straight through - this costs nothing for the common case.
  Mid-search (as opposed to mid-alg) checkpoint triggers are out of scope for v1.

  A checkpoint Extra is situational: it is used only where a route the step raced passes through one
  of its cases, never steered into. `compete` splices where that beats finishing normally; `force`
  splices wherever a case comes up, dearer or not, and finishes normally where none does.
  `at: "move"` (the default, WV/SV) may split after any move of an insert; `at: "phase"` (BLE, EJLS,
  COLL + L5EP) only between a step's phases, so the case has to be handed over, not passed through.

Multiple triggered Extras (and Replacements) with overlapping regions are resolved by the exact same
region-covering mechanism described above - `enabled` and "trigger evaluates true for the current
state" together determine whether an Extra is even a candidate block; the DP (or `force`'s
deterministic carve-out) takes it from there. No separate priority-ordering rule is needed for
nested/overlapping triggers (e.g. one Extra's trigger condition being a strict special case of
another's, both live for the same state): an `AlgorithmicPhase` case-table lookup that doesn't
structurally match the live state simply fails to produce a candidate at all, the same way any
normal case-lookup miss would - a candidate that can't produce a result just doesn't participate in
the comparison.

## MCC (Move Cost) Scoring

Pluggable, not hardcoded:

```ts
interface MoveCostModel {
  cost(move: Move, context: { prevMove: Move | null; index: number }): number;
  sequenceCost?(moves: Move[], prevMove: Move | null): number; // optional, whole-segment
}
```

Context-aware (can weight a move differently depending on what preceded it - e.g. same-layer double
moves are cheap, opposite-hand transitions aren't) so that a real OH-aware model is expressible, not
just a flat per-move-type lookup table. A flat table (à la Trangium's BatchSolver ESQ format:
exact-move -> move-family -> turn-amount -> default fallback) is a trivial special case of this
interface, not a separate mechanism. Solver settings accept `moveCostModel?: MoveCostModel`,
defaulting to the method's `recommendedSettings.moveCostModel` and then to the library's built-in
model - anyone can supply their own instead.

**Whole-sequence models.** Some costs cannot be split per move. `createAlgSpeedCostModel` wraps
trangium's algSpeed (a port of BatchSolver's finger simulation: wrist positions, which finger made
each flick, regrip search), where a move's cost depends on the whole sequence before it. Such a
model implements `sequenceCost`, and every place that prices a _finished_ segment - an alg with its
AUFs, a search result - uses it instead of summing `cost`. Searches still expand on `cost` (the
per-move proxy, MCC by default) and their results are re-priced whole, so a search is optimal for
the proxy, not for algSpeed. Each segment is scored from a fresh grip. All shipped methods recommend
this model; CFOP's cross and APB's blocks keep their own phase-level models.

**Default model**: port of `reference/mcc.ts` (kept in the repo verbatim as the source of truth for
the port - do not treat it as scratch/throwaway). That file already decomposes cleanly into this
interface since every one of its penalties only ever looks at `(prevMove, curMove)`:

- Base cost per `MoveFamily`, separate tables for 2H and OH-left (OH-right mirrors via `R<->L`,
  `r<->l`; `M`/`E`/`S` are never mirrored, they're center-relative).
- A half-turn multiplier (`amount === 2`) on top of the base cost.
- 2H penalties: destabilization (opposite-hand-side move immediately following the other hand's
  side) and overwork (identical move family twice in a row, e.g. malformed `R R` instead of `R2`).
- OH penalty: grip-fatigue for same-finger-adjacent face pairs (`U-F`/`F-U` in the left-hand
  baseline).

Porting changes the _shape_ but preserves the _behavior_ of the reference, with two exceptions that
were deliberately decided (not left open) during the actual port:

- **Rotations get the half-turn multiplier.** The reference exempted `x`/`y`/`z` from it (`x2` cost
  the same as `x`); the port applies it uniformly (`x2` = `x` base times the multiplier). A 180
  rotation is genuinely more work than a 90, and dropping the special-case is simpler. Side effect:
  two identical rotations in a row (`x x`) now incur the same overwork penalty as any other repeated
  family, consistent with what that penalty is for.
- **Move direction is cost-neutral.** `isPrime` (`amount === 3`) affects no penalty - `R` and `R'`
  cost the same. A flat ergonomic model has no basis for a direction asymmetry, so `amount` matters
  only via the half-turn multiplier. Reserved for a future model if real data shows an asymmetry.

Three changes happen regardless of those two decisions:

1. Operates on the canonical `Move` type (see above), not raw strings - so the exact same model
   drives the IDA* search's live cost function, not just post-hoc scoring of a finished algset
   entry.
2. Drops the `console.warn`-and-skip path for unrecognized tokens - moot once `parseAlg` rejects
   invalid notation at the parse boundary instead.
3. `prevMove` context threads continuously across step/phase boundaries during a real solve (a
   solver is one continuous physical sequence of turns) - it is not reset to `null` at the start of
   each step. It resets to `null` only when scoring a single alg/segment in isolation via the
   `scoreAlg(moves, model)` helper (starts at `null`); the pipeline runner threads `prevMove` across
   phases itself for a real solve.

## Color Neutrality

Setting: fixed color, some-neutrality subset, or full neutrality. Given "commit early": the solver
evaluates all applicable rotations through the _first_ unit only, picks the cheapest, and solves the
rest of the method normally from there. It does not keep multiple rotations alive through the whole
solve.

"Cheapest" is the unit's cost **plus the lookahead into the step after it**, when that boundary is
in the lookahead scope - the same score the unit's own choice was made on. On the unit's cost alone,
a bigger first block always looks dearer: an orientation whose race picked an X-cross lost to one
that kept a bare cross, which is why CFOP's X-cross in `compete` mode came out _worse_ than forcing
it. Scoring with the peek fixed that, and on plain CFOP it is worth 2 of 64 cost units (40
scrambles: 64.20 -> 62.19, better on 17, worse on 7) for about 1.6x the time; on APB it is a wash
(45.56 -> 45.39, better on 14, worse on 17).

Implementation note: an orientation is a _free_ reframing, so it must not cost moves. The runner
realizes each candidate orientation `o` by conjugating the scramble (`o⁻¹ · scramble · o`) rather
than pre-rotating the state. Conjugation keeps the center permutation solved (so face-move phases
can still finish) and lets the unchanged canonical goals apply, while the move _families_ - and
therefore the MCC cost - reflect the held frame. The reported solution solves the cube held in
orientation `o`; `full` neutrality is the 24 orientations (BFS-generated). See `allOrientations()`.

## Solver Settings: Strategy Selection, Phase-Chaining, and Lookahead

Three related-but-distinct mechanisms, each independently configurable. Easy to conflate since
they're all "consider more than one candidate and pick the cheapest" - kept separate because they
operate at different scopes and get turned on/off for different reasons.

**Implementation status**: this full model is now implemented in the pipeline runner (the step-8
preparation pass, replacing the earlier `stepOverrides`-only predecessor). `stepOptions`
(`forceStrategy`/`enabledStrategies`/`phaseChaining`), `PhaseChainingOptions` (slack-based upstream
pooling via `searchMany`), `LookaheadOptions` (`depth`/`scope`, spanning both adjacent core-Step
pairs and algorithmic-phase pairs inside one Strategy), opt-in `UnitOptions`, the region-covering DP
for overlapping compete regions, force-mode carve-out + conflict validation, and
`MethodDefinition.recommendedSettings` layering are all live and covered by `method_test.ts`. APB
supplies only configuration on top.

**1. Strategy selection** (per Step, e.g. `stepOptions.block223`):

```ts
interface StepOptions {
  forceStrategy?: string; // pin to one Strategy id, e.g. "fbDfdb" - skips racing entirely
  enabledStrategies?: string[]; // omit to enable all registered Strategies for this Step
}
```

Solve mode (default): all enabled Strategies race, cheapest (lookahead- adjusted, see #3) MCC wins.
Pinned/demo mode: `forceStrategy` set, used for teaching tools that want "show me FB->DFDB
specifically." No soft bias mode - force/compete is the whole story, decided as sufficient for now.

**2. Phase-chaining** (per Step, e.g. `stepOptions.block223.phaseChaining`): governs Strategies
whose Phases are chained such that an upstream Phase (typically `SearchPhase`) can yield multiple
candidate branches, each with its own best continuation through the downstream Phase(s) - the
FB->DFDB "try multiple first-block solutions, keep the best FB+DFDB combo" behavior.

```ts
interface PhaseChainingOptions {
  enabled?: boolean; // default true wherever a Strategy's Phases support it
  slack?: number; // upstream candidate pool width. Default 2.
}
```

`slack`'s unit depends on the upstream engine. For a plain (heuristic-less) `SearchPhase` the pool
comes from `searchMany`, where `slack` is **extra moves** of that phase's optimum (a length bound).
For a pruning-table `SearchPhase` (`useAStar`), the pool comes from `searchAStarMany` - a best-first
A\* that keeps popping past the first goal - where `slack` is a **cost** window above the cheapest
solution (A\* pops in cost order, so a cost slack is the natural bound; an admissible heuristic
guarantees the length-slack DFS's intractable branching is avoided). Both are still "candidates
within `slack` of the optimum," just measured in the currency each engine orders by. An A\* upstream
phase feeding a pool must set a `poolStateKey` fine enough to keep distinct any solutions the
downstream phase reads differently (e.g. APB's `rouxFB` keys the pool by the FB region _plus_ the
DF/DB pair, since `dfdb` recognizes on DF/DB and only some FBs leave that pair in a case it
covers) - otherwise the coarse single-search key would collapse the pool to one candidate. See
`searchAStarMany` and `geometry.ts`'s `regionCoordinate`.

This pool is also what lets `rouxFB` search the full slice/wide move set despite `dfdb`'s
recognition only covering the DF/DB placements an outer-move FB reaches: the pool keeps whichever FB
`dfdb` can actually finish (cheapest), so it self-selects the cheap slice FBs dfdb covers and drops
the rest. It's a real (if slightly indirect) example of the mechanism - the pool doubles as a
"downstream-feasibility filter," not just a cost optimizer. The trade is FB-search time: `rouxFB`
now generates and downstream-checks a pool of 15-family candidates rather than one outer-move
solution (still sub-second). A future `dfdb` recognition rework (a goal-verifying lookup instead of
a plain signature match - the dfdb data is complete, so every FB's DF/DB _is_ solvable) would let
the single cheapest slice FB be used directly, without the pool doing the filtering, and faster;
deferred.

This is scoped to _inside one Strategy_, specifically to a `SearchPhase` feeding a downstream
Phase - it is a different mechanism from Lookahead (#3) even though both are "generate candidates,
jointly minimize," because the upstream candidates here come from a search (no fixed enumerable case
list, just many possible move sequences within some slack), which needs the slack-based branching
above rather than a stored `AlgVariant` list.

A phase can also declare that pooling for it is **not optional**, via
`AlgorithmicPhase.branchVariants`. Same mechanism, same data structures; the difference is who
decides. Lookahead `scope` is a caller's tuning knob, which is right when pooling _improves_ a
strategy — and wrong when a strategy is _meaningless_ without it, since the strategy then silently
degrades to something not worth its wall clock depending on settings it does not control. The
exhaustive F2L pair-order search is that case: fixing the pair order while still committing each
level's locally cheapest alg gives back most of the gain (measured: 3 of 6 scrambles came out worse
than the greedy Steps; with pooling, 0 of 6). Ignored on a strategy's final phase, where cross-step
lookahead's `branchTailVariants` governs instead.

**Important refinement**: when a multi-phase Strategy's phases are _all_ `AlgorithmicPhase`s (each
with its own small enumerable case table and `AlgVariant` list - e.g. OCLL feeding PLL), the
relationship between them is Lookahead, not phase-chaining. So they should not be one Strategy at
all: they are two Steps, and where they stand in for a core step they are a Replacement's two Steps
(`["ocll", "pll"]` in the scope). The dividing line is genuinely "does the upstream side have a
small enumerable set of `AlgVariant`s to choose among" (-> separate Steps, joined by Lookahead).

**3. Lookahead** (solve-global, not per-step, since it spans step and phase boundaries):

```ts
interface LookaheadOptions {
  depth: number; // how many Steps ahead to peek; 0 = disabled
  scope?: [fromStepId: string, toStepId: string][]; // restrict to specific
  // adjacent Step pairs; omitted = applies between every adjacent pair up
  // to `depth`. E.g. APB's own recommended default scopes this to
  // [["block223", "brPair"], ["eo", "lxs"]] rather than leaving it
  // fully general.
}
```

A `Method` can ship its own recommended defaults for all three of the above (e.g. APB defaulting
Lookahead on between `block223` and `brPair`, since the r/M final-move substitution in `fbDfdb`'s
DFDB `AlgVariant`s depends on it to do anything) - the solve caller's explicit settings always
override the Method's recommended defaults, which override the library's own defaults.

## Solver API Shape

Async-first from v1, even though the initial implementation may just be synchronous-between-awaits
under the hood:

```ts
function solve(
  scramble: string,
  settings: SolverSettings,
  opts?: { signal?: AbortSignal; maxDepth?: number; timeBudgetMs?: number },
): Promise<SolveResult>;
```

This keeps the signature stable for when real worker-based parallelism gets added. Today the solve
runs synchronously in one task: it does not yield, so an `abort()` issued mid-solve cannot fire
until it has finished, and only a signal aborted beforehand takes effect. `timeBudgetMs` works
throughout (it reads the clock). A caller that needs to stop a running solve runs it in a Worker and
terminates the worker, which is what both demos do.

## Rendering

The solver's internal result object stays rich always (step/strategy/phase identity, moves in
multiple forms, MCC cost, case id/attribution, AUF, alternatives considered and their costs,
cube-state snapshots per segment, color-neutrality decision, tags). A thin render layer picks a
subset/format on top of that - output format is not locked in yet and is cheap to change since it's
just a projection, not core solver logic.

## Reference Materials

- `reference/mcc.ts` - the user's original MCC implementation. Source of truth for the
  `MoveCostModel` default port described above. Not wired into any package yet.

## Implementation Roadmap

Rough build order, each step depending on the last:

1. `packages/cubing-core/src/notation.ts` - `Move` type, `parseAlg`, `formatMove`/`formatAlg`
   (SiGN-style, per Move representation above).
2. `packages/cubing-core/src/cube-state.ts` - cubie-level state (corner/edge permutation +
   orientation), move application, solved-state check, facelet projection for rendering.
3. `packages/cubing-core/src/move-cost.ts` - `MoveCostModel` interface +
   `createDefaultMoveCostModel`, ported from `reference/mcc.ts` per the MCC section above.
4. `packages/cubing-core/src/search.ts` - generic IDA*-style engine, parameterized by goal
   predicate + pruning table + `MoveCostModel`.
5. `packages/cubing-core/src/step.ts` - `Step`/`Strategy`/`Phase` (`SearchPhase`/`AlgorithmicPhase`)
   base types.
6. `packages/cubing-core/src/method.ts` - `Method` base class, Replacement (`compete`/`force`),
   Extra (+ checkpoints), settings schema, solver pipeline runner (async, `AbortSignal`, depth/time
   budget). Brought up to the full `stepOptions`/`PhaseChainingOptions`/`LookaheadOptions` model +
   region-covering DP in the step-8 preparation pass - see the Implementation status note in Solver
   settings above.
7. `packages/algsets` - `defineAlgSet` authoring helper + validation harness (derive each case's
   state signature from its alg at test time rather than hand-storing recognition data - see "Algset
   schema & authoring" above).
8. `packages/apb` - first real `Method` subclass: 2x2x3 (RouxFB+DFDB and DirectBlockbuilding
   strategies), BR Pair, EO, LXS, ZBLL, plus the BR-Pair+EO<->EOPair (compete) and ZBLL<->OCLL+PLL
   (force) replacements.

## Open Questions (Not Yet Resolved)

- None.

Resolved:

- **Lookahead across a Replacement/Extra's boundary** - by scope pairs of _Step_ ids, the static ids
  it always used. A region occupies its Steps, so a pair holds whatever covers them: a unit's own
  run is chosen on its cost plus the peek past its last Step, and a peek into a `force` region runs
  the region's own Steps, since its plain Steps never run. No new setting.

- **Recognition/Lookahead safety for real algset data** - safe by construction rather than by a
  per-Step audit: `runPhase` goal-checks every candidate alg against the phase's own goal predicate
  before it can win, so a variant whose relationship to the case differs from what the Step assumes
  (AUF-conjugate, region-masked, an r/M substitution) is rejected, never applied wrongly. The
  remaining risk is a _missed_ case, which recognition-collision tests (`assertValidAlgSet`) and the
  end-to-end solve tests cover.
- Plain `/eo` subpath - not a gap. APB's `eo` step is the `dbr-solved-eo-(1)` subset of
  `@moishy/algsets/eo-pair` (the BR pair already solved in place), selected by a filter, not a set
  of its own. Likewise `eoBackSlot` is eo-pair's `dfr` subset.
- Naming layer - decided for 1.0: subpath exports are kebab-case (`br-pair`, following the JSR/npm
  path convention) and Step/Strategy/Replacement/Extra ids are camelCase (`brPair`, following JS
  identifiers). Different layers, deliberately different styles.
- The `oll` Extra, `eoBackSlot` and `lxs-back-slot` - all landed (APB's `oll` Extra reuses the `oll`
  set; `lxs-back-slot` is its own subpath).

- Rotation half-turn multiplier and `isPrime` cost-neutrality - decided during the step 3 port
  (rotations get the multiplier, direction is cost-neutral); see the MCC section above.
- `algsets` subpath exports - set up once real case-sets landed (step 7 data import); see "Algset
  schema & authoring".
- ZBLL/PLL data split - stored as separate sets (ZBLL 472, PLL 21), not one folded 493-entry table;
  see "Algset schema & authoring".
- AUF storage - not a stored field; computed dynamically at solve time by `runPhase`, both pre and
  post; see "Algset schema & authoring".
- Strategy selection / phase-chaining / Lookahead settings model - the fuller three-mechanism
  version in "Solver settings" above is canonical, and the pipeline runner now implements it (plus
  the region-covering DP, opt-in Replacements/Extras, and `recommendedSettings` layering), verified
  by `method_test.ts`. Done in the step-8 preparation pass.
