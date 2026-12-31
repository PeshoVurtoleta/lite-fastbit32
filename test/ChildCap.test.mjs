// test/ChildCap.test.mjs -- ay G2 B3 (PLAN-G2 TASK 7, ASSERTIONS 1, 2-pure, 4 + tightCap + CLI).
// Written from the plan's TASK 1 / TASK 2 API, not from child-cap.mjs.
//
// NOT HERE: the lane rows are in test/GrandchildTimeout.test.mjs. ASSERTION 2 (FB32 noinline,
//   FB64 noinline, T7 frame-pin each give exactly 1 line
//   'child timed out after 1500 ms (killed by SIGKILL) -- fail closed') and
//   ASSERTION 3 (fake d8: timed out / exit 3 / EACCES).
//
// Rules kept: every dead-pid check uses the RECORDED pid (kill(pid,0) -> ESRCH), never ps;
// every row that can leave a live process kills it by recorded pid in finally / t.after;
// every spawn has its own cap and a timeout is named first (U1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tightCap, childReason, runGroup, liveGroups, TIMEOUT_EXIT } from './witness/child-cap.mjs';
import { spawnRoundAt, roundRecord, parseRound } from './witness-release.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHILD_CAP = join(HERE, 'witness', 'child-cap.mjs');
const HANG_TREE = join(HERE, 'fixtures', 'hang-tree.mjs');
const OK_TXT = readFileSync(join(HERE, 'fixtures', 'witness-fast-ok.txt'), 'utf8');
const FAIL_TXT = readFileSync(join(HERE, 'fixtures', 'witness-fast-fail.txt'), 'utf8');
const NODE = process.execPath;
const T = { timeout: 90000 };

// ---- helpers ------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const baseEnv = (extra) => ({ PATH: process.env.PATH, HOME: process.env.HOME, ...extra });

function scratch(t) {
  const d = mkdtempSync(join(tmpdir(), 'fb32-childcap-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) {
    if (e.code === 'ESRCH') return false;
    throw e;
  }
}
async function waitDead(pid, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (!alive(pid)) return true; await sleep(25); }
  return !alive(pid);
}
// The leaf writes its pid with rename: poll for the file (<= 5 s), require a plain integer.
async function readPid(file, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end && !existsSync(file)) await sleep(25);
  assert.ok(existsSync(file), `pidfile ${file} never appeared within ${ms} ms`);
  const s = readFileSync(file, 'utf8');
  assert.match(s, /^\d+$/, 'pidfile holds an integer');
  const pid = Number(s);
  assert.ok(Number.isInteger(pid) && pid > 1);
  return pid;
}
function reap(pid) {
  if (pid === undefined) return;
  try { process.kill(pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
}
// U1/U2: a capped spawnSync result is judged by name first (timeout, then any spawn error).
function named(r, capMs, what) {
  if (r.error && r.error.code === 'ETIMEDOUT') assert.fail(`${what}: timed out after ${capMs} ms`);
  if (r.error) assert.fail(`${what}: spawn error ${r.error.code} ${r.error.message}`);
}

// ---- tightCap ------------------------------------------------------------------
test('tightCap: unset gives the default', () => {
  assert.equal(tightCap(180000, {}), 180000);
});
test('tightCap: a shorter positive integer wins', () => {
  assert.equal(tightCap(180000, { FASTBIT_TEST_CAP_MS: '1500' }), 1500);
});
test('tightCap: a longer or equal value cannot lengthen the cap', () => {
  assert.equal(tightCap(1000, { FASTBIT_TEST_CAP_MS: '999999' }), 1000);
  assert.equal(tightCap(1000, { FASTBIT_TEST_CAP_MS: '1000' }), 1000);
});
test('tightCap: every malformed value throws', () => {
  for (const bad of ['abc', '0', '-5', '1.5', '12x', ' ', 'NaN', 'Infinity']) {
    assert.throws(() => tightCap(1000, { FASTBIT_TEST_CAP_MS: bad }), undefined, `malformed ${JSON.stringify(bad)} must throw`);
  }
});

// ---- childReason (pure rows) ----------------------------------------------------
test('childReason: TIMEOUT_EXIT is 124', () => { assert.equal(TIMEOUT_EXIT, 124); });

test('childReason: a 300 ms cap kill is named first (U1)', T, () => {
  const r = spawnSync(NODE, ['-e', 'setInterval(()=>{},1e9)'], { timeout: 300, killSignal: 'SIGTERM', encoding: 'utf8', env: baseEnv({}) });
  // the cap kill IS the expected ETIMEDOUT here; a different spawn error is not
  assert.equal(r.error && r.error.code, 'ETIMEDOUT', 'the interval child must be cap-killed');
  assert.equal(childReason(r, 300), 'timed out after 300 ms (killed by SIGTERM)');
});
test('childReason: ENOENT is a named spawn error', T, () => {
  const r = spawnSync('/nonexistent/fb32-childcap', [], { timeout: 20000, killSignal: 'SIGKILL', encoding: 'utf8' });
  assert.equal(r.error && r.error.code, 'ENOENT');
  assert.match(childReason(r, 20000), /^spawn error ENOENT /);
});
test('childReason: a self-SIGKILL is not the cap', T, () => {
  const r = spawnSync(NODE, ['-e', "process.kill(process.pid,'SIGKILL')"], { timeout: 20000, killSignal: 'SIGKILL', encoding: 'utf8', env: baseEnv({}) });
  named(r, 20000, 'self-SIGKILL child');
  assert.equal(r.signal, 'SIGKILL');
  assert.equal(childReason(r, 20000), 'killed by SIGKILL (not the cap)');
});
test('childReason: exit 3 and exit 0 give the empty reason', T, () => {
  for (const code of [0, 3]) {
    const r = spawnSync(NODE, ['-e', `process.exit(${code})`], { timeout: 20000, killSignal: 'SIGKILL', encoding: 'utf8', env: baseEnv({}) });
    named(r, 20000, `exit ${code} child`);
    assert.equal(r.status, code);
    assert.equal(childReason(r, 20000), '');
  }
});
test('childReason: synthetic results follow the plan order', () => {
  // 1. timeout beats a signal; 2. other error; 3. signal; 4. no status; 5. ''
  assert.equal(childReason({ error: { code: 'ETIMEDOUT' }, signal: 'SIGKILL', status: null }, 10), 'timed out after 10 ms (killed by SIGKILL)');
  assert.equal(childReason({ timedOut: true, signal: 'SIGTERM', status: null }, 10), 'timed out after 10 ms (killed by SIGTERM)');
  assert.match(childReason({ error: { code: 'EACCES', message: 'spawn x EACCES' }, status: null, signal: null }, 10), /^spawn error EACCES /);
  assert.match(childReason({ error: { code: 'ENOBUFS' }, signal: 'SIGTERM', status: null }, 10), /^spawn error ENOBUFS/);   // error beats signal
  assert.equal(childReason({ signal: 'SIGHUP', status: null }, 10), 'killed by SIGHUP (not the cap)');
  assert.equal(childReason({ signal: null, status: null }, 10), 'no exit status');
  assert.equal(childReason({ signal: null, status: 0 }, 10), '');
});

// ---- ASSERTION 1: group kill ----------------------------------------------------
test('A1: spawnRoundAt kills the whole group; the leaf pid is ESRCH', T, async (t) => {
  const dir = scratch(t);
  const pidfile = join(dir, 'leaf.pid');
  let pid;
  try {
    const t0 = Date.now();
    const r = spawnRoundAt(HANG_TREE, baseEnv({ HANG_PIDFILE: pidfile }), 1500);
    const wall = Date.now() - t0;
    if (existsSync(pidfile)) pid = Number(readFileSync(pidfile, 'utf8'));
    // U1: the named timeout first; an outer ETIMEDOUT means the supervisor did not stop
    assert.ok(!(r.error && r.error.code === 'ETIMEDOUT'), 'outer cap hit: the supervisor did not stop (timed out)');
    assert.equal(r.error, undefined, 'no spawn error');
    assert.equal(r.status, 124, 'status 124 at the cap');
    assert.equal(r.signal, null);
    assert.ok(wall < 4500, `wall ${wall} ms < 4500`);
    // coverage floor: the leaf really ran and recorded its pid
    pid = await readPid(pidfile);
    assert.ok(await waitDead(pid, 2000), `leaf ${pid} still alive 2000 ms after the cap (group not killed)`);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.equal(roundRecord(r, 1500).why, 'timed out after 1500 ms (round process group killed)');
  } finally { reap(pid); }
});

test("A1 control: HEAD's options verbatim leave the leaf ALIVE (must-fail control)", T, async (t) => {
  const dir = scratch(t);
  const pidfile = join(dir, 'leaf.pid');
  let pid;
  try {
    const r = spawnSync(NODE, [HANG_TREE], {
      env: baseEnv({ HANG_PIDFILE: pidfile }), encoding: 'utf8', timeout: 1500, killSignal: 'SIGTERM',
      maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'],
    });
    assert.equal(r.error && r.error.code, 'ETIMEDOUT', 'the control itself must be cap-killed (timed out)');
    pid = await readPid(pidfile);              // coverage floor
    await sleep(300);
    assert.ok(alive(pid), `control: leaf ${pid} must survive a plain SIGTERM to the parent (else the group-kill rows prove nothing)`);
  } finally {
    reap(pid);
    if (pid !== undefined) assert.ok(await waitDead(pid, 3000), 'control cleanup: leaf reaped');
  }
});

// ---- CLI ------------------------------------------------------------------------
test('CLI: at the cap prints the named stderr line, exits 124, group dead', T, async (t) => {
  const dir = scratch(t);
  const pidfile = join(dir, 'leaf.pid');
  let pid;
  try {
    const r = spawnSync(NODE, [CHILD_CAP, '600', NODE, HANG_TREE], {
      env: baseEnv({ HANG_PIDFILE: pidfile }), encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL',
    });
    named(r, 20000, 'child-cap CLI');
    if (existsSync(pidfile)) pid = Number(readFileSync(pidfile, 'utf8'));
    assert.equal(r.status, 124, `exit 124 (stderr: ${r.stderr})`);
    assert.match(r.stderr, /^child-cap: timed out after 600 ms; killed process group \d+$/m);
    pid = await readPid(pidfile);
    assert.ok(await waitDead(pid, 2000), `leaf ${pid} still alive after the CLI cap`);
  } finally { reap(pid); }
});
test('CLI: child exit code passes through; a child 124 becomes 125; stdout is inherited', T, () => {
  const cases = [[0, 0], [3, 3], [124, 125]];
  for (const [child, want] of cases) {
    const r = spawnSync(NODE, [CHILD_CAP, '20000', NODE, '-e', `process.stdout.write('x'); process.exit(${child})`], {
      env: baseEnv({}), encoding: 'utf8', timeout: 25000, killSignal: 'SIGKILL',
    });
    named(r, 25000, `child-cap CLI exit ${child}`);
    assert.equal(r.status, want, `child ${child} -> ${want}`);
    assert.equal(r.stdout, 'x');
  }
});
test('CLI: a child signal is re-raised', T, () => {
  for (const sig of ['SIGKILL', 'SIGTERM']) {
    const r = spawnSync(NODE, [CHILD_CAP, '20000', NODE, '-e', `process.kill(process.pid,'${sig}')`], {
      env: baseEnv({}), encoding: 'utf8', timeout: 25000, killSignal: 'SIGKILL',
    });
    named(r, 25000, `child-cap CLI ${sig}`);
    assert.equal(r.signal, sig, `${sig} re-raised`);
    assert.equal(r.status, null);
  }
});
test('CLI: SIGTERM to the supervisor kills the group, then re-raises', T, async (t) => {
  const dir = scratch(t);
  const pidfile = join(dir, 'leaf.pid');
  let pid; let cap;
  try {
    cap = spawn(NODE, [CHILD_CAP, '60000', NODE, HANG_TREE], { env: baseEnv({ HANG_PIDFILE: pidfile }), stdio: 'ignore' });
    const exited = new Promise((res) => cap.on('exit', (code, signal) => res({ code, signal })));
    cap.on('error', () => {});
    pid = await readPid(pidfile);
    cap.kill('SIGTERM');
    const ex = await Promise.race([exited, sleep(6000).then(() => 'timed out after 6000 ms')]);
    assert.notEqual(ex, 'timed out after 6000 ms', 'supervisor did not exit after SIGTERM (timed out)');
    assert.deepEqual(ex, { code: null, signal: 'SIGTERM' });
    assert.ok(await waitDead(pid, 3000), `leaf ${pid} alive after the supervisor was SIGTERMed`);
  } finally { reap(pid); if (cap && cap.exitCode === null && cap.signalCode === null) cap.kill('SIGKILL'); }
});

// ---- ASSERTION 4: retention and parity -------------------------------------------
test('A4: 5 runGroup cycles at cap 300 leave no live group and no live leaf', T, async (t) => {
  const dir = scratch(t);
  const pids = [];
  try {
    for (let i = 0; i < 5; i++) {
      const pidfile = join(dir, `leaf${i}.pid`);
      const res = await runGroup(NODE, [HANG_TREE], { capMs: 300, env: baseEnv({ HANG_PIDFILE: pidfile }) });
      if (existsSync(pidfile)) pids.push(Number(readFileSync(pidfile, 'utf8')));
      assert.equal(res.timedOut, true, `cycle ${i}: timed out at the cap`);
      assert.equal(liveGroups(), 0, `cycle ${i}: liveGroups() === 0`);
      assert.ok(Number.isInteger(res.pgid) && res.pgid > 1, 'pgid recorded');
      assert.throws(() => process.kill(-res.pgid, 0), { code: 'ESRCH' }, `cycle ${i}: group ${res.pgid} gone`);
    }
    // coverage floor: all 5 leaves really started (a cap shorter than node start would pass vacuously)
    assert.equal(pids.length, 5, `only ${pids.length} of 5 cycles reached the leaf (cap too short for this host)`);
    for (const pid of pids) assert.ok(await waitDead(pid, 2000), `leaf ${pid} not ESRCH`);
  } finally { for (const p of pids) reap(p); }
});
test('A4: runGroup counts a live group while it runs and returns a normal exit untouched', T, async (t) => {
  const dir = scratch(t);
  const pidfile = join(dir, 'leaf.pid');
  let pid;
  try {
    const p = runGroup(NODE, [HANG_TREE], { capMs: 1500, env: baseEnv({ HANG_PIDFILE: pidfile }) });
    pid = await readPid(pidfile);
    assert.equal(liveGroups(), 1, 'one live group while the tree runs');
    const res = await p;
    assert.equal(res.timedOut, true);
    assert.equal(liveGroups(), 0);
    assert.ok(await waitDead(pid, 2000), `leaf ${pid} not ESRCH`);
    const ok = await runGroup(NODE, ['-e', "process.stdout.write('hi')"], { capMs: 20000, env: baseEnv({}) });
    assert.equal(ok.timedOut, false);
    assert.equal(ok.status, 0);
    assert.equal(String(ok.stdout), 'hi');
    assert.equal(liveGroups(), 0);
  } finally { reap(pid); }
});

// G2-B1 r2 (reviewer P3): a DETACHED grandchild (outside the group) holds the leader's stdout for 10 s.
// Once the cap fired and the group is gone, runGroup must not wait for that pipe to close (U1).
test('r2: a pipe held outside the group does not stall runGroup past the cap', T, async (t) => {
  const dir = scratch(t);
  const pidfile = join(dir, 'holder.pid');
  const leader = "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], " +
    "{ detached: true, stdio: ['ignore', 'inherit', 'ignore'] }); require('fs').writeFileSync(process.env.HOLD_PIDFILE, String(c.pid)); " +
    'c.unref(); setInterval(() => {}, 1e9);';
  let pid;
  try {
    const t0 = Date.now();
    const res = await Promise.race([
      runGroup(NODE, ['-e', leader], { capMs: 300, env: baseEnv({ HOLD_PIDFILE: pidfile }) }),
      sleep(15000).then(() => 'timed out after 15000 ms'),
    ]);
    const wall = Date.now() - t0;
    if (existsSync(pidfile)) pid = Number(readFileSync(pidfile, 'utf8'));
    assert.notEqual(res, 'timed out after 15000 ms', 'runGroup did not resolve within 15000 ms (timed out)');
    pid = await readPid(pidfile);              // coverage floor: the out-of-group holder really started
    assert.equal(res.timedOut, true);
    assert.ok(wall < 3000, `runGroup resolved after ${wall} ms (>= 3000): it waited for the out-of-group pipe holder`);
    assert.ok(alive(pid), `holder ${pid} must still hold the pipe when runGroup resolves (else the row proves nothing)`);
    assert.equal(liveGroups(), 0);
  } finally { reap(pid); if (pid !== undefined) assert.ok(await waitDead(pid, 3000), 'holder cleanup: reaped by pid'); }
});

// G2-B1 r2 (surviving mutant M1): a leaf that ignores SIGTERM dies only by the SIGKILL after graceMs.
test('r2: a SIGTERM-ignoring leaf is SIGKILLed after graceMs', T, async (t) => {
  const dir = scratch(t);
  const pidfile = join(dir, 'leaf.pid');
  let pid;
  try {
    const t0 = Date.now();
    const res = await Promise.race([
      runGroup(NODE, [HANG_TREE], { capMs: 300, graceMs: 500, env: baseEnv({ HANG_PIDFILE: pidfile, HANG_IGNORE_TERM: '1' }) }),
      sleep(10000).then(() => 'timed out after 10000 ms'),
    ]);
    const wall = Date.now() - t0;
    if (existsSync(pidfile)) pid = Number(readFileSync(pidfile, 'utf8'));
    assert.notEqual(res, 'timed out after 10000 ms', 'runGroup did not resolve within 10000 ms (timed out): the leaf was never SIGKILLed');
    pid = await readPid(pidfile);              // coverage floor: the leaf ran, SIGTERM ignore installed first
    assert.equal(res.timedOut, true);
    assert.ok(wall >= 800, `resolved after ${wall} ms < capMs + graceMs: the leaf did not outlive SIGTERM`);
    assert.ok(await waitDead(pid, 2000), `leaf ${pid} still alive`);
  } finally { reap(pid); }
});

test('A4: spawnRoundAt equals a direct spawnSync for FAKE_EXIT 0/1/2 and FAKE_SIGNAL SIGKILL', T, () => {
  const rows = [
    [{ FAKE_EXIT: '0' }, 0, null],
    [{ FAKE_EXIT: '1' }, 1, null],
    [{ FAKE_EXIT: '2' }, 2, null],
    [{ FAKE_SIGNAL: 'SIGKILL' }, null, 'SIGKILL'],
  ];
  for (const [extra, status, signal] of rows) {
    const env = baseEnv(extra);
    const via = spawnRoundAt(HANG_TREE, env, 20000);
    const direct = spawnSync(NODE, [HANG_TREE], { env, encoding: 'utf8', timeout: 20000, killSignal: 'SIGTERM', stdio: ['ignore', 'pipe', 'inherit'] });
    named(via, 20000, `spawnRoundAt ${JSON.stringify(extra)}`);
    named(direct, 20000, `direct ${JSON.stringify(extra)}`);
    const label = JSON.stringify(extra);
    // expected values come from the fixture's contract (fixed stdout, requested code / signal)
    assert.deepEqual({ s: direct.status, g: direct.signal, o: direct.stdout }, { s: status, g: signal, o: 'fake-out\n' }, `direct ${label}`);
    assert.deepEqual({ s: via.status, g: via.signal, o: via.stdout }, { s: direct.status, g: direct.signal, o: direct.stdout }, `via === direct ${label}`);
  }
});

test('A4: roundRecord on non-timeout inputs is unchanged from HEAD', () => {
  // status 0 / 1: the record is exactly parseRound (unchanged, pure) on the fixture text
  for (const [txt, status] of [[OK_TXT, 0], [FAIL_TXT, 1]]) {
    const rec = roundRecord({ status, signal: null, stdout: txt });
    assert.deepEqual(rec, parseRound(txt, status), `status ${status}`);
    assert.equal(rec.kind, 'valid', `status ${status} fixture is a valid round`);
  }
  // SIGKILL / ENOENT: HEAD strings, hand-derived from witness-release.mjs@HEAD roundRecord lines 334-335
  const sig = roundRecord({ status: null, signal: 'SIGKILL', stdout: '' });
  assert.equal(sig.kind, 'harness');
  assert.equal(sig.why, 'killed by SIGKILL (timeout 120000 ms or a signal)');
  const enoent = roundRecord({ status: null, signal: null, error: { code: 'ENOENT' }, stdout: '' });
  assert.equal(enoent.kind, 'harness');
  assert.equal(enoent.why, 'spawn error: ENOENT (timeout 120000 ms)');
});
test('roundRecord: status 124 and outer ETIMEDOUT are named timeouts', () => {
  const g = roundRecord({ status: 124, signal: null, stdout: '' }, 1500);
  assert.equal(g.kind, 'harness');
  assert.equal(g.status, 124);
  assert.equal(g.why, 'timed out after 1500 ms (round process group killed)');
  const d = roundRecord({ status: 124, signal: null, stdout: '' });
  assert.equal(d.why, 'timed out after 120000 ms (round process group killed)');
  // outer cap = capMs + OUTER_GRACE_MS (15000)
  const o = roundRecord({ status: null, signal: 'SIGTERM', error: { code: 'ETIMEDOUT' }, stdout: '' }, 1500);
  assert.equal(o.kind, 'harness');
  assert.equal(o.why, 'timed out after 16500 ms (outer cap: the supervisor did not stop)');
});
