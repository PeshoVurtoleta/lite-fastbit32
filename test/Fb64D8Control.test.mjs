// test/Fb64D8Control.test.mjs -- unit bb-g, batch B3. The registry control fb64-d8-unoptimized (ASSERTIONS A2),
// its runner SKIP branch (A3) and the shared d8 probe parity (A5). Expected values come from the plan
// (PLAN-g.md ASSERTIONS / DECISIONS / ADDENDA A1, A3) and from the fb64D8Verdict fail strings (fb64-d8-verdict.mjs:60,76),
// written out by hand below; nothing is copied from what the new code returns.
//
// Revert behaviour on HEAD (0b94d14): there is no control and no d8-probe.mjs, so the A2 rows fail (named
// assertion), the A3 row fails (the runner exits 2: unknown control) and the A5 rows fail (import error is
// avoided: d8-probe is loaded dynamically so each row fails on its own).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as C from './torture/controls.mjs';
import { checkControlsLog } from './nightly/soak-lane.mjs';

const NAME = 'fb64-d8-unoptimized';
const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = join(HERE, 'torture', 'controls-runner.mjs');
const V8_MAJOR = Number(process.versions.v8.split('.')[0]);
const OLD_T6 = V8_MAJOR < 14 ? 'V8 ' + process.versions.v8 + ' < 14: the T6 floor SKIP takes precedence over the d8 SKIP (plan DECISIONS)' : false;
const RUNNER_CAP_MS = 120000; // the forced skip spawns nothing heavy (~1 s); named cap, never unbounded
const TORTURE_FLAGS = ['--allow-natives-syntax', '--expose-gc', '--min-semi-space-size=4', '--max-semi-space-size=4'];

const clean = (re) => new RegExp(re.source, re.flags.replace(/[gy]/g, ''));
const hit = (re, s) => clean(re).test(s);

// ---- the 6 window lines, written by hand from fb64-d8-verdict.mjs:60/:76 ------------------------------
// 'T6 FB64 d8: <run> lane <window> window not verified TurboFan (status pre 0x.., post 0x..) -- counts not gated -- fail closed'
// Status words are hex (ADDENDUM A1: the digits are not pinned); runs are 'inlined' and '--no-turbo-inlining'.
const RUNS = ['inlined', '--no-turbo-inlining'];
const WINDOWS = ['read', 'store', 'mutator'];
const line = (run, w, pre = '0x1', post = '0x4001') =>
    'T6 FB64 d8: ' + run + ' lane ' + w + ' window not verified TurboFan (status pre ' + pre + ', post ' + post + ') -- counts not gated -- fail closed';
const SIX = [];
for (const r of RUNS) for (const w of WINDOWS) SIX.push(line(r, w));
const blk = (lines) => 'FAIL T6\n' + lines.map((l) => '  ' + l).join('\n') + (lines.length ? '\n' : '');
const expectOf = () => {
    const c = C.CONTROLS[NAME];
    assert.ok(c, 'CONTROLS has no ' + NAME + ' (red on HEAD)');
    assert.ok(c.expect instanceof RegExp, 'no RegExp expect: any failure would read ok');
    return c.expect;
};

// Same FOREIGN list as ControlsExpect.test.mjs (a grandchild / lane failure that is not the control's own reason).
const FOREIGN = [
    'T6 FB64 noinline: child spawn error ETIMEDOUT spawnSync node ETIMEDOUT (timeout 180000 ms, signal SIGTERM) -- fail closed',
    'T6 FB32 noinline: child spawn error ETIMEDOUT spawnSync node ETIMEDOUT (timeout 180000 ms, signal SIGTERM) -- fail closed',
    'T7: frame-pin lane child spawn error ETIMEDOUT spawnSync node ETIMEDOUT (timeout 300000 ms, signal SIGTERM) -- fail closed',
    'T6 FB64 noinline: child timed out after 180000 ms (killed by SIGTERM) -- fail closed',
    'T6 FB32 noinline: child timed out after 180000 ms (killed by SIGTERM) -- fail closed',
    'T7: frame-pin lane child timed out after 300000 ms (killed by SIGTERM) -- fail closed',
    'T6 FB64 noinline: timed out after 180000 ms',
    'T6 FB64 noinline: child exited 70 -- fail closed: ',
    'T6 FB1024 img: lanes threw TypeError: x is not a function',
    'T7: FastBit64 retention row threw TypeError: x is not a function'
];

describe('bb-g A2: CONTROLS[fb64-d8-unoptimized].expect', () => {
    it('is registered: non-cheap, tiers [T6], d8: true, listed in CONTROL_NAMES and D8_CONTROL_NAMES', () => {
        const c = C.CONTROLS[NAME];
        assert.ok(c, 'no control (red on HEAD)');
        assert.equal(c.cheap, false);
        assert.deepEqual(c.tiers, ['T6']);
        assert.equal(c.d8, true);           // mutant: d8 flag dropped -> the runner would spawn d8 work on every host
        assert.ok(C.CONTROL_NAMES.includes(NAME));
        assert.ok(Array.isArray(C.D8_CONTROL_NAMES) && C.D8_CONTROL_NAMES.includes(NAME), 'D8_CONTROL_NAMES lists it');
        // every control flagged d8: true is in D8_CONTROL_NAMES and vice versa (frozen list cannot drift)
        const flagged = Object.keys(C.CONTROLS).filter((n) => C.CONTROLS[n].d8 === true).sort();
        assert.deepEqual([...C.D8_CONTROL_NAMES].sort(), flagged);
        assert.equal(Object.isFrozen(C.D8_CONTROL_NAMES), true, 'D8_CONTROL_NAMES is frozen');
    });

    it('accepts the 6-line block alone and after a MEASURE preamble', () => {
        const e = expectOf();
        assert.ok(hit(e, blk(SIX)), 'own block rejected');                                       // mutant: expect too strict / a form mistyped
        assert.ok(hit(e, 'MEASURE T6 something = 0.000 B/op\n' + blk(SIX)), 'rejected after a MEASURE preamble');
    });

    it('status words match 0x[0-9a-f]{1,8} each (ADDENDUM A1): host-dependent words stay accepted, non-hex rejected', () => {
        const e = expectOf();
        const lines = SIX.map((l, i) => l.replace('0x1,', ['0x0,', '0x20,', '0x2029,', '0xdeadbeef,', '0x1,', '0xff,'][i]).replace('0x4001)', ['0x1)', '0x4021)', '0x6029)', '0x4001)', '0x2)', '0xabcdef12)'][i]));
        assert.ok(hit(e, blk(lines)), 'varied hex words rejected');                              // mutant: pinned to 0x1 / 0x4001 (the az host-load lesson)
        assert.ok(!hit(e, blk(SIX.map((l, i) => i === 0 ? l.replace('0x1,', 'zz,') : l))), 'non-hex word accepted');       // mutant: \S+ for the word
        assert.ok(!hit(e, blk(SIX.map((l, i) => i === 0 ? l.replace('0x1,', '0x123456789,') : l))), '9-digit word accepted'); // mutant: {1,} unbounded
        assert.ok(!hit(e, blk(SIX.map((l, i) => i === 0 ? l.replace('0x1,', '0x,') : l))), 'empty word accepted');           // mutant: {0,8}
    });

    it('rejects each 5-line subset (6 / 6), the 3-line inlined-only and noinline-only blocks, and ""', () => {
        const e = expectOf();
        for (let i = 0; i < 6; i++) {
            const sub = SIX.filter((_, j) => j !== i);
            assert.ok(!hit(e, blk(sub)), 'accepted without line ' + SIX[i]);                     // mutant: that form dropped / optional
        }
        assert.ok(!hit(e, blk(SIX.slice(0, 3))), 'accepted inlined-only (3 lines)');             // mutant: never reached only the inlined run
        assert.ok(!hit(e, blk(SIX.slice(3))), 'accepted noinline-only (3 lines)');               // mutant: never reached only the noinl run
        assert.ok(!hit(e, ''), 'accepted empty stderr');
        assert.ok(!hit(e, 'FAIL T6\n'), 'accepted a bare FAIL T6');
    });

    it('rejects a mis-named, altered, or other-tier window line (a duplicated line is NOT pinned: the spec names no count)', () => {
        const e = expectOf();
        assert.ok(!hit(e, blk(SIX.map((l, i) => i === 0 ? l.replace('lane read', 'lane write') : l))), 'accepted window name write');
        assert.ok(!hit(e, blk(SIX.map((l, i) => i === 0 ? l.replace('d8: inlined', 'd8: unoptimized') : l))), 'accepted run name unoptimized');
        assert.ok(!hit(e, blk(SIX.map((l, i) => i === 0 ? l.replace('-- counts not gated', '-- counts gated') : l))), 'accepted altered tail text');
        assert.ok(!hit(e, blk(SIX).replace('FAIL T6', 'FAIL T7')), 'accepted FAIL T7');
    });

    it('rejects foreign-only stderr for every FOREIGN entry, and the 6-line block plus any FOREIGN line (' + FOREIGN.length + ' x 3 placements)', () => {
        const e = expectOf();
        for (const f of FOREIGN) {
            assert.ok(!hit(e, 'FAIL T6\n  ' + f + '\n'), 'matched foreign-only: ' + f);                 // mutant: NO_FOREIGN / required forms dropped
            assert.ok(!hit(e, blk([f, ...SIX])), 'accepted leading foreign line: ' + f);               // mutant: exclusivity lost (own reason not enforced)
            assert.ok(!hit(e, blk([...SIX, f])), 'accepted trailing foreign line: ' + f);
            assert.ok(!hit(e, blk([...SIX.slice(0, 3), f, ...SIX.slice(3)])), 'accepted middle foreign line: ' + f);
        }
    });

    it('rejects the verdict\'s other failure lines (counts / layout / malformed status) in place of or beside the window lines', () => {
        const e = expectOf();
        const other = [
            'T6 FB64 d8: inlined lane status lines missing or malformed (want 8, got 0) -- TurboFan not verified, counts not gated -- fail closed -- t',
            'T6 FB64 d8: inlined lane %GetOptimizationStatus layout unknown (probe-tf raw 0x0, probe-interp raw 0x0) -- TurboFan not verified, counts not gated -- fail closed',
            'T6 FB64 d8: inlined lane read scavenges=9, store scavenges=0, mutator scavenges=0 (each expected <= 2 per 1e6 ops), box control=5 (expected >= 2), result=true'
        ];
        for (const o of other) {
            assert.ok(!hit(e, blk([...SIX, o])), 'accepted beside the block: ' + o.slice(0, 60));     // mutant: onlyLines loosened (control fails for another verdict reason)
            assert.ok(!hit(e, blk([o])), 'accepted alone: ' + o.slice(0, 60));
        }
    });

    it('every non-cheap expect (this one included) rejects "" and each foreign-only stderr; nonCheapNoExpect stays []', () => {
        const e = expectOf();
        assert.ok(!hit(e, ''));
        const lacking = Object.keys(C.CONTROLS).filter((n) => C.CONTROLS[n].cheap !== true && !(C.CONTROLS[n].expect instanceof RegExp));
        assert.deepEqual(lacking, []);
    });
});

describe('bb-g A3: controls-runner prints a named d8 SKIP when there is no d8', () => {
    it('FASTBIT_D8 = a missing path: exit 0, exact stdout, exactly one named SKIP line, no exit= line, checkControlsLog clean', { skip: OLD_T6, timeout: RUNNER_CAP_MS + 10000 }, () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb64d8ctl-'));
        try {
            const missing = join(dir, 'no', 'such', 'd8');
            const env = { ...process.env, FASTBIT_D8: missing };
            for (const k of ['NODE_OPTIONS', 'TORTURE_SEED', 'TORTURE_CONTROL', 'TORTURE_FAST', 'FASTBIT_CONTROL_CAP_MS', 'FASTBIT_CRASH_SCRIPT', 'FASTBIT_CRASH_MARK']) delete env[k];
            const r = spawnSync(process.execPath, [...TORTURE_FLAGS, RUNNER, NAME], { env, encoding: 'utf8', timeout: RUNNER_CAP_MS, maxBuffer: 1 << 26 });
            if (r.error && r.error.code === 'ETIMEDOUT') assert.fail('timed out after ' + RUNNER_CAP_MS + ' ms');
            assert.strictEqual(r.error, undefined, 'spawn error: ' + (r.error && r.error.message));
            assert.strictEqual(r.signal, null, 'killed by signal ' + r.signal);
            assert.strictEqual(r.status, 0, 'exit ' + r.status + ' (HEAD: 2, unknown control): ' + r.stderr);                    // mutant: no d8 SKIP branch (child spawned, BAD, exit 1)
            assert.strictEqual(r.stdout, 'controls ok (1 d8 controls skipped: no pointer-compressed d8)\n');
            const mine = r.stderr.split('\n').filter((l) => l.includes('[control ' + NAME + ']'));
            const skips = mine.filter((l) => /\] SKIP /.test(l));
            assert.deepEqual(skips, ['[control ' + NAME + '] SKIP tiers=T6: d8 SKIP: no d8 on this host (' + missing + '; set FASTBIT_D8 or install jsvu v8)']);
            assert.deepEqual(mine.filter((l) => /exit=/.test(l)), [], 'a SKIP must not also print an exit= line (the child was spawned)'); // mutant: spawn-then-skip
            assert.ok(!/-> BAD|misbehaved/.test(r.stderr), r.stderr);
            // the output must satisfy the workflow's own parser: a runner/parser format drift is red here
            assert.deepEqual(checkControlsLog(r.stdout + r.stderr, [NAME], { d8: 'skip', d8Names: [NAME] }), []);
            // and the parser must reject the same output when the leg claims d8 ran (teeth on the pair)
            assert.ok(checkControlsLog(r.stdout + r.stderr, [NAME], { d8: 'ran', d8Names: [NAME] }).length >= 1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

// ---- A5 parity: d8Probe skip strings vs the HEAD strings, written by hand ----------------------------------
// HEAD t6-alloc.mjs :608 / :611 (frozen 0b94d14):
//   missing:  'no d8 on this host (' + bin + '; set FASTBIT_D8 or install jsvu v8)'
//   not pc :  'd8 at ' + bin + ' is not a pointer-compressed build (v8_build_config.json pointer_compression=' + pc + ')'
async function probe(env) {
    const m = await import('./torture/d8-probe.mjs');                 // dynamic: a missing module fails the row, not the file
    assert.equal(typeof m.d8Probe, 'function');
    return m.d8Probe(env);
}
describe('bb-g A5: d8Probe parity with the HEAD skip strings', () => {
    it('(a) FASTBIT_D8 = a missing path -> the HEAD "no d8 on this host" string', async () => {
        const bin = join(tmpdir(), 'fb64d8ctl-definitely-missing', 'd8');
        const p = await probe({ FASTBIT_D8: bin });
        assert.equal(p.skip, 'no d8 on this host (' + bin + '; set FASTBIT_D8 or install jsvu v8)');
        assert.equal(p.bin, bin);
    });
    it('(b) d8 file + v8_build_config.json {"pointer_compression":false} -> "... pointer_compression=false)"', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb64d8ctl-'));
        try {
            const bin = join(dir, 'd8');
            writeFileSync(bin, '');
            writeFileSync(join(dir, 'v8_build_' + 'config.json'), '{"pointer_compression":false}');
            const p = await probe({ FASTBIT_D8: bin });
            assert.equal(p.skip, 'd8 at ' + bin + ' is not a pointer-compressed build (v8_build_config.json pointer_compression=false)');
            assert.equal(p.bin, bin);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('(c) d8 file with no config -> "... pointer_compression=null)" (unreadable config is a skip, never a run)', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb64d8ctl-'));
        try {
            const bin = join(dir, 'd8');
            writeFileSync(bin, '');
            const p = await probe({ FASTBIT_D8: bin });
            assert.equal(p.skip, 'd8 at ' + bin + ' is not a pointer-compressed build (v8_build_config.json pointer_compression=null)');
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('(d) pointer_compression true -> skip is null (the run case; a 4th probe case beyond the 3 HEAD strings)', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb64d8ctl-'));
        try {
            const bin = join(dir, 'd8');
            writeFileSync(bin, '');
            writeFileSync(join(dir, 'v8_build_' + 'config.json'), '{"pointer_compression":true}');
            const p = await probe({ FASTBIT_D8: bin });
            assert.equal(p.skip, null);                                // mutant: skip false / '' / undefined for "run"
            assert.equal(p.bin, bin);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('(e) a non-true pointer_compression value ("true", 1) is not a pointer-compressed build (fail closed)', async () => {
        for (const v of ['"true"', '1']) {
            const dir = mkdtempSync(join(tmpdir(), 'fb64d8ctl-'));
            try {
                const bin = join(dir, 'd8');
                writeFileSync(bin, '');
                writeFileSync(join(dir, 'v8_build_' + 'config.json'), '{"pointer_compression":' + v + '}');
                const p = await probe({ FASTBIT_D8: bin });
                assert.equal(p.skip, 'd8 at ' + bin + ' is not a pointer-compressed build (v8_build_config.json pointer_compression=' + JSON.parse(v) + ')'); // mutant: truthy test
            } finally { rmSync(dir, { recursive: true, force: true }); }
        }
    });
});

// ---- A3 (addendum): the d8 config read lives in ONE place -------------------------------------------------
// Walk test/**/*.mjs; a "reader" is a non-comment line naming the config file with a readFileSync within 2 lines.
// Comment-only mentions are allowed. Red on HEAD (t6-alloc.mjs and Fb64D8Verdict.test.mjs each read it).
describe('bb-g A3: only test/torture/d8-probe.mjs reads v8_build_config.json', () => {
    it('single reader', () => {
        const files = [];
        const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); const s = statSync(p); if (s.isDirectory()) { if (n !== 'node_modules') walk(p); } else if (n.endsWith('.mjs')) files.push(p); } };
        walk(HERE);
        assert.ok(files.length > 20, 'walk found ' + files.length + ' files (coverage floor)');   // mutant: walk finds nothing -> vacuous
        const NEEDLE = 'v8_build_' + 'config.json';
        const readers = [];
        for (const f of files) {
            const L = readFileSync(f, 'utf8').split('\n');
            for (let i = 0; i < L.length; i++) {
                if (!L[i].includes(NEEDLE) || /^\s*(\/\/|\*|\/\*)/.test(L[i])) continue;
                const near = L.slice(Math.max(0, i - 2), i + 3).filter((x) => !/^\s*(\/\/|\*|\/\*)/.test(x)).join('\n');
                if (/readFileSync/.test(near)) { readers.push(f.slice(HERE.length + 1)); break; }
            }
        }
        assert.deepEqual(readers, ['torture/d8-probe.mjs']);                                       // mutant: a re-inlined probe copy anywhere
    });
});
