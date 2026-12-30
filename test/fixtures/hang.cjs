// test/fixtures/hang.cjs -- ay G2 B3 hang leaf. Writes its pid to $HANG_PIDFILE
// (temp file + rename, so a reader never sees a partial number), then blocks on
// Atomics.wait forever, or HANG_MS (no CPU burn). Without HANG_MS it is killed only by
// a signal. Usable as `node hang.cjs` or as a --require hook (GrandchildTimeout.test.mjs).
'use strict';
const fs = require('node:fs');
// HANG_IGNORE_TERM=1: survive SIGTERM (only SIGKILL ends it). Installed BEFORE the
// pidfile is written, so a pidfile proves the leaf ignores SIGTERM.
if (process.env.HANG_IGNORE_TERM === '1') process.on('SIGTERM', () => {});
// HANG_MS=<n> (a positive integer, ms): a bounded life. The process first sends itself a
// real SIGTERM, so a pidfile then proves it survived one; after n ms it exits 0 (a hooked
// script never starts).
const life = process.env.HANG_MS;
if (life !== undefined) {
    if (!/^[1-9][0-9]*$/.test(life) || !Number.isSafeInteger(Number(life))) {
        throw new RangeError('HANG_MS=' + JSON.stringify(life) + ' is not a positive integer (ms)');
    }
    process.kill(process.pid, 'SIGTERM');
}
const pidfile = process.env.HANG_PIDFILE;
if (pidfile) {
    fs.writeFileSync(pidfile + '.tmp', String(process.pid));
    fs.renameSync(pidfile + '.tmp', pidfile);
}
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, life === undefined ? Infinity : Number(life));
if (life !== undefined) process.exit(0);
