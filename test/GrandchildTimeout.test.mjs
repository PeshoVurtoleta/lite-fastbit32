// test/GrandchildTimeout.test.mjs -- ba (PLAN-ba TASK 7, ASSERTIONS A2 + A3): a torture lane's
// grandchild (node child or d8) that hangs, dies or cannot spawn gives one NAMED fail line.
// Every expected string comes from PLAN-ba D2-D4, D7 and A2 / A3 (the bd rows: PLAN-cap-kill). Nothing here needs a real d8:
// FASTBIT_D8 points at a /bin/sh fake. Rows set process.env and restore it; they run one at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as t6 from './torture/t6-alloc.mjs';
import { FOREIGN } from './fixtures/foreign-lines.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const HANG = join(HERE, 'fixtures', 'hang.cjs');
const CAP = '1500';
const LIFE = '60000';   // ms: a child whose cap never fires ends by itself, so the row goes red instead of blocking
const NODE_MAJOR = Number(process.versions.node.split('.')[0]);
const SH_SKIP = process.platform === 'win32' ? 'win32: the fake d8 is a /bin/sh script' : false;
const T7_SKIP = NODE_MAJOR < 20 ? 'Node ' + process.versions.node + ' < 20: t7-soak.mjs imports lite-leak (engines >= 20)' : false;

// ---- helpers ------------------------------------------------------------------
function scratch(t) {
    const d = mkdtempSync(join(tmpdir(), 'fb32-grandchild-'));
    t.after(() => rmSync(d, { recursive: true, force: true }));
    return d;
}
// set (string) or unset (undefined) env keys around fn, then put back what was there
function withEnv(vars, fn) {
    const old = {};
    for (const k of Object.keys(vars)) old[k] = process.env[k];
    const put = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
    try {
        for (const [k, v] of Object.entries(vars)) put(k, v);
        return fn();
    } finally {
        for (const [k, v] of Object.entries(old)) put(k, v);
    }
}
const need = (mod, name) => assert.equal(typeof mod[name], 'function', 'export missing: ' + name);
const newCtx = () => ({ control: {}, measures: {} });
// the line prints the cap the lane READ; the wall time shows the cap reached spawnSync (defaults: 60 / 180 / 300 s)
function capped(fn) {
    const t0 = performance.now();
    const r = fn();
    const ms = performance.now() - t0;
    assert.ok(ms < 30000, 'the 1500 ms cap must reach spawnSync, not only the message: ' + ms.toFixed(0) + ' ms');
    return r;
}

// ---- A2: the three node grandchildren at a 1500 ms cap ----------------------------
// NODE_OPTIONS makes the lane's child block in hang.cjs before its script runs.
const hookOpts = (file) => (process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : '') + '--require=' + JSON.stringify(file);
function hangRow(t, call) {
    const pidfile = join(scratch(t), 'leaf.pid');
    let pid;
    try {
        return capped(() => withEnv({ FASTBIT_TEST_CAP_MS: CAP, NODE_OPTIONS: hookOpts(HANG), HANG_PIDFILE: pidfile, HANG_IGNORE_TERM: undefined, HANG_MS: LIFE }, call));
    } finally {
        // a missing pidfile is not a failure: node start can take longer than the cap on a loaded host
        if (!existsSync(pidfile)) t.diagnostic('no pidfile: the child was capped before hang.cjs wrote it');
        else {
            pid = Number(readFileSync(pidfile, 'utf8'));
            let code = 'alive';
            try { process.kill(pid, 0); } catch (e) { code = e.code; }
            if (code === 'alive') process.kill(pid, 'SIGKILL');
            assert.equal(code, 'ESRCH', 'capped child ' + pid + ' must be gone');
        }
    }
}

// the control expects are tested against FOREIGN, so the line a lane prints (at its default cap) must be in it
const inForeign = (line, cap) => assert.ok(FOREIGN.includes(line.replace('after 1500 ms', 'after ' + cap + ' ms')), 'not in foreign-lines.mjs: ' + line);

test('A2: FB32 noinline lane: a hung child is one "timed out" line', (t) => {
    need(t6, 'fb32NoinlineLane');
    const fails = [];
    hangRow(t, () => t6.fb32NoinlineLane(newCtx(), fails));
    assert.deepStrictEqual(fails, ['T6 FB32 noinline: child timed out after 1500 ms (killed by SIGKILL) -- fail closed']);
    inForeign(fails[0], 180000);
});

test('A2: FB64 noinline lane: a hung child is one "timed out" line', (t) => {
    need(t6, 'fb64NoinlineLane');
    const fails = [];
    hangRow(t, () => t6.fb64NoinlineLane(newCtx(), fails));
    assert.deepStrictEqual(fails, ['T6 FB64 noinline: child timed out after 1500 ms (killed by SIGKILL) -- fail closed']);
    inForeign(fails[0], 180000);
});

test('A2: T7 frame-pin lane: a hung child is one "timed out" line', { skip: T7_SKIP }, async (t) => {
    const t7 = await import('./torture/t7-soak.mjs');
    need(t7, 'framePinLane');
    const fails = hangRow(t, () => t7.framePinLane(newCtx()));
    assert.deepStrictEqual(fails, ['T7 frame-pin lane: child timed out after 1500 ms (killed by SIGKILL) -- fail closed']);
    inForeign(fails[0], 300000);
});

// ---- A3: the d8 grandchild, faked ---------------------------------------------
// Clean run, in the print order of test/torture/d8-fb64.mjs: per window STATUS pre, MARK begin,
// MARK end, STATUS post; the box window holds 2 Scavenge lines (the box control needs >= 2);
// then the two probes, then RESULT (the fb64-d8-golden.json line). Status words are decimal,
// V8 14 layout: 41 = 0x29 forced TurboFan, 65 = 0x41 interpreted.
const RESULT = 'RESULT ok=true lo=1073741824 hi=-1073741825 reads=1200000 stores=1200000 muts=1200000 ' +
    'sink=150000000,3600000,1200000,1200000,3600000,1200000,3000000,76800000,1200000';
const CLEAN_OUT = [
    ...['read', 'store', 'mutator'].flatMap((w) => ['STATUS ' + w + '-pre 41', 'MARK begin ' + w, 'MARK end', 'STATUS ' + w + '-post 41']),
    'MARK begin box',
    '[1:0x1] 1 ms: Scavenge 1.0 (2.0) -> 1.0 (2.0) MB',
    '[1:0x1] 2 ms: Scavenge 1.0 (2.0) -> 1.0 (2.0) MB',
    'MARK end',
    'STATUS probe-tf 41',
    'STATUS probe-interp 65',
    RESULT,
];
const CLEAN = "cat <<'EOF'\n" + CLEAN_OUT.join('\n') + '\nEOF';
const SILENT_OK = 'exit 0';
const SILENT_3 = 'exit 3';
const SLEEP = 'exec sleep ' + LIFE / 1000;   // exec: the cap's SIGKILL hits the sleep itself, no orphan

// A fake pointer-compressed d8: `inl` / `noinl` are the shell text of the two runs.
// Each start appends one line (its argv) to the log.
function fakeD8(t, inl, noinl = inl, mode = 0o755) {
    const dir = scratch(t);
    const bin = join(dir, 'd8');
    const log = join(dir, 'argv.log');
    writeFileSync(bin, [
        '#!/bin/sh',
        'echo "$*" >> \'' + log + '\'',
        'case " $* " in',
        '*" --no-turbo-inlining "*)',
        noinl,
        ';;',
        '*)',
        inl,
        ';;',
        'esac',
        '',
    ].join('\n'));
    chmodSync(bin, mode);
    writeFileSync(join(dir, 'v8_build_' + 'config.json'), '{"pointer_compression":true}');
    return { bin, starts: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
}
// one fb64D8Lane call against the fake; cap undefined = the lane's own default
function d8Row(fake, cap) {
    const ctx = newCtx();
    const fails = [];
    withEnv({ FASTBIT_D8: fake.bin, FASTBIT_TEST_CAP_MS: cap }, () => t6.fb64D8Lane(ctx, fails));
    return { ctx, fails };
}
const noRecord = (ctx, key) => assert.ok(!(key in ctx.measures), 'ctx.measures.' + key + ' must not be set on a fail');
const INL = 'T6 FB64 d8: inlined lane ';
const NOINL_EXIT3 = 'T6 FB64 d8: --no-turbo-inlining lane d8 exited 3: (empty tail) -- fail closed';

test('A3 control: two clean fake d8 runs give no fail line and record both', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, CLEAN);
    const { ctx, fails } = d8Row(fake);
    assert.deepStrictEqual(fails, []);
    assert.deepStrictEqual(Object.keys(ctx.measures.fb64D8), ['inl', 'noinl']);
    for (const x of [ctx.measures.fb64D8.inl, ctx.measures.fb64D8.noinl]) {
        assert.deepStrictEqual([x.read, x.store, x.mutator, x.box, x.result], [0, 0, 0, 2, true]);
    }
    const starts = fake.starts();
    assert.equal(starts.length, 2, 'two d8 runs');
    assert.deepStrictEqual(starts.map((a) => a.includes('--no-turbo-inlining')), [false, true]);
});

test('A3: d8 hangs: one inlined "timed out" line, no second run', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, SLEEP);
    const { ctx, fails } = capped(() => d8Row(fake, CAP));
    assert.deepStrictEqual(fails, [INL + 'd8 timed out after 1500 ms (killed by SIGKILL): (empty tail) -- fail closed']);
    noRecord(ctx, 'fb64D8');
    // <= 1, not 1: a loaded host can cap the shell before it writes its log line
    assert.ok(fake.starts().length <= 1, 'the second run must not start');
});

test('A3: d8 exits 3 silently: one inlined "exited 3" line with (empty tail)', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, SILENT_3);
    const { ctx, fails } = d8Row(fake);
    assert.deepStrictEqual(fails, [INL + 'd8 exited 3: (empty tail) -- fail closed']);
    noRecord(ctx, 'fb64D8');
    assert.equal(fake.starts().length, 1, 'the second run must not start');
});

test('A3: d8 prints two lines and exits 3: the line carries the tail', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, 'echo l1\necho l2\nexit 3');
    const { ctx, fails } = d8Row(fake);
    assert.deepStrictEqual(fails, [INL + 'd8 exited 3: l1 | l2 -- fail closed']);
    noRecord(ctx, 'fb64D8');
    assert.equal(fake.starts().length, 1, 'the second run must not start');
});

test('A3: d8 writes its reason only to stderr and exits 3: the line carries it', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const { ctx, fails } = d8Row(fakeD8(t, 'echo why >&2\nexit 3'));
    assert.deepStrictEqual(fails, [INL + 'd8 exited 3: why -- fail closed']);
    noRecord(ctx, 'fb64D8');
});

test('A3: d8 is not executable: one inlined "spawn error EACCES" line', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, CLEAN, CLEAN, 0o644);
    const { ctx, fails } = d8Row(fake);
    assert.equal(fails.length, 1, JSON.stringify(fails));
    assert.match(fails[0], /^T6 FB64 d8: inlined lane d8 spawn error EACCES/);
    noRecord(ctx, 'fb64D8');
});

test('A3: clean inlined run, --no-turbo-inlining run exits 3: only the second lane line', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, CLEAN, SILENT_3);
    const { ctx, fails } = d8Row(fake);
    assert.deepStrictEqual(fails, [NOINL_EXIT3]);
    noRecord(ctx, 'fb64D8');
    assert.equal(fake.starts().length, 2);
});

test('A3: inlined run exits 0 silently, --no-turbo-inlining run exits 3: two verdict lines then the lane line', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, SILENT_OK, SILENT_3);
    const { ctx, fails } = d8Row(fake);
    // the two inlined lines are fb64-d8-verdict.mjs on an empty run: its tail is '', so both end '-- '
    assert.deepStrictEqual(fails, [
        INL + 'status lines missing or malformed (want 8, got 0) -- TurboFan not verified, counts not gated -- fail closed -- ',
        INL + 'read / store / mutator window count missing or not a count (read=undefined, store=undefined, mutator=undefined) -- fail closed -- ',
        NOINL_EXIT3,
    ]);
    noRecord(ctx, 'fb64D8');
    assert.equal(fake.starts().length, 2);
});

// A complete clean output does not excuse a non-zero exit: with no exit check these give 0 lines.
// The expected tail is the lane's filter (frozen t6-alloc.mjs d8Lane) applied to what the fake
// prints: drop empty, Scavenge, STATUS and the developer-features banner lines, keep the last 3.
const tailOf = (lines) => lines
    .filter((l) => l && !l.includes('Scavenge') && !l.startsWith('STATUS ') && !l.startsWith('V8 is running with developer-only features'))
    .slice(-3).join(' | ');

test('A3: d8 prints a clean run then exits 3: one inlined "exited 3" line, not a pass', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, CLEAN + '\nexit 3', CLEAN);
    const { ctx, fails } = d8Row(fake);
    assert.deepStrictEqual(fails, [INL + 'd8 exited 3: ' + tailOf(CLEAN_OUT) + ' -- fail closed']);
    noRecord(ctx, 'fb64D8');
    assert.equal(fake.starts().length, 1, 'the second run must not start');
});

// Clean FastBit1024 run in the print order of test/torture/d8-loadfrom.mjs.
// STATUS words (az-d8-2, PLAN-azd82 TASK 6 / A2): 41 = 0x29 forced TurboFan, 65 = 0x41 interpreted.
const LOADFROM_OUT = [
    'STATUS loadFrom-pre 41',
    'STATUS method-pre 41',
    'MARK begin loadFrom',
    'MARK end',
    'STATUS loadFrom-post 41',
    'STATUS method-post 41',
    'MARK begin box',
    '[1:0x1] 1 ms: Scavenge 1.0 (2.0) -> 1.0 (2.0) MB',
    '[1:0x1] 2 ms: Scavenge 1.0 (2.0) -> 1.0 (2.0) MB',
    'MARK end',
    'STATUS probe-tf 41',
    'STATUS probe-interp 65',
    'RESULT size=7 want=7 sink=0',
];
const LOADFROM = "cat <<'EOF'\n" + LOADFROM_OUT.join('\n') + '\nEOF';
function fb1024Row(fake, cap) {
    const ctx = newCtx();
    const fails = [];
    withEnv({ FASTBIT_D8: fake.bin, FASTBIT_TEST_CAP_MS: cap }, () => t6.fb1024D8Row(ctx, fails));
    return { ctx, fails };
}

test('A3: fb1024D8Row, a clean run then exit 3: one "d8 exited 3" line, no record', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const fake = fakeD8(t, LOADFROM + '\nexit 3');
    const { ctx, fails } = fb1024Row(fake);
    assert.deepStrictEqual(fails, ['T6 FB1024 img: d8 lane d8 exited 3: ' + tailOf(LOADFROM_OUT) + ' -- fail closed']);
    noRecord(ctx, 'fb1024ImgD8');
    assert.equal(fake.starts().length, 1);
});

test('A3 control: fb1024D8Row, the same output with exit 0 gives no line and records it', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const fake = fakeD8(t, LOADFROM);
    const { ctx, fails } = fb1024Row(fake);
    assert.deepStrictEqual(fails, []);
    const d = ctx.measures.fb1024ImgD8;
    assert.deepStrictEqual([d.loads, d.box, d.result], [0, 2, true]);
    assert.equal(fake.starts().length, 1);
});

// ---- a malformed cap: no child is started ------------------------------------
test('cap "12x": the T7 frame-pin lane returns one "child not started" line', { skip: T7_SKIP }, async (t) => {
    const t7 = await import('./torture/t7-soak.mjs');
    need(t7, 'framePinLane');
    const fails = withEnv({ FASTBIT_TEST_CAP_MS: '12x' }, () => t7.framePinLane(newCtx()));
    assert.deepStrictEqual(fails, ['T7 frame-pin lane: child not started: FASTBIT_TEST_CAP_MS="12x" is not a positive integer (ms) -- fail closed']);
});

test('cap "12x": the three T6 child lanes throw RangeError, the d8 is never started', { skip: SH_SKIP }, (t) => {
    for (const name of ['fb64D8Lane', 'fb32NoinlineLane', 'fb64NoinlineLane']) need(t6, name);
    const fake = fakeD8(t, CLEAN);
    const ctx = newCtx();
    const threw = { name: 'RangeError', message: /FASTBIT_TEST_CAP_MS/ };
    withEnv({ FASTBIT_D8: fake.bin, FASTBIT_TEST_CAP_MS: '12x' }, () => {
        assert.throws(() => t6.fb64D8Lane(ctx, []), threw, 'fb64D8Lane');
        assert.throws(() => t6.fb32NoinlineLane(ctx, []), threw, 'fb32NoinlineLane');
        assert.throws(() => t6.fb64NoinlineLane(ctx, []), threw, 'fb64NoinlineLane');
    });
    noRecord(ctx, 'fb64D8');
    assert.equal(fake.starts().length, 0, 'no d8 run');
});

test('A3: fb1024D8Row on a hung d8: one "d8 lane ... timed out" line, no record, no count line', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const fake = fakeD8(t, SLEEP);
    const ctx = newCtx();
    const fails = [];
    capped(() => withEnv({ FASTBIT_D8: fake.bin, FASTBIT_TEST_CAP_MS: CAP }, () => t6.fb1024D8Row(ctx, fails)));
    assert.deepStrictEqual(fails, ['T6 FB1024 img: d8 lane d8 timed out after 1500 ms (killed by SIGKILL): (empty tail) -- fail closed']);
    noRecord(ctx, 'fb1024ImgD8');
});

// ---- az-d8-2: the FastBit1024 lane counts only verified TurboFan windows -------
// Expected lines are PLAN-azd82 A3, written by hand. No hang row here, so no new capped() use.
const heredoc = (lines) => "cat <<'EOF'\n" + lines.join('\n') + '\nEOF';
const scav = (n) => Array.from({ length: n }, (_, i) => '[1:0x1] ' + i + ' ms: Scavenge 1.0 (2.0) -> 1.0 (2.0) MB');
// n Scavenge lines inside the loadFrom window
const inWindow = (lines, n) => {
    const at = lines.indexOf('MARK begin loadFrom') + 1;
    return [...lines.slice(0, at), ...scav(n), ...lines.slice(at)];
};
const P1024 = 'T6 FB1024 img: d8 lane ';
const countLine = (loads, tail) => P1024 + 'loadFrom scavenges=' + loads + ' (expected <= 2 per 1e6), box control=2 (expected >= 2), result=true -- ' + tail;

test('az-d8-2: fb1024D8Row, a run with no STATUS lines is one "want 6, got 0" line, not a pass', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const out = LOADFROM_OUT.filter((l) => !l.startsWith('STATUS '));
    const { fails } = fb1024Row(fakeD8(t, heredoc(out)));
    assert.deepStrictEqual(fails, [P1024 + 'status lines missing or malformed (want 6, got 0) -- TurboFan not verified, counts not gated -- fail closed -- ' + tailOf(out)]);
});

test('az-d8-2: fb1024D8Row, loadFrom-post 65 with 3 window scavenges gives only the window line (no count line)', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const out = inWindow(LOADFROM_OUT.map((l) => (l === 'STATUS loadFrom-post 41' ? 'STATUS loadFrom-post 65' : l)), 3);
    const { fails } = fb1024Row(fakeD8(t, heredoc(out)));
    assert.deepStrictEqual(fails, [P1024 + 'loadFrom window not verified TurboFan (status pre 0x29, post 0x41) -- counts not gated -- fail closed']);
});

// regression pin: green on the unit-ba tree too (the :657 count line must survive byte for byte)
test('az-d8-2: fb1024D8Row, verified statuses with 3 window scavenges gives the old count line', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const out = inWindow(LOADFROM_OUT, 3);
    const { ctx, fails } = fb1024Row(fakeD8(t, heredoc(out)));
    assert.deepStrictEqual(fails, [countLine(3, tailOf(out))]);
    assert.equal(ctx.measures.fb1024ImgD8.loads, 3);
});

test('az-d8-2: the fb1024D8Unoptimized control ends the d8 argv with "-- never"; without it there is no "--"', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const argvFor = (control) => {
        const fake = fakeD8(t, LOADFROM);
        const ctx = newCtx();
        Object.assign(ctx.control, control);
        withEnv({ FASTBIT_D8: fake.bin, FASTBIT_TEST_CAP_MS: undefined }, () => t6.fb1024D8Row(ctx, []));
        const starts = fake.starts();
        assert.equal(starts.length, 1, 'one d8 run');
        return starts[0].split(' ');
    };
    const never = argvFor({ fb1024D8Unoptimized: true });
    assert.deepStrictEqual(never.slice(-2), ['--', 'never'], never.join(' '));
    assert.ok(never.includes('--allow-natives-syntax'), never.join(' '));
    const normal = argvFor({});
    assert.ok(!normal.includes('--') && !normal.includes('never'), normal.join(' '));
    assert.ok(normal.includes('--allow-natives-syntax'), normal.join(' '));
});

test('az-d8-2: over 1 MiB of d8 output is still counted (count line, not a spawn error)', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb1024D8Row');
    const out = inWindow(LOADFROM_OUT, 30000);
    const file = join(scratch(t), 'out.txt');
    writeFileSync(file, out.join('\n') + '\n');
    assert.ok(readFileSync(file).length > (1 << 20), 'fixture must pass the 1 MiB spawnSync default');
    const { fails } = fb1024Row(fakeD8(t, "cat '" + file + "'"));
    assert.deepStrictEqual(fails, [countLine(30000, tailOf(out))]);
});

// ---- bd (D-ba-1): the cap kills a child that ignores SIGTERM -----------------------
// Rungs of [cap, child life] ms; the second runs only when the child was capped before it was
// armed (SIGTERM ignored and survived once). The child ends by itself after its life, so a cap
// that does not kill it shows as wall >= life and leaves no orphan.
function ignoresTermRow(t, call, line) {
    for (const [cap, life] of [[1500, 12000], [6000, 18000]]) {
        const armed = join(scratch(t), 'armed.pid');
        const t0 = performance.now();
        const fails = call(String(cap), life, armed);
        const ms = performance.now() - t0;
        assert.ok(ms < life, 'the child outlived the ' + cap + ' ms cap: wall ' + ms.toFixed(0) + ' ms, child life ' + life + ' ms');
        assert.deepStrictEqual(fails, [line(cap)]);
        if (existsSync(armed)) {
            const pid = Number(readFileSync(armed, 'utf8'));
            assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, 'capped child ' + pid + ' must be gone');
            return;
        }
        t.diagnostic('not armed: the child was capped at ' + cap + ' ms before it ignored SIGTERM');
    }
    assert.fail('coverage: the child was never armed, not even at a 6000 ms cap');
}

test('bd: FB32 noinline lane: a child that ignores SIGTERM is killed at the cap', (t) => {
    need(t6, 'fb32NoinlineLane');
    ignoresTermRow(t, (cap, life, armed) => {
        const fails = [];
        withEnv({ FASTBIT_TEST_CAP_MS: cap, NODE_OPTIONS: hookOpts(HANG), HANG_PIDFILE: armed, HANG_IGNORE_TERM: '1', HANG_MS: String(life) },
            () => t6.fb32NoinlineLane(newCtx(), fails));
        return fails;
    }, (cap) => 'T6 FB32 noinline: child timed out after ' + cap + ' ms (killed by SIGKILL) -- fail closed');
});

test('bd: d8 lane: a d8 that ignores SIGTERM is killed at the cap', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    ignoresTermRow(t, (cap, life, armed) => d8Row(fakeD8(t, [
        "trap '' TERM",
        'kill -TERM $$',
        "echo $$ > '" + armed + ".tmp'",
        "mv '" + armed + ".tmp' '" + armed + "'",
        'exec sleep ' + life / 1000,   // keeps the pid and the ignored SIGTERM; ends by itself after its life
    ].join('\n')), cap).fails, (cap) => INL + 'd8 timed out after ' + cap + ' ms (killed by SIGKILL): (empty tail) -- fail closed');
});

// ---- bd: a SIGKILL before the cap is not a timeout ----------------------------------
// The node lanes' hook: SIGKILL itself; the bounded wait only keeps the lane script from starting first.
function selfKill(t, call) {
    const hook = join(scratch(t), 'self-kill.cjs');
    writeFileSync(hook, "process.kill(process.pid, 'SIGKILL');\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);\n");
    return withEnv({ FASTBIT_TEST_CAP_MS: undefined, NODE_OPTIONS: hookOpts(hook) }, call);
}

test('bd: d8 prints a clean run then dies by SIGKILL: "killed by SIGKILL (not the cap)", not a timeout', { skip: SH_SKIP }, (t) => {
    need(t6, 'fb64D8Lane');
    const fake = fakeD8(t, CLEAN + '\nkill -9 $$', CLEAN);
    const { ctx, fails } = d8Row(fake);
    assert.deepStrictEqual(fails, [INL + 'd8 killed by SIGKILL (not the cap): ' + tailOf(CLEAN_OUT) + ' -- fail closed']);
    noRecord(ctx, 'fb64D8');
    assert.equal(fake.starts().length, 1, 'the second run must not start');
});

test('bd: FB32 and FB64 noinline lanes: a child that dies by SIGKILL is "exited null", not a timeout', (t) => {
    for (const name of ['fb32NoinlineLane', 'fb64NoinlineLane']) need(t6, name);
    const fails = [];
    selfKill(t, () => { t6.fb32NoinlineLane(newCtx(), fails); t6.fb64NoinlineLane(newCtx(), fails); });
    // the trailing space is the empty tail
    assert.deepStrictEqual(fails, [
        'T6 FB32 noinline: child exited null (signal SIGKILL) -- fail closed: ',
        'T6 FB64 noinline: child exited null (signal SIGKILL) -- fail closed: ',
    ]);
    for (const f of fails) inForeign(f);
});

test('bd: T7 frame-pin lane: a child that dies by SIGKILL is "exit null signal SIGKILL", not a timeout', { skip: T7_SKIP }, async (t) => {
    const t7 = await import('./torture/t7-soak.mjs');
    need(t7, 'framePinLane');
    const fails = selfKill(t, () => t7.framePinLane(newCtx()));
    // the tail is not pinned: Node 20 / 22 print a --jitless flag warning on the child's stderr
    assert.equal(fails.length, 2, JSON.stringify(fails));
    assert.match(fails[0], /^T7 frame-pin lane: child exit null signal SIGKILL \(stderr tail: .*\) -- fail closed$/);
    assert.equal(fails[1], 'T7 frame-pin lane: child printed no parsable RESULT line -- fail closed');
});
