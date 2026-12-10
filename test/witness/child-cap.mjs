/**
 * @zakkster/lite-fastbit32 -- child-cap: a capped child that dies WITH its children.
 *
 *     node test/witness/child-cap.mjs <capMs> <cmd> [args...]
 *
 * A spawnSync `timeout` SIGTERMs ONE process. witness.mjs blocks in execFileSync
 * on a run-one.mjs child, so a cap kill of witness.mjs left that child running
 * (an orphan, LEDGER U10; FINDINGS F5). runGroup() starts the child in its OWN
 * process group (spawn detached) and, at the cap, signals the whole group:
 * SIGTERM, then SIGKILL after graceMs while the group still answers kill(-pgid, 0).
 * It resolves only once kill(-pgid, 0) returns ESRCH (no member left) and the
 * child's stdio has closed, or was destroyed once the cap fired and the group is
 * gone (a pipe held outside the group cannot stall it). A group member that outlives a normal exit of the
 * leader keeps the cap armed, so it is killed at the cap and reported timedOut
 * (fail closed, never a silent pass).
 *
 * CLI (the round supervisor spawnRoundAt runs, test/witness-release.mjs): stdio
 * inherited; the exit is the child's code, except a child 124 becomes 125 so that
 * 124 (TIMEOUT_EXIT) only ever means the cap; a child signal is re-raised on this
 * process. At the cap it prints `child-cap: timed out after <cap> ms; killed process
 * group <pgid>` to stderr and exits 124. A usage error exits 64, a spawn error
 * 127, a supervisor fault 70 (each with a stderr line). A SIGINT / SIGTERM / SIGHUP
 * to the supervisor SIGKILLs every live group, then is re-raised.
 *
 * Importing this file installs nothing: the signal handler is added while a group
 * is live and removed when the last one ends.
 */

import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { constants } from 'node:os';
import { fileURLToPath } from 'node:url';

export const TIMEOUT_EXIT = 124;
const USAGE_EXIT = 64;
const FAULT_EXIT = 70;
const SPAWN_EXIT = 127;
const POLL_MS = 20;
const EPERM_MS = 5000;
const INT_RE = /^[1-9][0-9]*$/;
const SIGS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const OPT_KEYS = ['capMs', 'env', 'cwd', 'stdio', 'graceMs'];

const posInt = (n) => Number.isSafeInteger(n) && n > 0;

/**
 * The cap for one capped child. FASTBIT_TEST_CAP_MS can only SHORTEN it: a
 * positive integer below defMs wins; unset gives defMs; a value >= defMs gives
 * defMs; anything else (empty, '0', '1.5', '12x', ...) throws.
 * @param {number} defMs  the default cap, a positive integer (ms)
 * @param {object} [env]  default process.env
 * @returns {number}
 */
export function tightCap(defMs, env = process.env) {
  if (!posInt(defMs)) throw new RangeError(`tightCap: default cap ${String(defMs)} is not a positive integer (ms)`);
  if (env === null || typeof env !== 'object') throw new TypeError('tightCap: env is not an object');
  const v = env.FASTBIT_TEST_CAP_MS;
  if (v === undefined) return defMs;
  if (typeof v !== 'string' || !INT_RE.test(v) || !posInt(Number(v))) {
    throw new RangeError(`FASTBIT_TEST_CAP_MS=${JSON.stringify(v)} is not a positive integer (ms)`);
  }
  const n = Number(v);
  return n < defMs ? n : defMs;
}

/**
 * Why a capped child failed, '' when it exited with an integer status. Pure.
 * Order (U1 / U2): 1. the cap (ETIMEDOUT or r.timedOut) -> `timed out after <cap> ms
 * (killed by <sig>)`; 2. any other error -> `spawn error <code> <message>`; 3. a
 * signal -> `killed by <sig> (not the cap)`; 4. a non-integer status -> `no exit
 * status`; 5. ''.
 * @param {{status?, signal?, error?, timedOut?}} r  a spawnSync or runGroup result
 * @param {number} capMs
 * @returns {string}
 */
export function childReason(r, capMs) {
  if (!r || typeof r !== 'object') return 'no spawn result';
  const e = r.error;
  if ((e && e.code === 'ETIMEDOUT') || r.timedOut === true) {
    return `timed out after ${capMs} ms (killed by ${r.signal ? r.signal : 'group SIGTERM, exit ' + r.status})`;
  }
  if (e) return `spawn error ${e.code || 'no-code'} ${e.message !== undefined ? e.message : ''}`;
  if (r.signal) return `killed by ${r.signal} (not the cap)`;
  if (!Number.isInteger(r.status)) return 'no exit status';
  return '';
}

// --- live groups + the one signal handler -------------------------------------
const live = new Set();
let armed = false;

/** How many process groups runGroup has started and not yet seen gone (ESRCH). */
export function liveGroups() { return live.size; }

// signal a whole process group: 1 = sent, 0 = ESRCH (no member left), -1 = EPERM.
// darwin answers EPERM while a group member is a zombie not yet reaped (measured,
// burst ay G2 B1: a SIGTERMed hang-tree leader read EPERM until node reaped it), and
// still signals the other members; so EPERM counts as "members left", and runGroup
// fails closed if it lasts EPERM_MS. Every other error is thrown.
function sendGroup(pgid, sig) {
  try { process.kill(-pgid, sig); return 1; } catch (e) {
    if (e && e.code === 'ESRCH') return 0;
    if (e && e.code === 'EPERM') return -1;
    throw e;
  }
}

function onSignal(sig) {
  for (const g of live) {
    try { sendGroup(g, 'SIGKILL'); } catch (e) { process.stderr.write(`child-cap: cannot SIGKILL group ${g}: ${e && (e.code || e.message)}\n`); }
  }
  live.clear();
  disarm();
  reraise(sig);
}
function arm() {
  if (armed) return;
  armed = true;
  for (const s of SIGS) process.on(s, onSignal);
}
function disarm() {
  if (!armed || live.size !== 0) return;
  armed = false;
  for (const s of SIGS) process.removeListener(s, onSignal);
}

// die by `sig`; a signal this process ignores (or another listener keeps) ends
// it with 128 + signo instead.
function reraise(sig) {
  process.kill(process.pid, sig);
  setTimeout(() => process.exit(128 + (constants.signals[sig] || 0)), 1000);
}

function hint(k) {
  const d = (a, b) => {
    const m = a.length, n = b.length, row = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      let prev = row[0]; row[0] = i;
      for (let j = 1; j <= n; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return row[n];
  };
  let best = OPT_KEYS[0];
  for (const o of OPT_KEYS) if (d(k.toLowerCase(), o.toLowerCase()) < d(k.toLowerCase(), best.toLowerCase())) best = o;
  return best;
}

/**
 * Run `cmd args` in its own process group under a cap.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{capMs: number, env?: object, cwd?: string, stdio?: any, graceMs?: number}} opts
 *   stdio default ['ignore', 'pipe', 'pipe']; graceMs default 2000 (SIGTERM -> SIGKILL).
 * @returns {Promise<{status: number|null, signal: string|null, stdout: string, stderr: string,
 *   error: Error|null, timedOut: boolean, pgid: number|null}>}  stdout / stderr: utf8 text of a
 *   piped stream ('' when not piped). error: a spawn error (the child never started: pgid null).
 *   Rejects on bad options, a group signal failing with anything but ESRCH / EPERM,
 *   or EPERM lasting EPERM_MS (see sendGroup).
 */
export function runGroup(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    if (!opts || typeof opts !== 'object' || Array.isArray(opts) || Object.getPrototypeOf(opts) !== Object.prototype) {
      throw new TypeError('runGroup: opts must be a plain object');
    }
    for (const k of Object.keys(opts)) if (!OPT_KEYS.includes(k)) throw new TypeError(`runGroup: unknown option "${k}" (did you mean ${hint(k)}?)`);
    const { capMs, env, cwd, stdio = ['ignore', 'pipe', 'pipe'], graceMs = 2000 } = opts;
    if (!posInt(capMs)) throw new RangeError(`runGroup: capMs ${String(capMs)} is not a positive integer (ms)`);
    if (!(Number.isSafeInteger(graceMs) && graceMs >= 0)) throw new RangeError(`runGroup: graceMs ${String(graceMs)} is not a non-negative integer (ms)`);
    const res = { status: null, signal: null, stdout: '', stderr: '', error: null, timedOut: false, pgid: null };
    const child = spawn(cmd, args, { detached: true, env, cwd, stdio });
    const pgid = child.pid;
    let exited = false, closed = false, done = false, killAt = 0, epermAt = 0, capT = null, pollT = null;
    const finish = (err) => {
      if (done) return;
      done = true;
      if (capT !== null) clearTimeout(capT);
      if (pollT !== null) clearInterval(pollT);
      if (pgid !== undefined) live.delete(pgid);
      disarm();
      if (err) reject(err); else resolve(res);
    };
    child.on('error', (e) => {
      if (pgid === undefined) { res.error = e; finish(); return; }   // never started
      if (res.error === null) res.error = e;
    });
    if (pgid === undefined) return;                                  // the 'error' event settles it
    res.pgid = pgid;
    live.add(pgid);
    arm();
    if (child.stdout) { child.stdout.setEncoding('utf8'); child.stdout.on('data', (d) => { res.stdout += d; }); }
    if (child.stderr) { child.stderr.setEncoding('utf8'); child.stderr.on('data', (d) => { res.stderr += d; }); }
    const tick = () => {
      if (done) return;
      let st;
      try {
        st = sendGroup(pgid, 0);
        if (st !== 0 && res.timedOut && Date.now() >= killAt) sendGroup(pgid, 'SIGKILL');
      } catch (e) { finish(e); return; }
      if (st === -1) {
        if (epermAt === 0) epermAt = Date.now();
        else if (Date.now() - epermAt > EPERM_MS) {
          finish(Object.assign(new Error(`kill(-${pgid}) EPERM for ${EPERM_MS} ms: a group member cannot be signalled`), { code: 'EPERM' }));
          return;
        }
      } else epermAt = 0;
      // past the cap with the group gone, a pipe held OUTSIDE the group (a detached
      // grandchild) must not stall the resolve: destroy our ends, 'close' follows (U1).
      if (st === 0 && exited && res.timedOut && !closed) { if (child.stdout) child.stdout.destroy(); if (child.stderr) child.stderr.destroy(); }
      if (st === 0 && exited && closed) finish();
    };
    const poll = () => { if (pollT === null && !done) pollT = setInterval(tick, POLL_MS); tick(); };
    capT = setTimeout(() => {
      capT = null;
      res.timedOut = true;
      killAt = Date.now() + graceMs;
      try { sendGroup(pgid, 'SIGTERM'); } catch (e) { finish(e); return; }
      poll();
    }, capMs);
    child.on('exit', (code, signal) => { res.status = code; res.signal = signal; exited = true; poll(); });
    child.on('close', () => { closed = true; poll(); });
  });
}

// --- CLI ------------------------------------------------------------------------
function cli(argv) {
  const [capArg, cmd, ...rest] = argv;
  if (typeof capArg !== 'string' || !INT_RE.test(capArg) || !posInt(Number(capArg)) || typeof cmd !== 'string' || cmd === '') {
    process.stderr.write('child-cap: usage: child-cap.mjs <capMs> <cmd> [args...] (capMs a positive integer, ms)\n');
    process.exitCode = USAGE_EXIT;
    return;
  }
  const capMs = Number(capArg);
  runGroup(cmd, rest, { capMs, env: process.env, stdio: 'inherit' }).then((r) => {
    if (r.timedOut) {
      process.stderr.write(`child-cap: timed out after ${capMs} ms; killed process group ${r.pgid}\n`);
      process.exitCode = TIMEOUT_EXIT;
      return;
    }
    if (r.error) {
      process.stderr.write(`child-cap: ${childReason(r, capMs)}\n`);
      process.exitCode = SPAWN_EXIT;
      return;
    }
    if (r.signal) { reraise(r.signal); return; }
    if (!Number.isInteger(r.status)) {
      process.stderr.write('child-cap: no exit status\n');
      process.exitCode = FAULT_EXIT;
      return;
    }
    process.exitCode = r.status === TIMEOUT_EXIT ? TIMEOUT_EXIT + 1 : r.status;
  }, (e) => {
    process.stderr.write(`child-cap: supervisor fault: ${e && e.message ? e.message : String(e)}\n`);
    process.exitCode = FAULT_EXIT;
  });
}

// run only as the entry point (realpath on both sides, as witness-release.mjs).
const isMain = () => {
  try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch (e) { return false; }
};
if (isMain()) cli(process.argv.slice(2));
