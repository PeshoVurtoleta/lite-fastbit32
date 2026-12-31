# lite-fastbit32 -- the consolidated ledger

*Every design refused, every defect found and fixed, every gate that had to be given teeth,
and the laws each one produced. This is the evidence base the package roadmap builds on.
Nothing here is re-litigated without a **new mechanism** clearing **every** gate the entry
names.*

Scope: `@zakkster/lite-fastbit32` (FastBit32, FastBit1024, BitMapper, FastBit64). Sources:
`.handoff/HISTORY.md` and `.handoff/archive/HISTORY-*.md` (gitignored), `RESEARCH.md`,
`CHANGELOG.md`, `.handoff/research/*`, `.handoff/evidence/*`, `git log`, and the
fastbit lines of `~/.claude/LESSONS.md`. Numbers are copied from those sources as they state
them; a number with no date / host / run count there carries none here either, and says so.

## How to read this file

- Section 0 (the laws) first. Each law cites the entries that prove it.
- Entries are IDs, not a single running number: `A<n>` refused designs, `B<n>` defects,
  `C<n>` gate evolution, `D<n>` shelved, `E` audit 1.7. Within a section, entries are in
  rough chronological order.
- Every entry has: what happened, root cause, evidence (commit sha from `git log` plus a file
  or `.handoff` path), the law it produced, and the gate that now holds it (file name + test /
  tier name). A claim with no findable sha or path says `evidence: NOT FOUND`.
- `.handoff/` is gitignored: those paths exist only in the maintainer's main checkout.
- Tiers: DETERMINISTIC gates run in `npm test` / `npm run verify` every time; STATISTICAL
  gates run once per release on a quiet host; REPORTED numbers gate nothing.

## How to add an entry

1. Take the next free number in the section (never renumber).
2. Title in one line. Then: **What happened**, **Root cause**, **Evidence** (sha + path),
   **Law**, **Gate** (file + test / tier name).
3. A measurement enters only from a run log of that cycle, with date, host (or CI run id), load,
   Node / V8 and run count as the source states them. An estimate is labelled "nominal".
4. An entry is never re-litigated without the new mechanism it demands: the entry names what
   would have to be true (a new engine behaviour, a new consumer, a new gate result), and the
   reopening change must clear every gate listed there.

---

## 0. The laws (read this first)

1. **A zero-box entry is not a zero-box path; make the unsigned form never exist.** A uint32
   double crossing a call V8 does not inline boxes 16 B on Node; one Maglev "not int32" deopt
   makes it permanent for a `Math.clz32` slot. Store and pass int32 (`| 0`), keep results
   signed. *(B3, B10, C8)*
2. **A bare class field is a Tagged field.** On a pointer-compressed engine (31-bit Smi) `#x;`
   boxes every out-of-Smi store; `#x = 0` starts Smi, generalizes to Double and stores in
   place. No bare numeric field declarations; a source pin enforces it. *(B10, C7)*
3. **A gate that cannot fail is not a gate.** Every gate needs a must-fail control that
   fails for its own reason (an `expect` pattern), and a coverage floor counted in events, not
   time, so it cannot pass by missing the thing it tests. *(A10, A11, A12, B2, B4, B11, B12, B18, B19, B21, B22, B24, B25, B28, B29, B31, C7, C9, C14)*
4. **Status bits and "it passed" do not prove the thing was measured.** T6 verifies TurboFan
   through `%GetOptimizationStatus`, in both V8 bit layouts, and fails closed on an unknown
   layout; an unverified lane fails closed with its reason; where T6 cannot be verified at all (V8 < 14) the tier prints a named SKIP, never a silent pass. *(B2, B8, B9, B24, B26, B29, B30)*
5. **Fail closed on every unverified state, including the harness.** An empty or one-cell row and a symlinked entry point (B14), a missing coverage floor (B4), a census blind to helpers (B15) and a write before the last validation (B16) each failed open; an unknown V8 bit layout now fails closed (B8). *(B2, B4, B8, B9, B14, B15, B16, B19, B22, B24, B26, B28, B29, B30, B31, C13)*
6. **Read shared memory once into a local and validate the local.** A restore that validates
   one read and stores another fails open under a concurrent writer. *(B11, B16)*
7. **Public fields cannot be a brand; a `#private` field is.** The public-field shape answers
   `true` for `{}` and a Proxy; the private fields throw TypeError on every forgery for free.
   *(A4, B16)*
8. **Statistical claims are gated once per release by a test designed for noise, never inside
   `verify`.** One `witness:fast` run false-failed 14 of 58 fast rounds. A flaky witness row is
   demoted to REPORTED, not widened. *(C1, C2, C3, C6)*
9. **Timed runs go through the quiet lock; a PRELIMINARY host is recorded, not argued.** A
   NOISY / BUSY host gives NO verdict: the step is PENDING, never re-run for a green. A run that
   spans a host sleep is VOID the same way. *(B20, C5, C6)*
10. **A harness exit must flush.** `process.exit()` drops queued pipe writes; the gate output
    that explains the failure is exactly what is lost. *(B7, B27, B31)*
11. **Every refusal names a kill criterion before coding.** A member with no real consumer or
    recipe is rejected into this ledger, not shipped. *(A1, A2, A3)*
12. **An outside claim about the JIT is a hypothesis until `--trace-deopt` or `%DebugPrint` shows
    it on this engine.** The audit's `rank(31)` deopt did not reproduce in TurboFan code; Maglev
    code on Node 24.22.3 and 26.8.2 does show it (A8, Scope). *(A8, A12, B3)*
13. **Measured numbers enter docs from a run log of this cycle.** A control count came from a
    handoff note ("45", registry had 44) and a REPORTED cost cited a gitignored path; both were
    rejected in review. *(B17)*
14. **A design review that finds one window confounding two causes is a DESIGN rejection.**
    Fix the design (many short windows, a mixed-count floor), not the threshold. *(C9, C10)*

Gate consequence: no single green gate authorises a release. `npm run verify` carries the
DETERMINISTIC tier only; `gate:release` carries the STATISTICAL tier; CI hosts the
cross-platform half.

---

## A. Designs refused

### A1. FastBit1024#select, FastBit32 reverse / rotl / rotr

- **What happened.** Four members were listed as Tier-2 candidates in RESEARCH section 4 with
  the rule "each needs a kill criterion written before coding". At 1.5.0 `select`,
  `nextSubset`, `nextCombination` shipped on FastBit32; `FastBit1024#select`, `reverse`,
  `rotl`, `rotr` were "rejected on the record ... reopen when a consumer appears".
- **Root cause.** No real consumer pattern in the suite or a documented recipe (kill
  criterion). lite-pick was checked and is not a consumer. The ROADMAP S5 ledger carries the
  per-member text; no timing refused them.
- **Evidence.** 529d33e (1.5.0), `CHANGELOG.md` [1.5.0] "Rejected on the record" line;
  `RESEARCH.md` Tier 2 table (section 4). ROADMAP S5 text itself: NOT READ (not a source here).
- **Law.** 11.
- **Gate.** None needed (absence). Reopen only with a named consumer plus a recipe.

### A2. The three multi-word drafts (FastBitArray, MultiBit32, SparseBit1024)

- **What happened.** Three drafts were added to RESEARCH.md and reviewed in section 11.
  FastBitArray: all ops agree with the oracle except `contains` (FB-01 class). MultiBit32:
  `contains` broken, `isFull` broken at capacity mod 32 in {0, 31}, `#check` fails open.
  SparseBit1024: `nextClearBit` returns the first EMPTY word and loops; any bad index corrupts
  the routing word.
- **Root cause.** Out of scope (multi-word is lite-o1 `BitSet`'s); and the drafts re-made the
  signed/unsigned mask mistake FB-01 fixed. SparseBit1024's idea (a routing word over 32 data
  words) was salvaged as FastBit1024 (SC-5 SETTLED: A, 2026-10-10).
- **Evidence.** 37dc47d (drafts verbatim in Appendix A); `RESEARCH.md` section 11.1 verdict
  table; `benchmark/experiments/s11-drafts.mjs` (27291e4). Host stated there: node v22.22.0 /
  V8 12.4, x64 Xeon @ 2.1 GHz cloud container, read as ratios.
- **Law.** 11; a mask compare is a signedness bug until proven otherwise (B1).
- **Gate.** `test/FastBit1024.test.mjs` and the torture tiers cover the salvaged class; no
  gate holds the refusal.

### A3. FastBit32768 and FastBitTable32

- **What happened.** An external 1.5.0 audit proposed a 32 x 32 x 32 class and a
  `dense[mask.rank(bit)]` sparse table. Both were rejected in the triage.
- **Root cause.** FastBit32768 breaches the SC-4 / SC-5 boundary ("32 x 32 x 32 is not built
  here"; the multi-word answer is lite-o1 `BitSet`). FastBitTable32: `rank` is already
  documented as the HAMT index; at most a guide recipe.
- **Evidence.** `RESEARCH.md` section 14.2 (2026-10-14); evidence dir
  `.handoff/evidence/audit-2026-10-14/`; commit 435e748.
- **Law.** 11.
- **Gate.** None (absence).

### A4. Public-field and underscore-plus-brand shapes for FastBit64

- **What happened.** The S9 research burst compared FastBit64 storage shapes. The public-field
  shape (the SC-4 2026-10-11 probe) FAILS OPEN: `hasAll({})`, `hasAll({lo: 0, hi: 0})`,
  `hasAll(Proxy)` and `hasAll(forgery)` answer `true`. The underscore + `#brand` shape is
  closed too but costs 24 B of bytecode in `hasAll` (67 B vs 43 B).
- **Root cause.** A public field is not an unforgeable brand.
- **Evidence.** 149bbda (`RESEARCH.md` section 18.1, p1 / p5, 2026-11-05, Apple M4 Pro, Node
  v26.8.2 / V8 14.6.202.34-node.28); maintainer ruling of 2026-11-05 recorded in
  `.handoff/PROPOSAL-fastbit64.md` section 7 (private `#lo` / `#hi` as the brand).
- **Law.** 7.
- **Gate.** `test/FastBit64.test.mjs` forgery rows (`Object.create(FastBit64.prototype)`
  forgery, Proxy, FastBit32, FastBit1024 -> TypeError); `test/FastBit64DocsQA.test.mjs` pins
  the documented brand law.

### A5. Int32Array(2) backing for FastBit64 (and bare-field keep + caveat)

- **What happened.** For the pointer-compressed boxing (B10) the ladder compared field
  initializers, keep + caveat, and an `Int32Array(2)` backing. The typed-array backing lost:
  ~186 B per instance on d8 and ~361 B on node (vs ~48 / ~42 B), with the same call-boundary
  boxing at best.
- **Root cause.** A typed array is a heavier object than two Double fields and does not remove
  the call-boundary box.
- **Evidence.** b9447cb, `RESEARCH.md` section 20.1 (REPORTED, runs repeated 2-3x, R4 node
  rows one run each; Apple M4 Pro, d8 15.7.37); `.handoff/research/fb64-pc/` (gitignored).
- **Law.** 2.
- **Gate.** `test/Hygiene.test.mjs` A12 source pin (no bare class fields).

### A6. Inline duplication of kernel bodies in FastBit64

- **What happened.** To avoid shared free-function kernels, duplicating kernel bodies inline
  was measured: `count` grows 35 B -> 207 B, `lowest` 58 B -> 108 B (p4). Kernels stay shared
  (private; exports wait for S6).
- **Root cause.** V8 14.6 inlines a body only under 460 B, and one loop's inlining shares a 920 B cumulative budget (RESEARCH 18.1, p5-inline.out); bytes in a hot body are the cost.
- **Evidence.** 149bbda, `RESEARCH.md` section 18.1 "Inlining (REPORTED, V8 14.6, limit 460 B)".
- **Law.** Bytes in a hot body (suite law); see also 1.
- **See also.** A12 (one merged 64-bit popcount, declined).
- **Gate.** `test/FastBit64Kernels.test.mjs`; T6 `--no-turbo-inlining` child
  (`test/torture/t6-fb64-noinline.mjs`, C8).

### A7. Flat-row confirm in the witness (cellwise median of 3)

- **What happened.** A confirm for flat rows, like the slope confirm, was tried and rejected:
  49 / 60 med3 spreads were <= 0.132 ns, so the pre-fixed rule failed. Flat rows stay
  single-process.
- **Root cause.** The rule was stated before the data and the data did not meet it.
- **Evidence.** 3c94d49 `CHANGELOG.md` [1.6.0] "Witness: a flat-row confirm ... was
  tried and rejected".
- **Law.** 8 (a pre-fixed acceptance rule decides, not the wish).
- **Gate.** `test/WitnessConfirm.test.mjs` (slope confirm only).

### A8. Audit claim: `rank(31)` deopts after warm-up

- **What happened.** An outside audit claimed `rank(31)` deopts (`(1 << 31) - 1` overflows).
  `rank-deopt.mjs`: 2e6 calls on bits 0..30, then 2e6 on bit 31 under `--trace-deopt`: 4
  bailouts, all OSR / insufficient-feedback in the probe's own loop, 0 overflow reasons.
- **Root cause.** In `FastBit32.rank(31)`'s TurboFan code the `- 1` feeds only `&`, so V8
  truncates to Word32; no overflow check.
- **Evidence.** 435e748; `RESEARCH.md` section 14.1 row 2; probe in
  `.handoff/evidence/audit-2026-10-14/` (node v26.8.2 darwin/arm64).
- **Law.** 12.
- **Gate.** None; `test/Pinned.test.mjs` pins the 31-bit rank values (not re-verified here).
- **Scope (burst be, 2026-12-30).** Holds for FastBit32.rank(31) in TurboFan code.
  FastBit64.rank(31) has another body and does overflow-deopt there, once per function, on all
  five Nodes run (18.20.8, 20.20.2, 22.23.5, 24.22.3, 26.8.2); so does FastBit32.nextSubset
  when it is not inlined. Maglev code of FastBit32.rank(31) does too on Node 24.22.3 and
  26.8.2. 0 B/op after it, in optimized code. Evidence `.handoff/evidence/be/` (provenance in
  A12).

### A9. Section 16 "from siblings": what was NOT taken

- **What happened.** Reading lite-o1 `BitSet` / `RankSelect`, lite-loglogn `StratifiedBitset`
  and the RoaringSet proposal: fastbit is ahead on `select` (a branchless 5-step descent; the
  sibling loops up to 31 times), signed int32 results (siblings box keys >= 2^31) and
  `_full`-based `nextClearBit`. Roaring containers buy nothing at 1024 bits. Taken: the COUNT
  gate idea, counting set ops, range ops, `prevSetBit`, input-law prior art.
- **Root cause.** n/a (a boundary decision).
- **Evidence.** 57fd897, `RESEARCH.md` section 16 (code read only, no probe).
- **Law.** 11.
- **Gate.** Taken items became G1 / G2 / R-L3 (1.6.0): `test/FastBit1024Counts.test.mjs`,
  `test/FastBit1024Ranges.test.mjs`, torture T-tier rows.

### A10. 1.8.0 word ops: what the research burst declined (2026-11-21)

- **What happened.** The word-ops research burst (xor / invert on FastBit32 and FastBit64, a symmetric-difference
  count on all three classes) probed four rungs and declined three shapes: (1) the one-pass FastBit1024 count
  (walk the words that are non-empty in either set, popcount the xor); (2) `xor` / `invert` on FastBit1024; (3) any
  `>>> 0` store of a result. It also found that neither the T0 laws nor an inlined B/op lane can see (3).
- **Root cause.** (1) `size + other.size - 2 * intersectionSize(other)` walks only the words non-empty in both sets
  and never read more words on any of 1,600 pairs (0 vs 15.32 mean on sparse disjoint halves, 0 vs 23 for a 700-slot
  pool against one id outside its words; equal only when the word summaries coincide). (2) FastBit1024 has no
  in-place set algebra (SC-5), and `invert` under capacity < 1024 needs a mask and a summary rebuild. (3) A `>>> 0`
  result is a uint32 double: under `--no-turbo-inlining` it boxed 8.000 B/op (FastBit32 invert + serialize, one box
  per 2 ops) and 16.000 (FastBit64 invert + lo / hi), 0.000 for the `~` (int32) body. The same mutant passed every T0
  law (`equalsValue` ignores signedness) and read 0.000 on every inlined lane.
- **Evidence.** This burst's commit (after 4f0ff94): `RESEARCH.md` section 23; `.handoff/PROPOSAL-word-ops-1.8.md`;
  `.handoff/research/word-ops-1.8/` (PROGRESS.md R1-R4, logs/r1-*, r2-*, r3-*, r4-words.out). node v26.8.2 (V8
  14.6.202.34-node.28) and d8 15.7.37, 2026-11-21, one run per lane for R1, R4 and the m-u32 lanes, two for the R2 /
  R3 z lanes (base and `-b` logs) (deterministic counts, not timings; host load1 33-38, which a count does not depend
  on).
- **Law.** 1, 3, 11. A word-op law is compared bitwise, never with `.value ===`: x passed in its uint32 form breaks
  5,057 of 20,196 FastBit32 pairs in the `=== x` form (every mutator stores an int32), and the constructor's `>>> 0`
  (E3) breaks 10,090 in the `=== value-before` form. A representation defect needs a representation row and a
  `--no-turbo-inlining` lane; a law cannot see it.
- **Gate.** None yet (no source changed). The PROPOSAL's section 5 gate list (an int32 row per mutator, T6 with a
  `--no-turbo-inlining` child and a `>>> 0` must-fail control) is the planner's input once Q-GATE is ruled. Reopen
  (1) only with a FastBit1024 that drops its O(1) size; (2) with a consumer for in-place FastBit1024 algebra.

### A11. `const` helpers in FastBit64 (2026-12-29)

- **What happened.** A survey declared the shared helpers (`ctz32`, `popcnt32`, `select32`, `upTo`) as module
  `const` arrows in a private copy of 1.8.0. No library change. TurboFan then drops a call-target check and the
  code shrinks (probe/untimed.log, count / rank / select / countRange / nextSetBit optimized bytes, Node 22.23.5:
  400 -> 356, 468 -> 424, 680 -> 616, 524 -> 460, 428 -> 384; Node 24.22.3: 368 -> 332, 436 -> 400, 656 -> 584,
  492 -> 436, 396 -> 360; `has` the same on both; 27.0.0-alpha: no difference in all six). The log names the check
  `WrongCallTarget` on Node 24. But the bytecode gains TDZ hole checks (probe/led.log, Node v26.8.2: rank
  107 -> 109, countRange 187 -> 191, select 117 -> 121, addRange 175 -> 177) and countRange was SLOWER: median
  ratio 1.043, on the slow side in 16 of 16 rounds (probe/ab.log). The other timed kernels showed no difference
  (medians 0.992 to 1.005; the two null kernels read 0.986 and 1.007; largest identical-copy offset 1.24%). Three
  of 306 tests fail on the variant, in
  FastBit64Kernels, FastBit64Parity161 and WordOps18 (probe/untimed.log); that all three are source-shape pins is
  the survey's statement (README.md).
- **Root cause.** Why countRange is slower: OPEN. Its timed loop inlines the same popcnt32 and upTo calls in
  both builds (probe/led.log). Why a `function` binding keeps the check is not proven either.
- **Trap.** The first timed run is VOID (probe/ab-1-void.log): the slowed control multiplied by a number and its
  inverse (README.md) and was not slower. In the valid run it is SLOWER on the five popcnt32 kernels
  (1.126 to 1.425).
- **Evidence.** `.handoff/evidence/bd/survey/` (README.md; probe/ab.log, ab.mjs, ab-1-void.log, led.log, led.sh,
  untimed.log). 1.8.0 = FastBit32.js sha256/8 ca3c360f (9841d1c). REPORTED; darwin arm64, one CPU type. Timing: 16
  interleaved rounds on node v26.8.2, 2026-12-29, host PRELIMINARY (load1 4.25). Untimed, host PRELIMINARY: led.log
  (node v26.8.2, 2026-12-29, load1 3.21); untimed.log (load1 3.77; states no date, and no Node version for the test
  run; survey: 2026-12-29).
- **Law.** 3; bytes in a hot body (suite law).
- **Gate.** None (declined). Reopen with: the countRange slowdown explained or gone under the same pre-fixed
  rule on Node 22, 24 and 26, the three pins re-ruled, and the full suite, torture, T6 and d8 run on the variant
  (none of torture, T6, d8 or the full suite was run).

### A12. One merged 64-bit popcount for both FastBit64 words (2026-12-29)

- **What happened.** A survey tried one helper counting both words, used by count, rank, countRange, countMasked
  and symmetricDifferenceSize, on private copies of 1.8.0. No library change. Both forms are declined.
  - Form 1 (merge at the 4-bit step, popcnt64 166 B against popcnt32 96 B; probe/pc64/untimed.log). Faster on the five
    method lanes that use it on Node 22.23.5 / 24.22.3 / 26.8.2 (ab-2-node22 / 24 / 26.log, host QUIET; median ratios:
    count 0.952 / 0.952 / 0.948, rank 0.947 / 0.946 / 0.930, countRange 0.941 / 0.935 / 0.939, countMasked 0.954 /
    0.949 / 0.944, symDiffSize 0.944 / 0.949 / 0.944; no lane SLOWER). But the merged sum can exceed int32 and adds an
    "overflow" deopt in Maglev code on Node 24 and 26 where 1.8.0 has 0 on the same (`full`) input (dy.log: a = 1.8.0,
    m = form 1, dc = the control): Node 26.8.2 m reads 1, Node 24.22.3 m reads 1 by default and 9 with
    `--no-turbofan`; Node 22.23.5 reads 0.
  - Form 2 (merge at the byte step, m2, 173 B, sums stay Smi; ledger.log). On `full` input no overflow deopt on
    the three Nodes, and on `top` input none that 1.8.0 lacks (dy.log). But SLOWER in three loops on Node 24
    (ab-4-node24.log): big64 1.169, mixed64 1.112, slots 1.486, each on the slow side in 16 of 16 (mixed64 14 of
    16) rounds. Node 22 and 26 had no SLOWER lane (ab-4-node22 / 26.log). All three form-2 runs are host
    PRELIMINARY (load1 3.16 to 4.02).
- **Root cause.** Form 1: the sum leaves int32. Form 2 on Node 24: OPEN, cause unknown; the slots loop inlines
  the same methods in all three builds (tr.log), so the survey rules out the inlining budget there.
- **Traps.** (a) The first deopt check read 0 against 0 with a control that never fired, so it meant nothing (survey
  statement, README.md). (b) A warm-up that reaches TurboFan hides the Maglev window: in dy.log form 1's deopt is gone
  at 20 or more warm-up steps under default flags and stays with `--no-turbofan`. (c) A boxing control that writes one
  slot twice can lose its first store: with both stores inlined into one TurboFan body, Node 22, 24 and 26 read 16 for
  32, or 0 for 16 (Node 18 and 20 read in full): write a ring. (d) A boxing control with a loop-constant argument can
  box once per loop (0.0008 B/op on Node 24 with `--no-turbofan`, 16 in the other flag sets and Nodes): read the
  argument from memory. (e) A bit-by-bit reference that allocates voids the GC check of the code it checks. (f) The
  new_space read cost is not the same in a calibration loop and between two chunks (48 B on Node 22.23.5): a small
  negative steady reading is the read, not the code. Source of (c) to (f): burst be, `.handoff/be/PREREG.md` V-3, V-7,
  V-1, V-13; first-pass rows in `.handoff/evidence/be/out/v1-r*/` ((f): the read costs in review/numbers.txt).
- **CLOSED (burst be, 2026-12-30).** Raised by dy.log: 1.8.0 on the `top` input (sets {31, 63} and {31, 32}) read
  overflow deopts on Node 24.22.3 only (rows `v24.22.3 top a`: up to 9 by default, 0 from 160 warm-up steps; 11 with
  `--no-turbofan`). 1.8.0 deopts on Node 24.22.3 when popcnt32's first line leaves int32 (bit 31 set, bit 30 clear,
  about a quarter of random words), in Maglev code, once per function (in the reviewer's runs one calling loop twice),
  at every signed popcount site; Node 18.20.8, 20.20.2, 22.23.5 and 26.8.2 read 0 overflow deopts there. Steady state
  after it, in optimized code: 0 B/op (below the 0.1 bar) on all five (control 16 to 32); rows with no optimizing tier
  (Node 22.23.5 `--no-turbofan`) carry no verdict. On Node 24.22.3 the deopt costs a one-off allocation while the
  code is unoptimized: FastBit64.count median 23536 B, max 35200 B (9 runs, default flags, 5 warm-up steps of
  200 calls); with no trigger 200 to 1376 B (FastBit64.count, 9 runs, all warm-up lengths); all signed popcount sites, max 94872 B (93 runs). It
  can also come after warm-up, when a fresh caller reaches the method's own Maglev code (Node 24, 400 warm-up steps in
  the first caller: 4 of 13 lanes, up to 27552 B, one run each, reviewer's run). `| 0` on that line does not remove
  the deopt; two forms that stay inside int32 do, at 24 to 38 B more bytecode in popcnt32 (probed on private copies,
  not timed, not applied). Maintainer ruling 2026-12-30: accept the one-off allocation, no engine change (Q-c6-1 a); no Node
  download, so Node 22.0 to 22.8 and Node 23 stay "not tested" (Q-c6-2 a; the local 22.23.5 has no Maglev). NOT
  tested: Node 22.0 to 22.8, Node 23, x64, d8. Evidence `.handoff/evidence/be/`, `.handoff/be/PROPOSAL-c6-close.md`.
- **Not run.** Form 1: the slots and mask-match loops on Node 22 and 24 (Node 26 only: 0.826 FASTER and 0.982 no
  difference, ab-3.log, host PRELIMINARY load1 3.00). Form 2: no test file, torture, T6 or d8 run is recorded. The
  full suite: neither form.
- **Evidence.** `.handoff/evidence/bd/survey/` (README.md; probe/pc64/ab-2-node*.log, ab-3.log, ab-4-node*.log,
  dy.log, dy.sh, dy.mjs (the dy.log inputs), tr.log, untimed.log, ledger.log). 1.8.0 = FastBit32.js sha256/8 ca3c360f
  (9841d1c). REPORTED; darwin arm64, one CPU type; timing 16 interleaved rounds, 2026-12-29 UTC. Untimed, host
  PRELIMINARY: untimed.log (load1 2.42; byte counts on node v26.8.2) and ledger.log (load1 5.99, node v26.8.2),
  2026-12-29 UTC; dy.log (load1 4.02) and tr.log (load1 2.66) state no date (survey: 2026-12-29).
  Burst be (the CLOSED bullet, traps (c) to (f), A8's Scope): `.handoff/evidence/be/` (out/numbers.txt,
  out/judge-all.txt, out/r*/table.txt, out/v1-r*/table.txt, out/r5/; review/numbers.txt, review/recheck2.txt,
  review/recheck3.txt), rules in
  `.handoff/be/PREREG.md`; private copies of 1.8.0 (ca3c360f) at 807b66b. REPORTED, untimed; darwin arm64, one CPU
  type; Node 18.20.8, 20.20.2, 22.23.5, 24.22.3, 26.8.2; 2026-12-30 UTC; host PRELIMINARY (load1 2.45 to 7.01 per rung,
  PROV.txt; the reviewer's fresh-caller run load1 7.55).
- **Law.** 3, 12.
- **Gate.** None (declined). Reopen with a form that adds no new deopt AND is not slower in the big, mixed and
  slots loops on Node 22, 24 and 26 (README.md). See also A6.

---

## B. Defects found and fixed

### B1. FB-01: `hasAll` returned false for bit-31 masks (1.2.1)

- **What happened.** `hasAll(mask)` returned `false` whenever `mask` carried bit 31 in unsigned
  form: `new FastBit32().add(31).hasAll(0x80000000)` and `new FastBit32(-1).hasAll(0xFFFFFFFF)`
  were `false`; a mapped mask from `getMask` with bit 31 too.
- **Root cause.** The 1.2.0 body `(value & mask) === mask` compared a signed int32 to an
  unsigned double.
- **Evidence.** f880047 (1.2.1, 2026-10-06); `CHANGELOG.md` [1.2.1] Fixed FB-01 (QA: 0
  mismatches; an instrumented QA run counted 601,352 hasAll comparisons, "no gate prints this
  count").
- **Law.** A mask compare is signedness-agnostic or it is a bug; `mask` and `mask >>> 0` must
  answer identically.
- **Gate.** `test/S1HasAllEdges.test.mjs`; torture T-tier control `hasall-old`
  (`test/torture/controls.mjs`, reinstalls the 1.2.0 body, expect `T3: ECS size-1 idx 31`).

### B2. T6 lanes measured unverified code (T6-FIX)

- **What happened.** T6 B/op went red under host load on a callee that had not been optimized
  yet; a lane could "pass" measuring baseline code.
- **Root cause.** The harness did not force and verify TurboFan for the op, the baseline and
  the registered callees.
- **Evidence.** d88876e (T6-FIX + R-L3b); `.handoff/evidence/t6-fix/`; `CHANGELOG.md` [1.6.0]
  "T6 B/op lanes measure verified-optimized (TurboFan) code" (90 callees registered per the
  archived HISTORY; not re-counted here).
- **Law.** 3, 4. A hypothesis in this entry ("a non-inlined callee left unoptimized boxes the
  unsigned double") was later REFUTED as the load cause (B3).
- **Gate.** `test/torture/harness.mjs` `measureBop` (synchronous `%OptimizeFunctionOnNextCall`,
  `%GetOptimizationStatus` before and after each window); torture guard 6; controls
  `bop-unoptimized`, `bop-unoptimized-callee`. Since burst bf1 both also need the 34 noinline child lanes (B31).

### B3. `highest()` boxed a float64 into `Math.clz32` (T6-LOAD, T6-FIX2; 1.6.1)

- **What happened.** CI macos node 26.8.2 (run 42066992411) read 16.000 B/op on both unsigned lanes (load1
  137.66 on 3 cpus, seed 2085328061). After one Maglev "not int32" deopt (a word >= 2^31
  reaching optimized code), V8 stopped speculating on the `Math.clz32` call and passed the
  float64 field as a boxed HeapNumber: 16 B per `highest()` call on Node.
- **Root cause.** `Math.clz32(this.value)` on an unsigned double field; the load keeps Maglev
  code live. Deterministic A/B 3/3. The hypothesis "non-inlined TurboFan callee" was REFUTED.
- **Evidence.** 9a9d1b0 (T6-FIX2), a7db8dd (docs), fddf34e (1.6.1);
  `.handoff/research/t6-load/`, `.handoff/evidence/t6-fix2/` (census.txt, golden.mjs,
  orch-confirm-frozen.mjs); `CHANGELOG.md` [1.6.1] Fixed (200,085 golden vectors vs the 1.6.0
  build, `HighestParity161` 100,000 seeded words). Fix: `31 - Math.clz32(this.value | 0)`.
- **Law.** 1, 12. Only `highest()` was affected; every other `Math.*` call takes an int32
  (census over every method that feeds `this.value` to a `Math.*` call, 11 pre-pass rows).
- **Gate.** `test/HighestParity161.test.mjs`; T6 feedback-poisoning pre-pass (a witness class
  with the 1.6.0 body must read >= 15.9 B/op or T6 fails "the pre-pass did not take");
  control `t6-highest-old`.

### B4. T3 SAB race controls could pass by missing the race (DESER-FIX)

- **What happened.** The FastBit1024 shared-memory row's race controls could pass without ever
  hitting the window; a must-fail control that cannot fail is the failure mode.
- **Root cause.** No coverage floor; controls matched a generic failure, not their own reason.
- **Evidence.** 9e597dc; `.handoff/evidence/deser-fix/` (provenance.txt: node v26.8.2, load1
  5.88 at start, PRELIMINARY, runs UNTIMED); `CHANGELOG.md` [1.6.0] "Torture T3
  shared-memory row".
- **Law.** 3. Floors are counts, no clock: deserialize header re-read window >= 64 hits,
  loadFrom at capacity 500 tail-word window >= 8 hits; chunks repeat only while a floor is
  unmet (at most 64); a break is never retried.
- **Gate.** `test/torture/t3-adversarial.mjs`; controls `fb1024-deser-snapshot`,
  `fb1024-load-snapshot`, `t9-expect-swap`; T9 honors `expect`; `torture:controls` takes names.

### B5. FastBit1024 getter captures defeated tree-shaking (TREESHAKE-FIX; 1.6.0)

- **What happened.** An `export { FastBit32 }` bundle was 1134 B min+gz instead of 1059 B.
- **Root cause.** The two intrinsic getter captures (the %TypedArray%.prototype `length` and
  @@toStringTag getters) were impure at module scope, so a bundle that never used FastBit1024
  kept them.
- **Evidence.** 54f8f58; `.handoff/evidence/treeshake-fix/` (bundle-check.log);
  `CHANGELOG.md` [1.6.0] (REPORTED: esbuild 0.28.2 --bundle --format=esm --minify | gzip -9,
  one run, 2026-11-05).
- **Law.** Module-scope captures are `/* @__PURE__ */` IIFEs; bundle size is a deterministic
  fact that needs a gate, not a README sentence.
- **Gate.** `test/BundleShake.test.mjs`; `npm run bundle-check` in `prepublishOnly`.

### B6. Torture entry guards failed on node 18 - 24 runners (CI-1, CI-2)

- **What happened.** First hosted CI: the replay row and the `--minor-ms` probe failed on
  older runners.
- **Root cause.** The replay row compared stderr with PIDs in it; `--minor-ms` was assumed
  present.
- **Evidence.** fee4785 (and 8c56802 for the workflows); CI run 42066992411 on 938a84c
  (CI-1..3 confirmed fixed, `npm test` 831 / 831 on all legs); `CHANGELOG.md` [1.6.1].
- **Law.** A test that runs on one engine is not a test that runs on the matrix.
- **Gate.** `test/TortureGuards.test.mjs` (PID-normalized replay stderr; `--minor-ms`
  probed); `.github/workflows/ci.yml`.

### B7. `process.exit()` dropped queued pipe output (CI-3)

- **What happened.** On a pipe, torture's final lines were lost, so a red leg explained nothing.
- **Root cause.** `process.exit()` before stdout / stderr drained on a slow pipe.
- **Evidence.** 938a84c; `.handoff/research/ci3/` (repro-ci3.mjs, stall-burst.mjs);
  `CHANGELOG.md` [1.6.1] Testing / CI.
- **Law.** 10.
- **Gate.** `test/TortureFlush.test.mjs`; `test/torture.mjs` flushes before every exit.

### B8. T6 harness read one V8 bit layout (CI-4)

- **What happened.** On node 20 / 22 / 24 (6 legs red at torture guard 6) torture refused to
  run: "TurboFan is unavailable", status 0x51 = TurboFan.
- **Root cause.** V8 <= 13.6 keeps kAlwaysOptimize at bit 2 (TurboFan 0x51 vs 0x29 on newer).
  Reproduced with official node 22.23.4 / 24.22.2 (maintainer-approved download).
- **Evidence.** 9f57c7c; CI run 42066992411; `.handoff/research/ci4/`;
  `CHANGELOG.md` [1.6.1]. Also fixed in the same unit: DEP0152 (the GC watcher reads
  `detail.kind` only).
- **Law.** 4, 5. The layout is detected once by two probes and normalized; an unknown layout
  fails closed. Review r1 rejected 3 LITERAL (teeth), r2 approved.
- **Gate.** `test/OptStatusLayout.test.mjs`.

### B9. T6 on V8 < 14: a named SKIP, not a hole (CI-5)

- **What happened.** On old V8 forced optimization stays concurrent / Maglev, and the withhold
  controls hit a fatal CHECK. The maintainer ruled (2026-11-05) "T6 needs V8 >= 14; named
  SKIP". Review r1 rejected 3 LITERAL (the runner skip predicate failed open on node 26).
- **Root cause.** T6's claim cannot be verified below V8 14; silence would read as a pass.
- **Evidence.** a035697; CI 42091755714 on a7db8dd, 12 / 12 green (node 20-24 print a named
  `T6 SKIP`, 6 T6 controls skipped; node 26 T6 37 / 37); `CHANGELOG.md` [1.6.1].
- **Law.** 4, 5.
- **Gate.** `test/T6Floor.test.mjs`.

### B10. FastBit64 stores boxed on pointer-compressed engines (FB64-PC)

- **What happened.** d8 15.7.37 (pointer-compressed): `setWords` / `loadFrom` / `toggle` /
  `union` boxed a HeapNumber per word outside [-2^30, 2^30 - 1], even inlined. Per 1e6 ops on
  d8: setWords 23-24 (Maglev 47), loadFrom 22, union 22, toggle 11, add 11; reads 0. Node
  unaffected.
- **Root cause.** `#lo; #hi;` defines each field undefined first, so the constructor's Smi
  store generalizes it to Tagged (d8 `--trace-generalization`). `#lo = 0; #hi = 0;` generalizes
  to Double: stored in place.
- **Evidence.** b9447cb (`RESEARCH.md` section 20, probe ladder R1-R7g, REPORTED, runs 2-3x),
  912bf67 (fix, A9 / A12 / A16), 7acb17e (gates, A10 / A11). Cost stated, not hidden: R6b
  (Apple M4 Pro, d8 15.7.37, 2026-11-08T20:52:53Z, load1 2.33 -> 2.45, K = 7): mixed toggle
  1.002 -> 3.685 ns/op (z/a 3.678). Ruled A15 "z + stated cost".
- **Law.** 1, 2.
- **Gate.** `test/Hygiene.test.mjs` A12 source pin (names the two bare fields on the pre-fix
  tree); `test/torture/d8-fb64.mjs` (read / store / mutator windows, <= 2 per 1e6);
  `test/torture/d8-loadfrom.mjs` (FB1024, 1e6); T6 u32-storage witness rows and control
  `fb64-u32-storage`. Revert on the pre-fix store: 45 / mutator 45-46 (3 runs, qa).

### B11. FastBit64 SAB row red on hosted ubuntu (FB64-SAB-CI, A5)

- **What happened.** Nightly 42624558856 and soak-nightly 42612283571 (both on 5524792) read
  "INCONCLUSIVE -- the reread control failed open N times in 1024 chunk(s)", shipped 0. Five
  hosted runs, 54 FB64 SAB rows: macOS 20 / 20 pass; ubuntu 10 of 34 INCONCLUSIVE, rate
  5e-8..2e-3, median 7e-6 (design r_min 1.3e-4 from the M4).
- **Root cause.** The back-to-back flipping writer's reread hit rate on hosted ubuntu was 5e-8..2e-3 per call (median 7e-6), against a design r_min of 1.3e-4 sized on the M4 (HISTORY (ac)). Shipped fail-open count 0 everywhere; the control is what starved.
- **Evidence.** 54a9f2d (held writer + dwell witness; SPEC-fastbit64 A17-A19); CI 42760677836
  on 54a9f2d green 12 / 12 (T3 FB64 SAB: dwell 80,763-114,510 / 200,000, mixed 15-20 / 20,
  reread 58-1,106 in chunk 1, shipped 0); `.handoff/research/fb64-sab-ci/` (45 local runs, 0-24
  busy threads, min rate 3.8e-4; held writer H = 64 rate 3.8e-3..5.7e-3 idle);
  `.handoff/evidence/qa-fb64/ci-42760677836-sab.log`. CI 42738445669 (old writer) later went
  green 12 / 12: variance, not a fix. Lane-S night half: SEEN (soak-nightly 43010282719, 9 / 9 legs shipped 0; see B18).
- **Law.** 3, 6, 14. Review r1 REJECTED DESIGN (one sub-ms window confounds preemption: parked
  0xFF = spurious red; parked -1 = vacuous pass); ruled A18: 20 bursts x 10,000 reads, 1 ms
  apart, >= 20,000 -1 AND >= 10 of 20 bursts mixed (A22: >= 4, A24: >= 1; B18).
- **Gate.** `test/torture/sab-writer64.mjs` (held writer); T3 FB64 SAB row dwell witness;
  `test/FastBit64SabSkip.test.mjs` (A18 H1 constants, H7 / H7b / H8 sampler); controls
  `fb64-sab-reread`, `fb64-sab-flip`. Reverts: old writer 1736 / 200000 FAIL; parked -1 mixed
  0 / 20 FAIL; half-burst sampler FAIL (PRELIMINARY).

### B12. T0 FastBit1024 rows had a seed-dependent hole (SOAK-1)

- **What happened.** soak-nightly 42208348480 red on 1 leg (seed 2503656438): T9
  `fb1024-acq-highword` was decorative in T0 for that RNG state. Reproduced untimed
  (`replay-t9.mjs`, the RNG state T9 inherits).
- **Root cause.** The row's precondition (that the acquire reaches the high word) was
  unasserted; it depended on the seed.
- **Evidence.** b85ac00 (SOAK-1); `.handoff/evidence/soak-1/`. Reviews: LITERAL x2 (row
  precondition unasserted; an unprinted "reported" counter) then approved.
- **Law.** 3: a randomized row asserts its own coverage floor.
- **Gate.** `test/torture/t0-laws.mjs` fixed acquire rows with the precondition asserted
  (word-23 row).

### B13. FastBit64 poisoning pass was unproven under a private-field read (B.B2)

- **What happened.** A poisoned `clz32` READ of a PRIVATE uint32 field does not box on V8 14.6
  (private 0.000 vs public 16.000). Under ruling A3 no gate proved the FB64 poisoning pass;
  mutant mutA (opts dropped) survived. B.B2 REJECTED (DESIGN) and parked; ruled A4: a
  public-field read witness (Fb64PubMirror, one poisoning call site fb64Poison).
- **Root cause.** A witness on a private field is blind to the box it is supposed to see.
- **Evidence.** eef5c21 (B.B2 + B.B1b); `.handoff/evidence/fb64-B2/`; `.handoff/rejected/B.B2.restored-*`
  (parked copy); HISTORY entries (u) and (v) (2026-11-06/07). Pub read witness 16.000 B/op;
  mutA 0.000.
- **Law.** 3, 4.
- **Gate.** `test/torture/fb64-lanes.mjs`, `t6-alloc.mjs` FB64 witness; control
  `fb64-poison-opts-drop`; `test/torture/harness.mjs` parity census (typed args + deopted
  compared).

### B14. Witness harness fail-opens

- **What happened.** (a) `gateFlat` passed an empty or one-cell row as NaN / -Infinity. (b) the
  `witness.mjs` entry guard skipped `run()` and exited 0 when started through a symlink or
  realpath-changing path (macOS /tmp, `tmpdir()`). (c) A malformed PRESSURE density subset was
  relabelled HOST (exit stayed 1).
- **Root cause.** Guards that compared the wrong thing and defaulted to pass.
- **Evidence.** efbb377 (gateFlat; a malformed subset fails closed); 3c94d49 (the subset is no longer relabelled HOST); ed3db0f (realpath); `CHANGELOG.md` [1.6.0]
  Witness bullets.
- **Law.** 5.
- **Gate.** `test/WitnessFailClosedQA.test.mjs` (10 cases), `test/WitnessSubsetQA.test.mjs`
  (28 cases, two symlink probes), `test/Witness.test.mjs`.

### B15. Census could not see helpers outside the kernel markers

- **What happened.** `mathOutsideFunctions` (harness.mjs) missed const-arrow fixpoints and a const between markers, and had no var / export const fixture; opened from B.B2 r2 nit 1, then r1 REJECTED 3 LITERAL, r2 APPROVED.
- **Root cause.** A text scanner with a fail-open fixpoint.
- **Evidence.** 01a3665; `.handoff/COMMIT_MSG-outside-fns.txt`; HISTORY (w) 2026-11-08. Live
  outside list 8, census 13 (as stated there).
- **Law.** 5.
- **Gate.** `test/HarnessOutsideFns.test.mjs`.

### B16. FastBit64 `saveInto` / `loadFrom` fail-open shapes

- **What happened.** Engine review of FastBit64 found a FAIL-OPEN throw after write in
  `saveInto` (header stored first); fixed by storing the header last (FastBit32.js sha256/8 a60bcedf, bytecode 192 =
  192). A.B3 oracle tests found 5 guard-drop survivors (tag drop x2, loadFrom offset mask /
  `>= len`, fromArray `n` guard). The 1.6.0-required SAB probe: candidate 1,985,524 accepted,
  14,476 refused, 0 FAIL-OPEN; a mutant that re-reads `src[base + 1]` failed open 649x.
- **Root cause.** A write before the last validation; a guard per argument not tested.
- **Evidence.** e8b4b8e; `RESEARCH.md` section 18.1 p2 / p7 (2026-11-05, Apple M4 Pro);
  HISTORY (r) 2026-11-06.
- **Law.** 5, 6, 7.
- **Gate.** `test/FastBit64.test.mjs` (75 + 7 mutants per HISTORY), `test/FastBit64QA.test.mjs`;
  T3 FB64 SAB row (B11).

### B17. Wrong numbers entered docs from a handoff note

- **What happened.** CHANGELOG [Unreleased] said controls "45 at 1.6.1"; the registry had 44
  (the error came from NEXT.md's PROPOSED DOCS via the brief). Another doc cited a gitignored
  `.handoff` path for a REPORTED cost; and the SAB row lacked fb64-sab-flip + dwell (52 -> 53).
- **Root cause.** A doc number copied from a note, not from a run log.
- **Evidence.** 754292c, 9cb0213; HISTORY (ab) r1 2 LITERAL, (ad) qa C REJECTED on CHANGELOG.
- **Law.** 13.
- **Gate.** `test/FastBit64DocsQA.test.mjs`; reviewer doc-mutants (21 / 24 killed, 3
  equivalent, per HISTORY (ab)).

### B18. A18 mixed bar false-FAILed on correct code (FB64-SAB-MIX, A22)

- **What happened.** CI 42861181198 (de9a5d9) went red on macOS node 22 only: dwell 106028 /
  200000, mixed 9 / 20 (seed 4037211545); shipped fail-open 0, the code was correct. The bar
  was 10 of 20 bursts mixed. Of 41 hosted legs with the held writer (CI 42760677836,
  42766543771, 42852157810, 42861181198, soak-nightly 43010282719) the 19 macOS legs read mixed
  9, 15, 15, 16, 17, 17, 18, 18, 18, 19 x5, 20 x5; ubuntu 19-20. Lane-S night half SEEN
  (nightly schedule 2026-11-11): soak-nightly 43010282719, 9 / 9 legs shipped 0, reread control
  106-740 in chunk 1, mixed 18-20.
- **Root cause.** Bursts are correlated, not independent: beta-binomial fit over the 19 macOS
  legs p 0.888, rho 0.104 (nominal). A18's false-FAIL ~7e-7 assumed independent bursts; the
  fitted model gives (nominal) P(mixed < 10) ~ 8.7e-3 per macOS leg (~4% per CI push of 5 macOS
  legs, nominal). A bad leg looks like whole-leg starvation, so more bursts help little
  (K = 40 bar >= 12 would miss ~2.6e-4 per macOS leg, nominal).
- **Evidence.** de9a5d9; CI 42861181198; soak-nightly 43010282719; `.handoff/evidence/sab-mix/`
  (model, per-leg lines). Fix: A22 (SPEC-fastbit64), maintainer ruling "K=20, bar >= 4
  (Recommended)", 2026-11-12; at commit: (maintainer fills). NOMINAL: P(mixed < 4) ~ 6.8e-5 per
  macOS leg (~3.4e-4 per push); 0 of 41 legs below 4.
- **Law.** 3, 13: a floor that fails correct code is as wrong as one that passes broken code;
  its stated miss probability must come from measured legs (run logs of this cycle), not an
  independence assumption. The parked -1 revert (dwell 200,000, mixed 0) still FAILS at >= 4.
- **Amended 2026-11-12 (A24).** The >= 4 bar's model was refuted: CI 43154836495 (72744e5)
  macOS node 26 read mixed 4 / 20 (dwell 121486) on correct code, exactly AT the bar. Refit
  over the 24 distinct macOS legs of 51 hosted legs (24 macOS, 27 ubuntu; nominal,
  `.handoff/evidence/sab-mix2/`): p 0.836, rho 0.197; miss per macOS leg bar >= 4 3.56e-3
  (~1.8% per push), bar >= 2 6.02e-4, bar >= 1 1.35e-4 (~6.8e-4 per push). The bar is now
  >= 1 (maintainer ruling "Bar >= 1 (Recommended)"); the stuck writer (stores only -1: dwell
  200,000, mixed 0) still FAILS, and fb64-sab-flip still fails on the 10% dwell floor.
- **Amended 2026-12-29 (B25).** The last clause is refuted: fb64-sab-flip read GREEN on 3 of 280 hosted ubuntu legs. The
  bars are unchanged and the control is now deterministic. Held writer, hosted torture rows 2026-11-13..12-28: 0 of 747
  below a bar (460 ubuntu, 287 macOS; dwell min 61,522; mixed min 3 on macOS, which A22's >= 4 would have failed).
- **Gate.** `test/torture/t3-adversarial.mjs` (`FB64_SAB_DWELL_MIXED` = 1, A24);
  `test/FastBit64SabSkip.test.mjs` (H1 constants); control `fb64-sab-flip`;
  `test/FastBit64DocsQA.test.mjs` (CHANGELOG T3 bars == the constants).

### B19. T7 false FAIL: a dead async-function local pinned the segment's last instance (T7-FIX)

- **What happened.** soak-nightly 44299365353 (2026-11-18, b34775d), leg macos-latest / node
  latest = v27.0.0-alpha.0.1.1 (V8 15.6.75.50-node.14), 3 cpus, load at job start 96.19 48.45
  19.83. Seed 3069745017, cycles 16384: `TODO/FAIL T7: segment 2 did not drain to 0 (live=1)`.
  Seeds 1452148634 / 1213775432 green on that leg; the ubuntu alpha and ubuntu 26.8.2 legs
  green; the same alpha passed b34775d the night before (44080134911). First T7 drain red in
  14 soak-nightly runs.
- **Root cause.** TEST HARNESS defect, not a FastBit32 retention. `test/torture/t7-soak.mjs`
  `run()` is async; its inline FastBit32 churn loop's dead loop-local `inst` (the segment's last
  instance) is saved in the suspended generator across `await drain(50)`, depending on the tier
  executing `run()` at the await; concurrent-compile timing (a 3-cpu runner at load 96) decides.
  imgCycle / fb64Cycle / fb1024Churn already lived in plain functions for this reason; the
  FastBit32 loop never moved. Ladder (2026-11-19, local M-series, 12 cores, quiet-lock QUIET,
  load1 1.40-3.68): (1) node v26.8.2 replay of the seed: green. (2) "conservative stack
  scanning on in the alpha": FALSE, `--v8-options` shows the default
  `--no-conservative-stack-scanning`, as on 26.8.2. (3) probe: an async function with
  `const inst` in an inner loop then `await drain()` keeps the segment's LAST object; small
  segments (64 x 64) every segment, every tier, both nodes; T7 size (1024 x 64) segment-
  dependent, moves with --no-turbofan / --no-maglev / --no-concurrent-recompilation
  --no-concurrent-osr (the last pins segments 0-2 every run); a 7-arg call after the loop does
  not clear it (the local's own register); the same loop in a plain function gives live=0 under
  every flag set on both nodes; the MODE=stash control keeps everything. (4) real harness on the
  alpha under --no-concurrent-recompilation --no-concurrent-osr: 16/16 segments `live=1;
  fb32 seg=N cyc=1023 n=63`; default flags on the alpha 0 red of 7 (seed 3069745017 x 5, the
  other two seeds x 1); node 26.8.2 under the flags: frozen old shape pins [1,1,1,1] 3/3.
  (5) old-V8 check (maintainer-approved downloads, node 20.20.2 / 22.23.5 / 24.22.3): the
  no-concurrent flags do NOT pin the old shape on node 20 (V8 11.3) or 22 (12.4) (control BAD,
  `u5-v*-control.log`; probe-r4 / r5); `--jitless` pins it 4/4 segments on node 20 / 22 / 24 /
  26.8.2 / the alpha and the fixed shape drains to 0 on all five. Ruling 2026-11-19 "Switch to
  --jitless (Recommended)": the lane and the control run under `--jitless`.
- **Evidence.** CI 44299365353, 44080134911; b34775d; fix commit: c4fe9cf (T7-FIX).
  `.handoff/evidence/t7-alpha/ci-44299365353-macos-alpha.log`,
  `u1-node26-seed3069745017-20261119T050604.log`, `u3-flags-noconc-3069745017.log`,
  `u3-default-*.log`, `u4-task0-frozen-entry.log`, `u5-v*-control.log`, `u6-*.log`;
  `.handoff/research/t7-alpha/probe-frame-pin.mjs` (probe-r1..r5 logs).
- **Measurement trap.** A replay on a quiet host is not a reproduction: the alpha went 0 red in
  7 replays under default flags (the failing seed x 5). A tier-timing defect needs a flag that makes tiering
  deterministic, not more replays -- and that flag must be checked on every engine the gate
  runs on: --no-concurrent-recompilation --no-concurrent-osr pinned on V8 13.6+ only;
  `--jitless` (interpreter only) pins on V8 11.3 through 15.6.
- **Law.** 3, 5. Entry-level rule: a tracked object is never a local of an async function
  across an await; churn that is tracked lives in a plain function. Law 3: the gate has a
  must-fail control, `t7-frame-pin`. Law 5: the lane's child fails closed.
- **Gate.** `fb32Cycle()` plain function in `test/torture/t7-soak.mjs`; permanent PASS lane
  `test/torture/t7-frame-pin-lane.mjs` (child spawned by `test/torture.mjs` after T7 under
  `--jitless`, push volume, `MEASURE T7 frame-pin lane ...`); must-fail control `t7-frame-pin`
  in `test/torture/controls.mjs` (old inline shape under `--jitless`, expect names
  `fb32 seg=0 cyc=1023 n=63`); fidelity and lane-presence rows
  in `test/FastBit64TortureQA.test.mjs`; the survivor suffix on every T7 drain failure.

### B20. WitnessReleaseQA e2e false FAIL: the host slept inside a round (WRQA-SLEEP)

- **What happened.** Burst al's closing `npm run verify` (2026-11-19, started 06:27:05Z, node
  v26.8.2, quiet-lock QUIET at load1 2.73): `test/WitnessReleaseQA.test.mjs` "clean -> exit 0"
  (gate:release end to end, synthetic run-one) FAILED: round 1 wall=28.9s, round 2 5.6s, round 3
  `spawn error: ETIMEDOUT (timeout 120000 ms)` wall=183.7s. The other three scenarios passed.
- **Root cause.** HOST SLEEP, not a test or gate defect. `pmset -g log`: the laptop entered
  'Clamshell Sleep' on battery at 08:18:00 +0200 and cycled Maintenance Sleep / DarkWake; the
  verify started (08:27:05 +0200) inside a 6 s DarkWake (08:27:02-08:27:08 +0200), then the host slept
  08:27:08-08:27:34 (26 s, inside round 1: 28.9 = 26 + ~3) and 08:27:40-08:30:41 (181 s, inside
  round 3: 183.7 = 181 + ~3) until the lid opened. The spawnSync 120 s timer counted the sleep.
  Awake re-check (2026-11-21, 08:32-08:36Z, same M-series host, node v26.8.2, quiet-lock run,
  host PRELIMINARY: load1 9.79-13.50, other busy node(s) 101-115% (k2, k3), an IDE at 591-764% CPU;
  re-check on c4fe9cf, /opt/homebrew/bin/node v26.8.2): the file alone K = 3, 3/3 green, 60/60
  rounds recorded, no HARNESS round (45 valid + 15 host, noiseonly by design), round wall
  3.0-4.8 s (>= 25x under the timeout), file wall 62.8 / 72.6 / 66.0 s.
- **Evidence.** Verify log `.handoff/evidence/t7-alpha/verify-20261119T062705.log`; re-check
  `.handoff/evidence/burst-am/wrqa-alone-k{1,2,3}.log`; `pmset -g log` excerpt (command on line 1)
  `.handoff/evidence/burst-am/pmset-20261119-0815-0833.log`; verify run on b34775d + the T7-FIX tree.
- **Measurement trap.** The lock read QUIET (load1 2.73 < baseline 2.21 + 1) during a DarkWake: it
  measures load, not imminent sleep. A wall-clock timeout counts the sleep.
- **Ruling.** 2026-11-21 "Host sleep, no code change (Recommended)": the 11-19 verify is VOID;
  no change to the test or any SHA_FILES member (CAL-1 continues); every verify / gate run
  records `pmset -g log` sleep events over its window in provenance, and a run that spans a
  sleep is VOID (no verdict, like NOISY).
- **Law.** 9 (a run spanning a host sleep has no verdict).
- **Gate.** Process (provenance of every verify / gate run: `pmset -g log` sleep / wake lines
  over the run window). No code gate: the row's 120 s timeout is the gate's HARNESS rule.

### B21. The CAL-2 analysis tool's self-test could not fail (NIGHTLY-2 tooling)

- **What happened.** Burst an (2026-11-21) built the split-half tool that reads lane P's CAL-2
  verdict (`.handoff/research/nightly-cal/cal2.mjs`, gitignored research tooling, not in
  `npm test`) with a plain-node self-test. Review r1 ran 36 mutants on the tool: 25 survived. After
  the reviewer's fix (66 / 66 checks), review r2 found two more survivors: an Nc taken from arm A
  only passed the fixture meant to require both arms (its arm-B rounds never moved the q90), and
  `main()` aggregating the exit as "last OS wins" (an ubuntu VOID masked by a macOS MATCH) passed
  because the fixture VOIDed only the last OS. Fixed in r3: the arm-B fixture rounds span
  noise/floor 0.001..0.010, so the both-arm q90 (0.26) differs from arm A alone (0.27); and (maintainer
  ruling "Injectable analyzer") `main(argv, analyze)` takes the analyzer, and a stub VOIDs the FIRST OS
  while the second MATCHes. Review r3 confirmed the last-OS-wins, throw-as-MISMATCH and arm-A-only-Nc
  mutants are caught.
- **Root cause.** The fixtures were built to pass, not to tell the tool from a mutant: values where
  the right and the wrong computation agree, and a failure placed only where order does not
  matter. Research tooling sits outside `npm test`, so nothing else guarded the verdict it prints.
- **Evidence.** HISTORY (an); r3 state cal2.mjs sha256/8 ce779458, cal2.test.mjs c783581b,
  self-test 73 / 73 (both gitignored).
- **Law.** 3, applied to research tooling: a script whose printed verdict decides a release-track
  step needs the same must-fail controls as a shipped gate.
- **Gate.** `cal2.test.mjs` (plain node; every burst that reads CAL-2 runs it first; not in
  `npm test`). Process: a reviewer mutant pass on every change to the tool. Known gap (NEXT.md
  FILLERS): an "S drops the arm-A filter" mutant still survives.

### B22. Five non-cheap must-fail controls had no `expect`: a hung or crashed grandchild read `-> ok` (finding F1, burst ay)

- **What happened.** foreach-closure, budget-major, bop-box, soak-stash and soak-retain had no `expect`
  pattern, so each passed on ANY tier failure, including a hung or crashed grandchild or a throw. Reviewer CLI
  proof in burst ay: HEAD's controls with a crashed FB64 noinline grandchild -> `-> ok`; the new controls -> `-> BAD`.
  The G1 fix gives each control an exclusive `expect` cut from its captured FAIL block, and the runner a NAMED
  timeout per control child. The trap (ay review r1): the first fix's flat 600 s cap missed the nightly
  soak-controls step. Hosted soak-stash walls (soak-nightly runs 44299365353 2026-11-18, 44731619498 2026-11-20, 44899178653 2026-11-21; one capture per
  leg, 7 legs; node 26.8.2 and 27.0.0-alpha.0.1.1; load not stated): at 16384 cycles (16 segments) ubuntu 320 / 338
  / 340 / 345 s, macOS 380 / 386 / 423 s; at 4096 (4 segments) 60-74 s. The growth is superlinear (4x segments ->
  5.1-5.8x wall per leg), so a flat 600 s cap would false-fail a healthy dispatch run from ~24576 cycles (review r1
  estimate, nominal) and 65536 could not fit a 30-min step. Ay review r1 ruled DESIGN REJECT;
  the unit was parked (C10) and not patched forward. Maintainer rulings 2026-12-10: "Scale with soak volume" (a
  control whose tiers include T7 gets cap = max(600 s, segments x 60 s)) and "Narrow input to 16384" (the
  soak-nightly volume is [8192, 16384], was [8192, 65536]). At the ceiling the cap is 16 x 60 s = 960 s, below the
  30-min step (nominal; the walls are hosted run logs, few runs, PRELIMINARY).
- **Root cause.** A must-fail control with no `expect` cannot tell its own failure from any other red tier; the
  runner also had no named cap on its child, so a hang had no reason of its own.
- **Evidence.** Code unit G1 APPROVED (review r1, burst az), landed in 004a36a: approved snapshot
  `.handoff/approved/az-g1/` (FILES.txt / SHAS.txt: controls.mjs 6df7967c, controls-runner.mjs 875d05e7,
  soak-lane.mjs d3d5989e, soak-nightly.yml 3d49e259, ControlsExpect.test.mjs f517b268). `.handoff/HISTORY.md` burst
  ay G1 line (the reviewer's CLI ok -> BAD proof; no log kept); `.handoff/evidence/ay/g1b2/run-new.txt` (A3 -> BAD,
  green) and `run-revert-b.txt` (the new rows red on HEAD's controls.mjs); walls
  `.handoff/evidence/burst-ao/soak-44899178653-*.log`, `.handoff/evidence/burst-am/soak-44731619498-*.log`,
  `.handoff/evidence/t7-alpha/ci-44299365353-macos-alpha.log`; `.handoff/az/SPEC-az.md` (R1-R3, K1-K4);
  `.handoff/ay/PLAN-G1.md` (F1 design, ADDENDUM A1).
- **Law.** 3 (the control needs its own `expect`), 5
  (a hung or crashed grandchild read ok: the harness failed open); lite-utils LEDGER laws 1 (a timeout is a named failure first),
  2 (a matcher must reject every failure form) and 6 (every new gate must fail on the old code); lite-utils #198
  (anchor the expected text to its phase) and #181 (a kill token must not come from a broken run).
- **Gate.** `test/ControlsExpect.test.mjs` (A1 / A4 expect
  and census rows, A2 named cap, A3 crashed grandchild, az C1-C6 cap / ceiling / `--caps` / NIT rows);
  `test/SoakLane.test.mjs` az C7 ([8192, 16384]); `test/torture/controls-runner.mjs` named cap (`[control <name>] timed out after <cap> ms -> BAD`).

### B23. A cap kill of witness.mjs orphaned run-one.mjs (finding F5, burst ay)

- **What happened.** A cap kill of `witness.mjs` left its `run-one.mjs` child running: `spawnSync` SIGTERMs one
  pid, and `witness.mjs` cannot forward a signal while its own `execFileSync` blocks. Fixed in 96c8b23: a new
  `test/witness/child-cap.mjs` runs each round in its own process group and, at the cap, kills the whole group
  (SIGTERM, then SIGKILL after a grace).
- **Root cause.** One-pid kill of a tree whose middle process is blocked and cannot forward (lite-utils #120 (c):
  a detached child, a group signal, SIGKILL after a grace).
- **Evidence.** 96c8b23 (commit message: revert checks on a private copy of ba479b1, HEAD's spawnSync options leave
  the leaf alive 3 / 3); `.handoff/ay/FACTS.md`; `.handoff/HISTORY.md` burst
  ay G2-B1; `.handoff/evidence/ay/g2b1/revert.out`.
- **Law.** lite-utils LEDGER law 8 (a sync spawn blocks the event loop, so the blocked witness.mjs cannot forward
  the signal; #120 is in its list) and #120 (c); law 10 in part (the supervisor kills only its own round's group,
  never by pattern).
- **Gate.** `test/ChildCap.test.mjs` (23 rows) with the hang.cjs / hang-tree.mjs fixtures.

### B24. The T6 FastBit64 d8 lane measured unverified code under load (burst az, unit az-d8)

- **What happened.** `npm test` went red on `test/T6Floor.test.mjs` (the `controls-runner bop-box on this V8` row) on
  HEAD b5526ac, 2026-12-10: 1394 tests, 1391 pass, 1 fail, 2 skipped; torture rc 0, controls rc 0 (one run, quiet-lock
  QUIET load1 1.48, node v26.8.2 / V8 14.6.202.34-node.28; `.handoff/evidence/az/gate/gate-20261210T202851Z.log`). Run
  8-way, the bop-box control was BAD 7 / 16 (2 rounds; PRELIMINARY load1 7.69 then 5.95, node v26.8.2, 22:40 local, the
  log states no date); alone 0 / 2; every BAD was one foreign line `T6 FB64 d8: inlined lane read scavenges=...` (read
  or store 3..10) (`.handoff/evidence/az/bopdiag/probe1-summary.txt`). The d8 twin of B2.
- **Root cause.** The d8 lane warmed with a fixed op count and never forced or verified TurboFan, so under host load a
  window could measure pre-TurboFan code. B22's exclusive bop-box `expect` is what exposed it in `npm test` (test files
  run in parallel, so the control child shares the host with other node processes). Diagnosis: an original-shape lane
  failed 22 / 32 at 16-way (4 rounds) and 0 / 4 alone (PRELIMINARY load1 2.34 then 16.81, 00:15 local; the log states no
  date, Node or d8 version; `bopdiag/probe2.log` read 18 / 24 and 0 / 4 the same way at load1 3.53-9.18); a forced and
  verified variant had read / store / mutator counts 0 and status 41 (0x29) before and after each window (its own FAIL
  flag there is result=false, not a count) (`bopdiag/probe3b.log`). d8 aborts with a FATAL without
  `%PrepareFunctionForOptimization` before `%OptimizeFunctionOnNextCall` (`bopdiag/crash.out`).
- **Evidence.** Code unit az-d8 APPROVED (review r1: `.handoff/az/REVIEW-d8-A-r1.md`, `REVIEW-d8-B-r1.md`; its NIT-fix
  diff was REJECTED in r2 with 2 LITERAL, `.handoff/az/REVIEW-d8-r2.md`, and APPROVED in r3, verdict in
  `.handoff/NEXT.md`), landed in 76eba54: `.handoff/approved/az-d8/` (8 files), `.handoff/az/PLAN-d8.md`. Fix
  runs, all PRELIMINARY (shared Mac, 2026-12-11 01:02-01:06 EET, Node v26.8.2, d8 15.7.37): 16-way, K=16 x
  2 rounds, load1 2.76, 0 / 32 failures (`.handoff/evidence/az/d8fix/load.log`); concurrent A/B (two K=8 drivers, new
  and frozen, started together), 4 rounds, load1 2.19 with busy node / d8 >= 10% listed before some rounds, new lane 0 /
  32 failures and 0 / 16 inlined runs with a window over a count of 2 (0 / 48 windows), frozen lane 8 / 16 inlined runs
  with a window over a count of 2 (10 / 48 windows), counted from the per-run scavenge counts on its `arm=inlined` lines
  (its printed FAIL is the new verdict finding no STATUS lines) (`d8fix/load-ab-new.log`, `d8fix/load-ab-frozen.log`);
  alone (load1 2.91), 4 runs per arm, status 0x29 before and after every window; never-mode wall 288 and 320 ms with
  status 0x1 / 0x4001 and the three window lines named (`d8fix/probes.log`).
- **Law.** 3 (the lane needs a coverage floor in verified windows, not time), 4 (status bits prove the thing was
  measured), 5 (an unverified window, an unknown status layout or missing STATUS lines fail closed with a named
  line and no count verdict).
- **Gate.** `test/torture/fb64-d8-verdict.mjs` (the verdict) and `test/torture/t6-alloc.mjs` `fb64D8Lane`;
  `test/Fb64D8Verdict.test.mjs` (27 tests, including the M3b source-count row: `fb64D8Lane` hands both runs to the
  verdict). The registry control `fb64-d8-unoptimized` is registered (unit bb-g, burst bb, landed in a9d22a1;
  approved snapshot `.handoff/approved/bb-g/`): it sets the lane's never mode for both runs, and its exclusive expect
  requires all 6 window lines (3 inlined, 3 `--no-turbo-inlining`: read, store, mutator) with no foreign fail line.
  Revert checks, all PRELIMINARY (shared Mac, 2026-12-11 06:21-06:23 UTC, load1 3.41 at start, Node
  v26.8.2, d8 15.7.37), on the bb-g r1 files (r2 changed one comment word each in `controls.mjs` and `t6-alloc.mjs`):
  the bb-g control is ok, runner exit 0 in 26 s (`.handoff/evidence/bb/b1/runner-head-ok.log`); with HEAD 0b94d14's
  `t6-alloc.mjs` (sha256 7b4ac520; its lane never passes `never`) T6 stays green and the control is BAD "left T6 GREEN (decorative
  gate)" (`b1/runner-frozen-t6.log`); M3b (the `--no-turbo-inlining` verdict call dropped, so only the 3 inlined lines
  print) is BAD (`b1/runner-m3b.log`); a lane that passes `never` to the inlined run only (3 inlined lines) is BAD
  (`b1/runner-never-inlined-only.log`); one that passes it to the `--no-turbo-inlining` run only (3 such lines) is BAD
  (`b1/runner-never-noinl-only.log`). controls-runner prints a named d8 SKIP line without a pointer-compressed d8, and
  `soak-lane.mjs check --controls` now needs `--d8 ran|skip` (soak-nightly passes the matrix value). The M3b
  source-count row is KEPT: the hosted ci legs and the macOS nightly leg have no d8, so there the control only SKIPs;
  it runs only on the ubuntu nightly legs (d8=ran) and on a local jsvu host. Gate list adds `test/Fb64D8Control.test.mjs`
  (15 tests; 16 since 2026-12-31) and 8 `bb-g A4` rows in `test/SoakLane.test.mjs` (43 -> 51 tests);
  `Fb64D8Verdict.test.mjs` still has 27 tests. Evidence, not a gate: SoakLane, Fb64D8Control, FastBit64TortureQA
  and Fb64D8Verdict `.test.mjs` on the
  approved files ran 100 tests, 100 pass, 0 fail (`.handoff/evidence/bb/fix-r1/tests.log`; batch from 2026-12-11
  07:18 UTC per its provenance.txt; quiet-lock PRELIMINARY load1 3.37; untimed).
- **2026-12-29.** The FastBit1024 twin got the same fix (B29); `d8Lane` under both lanes now gates the exit status (B28).

### B25. Control fb64-sab-flip could pass: an un-held writer can meet the dwell bars (N1, burst bc)

- **What happened.** The must-fail control read `exit=0 ... left T3 GREEN (decorative gate)` on soak 50470742937, nightly
  51939801101 (node 20) and soak 52289831320, all ubuntu: 3 of 280 ubuntu legs and 0 of 206 macOS legs, 2026-11-13..12-28.
- **Root cause.** The control ran the old back-to-back writer and assumed that it fails the 10% dwell floor on every host.
  The dwell of an un-held writer is a property of the host and of the compile tier, so a control built on it can pass.
  Shown locally: with `--no-maglev --no-turbofan` the whole old control was GREEN in 11 of 20 runs, by default in 0 of 20.
  NOT shown: which mechanism the three hosted legs hit. Their dwell was never printed (control mode printed no MEASURE
  line). One preemption as the only cause is rejected by a pre-registered rank test (exact p = 0.0090): the three
  children finished among the fastest legs, about as fast as a held-writer child. SMT placement is not excluded.
- **Evidence.** `.handoff/bc/DIAGNOSIS.md` (pre-registrations P1, P3, P4 and results); `.handoff/evidence/bc/p1/` (110 hosted
  runs: p1.out, held.out), `p3/`, `p4/` (f252867 build, 2026-12-28 UTC, M4 Pro, node v26.8.2, load1 3.67 and
  18.44, PRELIMINARY).
- **Law.** 3. A must-fail control must fail by construction, not by how a race usually lands.
- **Fix.** Hold 0 now stores only the valid word: dwell 0 of 200,000 and mixed 0 of 20 on any schedule; the expect demands
  exactly that. No bar moved. The old writer coming back is guarded by the real gate (it misses about 1% of ubuntu legs,
  3 / 280) and by source pins of the default hold. Control mode now prints the T3 SAB lines.
- **Gate.** control `fb64-sab-flip`; `test/FastBit64SabSkip.test.mjs`; `test/ControlsExpect.test.mjs` (flip rows).

### B26. T6 lane failed closed: a background Maglev job can replace the TurboFan request (N3, burst bc)

- **What happened.** `T6 FB64 witness: shipped E ... NaN B/op ... callee setWords not optimized and not inlined (status 0x19
  maglev)` on two macOS legs: ci 48414868062 (2026-12-09) and soak 51933990041 (2026-12-26). 2 of 194 macOS and 0 of 355
  ubuntu T6 runs. The gate failed closed on correct code.
- **Root cause.** A concurrent Maglev job that started before measureBop prepared the callee can finish after
  `%OptimizeFunctionOnNextCall`. V8 14.6 then installs it (`Compiler::FinalizeMaglevCompilationJob` cancels only when TurboFan
  code is already active) and the pending TurboFan request is lost. The poison pass warms setWords without preparing it, and
  this lane is the first to prepare it and never calls it. The mechanism is reproduced with the hosted fail text, on a
  stand-in callee and with the install forced by the probe; that the
  two hosted legs hit it is inferred (their logs hold no compile trace).
- **Evidence.** `.handoff/evidence/bc/p2a/`: 20 / 20 f252867 harness runs fail with that text, 20 / 20 drained runs
  read `optimized` (2026-12-28 UTC, M4 Pro, node v26.8.2, load1 6.21, PRELIMINARY); two earlier probe shapes never reached the setup and are VOID
  (`p2a-void`, `p2a-void2`); `p1/n3count.out`.
- **Law.** 4, 5. `verifyTracked` is unchanged and there is no retry: the state is made reachable, not the check weaker.
- **Fix.** measureBop runs `%FinalizeOptimization()` after the warm loop and before the first mark; without that native it
  fails closed and names it.
- **Gate.** `test/T6Drain.test.mjs` (live, drain removed, native missing).
- **2026-12-29.** The same drain went into both d8 scripts, DEFENSIVE only (B29).
- **2026-12-30.** This drain opened B30. measureBop now drains twice: a job that is pending before the warm loop, such as
  the poison pass's, is installed by B30's predrain; this drain is for a job started during the warm loop. None was seen
  there in T6 (`.handoff/evidence/bft/review/lanes-head-*.log`), so the child of `test/T6Drain.test.mjs` starts one.
- **2026-12-31.** The Gate above names this entry's 3 rows of `test/T6Drain.test.mjs` (`bc T6 drain`). The file has
  5 rows since B30: the other 2 are B30's predrain rows (`bf T6 predrain`: live harness, predrain removed).

### B27. A cut message hid what deviated in a bop-box red (N2, burst bc) -- cause OPEN

- **What happened.** Nightly 51780039004 (2026-12-25, macOS, node v26.15.1) went red in `test/T6Floor.test.mjs` (the
  controls-runner bop-box row). The five FB1024 16.000 B/op lines in the log looked like extra failures, but they are 5 of
  the 28 rows the control REQUIRES.
- **Root cause of the red.** UNPROVEN. The test printed only the last 600 characters of the runner's stderr, which cut the
  part that could show the deviating or missing row. B24 is excluded (no d8 on that leg). B26 is consistent: its line
  prints above the 28 rows. 0 of 24 bop-box children deviated under 12 at a time.
- **Evidence.** `.handoff/evidence/bc/ci-logs/51780039004.log`; `p2b/` (24 children of the f252867 build, 2026-12-28 UTC,
  M4 Pro, node v26.8.2, load1 2.81-3.79, PRELIMINARY).
- **Law.** 10: the output that explains a failure must reach the log.
- **Fix.** `test/fixtures/child-diag.mjs` prints the complete stderr in T6Floor and ControlsExpect. The gate is unchanged.
- **Gate.** `test/ControlsExpect.test.mjs` (childDiag shape row; no tail slice of a runner's stderr).
- **2026-12-30.** Still OPEN. B30 is not shown to be its cause: that nightly ran f252867, before the B26 drain, and with
  the drain cut lane 1<<30 failed in 0 of 20 local child processes with no added delay (17 of 20 with the drain;
  `.handoff/evidence/bf/r1/{base,nodrain}-*-d0-*`).

### B28. The d8 lanes ignored the exit status, and grandchild timeouts had no name (F3 / F4, burst ba)

- **What happened.** `d8Lane` did not look at the exit status or the spawn error. A d8 that printed a complete clean
  run and then exited non-zero gave 0 fail lines and a clean record: a fail-open. The reviewer's probes show the same
  for a d8 that was killed (SIGKILL, SIGTERM, or a TERM trap that exits 0 at the cap) and for output over the buffer
  (ENOBUFS). Separately, a hung T6 / T7 grandchild read as a spawn error or an unnamed line, not as a timeout.
- **Root cause.** The lane judged only the text it parsed; `childReason` (C13) was not applied to the grandchildren.
- **Fix.** A failed d8 run is exactly one named line and no record; a failed inlined run ends the lane, so the
  `--no-turbo-inlining` run does not start. Inlined verdict lines are now pushed before the second run, so they print
  even when that run then SKIPs (before: only the skip line). The FB32 / FB64 noinline children and the T7 frame-pin
  child report `timed out` first; the child rows of `test/OptStatusLayout.test.mjs` assert `childReason` (fixed 60 s
  cap). `FASTBIT_TEST_CAP_MS` can shorten the T6 / T7 caps, never lengthen them; a malformed value makes T7 say
  `child not started: ...` and makes the T6 lanes throw a RangeError that their callers report as a lane line.
- **2026-12-30, cap kill signal (ruling D-ba-1).** The four lane caps (d8, FB32 / FB64 noinline, T7 frame-pin) kill
  with SIGKILL. The default SIGTERM can be ignored, and such a child outlived its cap: on the b3bcfe8 lanes, with a
  1500 ms cap and a child life of 12000 ms, the lane returned after 12046 ms (node child) and 12202 ms (fake d8) (one
  run, load1 2.33 at start). Two rows run a child that ignores SIGTERM and bound the wall; three rows check that a
  SIGKILL before the cap does not read as a timeout. `killSignal` dropped at any one of the four sites turns at least
  one row red. Outside that ruling were the caps in controls-runner.mjs and `test/OptStatusLayout.test.mjs` (next
  bullet). Review r1 caught a row that pinned the T7 child's stderr as empty: Node 20 / 22 print a flag warning there
  under `--jitless`, so the row was red on them; proofs on one Node version do not cover an engine-printed line.
  Evidence `.handoff/evidence/bd/capkill/` (old.log, new.log, m-*.log on Node v26.8.2; r2/ on macOS v18 (T7 rows
  skip), v20, v22, v26 and Ubuntu v22, v24); approved snapshot `.handoff/approved/capkill/`.
- **2026-12-30, the runner and OptStatusLayout (ruling D-bd-1, unit cap-kill-2).** The control child of
  controls-runner.mjs and the children of `test/OptStatusLayout.test.mjs` (one shared spawn now, was two) are killed
  with SIGKILL at the cap. Before, with a 1500 ms cap and a child life of 12000 ms, the runner returned after 12166 ms
  and still printed the right `timed out after 1500 ms -> BAD` line, so only a wall bound shows the defect; the
  OptStatusLayout spawn without `killSignal` returned after 12042 ms (Node v26.8.2, one run each). One row per file
  runs a child that ignores SIGTERM; one runner row pins `killed by signal SIGKILL`, a branch no row covered; one row
  pins the single spawn site. `killSignal` dropped at either site turns its row red. The runner's line does not name
  the signal, so its row would not notice SIGHUP in place of SIGKILL (reviewer, accepted). Not in the ruling, and
  still on the default SIGTERM: the outer caps in the ControlsExpect, FastBit64SabSkip, Fb1024D8, Fb64D8Control,
  SoakLane, T6Floor, WitnessProgramQA and WitnessWarmup tests. Evidence `.handoff/evidence/ck2/` (macOS Node 18, 20,
  22, 24, 26; Ubuntu arm64 22, 24, 26); approved snapshot `.handoff/approved/ck2/`.
- **2026-12-31.** The SIGHUP limit above is closed: `hang.cjs` with `HANG_IGNORE_TERM=1` now ignores SIGHUP and
  SIGINT too. SIGHUP in place of SIGKILL in the runner turns the `test/ControlsExpect.test.mjs` cap row red (with the
  old `hang.cjs` the file stayed green), and so does SIGINT (Node 26; `.handoff/evidence/bg/coder1/mutants/a5-*.log`).
  The SIGTERM outer caps listed above: next bullet.
- **2026-12-31, the outer caps (maintainer's yes, unit ck2-4).** The 12 capped child calls in the eight files listed
  above, and three in `test/ChildCap.test.mjs`, kill with SIGKILL. Live, on the `slot HOT, P 1` row of WitnessWarmup
  (10000 ms cap, a child that ignores SIGTERM and lives 15000 ms; Node v26.8.2, one run each, load1 1.21 at start):
  15044 ms with the old file, 10005 ms with the new one, 10004 ms with the old file and a child that dies on SIGTERM.
  In the first case `r.signal` was null, so the row's `child not killed` check passed and a later check failed. Four
  calls keep a written SIGTERM: three ChildCap rows that are about a plain SIGTERM or mirror `spawnRoundAt`, and the
  backstop in `test/witness-release.mjs`, whose supervisor kills its group from its SIGTERM handler. New
  `test/CapSignal.test.mjs` (3 rows) reads the source: a call with a `timeout` needs `killSignal: 'SIGKILL'` or a place
  on that list. It names all 15 calls on the old files; `killSignal` dropped or set to SIGTERM at any one of the 15 is
  red (30 of 30). It does not see options held in a variable; the number of capped calls is pinned for the nine files.
  Child calls with no `timeout` at all are not covered, and two calls that trade signals inside a listed file keep the
  count. qa caught a skip across lines: a call right after a trailing comment that ends in a period read as a method
  call, so a missing signal there passed; fixed, with a control row. Evidence `.handoff/evidence/ck24/`:
  `coder1/job1.log` (the live run; the edited files on Node 26), `final/job-final.log` (the final CapSignal on macOS
  Node 18, 20, 22, 24, 26 and the 30 mutants; the host slept in a later step and the job was cut off) and
  `rest/job-rest.log` (the steps from there on; T6Floor on Node 20 and 22). Not run on Linux. Approved snapshot
  `.handoff/approved/ck24/`.
- **Review lesson.** The first hang rows checked only the message, which the lane prints from the same variable, so a
  mutant that left the default constant in the `spawnSync` call passed. The rows now also bound the wall time (30 s),
  and that mutant is red at all four spawn sites.
- **Evidence.** Built on 9841d1c; approved snapshot `.handoff/approved/ba/`; spec `.handoff/ba/PLAN-ba.md`. 2026-12-29
  UTC, PRELIMINARY (host model not stated). r1 (Node v26.8.2, load1 2.48 before, 1.91 after):
  `.handoff/evidence/ba/r1/R1h.log` (an exports-only copy of the old code with caps cut to 3 s: 12 of the 13 rows that
  can run there fail, the clean-run control passes, and the 3 `fb1024D8Row` rows stop at a missing export; "d8 prints
  a clean run then exits 3": actual `[]`), `r1/R2h.log` (the untouched old FB32 lane ignored the 1500 ms cap and ran
  180 s), r2 (load1 1.83 at start; its provenance states no Node): `r2/s1.log` .. `s4.log` (the spawn-constant mutant
  red). Reviewer probes `.handoff/ba/rev1/probe-base-x.log` and `probe-head-x.log`; the mutant passing the old rows
  `rev1/c1.log`, `c2.log` (these state no date or Node).
- **Law.** 3 (a message-only row could not fail on the wrong cap), 5 (the harness failed open).
- **Gate.** `test/GrandchildTimeout.test.mjs`; since cap-kill-2 also `test/ControlsExpect.test.mjs` and
  `test/OptStatusLayout.test.mjs`; since ck2-4 `test/CapSignal.test.mjs`.

### B29. The T6 FastBit1024 d8 lane did not verify the tier it measured (az-d8-2 + bc-2, burst ba)

- **What happened.** `test/torture/d8-loadfrom.mjs` used a fixed warm-up and no tier check, the twin of B24. Old lane,
  runs with `loadFrom` over 2 scavenges per 1e6: 0 / 4 alone, 15 / 32 at 16-way, 12 / 32 in a same-round A/B. New
  lane in the same three setups: 0 / 4, 0 / 32, 0 / 32.
- **Root cause.** As B24: nothing forced or verified TurboFan, so under load a window could measure other code.
- **Fix.** `loads` AND its callee `FastBit1024.prototype.loadFrom` are forced to TurboFan and verified before and after
  the window (6 STATUS lines); the pure verdict `test/torture/fb1024-d8-verdict.mjs` gives an unverified run named
  fail-closed lines and no count verdict. d8's output buffer is 64 MiB. `fb1024Pop` is module-private and has no
  STATUS line; `--trace-turbo-inlining` showed it inlined into `loadFrom`.
- **Drain (bc-2).** `d8-fb64.mjs` `arm()` and `d8-loadfrom.mjs` run `%FinalizeOptimization()` before the mark. This
  is DEFENSIVE against the B26 shape, not a fixed race: no concurrent job was seen in 20 warm-up runs per script, and
  only order pins hold it. B30's path is not open there either: each measured function has a single closure.
- **Known gap.** The control `fb1024-d8-unoptimized` does NOT notice a never mode that misses only the window function
  `loads`. A source pin in `test/Fb1024D8.test.mjs` does.
- **Evidence.** Built on 9841d1c, on top of B28; spec `.handoff/ba/PLAN-azd82.md`. 2026-12-29 UTC, Node v26.8.2, d8
  15.7.37, 12-core host (model not stated), quiet-lock QUIET at each lock start (load1 1.78-2.26; 2.09 for task0;
  baseline 1.34), under `.handoff/evidence/azd82/`: `task0/b-frozen-alone.log`, `b-new-alone.log`,
  `b-frozen-16way.log`, `b-new-16way.log`, `b-ab-16way.log`; `task0/f-warm-alone.log` and `f-warm-16way.log` (no 0x200
  in the post-warm-up status, 20 runs per script); `task0/d-trace-inlining.log`; `a2-live.log`, `a2-load.log` (0 / 32
  fail lines), `a2-never.log`; `controls-final.log` (three named controls only, not the full set);
  `mut/m-never-method-only-{runner,tests}.log` (the gap: runner ok, pin red).
- **Law.** 3, 4, 5.
- **Gate.** control `fb1024-d8-unoptimized` (57 -> 58 named controls; d8 controls 1 -> 2; named SKIP without a
  pointer-compressed d8); `test/Fb1024D8.test.mjs` (20 tests); 5 rows in `test/GrandchildTimeout.test.mjs` (21 tests
  in all then, 26 since 2026-12-30, B28; 27 since 2026-12-31); the 58 pin in `test/FastBit64TortureQA.test.mjs`.

### B30. T6 lane failed closed: V8's own job for a second closure, installed by the B26 drain (burst bf)

- **What happened.** ci 52653465514 (807b66b, ubuntu x64, node 26.8.2) went red in the bop-box row of
  `test/T6Floor.test.mjs`: `T6 S4: lane 1<<30 = NaN B/op ... op not optimized (status 0x1 )`. The gate failed closed on
  correct code; it was not an allocation. In 117 hosted runs (2026-11-13 to 12-30) this is the only line with that
  text: 1 red in 92 ubuntu runs of that row on V8 >= 14, 0 in 568 ordinary T6 runs. Since the B26 drain: 1 of 29
  bop-box children, 0 of 19 ordinary T6 runs.
- **Root cause.** When a second closure of a function literal is created and the first one's TurboFan code is
  context-specialized, V8 14.6 itself requests a concurrent TurboFan job (heap/factory.cc, JSFunctionBuilder), also for
  a prepared function; the first call starts the job. S4 makes one op closure per lane. The job can read the feedback
  before the cursor loop has run (lane 0's word is 0, so its loop body never ran), and the B26 drain then installs it
  after the warm loop. `%OptimizeFunctionOnNextCall` does nothing on a function that already has TurboFan code, and the
  forced call deopts: "Insufficient type feedback for binary operation". Reproduced on darwin arm64 with the exact
  hosted text, in the hosted lane: in the full tier, bop-box AND ordinary, with the job's read and install times forced
  by the probe (`r2/`); with natural timing in an S4-only child (`r1/`). That the hosted leg hit it is inferred (its log
  has no compile trace).
- **Evidence.** `.handoff/bf/PREREG.md` (pre-registered rungs and results). `.handoff/evidence/bf/`: `r1/` (S4-only
  child, lane 1<<30, no added delay: 17 of 20 processes fail, 0 of 20 with the drain cut; lane -1 fails in every
  process, an artefact of that child, PREREG rung 1b), `r1b/` (deopt traces), `r2/` (the full T6 tier with the job read
  early and installed late: base red in 7 of 7 runs, fixed 0 unverified lanes in 7 of 7), `census/`.
  `.handoff/evidence/bft/`: `task0/`, `mutants/`, `torture/` (71 / 71 lanes before and after), `review/`
  (`probe-request.log`: the job is requested at creation and starts at the first call). 2026-12-30 UTC, node v26.8.2 / V8
  14.6.202.34, untimed, PRELIMINARY: other sessions' load, load1 in each log or its prov.txt.
- **Trap.** `--concurrent-recompilation-delay` hides this race: the delayed job reads late, complete feedback. The first
  registered prediction failed for that reason, and no fix was written from it.
- **Law.** 4, 5. No retry and no wider bar; `verifyTracked` is unchanged.
- **Fix.** measureBop calls the baseline and the op once and drains before the warm loop (the predrain). The stale code
  is then installed early and deopts inside the warm loop, and the forced compile sees complete feedback. The d8 scripts
  need no change: each measured function has one closure.
- **Gate.** `test/T6Drain.test.mjs`, 5 rows (named SKIP below V8 14). The two new rows control when the job reads and when
  it is installed, and check that setup before the verdict: the live harness reads `optimized`, a copy without the
  predrain gives the exact 0x1 text. Both also pass once each in Linux VMs: arm64 on Node 26.15.0 and 26.8.2, and the
  linux-x64 build of 26.8.2 under Rosetta (`.handoff/evidence/bft/vm/`). The predrain disarmed the older child of the
  B26 rows, which now starts its job inside the warm loop. Cutting the predrain's op call or its drain gives 0x1 again;
  cutting its baseline call fails only on the rows' setup (`mutants/`).

### B31. The withhold controls never reached the noinline children (burst bf1)

- **What happened.** Three defects, none in the library.
  (1) The gap in the controls' reach: `bop-unoptimized` and `bop-unoptimized-callee` withheld TurboFan from the inlined
  T6 lanes only. Under both, the 34 lanes of the two `--no-turbo-inlining` children (28 FastBit64, 6 FastBit32) read
  `optimized`. Found by the bf-t qa pass. The lanes' own check was sound: a probe copy that passed the mode to both
  children made 34 of 34 fail in both modes. No wrong verdict on the library is known from this gap.
  (2) The ignored value: `measureBop` did no withholding for a `withhold` value it did not know, and said nothing.
  (3) The crash: `withhold: 'callee'` with an empty `callees` list hit a V8 fatal check (`IsJSFunction`) and killed the
  process. No T6 caller did (2) or (3).
- **Root cause.** (1) Both children called `measureBop` with `{ callees }` only, and each control's `expect` named one
  inlined lane, so no row saw the children. (2) `measureBop` checked the option names, not the value of `withhold`.
  (3) `callees[0]` went to `%NeverOptimizeFunction` with no type check.
- **Evidence.** Base 3993554. `.handoff/evidence/bft/qa/`: `raw-bop-unoptimized.log`,
  `raw-bop-unoptimized-callee.log` (each prints the 6 FastBit32 lanes as `optimized` and no FastBit64 child line),
  `probes.log` (the fatal check). `.handoff/evidence/bf1/`: `coder/mutants/OLD-3993554.log` (the new test on the old
  code: under both controls 0 of the 34 child lanes read NaN and no fail line; an unknown `withhold` does not throw),
  `probe-withhold.log` (the probe; it states no Node), `coder/` (`assertions.log`, `controls-runner.log`,
  `torture-normal.log`, `mutants/`), `rev/`. That an unknown value did no withholding is read from the base source,
  `harness.mjs:593-594`. 2026-12-30 UTC, node v26.8.2 / V8 14.6.202.34, the new test also on Node 18, 20, 22 and 24;
  12-core host (model not stated), untimed, PRELIMINARY: load1 1.72-10.24 in the logs. No hosted CI run of the fix at
  this date.
- **Law.** 3, 5.
- **Fix.** Harness only; `FastBit32.js` is unchanged. T6 hands the mode to both children as env `T6_WITHHOLD`
  (`off` | `op` | `callee`), always set, so an inherited value does not reach them. A child refuses an unknown or unset
  value before any lane, and reports the mode back; a wrong echo fails closed. Both `expect` patterns now need one
  inlined lane and all 34 child lanes, each NaN with 0 valid windows for that control's reason. `measureBop` throws a
  TypeError for an unknown `withhold`, and for `'callee'` with no function in `callees[0]`. `FB32_NOINLINE_LANES` moved
  to `test/torture/fb32-lanes.mjs`.
- **Gate.** `test/T6Withhold.test.mjs`, 32 rows (2 of them a named SKIP below V8 14); controls `bop-unoptimized` and
  `bop-unoptimized-callee` (the count of controls stays 58). Limit: controls-runner prints the first 40 fail lines of a
  BAD control, so its log may not name the child lane that deviated, and a lane that reads `optimized` prints no fail
  line.
- **2026-12-31, the Limit is lifted.** It was the first 40 indented fail lines. A BAD control now prints every stderr
  line of its child (the first 2000, then `(+K more)`): with one lane made to ignore the mode, the log holds that
  lane's MEASURE line reading `optimized` (`.handoff/evidence/bg/coder1/e2e-bad.log`). `test/T6Withhold.test.mjs`
  had 32 rows here and has 39 now; 2 are named SKIPs on Node 18, 20, 22 and 24, none on 26
  (`.handoff/evidence/bg/helper/summary.txt`, `orch/withhold-18-20.log`).
- **2026-12-31, the runner.** A BAD `does-not-exist` probe prints its child's stderr too, and a run now ends with
  `process.exitCode` in place of `process.exit`: with `process.exit` put back, 12 of 121 lines, the last one cut,
  reached a slow pipe reader (Node 26; `.handoff/evidence/bg/review/process-exit-ControlsExpect-n26.log`). The row's 0
  of 121 on the old runner (`coder1/mutants/OLD-runner-ControlsExpect.log`) is no "before" count: the row counts
  `  stderr: ` lines only, and the old runner used the `  fail: ` prefix. Laws 3, 5, 10.

---

## C. Gate evolution

### C1. witness:fast moved out of verify; gate:release votes K = 5

- **What happened.** One `witness:fast` run false-failed 14 of 58 fast rounds (REPORTED: pooled
  earlier local single runs on the builds before 170481d, not re-measured that cycle); LESSONS
  2026-10-12: it failed ~40% of quiet runs inside `verify`.
- **Root cause.** A STATISTICAL gate inside a DETERMINISTIC chain.
- **Evidence.** 170481d, 22693ef; `CHANGELOG.md` [1.6.0] Release gate bullets;
  `.handoff/archive/1.6.0/plan-release-gate.md`, `plan-witness-stability*.md`;
  `~/.claude/LESSONS.md` 2026-10-12.
- **Law.** 8. `gate:release` runs K = 5 serial rounds, strict majority (3 of 5) of FAIL is a
  FINDING; exit 0 pass, 1 finding or harness failure, 2 inconclusive; `--if-stale`.
- **Gate.** `test/witness-release.mjs`; `test/WitnessRelease.test.mjs`,
  `WitnessReleaseQA.test.mjs`; `prepublishOnly`.

### C2. select flatness rows demoted to REPORTED

- **What happened.** flat-sel H (2026-10-21; one run, local) found 30 of 60 select processes
  reading a spread > 0.132 ns with no code change.
- **Root cause.** A host-dependent flat row; not a library change.
- **Evidence.** 36d6b73; `.handoff/evidence/selflake/` and `selectslow-div4/`;
  `CHANGELOG.md` [1.6.0]. Rows still required in every round (missing = HARNESS), printed as
  REPORTED, kept in `decision.json`.
- **Law.** 8.
- **Gate.** `test/WitnessRelease*.test.mjs` (REPORTED rows never become FINDING).

### C3. Slot-mode warm-up (27e4ac0)

- **What happened.** The first cells of a fresh process read cold (flat-cp probe). Fix:
  `ceil(12 / P)` unrecorded warm-up passes in slot mode, lane HOT only.
- **Evidence.** 27e4ac0, 4a4d91a; `CHANGELOG.md` [1.6.0]: STATISTICAL tier, one run, local,
  quiet host (load1 1.06 -> 1.15, baseline 2.21), Node v26.8.2, 2026-11-04, 480 processes,
  K10 count H 18 vs N 1, Fisher p 2.836e-5, PASS. Single run.
- **Law.** 8.
- **Gate.** `test/WitnessWarmup.test.mjs`; `test/WitnessProgramQA.test.mjs` (8 new cases).

### C4. PRESSURE density judged over d1..d31

- **What happened.** d0 / d32 corpora repeat one word, which the M4 Pro runs cheaper under the
  PRESSURE stream (select ~0.2-0.35 ns); the full witness failed at PRESSURE select (density)
  5.2-6.2 N.
- **Evidence.** efbb377; `CHANGELOG.md` [1.6.0]. d0 / d32 print INFO and keep the negative-cell
  check; a malformed subset fails closed.
- **Law.** 5, 8.
- **Gate.** `test/WitnessSubsetQA.test.mjs`.

### C5. The quiet lock and PRELIMINARY hosts

- **What happened.** A LitePick verify chain ran inside FastBit32's quiet window (LESSONS
  2026-10-12); across the FB64 bursts the lock was BUSY or NOISY at most closes (exit 75 / 76; strict refusals at load1 27.3 (r), 30.8 (t), 7.77 and 9.63 (w), 9.16 (x), 3.91 (aa)). Timed numbers were recorded PRELIMINARY; a BUSY / NOISY
  step is PENDING, never retried for a green (e.g. R6 strict: 76, then ran on a quiet host and
  FAILED A9's gate with z/a 2.451 on toggleSmi).
- **Evidence.** `~/.claude/LESSONS.md` (fastbit lines); HISTORY (z), (aa), (ac).
- **Law.** 9.
- **Gate.** Process (quiet-lock `run --strict`); `npm run verify` is deterministic only.

### C6. Nightly lanes: lane S gating, lane P report-only; test:perf relabelled

- **What happened.** NIGHTLY-1 added a soak lane (gating) and a perf lane (report-only). The
  claim inventory found `test:perf` is a scavenge-COUNT gate (DETERMINISTIC), mislabelled
  "timed" / STATISTICAL; 10 UNPROVEN claims listed. Lane P local night (old sha 26001295 (HISTORY (s)), load1
  19 -> 30): NO DATA (ETIMEDOUT) and failed closed. Reviewer rejects: `rowStats` demoted-teeth
  miscount; `--cycles ""` push-volume fail-open.
- **Evidence.** 6e5f46b, 5524792 (docs); `.handoff/evidence/nightly-1/claims-inventory.md`;
  `.handoff/SPEC-nightly.md` (S-1..S-9, P-1..P-9, CAL-1..CAL-5); `RESEARCH.md` section 19
  (results table empty at NIGHTLY-1; NIGHTLY-2 filled it on 2026-11-21 and 2026-11-23, D5).
- **Law.** 8, 9.
- **Gate.** `test/SoakLane.test.mjs`, `test/PerfNightly.test.mjs`, `test/perf/PerfGate.test.mjs`;
  `.github/workflows/nightly.yml` and the lane files.

### C7. The d8 pointer-compressed lane grew windows and revert checks

- **What happened.** B.B3 first built a 1e5-op window; review showed it blind to one box per op
  (mutant read 1 per 1e5; at 1e6 clean 0 / mutant 11) and ruled A8 (1e6 windows, read <= 2 per
  1e6). PC.B dropped the warm-up `gc()` (a post-gc() re-tier transient), added the mutator
  window, and gates read / store / mutator <= 2 per 1e6. Review r1 REJECTED 3 LITERAL (RESULT
  blind to a dropped toggle / union; no inlined-store COUNT row). FB1024's d8 loadFrom window
  moved to 1e6 with m1 / m2 revert checks (A11).
- **Evidence.** 34c2995 (B.B3), 7acb17e (PC.B); `.handoff/evidence/fb64-B3/review/REPORT-r1.md`,
  `fb64pc-B/`; PC.B live 9 runs: read 1,0,0,0,0,0,0,0,0, store 0, mutator 0.
- **Law.** 3, 14 (a window must be able to see one box per op).
- **Gate.** `test/torture/d8-fb64.mjs`, `d8-loadfrom.mjs`; `SoakLane.test.mjs` store defaults
  47 / 68 as stated in HISTORY (x).
- **2026-12-29.** FB1024's `loadFrom` window is now forced and verified TurboFan; the d8 output buffer is 64 MiB (B29).

### C8. FastBit64 T6 lanes in an `--no-turbo-inlining` child

- **What happened.** T6 FB64 lanes (24) run inlined and in a child with `--no-turbo-inlining`
  so every kernel is reached through a real call: 24 lanes -0.010..0.000, u32 control 16.000,
  kernels 4 / 4 (B.B3 coder).
- **Root cause.** Status bits do not prove inlining; an unsigned double crossing a call boxes
  16 B (the T6-LOAD signature).
- **Evidence.** 34c2995; `RESEARCH.md` section 18.1 control (`x >>> 0` callee: 0.000 inlined,
  16.000 under `--no-turbo-inlining`).
- **Law.** 1, 4.
- **Gate.** `test/torture/t6-fb64-noinline.mjs`; control `fb64-noinline-flag-drop`; controls `bop-unoptimized`,
  `bop-unoptimized-callee` (B31).

### C9. Dwell witness (A18): count the writer's dwell, not a clock

- **What happened.** See B11: the gate is 20 bursts x 10,000 reads, 1 ms apart, >= 20,000 -1
  AND >= 1 of 20 bursts mixed (A24; A22 was >= 4, A18 >= 10; see B18). r2 rejected the verdict because it
  passed constants (n / k); a half-burst sampler passed; r3 added an exported counted sampler
  (A19).
- **Evidence.** 54a9f2d; `.handoff/frozen-sabci-754292c/`; overlays `overlay-sabci*`.
- **Law.** 3, 14.
- **Gate.** `test/FastBit64SabSkip.test.mjs` (H1 constants, H7 / H7b / H8); `sab-writer64.mjs`.

### C10. Stop and park a rejected design; never patch it forward

- **What happened.** B.B2 (A4 ruling) and B.B3 (A8 ruling) were REJECTED on DESIGN, parked as
  `.handoff/rejected/<unit>` (base HEAD), and re-restored for a fix round after the ruling.
  G1-B1 was parked once as well. Rule stands: stop + park, do not carry the design patch into
  the next unit.
- **Evidence.** `.handoff/rejected/` (three restored copies); HISTORY (u), (v), (w).
- **Law.** 14.
- **Gate.** Process (reviewer + orchestrator).

### C11. Harness hygiene found by reviewers (small, kept)

- **What happened.** (a) A first R7g run ignored its tier flags: zsh does not word-split an
  unquoted two-flag `$f`. (b) A helper's `until ! pgrep -f 'npm test'` wait matched other
  sessions and never ended: wait on the log. (c) qa B ran one text-only control capture
  unlocked after a 75 (BUSY): verdicts came from the locked run.
- **Evidence.** HISTORY (y), (ad); `/Users/zakkster/.claude/projects/-Users-zakkster-Work-Portfolio-LiteLibrariesSuite-LiteFastBit32/memory/zsh-no-word-split-flags.md`.
- **Law.** 9, 13.
- **Gate.** Process.

### C12. Alpha leg policy: early warning, never a release block (ruling 2026-11-19)

- **What happened.** B19 was a red on the prerelease `latest` leg (node v27.0.0-alpha). The
  maintainer ruled (a) "Early warning (Recommended)": the same as LiteUtils Q-B78-LATEST
  (LiteUtils LEDGER #128, `.handoff/RULINGS-b78.md`). Keep the alpha leg in the nightly, but a
  red there never blocks a release. The red is still investigated and recorded in the LEDGER,
  and `gate:release` goes ahead once it is explained or bounded.
- **Evidence.** B19; `.github/workflows/soak-nightly.yml` header; ROADMAP section 4.
- **Unchanged.** The soak-nightly node matrix is unchanged: the `latest` legs stay.
- **Law.** 5, 9. Q-N5 still holds for the pinned legs.
- **Gate.** Process (policy); no code gate.

### C13. A named timeout before any other check (burst ay)

- **What happened.** Rows and runners that judged an exit code first read a cap kill as an ordinary failure.
  The cap-kill reason now comes first in `childReason` (`test/witness/child-cap.mjs`), in the SoakLane `ran()`
  helper (9774b7d: "timed out after 20000 ms", then no spawn error, then no signal) and in the controls-runner
  spawn failure line (G1, approved/az-g1). 2026-12-29: also in `d8Lane` (with the exit status), the FB32 / FB64
  noinline children, the T7 frame-pin child and the `OptStatusLayout` children (B28). A row that checks only the
  message does not prove the cap reached the spawn: bound the wall time too.
- **Evidence.** 96c8b23, 9774b7d; lite-utils LEDGER law 1 and #46 (`capSync` / `armCap` / `noTimeout`,
  "timed out after <cap> ms").
- **Law.** lite-utils law 1; this ledger's 5.
- **Gate.** `test/ChildCap.test.mjs`, `test/SoakLane.test.mjs`, `test/ControlsExpect.test.mjs`,
  `test/GrandchildTimeout.test.mjs`.

### C14. Exit-code-only matchers, and the anchored regex (burst ay)

- **What happened.** SoakLane exit-1 rows passed on any crash that exited 1. 9774b7d made every exit-1 row match
  its own `soak-lane.mjs` reason line, anchored at the line start, and every exit-0 row match its stdout with an
  empty stderr. The F1 `expect` patterns (B22) follow the same rule: exclusive, cut from captured FAIL blocks.
- **Evidence.** 9774b7d (commit message: mutants M-S1, M-S2, M-S2b pass HEAD's rows and fail the new ones);
  lite-utils #181 (a kill token must not come from a broken run), #198 (a substring check accepted another failing
  phase: anchor to the phase) and #199 (observe the real effect, not only status and timing).
  2026-12-30: the PerfNightly `--bogus` row now checks its reason line and a named 60 s cap (before, a crash that
  also exits 3 passed: `.handoff/evidence/bd/b2/02-a1-*.log`; built on b3bcfe8, approved snapshot
  `.handoff/approved/g3b2b3/`).
- **Law.** 3; lite-utils laws 2 and 6.
- **Gate.** `test/PerfNightly.test.mjs` "A1 entry point"; `test/SoakLane.test.mjs` reason rows;
  `test/ControlsExpect.test.mjs` A1, A3, A4, C4-C6.

### C15. Private scratch dirs (burst ay)

- **What happened.** The two SoakLane `mkdtemp` scratch dirs were never removed (2 `soak-test-*` dirs left per run).
  9774b7d removes them in `finally` (2 -> 0). 2026-12-30: both af2 runners make a private `mkdtemp` dir per run
  under an existing PARENT (`AF2_SCRATCH` / `AF2_MUT_ROOT`, default the OS temp dir) and remove it in `finally`;
  a missing parent fails closed; af2-mutants throws the job error before its left-over check, so an anchor
  failure is no longer masked.
- **Evidence.** 9774b7d; `.handoff/evidence/bd/b2/` (02-summary.txt, 02-e1-new.log, 02-e2-new.log, 02-e2-b3bcfe8.log),
  `.handoff/bd/PLAN-g3-delta.md`, built on b3bcfe8, approved snapshot `.handoff/approved/g3b2b3/`; lite-utils LEDGER
  law 10 and #60 (a private `mktemp -d` per lane).
- **Law.** lite-utils law 10.
- **Gate.** `test/SoakLane.test.mjs` (finally rmSync); `test/HarnessHygiene.test.mjs` R1, R2 (census) and R4-R6
  (behaviour). Limits: af2-mutants' own cleanup has no `npm test` gate (it needs the archived frozen set; its
  evidence is the one-off runs 02-e1-new.log / 02-e2-new.log / 02-e2-b3bcfe8.log), R2 is per file, and a signal
  kill skips the `finally`.

### C16. A doc names only gates that exist (burst ay, G3 review r1)

- **What happened.** The reviewer found a forward claim in a ci.yml comment sentence that named HarnessHygiene R3,
  a gate not yet written. The sentence was removed; 9774b7d's comment carried only the 10-pin list. 2026-12-30:
  the sentence is back, because its gate now exists (`test/HarnessHygiene.test.mjs` R3).
- **Evidence.** `.handoff/ay/PLAN-G3.md` :27 (the sentence) and ADDENDUM A1 (dropped after G3-B1 review r1, to come
  back in the same batch as R3); it did not land in 9774b7d, whose ci.yml comment carries only the 10-pin list.
  2026-12-30: `.handoff/evidence/bd/b3/ba479b1-ci-r3.log` (R3 red on ba479b1's ci.yml) and
  `.handoff/evidence/bd/r1/final/HarnessHygiene.log` (R3 green); approved snapshot `.handoff/approved/g3b2b3/`.
- **Law.** No section-0 law states it yet (13 covers measured numbers only): a doc names only gates that exist.
- **Gate.** Process (reviewer doc-truth pass).

---

## D. Shelved (built or measured, parked -- not disproven)

### D1. `findClearRun(k)` / `acquireRun(k)`

- **What.** Lowest run of k clear bits by a SWAR doubling cascade `r &= r >>> s` then
  `31 - clz32(r & -r)`. Kernel verified: 640,320 cases (k = 1..32, 10 edge words + 20k random
  each), 0 mismatches; must-fail control (signed `>>`) disagrees 79 times.
- **Why parked.** CANDIDATE with no consumer.
- **Evidence.** 435e748, `RESEARCH.md` section 14.2; `.handoff/evidence/audit-2026-10-14/`.
- **Reopen with.** A consumer plus a gate for the run-reservation contract.

### D2. FastBit1024 raw-word views (Int32Array arena, SharedArrayBuffer)

- **What.** `FastBit1024View` (36-word stride) over an arena. Caveat the audit omitted: a view
  over a SharedArrayBuffer shared by workers is a data race unless every write is an `Atomics`
  op.
- **Why parked.** CANDIDATE, OVERLAPS SC-2.
- **Evidence.** `RESEARCH.md` section 14.2. Later shipped part: `saveInto` / `loadFrom` (1.6.0,
  125e1d1).
  Cost of NOT having it, a learning probe on 2026-11-23 (REPORTED, one run; darwin-arm64, node
  v26.8.2, V8 14.6.202.34-node.28, pointer compression OFF; quiet-lock run, host QUIET, load1 2.14;
  AC power, no sleep). Tools: lite-utils 1.1.0 `alloc-per-op` and a retained-bytes count with
  K = 10,000 live sets, 5 reps, median. Self-checks VALID; the two tools agree to within the
  8-byte holder slot. Measured: about 232 bytes per 100-bit set as its own `Uint32Array(4)`;
  104 + 16 as a `subarray` view into one shared buffer; 16 (the payload) as a row of one shared
  buffer addressed by offset; 968 as a lite-o1 `BitSet(100)`; 272 + 128 off-heap as a
  `FastBit1024(100)`. Reading: for many small sets the win is offset addressing, not a view
  object. That works today with a plain typed array plus FastBit32-style word ops, so it is no
  reason to reopen D2. Evidence: `.handoff/research/shared-buffer/` (RESULTS.md, bench.mjs,
  footprint.mjs, logs; gitignored).
- **Reopen with.** A consumer and an `Atomics` race gate.

### D3. FB-15: single-load `FastBit1024.toggle`

- **What.** The audit's single-load form keeps I1-I4. A speed claim, so STATISTICAL.
- **Why parked.** Adopt only with an interleaved A/B, never on reasoning.
- **Evidence.** `RESEARCH.md` section 14.1 row 3 (FastBit32.js:572-575 at 22693ef).
- **Reopen with.** A quiet-host interleaved A/B with a stated statistic.

### D4. S6 / 2.0.0: SC-2 (signed results) and SC-3

- **What.** Signed-int32 results so `serialize()` and `BitMapper.getMask` vs `bit(name)` agree;
  measured in S2a (`%DebugPrint`: signed Smi vs unsigned HeapNumber; serialize 0 / 0 vs 7 / 61
  scavenges). FB-03, FB-06 recorded.
- **Why parked.** A breaking change scheduled after S9.
- **Evidence.** 27291e4 (sc2-repr.mjs), `RESEARCH.md` section 14.1 rows 1, 1b, 4a; ROADMAP
  S6 (not a source here).
- **Reopen with.** The S6 settle calls.

### D5. Lane P calibration table (NIGHTLY-2)

- **What.** Protocol CAL-1..CAL-5 is written. NIGHTLY-2 filled the results table on 2026-11-21
  (RESEARCH 19, REPORTED): ubuntu 10 DECISIVE nights (11-12 .. 11-21), control trip rate 1.0, CAL-2
  MISMATCH on four clauses, so lane P stays REPORT-ONLY on ubuntu (maintainer ruling "Accept, wait
  macOS"). macOS was read on 2026-11-23 (its 10th DECISIVE scheduled night, 45180186968; 12 nights
  11-12 .. 11-23, 11-18 and 11-20 INCONCLUSIVE, 0 dispatches): CAL-1 holds, control trip rate 12 / 12
  = 1.0, CAL-2 MISMATCH on all five clauses (S, Nc, F, both replays). Both OSes fail for the same
  reason: a few real FLAT rows (FastBit1024.acquire (slot word) first by rounds above 6) have a
  spread tail that overlaps the subtle RED foilSubEps teeth, so no one S separates them. NIGHTLY-2 is
  complete: lane P is not calibratable on either hosted OS under this protocol and stays REPORT-ONLY on both
  (maintainer ruling 2026-11-21 "Stay report-only", given ahead of the macOS read; a macOS MATCH would
  have gated nothing). Earliest close for a push on 2026-11-07 was 2026-11-14 (with 3 dispatches) or
  2026-11-17 (RESEARCH 19 worked example). After the restart at 754292c (912bf67 changed FastBit32.js,
  a lane P pinned file), HISTORY (ac) gave `CAL-5 earliest 2026-11-17`; the window restarted again at
  70ed15a (AF-1, FastBit32.js 6bd9753e; HISTORY (ah)), so the filled window starts at the 2026-11-12
  night.
- **Evidence.** `RESEARCH.md` section 19; HISTORY (ac) NIGHTLY line; HISTORY (ao), (ar);
  `.handoff/evidence/burst-ao/cal/`, `.handoff/evidence/burst-ar/cal/`.
- **Reopen with.** A revised CAL-2 protocol (for example a per-row S, or persistently unstable rows
  moved to REPORTED) that MATCHes, per OS, on >= 10 DECISIVE nights it was not fitted to (a
  post-1.7.0 research item). The ubuntu clause set that fails moved as its window grew (11 nights: S
  passed; 12 nights: S failed, both replays passed), so a revision is judged on fresh nights only.

### D6. FastBit64 timing (p6) and 1.8.0 word-ops candidate

- **What.** p6 (interleaved A/B of five storage / kernel / branch variants) was refused by the
  quiet lock (exit 76, load1 3.24 >= baseline 2.21 + 1); SC-4's 2026-10-11 table stays the only
  timing evidence for the flat shape. A 1.8.0 word-ops candidate sits in ROADMAP (767a45b);
  its content is not in the sources read here. (2026-11-21: its research burst ran, A10, RESEARCH 23; no
  timing was taken, the quiet lock was BUSY.)
- **Evidence.** `RESEARCH.md` section 18.1 "Not measured: timing"; 767a45b.
- **Reopen with.** A quiet-lock run.

### D7. `var` for the module constants read by the image methods

- **What.** Bytes in reserve for `FastBit64.loadFrom` under the 460 B inline limit. Declaring `FB1024_IMG_TAG`,
  `FB1024_IMG_MASK`, `fb1024TaLength` and `fb1024TaTag` with `var` removes their TDZ hole checks (probe/led.log,
  bytecode, `const` as in 1.8.0 -> `var`): FastBit64 loadFrom 453 -> 445 (4 -> 0 checks), saveInto 192 -> 186;
  FastBit1024 loadFrom 725 -> 717, saveInto 254 -> 248. Number literals add nothing more (probe/lit.log: 446 /
  185 / 718 / 250, within 2 B of `var`).
- **Why parked.** The survey (README.md) calls it not worth making now because the methods are cold (the source marks
  FastBit64 `loadFrom` COLD; `saveInto` carries no such mark). Tests, d8 and timing were not run on the variant
  (survey statement, README.md).
- **Evidence.** `.handoff/evidence/bd/survey/` (README.md; probe/led.log, led.sh, lit.log). REPORTED; darwin arm64,
  one CPU type; untimed, node v26.8.2, 2026-12-29, host PRELIMINARY (load1 3.21 for led.log; lit.log, load1 3.03,
  states no date or node version).
- **Reopen with.** The day loadFrom has to grow.

---

## E. Audit 1.7 findings

Audit 1.7 ran on the frozen commit 9cb0213 (FastBit32.js 95ab856e) with two auditors: A
(claude-opus-5-5) and B (claude-fable-5-2). Cross-checks: an Opus 5.5 sub-agent on B's findings
(independent of B by model and context, not by memory), and CONFIRM, a separate Fable 5.2 session
with fresh context and the package
memory loaded (NOT independent). Triage by the maintainer on 2026-11-10. Verdicts only here; the
evidence is in `audit/2026-11-10/RECONCILE.md`, `audit/2026-11-10/opus-5.5_FINDINGS.md` and
`audit/2026-11-10/fable-5.2_FINDINGS.md`. No cross-check refuted any finding.

### E1. Verdict table (U-1..U-21)

Verdicts are RECONCILE's Step 3 rulings. FIX BEFORE 1.7.0 = must close before `/release 1.7.0`.
A "fixed in <sha>" / "in <sha>" suffix names the commit that closed the item (or its named part).

| U | ids | severity | verdict | what |
|---|---|---|---|---|
| U-1 | B-1 A-1 A-2 | High | FIX LATER (S6); doc, pin, type rows before 1.7.0; pin + type rows in bae32d4, docs AF-3 | set object / `undefined` masks fail open |
| U-2 | B-2 A-3 | Medium | FIX BEFORE 1.7.0 (docs only); header in 70ed15a, docs AF-3 | `value` / `serialize()` documented unsigned, signed after bit 31 |
| U-3 | B-3 | Low | FIX BEFORE 1.7.0 (FIX-1); fixed in 70ed15a | `countRange(start, 31)` boxes its `>>> 0` mask |
| U-4 | B-4 A-4 | Low | FIX LATER (S6, FB-03); docs before 1.7.0 | `>>> 0` widens the `value` field; README:81 inverted |
| U-5 | B-5 | Low | FIX BEFORE 1.7.0 (FIX-5); `saveInto` fixed in 70ed15a, docs AF-3 | FastBit1024 methods do not brand-check the receiver |
| U-6 | B-6 | Low | FIX BEFORE 1.7.0 (FIX-6); fixed in bae32d4 | d.ts does not reserve FastBit1024 / BitMapper private names |
| U-7 | B-7 | Low | CARRIED (KNOWN FB-06, no ruling) | `forEachMapped(Object)` passes `undefined` as a `string` |
| U-8 | B-8 A-6 | Low | FIX BEFORE 1.7.0 (docs) | shipped README / llms.txt name files that do not ship |
| U-9 | B-9 | Low | FIX BEFORE 1.7.0 (docs) | `test:perf` called DETERMINISTIC, no workflow runs it |
| U-10 | B-10 A-7 | Low | FIX BEFORE 1.7.0 (docs) | perf claims with no tier or provenance |
| U-11 | B-11 | Info | FIX BEFORE 1.7.0 (docs) | `JSON.stringify` / `structuredClone` of FastBit64 give `{}` |
| U-12 | B-12 | Info | CARRIED (KNOWN, the `/release` step); closed by `/release` 1.7.0 (2026-11-23) | tree versioned 1.6.1 with the 1.7.0 surface |
| U-13 | B-13 A-9 | Test-gap | FIX BEFORE 1.7.0 (doc + pin; NOT FIX-13, see E2); pin in bae32d4, doc AF-3 | `FastBit64.forEach` mutation rule undocumented |
| U-14 | B-14 A-13 | Test-gap | FIX BEFORE 1.7.0 (test rows); fixed in bae32d4 | FastBit64 mutants survive `npm test` |
| U-15 | B-15 | Low | FIX BEFORE 1.7.0 (test-only pin); fixed in bae32d4 | Hygiene pin checks an initializer exists, not a Smi |
| U-16 | B-16 A-5 | Test-gap | FIX BEFORE 1.7.0 (rows + `skipLibCheck: false`); fixed in bae32d4 | d.ts mutants pass `test:types` |
| U-17 | B-17 | Test-gap | FIX BEFORE 1.7.0 (test rows); fixed in bae32d4 | no gate reads `sideEffects` / `engines` |
| U-18 | A-8 | Info | CARRIED (KNOWN FB-06, no ruling) | BitMapper duplicate name keeps the stale reverse entry |
| U-19 | A-10 | Low | FIX BEFORE 1.7.0 (docs) | README ships 21 non-ASCII code points |
| U-20 | A-11 | Info | FIX BEFORE 1.7.0 (docs) | ci.yml says "6 T6 controls"; the tree has 11 |
| U-21 | A-12 | Test-gap | FIX BEFORE 1.7.0 (test rows); fixed in bae32d4 | `FastBit64#loadFrom` reading `src.length` survives |

U-15 severity is CONFIRM's re-grade (B said Test-gap); torture kills the mutant, `npm test` does not,
and the README:624 / CHANGELOG:15-17 wording is false. Ruled separately (Q5, "Tighten the pin"):
`bareFields()` requires an integer-literal initializer for every numeric field (brand excepted), so the
docs then hold as written. Severity is overrulable by the maintainer.

### E2. Declined: snapshot FastBit64 `hi` before `forEach` (CONFIRM's FIX-13)

- **What happened.** CONFIRM proposed that `FastBit64.forEach` snapshot `#hi` before the walk, to
  close U-13 (the mutation semantics were undocumented and a mutant survived `npm test` and torture).
- **Root cause.** FastBit64 already follows FastBit1024's documented rule ("each word is read once
  (snapshot)", llms.txt:229, README:411, d.ts:823). The orchestrator ran one script on both classes:
  seeds {1, 5, 40}, the callback at 1 adds 3, removes 40, adds 50. FastBit64 visits `1,5,50` and so
  does FastBit1024. FIX-13 would make the two classes diverge.
- **Evidence.** `audit/2026-11-10/RECONCILE.md` sha256/8 b0a73dda (gitignored), audited commit 9cb0213,
  "Disputed items" (U-13) and "Fix notes".
- **Law.** Sibling classes share one documented iteration rule; fix the sentence and the pin, not
  the behaviour.
- **Gate.** PENDING: the fix burst lands the `FastBit64.forEach` doc sentence and a pin row matching
  FastBit1024's rule. `FastBit64DocsQA.test.mjs:302` claims only "ascending, terminates" until then.

### E3. Deferred designs: FIX-2 (fail closed on object arguments) and FIX-4 (FB-03 `| 0`)

- **What happened.** Two fixes were proposed and ruled out for now (Q1, Q3), both to S6. FIX-2 makes
  `equals`, `copy`, `fromArray` and the seven free iterators throw TypeError on a set object; U-1's
  mask ops are SC-3 itself and FIX-2 leaves them as they are. FIX-4 applies `| 0` at the constructor /
  `fromArray` / `deserialize` sites (U-4, FB-03).
- **Root cause.** FIX-2 pre-empts the OPEN SC-3 and trips the S5QA "identical outcomes vs 1.4.0" row;
  it is a behaviour change in a minor. FIX-4 pre-empts the OPEN SC-2 (option B is a 2.0.0 major:
  `new FastBit32(0x80000000).value` changes) and turns 7 pinned rows red (FB-03, FB-04, T1 bit 31,
  T1 bit -1, S3 parity, two-builders, S5 corpus floor) plus the parity pins. A-3's `serialize() >>> 0`
  was also refused: every bit-31 word would box on a non-inlined call (CONFIRM: 77 vs 0 scavenges per 5e6
  non-inlined calls; node v26.8.2, Apple M4 Pro, host PRELIMINARY; a count, not a timing; run count
  not stated).
- **Evidence.** `audit/2026-11-10/RECONCILE.md` sha256/8 b0a73dda (gitignored), audited commit 9cb0213,
  Step 3 Q1 / Q2 / Q3 and "Fix notes". Design context: D4 (S6 / 2.0.0: SC-2 and SC-3).
- **Law.** A behaviour change that moves pinned outcomes waits for the settle call that owns it; until
  then the docs, the type rows and named pins state today's outcome.
- **Gate.** PENDING: the fix burst lands the doc, `@ts-expect-error` and pin rows. The fixes themselves
  are D4's Reopen-with (the S6 settle calls).

### E4. Measurement trap: a tree without git history fails the git-pinned parity rows

- **What happened.** Both auditors reported 37 test failures on their copy of the tree.
- **Root cause.** The copy had no git history, so the rows that read `git show <sha>:FastBit32.js`
  at a pinned commit, or an unshipped file such as ROADMAP.md, failed. CONFIRM's full-history tree of
  9cb0213 gives 1148 tests / 1146 pass / 0 fail / 2 skip, the same as burst ae's closing verify.
  Settled, not a finding.
- **Evidence.** `audit/2026-11-10/RECONCILE.md` sha256/8 b0a73dda (gitignored), audited commit 9cb0213,
  "Test totals" paragraph and the Unproven table.
- **Law.** Compare a mutant against an unmutated copy of the same tree, never against "0 failures".
- **Gate.** None. PENDING: a rule for the next audit brief; AUDIT-BRIEF.md has none.

### E5. Process: what the second auditor added (one data point)

- **What happened.** Two auditors ran on one brief; RECONCILE's process-trial "Reading" line records:
  "the second auditor found 9 rows the first did not (6 new, 1 partly KNOWN), the first found 4 the
  second did not (3 new); neither produced a false positive. On this package a single auditor would
  have missed a quarter (B alone: 3 of the 12 new rows) to a half (A alone: 6 of 12) of the new rows".
- **Root cause.** Not applicable; this is a yield record.
- **Evidence.** `audit/2026-11-10/RECONCILE.md` sha256/8 b0a73dda (gitignored), audited commit 9cb0213,
  "Process-trial record" (including its independence
  caveats: package memory was loaded in every session, and CONFIRM is not independent).
- **Law.** One audit on one package is one data point for "is a second auditor worth it", not a rule.
- **Gate.** None: a record, not a test.

---

## Not yet covered

- Per-entry dates for several commits (git log was read without dates for most shas).
- The ROADMAP S5 ledger text for A1 (not a source for this unit).
- `.handoff/archive/HISTORY-*.md` entries before 2026-11-04 were only grepped (DESER-FIX,
  TREESHAKE-FIX, T6-FIX, SC-2 lines); the 2026-10-12 / 10-13 / 10-21 / 10-23 witness-stability
  work is summarised from CHANGELOG [1.6.0], not from those archives.
- The lite-signal v. fastbit LESSONS entries beyond the two quoted lines.
