// test/torture/fb64-d8-verdict.mjs -- unit az-d8 (PLAN-d8 task 2): the verdict of
// one FastBit64 d8 run (d8-fb64.mjs through t6-alloc.mjs fb64D8Run). Pure: no
// d8, no I/O, so node:test checks it without a d8 (test/Fb64D8Verdict.test.mjs).
//
// Why (LEDGER laws 3 / 4 / 5 / 12 / 14, entries B2 / C7 / C8): the d8 windows
// used to open after a FIXED natural warm-up with no tier check; under host load
// TurboFan was not ready and a window measured boxing pre-TurboFan code (az-d8
// diagnosis, .handoff/evidence/az/bopdiag/). d8-fb64.mjs now forces TurboFan
// before each window and prints `STATUS <key> <int>` (%GetOptimizationStatus)
// before MARK begin and after MARK end of each window, plus two calibration
// probes (probe-tf: a forced-TurboFan function, probe-interp: a function run
// once) that tell the node side which bit layout the words are in (harness.mjs
// decodeStatusLayout). A count from a window that was not verified TurboFan pre
// AND post is no evidence either way: the run gets NO count verdict, only the
// named fail-closed line(s).
//
// fb64D8Statuses(lines): the 8 `STATUS <key> <int>` lines -> { key: int }, or
// null when a key is missing, duplicated or unknown, a value is not a decimal
// integer, or a line is not a STATUS line (fail closed).
// fb64D8Verdict(run, x, gated): the fail lines of one run, in this order:
//   1. status lines malformed -> one line (with the run tail), no count verdict;
//   2. layout unknown (probe pair decodes to neither layout) -> one line;
//   3. else one line per window whose normalized pre or post word lacks
//      OPT_TURBOFAN or carries OPT_DEOPT_MARKED;
//   4. all verified -> the b5526ac t6-alloc.mjs lines byte for byte: gated
//      (inlined) = the counts + harness line, else (--no-turbo-inlining) = the
//      harness line only, its counts REPORTED.
// The isCount line (a missing / non-count window count) is ALWAYS kept, after
// the lines above. `x` = fb64D8Run's result: { read, store, mutator, box,
// result, tail, status } where `status` is the array of raw `STATUS ` lines.
// d8Statuses(lines, keys) is the same parser for any key set, and verifiedTf(word)
// the tier check on a normalized word: fb1024-d8-verdict.mjs shares both.
import { decodeStatusLayout, normalizeStatus, OPT_TURBOFAN, OPT_DEOPT_MARKED } from './harness.mjs';

const FB64_D8_STATUS_KEYS = ['read-pre', 'read-post', 'store-pre', 'store-post', 'mutator-pre', 'mutator-post', 'probe-tf', 'probe-interp'];
const WINDOWS = ['read', 'store', 'mutator'];
const STATUS_RE = /^STATUS (\S+) (\d+)$/;

const isCount = (n) => Number.isInteger(n) && n >= 0;
const hex = (v) => '0x' + (v >>> 0).toString(16);

export function d8Statuses(lines, keys) {
    if (!Array.isArray(lines) || lines.length !== keys.length) return null;
    const out = {};
    for (const line of lines) {
        const m = typeof line === 'string' ? STATUS_RE.exec(line) : null;
        if (m === null) return null;
        const key = m[1];
        if (!keys.includes(key) || Object.prototype.hasOwnProperty.call(out, key)) return null;
        const v = Number(m[2]);
        if (!Number.isInteger(v) || v > 0x7FFFFFFF) return null;
        out[key] = v;
    }
    for (const key of keys) if (!Object.prototype.hasOwnProperty.call(out, key)) return null;
    return out;
}

export function fb64D8Statuses(lines) {
    return d8Statuses(lines, FB64_D8_STATUS_KEYS);
}

export const verifiedTf = (s) => (s & OPT_TURBOFAN) !== 0 && (s & OPT_DEOPT_MARKED) === 0;

export function fb64D8Verdict(run, x, gated) {
    const fails = [];
    const P = 'T6 FB64 d8: ' + run + ' lane ';
    const lines = Array.isArray(x.status) ? x.status : [];
    const st = fb64D8Statuses(lines);
    if (st === null) {
        fails.push(P + 'status lines missing or malformed (want ' + FB64_D8_STATUS_KEYS.length + ', got ' + lines.length + ') -- TurboFan not verified, counts not gated -- fail closed -- ' + x.tail);
    } else {
        const shift = decodeStatusLayout(st['probe-tf'], st['probe-interp']);
        if (shift === null) {
            fails.push(P + '%GetOptimizationStatus layout unknown (probe-tf raw ' + hex(st['probe-tf']) + ', probe-interp raw ' + hex(st['probe-interp']) + ') -- TurboFan not verified, counts not gated -- fail closed');
        } else {
            let verified = true;
            for (const w of WINDOWS) {
                const pre = normalizeStatus(st[w + '-pre'], shift);
                const post = normalizeStatus(st[w + '-post'], shift);
                if (!verifiedTf(pre) || !verifiedTf(post)) {
                    verified = false;
                    fails.push(P + w + ' window not verified TurboFan (status pre ' + hex(pre) + ', post ' + hex(post) + ') -- counts not gated -- fail closed');
                }
            }
            if (verified) {
                if (gated) {
                    if (x.result !== true || !(x.read <= 2) || !(x.store <= 2) || !(x.mutator <= 2) || !(x.box >= 2)) fails.push('T6 FB64 d8: ' + run + ' lane read scavenges=' + x.read + ', store scavenges=' + x.store + ', mutator scavenges=' + x.mutator + ' (each expected <= 2 per 1e6 ops), box control=' + x.box + ' (expected >= 2), result=' + x.result + ' -- ' + x.tail);
                } else if (x.result !== true || !(x.box >= 2)) {
                    fails.push('T6 FB64 d8: ' + run + ' lane harness not clean: box control=' + x.box + ' (expected >= 2), result=' + x.result + ' (read scavenges=' + x.read + ', store scavenges=' + x.store + ', mutator scavenges=' + x.mutator + ' REPORTED, not gated) -- ' + x.tail);
                }
            }
        }
    }
    if (!isCount(x.read) || !isCount(x.store) || !isCount(x.mutator)) fails.push(P + 'read / store / mutator window count missing or not a count (read=' + x.read + ', store=' + x.store + ', mutator=' + x.mutator + ') -- fail closed -- ' + x.tail);
    return fails;
}
