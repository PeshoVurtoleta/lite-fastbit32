// test/torture/t6-fb32-noinline.mjs -- AF-1 (PLAN-af1 task 9): FastBit32
// countRange B/op in a CHILD process under --no-turbo-inlining; 1.8.0
// (PLAN-wo-G2 task 3) adds the word ops xor / symmetricDifferenceSize / invert.
//
// Spawned by t6-alloc.mjs fb32NoinlineLane with the torture flags
// (--allow-natives-syntax --expose-gc --min-semi-space-size=4
// --max-semi-space-size=4) plus --no-turbo-inlining, argv[2] = the absolute
// path of the FastBit32.js under test. Under that flag countRange calls
// countMasked out of line, so a mask that is not an int32 (the de9a5d9 body's
// trailing `>>> 0` makes it a uint32 >= 2^31 whenever bit 31 is in range) is
// one HeapNumber per call. Lanes, in order:
//   countRange(i & 15, 31)  on new FB(0).union(0xA5A5A5A5 | 0)   (bit 31 in range)
//   countRange(0, 15)       same instance                         (bit 31 out of range)
//   witness                 OldCountRangeWitness below, countRange(i & 15, 31)
//   xor(M)+serialize        scratch new FB(0).union(WORD), xor(M[i & 3]) then serialize
//   symmetricDifferenceSize(M)  the countRange instance (read-only), sd(M[i & 3])
//   invert+serialize        scratch new FBI(0).union(WORD), invert then serialize (last)
// M = Int32Array [WORD, -0x80000000, -1, 0x40000001]: every mask is an int32
// (bit 31 set in three of them). The witness is a byte copy of de9a5d9's
// constructor + countMasked + countRange in its own class: it MUST box (the
// parent gates it >= 15.9 B/op), proof every run that this child can see the
// box the live lanes must not have.
// Each lane goes through harness measureBop with callees = the class methods
// it calls (countRange + countMasked; xor + serialize; symmetricDifferenceSize;
// invert + serialize); after the lane every callee must carry the TurboFan bit
// (calleesTurbofan, gated against the parent's table), else the run measured
// something else.
// env FB32_VARIANT (set by the parent from ctx.control.fb32NoinlineVariant;
// unset = the shipped class): 'invert-u32' makes FBI, the invert lane's class
// (and only that lane's), a subclass whose invert stores `~this.value >>> 0`
// -- serialize then returns a uint32 >= 2^31 through a call that is not
// inlined every second op (nominal 8 B/op), so the parent's < 0.1 row MUST
// fail. Fidelity row: new FBI(0).invert().value is 4294967295 under the
// variant, -1 without. An unknown variant name is a fails row.
// env T6_WITHHOLD (always set by the parent): off | op | callee, a key of harness
// WITHHOLD_MODES, handed to measureBop as `withhold`. Under op / callee every lane
// must fail closed (controls bop-unoptimized, bop-unoptimized-callee). Unset or
// unknown is one fails row and no lane runs.
// Prints exactly ONE stdout line `RESULT <json>`; the parent gates it (this
// child gates nothing and never poisons feedback).
//
// RESULT fields: execArgv, target (argv[2] as given), variant (FB32_VARIANT or
// null), withhold (T6_WITHHOLD or null), v8, pins (semi-space pins ok), lanes
// [{ name, callees, perOp, window0, valid, status, calleesTurbofan }] (NaN ->
// JSON null; the parent reads a non-number as NaN, never 0), moved (null = no
// lane word broke its contract: read-only words unchanged, xor scratch an int32, invert scratch
// WORD or ~WORD and an int32 without a variant), fails (load / build / oracle
// rows). Output goes through a write callback and process.exitCode, never a
// bare process.exit after a pending write (CI-3).

import { pathToFileURL } from 'node:url';
import * as h from './harness.mjs';

// byte copy of de9a5d9 (FastBit32.js 95ab856e) :31-33, :103-108, :204-207
class OldCountRangeWitness {
    constructor(initial = 0) {
        this.value = initial >>> 0;
    }

    countMasked(mask) {
        let v = this.value & mask;
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
    }

    countRange(start, end) {
        const mask = ((0xFFFFFFFF >>> (31 - (end - start))) << start) >>> 0;
        return this.countMasked(mask);
    }
}

const WORD = 0xA5A5A5A5 | 0;     // int32 with bit 31 set
const M = new Int32Array([WORD, -0x80000000, -1, 0x40000001]);   // read as M[i & 3]
const LANE_NAMES = ['countRange(i & 15, 31)', 'countRange(0, 15)', 'witness de9a5d9 countRange(i & 15, 31)',
    'xor(M)+serialize', 'symmetricDifferenceSize(M)', 'invert+serialize'];
const FB32_VARIANT_NAMES = ['invert-u32'];

const res = {
    execArgv: process.execArgv.slice(),
    target: process.argv[2] === undefined ? null : process.argv[2],
    variant: process.env.FB32_VARIANT === undefined ? null : process.env.FB32_VARIANT,
    withhold: process.env.T6_WITHHOLD === undefined ? null : process.env.T6_WITHHOLD,
    v8: process.versions.v8,
    pins: h.pinsOk(h.semiSpacePins()),
    lanes: [],
    moved: null,
    fails: []
};

function threw(e) { return (e && e.constructor ? e.constructor.name : typeof e) + ': ' + (e && e.message); }

// TurboFan bit of f after a lane, in the V8 14 layout (cold).
function turbofan(f) {
    const L = h.statusLayout();
    if (L === null || L.shift === null) return false;
    const raw = new Function('f', 'return %GetOptimizationStatus(f);');
    return (h.normalizeStatus(raw(f), L.shift) & h.OPT_TURBOFAN) !== 0;
}

// oracle: set bits of w in [start, end], by a bit loop (no mask arithmetic)
function popRange(w, start, end) {
    let n = 0;
    for (let b = start; b <= end; b++) if (((w >>> b) & 1) === 1) n++;
    return n;
}

// module-scope op factories; each is called once with a throwaway instance
// first, so no measured op is specialized on its context
function hiOp(SINK, inst) { return (i) => { SINK[0] = inst.countRange(i & 15, 31) | 0; }; }
function loOp(SINK, inst) { return (i) => { SINK[0] = inst.countRange(0, 15) | 0; }; }
function witnessHiOp(SINK, inst) { return (i) => { SINK[0] = inst.countRange(i & 15, 31) | 0; }; }
function xorOp(SINK, inst) { return (i) => { SINK[0] = inst.xor(M[i & 3]).serialize() | 0; }; }
function sdOp(SINK, inst) { return (i) => { SINK[0] = inst.symmetricDifferenceSize(M[i & 3]) | 0; }; }
function invertOp(SINK, inst) { return (i) => { SINK[0] = inst.invert().serialize() | 0; }; }

// word contracts after a lane (cold): null, or what broke
function keeps(o, want) { return Object.is(o.value, want) ? null : 'word ' + o.value + ' (want ' + want + ')'; }
function int32Word(o) { return Object.is(o.value, o.value | 0) ? null : 'word ' + o.value + ' (want an int32)'; }

async function main() {
    // own keys only: 'constructor' is not a mode; an unset T6_WITHHOLD fails too
    if (!Object.hasOwn(h.WITHHOLD_MODES, String(res.withhold))) { res.fails.push('T6_WITHHOLD ' + JSON.stringify(res.withhold) + ': unknown (known: ' + Object.keys(h.WITHHOLD_MODES).join(', ') + ')'); return; }
    if (res.target === null) { res.fails.push('argv[2] (target FastBit32.js path) is not set'); return; }
    let Lib;
    try { Lib = await import(pathToFileURL(res.target).href); } catch (e) { res.fails.push('import of ' + res.target + ' threw ' + threw(e)); return; }
    const FB = Lib.FastBit32;
    if (typeof FB !== 'function') { res.fails.push(res.target + ' exports no FastBit32 class'); return; }
    if (res.variant !== null && !FB32_VARIANT_NAMES.includes(res.variant)) { res.fails.push('FB32_VARIANT ' + JSON.stringify(res.variant) + ': unknown (known: ' + FB32_VARIANT_NAMES.join(', ') + ')'); return; }
    const FBI = res.variant === 'invert-u32' ? class extends FB { invert() { this.value = ~this.value >>> 0; return this; } } : FB;
    const fid = new FBI(0).invert().value;
    const fidWant = res.variant === 'invert-u32' ? 4294967295 : -1;
    if (!Object.is(fid, fidWant)) { res.fails.push('variant fidelity: new FBI(0).invert().value = ' + fid + ' under variant ' + JSON.stringify(res.variant) + ' (want ' + fidWant + ')'); return; }
    const W = OldCountRangeWitness;
    const SINK = h.SINK;
    const inst = new FB(0).union(WORD);
    const wit = new W(WORD);
    const wWant = WORD >>> 0;
    if (!Object.is(inst.value, WORD)) { res.fails.push('live lane word built ' + inst.value + ' (want int32 ' + WORD + ')'); return; }
    if (!Object.is(wit.value, wWant)) { res.fails.push('witness lane word built ' + wit.value + ' (want uint32 ' + wWant + ')'); return; }
    for (let s = 0; s < 16; s++) {
        const want = popRange(WORD, s, 31);
        if (inst.countRange(s, 31) !== want) res.fails.push('oracle: live countRange(' + s + ', 31) = ' + inst.countRange(s, 31) + ' (want ' + want + ')');
        if (wit.countRange(s, 31) !== want) res.fails.push('oracle: witness countRange(' + s + ', 31) = ' + wit.countRange(s, 31) + ' (want ' + want + ')');
    }
    if (inst.countRange(0, 15) !== popRange(WORD, 0, 15)) res.fails.push('oracle: live countRange(0, 15) = ' + inst.countRange(0, 15) + ' (want ' + popRange(WORD, 0, 15) + ')');
    for (let k = 0; k < 4; k++) {
        const m = M[k], x = new FB(0).union(WORD).xor(m).serialize(), d = inst.symmetricDifferenceSize(m);
        if (!Object.is(x, WORD ^ m)) res.fails.push('oracle: live xor(' + m + ').serialize() = ' + x + ' (want int32 ' + (WORD ^ m) + ')');
        if (d !== popRange(WORD ^ m, 0, 31)) res.fails.push('oracle: live symmetricDifferenceSize(' + m + ') = ' + d + ' (want ' + popRange(WORD ^ m, 0, 31) + ')');
    }
    const inv = new FBI(0).union(WORD).invert().serialize();
    if ((inv | 0) !== ~WORD || (res.variant === null && !Object.is(inv, ~WORD))) res.fails.push('oracle: live invert().serialize() on ' + WORD + ' = ' + inv + ' (want ' + (res.variant === null ? 'int32 ' : '') + ~WORD + ')');
    if (!Object.is(inst.value, WORD)) res.fails.push('oracle rows moved the read-only lane word to ' + inst.value + ' (want ' + WORD + ')');
    if (res.fails.length !== 0) return;
    hiOp(SINK, new FB(0)); loOp(SINK, new FB(0)); witnessHiOp(SINK, new W(0));   // throwaway first closures
    xorOp(SINK, new FB(0)); sdOp(SINK, new FB(0)); invertOp(SINK, new FBI(0));
    const xw = new FB(0).union(WORD);                    // xor scratch (its word moves by design)
    const iw = new FBI(0).union(WORD);                   // invert scratch (WORD <-> ~WORD)
    const CR = ['countRange', 'countMasked'];
    const fns = (C, names) => names.map((n) => C.prototype[n]);
    const invertWord = (o) => (((o.value | 0) === WORD || (o.value | 0) === ~WORD) && (res.variant !== null || Object.is(o.value, o.value | 0))
        ? null : 'word ' + o.value + ' (want ' + WORD + ' or ' + ~WORD + (res.variant === null ? ', an int32' : '') + ')');
    // [op, callee names, callee functions, word contract after the lane]
    const table = [
        [hiOp(SINK, inst), CR, fns(FB, CR), () => keeps(inst, WORD)],
        [loOp(SINK, inst), CR, fns(FB, CR), () => keeps(inst, WORD)],
        [witnessHiOp(SINK, wit), CR, fns(W, CR), () => keeps(wit, wWant)],
        [xorOp(SINK, xw), ['xor', 'serialize'], fns(FB, ['xor', 'serialize']), () => int32Word(xw)],
        [sdOp(SINK, inst), ['symmetricDifferenceSize'], fns(FB, ['symmetricDifferenceSize']), () => keeps(inst, WORD)],
        [invertOp(SINK, iw), ['invert', 'serialize'], fns(FBI, ['invert', 'serialize']), () => invertWord(iw)]
    ];
    const baseline = (i) => { SINK[0] = i | 0; };
    h.startScavengeWatch();
    try {
        for (let li = 0; li < table.length; li++) {
            const [op, names, callees, contract] = table[li];
            const m = await h.measureBop(op, baseline, { callees, withhold: h.WITHHOLD_MODES[res.withhold] });
            let tf = 0;
            for (let k = 0; k < callees.length; k++) if (turbofan(callees[k])) tf++;
            res.lanes.push({ name: LANE_NAMES[li], callees: names, perOp: m.perOp, window0: m.window0, valid: m.valid, status: m.status, calleesTurbofan: tf });
            const broke = contract();
            if (res.moved === null && broke !== null) res.moved = 'after lane ' + LANE_NAMES[li] + ': ' + broke;
        }
    } finally {
        h.stopScavengeWatch();
    }
}

try { await main(); } catch (e) { res.fails.push('child threw ' + threw(e)); }
process.stdout.write('RESULT ' + JSON.stringify(res) + '\n', () => { process.exitCode = 0; });
