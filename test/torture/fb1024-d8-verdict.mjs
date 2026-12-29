// test/torture/fb1024-d8-verdict.mjs -- unit az-d8-2 (PLAN-azd82 task 3): the
// verdict of the FastBit1024 loadFrom d8 run (d8-loadfrom.mjs through
// t6-alloc.mjs fb1024D8Run). Pure: no d8, no I/O. The sibling of
// fb64-d8-verdict.mjs (LEDGER B24): a scavenge count from a run whose window
// function and FastBit1024.prototype.loadFrom were not BOTH TurboFan before and
// after the window is no evidence either way, so it gets NO count verdict, only
// the named fail-closed line(s).
//
// fb1024D8Verdict(x): the fail lines of one run, in this order:
//   1. status lines malformed -> one line (with the run tail);
//   2. layout unknown (the probe pair decodes to neither layout) -> one line;
//   3. else one line for the window (loadFrom-pre / -post) and one for the
//      method (method-pre / -post) whose normalized pre or post word lacks
//      OPT_TURBOFAN or carries OPT_DEOPT_MARKED;
//   4. both verified -> the count + harness line, or nothing when clean.
// `x` = fb1024D8Run's result: { loads, box, result, tail, status } where
// `status` is the array of raw `STATUS ` lines. A missing count fails line 4
// (undefined <= 2 is false).
import { decodeStatusLayout, normalizeStatus } from './harness.mjs';
import { d8Statuses, verifiedTf } from './fb64-d8-verdict.mjs';

const FB1024_D8_STATUS_KEYS = ['loadFrom-pre', 'method-pre', 'loadFrom-post', 'method-post', 'probe-tf', 'probe-interp'];
const TARGETS = [['loadFrom', 'loadFrom window'], ['method', 'loadFrom method']];

const hex = (v) => '0x' + (v >>> 0).toString(16);

export function fb1024D8Verdict(x) {
    const P = 'T6 FB1024 img: d8 lane ';
    const lines = Array.isArray(x.status) ? x.status : [];
    const st = d8Statuses(lines, FB1024_D8_STATUS_KEYS);
    if (st === null) return [P + 'status lines missing or malformed (want ' + FB1024_D8_STATUS_KEYS.length + ', got ' + lines.length + ') -- TurboFan not verified, counts not gated -- fail closed -- ' + x.tail];
    const shift = decodeStatusLayout(st['probe-tf'], st['probe-interp']);
    if (shift === null) return [P + '%GetOptimizationStatus layout unknown (probe-tf raw ' + hex(st['probe-tf']) + ', probe-interp raw ' + hex(st['probe-interp']) + ') -- TurboFan not verified, counts not gated -- fail closed'];
    const fails = [];
    for (const [key, name] of TARGETS) {
        const pre = normalizeStatus(st[key + '-pre'], shift);
        const post = normalizeStatus(st[key + '-post'], shift);
        if (!verifiedTf(pre) || !verifiedTf(post)) fails.push(P + name + ' not verified TurboFan (status pre ' + hex(pre) + ', post ' + hex(post) + ') -- counts not gated -- fail closed');
    }
    if (fails.length > 0) return fails;
    if (x.result !== true || !(x.loads <= 2) || !(x.box >= 2)) fails.push(P + 'loadFrom scavenges=' + x.loads + ' (expected <= 2 per 1e6), box control=' + x.box + ' (expected >= 2), result=' + x.result + ' -- ' + x.tail);
    return fails;
}
