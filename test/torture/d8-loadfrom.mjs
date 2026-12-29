// test/torture/d8-loadfrom.mjs -- the T6 FastBit1024 pointer-compressed lane
// (d8 only). d8 has no heap-usage API: T6 runs this with --trace-gc and 1 MB
// semi-spaces (d8Lane in t6-alloc.mjs) and COUNTS `Scavenge` lines between the
// MARK print()s. On a pointer-compressed engine a Smi is 31 bits, so an int32
// word >= 2^30 or < -2^30 passed to a NON-inlined fb1024Pop would box (12 B)
// per call. The image holds such words (bit 30, bit 31, 0x7FFFFFFF, 0x55555555
// patterns) and -1. Window "loadFrom": 1e6 loads after a 2e5-load warm-up.
// Window "box": the positive control, one HeapNumber per op into a tagged
// slot -- it MUST scavenge, or the counter is blind.
// az-d8-2 (PLAN-azd82 task 1): the window is forced and verified TurboFan, like
// d8-fb64.mjs (LEDGER B24). BOTH functions are forced: `loads` (the window) and
// its callee LOAD = FastBit1024.prototype.loadFrom, which TurboFan does not
// inline into `loads` (it exceeds the bytecode limit; d8 15.7.37), so the tier
// of `loads` says nothing about it. Prologue: prepare both
// (d8 aborts on a forced call of an unprepared function), warm up, drain the
// concurrent compile jobs (%FinalizeOptimization, defensive: LEDGER B26), gc(),
// then mark + one call of each, a synchronous compile on this thread that host
// load cannot delay. The one direct r.loadFrom call and loads(0) are not sunk,
// so RESULT is unchanged. This script needs --allow-natives-syntax (fb1024D8Run
// passes it).
// `STATUS <key> <int>` = %GetOptimizationStatus: loadFrom-pre / -post are the
// window function `loads`, method-pre / -post are LOAD, printed before MARK begin
// and after MARK end; after the box window two calibration probes (probe-tf:
// forced TurboFan, probe-interp: run once) let the node side decode the bit
// layout (harness.mjs). fb1024-d8-verdict.mjs gates them: a window or method not
// TurboFan pre AND post gets no count verdict, only a named fail-closed line.
// fb1024Pop is module-private, so no STATUS line covers it (--trace-turbo-inlining
// shows it inlined into loadFrom, d8 15.7.37).
// Script argument `never` (d8 ... d8-loadfrom.mjs -- never) = the must-fail mode:
// %NeverOptimizeFunction on both functions instead of the forced compiles.
import { FastBit1024 } from '../../FastBit32.js';

const WORDS = [-1, 0x40000000, -0x80000000, 0x7FFFFFFF, 0x55555555, -0x55555556, 0x40000001, 0];
const img = new Int32Array(40);
img[3] = 0x46420800 | 1024;
for (let w = 0; w < 32; w++) img[4 + w] = WORDS[w & 7];
const r = new FastBit1024(1024);
const SINK = new Int32Array(1);
function loads(n) { for (let i = 0; i < n; i++) SINK[0] = (SINK[0] + r.loadFrom(img, 3)) | 0; }
const BOX = [{}];
function boxes(n) { for (let i = 0; i < n; i++) { BOX[0] = i + 0.5; SINK[0] = (SINK[0] + (BOX[0] | 0)) | 0; } }

// d8 hands the words after `--` to the script as the global `arguments`
const NEVER = typeof arguments !== 'undefined' && Array.prototype.indexOf.call(arguments, 'never') >= 0;
const LOAD = FastBit1024.prototype.loadFrom;

// gc() stays here and before the box window: A11 changes only the window's size and
// unit; R5 read 0 per 1e5 (first window after gc()) and 0 per 1e6, 3 runs; R7f's
// post-gc() transient was observed on readMix only. It runs BEFORE the forced
// compiles, so nothing sits between them and the window.
if (NEVER) {
    %NeverOptimizeFunction(LOAD);
    %NeverOptimizeFunction(loads);
    loads(200000);
    gc();
} else {
    %PrepareFunctionForOptimization(LOAD);
    %PrepareFunctionForOptimization(loads);
    loads(200000);
    %FinalizeOptimization();
    gc();
    %OptimizeFunctionOnNextCall(LOAD);
    r.loadFrom(img, 3);
    %OptimizeFunctionOnNextCall(loads);
    loads(0);
}
print('STATUS loadFrom-pre ' + %GetOptimizationStatus(loads));
print('STATUS method-pre ' + %GetOptimizationStatus(LOAD));
print('MARK begin loadFrom');
loads(1000000);
print('MARK end');
print('STATUS loadFrom-post ' + %GetOptimizationStatus(loads));
print('STATUS method-post ' + %GetOptimizationStatus(LOAD));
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
let n = 0;
for (let w = 0; w < 32; w++) { let v = WORDS[w & 7]; for (let b = 0; b < 32; b++) n += (v >>> b) & 1; }
print('RESULT size=' + r.size + ' want=' + n + ' sink=' + SINK[0]);
