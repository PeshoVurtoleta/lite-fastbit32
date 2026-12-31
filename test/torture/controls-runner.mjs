// test/torture/controls-runner.mjs -- spawns torture.mjs once per control and
// asserts each makes EVERY target tier fail: exit status 1 with `FAIL <tier>`
// on stderr for every tier it lists. An unknown control name must exit 2.
// Prints a per-control summary to stderr and exits 0 only if every control
// behaved. (A control that lists a tier it does not actually break would leave
// that gate decorative -- hence `every`, not `some`.)
//
// A control may also carry `expect` (a RegExp): its stderr must match it, so a
// control that must fail for ONE reason cannot pass by failing for another.
// Every non-cheap control carries one (controls.mjs nonCheapNoExpect).
// A BAD child (a control or the does-not-exist probe) also prints its stderr: the
// 6-line tail, then every line as "  stderr: <line>" (controls.mjs badStderrLines:
// the first 2000, then "(+K more)"), so a foreign fail line shows.
// A control may carry `nodeFlags` (an array): appended after NODE_FLAGS for its
// child only (t7-frame-pin: --jitless).
//
// F1 (burst ay G1): each child runs under its own wall cap. R1 (burst az): the
// cap is controlCapMs(control.tiers, SOAK_SEGMENTS) (controls.mjs): CONTROL_CAP_MS
// (nominal 600000), or for a control whose tiers include T7
// max(CONTROL_CAP_MS, SOAK_SEGMENTS x SOAK_SEG_BUDGET_MS), so it scales with
// TORTURE_SOAK_CYCLES. R3: FASTBIT_CONTROL_CAP_MS (a plain decimal
// 1..999999999, else exit 2) REPLACES the computed cap for every control, raise
// or lower. The spawn result is read BEFORE the exit / FAIL / expect checks, in
// this order: a cap kill prints
// "[control <name>] timed out after <cap> ms -> BAD" (that control's cap), any
// other spawn error "spawn error <code>", a signal death "killed by signal <S>"
// -- all BAD, never ok (U1, U2). The does-not-exist probe gets the same checks
// under CONTROL_CAP_MS (or the override). The cap kills
// the torture.mjs child with SIGKILL (a child can ignore SIGTERM); a grandchild
// it spawned is not group-killed.
//
// node --allow-natives-syntax --expose-gc --min-semi-space-size=4 --max-semi-space-size=4 test/torture/controls-runner.mjs [name ...]
// With control names as arguments only those run (an unknown name exits 2);
// with none, every control runs.
//
// node ... test/torture/controls-runner.mjs --caps [name ...]
// Validates the names and FASTBIT_CONTROL_CAP_MS exactly as above (exit 2), then
// prints one stderr line per named control (every control when none is named),
// in that order, "[control <name>] cap <ms> ms", and exits 0. Nothing is spawned
// and the T6 floor is not probed.
//
// CI-5, maintainer ruling 2026-11-05: "T6 needs V8 >= 14; named SKIP". Below V8
// 14 a control whose tiers include T6 is not spawned (torture.mjs would refuse it
// with exit 1): it prints "[control <name>] SKIP tiers=..: <reason>" and is
// counted in the success line, never read as ok. Named on argv, it skips the same.
//
// bb-g: a control marked `d8: true` (controls.mjs D8_CONTROL_NAMES) needs a
// pointer-compressed d8. The runner probes once, after the T6 floor, with the
// probe the lane uses (d8-probe.mjs d8Probe); with no such d8 the control is not
// spawned (its lane would SKIP and leave T6 green): it prints
// "[control <name>] SKIP tiers=<tiers>: d8 SKIP: <probe reason>" and is counted
// in the success line, never read as ok. The T6-floor SKIP takes precedence.
// Success line (stdout): "controls ok"; with skips
// "controls ok (N T6 controls skipped: V8 <v> < 14)",
// "controls ok (M d8 controls skipped: no pointer-compressed d8)", or both:
// "controls ok (N T6 controls skipped: V8 <v> < 14; M d8 controls skipped: no pointer-compressed d8)".

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CONTROLS, CONTROL_NAMES, CONTROL_CAP_MS, SOAK_SEGMENTS, controlCapMs, badStderrLines } from './controls.mjs';
import { t6Floor } from './harness.mjs';
import { d8Probe } from './d8-probe.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, '..', 'torture.mjs');
const NODE_FLAGS = ['--allow-natives-syntax', '--expose-gc', '--min-semi-space-size=4', '--max-semi-space-size=4'];

const CAPS_MODE = process.argv[2] === '--caps';
const ARGS = process.argv.slice(CAPS_MODE ? 3 : 2);
for (const a of ARGS) {
    if (!CONTROLS[a]) { console.error('controls-runner: unknown control "' + a + '" (known: ' + CONTROL_NAMES.join(', ') + ')'); process.exit(2); }
}
const CAP_ENV = process.env.FASTBIT_CONTROL_CAP_MS;
if (CAP_ENV !== undefined && !/^[1-9]\d{0,8}$/.test(CAP_ENV)) {
    console.error('controls-runner: FASTBIT_CONTROL_CAP_MS must be a plain decimal 1..999999999 (ms), got "' + CAP_ENV + '"');
    process.exit(2);
}
const CAP_OVERRIDE = CAP_ENV === undefined ? null : Number(CAP_ENV);

function capFor(control) {
    return CAP_OVERRIDE !== null ? CAP_OVERRIDE : controlCapMs(control.tiers, SOAK_SEGMENTS);
}

if (CAPS_MODE) {
    let out = '';
    for (const name of ARGS.length > 0 ? ARGS : CONTROL_NAMES) out += '[control ' + name + '] cap ' + capFor(CONTROLS[name]) + ' ms\n';
    // flush before exit: process.exit can drop a pending pipe write
    await new Promise((resolve) => process.stderr.write(out, resolve));
    process.exit(0);
}

function runControl(name, cap, extra = []) {
    return spawnSync(process.execPath, [...NODE_FLAGS, ...extra, ENTRY], {
        env: { ...process.env, TORTURE_CONTROL: name, TORTURE_FAST: '1' },
        encoding: 'utf8',
        timeout: cap,
        killSignal: 'SIGKILL',
        maxBuffer: 1 << 26
    });
}

// The spawn verdict, read before any exit / FAIL / expect check: null = the
// child ran to its own exit.
function spawnFailure(res, cap) {
    if (res.error && res.error.code === 'ETIMEDOUT') return 'timed out after ' + cap + ' ms';
    if (res.error) return 'spawn error ' + (res.error.code || res.error.message);
    if (res.signal) return 'killed by signal ' + res.signal;
    return null;
}

function printStderr(res) {
    const stderr = res.stderr || '';
    if (stderr === '') return;
    console.error('  stderr tail: ' + stderr.split('\n').slice(-6).join(' | '));
    for (const l of badStderrLines(stderr)) console.error('  stderr: ' + l);
}

let T6_SKIP;
try {
    T6_SKIP = t6Floor(process.versions.v8);
} catch (e) {
    console.error('controls-runner: ' + e.message);
    process.exit(1);
}
const D8_SKIP = d8Probe().skip;
let bad = 0;
let t6Skipped = 0;
let d8Skipped = 0;

for (const name of ARGS.length > 0 ? ARGS : CONTROL_NAMES) {
    const control = CONTROLS[name];
    if (T6_SKIP !== null && control.tiers.includes('T6')) {
        console.error('[control ' + name + '] SKIP tiers=' + control.tiers.join(',') + ': ' + T6_SKIP);
        t6Skipped++;
        continue;
    }
    if (control.d8 === true && D8_SKIP !== null) {
        console.error('[control ' + name + '] SKIP tiers=' + control.tiers.join(',') + ': d8 SKIP: ' + D8_SKIP);
        d8Skipped++;
        continue;
    }
    const cap = capFor(control);
    const res = runControl(name, cap, control.nodeFlags || []);
    const stderr = res.stderr || '';
    const spawnBad = spawnFailure(res, cap);
    if (spawnBad !== null) {
        bad++;
        console.error('[control ' + name + '] ' + spawnBad + ' -> BAD');
        printStderr(res);
        continue;
    }
    const code = res.status;
    const missing = control.tiers.filter((t) => !stderr.includes('FAIL ' + t));
    const expectOk = control.expect === undefined || control.expect.test(stderr);
    const ok = code === 1 && missing.length === 0 && expectOk;
    console.error('[control ' + name + '] exit=' + code + ' tiers=' + control.tiers.join(',') + ' -> ' + (ok ? 'ok' : 'BAD'));
    if (!ok) {
        bad++;
        console.error('  expected exit 1 with "FAIL <tier>" for EVERY one of ' + control.tiers.join(',') + (missing.length ? ' (missing: ' + missing.join(',') + ')' : '') + (expectOk ? '' : ' and stderr matching ' + control.expect));
        printStderr(res);
    }
}

// unknown control -> exit 2
{
    const cap = CAP_OVERRIDE !== null ? CAP_OVERRIDE : CONTROL_CAP_MS;
    const res = runControl('does-not-exist', cap);
    const spawnBad = spawnFailure(res, cap);
    if (spawnBad !== null) {
        bad++;
        console.error('[control does-not-exist] ' + spawnBad + ' -> BAD');
        printStderr(res);
    } else {
        const ok = res.status === 2;
        console.error('[control does-not-exist] exit=' + res.status + ' -> ' + (ok ? 'ok (exit 2)' : 'BAD'));
        if (!ok) {
            bad++;
            printStderr(res);
        }
    }
}

// a natural end, not process.exit: that can drop a pending pipe write
if (bad === 0) {
    const skips = [];
    if (t6Skipped > 0) skips.push(t6Skipped + ' T6 controls skipped: V8 ' + process.versions.v8 + ' < 14');
    if (d8Skipped > 0) skips.push(d8Skipped + ' d8 controls skipped: no pointer-compressed d8');
    console.log(skips.length > 0 ? 'controls ok (' + skips.join('; ') + ')' : 'controls ok');
    process.exitCode = 0;
} else {
    console.error(bad + ' control(s) misbehaved');
    process.exitCode = 1;
}
