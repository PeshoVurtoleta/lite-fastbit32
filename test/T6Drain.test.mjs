// test/T6Drain.test.mjs -- measureBop drains the compile queues twice.
// Before it marks (burst bc N3, "drain"): while a concurrent Maglev job is in progress, the status word
// shows 0x200 instead of the 0x80 mark; when the job is then installed, a callee the op never calls stays
// Maglev and the lane fails closed (the same fail text was seen on 2 hosted macOS legs, e.g. ci 48414868062).
// Before its warm loop (burst bf, "predrain"): V8 requests a concurrent TurboFan job when a second closure
// of the op's literal is created, and starts it at the first call. A job that read the feedback early and
// is installed after the warm loop deopts at the forced call, and the lane fails closed with 0x1.
// DETERMINISTIC: the children control when a job is installed; each arm first checks that the job existed
// (setup), and judges the setup BEFORE the verdict. Drain rows: a setup miss starts a new process (at most
// 5); a wrong status after a good setup fails at once. Predrain rows: one process, no retry. No timing
// assertion; the 60 s cap only names a hung child.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t6Floor } from './torture/harness.mjs';
import { childDiag } from './fixtures/child-diag.mjs';
import { childReason } from './witness/child-cap.mjs';

const HARNESS = fileURLToPath(new URL('./torture/harness.mjs', import.meta.url));
const DRAIN_CHILD = fileURLToPath(new URL('./fixtures/t6-drain-child.mjs', import.meta.url));
const STALE_CHILD = fileURLToPath(new URL('./fixtures/t6-stale-child.mjs', import.meta.url));
const TORTURE_FLAGS = ['--allow-natives-syntax', '--expose-gc', '--min-semi-space-size=4', '--max-semi-space-size=4'];
const G_SIZE = 500;    // statements in the callee g: its compile must still be uninstalled when measureBop marks
const CHILD_CAP_MS = 60000;
const ATTEMPTS = 5;
const SKIP = t6Floor(process.versions.v8) || false;
const OPTS = { skip: SKIP, timeout: ATTEMPTS * CHILD_CAP_MS + 10000 };
const UNAVAILABLE = '%FinalizeOptimization is unavailable on V8 ' + process.versions.v8 +
    ': a finished Maglev job could replace a pending TurboFan request -- failing closed';
// the two edits of the harness copies; withHarnessCopy requires each text exactly once
const PREDRAIN = '    baselineFn(0);\n    opFn(0);\n    N.drain();\n';
const MARK = '    N.drain();\n    N.opt(opFn);';

// one child process -> its JSON line; the cap / spawn / signal reason is judged first
function spawnChild(file, args) {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const r = spawnSync(process.execPath, [...TORTURE_FLAGS, file, ...args], { env, encoding: 'utf8', timeout: CHILD_CAP_MS, killSignal: 'SIGKILL' });
    const why = childReason(r, CHILD_CAP_MS);
    assert.strictEqual(why, '', 'child ' + why + '; ' + childDiag(r));
    assert.strictEqual(r.status, 0, childDiag(r));
    return JSON.parse(r.stdout);
}

// `job` is read in the warm loop, `marked` after measureBop asked to optimize g and just before the install.
// live arm: a job was in flight in the warm loop (0x200); what the drain did to it is the verdict, not setup
const jobInFlight = (o) => (o.job & 0x200) !== 0;
// revert arm: the job is still in progress (0x200, shown instead of the mark) and not installed (0x10)
const jobPending = (o) => (o.job & 0x200) !== 0 && (o.marked & 0x200) !== 0 && (o.marked & 0x10) === 0;

function runArm(harness, setup) {
    const misses = [];
    for (let n = 0; n < ATTEMPTS; n++) {
        const o = spawnChild(DRAIN_CHILD, [harness, String(G_SIZE)]);
        if (setup(o)) return o;
        misses.push('job 0x' + o.job.toString(16) + ' marked 0x' + o.marked.toString(16) + ' status ' + o.status);
    }
    assert.fail('setup not reached in ' + ATTEMPTS + ' processes: ' + misses.join('; '));
}

// one process: the second closure's job was in flight (0x200) at the op's first entry, and after the wait it
// was still not installed (0x200, no TurboFan bit). Returns the two lanes.
function runStale(harness) {
    const { lanes } = spawnChild(STALE_CHILD, [harness]);
    const got = JSON.stringify(lanes);
    assert.strictEqual(lanes.length, 2, got);
    const { job, held } = lanes[1];
    assert.ok((job & 0x200) !== 0 && (held & 0x200) !== 0 && (held & 0x20) === 0, 'setup not reached: job 0x' + job.toString(16) + ' held 0x' + held.toString(16) + ' of ' + got);
    return lanes;
}

// runs fn on a copy of the harness with exactly one occurrence of `from` replaced (the harness imports only
// node builtins, so a copy in the temp dir loads)
function withHarnessCopy(from, to, fn) {
    const src = readFileSync(HARNESS, 'utf8');
    assert.strictEqual(src.split(from).length - 1, 1, 'harness.mjs must contain exactly one ' + from);
    const dir = mkdtempSync(join(tmpdir(), 'fb-t6-drain-'));
    try {
        const copy = join(dir, 'harness.mjs');
        writeFileSync(copy, src.replace(from, () => to));
        return fn(copy);
    } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('bc T6 drain (measureBop finishes pending compile jobs before it marks)', () => {
    it('live harness: a callee with an in-flight Maglev job ends verified-optimized', OPTS, () => {
        const o = runArm(HARNESS, jobInFlight);
        assert.strictEqual(o.status, 'optimized');
    });
    it('N.drain() before the mark removed: the installed Maglev job drops the request, the lane fails closed', OPTS, () => {
        withHarnessCopy(MARK, '    N.opt(opFn);', (copy) => {
            const o = runArm(copy, jobPending);
            assert.match(o.status, /^not verified-optimized: callee .*not optimized and not inlined \(status 0x19 maglev\)/);
        });
    });
    it('drain native unavailable: fails closed naming %FinalizeOptimization, not the natives flag', OPTS, () => {
        withHarnessCopy("new Function('%FinalizeOptimization();')", "new Function('%FinalizeOptimizationMissing();')", (copy) => {
            const o = runArm(copy, () => true);    // measureBop returns before it prepares anything: no setup
            assert.strictEqual(o.perOp, 'NaN');
            assert.strictEqual(o.valid, 0);
            for (const why of [o.status, o.unavailable]) {
                assert.ok(typeof why === 'string' && why.includes(UNAVAILABLE), 'reason: ' + why);
                assert.ok(!why.includes('--allow-natives-syntax'), 'reason blames the flag: ' + why);
            }
        });
    });
});

describe('bf T6 predrain (measureBop installs a job requested before its warm loop)', () => {
    it('live harness: the second closure of an op literal ends verified-optimized', OPTS, () => {
        const lanes = runStale(HARNESS);
        assert.strictEqual(lanes[0].status, 'optimized');
        assert.strictEqual(lanes[1].status, 'optimized');
    });
    it('predrain removed: the stale job deopts at the forced call, the lane fails closed', OPTS, () => {
        withHarnessCopy(PREDRAIN, '', (copy) => {
            const lanes = runStale(copy);
            assert.strictEqual(lanes[0].status, 'optimized');
            assert.strictEqual(lanes[1].status, 'not verified-optimized: op not optimized (status 0x1 )');
        });
    });
});
