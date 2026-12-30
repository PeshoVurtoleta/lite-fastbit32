// test/fixtures/t6-drain-child.mjs -- child of test/T6Drain.test.mjs (burst bc, N3; the P2a probe shape).
//   node <torture flags> t6-drain-child.mjs <harness.mjs> <g size>
// The job for callee g is started by plain calls INSIDE measureBop's warm loop, at the op's first i === 1
// call: a job started earlier would be installed by the predrain (burst bf). Call-count tiering starts no
// job for a prepared function (a second closure of its literal can get one), so callees[0] hands measureBop
// a decoy at its first read, the prepare step, and g is prepared here once its job exists. The job is
// installed with %FinalizeOptimization() from a getter on callees[1] at its second read, i.e. right after
// measureBop asked to optimize g: that stands for the interrupt which does so by chance. The op calls g
// only to start the job. Prints one JSON line; `job` and `marked` are raw %GetOptimizationStatus words of
// g (V8 14).
import { pathToFileURL } from 'node:url';

const h = await import(pathToFileURL(process.argv[2]).href);
const size = Number(process.argv[3]);
// detect the natives BEFORE g is warmed: that first call must not finish g's job on the harness's behalf
h.statusLayout();
const finalize = new Function('%FinalizeOptimization();');
const status = new Function('f', 'return %GetOptimizationStatus(f);');
const prepare = new Function('f', '%PrepareFunctionForOptimization(f);');
const SINK = new Int32Array(4);
const g = new Function('a', 'let x = a | 0;' + Array.from({ length: size }, (_, k) => 'x = (Math.imul(x, ' + (2 * k + 3) + ') + ' + k + ') ^ (x >>> 3);').join('') + 'return x;');
const decoy = new Function('a', 'return (a + 5) | 0;');
const tail = new Function('a', 'return (a + 7) | 0;');

let n = 0, job = 0;
function startJob() {
    while ((status(g) & 0x200) === 0 && n < 1e5) { g(n); n++; }
    job = status(g);
    prepare(g);
}
const op = (i) => { if (i === 1 && n === 0) startJob(); SINK[0] = i; };
const base = (i) => { SINK[1] = i; };

let reads0 = 0, reads1 = 0, marked = 0;
const callees = [g, tail];
Object.defineProperty(callees, 0, { enumerable: true, get() { return ++reads0 === 1 ? decoy : g; } });
Object.defineProperty(callees, 1, { enumerable: true, get() {
    if (++reads1 === 2) { marked = status(g); finalize(); }
    return tail;
} });
const m = await h.measureBop(op, base, { callees });
const line = JSON.stringify({ status: m.status, perOp: String(m.perOp), valid: m.valid, job, marked, unavailable: h.optimizationUnavailable() });
process.stdout.write(line + '\n', () => process.exit(0));
