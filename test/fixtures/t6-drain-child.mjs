// test/fixtures/t6-drain-child.mjs -- child of test/T6Drain.test.mjs (burst bc, N3; the P2a probe shape).
//   node <torture flags> t6-drain-child.mjs <harness.mjs> <g size>
// The job for callee g is started by plain calls BEFORE measureBop (V8 starts no job for a prepared
// function), and installed with %FinalizeOptimization() from a getter on callees[1] at its second read,
// i.e. right after measureBop asked to optimize g: that stands for the interrupt which does so by chance. The op never
// calls g. Prints one JSON line; `job` and `marked` are raw %GetOptimizationStatus words of g (V8 14).
import { pathToFileURL } from 'node:url';

const h = await import(pathToFileURL(process.argv[2]).href);
const size = Number(process.argv[3]);
// detect the natives BEFORE g is warmed: that first call must not finish g's job on the harness's behalf
h.statusLayout();
const finalize = new Function('%FinalizeOptimization();');
const status = new Function('f', 'return %GetOptimizationStatus(f);');
const SINK = new Int32Array(4);
const g = new Function('a', 'let x = a | 0;' + Array.from({ length: size }, (_, k) => 'x = (Math.imul(x, ' + (2 * k + 3) + ') + ' + k + ') ^ (x >>> 3);').join('') + 'return x;');
const tail = new Function('a', 'return (a + 7) | 0;');
const op = (i) => { SINK[0] = i; };
const base = (i) => { SINK[1] = i; };

let reads = 0, marked = 0;
const callees = [g, tail];
Object.defineProperty(callees, 1, { enumerable: true, get() {
    if (++reads === 2) { marked = status(g); finalize(); }
    return tail;
} });
let n = 0;
while ((status(g) & 0x200) === 0 && n < 1e5) { g(n); n++; }
const job = status(g);
const m = await h.measureBop(op, base, { callees });
const line = JSON.stringify({ status: m.status, perOp: String(m.perOp), valid: m.valid, job, marked, unavailable: h.optimizationUnavailable() });
process.stdout.write(line + '\n', () => process.exit(0));
