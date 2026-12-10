// test/fixtures/hang.cjs -- ay G2 B3 hang leaf. Writes its pid to $HANG_PIDFILE
// (temp file + rename, so a reader never sees a partial number), then blocks on
// Atomics.wait forever (no CPU burn). It is killed only by a signal. Usable as
// `node hang.cjs` or as a --require hook (next burst).
'use strict';
const fs = require('node:fs');
// HANG_IGNORE_TERM=1: survive SIGTERM (only SIGKILL ends it). Installed BEFORE the
// pidfile is written, so a pidfile proves the leaf ignores SIGTERM.
if (process.env.HANG_IGNORE_TERM === '1') process.on('SIGTERM', () => {});
const pidfile = process.env.HANG_PIDFILE;
if (pidfile) {
    fs.writeFileSync(pidfile + '.tmp', String(process.pid));
    fs.renameSync(pidfile + '.tmp', pidfile);
}
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
