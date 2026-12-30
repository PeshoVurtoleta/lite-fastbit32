// test/torture/d8-fb64.mjs -- B-S6 (PLAN-fastbit64-B task 7): the T6 FastBit64
// pointer-compressed lane (d8 only). d8 has no heap-usage API: T6 runs this
// with --trace-gc and 1 MB semi-spaces (d8Lane in t6-alloc.mjs) and COUNTS
// `Scavenge` lines between the MARK print()s. On a pointer-compressed engine a
// Smi is 31 bits, so the words lo = 0x40000000 (2^30) and hi = -0x40000001
// (0xBFFFFFFF) are NOT Smis: returned from (or passed to) a non-inlined
// FastBit64 method each one is a 12 B HeapNumber, while the fields were bare
// (`#lo; #hi;`) a store into one boxed even inlined (the B.B3 finding,
// SPEC-fastbit64 A7); since A9's `#lo = 0; #hi = 0;` a store is in place (A10
// gates it). T6 runs this twice: as is (inlined) and under --no-turbo-inlining.
// Three windows, each GATED <= 2 scavenges per 1e6 ops in the inlined run and
// REPORTED in the --no-turbo-inlining run (SPEC-fastbit64 A6 + A8 + A10). Each is
// 1e6 ops after a 2e5-op warm-up, with NO gc() between the warm-up and the window
// (A10: with gc() a post-gc() re-tier transient reads 2 / 2-3).
// az-d8 (PLAN-d8 task 1): the warm-up alone did not make the window TurboFan --
// under host load the concurrent tier-up was not done when the window call
// started and the window measured boxing pre-TurboFan code (16-way load: 22/32
// runs read 3-43 scavenges; .handoff/evidence/az/bopdiag/). So each window's
// cold prologue (arm) runs %PrepareFunctionForOptimization BEFORE the warm-up
// (d8 aborts on a forced call of an unprepared function), the warm-up, then
// %OptimizeFunctionOnNextCall + f(0): a synchronous TurboFan compile on this
// thread that host load cannot delay. f(0) runs no op, so every op count stays
// even and RESULT is unchanged (xor / invert flip back on an even count). Still
// NO gc() (A10). This script needs --allow-natives-syntax (fb64D8Run passes it).
// `STATUS <key> <int>` = %GetOptimizationStatus of the window function, printed
// before MARK begin (<w>-pre) and after MARK end (<w>-post) of each window; after
// the box window two calibration probes (probe-tf: forced TurboFan, probe-interp:
// run once) let the node side decode the bit layout (harness.mjs, LEDGER law 4).
// fb64-d8-verdict.mjs gates them: a window not TurboFan pre AND post gets no
// count verdict, only a named fail-closed line. Script argument `never` (d8
// ... d8-fb64.mjs -- never) = the must-fail mode: %NeverOptimizeFunction on each
// window function instead of the forced compile, so every window line must fire.
// Window "read": read and return the words (lo / hi getters), ask count / highest /
// lowest, save an image (saveInto, a store into an Int32Array, never into a
// FastBit64) and compare the words (equalsWords); NO store into a FastBit64.
// Window "store": setWords(lo, hi) with the words read from memory (an Int32Array:
// constant words fold and would read 0) plus loadFrom of the image.
// Window "mutator": toggle / add / union, one receiver per op, on out-of-Smi words,
// no getter in the loop. Every answer goes into an Int32Array sink. Window "box":
// the positive control of d8-loadfrom.mjs, one HeapNumber per op into a tagged
// slot -- it MUST scavenge, or the counter is blind. RESULT checks the final
// words and every answer against literals.
// Read gate resolution (measured): <= 2 per 1e6 catches a 12 B box on every 2nd read op (5 scavenges), not on every 4th (2):
// floor ~3 B/op (B.B3 review r2 probes, d8 15.7.37, evidence fb64-B3/review-r2/d8-probes.log),
// measured with the old gc(); without it a window may open part-full, <= 1 extra scavenge (nominal).
// WO (1.8.0, PLAN-wo-G2 task 6): the read window also asks
// a.symmetricDifferenceSize(b), b = (HI, LO) from SRC (answer 64, SINK[7]); the
// mutator window also runs mx.xor(mf) and mi.invert() with mf = (-1, -1): every
// store flips a word between 0x40000000 and 0xBFFFFFFF, out of Smi range both
// ways, sunk as mx.has(30) + mi.has(30) (SINK[8]; bit 30 is set after every 2nd
// op). RESULT also checks SINK[7] / SINK[8] and the final mx / mi / mf / b words
// (an even number of flips: back to LO / HI; mf and b unchanged).
import { FastBit64 } from '../../FastBit32.js';

const LO = 0x40000000, HI = -0x40000001;
// the true answers on those words: popcount(0x40000000) + popcount(0xBFFFFFFF)
// = 1 + 31; lowest set bit 30 (lo); highest set bit 63 (hi bit 31); saveInto /
// loadFrom of a 3-word image at offset 0 both return 3
const WANT_COUNT = 32, WANT_LOWEST = 30, WANT_HIGHEST = 63, WANT_END = 3;
// a vs b = (HI, LO): popcount(LO ^ HI) + popcount(HI ^ LO) = 32 + 32 (0x40000000 ^ 0xBFFFFFFF = 0xFFFFFFFF)
const WANT_SD = 64;
const SRC = new Int32Array([LO, HI]);        // the store window's words, from memory
const a = new FastBit64(LO, HI);
const w = new FastBit64(LO, HI);
const IMG = new Int32Array(3);
const SINK = new Int32Array(9);
const BITS = new Int32Array([0, 1]);         // the mutator window's bit indices, from memory
const mt = new FastBit64(SRC[0], SRC[1]), ma = new FastBit64(SRC[0], SRC[1]), mu = new FastBit64(SRC[0], SRC[1]), mo = new FastBit64(SRC[0] | 4, SRC[1]);
const b = new FastBit64(SRC[1], SRC[0]);
const mx = new FastBit64(SRC[0], SRC[1]), mi = new FastBit64(SRC[0], SRC[1]), mf = new FastBit64(-1, -1);
let reads = 0, stores = 0, muts = 0;
function readMix(n) {
    for (let i = 0; i < n; i++) {
        const lo = a.lo, hi = a.hi;
        SINK[0] = (SINK[0] + a.count() + a.highest() + a.lowest()) | 0;
        SINK[1] = (SINK[1] + a.saveInto(IMG, 0)) | 0;
        SINK[2] = (SINK[2] + (a.equalsWords(lo, hi) ? 1 : 0)) | 0;
        SINK[3] = (SINK[3] + (lo === LO && hi === HI ? 1 : 0)) | 0;
        SINK[7] = (SINK[7] + a.symmetricDifferenceSize(b)) | 0;
    }
    reads += n;
}
function storeMix(n) {
    for (let i = 0; i < n; i++) {
        w.setWords(SRC[0], SRC[1]);
        SINK[4] = (SINK[4] + w.loadFrom(IMG, 0)) | 0;
        SINK[5] = (SINK[5] + (w.lo === LO && w.hi === HI ? 1 : 0)) | 0;
    }
    stores += n;
}
function mutMix(n) {
    for (let i = 0; i < n; i++) {
        mt.toggle(BITS[0]);
        ma.add(BITS[1]);
        mu.union(mo);
        SINK[6] = (SINK[6] + (mt.has(0) ? 1 : 0) + (ma.has(1) ? 1 : 0) + (mu.has(2) ? 1 : 0)) | 0;
        mx.xor(mf);
        mi.invert();
        SINK[8] = (SINK[8] + (mx.has(30) ? 1 : 0) + (mi.has(30) ? 1 : 0)) | 0;
    }
    muts += n;
}
const BOX = [{}];
function boxes(n) { for (let i = 0; i < n; i++) { BOX[0] = i + 0.5; SINK[0] = (SINK[0] + (BOX[0] | 0)) | 0; } }

// d8 hands the words after `--` to the script as the global `arguments`
const NEVER = typeof arguments !== 'undefined' && Array.prototype.indexOf.call(arguments, 'never') >= 0;
function arm(f, warm) {
    if (NEVER) { %NeverOptimizeFunction(f); f(warm); return; }
    %PrepareFunctionForOptimization(f);
    f(warm);
    // bc-2: drain the concurrent compile jobs before the mark, so none can finish
    // after it and replace the pending TurboFan request (LEDGER B26). Defensive:
    // no such job was observed here: call-count tiering skips a prepared function, and
    // each window function has a single closure (V8 can request a job at a second one).
    %FinalizeOptimization();
    %OptimizeFunctionOnNextCall(f);
    f(0);
}

arm(readMix, 200000);
print('STATUS read-pre ' + %GetOptimizationStatus(readMix));
print('MARK begin read');
readMix(1000000);
print('MARK end');
print('STATUS read-post ' + %GetOptimizationStatus(readMix));
arm(storeMix, 200000);
print('STATUS store-pre ' + %GetOptimizationStatus(storeMix));
print('MARK begin store');
storeMix(1000000);
print('MARK end');
print('STATUS store-post ' + %GetOptimizationStatus(storeMix));
arm(mutMix, 200000);
print('STATUS mutator-pre ' + %GetOptimizationStatus(mutMix));
print('MARK begin mutator');
mutMix(1000000);
print('MARK end');
print('STATUS mutator-post ' + %GetOptimizationStatus(mutMix));
const s0 = SINK[0], s1 = SINK[1], s2 = SINK[2], s3 = SINK[3], s4 = SINK[4], s5 = SINK[5], s6 = SINK[6];
const s7 = SINK[7], s8 = SINK[8];
boxes(2000);
gc();
print('MARK begin box');
boxes(500000);
print('MARK end');
// calibration probes (cold, after every window): distinct source text each
const probeTf = function (x) { return (x + 1) | 0; };
%PrepareFunctionForOptimization(probeTf);
probeTf(1); probeTf(2);
%OptimizeFunctionOnNextCall(probeTf);
probeTf(3);
print('STATUS probe-tf ' + %GetOptimizationStatus(probeTf));
const probeInterp = function (x) { return (x + 2) | 0; };
probeInterp(1);
print('STATUS probe-interp ' + %GetOptimizationStatus(probeInterp));
const ok = w.lo === LO && w.hi === HI && a.lo === LO && a.hi === HI &&
    IMG[1] === LO && IMG[2] === HI &&
    s0 === ((WANT_COUNT + WANT_HIGHEST + WANT_LOWEST) * reads) && s1 === WANT_END * reads && s2 === reads &&
    s3 === reads &&
    s4 === WANT_END * stores && s5 === stores &&
    mt.lo === LO && ma.lo === (LO | 2) && mu.lo === (LO | 4) && mt.hi === HI && ma.hi === HI && mu.hi === HI &&
    s6 === (muts >> 1) + 2 * muts;
const okWo = s7 === WANT_SD * reads && s8 === 2 * (muts >> 1) &&
    mx.lo === LO && mx.hi === HI && mi.lo === LO && mi.hi === HI && mf.lo === -1 && mf.hi === -1 && b.lo === HI && b.hi === LO;
print('RESULT ok=' + (ok && okWo) + ' lo=' + w.lo + ' hi=' + w.hi + ' reads=' + reads + ' stores=' + stores + ' muts=' + muts + ' sink=' + s0 + ',' + s1 + ',' + s2 + ',' + s3 + ',' + s4 + ',' + s5 + ',' + s6 + ',' + s7 + ',' + s8);
