// test/Fb1024D8.test.mjs -- unit az-d8-2 + bc-2 (PLAN-azd82 TASK 6). The FastBit1024 loadFrom d8 lane:
// its pure verdict (fb1024-d8-verdict.mjs), the fb1024-d8-unoptimized control, the source order pins for
// both d8 prologues and SKIP-safe live rows. Every expected string is PLAN-azd82 A3 / A4 written by hand.
// Status words are the V8 14 layout: 0x29 forced TurboFan, 0x41 interpreted, 0x2000 marked for deopt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as C from './torture/controls.mjs';
import * as V64 from './torture/fb64-d8-verdict.mjs';
import * as t6 from './torture/t6-alloc.mjs';
import { d8Probe } from './torture/d8-probe.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

// dynamic: on a tree without the module each row fails on its own
async function verdict(x) {
    const m = await import('./torture/fb1024-d8-verdict.mjs');
    assert.equal(typeof m.fb1024D8Verdict, 'function', 'export missing: fb1024D8Verdict');
    return m.fb1024D8Verdict(x);
}

// ---- pure verdict --------------------------------------------------------------
const KEYS = ['loadFrom-pre', 'method-pre', 'loadFrom-post', 'method-post', 'probe-tf', 'probe-interp'];
const statusLines = (over = {}) => KEYS.map((k) => 'STATUS ' + k + ' ' + (k in over ? over[k] : k === 'probe-interp' ? 0x41 : 0x29));
const run = (over = {}, lines = statusLines()) => ({ loads: 0, box: 5, result: true, tail: 'T', status: lines, ...over });
const P = 'T6 FB1024 img: d8 lane ';
const counts = (loads, box, result) => P + 'loadFrom scavenges=' + loads + ' (expected <= 2 per 1e6), box control=' + box + ' (expected >= 2), result=' + result + ' -- T';
const malformed = (n) => P + 'status lines missing or malformed (want 6, got ' + n + ') -- TurboFan not verified, counts not gated -- fail closed -- T';
const unverified = (what, pre, post) => P + 'loadFrom ' + what + ' not verified TurboFan (status pre ' + pre + ', post ' + post + ') -- counts not gated -- fail closed';
const BAD_COUNTS = { loads: 23, box: 0, result: false };

test('verdict: verified and clean gives no line, at the bounds too (loads 2, box 2)', async () => {
    assert.deepStrictEqual(await verdict(run()), []);
    assert.deepStrictEqual(await verdict(run({ loads: 2, box: 2 })), []);
});

test('verdict: verified, each count failure gives the old count line', async () => {
    assert.deepStrictEqual(await verdict(run({ loads: 3 })), [counts(3, 5, true)]);
    assert.deepStrictEqual(await verdict(run({ box: 1 })), [counts(0, 1, true)]);
    assert.deepStrictEqual(await verdict(run({ box: undefined })), [counts(0, undefined, true)]);
    assert.deepStrictEqual(await verdict(run({ result: false })), [counts(0, 5, false)]);
    assert.deepStrictEqual(await verdict(run({ result: null })), [counts(0, 5, null)]);
    assert.deepStrictEqual(await verdict(run({ loads: undefined })), [counts(undefined, 5, true)]);
});

test('verdict: missing, extra, duplicated, unknown or non-integer status lines give one "want 6" line', async () => {
    const ok = statusLines();
    const cases = [
        [], ok.slice(1), ok.slice(0, 5), [...ok, 'STATUS extra 41'],
        [...ok.slice(0, 5), ok[0]], [...ok.slice(0, 5), 'STATUS other 65'], [...ok.slice(0, 5), 'STATUS probe-interp x']
    ];
    for (const lines of cases) assert.deepStrictEqual(await verdict(run(BAD_COUNTS, lines)), [malformed(lines.length)], JSON.stringify(lines));
});

test('verdict: an unknown probe layout gives one layout line and no count line', async () => {
    assert.deepStrictEqual(await verdict(run(BAD_COUNTS, statusLines({ 'probe-interp': 0x29 }))),
        [P + '%GetOptimizationStatus layout unknown (probe-tf raw 0x29, probe-interp raw 0x29) -- TurboFan not verified, counts not gated -- fail closed']);
});

test('verdict: loadFrom window not TurboFan (pre, post, 0x2000) gives the window line, counts not gated', async () => {
    for (const [pre, post] of [[0x41, 0x29], [0x29, 0x41], [0x2029, 0x29], [0x29, 0x2029]]) {
        const got = await verdict(run(BAD_COUNTS, statusLines({ 'loadFrom-pre': pre, 'loadFrom-post': post })));
        assert.deepStrictEqual(got, [unverified('window', '0x' + pre.toString(16), '0x' + post.toString(16))]);
    }
});

test('verdict: loadFrom method not TurboFan (pre, post, 0x2000) gives the method line, counts not gated', async () => {
    for (const [pre, post] of [[0x41, 0x29], [0x29, 0x41], [0x2029, 0x29], [0x29, 0x2029]]) {
        const got = await verdict(run(BAD_COUNTS, statusLines({ 'method-pre': pre, 'method-post': post })));
        assert.deepStrictEqual(got, [unverified('method', '0x' + pre.toString(16), '0x' + post.toString(16))]);
    }
});

test('verdict: window and method both unverified give two lines, window first', async () => {
    const got = await verdict(run(BAD_COUNTS, statusLines({ 'method-pre': 0x41, 'loadFrom-post': 0x41 })));
    assert.deepStrictEqual(got, [unverified('window', '0x29', '0x41'), unverified('method', '0x41', '0x29')]);
});

test('verdict: the V8 11-13 layout (forced 0x51, interpreted 0x81) is verified', async () => {
    const lines = KEYS.map((k) => 'STATUS ' + k + ' ' + (k === 'probe-interp' ? 0x81 : 0x51));
    assert.deepStrictEqual(await verdict(run({}, lines)), []);
});

test('fb64-d8-verdict exports: d8Statuses(lines, keys) and verifiedTf', () => {
    assert.equal(typeof V64.d8Statuses, 'function', 'export missing: d8Statuses');
    assert.equal(typeof V64.verifiedTf, 'function', 'export missing: verifiedTf');
    assert.deepStrictEqual({ ...V64.d8Statuses(['STATUS a 41', 'STATUS b 65'], ['a', 'b']) }, { a: 41, b: 65 });
    assert.equal(V64.d8Statuses(['STATUS a 41'], ['a', 'b']), null);
    assert.equal(V64.d8Statuses(['STATUS a 41', 'STATUS c 65'], ['a', 'b']), null);
    assert.deepStrictEqual([0x29, 0x41, 0x2029].map((s) => V64.verifiedTf(s)), [true, false, false]);
});

// ---- the control fb1024-d8-unoptimized (TASK 5, A4) ----------------------------
const NAME = 'fb1024-d8-unoptimized';
const blk = (lines) => 'FAIL T6\n' + lines.map((l) => '  ' + l).join('\n') + '\n';
const WIN = unverified('window', '0x1', '0x4001');
const METH = unverified('method', '0x1', '0x4001');
const hit = (re, s) => new RegExp(re.source, re.flags.replace(/[gy]/g, '')).test(s);
const expectOf = () => {
    const c = C.CONTROLS[NAME];
    assert.ok(c, 'CONTROLS has no ' + NAME);
    assert.ok(c.expect instanceof RegExp, 'no RegExp expect: any failure would read ok');
    return c.expect;
};

test('control: registered non-cheap, tiers [T6], d8: true, and apply sets ctx.control.fb1024D8Unoptimized', () => {
    const c = C.CONTROLS[NAME];
    assert.ok(c, 'CONTROLS has no ' + NAME);
    assert.equal(c.cheap, false);
    assert.deepStrictEqual(c.tiers, ['T6']);
    assert.equal(c.d8, true);
    assert.ok(C.D8_CONTROL_NAMES.includes(NAME));
    const ctx = { control: {} };
    c.apply(ctx);
    assert.equal(ctx.control.fb1024D8Unoptimized, true);
});

test('control expect: accepts the window + method block with any 1..8 digit hex words', () => {
    const e = expectOf();
    assert.ok(hit(e, blk([WIN, METH])));
    assert.ok(hit(e, 'MEASURE x = 1\n' + blk([WIN, METH])));
    assert.ok(hit(e, blk([unverified('window', '0xdeadbeef', '0x0'), unverified('method', '0x2029', '0x41')])));
    assert.ok(!hit(e, blk([unverified('window', 'zz', '0x1'), METH])), 'non-hex word');
    assert.ok(!hit(e, blk([WIN, unverified('method', '0x123456789', '0x1')])), '9-digit word');
});

test('control expect: rejects one line alone, empty stderr and any other failure line beside the block', () => {
    const e = expectOf();
    for (const bad of [blk([WIN]), blk([METH]), '', 'FAIL T6\n', blk([WIN, METH]).replace('FAIL T6', 'FAIL T7')]) assert.ok(!hit(e, bad), bad);
    const others = [
        counts(9, 5, true),
        malformed(0),
        P + '%GetOptimizationStatus layout unknown (probe-tf raw 0x0, probe-interp raw 0x0) -- TurboFan not verified, counts not gated -- fail closed',
        P + 'd8 timed out after 1500 ms (killed by SIGKILL): (empty tail) -- fail closed',
        'T6 FB64 d8: inlined lane read window not verified TurboFan (status pre 0x1, post 0x1) -- counts not gated -- fail closed',
        'T6 FB1024 img: lanes threw TypeError: x is not a function'
    ];
    for (const o of others) {
        assert.ok(!hit(e, blk([o])), 'alone: ' + o);
        for (const lines of [[o, WIN, METH], [WIN, o, METH], [WIN, METH, o]]) assert.ok(!hit(e, blk(lines)), 'beside: ' + o);
    }
    assert.ok(!hit(C.CONTROLS['fb64-d8-unoptimized'].expect, blk([WIN, METH])), 'the FB64 control must not accept it');
});

// ---- A4: the runner without a d8 -------------------------------------------------
const RUNNER = join(HERE, 'torture', 'controls-runner.mjs');
const TORTURE_FLAGS = ['--allow-natives-syntax', '--expose-gc', '--min-semi-space-size=4', '--max-semi-space-size=4'];
const V8_MAJOR = Number(process.versions.v8.split('.')[0]);
const OLD_T6 = V8_MAJOR < 14 ? 'V8 ' + process.versions.v8 + ' < 14: the T6 floor SKIP takes precedence over the d8 SKIP' : false;

function skipRun(names) {
    const missing = join(tmpdir(), 'fb1024d8-definitely-missing', 'd8');
    const env = { ...process.env, FASTBIT_D8: missing };
    for (const k of ['NODE_OPTIONS', 'TORTURE_SEED', 'TORTURE_CONTROL', 'TORTURE_FAST', 'FASTBIT_CONTROL_CAP_MS', 'FASTBIT_CRASH_SCRIPT', 'FASTBIT_CRASH_MARK']) delete env[k];
    const r = spawnSync(process.execPath, [...TORTURE_FLAGS, RUNNER, ...names], { env, encoding: 'utf8', timeout: 120000, killSignal: 'SIGKILL', maxBuffer: 1 << 26 });
    assert.strictEqual(r.status, 0, 'exit ' + r.status + ' signal ' + r.signal + ': ' + r.stderr);
    const reason = 'no d8 on this host (' + missing + '; set FASTBIT_D8 or install jsvu v8)';
    const skips = r.stderr.split('\n').filter((l) => /\] SKIP /.test(l));
    assert.deepStrictEqual(skips, names.map((n) => '[control ' + n + '] SKIP tiers=T6: d8 SKIP: ' + reason));
    assert.strictEqual(r.stdout, 'controls ok (' + names.length + ' d8 controls skipped: no pointer-compressed d8)\n');
}

test('runner: no d8 and only the FB1024 control named: one named SKIP, "1 d8 controls skipped"', { skip: OLD_T6, timeout: 130000 }, () => {
    skipRun([NAME]);
});

test('runner: no d8 and both d8 controls named: "2 d8 controls skipped"', { skip: OLD_T6, timeout: 130000 }, () => {
    skipRun(['fb64-d8-unoptimized', NAME]);
});

// ---- order pins on the source text --------------------------------------------
// These are PINS, not behavioural proof: the %FinalizeOptimization() drains have no behavioural
// must-fail (PLAN-azd82 RISK). Each goes red when its drain is removed or moved after the mark.
const code = (file) => readFileSync(join(HERE, 'torture', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
// each pattern must be found after the previous match
function inOrder(src, from, patterns) {
    let at = from;
    for (const p of patterns) {
        const m = p.exec(src.slice(at));
        assert.ok(m, 'not found in order: ' + p.source);
        at += m.index + m[0].length;
    }
}
const LOAD = '(?:LOAD|FastBit1024\\.prototype\\.loadFrom)';
const re = (s) => new RegExp(s);

test('pin d8-loadfrom.mjs: prepare both, warm up, one drain, gc(), then mark LOAD + call, mark loads + call', () => {
    const src = code('d8-loadfrom.mjs');
    assert.equal(src.split('%FinalizeOptimization()').length - 1, 1, 'exactly one %FinalizeOptimization()');
    const drain = src.indexOf('%FinalizeOptimization()');
    const head = src.slice(0, drain);
    assert.ok(!head.includes('%OptimizeFunctionOnNextCall'), 'a mark precedes the drain');
    const warm = head.lastIndexOf('loads(200000)');
    assert.ok(warm >= 0, 'no warm-up before the drain');
    for (const p of [re('%PrepareFunctionForOptimization\\(\\s*' + LOAD + '\\s*\\)'), /%PrepareFunctionForOptimization\(\s*loads\s*\)/]) {
        assert.ok(p.test(head.slice(0, warm)), 'not prepared before the warm-up: ' + p.source);
    }
    inOrder(src, drain, [
        /\bgc\(\)/,
        re('%OptimizeFunctionOnNextCall\\(\\s*' + LOAD + '\\s*\\)'),
        /\br\.loadFrom\(img, 3\)/,
        /%OptimizeFunctionOnNextCall\(\s*loads\s*\)/,
        /\bloads\(0\)/,
        /MARK begin loadFrom'\);\s*loads\(1000000\);\s*print\('MARK end'\)/
    ]);
    // the words that make the lane bite: without bit 30 / 31 patterns nothing can box
    assert.ok(src.includes('const WORDS = [-1, 0x40000000, -0x80000000, 0x7FFFFFFF, 0x55555555, -0x55555556, 0x40000001, 0];'), 'image words changed');
});

test('pin d8-loadfrom.mjs: never mode marks both functions; STATUS keys sit around their windows', () => {
    const src = code('d8-loadfrom.mjs');
    assert.match(src, re('%NeverOptimizeFunction\\(\\s*' + LOAD + '\\s*\\)'));
    assert.match(src, /%NeverOptimizeFunction\(\s*loads\s*\)/);
    const at = (s) => { const i = src.indexOf(s); assert.ok(i >= 0, 'missing: ' + s); return i; };
    const begin = at('MARK begin loadFrom');
    const end = src.indexOf('MARK end', begin);
    const box = at('MARK begin box');
    const boxEnd = src.indexOf('MARK end', box);
    assert.ok(at('STATUS loadFrom-pre ') < begin && at('STATUS method-pre ') < begin, 'pre statuses before MARK begin');
    for (const k of ['STATUS loadFrom-post ', 'STATUS method-post ']) assert.ok(at(k) > end && at(k) < box, k + 'after MARK end');
    for (const k of ['STATUS probe-tf ', 'STATUS probe-interp ']) assert.ok(at(k) > boxEnd, k + 'after the box window');
    for (const w of ['pre', 'post']) {
        assert.match(src, re('STATUS method-' + w + ' [\'"]\\s*\\+\\s*%GetOptimizationStatus\\(\\s*' + LOAD + '\\s*\\)'));
        assert.match(src, re('STATUS loadFrom-' + w + ' [\'"]\\s*\\+\\s*%GetOptimizationStatus\\(\\s*loads\\s*\\)'));
    }
});

test('pin d8-fb64.mjs: the drain sits between f(warm) and the mark', () => {
    assert.match(code('d8-fb64.mjs'), /%PrepareFunctionForOptimization\(f\);\s*f\(warm\);\s*%FinalizeOptimization\(\);\s*%OptimizeFunctionOnNextCall\(f\);\s*f\(0\);/);
});

// ---- live d8 rows: SKIP with the probe's reason when there is no pointer-compressed d8 ----
const D8_PROBE_SKIP = d8Probe().skip;
const D8_SKIP = D8_PROBE_SKIP === null ? false : D8_PROBE_SKIP;

function live(flags, args) {
    assert.equal(typeof t6.fb1024D8Run, 'function', 'export missing: fb1024D8Run');
    const r = t6.fb1024D8Run(flags, args);
    assert.equal(r.skip, undefined, String(r.skip));
    assert.equal(r.fail, undefined, String(r.fail));
    return r;
}

test('live d8: normal run is verified TurboFan and clean (6 STATUS lines, 41 x4, probes 41 / 65)', { skip: D8_SKIP }, async () => {
    const r = live([], []);
    const got = {};
    for (const l of r.status) { const [, k, v] = l.split(' '); got[k] = Number(v); }
    assert.equal(r.status.length, 6, r.status.join(' | '));
    assert.deepStrictEqual(got, { 'loadFrom-pre': 41, 'method-pre': 41, 'loadFrom-post': 41, 'method-post': 41, 'probe-tf': 41, 'probe-interp': 65 });
    assert.ok(r.loads <= 2, 'loads=' + r.loads);
    assert.ok(r.box >= 2, 'box=' + r.box);
    assert.equal(r.result, true);
    assert.deepStrictEqual(await verdict(r), []);
});

test('live d8: never mode gives the window line and the method line, no count line', { skip: D8_SKIP }, async () => {
    const got = await verdict(live([], ['never']));
    assert.equal(got.length, 2, got.join('\n'));
    assert.match(got[0], /^T6 FB1024 img: d8 lane loadFrom window not verified TurboFan \(status pre 0x[0-9a-f]+, post 0x[0-9a-f]+\) -- counts not gated -- fail closed$/);
    assert.match(got[1], /^T6 FB1024 img: d8 lane loadFrom method not verified TurboFan \(status pre 0x[0-9a-f]+, post 0x[0-9a-f]+\) -- counts not gated -- fail closed$/);
});

test('live d8: --max-opt=2 gives exactly the one layout line', { skip: D8_SKIP }, async () => {
    const got = await verdict(live(['--max-opt=2'], []));
    assert.equal(got.length, 1, got.join('\n'));
    assert.ok(got[0].startsWith(P + '%GetOptimizationStatus layout unknown'), got[0]);
});
