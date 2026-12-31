# Changelog

All notable changes to `@zakkster/lite-fastbit32` are documented here. The
format follows Keep a Changelog; this project adheres to Semantic Versioning.

## [Unreleased]

### Changed (test infrastructure; no library change)

FastBit32.js is unchanged.

- The five non-cheap must-fail controls (foreach-closure, budget-major, bop-box, soak-stash, soak-retain) now carry exclusive `expect` patterns cut from captured FAIL blocks, so a hung / crashed grandchild or a throw no longer reads ok.
- controls-runner caps each control child with a NAMED timeout (600 s; a T7 control gets max(600 s, segments x 60 s); `FASTBIT_CONTROL_CAP_MS` overrides; `--caps` prints the caps).
- soak-nightly's dispatch volume is now [8192, 16384] (was [8192, 65536]).
- New `test/ControlsExpect.test.mjs`.
- 96c8b23: the witness child-cap supervisor kills the whole process group of a round, not one pid.
- 9774b7d: SoakLane rows now match their own reason line, and its scratch dirs are removed.
- T6 FastBit64 d8 lane: each window forces TurboFan (`%PrepareFunctionForOptimization` before the 2e5-op warm-up, `%OptimizeFunctionOnNextCall`) and verifies it with `%GetOptimizationStatus` before and after the window, plus forced-TurboFan / interpreted calibration probes; an unverified window, an unknown status layout or missing STATUS lines fail closed with a named line and no count verdict; the `--no-turbo-inlining` run's status is now gated (its counts stay REPORTED). Under host load the fixed warm-up let a window measure code not verified TurboFan: 8-way bop-box on HEAD b5526ac was BAD 7 / 16 (alone 0 / 2), and the fixed lane failed 0 / 32 at 16-way and 0 / 16 inlined runs with a window over a count of 2 against 8 / 16 for the frozen b5526ac script in one concurrent A/B burst (run logs: LEDGER B24). PRELIMINARY: shared Mac, 2026-12-10 / 11, load1 2.19-7.69, Node v26.8.2, d8 15.7.37.
- controls-runner: a BAD control, and a BAD `does-not-exist` probe, also print every line of the child's stderr (`  stderr: `, the first 2000, then `(+K more)`), so a foreign fail line is not hidden behind the 6-line tail. A run now ends with `process.exitCode` in place of `process.exit`, so a slow reader of a pipe gets the whole print.
- New `test/Fb64D8Verdict.test.mjs` (27 tests) and fixtures `test/fixtures/fb64-d8-golden.json`, `test/fixtures/controls-bad-stderr.txt`.
- New must-fail control `fb64-d8-unoptimized` (56 -> 57 named controls; `%NeverOptimizeFunction` in both d8 runs; its exclusive expect requires all 6 window lines); controls-runner prints a named d8 SKIP line and `controls ok (M d8 controls skipped: no pointer-compressed d8)` without a pointer-compressed d8; `soak-lane check --controls` needs `--d8 ran|skip` (soak-nightly passes the matrix value); the d8 probe is shared in `test/torture/d8-probe.mjs`; new `test/Fb64D8Control.test.mjs` (16 tests).
- Control `fb64-sab-flip` is deterministic: its writer never stores the invalid word (dwell 0 / 200,000, mixed 0 / 20). The old back-to-back writer passed the T3 dwell gate on 3 of 280 hosted ubuntu legs (0 of 206 macOS). The gate's bars are unchanged; control mode now prints the T3 SAB MEASURE lines.
- T6 `measureBop` finishes pending background compile jobs (`%FinalizeOptimization`) before it requests TurboFan, so a late Maglev job can no longer drop the request (that fail text was seen on 2 of 194 hosted macOS T6 runs). New `test/T6Drain.test.mjs`.
- T6Floor and ControlsExpect print the complete stderr of a red controls-runner child (new `test/fixtures/child-diag.mjs`).
- T6 / T7 grandchildren (FB32 / FB64 noinline children, both d8 lanes, the T7 frame-pin child) and the children of `test/OptStatusLayout.test.mjs` report a NAMED timeout first; `FASTBIT_TEST_CAP_MS` can shorten the T6 / T7 caps, never lengthen them. Fixed a fail-open: the d8 lanes ignored the exit status, so a d8 that printed a clean run and then exited non-zero, was killed or overflowed the output buffer passed. New `test/GrandchildTimeout.test.mjs` (LEDGER B28).
- T6 FastBit1024 d8 lane: `loads` and `FastBit1024.prototype.loadFrom` are now forced to TurboFan and verified before and after the window; an unverified run fails closed with named lines and no count verdict; d8's output buffer is 64 MiB. New must-fail control `fb1024-d8-unoptimized` (58 named controls; a named SKIP without a pointer-compressed d8) and new `test/Fb1024D8.test.mjs`. Both d8 scripts also drain pending compile jobs before the forced compile (defensive; no such job was observed) (LEDGER B29).
- The T6 / T7 grandchild caps kill with SIGKILL: a child that ignored SIGTERM outlived its cap. `test/GrandchildTimeout.test.mjs` has 5 new rows (27 tests): two children that ignore SIGTERM, and three SIGKILL deaths before the cap that must not read as a timeout (LEDGER B28).
- controls-runner and `test/OptStatusLayout.test.mjs` also kill a child with SIGKILL at the cap. New rows: a child that ignores SIGTERM (one per file), a SIGKILL before the cap that must not read as a timeout, and a pin on the one spawn site of OptStatusLayout (LEDGER B28).
- Both AF-2 mutant runners (`test/types/af2-dts-mutants.mjs`, `test/fixtures/af2-mutants.mjs`) now make a private dir per run under an existing parent (`AF2_SCRATCH` / `AF2_MUT_ROOT`, default the OS temp dir) and remove it in `finally`; a missing parent fails closed; af2-mutants reports the job error before its left-over check, so an anchor failure is no longer masked (LEDGER C15). The PerfNightly `--bogus` row also checks its reason line and a named 60 s cap (LEDGER C14).
- T6 `measureBop` also calls the baseline and the op once and drains compile jobs BEFORE its warm loop. V8 can start its own TurboFan job for the second closure of an op; the drain above could install one built from incomplete feedback, and the lane then failed closed on correct code (`op not optimized (status 0x1 )`, seen once hosted; that cause is reproduced locally and inferred for the hosted run). `test/T6Drain.test.mjs` has 2 new rows (5 tests) (LEDGER B30).
- T6 controls `bop-unoptimized` and `bop-unoptimized-callee` now reach the two `--no-turbo-inlining` children: T6 passes the mode as env `T6_WITHHOLD`, and each control's `expect` needs one inlined lane and all 34 child lanes (28 FastBit64, 6 FastBit32) to fail for its reason. Before, those lanes read `optimized` under both controls; no wrong verdict on the library is known from this. `measureBop` throws a TypeError for an unknown `withhold` value, and for `'callee'` without a function in `callees[0]` (before, that killed the process). New `test/T6Withhold.test.mjs` (39 rows, 2 of them a named SKIP below V8 14) and `test/torture/fb32-lanes.mjs`; still 58 named controls (LEDGER B31).
- New `test/HarnessHygiene.test.mjs` (7 tests): temp-root and scratch-dir census, every history pin listed in `ci.yml`, and behaviour rows for the two AF-2 runners. af2-mutants' own cleanup after a run has no `npm test` gate.
- Test infrastructure; FastBit32.js is unchanged. New rows: the BAD-child stderr print (`test/ControlsExpect.test.mjs`), `FASTBIT_D8=''` (`test/Fb64D8Control.test.mjs`), a d8 reason on stderr only (`test/GrandchildTimeout.test.mjs`), more bad `withhold` values (`test/T6Withhold.test.mjs`). `test/fixtures/hang.cjs` can ignore SIGHUP and SIGINT too; the foreign fail lines are one frozen list, `test/fixtures/foreign-lines.mjs`. The PerfNightly build row removes its temp dir on a failure too; a hang row's child ends by itself after 60 s if no cap kills it.
- Test infrastructure: 15 more child caps kill with SIGKILL (the outer caps in the ControlsExpect, FastBit64SabSkip, Fb1024D8, Fb64D8Control, SoakLane, T6Floor, WitnessProgramQA and WitnessWarmup tests, and three in ChildCap). Four calls stay on SIGTERM by design. New `test/CapSignal.test.mjs` (3 tests) is red when a child call under `test/` has a `timeout` without `killSignal: 'SIGKILL'` and is not one of those four; it does not see options held in a variable (LEDGER B28).

## [1.8.0] - 2026-12-10

Program WO (word ops), ruled 2026-11-22 (PROPOSAL section 7, `.handoff/SPEC-word-ops-1.8.md`). Additive minor
release: three new member names (seven methods across FastBit32, FastBit64 and FastBit1024), no existing member
changed.

### Added

- `FastBit32`: `xor(mask)` (`value ^= mask`), `invert()` (`value = ~value`) and `symmetricDifferenceSize(mask)`
  (O(1) popcount of `value ^ mask`; the value does not change).
- `FastBit64`: `xor(other)` (both words), `invert()` (both words) and `symmetricDifferenceSize(other)`; `xor` and
  `symmetricDifferenceSize` throw the private-name brand `TypeError` for a non-FastBit64 before any write.
- `FastBit1024`: `symmetricDifferenceSize(other)` ONLY, `size + other.size - 2 * intersectionSize(other)`, exact for
  any two capacities, the same brand `TypeError` as `intersectionSize`. Nothing in place on FastBit1024: `invert`
  under a capacity below 1024 would have to mask and rebuild the summaries, and FastBit1024 has no in-place set
  algebra by design (ROADMAP SC-5 point 4).
- Representation law: every stored result is an int32 (`^`, `~`), never `>>> 0`. Compare with `equalsValue` /
  `equals`, not `.value ===` (a value built from a uint32 comes back as its int32 form after `invert()` /
  `xor`). `symmetricDifferenceSize` is the name ruled Q-XSZ for lite-loglogn RoaringSet R2 and lite-o1 BitSet too.
- Docs: README (FastBit32 API rows, FastBit1024 section, caveats), llms.txt and the ROADMAP record carry the three
  members. Bundle sizes re-measured on the release tree (REPORTED, one run, esbuild 0.28.2 --bundle --format=esm
  --minify | gzip -9, 2026-12-09 UTC): whole module 4872 B (1.7.0: 4794 B), FastBit32 alone 1097 B (1061 B),
  FastBit1024 alone 2377 B (2360 B), FastBit64 alone 2152 B (2103 B), every export except FastBit1024 and FastBit64
  1522 B (1488 B); the same run reproduces the 1.7.0 figures from the v1.7.0 source (bdb8562).

### Testing

- `test/WordOps18.test.mjs`: the node:test oracle family for the three members (45 tests). DETERMINISTIC.
- Laws compared bitwise in `test/WordOps18.test.mjs` (`xor(m).xor(m)`, `invert().invert()`, `xor(x)` empty, the
  FastBit1024 count against `unionSize - intersectionSize`); torture T0 checks FastBit1024 `symmetricDifferenceSize`
  against an independent bit-loop count, symmetric, self == 0; T2 representation rows (an int32 result per lane and
  per construction form); a T5 floor on xor operations whose mask holds bit 31 (xor31 >= 2500). DETERMINISTIC.
- T6 FastBit64 lanes: 24 -> 27 (xor, symmetricDifferenceSize, invert+lo/hi), each inlined and in the
  `--no-turbo-inlining` child. The FastBit32 `--no-turbo-inlining` child has 6 lanes, including xor(M)+serialize,
  symmetricDifferenceSize(M) and invert+serialize. Gated < 0.1 B/op, verified TurboFan (DETERMINISTIC). G2 qa
  log, 2026-12-09, node v26.8.2, QUIET host: every new lane 0.000 B/op.
- Must-fail controls for a `>>> 0` store: `fb32-noinline-invert-u32` and `fb64-noinline-invert-u32` fail in the
  `--no-turbo-inlining` child. Poison census rows: 12 / 12 (FastBit32) and 14 / 14 (FastBit64), each row checked
  both ways.
- d8 pointer-compressed lane: the FastBit64 inlined read window now also asks `symmetricDifferenceSize` and the
  mutator window also runs `xor` / `invert` (the store window is unchanged); read, store and mutator each read 0
  scavenges per 1e6 ops [gated <= 2] (DETERMINISTIC; G2 qa log, 2026-12-09, d8 lane). The `--no-turbo-inlining` d8
  counts are REPORTED: 69 read / 46 store / 0 mutator per 1e6 ops (G2 qa log), inside the spread of the 1.7.0
  runs (read 68-69, store 45-46, mutator 0); no rise.
- Torture controls: 55 -> 57 `torture:controls` lines (54 -> 56 named controls plus the unknown-name probe). The
  control `t7-frame-pin` expect gains a `row threw` guard (strictly stricter: the old expect passed a line with
  "row threw"). T7 live count 0 in every segment (DETERMINISTIC).
- `test/WordOpsDocs.test.mjs`: pins the README and llms.txt rows for the three members and the names that must not
  appear (18 tests). DETERMINISTIC.
- Totals: `npm test` on the release tree: 1316 tests, 186 suites, 1314 pass, 0 fail, 2 skip (release verify
  2026-12-09 UTC, node v26.8.2). DETERMINISTIC.

## [1.7.0] - 2026-11-23

### Added

- `FastBit64`: 64 flags in two signed int32 words (`lo` bits 0..31, `hi` bits 32..63), fail-closed on every index
  and word, half-open ranges, the FastBit1024 image at capacity 64 (`[0x46420840, lo, hi]`, each class loads the
  other's). Docs: README section "FastBit64: 64 flags in two words" and the llms.txt section carry the member
  table (README) and member list (llms.txt), the input law and two runnable recipes: a 64 x 64 = 4096 `Bits4096`
  pool (retained bytes nominal, not yet measured) and the name -> index `Map` recipe for names above 32.
- Source rule (FB64-PC, A12): every numeric field of a `FastBit32.js` class starts as a Smi (`#lo = 0; #hi = 0;`);
  the brand field is the only bare field. A Hygiene source pin in `npm test` enforces it (a bare `#x;` field boxes
  every out-of-Smi store on a pointer-compressed engine).
- CI lane S, `.github/workflows/soak-nightly.yml`: a daily torture soak (3 seeds per leg, each printed as a replay
  command) at 4x the push volume, plus the T7 soak controls. DETERMINISTIC and gating. New env
  `TORTURE_SOAK_CYCLES` sets the T7 soak volume (unset or empty = 4096; a decimal multiple of 1024 in
  [4096, 131072]; anything else exits 2).
- CI lane P, `.github/workflows/perf-nightly.yml`: a daily STATISTICAL perf night (the `gate:release` statistic,
  with a slowed-`countMasked` control) on ubuntu and macos. REPORT-ONLY: its calibration (RESEARCH.md, "Lane P
  calibration") read CAL-2 MISMATCH on both OSes, so it gates nothing.

### Changed

- Docs: `npm run test:perf` is relabelled the DETERMINISTIC scavenge-count gate (it counts scavenges, it does not
  time anything). The statistical gates are `witness` and `gate:release`.
- `FastBit32#countRange` keeps its mask a signed int32 (it dropped `>>> 0`), so the mask no longer boxes when
  `countMasked` is not inlined. Results are unchanged. A subclass overriding `countMasked` now receives the signed
  mask: `countRange(0, 31)` passes -1, not 4294967295. "No longer boxes" holds on Node (32-bit Smis); on a 31-bit-Smi
  engine (Chrome / Electron) masks outside [-2^30, 2^30) still box (FB-12, not gated).
- Source header: the TRUNCATION caveat said every value becomes unsigned, which was false. It now gives the exact
  list: int32 after any bit mutator or `set`; uint32 straight from the constructor / `clone` / `fromArray` /
  `deserialize`; `copy` stores `other.value` as-is. Compare with `equalsValue` or `>>> 0`.
- Types: FastBit1024 declares `private readonly _cap / _active / _full / _n / _data` and BitMapper `_map / _reverse`
  (the runtime field names), so a TypeScript subclass that redeclares one fails to compile (TS2415). Side effect:
  both classes are now nominal in TypeScript; a structural mock, an `implements` of the public shape, or an instance
  from a second installed copy of the package no longer type-checks (TS2739 / TS2720 / TS2322). No runtime change.
- Docs (audit 1.7, AF-3): (U-2) README, llms.txt and the d.ts carry the exact `value` list: the 32-bit pattern:
  int32 after any bit mutator or `set`; uint32 straight from the constructor / `clone` / `fromArray` /
  `deserialize` (FB-03); `copy` stores `other.value` as-is; compare with `equalsValue` or `>>> 0`. (U-4) README's
  inverted claim that the constructor's `>>> 0` locks V8 into its fastest path is removed; the FB-03 note names the
  field widening (a uint32 word >= 2^31 is a heap number; about 32 -> 48 B per instance, nominal) and the `clone()`
  trigger, fixed in S6. (U-1) mask and `other` arguments are not checked: the docs state today's outcomes
  (fail-closed in S6, SC-3). (U-5) only FastBit1024 `saveInto` checks its receiver. (U-8) shipped docs link only
  shipped files or absolute GitHub URLs. (U-10) perf figures are labelled nominal / REPORTED; two superlatives
  dropped. (U-11) FastBit64 is `#private`: `JSON.stringify` gives `"{}"`, `structuredClone` a plain `{}`; the
  persist / restore routes are listed. (U-13) FastBit64.forEach states the per-word read rule (d.ts, README,
  llms.txt). (U-19) README is ASCII-only.

### Fixed

- `FastBit1024#saveInto` checks its receiver first: a non-FastBit1024 receiver (a plain object, a Proxy of a real set,
  a FastBit64, a FastBit32, a FastBit1024 from another copy of the module) throws `TypeError` before `out` or
  `offset` is read, and `out` is left untouched. Subclass instances save as before. (FastBit64#saveInto already
  threw before any write.)

### Testing

- T7 retention row for FastBit64 (live per cycle 0, gated 0 each; control `fb64-soak-retain`).
- T7 soak frame pin (test harness defect, not a library leak): soak-nightly 44299365353 (macOS, node 27 alpha)
  failed `T7: segment 2 did not drain to 0 (live=1)`. The per-cycle FastBit32 churn ran inline in the async
  `run()`, so the segment's last instance could stay in its suspended frame across the drain, depending on
  compile timing. Fixed: the churn runs in the plain function `fb32Cycle` (same ops, tags and stash). A failed
  drain now names its survivors (per-kind counts and up to 8 decoded tags). New DETERMINISTIC lane in
  `npm run torture`: T7 again in a child under `--jitless` (no JIT, so the pin does not depend on compile
  timing) at 4096 cycles, every segment gated at live 0. New control `t7-frame-pin` (the old inline shape
  under `--jitless`) must fail segment 0 with live=1, naming only FastBit32 survivors; a source pin keeps its
  copy statement-identical to `fb32Cycle`. Revert check (2026-11-19, node v20.20.2, v22.23.5, v24.22.3,
  v26.8.2 and v27.0.0-alpha.0.1.1, one run each): under `--jitless` the old shape reads live=1 in each of the
  4 segments and the fixed shape reads 0 in each.
- T6 FastBit64 lanes: 24 inlined lanes plus one u32 control, verified TurboFan, below 0.1 B/op (DETERMINISTIC).
  The u32 witness reads >= 15.9 B/op and its store reads < 0.1 (FB64-PC A16); a public-field read witness; one
  poisoning call site; the method census checked both ways (13 methods); 5 controls (fb64-poison-row-drop,
  fb64-u32-storage, fb64-bop-box, fb64-poison-opts-drop, fb64-noinline-flag-drop). The same lanes run in a
  child under `--no-turbo-inlining`.
- T3 FastBit64 SAB race row: 0 fail-open; the writer holds each value, a dwell witness, fail closed: >= 20,000 of
  200,000 sampled reads see the invalid high word and >= 1 of 20 bursts see both values (51 hosted legs, 24 macOS
  and 27 ubuntu, CI 42760677836, 42766543771, 42852157810, 42861181198, soak-nightly 43010282719, CI 43154836495,
  2026-11-10..12: the first bar, 10 of 20 bursts, false-FAILed CI 42861181198 (macOS node 22, 9 / 20); the next,
  4, was met exactly by CI 43154836495 (macOS node 26, 4 / 20); nominal miss at >= 1 (beta-binomial fit over the
  24 macOS legs, correlated bursts) is ~1.35e-4 per macOS leg; a writer frozen at either value reads mixed 0 / 20);
  the re-read control reads >= 20 within 1024 x 20,000 calls; SKIP under 3 cores (named); lane S requires the
  ran line; 3 controls (fb64-sab-reread, fb64-sab-blind, fb64-sab-flip). REPORTED, hosted (CI run 42760677836, 2026-11-10,
  GitHub-hosted ubuntu and macos, node 20-26.8.2, 10 legs, one run per leg): dwell 80,763-114,510 of 200,000,
  mixed 15-20 of 20, reread control 58-1,106 fail-opens in the first chunk; shipped 0 on every leg. REPORTED,
  local qa torture (2026-11-10, one run, M4 Pro, node v26.8.2, host PRELIMINARY: load1 5.71, baseline 2.21):
  dwell 104,394 / 200,000, mixed 20 / 20.
- d8 pointer-compressed lane (d8 15.7.37): the inlined read, store and mutator (toggle / add / union) windows are
  each gated at <= 2 scavenges per 1e6 ops; the `--no-turbo-inlining` d8 run is REPORTED. FastBit1024 `loadFrom`
  has its own d8 window (1e6 loads, gate <= 2). Final torture log (2026-11-10): inlined 0 / 0 / 0 per 1e6,
  noinline 69 / 46 / 0 (REPORTED), FastBit1024 0 per 1e6, box control 5. Revert checks: a bare `#lo; #hi;` build
  reads store 45 / mutator 45-46 per 1e6 (3 runs, 2026-11-10, qa); the one-box-per-read mutant and the FastBit1024
  mutants each read above the gate of 2 per 1e6 (revert checks at landing, FB64-PC A10 / A11; not re-run this cycle).
- Torture controls: 44 at 1.6.1 -> 54 (9 FastBit64 controls and `t7-frame-pin`).
- Totals: `npm test`: 1250 tests, 1248 pass, 0 fail, 2 skip (2026-11-23, node v26.8.2). The qa suites: FastBit64QA
  (a 400,000-op differential against a BigInt model and the pre-FB64-PC class), FastBit64TortureQA and
  FastBit64DocsQA.
- REPORTED (d8 15.7.37, K = 7, one run, 2026-11-08, Apple M4 Pro (12 cores), quiet host (load1 2.33), node v26.8.2
  harness): once a d8 process holds an out-of-Smi FastBit64, mutators on Smi words were measured slower (`toggle`
  about 1.0 -> about 3.7 ns/op, no allocation either way); not gated.
- Audit 1.7 (AF-1): `test/AF1Parity.test.mjs` compares the live build with the base (`git show de9a5d9`):
  87,647 `countRange` calls and 16 `saveInto` images, byte-identical, with an in-test mutated-base control.
  `test/AF1Receiver.test.mjs`: the forged-receiver rows plus a lite-leak retention row (606 tracked objects, 0 live
  after gc). `test/AF1QA.test.mjs`: 19 boundary rows (the header wording, the signed `countMasked` mask, `saveInto`
  check order). T6 FastBit32 noinline lane: `countRange(i & 15, 31)` and `countRange(0, 15)` in a child under
  `--no-turbo-inlining`, verified TurboFan, gated < 0.1 B/op, next to a byte-copy witness of the old `countRange`
  gated >= 15.9 B/op in the same run.
- Audit 1.7 (AF-2): `test/AF2Pins.test.mjs` pins today's outcomes when a set object or `undefined` is passed where
  FastBit32 expects a mask or a FastBit32 (characterization rows, not a contract; S6 / SC-3 may change them): the
  mask reads as 0; for a set object, `equals` on an empty receiver returns true, `copy` stores `value = undefined`
  and forEachArray / Object / Mapped / MappedObject call back once with bit -1; `undefined` there throws TypeError.
  `test/AF2Rows.test.mjs`: `FastBit64.forEach` under a mutating callback follows FastBit1024's per-word rule (seeds
  {1, 5, 40}; the callback at 1 adds 3, removes 40, adds 50: both visit [1, 5, 50]); `clone()` / `deserialize()`
  return a base FastBit64; `fromArray` / `loadFrom` read the intrinsic TypedArray length; with two bad words the
  RangeError names `lo`. Hygiene: every class field initializer must be a decimal integer literal in
  [-2^30, 2^30) (`= undefined` / `= null` now fail), plus `sideEffects: false` and `engines` rows. Types:
  `test/types/af2.test-d.ts` (surface, mask and shadowing rows) under `skipLibCheck: false`; `test/AF2QA.test.mjs`
  pins the d.ts parameter types of the mask ops and iterators that have no tsc row. Each of the 16 runtime and 12
  d.ts mutants, applied to a copy, turns its own row red while the unmutated copy passes; each AF2QA checker goes
  red on its own in-process text mutants.
- Audit 1.7 (AF-3): ci.yml runs `npm run test:perf` on the node 20+ legs (header corrected: test:perf is
  DETERMINISTIC; "each T6 control"); the SoakLane ci.yml pin moved from `git show e8b4b8e` to the sha256 of the new
  ci.yml; Hygiene's zero-non-ASCII row covers README.md; FastBit64DocsQA gains a U-13 doc row with an in-process
  must-fail control.

## [1.6.1] - 2026-11-05

### Fixed

- `FastBit32.highest()` no longer allocates when V8 has disabled speculation on
  its `Math.clz32` call. After one Maglev "not int32" deopt (for example a word
  >= 2^31 reaching optimized code), V8 stopped speculating on that call and
  passed the float64 field as a boxed HeapNumber: 16 B per `highest()` call on
  Node. The argument is now `this.value | 0`, so on Node (32-bit Smi) a word
  >= 2^31 passes as a Smi (a pointer-compressed engine can still box an int32
  outside [-2^30, 2^30) there; not gated).
  Results are unchanged for every input (200,085 golden vectors vs the 1.6.0
  build, and `HighestParity161` (100,000 seeded words, every single bit, edge
  values) in `npm test`). Only `highest()` was affected;
  every other `Math.*` call in the file takes an int32. Found by the T6 gate,
  which read 16.000 B/op intermittently under host load (CI macos, node 26.8.2,
  included).

### Testing / CI

No library behaviour change beyond Fixed.

- CI: GitHub Actions `ci.yml` (per push / PR) and `nightly.yml` run the
  DETERMINISTIC tier only (`npm test`, `test:types`, `torture`,
  `torture:controls`) on Node 18 / 20 / 22 / 24 / 26 and 26.8.2, ubuntu + macos.
  Node 18 runs `npm test` + `test:types` (torture needs Node 20+). STATISTICAL
  gates (`test:perf`, the gate:release witness) stay on the local quiet host.
  The WitnessStabilityQA frozen driver comes from git history when `.handoff/`
  is absent, and under `CI=true` a missing driver FAILS. The FastBit1024Image
  resize row skips by feature on Node 18.
- `test/torture.mjs` flushes stdout / stderr before every exit: on a pipe,
  `process.exit()` dropped queued writes (CI-3). Gated by
  `test/TortureFlush.test.mjs`.
- `test/TortureGuards.test.mjs` holds on Node 18 - 24: the replay row compares
  PID-normalized stderr, and `--minor-ms` is probed (CI-1, CI-2).
- The T6 harness reads `%GetOptimizationStatus` in both V8 bit layouts. V8
  <= 13.6 (Node 20 / 22 / 24) still has kAlwaysOptimize at bit 2, so torture
  refused to run there ("TurboFan is unavailable", status 0x51 = TurboFan).
  The layout is detected once by two probes and normalized; an unknown layout
  fails closed (CI-4). Gated by `test/OptStatusLayout.test.mjs`. The GC watcher
  reads `detail.kind` only (no DEP0152 warning on Node <= 24).
- T6 needs V8 >= 14 (CI-5, maintainer ruling 2026-11-05). On node 20 / 22 / 24
  torture runs every other tier and prints a named `T6 SKIP`; the T6 controls
  skip the same way; the B/op claims are gated on node 26.x. Gated by
  `test/T6Floor.test.mjs`.
- T6-FIX2: before the first measured lane, T6 runs a deterministic
  feedback-poisoning pre-pass over 11 rows (checked against a census of every
  method that feeds `this.value` to a `Math.*` call). A witness class carrying
  the 1.6.0 `highest()` body must read >= 15.9 B/op on its unsigned lanes on
  every run, or T6 fails with "the pre-pass did not take".
  New control `t6-highest-old`.
  `torture:controls` has 44 controls (entries in `test/torture/controls.mjs`).
  T6 reads 37 verified lanes on node 26.8.2. `npm test`: 880 tests, 879 pass,
  1 skip (the V8 11 - 13 row), node 26.8.2.

## [1.6.0] - 2026-11-05

### Added

FastBit1024 (additions only; no 1.5.0 member changes behaviour except
hasAll / hasAny, see Changed). Every new member below is DETERMINISTIC-gated
(`npm test`, `npm run torture`, `npm run torture:controls`); nothing timed is
claimed for it.

- `imageLength`, `saveInto(out, offset = 0)`, `loadFrom(src, offset = 0)`: a
  versioned Int32Array image, header `0x46420800 | capacity` followed by
  `ceil(capacity / 32)` LSB-first data words. `saveInto` returns
  `offset + imageLength`, so saves chain through one arena. `loadFrom` validates
  the whole image (tag and version, capacity 1..1024, length, no bit at or
  above the image capacity, every set bit below the receiver's capacity) before
  any write, then rebuilds the summaries and the count (a stored count is never
  trusted). A differing capacity loads when every set bit fits, else
  RangeError. The array must be a genuine Int32Array, subclasses included,
  checked through the intrinsic %TypedArray% tag and length getters captured at
  module init (a re-prototyped view, an Array or a Proxy throws TypeError; the
  length is read once). Both are zero-allocation (T6-gated).
- `serialize()` and static `FastBit1024.deserialize(src, offset = 0)` (COLD,
  allocate): a fresh image / a new set whose capacity is the image's. JSON:
  `Array.from(s.serialize())` and `FastBit1024.deserialize(new Int32Array(arr))`.
- `copy(other)`, `equals(other)` (zero-allocation) and COLD `clone()`. `copy`
  accepts a differing capacity only when every set bit of `other` fits (else
  RangeError, nothing written); `equals` is exact across capacities.
- `intersectionSize`, `unionSize`, `differenceSize` (RoaringSet's names;
  `hasAny` is RoaringSet's `intersects`, no alias). Exact across capacities,
  unlike RoaringSet's RangeError on a universe mismatch. Zero-allocation.
- `prevSetBit(from)`: the highest set bit `<= from` (inclusive), domain
  `-1..capacity-1`; the mirror of `nextSetBit` and of `FastBit32#prevSetBit`.
  Reverse walk: `for (let b = s.prevSetBit(s.capacity - 1); b !== -1; b =
  s.prevSetBit(b - 1))`. Loop-free, zero-allocation.
- `addRange(lo, hi)`, `removeRange(lo, hi)`: HALF-OPEN `[lo, hi)`, `0 <= lo <=
  hi <= capacity`; RangeError before any write; `lo === hi` is a no-op;
  return `this`; O(words touched), zero-allocation. `FastBit32.countRange` and
  `FastBit32.rangeMask` stay INCLUSIVE `[start, end]`; the d.ts, README and
  llms.txt say so beside each.
- Shared memory: a SharedArrayBuffer-backed Int32Array is accepted by
  `loadFrom` / `deserialize`. Under a concurrent writer I1-I4 hold (no bit at
  or above the capacity is ever stored) and the content is unspecified.
- Gates (test/torture; all DETERMINISTIC). G1: T3 hostile-input rows for the
  image methods and the brand (every re-prototyped view type, forgery, Proxy,
  lying `_active`, detached buffers) plus a SharedArrayBuffer worker row that
  tears the image while `loadFrom` / `deserialize` run (I1-I4 checked after
  every accepted call; count-based coverage floors, a break is never retried);
  T0 image laws; T6 zero-allocation lanes for saveInto / loadFrom / copy /
  equals, a scavenge lane, must-fail lanes for serialize / deserialize / clone
  and a pointer-compressed d8 loadFrom lane (SKIP without d8); T7 retention;
  mutant controls built from line-for-line copies of the bodies, one flag per
  mutation. G2: torture gates for FastBit1024 prevSetBit /
  intersectionSize / unionSize / differenceSize: T0 laws, T3 rows, T6
  counts+prev lane 0.000 B/op, T7 churn, 2 controls. Ranges: torture gates for
  FastBit1024 addRange / removeRange: a T5 differential range fuzz (1 in 32
  steps; return value, I1-I4 and size after every range op; five fail-closed
  coverage floors), two T6 zero-allocation lanes (empty and full base,
  verified-optimized, < 0.1 B/op), controls fb1024-range-inclusive /
  fb1024-remove-keeps-active (T5); the faithful fb1024Img copy also re-runs T5.
- Tests: test/FastBit1024Image.test.mjs (independent bit-by-bit image oracle),
  test/FastBit1024Counts.test.mjs (prevSetBit and the three counts),
  test/FastBit1024Ranges.test.mjs (range oracle; a word ledger that proves
  O(words touched)), test/FastBit1024Parity160.test.mjs (every 1.5.0 member's
  Function#toString except hasAll / hasAny, and the bytes before the FastBit1024
  marker, equal the 1.5.0 build cd49e4d), and test/FastBit1024QA160.test.mjs
  (16 qa boundary cases: capacity 1 / 1024, bound order and wrap points,
  exact-fit offsets, shared memory, another realm, the documented recipes
  run from the docs), and test/BundleShake.test.mjs (bundle content: an
  `export { FastBit32 }` bundle carries no FastBit1024 code). `npm test` 822
  tests in 107 suites, 822 pass, 0 fail; `npm run test:types` exit 0;
  `npm run torture` exit 0 with 34 / 34 T6 lanes verified TurboFan;
  `npm run torture:controls` exit 0 (43 controls and the unknown-name probe)
  (DETERMINISTIC; release runs on the 1.6.0 tree, 2026-11-05, Node v26.8.2).
  `npm run test:perf` and `gate:release` run before publish
  (`prepublishOnly`); no timing figure is claimed for any of the above.

### Changed

- FastBit1024 `hasAll` / `hasAny` check a private-name brand (a private field
  stamped by the constructor) instead of `instanceof`: a forgery
  (`Object.create(FastBit1024.prototype)`) or a Proxy now throws TypeError (it
  had "no defined answer"). Subclass instances still pass, and a primitive
  keeps its 1.5.0 TypeError message. `copy`, `equals` and the three counts
  use the same brand.
- The class comment and d.ts sentence on which ops are loop-free now lists the
  1.6.0 members (copy / equals / the three counts: O(non-empty words);
  saveInto / loadFrom: O(image words); addRange / removeRange: O(words
  touched)).
- FastBit1024's two intrinsic getter captures (the %TypedArray%.prototype
  `length` and @@toStringTag getters) are `/* @__PURE__ */` IIFEs, still run
  once at module init: a bundle that never uses FastBit1024 drops them. An
  `export { FastBit32 }` bundle is 1059 B min+gz again (1134 B before the
  fix; REPORTED: esbuild 0.28.2 --bundle --format=esm --minify | gzip -9, one
  run, 2026-11-05).
- Bundle sizes (REPORTED: esbuild 0.28.2 --bundle --format=esm --minify |
  gzip -9, one run, 2026-11-05, the 1.6.0 tree): whole module 2254 -> 3511 B;
  `{ FastBit32 }` 1059 -> 1059 B; `{ FastBit1024 }` 1006 -> 2350 B; every
  export except FastBit1024, VERSION included, 1485 -> 1486 B.

### Changed (test harness only; no library change)

- T6 B/op lanes measure verified-optimized (TurboFan) code: `measureBop` forces
  the op, the baseline and the registered callees (every method, getter and
  static of FastBit32, FastBit1024, BitMapper and the look-alike classes, plus
  the shared call-site helpers) with the synchronous
  `%OptimizeFunctionOnNextCall`, and checks `%GetOptimizationStatus` before and
  after each window. An unverified lane fails closed with the reason. Not
  tracked: module-scope helpers such as `fb1024Pop` and the window runner. The
  trigger was T6 going red under host load on a callee that had not been
  optimized yet. `npm run torture` and `npm run torture:controls` need
  `--allow-natives-syntax` (the scripts carry it; torture guard 6 refuses to
  run T6 without it). New controls `bop-unoptimized` and
  `bop-unoptimized-callee`.

- Torture T3 shared-memory row: the race controls can no longer pass by
  missing the race. Window-coverage floors (counts, no clock): deserialize
  must hit the header re-read window >= 64 times and loadFrom at capacity
  500 the tail-word window >= 8 times; chunks repeat only while a floor is
  unmet (at most 64), a break is never retried, and an unmet floor fails
  closed with its own reason. The must-fail controls `fb1024-deser-norange`
  and `fb1024-img-nomask`, and every cheap T3 control, carry an `expect`
  pattern for their own failure reason; T9 now honors `expect`. New
  controls `fb1024-deser-snapshot`, `fb1024-load-snapshot` (each trips
  only its coverage floor) and `t9-expect-swap`. `torture:controls` takes
  control names (`[name ...]` runs only those; an unknown name exits 2).

- Witness: gateFlat fails closed on an empty or one-cell row and on a
  non-finite metric or NOISE (an empty row used to pass as NaN / -Infinity).
  The Witness.test.mjs todo is now a real test, and
  test/WitnessFailClosedQA.test.mjs pins every clause (10 cases).
- Witness: PRESSURE density rows (real ops, the foilLut16 / foilKernighan
  foils, the SEP margin and the PRESSURE NOISE) are judged over d1..d31. The
  d0 and d32 corpora repeat one word, which the M4 Pro runs cheaper under the
  PRESSURE stream (select ~0.2-0.35 ns); that failed the full witness at
  PRESSURE select (density) 5.2-6.2 N. d0/d32 print as INFO and keep the
  negative-cell check; a malformed, misaligned or under-2-density subset
  fails closed. New INFO control row: select d16 over 1 / 2 / 2048 distinct
  words. HOT and the position sweeps are unchanged.
- Tests: test/WitnessSubsetQA.test.mjs (28 cases) drives run() with a fake
  run-one and pins the d1..d31 routing for real ops, foils, SEP, NOISE and the
  control row, kwords validation, and HOT / position / ctlRead keeping every
  cell.
- Witness: the witness.mjs entry guard compares realpaths on both sides. The
  old guard skipped run() when the driver was started through a symlink or a
  realpath-changing path (macOS /tmp, tmpdir()) and exited 0 -- a fail-open
  gate; realpath on argv[1] alone fails open the same way under
  --preserve-symlinks-main. Two symlink probes in WitnessSubsetQA (a file
  link, and a dir link under --preserve-symlinks-main) pin it.
- Witness: a HOST-only failure exits 2. Exit 2 is used only when every
  failure is a lane NOISE cap failure (noise/floor > NOISE_FLOOR_MAX), with
  "HOST: re-run on a quiet host"; any other finding exits 1 (a NOISE that
  measured nothing, a malformed spawn row, a malformed PRESSURE subset). The
  load advisory reads "(advisory, not a gate)"; its busy-host note fires
  above load 5 (was 2).
- Witness: a malformed PRESSURE density subset is a finding (FAIL line,
  exit 1) even when the lane also failed its NOISE cap. It used to be
  relabelled HOST (the run still exited 1). One intentional golden delta.
- Witness: slope confirm. A real iterator that fails slopeVerdict on one
  process is re-spawned twice and judged once on the cellwise median of 3
  (odd count, no loop). Skipped under WITNESS_CALIBRATE and when NOISE HOT
  failed; the one-process verdict prints as a CONFIRM note. New control
  `CTRL confirm-slope` (foilIterStep judged as a real iterator must stay
  non-linear, else "no teeth"). Cost: +2 spawns per run for the CTRL
  (fake-driver count, 20/20 scenario x mode pairs); each confirm trigger
  adds 2 more.
- Witness: a flat-row confirm (cellwise median of 3) was tried and rejected;
  49/60 med3 spreads were <= 0.132 ns, so the pre-fixed rule failed. Flat
  rows stay single-process.
- Tests: test/WitnessConfirm.test.mjs replays the gate functions against
  test/fixtures/witness-gates-golden.json (cut from efbb377), and covers
  cellMedian, the confirm with a stub respawn, the advisory and hostFails.
- Tests: test/WitnessStabilityQA.test.mjs drives run() with a fake run-one
  (FAST, serial, per-spawn counter): a 1st-spawn slope outlier exits 0, a
  step on every spawn exits 1, a 1st-spawn select outlier exits 1, a NOISE
  failure alone exits 2, a NOISE failure plus a finding exits 1.
- Tests: test/WitnessSubsetQA.test.mjs now runs serially and pins the
  malformed-subset behaviour (fails 1, hostSuppressed 1).
- Release gate (170481d): `npm run gate:release` (test/witness-release.mjs)
  runs witness:fast K = 5 times, serially, each round a separate process,
  and votes per row: a strict majority (3 of 5) of FAIL is a FINDING, a
  majority of ok passes, anything else is INCONCLUSIVE. Rounds are classed
  HOST / valid / HARNESS. One witness:fast run is a STATISTICAL gate and
  false-failed 14 of 58 fast rounds (REPORTED: pooled earlier local single
  runs on the builds before 170481d; not re-measured this cycle), so
  `npm run verify` no longer runs `witness:fast`: it keeps only the
  DETERMINISTIC gates (npm test, test:types, torture, torture:controls,
  test:perf). The gate exits 0 on a pass, 1 on a finding or a harness failure
  and 2 when inconclusive; a non-zero exit stops `prepublishOnly`, which is
  now `npm run verify && node test/witness-release.mjs --if-stale && npm run
  bundle-check` (it was `npm run verify && npm run bundle-check`; verify
  ended with `witness:fast` at 1.5.0). `--if-stale` skips the gate only on
  an exact stamp match (.gate-release.json, gitignored, written on exit 0
  only).
- Release gate (22693ef): `--keep <dir>` saves the evidence of a run. <dir>
  must not exist and its parent must; after each round, before it is parsed,
  round-N.stdout.txt and round-N.json are written with flag `wx`, and
  decision.json is written at the end. Any write error is a HARNESS failure
  (exit 1). `--keep` with `--if-stale` exits 1 (a skipped gate keeps
  nothing). Without `--keep` the log is unchanged.
- Release gate (36d6b73): the `FLAT select (density)` and `FLAT select
  (position)` rows are now REPORTED, not gated. flat-sel H (2026-10-21; one run, local)
  found 30 of 60 select processes reading a spread > 0.132 ns with no code
  change.
  The rows are still required in every round (a missing one is HARNESS);
  their FAIL / ok counts print as `REPORTED` lines and are kept in
  decision.json `reported`. They never become a FINDING or an INCONCLUSIVE,
  so a select flatness regression no longer blocks a release; witness.mjs
  still prints and fails select per run.
- Witness: run-one slot mode (FastBit1024 pool rows), lane HOT only, runs
  `ceil(12 / P)` unrecorded warm-up passes before pass 0 (12 cells; P = number
  of params; same reshape / fill / best-of path; PRESSURE lane and the scalar /
  slope modes have none). The first cells of a fresh process read cold
  (flat-cp probe). Pinned by test/WitnessWarmup.test.mjs (27e4ac0).
  STATISTICAL tier, one run, local, quiet host (load1 1.06 -> 1.15, baseline
  2.21), Node v26.8.2, 2026-11-04, 480 processes: acceptance arm H (no
  warm-up) vs arm N (warm-up), K10 count (processes whose flat spread exceeds
  0.132 ns AND whose fitted step sits at cell 10) H 18 vs N 1, Fisher
  p 2.836e-5, verdict PASS (rows fb1024.nextClearBit and fb1024.highest). A
  following `gate:release` on that tree (one run, same host, --strict): exit
  0, 5 rounds valid, 0 HOST, 0 demoted, findings none; REPORTED FLAT select
  (density) FAIL 2 / ok 3, FLAT select (position) FAIL 0 / ok 5. Single runs;
  not a guarantee for other hosts.
- Tests: 8 new cases (test/WitnessProgramQA.test.mjs) pin the warm-up count
  at P 5, 11, 12 and 13, and pin it for foilWordScan. The release test count
  and gate results are under Added.

### Fixed (docs)

- llms.txt (FB-14): three lines (11, 252, 408) sent users who need more than
  32 bits to `@zakkster/lite-bits`, a package that does not exist. They now
  name `@zakkster/lite-o1` `BitSet` (fixed capacity, an integer in
  [1, 2^25] bits) and say it has no clear-bit search (no firstClear /
  nextClear), so it does not replace FastBit1024 for pool allocation.

## [1.5.0] - 2026-10-11

### Added

S5 (ROADMAP S5, settle calls a-d). Additions only: `FastBit32.js` is +54/-0
and 154832 golden vectors are identical to 1.4.0.

- `FastBit32#select(k)`: the k-th set bit (0-based, ascending), the inverse of
  `rank`. -1 for every int32 `k` outside `0..count()-1` and on an empty word.
  Non-int32 input is read as `k | 0` (pinned until S6). O(1), branchless
  5-step popcount descent.
- `FastBit32.nextSubset(sub, mask)`: `(sub - 1) & mask` as a signed int32.
  From `mask` down it yields exactly 2^count(mask) submasks, 0 last, bit 31
  included. `nextSubset(0, mask)` wraps to `mask | 0` (not a sentinel).
- `FastBit32.nextCombination(v)`: next word with the same popcount, strictly
  greater as uint32 (Gosper's hack, no division), as a signed int32. Ends at 0
  after the top-k-bits word; `f(0) === 0` and `f(-1) === 0`; never -1 (-1 is
  the k = 32 combination). Walks C(32, k) words from `rangeMask(0, k - 1)`.
- Typings for all three in `FastBit32.d.ts`; README and llms.txt recipes.
- Rejected on the record: `FastBit1024#select` (settle a), `reverse`, `rotl`,
  `rotr` (ledger; reopen when a consumer appears).
- Bundle (esbuild 0.28.2 --bundle --format=esm --minify | gzip -9), before ->
  now: whole module 2072 -> 2254 B; `{ FastBit32 }` 879 -> 1059 B;
  `{ FastBit1024 }` 1006 -> 1006 B; every export except FastBit1024, VERSION
  included, 1302 -> 1485 B.
- Witness HOT (two fast runs, node v26.8.2, Apple M4 Pro, load ~4-5, net
  ns/op, flat across density and position): `select` ~3.25-3.35 ns (ratio
  <= 1.02), `nextSubset` ~0.10-0.21 ns (<= 1.17), `nextCombination`
  ~0.35-0.43 ns (<= 1.16). `select` is an order of magnitude more than the
  other constant ops (~3.3 ns vs ~0.1-0.4 ns; a 5-step dependent descent) and
  still flat.
- 0 B/op on Node, all 6 key-matrix lanes (T6 S5 lane, gated < 0.1 B/op; the
  bop-box control goes red at ~16 B/op). On a pointer-compressed engine
  (31-bit Smi) a static's result outside [-2^30, 2^30) boxes (12 B) when
  returned through a non-inlined call (d8, --no-turbo-inlining, 2M calls,
  1 MB semi-space: 23 scavenges each for nextSubset(0, 0x7FFFFFFF) and
  nextCombination(0x40000000), ~12 B/call; 0 for a 0x3FFFFFFF result; 0 when
  the call is inlined); browser measurement in S7 (FB-12). `select` returns
  only -1..31: unaffected.
- Gates: T0 inverse laws, oracle k = -1..33 and static walks; T2 rows per build
  form; T5 fuzz subjects; T6 S5 lane; T7 soak; 3 witness HOT rows (the NOISE
  median is now over 44 rows); 4 T9 controls (select-nosentinel,
  select-descent-off, nextsubset-nomask, nextcomb-nosentinel);
  `test/S5Members.test.mjs` (14 tests in 4 suites, independent reference);
  Pinned S5 (7 tests); `test/S5QA.test.mjs` (40 tests in 7 suites: int32 k
  edges, mask = -1 structure, an independent colex oracle for every k, the
  doc recipes run from the doc text, settle (a), and a parity gate against
  the 1.4.0 source via `git show`). `npm test`: 345 tests, 344 pass, 1 todo
  (the existing Witness gateFlat finding).

## [1.4.0] - 2026-10-11

### Added

S4b (ROADMAP S4b, SC-5 settled A, RESEARCH 13). Additions only: every existing
`FastBit32.js` body (FastBit32, BitMapper, the free iterators) is byte-identical;
the header comment gains one surface paragraph.

- `FastBit1024`, a named export of `FastBit32.js`: a fixed 32 x 32 two-level
  bitmap (`Int32Array(32)` + `_active`/`_full` word summaries + exact count),
  capacity an integer 1..1024 (`undefined` -> 1024). No import or runtime
  coupling to `FastBit32`; `sideEffects: false` is unchanged.
- Surface: `add/remove/toggle/has(bit)`, `acquire()` (the LOWEST free slot, -1
  when full), `release(slot)`, `size`, `capacity`, `isEmpty()`, `isFull()`,
  `lowest()`, `highest()`, `nextClearBit()`, `nextSetBit(from)` (from
  0..capacity), `hasAll(other)`/`hasAny(other)` (another FastBit1024; capacities
  may differ, the answer is exact), `forEach(cb)`, `clear()`.
- Fails closed on every index, `has` included: `RangeError` unless the index is
  an integer `0 <= i < capacity`; Symbol, BigInt and null-prototype objects throw
  `TypeError` from `&`. `release` of a free slot throws `RangeError`.
  `hasAll`/`hasAny` throw `TypeError` on anything but a FastBit1024 (null, `{}`,
  a FastBit32). A rejected call writes nothing (the argument's own conversion
  still runs once, before the throw). FastBit32's input law is unchanged.
- State lives in underscore fields (`_cap`, `_n`, `_active`, `_full`, `_data`):
  internal; writing them voids invariants I1-I4. `forEach` reads each word once
  (a snapshot); to mutate during a walk, use the `nextSetBit` cursor.
- Measured (node v26.8.2, Apple M4 Pro, full witness, load average 3.43 -> 3.65,
  net ns/op, min-max over the word 0..31 holding the free or set slot). HOT,
  gated, every row flat: `acquire` + `release` pair 2.96-3.16, `nextClearBit`
  0.48-0.54, `lowest` 0.34-0.37, `highest` 0.40-0.47, `has` 0.91-0.98 (unchecked
  read 0.17: the fail-closed check costs ~0.78 ns; 0.72-0.90 over 9 runs).
  PRESSURE is printed as info only, not gated: `acquire` 2.67-2.85, `has`
  0.84-1.37 (8.26 N). The same spread appears with every cell on one word, so it
  is the lane, not the data (RESEARCH 13).
  The draft's pair cost 5.4 ns: the `clz32(x) >>> 5` zero test took it to
  ~4.9 ns (still calling `nextClearBit()`), inlining the scan into `acquire`
  to 3.0-3.2 ns (an `Int32Array` free stack with no checks: 2.2-2.3 ns).
- Bundle (an `export { ... }` entry through esbuild 0.28.2 --bundle --format=esm
  --minify | gzip -9): whole module 2072 B (1302 B at 1.3.0); FastBit32 alone
  879 B; FastBit1024 alone 1006 B; every export except FastBit1024 1302 B.
- Gates: T0 invariants I1-I4 after every op + laws, with pre-fill to capacity;
  T1 capacities 1, 31, 32, 33, 1023, 1024 (empty, full pool, drained pool,
  fill-1024/free-{1023, 31, 0}); T2 nine word values in each of the 32 words
  (-1 and -2^31 included); T3 the bad-input matrix on every index method,
  `release`, the ctor and `hasAll`/`hasAny` (exact error class per row); T5 the
  ported oracle fuzz (3000 trials, pre-fill, keys from a second stream) with
  counted, gated near-full coverage (floors: fullBig >= 50, acqHigh >= 10000,
  fullHigh >= 1000, rel31 >= 1000, clearBig >= 20; T0: acqHigh >=
  100, clearBig >= 3; e.g. one verify run: 1071 acquires returning -1 at cap >=
  128, 207965 acquires in words >= 16, 18571 checkpoints with a full oracle
  word >= 16, 27340 releases of bit 31, 861 clears at cap >= 512 with a high word
  set; T0: 16 such clears); T6 0.000 B/op on both pool shapes; a
  perf-gate acquire+release scenario (0 scavenges at N and 8N); five witness
  rows (HOT gated, PRESSURE info), one instance per process, plus the slot foil
  `foilWordScan` gated red under the lane config and both acquire/has
  estimator configs (165-221 N); T9 controls `fb1024-sparse` (first EMPTY word;
  red on T1, T5), `fb1024-nofull` (no `_full` summary; red on T0, T5),
  `fb1024-clear-low16` (clear() zeroes words 0-15 only; red on T0, T5) and
  `fb1024-acq-highword` (second-lowest clear bit in high words; red on T0, T5).
- `test/S4bQA.test.mjs` (21 cases, an independent model): every capacity
  1..1024, all 1024 single bits and all 1024 single holes (bit 31 and word 31
  included), the full bad-input matrix with byte-identical state,
  throw-before-write in the ctor, the second-copy brand, and the README /
  llms.txt / d.ts examples executed from the doc text. 14 scratch mutants, all
  red.
- d.ts, llms.txt and README document the class and the two input laws, and
  name the `instanceof` brand's limit (a prototype forgery passes it).

### Fixed

- README and llms.txt package claims corrected: "One class", "single-class",
  "Zero branches" and "< 1KB" are replaced by the two classes, branchless
  FastBit32 bit/mask ops, and the measured bundle sizes.

## [1.3.0] - 2026-10-11

Two sessions in one release (1.2.2 was never published). S3 is internal and
output-identical (SC-1 settled B: decisions/0001-clz32-idiom.md). S4 adds the
Tier-1 API (### Added). S3 changes no API; for every `.value` the API can produce (any int32 or uint32), every
changed function returns exactly what 1.2.1 returns
(test/S3Parity.test.mjs: 0 mismatches over the key matrix, the T5 corpus and
1e6 seeded words, signed and unsigned representations; an exhaustive scratch run
over all 2^32 words for the four scans: 0 mismatches, 487.0 s on 10 workers). A `.value` written directly
with a non-integer or out-of-range number (NaN, 0.5, 2**32) is outside that
contract and may answer differently (e.g. `nextClearBit` on NaN: 0 -> -1).

### Added

S4 (ROADMAP S4, RESEARCH 4 Tier 1). Additions only: relative to S3, every existing
`FastBit32.js` body is byte-identical (`countRange` included, SC-3).

- `nextSetBit(from)` (domain 0..32, 32 -> -1) and `prevSetBit(from)` (domain
  -1..31, -1 -> -1): branchless O(1) cursors. Closure-free iteration
  `for (b = m.nextSetBit(0); b !== -1; b = m.nextSetBit(b + 1))` is 0 B/op -- the
  answer to FB-11 (a capturing `forEach` callback allocates per call).
- `rank(bit)` (domain 0..31): set bits strictly below `bit`, O(1) SWAR.
- `equals(other)`, `equalsValue(x)`: signedness-agnostic `(a ^ b) === 0`.
  `equalsValue(undefined|null|NaN)` behaves like 0 (FB-02 class, pinned; S6).
- `set(x)` (`value = x | 0`, signed int32) and `copy(other)`: one store, the
  0 B/op alternative to `clone()`.
- `isSubsetOf(mask)`: `(value & ~mask) === 0`, the dual of `hasAll`.
- `static FastBit32.rangeMask(start, end)`: cold and validated; throws
  `RangeError` unless both are integers with `0 <= start <= end <= 31`; returns
  the `countRange` bit pattern as a signed int32. `countRange` itself is
  unchanged (T0 law: `countMasked(rangeMask(s, e)) === countRange(s, e)`).
- `BitMapper.bit(name)` (`1 << get(name)`, signed; throws on unknown) and the
  `BitMapper.size` getter.
- Raw-index ops (`nextSetBit`, `prevSetBit`, `rank`) are not validated: the
  out-of-domain answers are pinned in test/Pinned.test.mjs until S6 (SC-3).
- d.ts: every new member with its domain; `clone()` and a closure-capturing
  `forEach` are marked as allocating.
- Gates: T0 laws (cursor == forEach, prevSetBit descending, rank(lowest()) === 0,
  isSubsetOf/hasAll duality, equals/xor, rangeMask/countRange), T2 rows over the
  key matrix x 5 build forms, T5 fuzz subjects (both representations), a T6
  0 B/op lane over all 6 key-matrix lanes, a perf-gate cursor scenario (measured
  0 scavenges at N and 8N; the gate allows <= 2), six flat witness rows
  (nextSetBit, prevSetBit, rank, equals, equalsValue, isSubsetOf; set/copy and
  BitMapper.bit/size are covered by the T6 lane at 0.000 B/op), and the T9 control
  `nextset-nowrap` (no `(from - 32) >> 31` term; red on T0 and T5).
- Tests: test/S3Parity.test.mjs (4) and test/S4Boundary.test.mjs (60, checked
  against a per-bit `Math.floor(u / 2**k) % 2` oracle; 12 scratch mutants all
  red). node:test 128 -> 249 (248 pass, 1 todo: Witness.test.mjs empty-row
  gateFlat, deferred to the witness backlog); perf gate 19 -> 20.

### Changed

- One bit-index idiom: every `Math.clz32(x) ^ 31` is now `31 - Math.clz32(x)`
  (11 sites); the file header states the rule.
- `lowest`, `highest`, `nextClearBit`, `highestClearBit` are branchless: the
  four `=== 0` guards are gone (`31 - clz32(0)` is the `-1` sentinel).

### Fixed

- `highestClearBit` slow path removed: the 1.2.1 body's `~this.value >>> 0`
  made a HeapNumber on every bit-31-clear word (~32 B/op, 26.9-64.4 ns in the
  S2a witness). Now 0 B/op and constant time; the T6, perf-gate and witness
  expected-red rows for it are normal gated rows.
- FB-09: dropped the dead `>>> 0` in `forEachMaskPair` / `forEachMaskDiff` /
  `forEachMaskUnion` (it only manufactured a double for words >= 2^31).

## [1.2.1] - 2026-10-06

Two sessions fold in here: S0 (harness only -- node:test
port, torture tiers, perf gate, hygiene) and S1 (the FB-01 fix). The only
runtime change is the one-line `hasAll` fix below; every other `FastBit32.js`
function body is byte-identical to 1.2.0 (parity-checked line-by-line against the
S0 baseline), and the only addition is `export const VERSION`.

### Added

- `export const VERSION = '1.2.0'` -- the third version site, synced with
  `package.json` and the llms.txt stamp.
- node:test suites (`node:test` + `node:assert/strict`), split by area:
  `test/FastBit32.test.mjs` (33), `test/BitMapper.test.mjs` (7),
  `test/Iterators.test.mjs` (8), plus `test/Pinned.test.mjs` and
  `test/Hygiene.test.mjs`.
- `test/torture.mjs` + `test/torture/*`: ten tiers (T0 laws, T1 degenerate,
  T2 representation matrix, T3 adversarial, T4 BitMapper abuse, T5 differential
  fuzz, T6 zero-alloc budget + B/op, T7 soak/retention, T8 cross-package,
  T9 controls) over a seeded xorshift32 harness and a lib-free oracle.
- `test/perf/PerfGate.test.mjs`: lite-perf-gate `zgcSuite` scenarios per hot-op
  group plus a `mustFail` capturing-closure teeth-check.
- `test/types/` type-level smoke (`tsc`), covering every export incl. `VERSION`.
- `CHANGELOG.md`, `LICENSE` (MIT (c) 2026 Zahary Shinikchiev), and
  `engines: { node: ">=18" }`.
- devDependencies: `@zakkster/lite-gc-profiler`, `@zakkster/lite-leak`,
  `@zakkster/lite-perf-gate`, `@zakkster/lite-signal` (a required static peer of
  lite-leak, `>=1.5.0-beta.3 <2`), `esbuild`, `typescript`.

### Changed

- Test runner moved from vitest to node:test; `vitest` removed from
  devDependencies. Scripts mirror the suite blueprint (`test`, `test:types`,
  `torture`, `torture:controls`, `test:perf`, `bundle-check`, `verify`,
  `prepublishOnly`).
- ASCII sweep of `FastBit32.js`, `FastBit32.d.ts` and `llms.txt` (comments only):
  em dash -> `--`, box-drawing runs -> `--`, `->`, `==`, `-`, the warning
  emoji -> `WARNING:`. No wording changed.
- `bundle-check` writes to a gitignored `.bundle-check/` path (not the package
  root) and uses the pinned `esbuild` devDep rather than a network `npx` fetch.
- Node floor: the shipped library keeps `engines >=18`; the torture harness
  needs Node 20+ because `@zakkster/lite-leak` declares `engines.node >=20` (its
  stated requirement, not a measurement here).

### Fixed

- FB-01 (S1): `hasAll(mask)` returned `false` whenever `mask` carried bit 31 in
  unsigned form. The 1.2.0 body `(value & mask) === mask` compared a signed int32
  to an unsigned double, so `new FastBit32().add(31).hasAll(0x80000000)` and even
  `new FastBit32(-1).hasAll(0xFFFFFFFF)` were `false`, and any mapped mask from
  `BitMapper.getMask` (which always returns `>>> 0`) that included the 32nd flag
  never matched. Fixed to `(~this.value & mask) === 0` -- same op count, 0 B/op
  (perf gate + T6 unchanged), and signedness-agnostic: `mask` and `mask >>> 0`
  answer identically, so `0x80000000`, `0xFFFFFFFF` and a bit-31 `getMask` now
  match correctly. hasAll now follows V8's ToInt32 coercion like every other mask
  op. Proven over the T0/T1/T2/T3/T5/T8 torture tiers against the lib-free oracle
  (0 mismatches; an instrumented QA run counted 601,352 hasAll comparisons --
  no gate prints this count); the `hasall-old` control reinstalls the 1.2.0
  body and fails every one of those tiers (revert-checked).
  - **BEHAVIOUR CHANGE (fail-open, FB-02 class):** ToInt32 consistency also means
    a mask that coerces to 0 -- `undefined`, `NaN`, `null`, `2**32` -- now returns
    `true` on EVERY instance, including an empty one
    (`new FastBit32().hasAll(undefined) === true`). 1.2.0 returned `false` for
    these on every instance, by the same signed-compare accident. This is a
    false -> true change in the FB-02 "null is zero" class, not a guarantee: a
    signature that is `undefined` matches every entity. It is pinned in
    `test/Pinned.test.mjs` and fails closed in S6 (SC-3). The body is left
    ToInt32-consistent on purpose; the cold-path validation is an S6 door.
- FB-07: the iterator tests imported the 7 free functions from
  `../FastBit32.d.ts` (a types file with no runtime bodies), so all seven failed
  with `TypeError: forEachArray is not a function`. They now import from
  `../FastBit32.js` and pass.

### Notes for dependents

- **lite-ecs** (`World.js:30`) builds system signatures as `(1 << idx) >>> 0` and
  matches entities with `entity.mask.hasAll(sys.signature)`. Before 1.2.1 a system
  requiring component 31 silently never ran (FB-01). It now matches correctly;
  bump the `@zakkster/lite-fastbit32` floor to `^1.2.1`. lite-ecs is not edited
  from this session.
- **Keep signatures defined.** Because of the fail-open change above,
  `hasAll(undefined)` is now `true` (a signature that is `undefined`/`NaN`/`null`
  matches every entity), where 1.2.0 returned `false`. Build masks through
  `BitMapper.getMask`, which throws on an unknown name; a raw `undefined` field
  read does not throw and will silently match. Fails closed in S6 (SC-3).

### Known / pinned (unchanged behaviour, flips in a later session)

- FB-02..FB-06 (pinned): null/undefined map to bit 0; `fromArray` coerces
  non-integers and holes; `serialize` is representation-unstable; `deserialize`
  and the constructor accept garbage; `countRange` has no domain; `BitMapper`
  accepts duplicates and yields `undefined` names. Each is pinned to its literal
  today-answer in `test/Pinned.test.mjs` so a later session changes it on purpose.
  - FB-02 extension (new in 1.2.1): `hasAll(undefined|NaN|null|2**32)` is `true`
    on any instance (ToInt32 -> 0), where 1.2.0 returned `false` on a set
    instance. Same "null is zero" fail-open class; pinned on an empty instance in
    `test/Pinned.test.mjs`, fails closed in S6 (SC-3).

### Measured (S0 baseline, Node 26.8.2, both --min/--max-semi-space-size=4)

All scavenge counts are reproducible only with BOTH semi-space pins (fresh new
space scavenges ~2x more than grown new space); the perf gate asserts both pins
and fails closed if absent, and the torture B/op lanes discard any window that
scavenged (read after an awaited settle). Every comparison is NaN-fails-closed.

- node:test: 128 cases -- 128 pass, 0 fail, 0 `todo` (the three FB-01 cases are
  now hard assertions, plus a pinned fail-open case, all fixed/pinned in S1;
  QA's test/S1HasAllEdges.test.mjs adds 8 hasAll edge cases, 5 of which fail on
  the 1.2.0 body).
  (Includes QA's
  test/Boundary.test.mjs and test/TortureGuards.test.mjs; the semi-space pin
  bypass cases -- repeated last-occurrence and underscore spelling -- the
  --minor-ms / --minor_ms young-GC mode cases, and the young-GC detector
  self-validation case (a stubbed PerformanceObserver must exit 1) are hard
  assertions, not todo.)
- T6 steady-state B/op (K=65536/window, min over windows 1..7, empty-loop
  baseline subtracted, scavenged windows discarded). Signed key-matrix lanes are
  built THROUGH A MUTATOR (`new FB(0).union(int32)`) so the stored word is a real
  signed int32 (-1, -2^31), asserted `=== LANE_INT32` BOTH before and after
  measuring; the composite hot surface
  (count/lowest/highest/nextClearBit/has/hasAll/hasAny/hasNone/countMasked/
  countRange + a WORD-PRESERVING toggle/toggle pair) reads 0.000 B/op on every
  signed lane. The unsigned double lanes (`0xFFFFFFFF`, `2**31`) are READ-ONLY
  (a mutator would coerce them to int32), read ~0.000, and their value is
  re-checked unchanged. EVERY lane (signed and unsigned) is gated < 0.1 B/op
  (clean lanes read within +/-0.02; the threshold does not change under any
  control). The shared megamorphic call site (sharedHasAll + sharedForEach, at
  least 5 receiver shapes) is measured at 0.000, gated < 0.1.
- T6 highestClearBit lane: 0.000 B/op on the bit-31-SET lanes (`-1`, `-2^31`,
  gated < 0.1); ~32 B/op on the bit-31-CLEAR lanes (`0`, `1<<30`), registered
  EXPECTED-RED (see below).
- T6 budget lane: the GATE is a manual GcProfiler over the 200k-op mix,
  `checkNoGc(summary, {maxMajor:0, maxPauseMs:4})` after an awaited settle ->
  verdict `pass`, major 0, maxMs ~0. measureOps' own `bytesPerOp` is printed as
  a DIAGNOSTIC only and may be null (it read null in ~half of the sampled runs);
  its verdict is NOT a gate (see Upstream note, pinned by the blind-measureOps
  assertion in `test/torture/t6-alloc.mjs`). The budget-major control fires a
  gc() in the mix -> the manual lane fails.
- T6 forEach-closure scavenge lane: 0 scavenges over 2e6 ops with a module-scope
  callback (the foreach-closure control, the ROADMAP `forEach(b => a += b + i)`
  shape, churns dozens -> fails; gated <= 2).
- T7 soak: post-drain retained heap flat across 4 segments (growth within
  +/- ~100KB; gated < 1024KB). The soak-retain control retains 4096 x ~4KB
  on-heap packed arrays (the gate measured ~12.5MB post-drain growth) -> trips
  this gate with tracker.size() still 0; soak-stash retains tracked instances ->
  trips the size()/drain gate. tracker.size() returns to 0.
- perf-gate scavenges at N=200000 and k*N=1.6M: every gated scenario (single-bit,
  signed mask ops, popcount, scans, forEach with a hoisted callback, and all
  seven free iterators including forEachMappedObject) reads N=0 / 8N=0 (printed
  by a diagnostic test; the gate proves <= 2), old-gen 0, grows delta 0. The
  FB-11 teeth churns N=6 / 8N=52 scavenges (stable across 3 pinned runs).

### Known zero-box hole (pinned RED, NOT gated -- for S6/SC-2)

A genuine HeapNumber box in a shipped 1.2.0 body. S0 changes no code and never
widens a budget; the hole is pinned RED so a later session must close it on
purpose (a green reading FAILS the gate -- an expected-red lane, like T6's
highestClearBit bit-31-clear lanes below):

- `highestClearBit()` boxes on a bit-31-CLEAR word -- `31 - clz32(~value >>> 0)`
  with the operand >= 2^31. Reproduced at V8 DEFAULT tier (the reviewer confirmed
  with %GetOptimizationStatus that the body was not TurboFan and boxed; under
  --no-maglev it read 0). Pinned by TWO expected-red gates: perf-gate
  `test/perf/PerfGate.test.mjs` (scavenges N=1 / 8N=12, stable across 3 pinned
  runs; asserted finite and > 2 with the exact over-budget reason, so a
  fail-closed NaN cannot pass it) and torture T6's highestClearBit lane on the
  bit-31-clear key-matrix lanes (~32 B/op). The companion `nextClearBit()` does
  NOT box (`inv & -inv` keeps it int32).

(The earlier draft's "forEachMappedObject boxes" was a TEST artifact -- a `v | 0`
coercion of string object values built a NaN HeapNumber in the callback; with
numeric values the iterator is 0-alloc and is now gated. No library hole there.)

## [1.2.0]

- New: clear-bit scans -- `nextClearBit()` and `highestClearBit()`. O(1) bit-scan
  on the inverted mask via `Math.clz32`. The object-pool slot-lookup pattern is
  now truly zero-allocation; the prior
  `new FastBit32(~pool.value & 0xFFFFFFFF).lowest()` workaround is retired.
- New: `isFull()` -- companion to `isEmpty()`. Uses `~this.value === 0` for
  correctness across both signed (`-1`) and unsigned (`0xFFFFFFFF`) all-set
  int32 representations.
- New: `countRange(start, end)` -- O(1) popcount within an inclusive bit range.
  Mask is built with `>>>` to sidestep the `1 << 32` wraparound.
- New: debug + init helpers -- `toBinaryString(padded?)`, `toArray()`,
  `fromArray(bits)`. Documented as allocating and kept outside the hot-path
  surface. `toBinaryString` forces unsigned via `>>> 0`; `toArray` inlines the
  `v &= v - 1` loop; `fromArray` replaces the value and writes once.

## [1.1.0]

- New: BitMapper -- human-to-hardware bridge. Maps semantic string names to bit
  indices and masks, with O(1) reverse lookup via `getName(bit)`.
- New: `forEach(callback)` -- O(k) iteration on FastBit32 instances. Visits only
  active bits in ascending order via `v &= v - 1`. Returns `this`.
- New: 7 standalone iteration helpers -- `forEachArray`, `forEachObject`,
  `forEachMapped`, `forEachMappedObject`, `forEachMaskPair`, `forEachMaskDiff`,
  `forEachMaskUnion`. All O(k), connecting masks to arrays, objects, BitMapper
  dictionaries and mask set operations without intermediate allocations.

## [1.0.0]

- Initial release. FastBit32 core: single-bit ops, bulk mask ops, in-place set
  math, O(1) popcount, O(1) bit-scan (lowest/highest), clone,
  serialize/deserialize.
