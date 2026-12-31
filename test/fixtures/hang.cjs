// test/fixtures/hang.cjs -- the hang leaf. Writes its pid to $HANG_PIDFILE (temp file +
// rename, so a reader never sees a partial number), then blocks on Atomics.wait forever, or
// for HANG_MS (no CPU burn). Without HANG_MS it is killed only by a signal. Run as
// `node hang.cjs` (hang-tree.mjs, for ChildCap.test.mjs) or loaded as a --require hook
// (GrandchildTimeout.test.mjs, ControlsExpect.test.mjs).
'use strict';
const fs = require('node:fs');
// HANG_IGNORE_TERM=1: survive SIGTERM, SIGHUP and SIGINT (SIGKILL still ends it). Installed
// BEFORE the pidfile is written, so a pidfile proves the leaf ignores them.
const ignoreTerm = process.env.HANG_IGNORE_TERM === '1';
if (ignoreTerm) for (const sig of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(sig, () => {});
// HANG_MS=<n> (a positive integer, ms): a bounded life; after n ms the process exits 0 (a hooked
// script never starts). With HANG_IGNORE_TERM=1 it first sends itself a real SIGTERM, so a
// pidfile then proves it survived one.
const life = process.env.HANG_MS;
if (life !== undefined) {
    if (!/^[1-9][0-9]*$/.test(life) || !Number.isSafeInteger(Number(life))) {
        throw new RangeError('HANG_MS=' + JSON.stringify(life) + ' is not a positive integer (ms)');
    }
    if (ignoreTerm) process.kill(process.pid, 'SIGTERM');
}
const pidfile = process.env.HANG_PIDFILE;
if (pidfile) {
    fs.writeFileSync(pidfile + '.tmp', String(process.pid));
    fs.renameSync(pidfile + '.tmp', pidfile);
}
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, life === undefined ? Infinity : Number(life));
if (life !== undefined) process.exit(0);
