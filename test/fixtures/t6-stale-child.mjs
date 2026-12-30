// test/fixtures/t6-stale-child.mjs -- child of test/T6Drain.test.mjs (burst bf; the T6 S4 cursor-loop shape).
//   node <torture flags> t6-stale-child.mjs <harness.mjs>
// Two lanes share one op literal. Word 0 never enters the bit loop, so the feedback the lanes share has a
// gap there. V8 requests a concurrent TurboFan job for the op when its SECOND closure (lane 1 << 30) is
// created, and starts it at the first call. The child makes the two halves of the hosted text certain: the
// job reads the feedback EARLY (gate() waits for it at the op's first entry, before the loop body ran) and
// is installed LATE (the baseline holds finalization just before that entry; the harness's next drain
// installs the job and releases the hold). Not held inside the op: that native installs finished jobs itself.
// Prints one JSON line { lanes: [{ word, status, valid, job, held }] }; `job` / `held` are raw
// %GetOptimizationStatus words of the op at its first entry, before / after the wait (V8 14).
import { pathToFileURL } from 'node:url';

const h = await import(pathToFileURL(process.argv[2]).href);
h.statusLayout();    // detect the natives first: that call drains the compile queues
const hold = new Function('%DisableOptimizationFinalization();');
const wait = new Function('%WaitForBackgroundOptimization();');
const status = new Function('f', 'return %GetOptimizationStatus(f);');
const SINK = new Int32Array(2);

let armed = false, current = null, job = 0, held = 0;
function gate() {
    if (!armed) return;
    armed = false;
    job = status(current);
    wait();
    held = status(current);
}
const base = (i) => { if (armed) hold(); SINK[1] = i; };

const lanes = [];
for (const word of [0, 1 << 30]) {
    const op = (i) => {
        gate();
        let acc = i & 1;
        for (let m = word; m !== 0; m &= m - 1) { const b = 31 - Math.clz32(m & -m); acc = (acc + b) | 0; }
        SINK[0] = acc;
    };
    current = op; job = 0; held = 0; armed = true;
    const m = await h.measureBop(op, base);
    lanes.push({ word, status: m.status, valid: m.valid, job, held });
}
process.stdout.write(JSON.stringify({ lanes }) + '\n', () => process.exit(0));
