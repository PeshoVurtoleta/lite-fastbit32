// test/fixtures/hang-tree.mjs -- ay G2 B3 stand-in for witness.mjs -> run-one.
// Default: execFileSync's a hang.cjs leaf (a grandchild that outlives a plain
// SIGTERM to this process) and blocks. FAKE_EXIT=<n>: print a fixed stdout and
// exit n. FAKE_SIGNAL=<SIG>: print the same stdout and kill itself with SIG.
import { execFileSync } from 'node:child_process';
import { writeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const FIXED = 'fake-out\n';
const env = process.env;

if (env.FAKE_EXIT !== undefined) {
  writeSync(1, FIXED);
  process.exit(Number(env.FAKE_EXIT));
} else if (env.FAKE_SIGNAL !== undefined) {
  writeSync(1, FIXED);
  process.kill(process.pid, env.FAKE_SIGNAL);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
} else {
  const leaf = join(dirname(fileURLToPath(import.meta.url)), 'hang.cjs');
  // stdio ignored: the leaf must not hold this process's pipes open.
  execFileSync(process.execPath, [leaf], { env, stdio: 'ignore' });
}
