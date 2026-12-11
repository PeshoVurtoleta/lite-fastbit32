// test/Fb64D8Verdict.test.mjs -- unit az-d8, batch B3. The FastBit64 d8 lane verdict
// (test/torture/fb64-d8-verdict.mjs), failBlockLines (controls.mjs) and the `  fail: `
// runner print. Every expected string is derived from PLAN-d8 TASK 2 / TASK 4 and from the
// b5526ac t6-alloc.mjs:1152-1162 fail strings, written out by hand below (not from the new code).
// DETERMINISTIC rows plus two live d8 rows that SKIP with a named reason when there is no
// pointer-compressed d8. Status words are the V8 14 layout (harness.mjs: 0x20 TurboFan,
// 0x2000 marked for deoptimization; forced TurboFan 0x29, interpreted 0x41).

import { test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import assert from 'node:assert/strict';

import { fb64D8Statuses, fb64D8Verdict } from './torture/fb64-d8-verdict.mjs';
import { failBlockLines } from './torture/controls.mjs';

const KEYS = ['read-pre', 'read-post', 'store-pre', 'store-post', 'mutator-pre', 'mutator-post', 'probe-tf', 'probe-interp'];
const HERE = new URL('.', import.meta.url);
const RUNNER_SRC = readFileSync(new URL('./torture/controls-runner.mjs', HERE), 'utf8');
const BAD_STDERR = readFileSync(new URL('./fixtures/controls-bad-stderr.txt', HERE), 'utf8');

// `STATUS <key> <int>` lines; over = { key: int } overrides the all-verified 0x29 / 0x41 words
function statusLines(over = {}) {
    return KEYS.map((k) => 'STATUS ' + k + ' ' + (k in over ? over[k] : k === 'probe-interp' ? 0x41 : 0x29));
}
// a run result as t6-alloc.mjs fb64D8Run builds it, carrying the status lines under every
// plausible field name (ASSUMPTION: the spec names the lines, not the field)
function run(counts, lines) {
    return { read: 0, store: 0, mutator: 0, box: 5, result: true, tail: 'T', ...counts, status: lines, statuses: lines, statusLines: lines };
}
const OK = statusLines();
const INL = '--no-turbo-inlining';

// ---- fb64D8Statuses ------------------------------------------------------------------------
test('fb64D8Statuses: the full 8-key set -> an object keyed by the 8 names with the integers', () => {
    const o = fb64D8Statuses(statusLines({ 'read-post': 0x2029 }));
    assert.notEqual(o, null);
    assert.deepEqual(Object.keys(o).sort(), [...KEYS].sort());
    assert.equal(o['read-post'], 0x2029);
    assert.equal(o['probe-interp'], 0x41);
    assert.equal(o['probe-tf'], 0x29);
});

test('fb64D8Statuses: a missing key -> null', () => {
    assert.equal(fb64D8Statuses(OK.slice(1)), null);
    assert.equal(fb64D8Statuses(OK.slice(0, 7)), null);
    assert.equal(fb64D8Statuses([]), null);
});

test('fb64D8Statuses: a duplicate key (8 lines, 7 distinct) -> null', () => {
    const dup = OK.slice(0, 7).concat([OK[0]]);
    assert.equal(dup.length, 8);
    assert.equal(fb64D8Statuses(dup), null);
});

test('fb64D8Statuses: a non-integer value -> null', () => {
    for (const bad of ['x', '1.5', '', 'NaN', '0x29z']) {
        const l = OK.slice();
        l[3] = 'STATUS store-post ' + bad;
        assert.equal(fb64D8Statuses(l), null, 'value ' + JSON.stringify(bad));
    }
});

// ---- fb64D8Verdict: every fail line, byte for byte ---------------------------------------------
test('verdict: malformed status lines (want 8, got n) -> one named fail-closed line, tail last', () => {
    const got = fb64D8Verdict('inlined', run({}, OK.slice(0, 3)), true);
    assert.deepEqual(got, ['T6 FB64 d8: inlined lane status lines missing or malformed (want 8, got 3) -- TurboFan not verified, counts not gated -- fail closed -- T']);
    const none = fb64D8Verdict(INL, run({}, []), false);
    assert.deepEqual(none, ['T6 FB64 d8: ' + INL + ' lane status lines missing or malformed (want 8, got 0) -- TurboFan not verified, counts not gated -- fail closed -- T']);
});

test('verdict: unknown layout (neither layout decodes the probe pair) -> the layout line, no count line', () => {
    // probe-tf 0x29 AND probe-interp 0x29: the interpreted probe lacks 0x40 and 0x80 -> decodeStatusLayout null
    const got = fb64D8Verdict('inlined', run({ read: 23 }, statusLines({ 'probe-interp': 0x29 })), true);
    assert.deepEqual(got, ['T6 FB64 d8: inlined lane %GetOptimizationStatus layout unknown (probe-tf raw 0x29, probe-interp raw 0x29) -- TurboFan not verified, counts not gated -- fail closed']);
});

test('verdict: a window whose POST lacks 0x20 (post 0x41) -> the window line, in the spec format', () => {
    const got = fb64D8Verdict('inlined', run({}, statusLines({ 'read-post': 0x41 })), true);
    assert.deepEqual(got, ['T6 FB64 d8: inlined lane read window not verified TurboFan (status pre 0x29, post 0x41) -- counts not gated -- fail closed']);
});

test('verdict: a window whose PRE lacks 0x20 -> the window line (store window, pre 0x41)', () => {
    const got = fb64D8Verdict('inlined', run({}, statusLines({ 'store-pre': 0x41 })), true);
    assert.deepEqual(got, ['T6 FB64 d8: inlined lane store window not verified TurboFan (status pre 0x41, post 0x29) -- counts not gated -- fail closed']);
});

test('verdict: a window carrying 0x2000 (marked for deoptimization, 0x2029) -> the window line', () => {
    const got = fb64D8Verdict('inlined', run({}, statusLines({ 'mutator-post': 0x2029 })), true);
    assert.deepEqual(got, ['T6 FB64 d8: inlined lane mutator window not verified TurboFan (status pre 0x29, post 0x2029) -- counts not gated -- fail closed']);
    const pre = fb64D8Verdict('inlined', run({}, statusLines({ 'mutator-pre': 0x2029 })), true);
    assert.deepEqual(pre, ['T6 FB64 d8: inlined lane mutator window not verified TurboFan (status pre 0x2029, post 0x29) -- counts not gated -- fail closed']);
});

test('verdict: two unverified windows -> two lines, in read, store, mutator order', () => {
    const got = fb64D8Verdict('inlined', run({}, statusLines({ 'mutator-post': 0x41, 'read-pre': 0x41 })), true);
    assert.equal(got.length, 2);
    assert.match(got[0], /^T6 FB64 d8: inlined lane read window not verified TurboFan \(status pre 0x41, post 0x29\)/);
    assert.match(got[1], /^T6 FB64 d8: inlined lane mutator window not verified TurboFan \(status pre 0x29, post 0x41\)/);
});

test('verdict: V8 11.3-13.6 layout (forced 0x51, interpreted 0x81) normalizes -> verified, no status line', () => {
    // harness.mjs layout notes: layout 1 forced TurboFan 0x51, interpreted 0x81 (bit 2 dropped, rest shift down one)
    const l = statusLines({ 'read-pre': 0x51, 'read-post': 0x51, 'store-pre': 0x51, 'store-post': 0x51, 'mutator-pre': 0x51, 'mutator-post': 0x51, 'probe-tf': 0x51, 'probe-interp': 0x81 });
    assert.deepEqual(fb64D8Verdict('inlined', run({}, l), true), []);
});

test('verdict: all verified -> exactly the b5526ac lines, byte for byte (inlined counts line)', () => {
    const inl = { read: 23, store: 3, mutator: 0, box: 5, result: true, tail: 'T' };
    const got = fb64D8Verdict('inlined', run(inl, OK), true);
    assert.deepEqual(got, ['T6 FB64 d8: inlined lane read scavenges=23, store scavenges=3, mutator scavenges=0 (each expected <= 2 per 1e6 ops), box control=5 (expected >= 2), result=true -- T']);
});

test('verdict: all verified, inlined harness failure (result false, box 1) -> the same counts line shape', () => {
    const got = fb64D8Verdict('inlined', run({ box: 1, result: false, tail: 'X' }, OK), true);
    assert.deepEqual(got, ['T6 FB64 d8: inlined lane read scavenges=0, store scavenges=0, mutator scavenges=0 (each expected <= 2 per 1e6 ops), box control=1 (expected >= 2), result=false -- X']);
});

test('verdict: all verified, --no-turbo-inlining -> harness line only, counts REPORTED', () => {
    const x = { read: 23, store: 3, mutator: 9, box: 1, result: false, tail: 'T' };
    const got = fb64D8Verdict(INL, run(x, OK), false);
    assert.deepEqual(got, ['T6 FB64 d8: --no-turbo-inlining lane harness not clean: box control=1 (expected >= 2), result=false (read scavenges=23, store scavenges=3, mutator scavenges=9 REPORTED, not gated) -- T']);
});

test('verdict: all verified and clean -> no lines (inlined and --no-turbo-inlining with huge REPORTED counts)', () => {
    assert.deepEqual(fb64D8Verdict('inlined', run({ read: 2, store: 2, mutator: 2, box: 2 }, OK), true), []);
    assert.deepEqual(fb64D8Verdict(INL, run({ read: 900, store: 900, mutator: 900 }, OK), false), []);
});

test('verdict: the isCount line is kept (verified, count undefined) alongside the b5526ac counts line', () => {
    const got = fb64D8Verdict('inlined', run({ read: undefined }, OK), true);
    // !(undefined <= 2) is true, so the old counts line fires first, then the old isCount line
    assert.deepEqual(got, [
        'T6 FB64 d8: inlined lane read scavenges=undefined, store scavenges=0, mutator scavenges=0 (each expected <= 2 per 1e6 ops), box control=5 (expected >= 2), result=true -- T',
        'T6 FB64 d8: inlined lane read / store / mutator window count missing or not a count (read=undefined, store=0, mutator=0) -- fail closed -- T'
    ]);
    const n = fb64D8Verdict(INL, run({ store: -1 }, OK), false);
    assert.deepEqual(n, ['T6 FB64 d8: --no-turbo-inlining lane read / store / mutator window count missing or not a count (read=0, store=-1, mutator=0) -- fail closed -- T']);
});

test('verdict: an UNVERIFIED run gets NO count verdict line, but keeps the isCount line', () => {
    const bad = run({ read: 23, store: 23, mutator: 23, box: 0, result: false }, statusLines({ 'read-post': 0x41 }));
    const got = fb64D8Verdict('inlined', bad, true);
    assert.equal(got.length, 1);
    assert.match(got[0], /read window not verified TurboFan/);
    for (const l of got) assert.ok(!/scavenges=|harness not clean/.test(l), 'count verdict line leaked: ' + l);
    const miss = fb64D8Verdict('inlined', run({ read: undefined }, statusLines({ 'read-post': 0x41 })), true);
    assert.equal(miss.length, 2);
    assert.match(miss[0], /read window not verified TurboFan/);
    assert.match(miss[1], /window count missing or not a count \(read=undefined/);
    // malformed lines: counts are not gated either
    const mal = fb64D8Verdict('inlined', run({ read: 23 }, OK.slice(1)), true);
    assert.equal(mal.length, 1);
    assert.match(mal[0], /\(want 8, got 7\)/);
});

// ---- mutant teeth (ASSERTION 3): each fixture turns a row red when the matching check is dropped ----
// A fixture only the named check catches; the row asserts the line a correct verdict emits.
test('teeth: post-status check -- pre 0x29 / post 0x41 must fail (a pre-only verdict returns [])', () => {
    for (const w of ['read', 'store', 'mutator']) {
        const got = fb64D8Verdict('inlined', run({}, statusLines({ [w + '-post']: 0x41 })), true);
        assert.equal(got.length, 1, w + ' window, post 0x41');
    }
});

test('teeth: 0x2000 check -- 0x2029 carries the TurboFan bit and must still fail (a 0x20-only verdict returns [])', () => {
    for (const k of ['read-pre', 'read-post', 'store-pre', 'store-post', 'mutator-pre', 'mutator-post']) {
        const got = fb64D8Verdict('inlined', run({}, statusLines({ [k]: 0x2029 })), true);
        assert.equal(got.length, 1, k + ' 0x2029');
    }
});

test('teeth: the --no-turbo-inlining status gate -- an unverified window fails with gated=false and counts that would pass', () => {
    // a verdict that gates statuses only when `gated` is true returns [] here
    for (const w of ['read', 'store', 'mutator']) {
        const got = fb64D8Verdict(INL, run({}, statusLines({ [w + '-post']: 0x41 })), false);
        assert.equal(got.length, 1, w);
        assert.ok(got[0].startsWith('T6 FB64 d8: ' + INL + ' lane ' + w + ' window not verified TurboFan'), got[0]);
    }
    assert.equal(fb64D8Verdict(INL, run({}, OK.slice(1)), false).length, 1);
});

// ---- failBlockLines (controls.mjs) ---------------------------------------------------------------
test('failBlockLines: the fixture yields its one foreign T6 FB64 d8 line (first, indentation not required)', () => {
    const got = failBlockLines(BAD_STDERR);
    assert.ok(Array.isArray(got));
    const foreign = got.filter((l) => l.includes('T6 FB64 d8: inlined lane read scavenges='));
    assert.equal(foreign.length, 1);
    assert.match(foreign[0], /store scavenges=10/);
    assert.equal(got.filter((l) => l.includes('T6 B/op: SIGNED lane 0 = 16.000 B/op')).length, 1);
    assert.ok(!got.some((l) => l.startsWith('FAIL T6')), 'the unindented FAIL line is not a block line');
});

test('failBlockLines: the fixture has 29 indented lines; a cap of 5 keeps 5 and a (+24 more) marker', () => {
    const all = BAD_STDERR.split('\n').filter((l) => /^  \S/.test(l));
    assert.equal(all.length, 29);
    assert.equal(failBlockLines(BAD_STDERR, 29).length, 29);      // exactly at the cap: no marker
    assert.ok(!failBlockLines(BAD_STDERR, 29).some((l) => /more\)/.test(l)));
    const cut = failBlockLines(BAD_STDERR, 5);
    assert.equal(cut.length, 6);
    assert.match(cut[5], /\(\+24 more\)/);
    assert.ok(cut[0].includes('T6 FB64 d8: inlined lane read scavenges='));
});

test('failBlockLines: no indented line -> empty', () => {
    assert.deepEqual(failBlockLines('MEASURE x\nFAIL T6\n'), []);
    assert.deepEqual(failBlockLines(''), []);
    // az-d8 review B NIT (m6-m8): only a 2-space indent + non-space is a fail line; bad input fails closed
    assert.deepEqual(failBlockLines('    at x\n\tT\n   \n  \tz\n'), []);
    assert.throws(() => failBlockLines(null), { name: 'TypeError', message: /^failBlockLines: stderr must be a string/ });
    for (const m of [-1, NaN, 1.5, '5', null, Infinity]) assert.throws(() => failBlockLines('', m), RangeError);
});

test('controls-runner.mjs prints `  fail: ` in exactly 2 BAD branches (source count; 0 on the old runner)', () => {
    const code = RUNNER_SRC.split('\n').filter((l) => !/^\s*\/\//.test(l));
    const hits = code.filter((l) => l.includes('  fail: '));
    assert.equal(hits.length, 2, hits.join('\n'));
    assert.ok(hits.every((l) => l.includes('failBlockLines') || /console\.error/.test(l)));
    assert.ok(RUNNER_SRC.includes('failBlockLines'));
});

// az-d8 review A NIT (M3b): fb64D8Lane must hand BOTH runs to the verdict; until the registry control
// fb64-d8-unoptimized lands (group B), this source count is the only thing that sees a dropped call.
test('t6-alloc.mjs fb64D8Lane calls fb64D8Verdict once per run (source count; M3b)', () => {
    const src = readFileSync(new URL('./torture/t6-alloc.mjs', HERE), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    const count = (s) => code.split(s).length - 1;
    assert.equal(count("fb64D8Verdict('inlined', inl, true)"), 1);
    assert.equal(count("fb64D8Verdict('--no-turbo-inlining', noinl, false)"), 1);
    assert.equal(count('fb64D8Verdict('), 2);
});

// ---- live d8 rows (SKIP-safe, mirror t6-alloc.mjs d8Lane's skip rules) ----------------------------
function d8Skip() {
    const bin = process.env.FASTBIT_D8 || join(homedir(), '.jsvu', 'engines', 'v8', 'd8');
    if (!existsSync(bin)) return 'no d8 on this host (' + bin + '; set FASTBIT_D8 or install jsvu v8)';
    let pc = null;
    try { pc = JSON.parse(readFileSync(join(dirname(bin), 'v8_build_config.json'), 'utf8')).pointer_compression; } catch (e) { pc = null; }
    return pc === true ? false : 'd8 at ' + bin + ' is not a pointer-compressed build (pointer_compression=' + pc + ')';
}
const D8_SKIP = d8Skip();

test('live d8: never-mode inlined run -> exactly 3 window-not-verified lines (read, store, mutator)', { skip: D8_SKIP }, async () => {
    const { fb64D8Run } = await import('./torture/t6-alloc.mjs');
    const r = fb64D8Run([], ['never']);
    assert.equal(r.skip, undefined, String(r.skip));
    const got = fb64D8Verdict('inlined', r, true);
    const win = got.filter((l) => /lane (read|store|mutator) window not verified TurboFan/.test(l));
    assert.equal(win.length, 3, got.join('\n'));
    assert.ok(!got.some((l) => /scavenges=|harness not clean/.test(l)), 'no count verdict on an unverified run');
});

test('live d8: --max-opt=2 -> exactly 1 layout line per run (inlined and --no-turbo-inlining)', { skip: D8_SKIP }, async () => {
    const { fb64D8Run } = await import('./torture/t6-alloc.mjs');
    for (const [name, flags, gated] of [['inlined', ['--max-opt=2'], true], [INL, [INL, '--max-opt=2'], false]]) {
        const r = fb64D8Run(flags);
        assert.equal(r.skip, undefined, String(r.skip));
        const got = fb64D8Verdict(name, r, gated);
        const lay = got.filter((l) => l.includes('lane %GetOptimizationStatus layout unknown'));
        assert.equal(lay.length, 1, name + ': ' + got.join('\n'));
    }
});
