// test/torture/t6-alloc.mjs -- the zero-alloc gate.
//
//   Budget lane (C1): the GATE is a manual GcProfiler over the hot mix,
//     checkNoGc(summary, {maxMajor:0, maxPauseMs:4}) AFTER an awaited settle so
//     the PerformanceObserver has delivered its GC entries. The budget-major
//     control fires one gc() in the mix -> a major and/or a > 4ms pause -> fail.
//
//   Blind-measureOps pin (ROADMAP "Upstream gaps"): measureOps with a gc()
//     injected in its steady phase STILL reports verdict 'pass' / major 0 (its
//     summary is built before the observer fires). Pinned here so if a
//     lite-gc-profiler release fixes it, this pin goes red and must be flipped
//     on purpose (and the budget gate can then move onto measureOps).
//
//   Steady-state B/op lane (C9): new-space delta over K ops (windows that
//     scavenged are discarded, read after an awaited settle), min over windows
//     1..7, minus an empty-loop baseline. SIGNED lanes are built THROUGH A
//     MUTATOR (new FB(0).union(int32)) so the stored word is a real signed int32,
//     asserted === LANE_INT32 both BEFORE and AFTER the measurement. The
//     composite hot surface uses WORD-PRESERVING mutator pairs (toggle b;
//     toggle b, xor(MASK31) x2, invert() x2) so the lane word never collapses
//     to 0 (unsigned lanes add only the read-only symmetricDifferenceSize). UNSIGNED double lanes are
//     READ-ONLY (a mutator would coerce them to int32); their value is re-checked
//     unchanged. EVERY lane (signed and unsigned) is gated < 0.1 B/op -- the
//     threshold never changes under a control. highestClearBit has its own lane
//     per signed word, gated < 0.1 on bit-31-SET and bit-31-CLEAR words alike
//     (until S3 / 1.3.0 the bit-31-clear rows were EXPECTED-RED at ~32 B/op:
//     the 1.2.1 body's `~value >>> 0` boxed; the branchless body does not). The shared megamorphic
//     call site is measured (sharedHasAll + sharedForEach), gated < 0.1. Every
//     comparison is NaN-fails-closed (`valid < 3 || !(perOp < 0.1)`).
//
//   S5 Tier-2 lane (1.5.0): select + the two statics on every key-matrix lane,
//     gated < 0.1 B/op like the S4 lane; the bop-box control turns it red.
//
//   Closure scavenge lane: the ROADMAP FB-11 shape forEach(b => a += b + i)
//     through the real forEach. Module-scope callback churns 0; a per-op closure
//     (foreach-closure control) churns dozens. Gate <= 2.
//
//   FastBit64 lanes (B-S3 / B-S5, 1.7.0): see fb64Lanes below; the
//     --no-turbo-inlining child (B-S4) and the d8 lane (B-S6): see
//     fb64NoinlineLane / fb64D8Lane at the end.
//
//   FastBit32 noinline lane (AF-1): countRange(i & 15, 31) and (0, 15) in a
//     --no-turbo-inlining child, gated < 0.1 B/op, plus a de9a5d9-body witness
//     gated >= 15.9 every run; 1.8.0 adds xor(M)+serialize,
//     symmetricDifferenceSize(M) and invert+serialize (< 0.1); see
//     fb32NoinlineLane.

import { measureOps, GcProfiler, checkNoGc } from '@zakkster/lite-gc-profiler';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fb64Variant, LIB_PATH, KEXPORT_KERNELS } from './fb64-variants.mjs';
import { FB64_LANES, fb64Fixture, fb64LaneCallees, fb64FixtureMoved } from './fb64-lanes.mjs';
import { FB32_NOINLINE_LANES } from './fb32-lanes.mjs';
import { fb64D8Verdict } from './fb64-d8-verdict.mjs';
import { fb1024D8Verdict } from './fb1024-d8-verdict.mjs';
import { d8Probe } from './d8-probe.mjs';
import { childReason, tightCap } from '../witness/child-cap.mjs';

const MASK = 0x0F0F0F0F;       // int32 mask (no bit 31): signedness-safe
const MASK31 = 0xA5A5A5A5 | 0;  // int32 mask WITH bit 31 (1.8.0 word ops: xor / sd)
// a lane whose code was not verified-optimized names the reason (cold path)
const optNote = (m) => (m.status === 'optimized' ? '' : ' -- ' + m.status);
const BOX = [{}];              // tagged-elements array: forces a HeapNumber box
// the withhold mode a control asks for: a key of harness WITHHOLD_MODES. The
// inlined lanes and both noinline children (env T6_WITHHOLD) take it from here.
const withholdMode = (ctx) => (ctx.control.bopUnoptimized === true ? 'op' : (ctx.control.bopUnoptimizedCallee === true ? 'callee' : 'off'));

// ---- T6-FIX2 feedback-poisoning pre-pass (harness poisonCallFeedback) ------
// One row per FB method that feeds this.value to a Math.* call: [name, args
// source] (args see only literals and `cb`, the harness no-op callback that
// forEach gets). The rows must equal harness mathFieldCensus(ctx.FB) both
// ways -- a method added or removed without its row fails T6 closed. The
// census excludes `constructor` explicitly (its source is the class text).
const POISON_ROWS = [
    ['count', ''],
    ['countMasked', '0x0F0F0F0F'],
    ['symmetricDifferenceSize', '0x0F0F0F0F'],
    ['lowest', ''],
    ['highest', ''],
    ['forEach', 'cb'],
    ['nextClearBit', ''],
    ['highestClearBit', ''],
    ['nextSetBit', '0'],
    ['prevSetBit', '31'],
    ['rank', '31'],
    ['toArray', '']
];

// The poison witness: a byte copy of the 9f57c7c (1.6.0) FastBit32
// constructor + highest in its own class. After the same pre-pass (tag
// 'witness') its unsigned lanes MUST read >= 15.9 B/op (the old body boxes
// through the poisoned clz32 slot) and its 0x40000000 lane < 0.1 (an int32
// passes as a Smi): proof, every run, that the pre-pass mechanism poisons a
// clz32 slot on this V8. It is a fresh class, so it does NOT see FB's feedback
// history (R1, the 1.6.0 body in a full run, is the check for that).
class OldHighestWitness {
    constructor(initial = 0) {
        this.value = initial >>> 0;
    }

    highest() {
        return 31 - Math.clz32(this.value);
    }
}
const WITNESS_LANES = new Float64Array([0xFFFFFFFF, 2 ** 31, 0x40000000]);
const WITNESS_NAMES = ['0xFFFFFFFF', '2**31', '0x40000000'];

// Measured ops come from module-scope factories, each called once with a
// throwaway instance before its first measured lane: the op literal's
// feedback cell is then "many closures", so TurboFan cannot specialize a
// measured op on its context. Defensive: no folding was observed with the
// caller-store pre-pass (review mutants mC / mD); kept so a future one-closure
// op cannot fold `inst.value` to a constant and read 0 B/op even through a
// poisoned slot (orch-confirm, earlier shape: 2**31 first = -0.017,
// 0xFFFFFFFF second = 16.000).
function witnessOp(h, inst) {
    return (i) => { h.SINK[0] = inst.highest() | 0; };
}

// composite ops: bodies identical to the pre-T6-FIX2 inline literals, plus the
// 1.8.0 word ops (symmetricDifferenceSize(MASK31); signed: xor / invert pairs)
function compositeSigned(h, inst, bopBox) {
    return (i) => {
        const b = i & 31;
        h.SINK[0] = inst.count() | 0;
        h.SINK[1] = inst.lowest() | 0;
        h.SINK[2] = inst.highest() | 0;
        h.SINK[3] = inst.nextClearBit() | 0;
        h.SINK[0] = inst.has(b) ? 1 : 0;
        h.SINK[1] = inst.hasAll(MASK) ? 1 : 0;
        h.SINK[2] = inst.hasAny(MASK) ? 1 : 0;
        h.SINK[3] = inst.hasNone(MASK) ? 1 : 0;
        h.SINK[0] = inst.countMasked(MASK) | 0;
        h.SINK[1] = inst.countRange(0, 15) | 0;
        h.SINK[3] = inst.symmetricDifferenceSize(MASK31) | 0;
        inst.toggle(b); inst.toggle(b);           // WORD-PRESERVING
        inst.xor(MASK31); inst.xor(MASK31);       // WORD-PRESERVING
        inst.invert(); inst.invert();             // WORD-PRESERVING
        if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
    };
}

function compositeUnsigned(h, inst, bopBox) {
    return (i) => {                                     // unsigned: READ-ONLY
        const b = i & 31;
        h.SINK[0] = inst.count() | 0;
        h.SINK[1] = inst.lowest() | 0;
        h.SINK[2] = inst.highest() | 0;
        h.SINK[3] = inst.nextClearBit() | 0;
        h.SINK[0] = inst.has(b) ? 1 : 0;
        h.SINK[1] = inst.hasAll(MASK) ? 1 : 0;
        h.SINK[2] = inst.hasAny(MASK) ? 1 : 0;
        h.SINK[3] = inst.hasNone(MASK) ? 1 : 0;
        h.SINK[0] = inst.countMasked(MASK) | 0;
        h.SINK[1] = inst.countRange(0, 15) | 0;
        h.SINK[3] = inst.symmetricDifferenceSize(MASK31) | 0;
        if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
    };
}

export async function run(ctx) {
    const FB = ctx.FB;
    const h = ctx.h;
    const fails = [];
    let green = 0;
    const measures = ctx.measures;

    // ---- budget lane: manual GcProfiler is the gate -------------------------
    const budgetInst = new FB(0xA5A5A5A5);
    const bm = ctx.control.budgetMajor === true;
    const mix = (i) => {
        budgetInst.add(i & 31);
        budgetInst.toggle((i >> 1) & 31);
        h.SINK[0] = budgetInst.count() | 0;
        h.SINK[1] = budgetInst.lowest() | 0;
        budgetInst.remove(i & 31);
        if (bm && i > 0 && (i % 40000) === 0) globalThis.gc();
    };
    // diagnostic only (NOT a gate): bytesPerOp
    const r = measureOps(mix, { ops: 200000, warmup: 20000, stabilize: 'deep' });
    measures.budgetBytesPerOp = r.bytesPerOp;
    // the real gate: manual profiler + awaited settle + checkNoGc
    {
        const p = new GcProfiler().start();
        for (let i = 0; i < 200000; i++) mix(i);
        await h.settle(50);
        const s = p.summary();
        p.stop();
        const g = checkNoGc(s, { maxMajor: 0, maxPauseMs: 4 });
        measures.budgetMajor = s.gc.major;
        measures.budgetMaxMs = s.gc.maxMs;
        measures.budgetVerdict = g.verdict;
        if (g.verdict !== 'pass') {
            fails.push('T6 budget: checkNoGc ' + g.verdict + ' (major=' + s.gc.major + ' maxMs=' + s.gc.maxMs.toFixed(2) + ')');
        }
    }

    // ---- blind-measureOps pin (expected-blind; see ROADMAP Upstream gaps) ---
    {
        const bi = new FB(0x5A5A5A5A);
        const blindMix = (i) => {
            bi.add(i & 31); bi.toggle((i >> 1) & 31);
            h.SINK[0] = bi.count() | 0; bi.remove(i & 31);
            if (i > 0 && (i % 40000) === 0) globalThis.gc(); // injected collection
        };
        const br = measureOps(blindMix, { ops: 200000, warmup: 20000, stabilize: 'deep' });
        const bg = checkNoGc(br.summary, { phases: { steady: { maxMajor: 0 } } });
        measures.blindVerdict = bg.verdict;
        measures.blindMajor = br.summary.gc.major;
        // S0 behaviour: measureOps is BLIND to the injected gc() -> pass / 0.
        // If that changes (upstream fix), this fails -> flip the pin on purpose
        // and move the budget gate onto measureOps.
        if (!(bg.verdict === 'pass' && br.summary.gc.major === 0)) {
            fails.push('T6 blind-pin: measureOps now SEES an injected steady gc() (verdict=' + bg.verdict + ' major=' + br.summary.gc.major + ') -- upstream fixed, flip the pin');
        }
    }

    // ---- shared call site warmup (megamorphic) ------------------------------
    h.warmShared(FB);
    function sinkCb(bit) { h.SINK[3] = bit; }
    const baseline = (i) => { h.SINK[0] = i | 0; };
    const bopBox = ctx.control.bopBox === true;
    // Verified optimization (harness measureBop): every lane's op, the baseline
    // and EVERY function an op can reach -- all methods / getters / statics of
    // FB, FB1024, BitMapper and the look-alikes, the shared call sites and
    // sinkCb -- are forced to TurboFan and verified before and after each
    // window; an unverified lane fails closed with the reason. bop-unoptimized
    // withholds optimization of each op, bop-unoptimized-callee of callees[0]:
    // each MUST fail its lanes that way, here and in both noinline children.
    const bopOpts = {
        callees: [...h.collectMethods(FB, ctx.FB1024, ctx.Mapper, ...h.LOOKALIKES), h.sharedHasAll, h.sharedForEach, sinkCb],
        withhold: h.WITHHOLD_MODES[withholdMode(ctx)]
    };
    const bopOpt = { lanes: 0, verified: 0, tracked: 2 + bopOpts.callees.length, first: null };
    measures.bopOpt = bopOpt;
    const bop = async (op, opts = bopOpts) => {
        const m = await h.measureBop(op, baseline, opts);
        bopOpt.lanes++;
        if (m.status === 'optimized') bopOpt.verified++;
        else if (bopOpt.first === null) bopOpt.first = m.status;
        return m;
    };

    // ---- T6-FIX2 pre-pass: census check, then poison FB and the witness ----
    // Setup only (no window is open): census + callers allocate here, never in
    // a measured window. measures.poison holds strings / ints only.
    const census = h.mathFieldCensus(FB);
    const rowNames = POISON_ROWS.map((r) => r[0]);
    const missing = census.filter((n) => !rowNames.includes(n));
    const extra = rowNames.filter((n) => !census.includes(n));
    if (missing.length > 0 || extra.length > 0) {
        fails.push('T6 poison census: POISON_ROWS != mathFieldCensus(FB) (constructor excluded): missing rows [' + missing.join(',') + '], rows not in the census [' + extra.join(',') + '] -- fail closed');
    }
    const pz = h.poisonCallFeedback(FB, POISON_ROWS, 't6poison_fb');
    if (pz.fail !== null) fails.push('T6 poison pre-pass: ' + pz.fail);
    const pw = h.poisonCallFeedback(OldHighestWitness, [['highest', '']], 't6poison_witness');
    if (pw.fail !== null) fails.push('T6 poison pre-pass (witness): ' + pw.fail);
    measures.poison = {
        rows: POISON_ROWS.length | 0,
        census: census.length | 0,
        censusNames: census.join(','),
        maglev: pz.maglev | 0,
        deopted: pz.deopted.join(','),
        witnessMaglev: pw.maglev | 0,
        witnessDeopted: pw.deopted.join(','),
        fail: (pz.fail === null ? '' : pz.fail) + (pw.fail === null ? '' : (pz.fail === null ? '' : ' | ') + pw.fail)
    };
    console.error('MEASURE T6 poison pre-pass rows=' + POISON_ROWS.length + ' census=' + census.length + ' (constructor excluded) maglev=' + pz.maglev + '/' + POISON_ROWS.length +
        ' deopted=[' + measures.poison.deopted + ']; witness maglev=' + pw.maglev + '/1 deopted=[' + measures.poison.witnessDeopted + '] [gated: rows == census both ways, every caller Maglev-compiled]');

    // ---- poison witness (1.6.0 highest body), measured before the composite lane
    const witnessOpts = { callees: [...bopOpts.callees, OldHighestWitness.prototype.highest], withhold: bopOpts.withhold };
    witnessOp(h, new OldHighestWitness(0));                // throwaway first closure
    const witnessByLane = [];
    for (let li = 0; li < WITNESS_LANES.length; li++) {
        const inst = new OldHighestWitness(WITNESS_LANES[li]);
        const m = await bop(witnessOp(h, inst), witnessOpts);
        const boxes = li < 2;                              // unsigned lanes box, 0x40000000 does not
        witnessByLane.push({ name: WITNESS_NAMES[li], perOp: m.perOp, window0: m.window0, valid: m.valid, boxes });
        console.error('MEASURE T6 poison witness (1.6.0 highest body, poisoned slot) lane ' + WITNESS_NAMES[li] + ' = ' + Number(m.perOp).toFixed(3) + ' B/op (window0 ' + Number(m.window0).toFixed(3) + ', ' + m.valid + ' valid, ' + m.status + ') [gated ' + (boxes ? '>=15.9' : '<0.1') + ']');
        if (boxes) {
            if (m.valid < 3 || !(m.perOp >= 15.9)) fails.push('T6 poison witness: lane ' + WITNESS_NAMES[li] + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected >= 15.9, >= 3 valid: the 1.6.0 highest body boxes through a poisoned clz32 slot) -- the pre-pass did not take' + optNote(m));
        } else if (m.valid < 3 || !(m.perOp < 0.1)) {
            fails.push('T6 poison witness: lane ' + WITNESS_NAMES[li] + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid: an int32 passes a poisoned slot as a Smi)' + optNote(m));
        }
    }
    measures.witnessByLane = witnessByLane;

    // ---- B-S3 / B-S5 FastBit64: census, poisoning pass, inlined + witness +
    // scavenge lanes (see fb64Lanes); a throw is a fail row, never a crash
    try { await fb64Lanes(ctx, fails, baseline, bop, bopOpts); } catch (e) { fails.push('T6 FB64: lanes threw ' + e.constructor.name + ': ' + e.message); }
    // B-S4: the same table in a --no-turbo-inlining child; B-S6: the d8 lane
    try { fb64NoinlineLane(ctx, fails); } catch (e) { fails.push('T6 FB64 noinline: lane threw ' + e.constructor.name + ': ' + e.message); }
    // AF-1: FastBit32 countRange in a --no-turbo-inlining child (live + witness)
    try { fb32NoinlineLane(ctx, fails); } catch (e) { fails.push('T6 FB32 noinline: lane threw ' + e.constructor.name + ': ' + e.message); }
    try { fb64D8Lane(ctx, fails); } catch (e) { fails.push('T6 FB64 d8: lane threw ' + e.constructor.name + ': ' + e.message); }

    // ---- per-lane composite B/op (signed gated, unsigned read-only/printed) -
    const bopByLane = [];
    compositeSigned(h, new FB(0), bopBox);                 // throwaway first closures
    compositeUnsigned(h, new FB(0), bopBox);
    for (let li = 0; li < h.LANE_VALUES.length; li++) {
        const signed = h.LANE_SIGNED[li] === 1;
        const want = signed ? h.LANE_INT32[li] : h.LANE_VALUES[li];
        const inst = signed ? new FB(0).union(h.LANE_INT32[li]) : new FB(h.LANE_VALUES[li]);
        if (!Object.is(inst.value, want)) {
            fails.push('T6 B/op: lane ' + h.LANE_NAMES[li] + ' built value ' + inst.value + ' !== ' + want + ' (fail closed)');
            continue;
        }
        const op = signed ? compositeSigned(h, inst, bopBox) : compositeUnsigned(h, inst, bopBox);
        const m = await bop(op);
        if (!Object.is(inst.value, want)) {
            fails.push('T6 B/op: lane ' + h.LANE_NAMES[li] + ' value moved to ' + inst.value + ' during measurement (expected ' + want + ')');
        }
        bopByLane.push({ name: h.LANE_NAMES[li], perOp: m.perOp, window0: m.window0, valid: m.valid, signed });
        // EVERY lane is gated < 0.1 B/op (clean lanes read within +/-0.02; the
        // threshold must not change under a control). The bop-box control injects
        // one HeapNumber per op -> ~16 B/op -> every lane fails.
        if (m.valid < 3 || !(m.perOp < 0.1)) {
            fails.push('T6 B/op: ' + (signed ? 'SIGNED' : 'unsigned') + ' lane ' + h.LANE_NAMES[li] + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        }
    }
    measures.bopByLane = bopByLane;

    // ---- highestClearBit: gated < 0.1 on bit-31-set AND bit-31-clear words --
    const hcbByLane = [];
    for (let li = 0; li < 4; li++) {           // signed lanes only
        const inst = new FB(0).union(h.LANE_INT32[li]);
        const bit31Clear = ((inst.value >>> 31) & 1) === 0; // ~value has bit 31 -> boxes
        const op = (i) => { h.SINK[0] = inst.highestClearBit() | 0; };
        const m = await bop(op);
        hcbByLane.push({ name: h.LANE_NAMES[li], perOp: m.perOp, valid: m.valid, red: bit31Clear });
        if (m.valid < 3) { fails.push('T6 hcb: lane ' + h.LANE_NAMES[li] + ' had < 3 valid windows (NaN fails closed)' + optNote(m)); continue; }
        // Flipped in S3 (FB-09): the bit-31-clear rows were expected-red
        // (~32 B/op) under the 1.2.1 `~value >>> 0` body; now every row is gated.
        if (!(m.perOp < 0.1)) fails.push('T6 hcb: bit-31-' + (bit31Clear ? 'clear' : 'set') + ' lane ' + h.LANE_NAMES[li] + ' = ' + Number(m.perOp).toFixed(3) + ' B/op (expected < 0.1)' + optNote(m));
    }
    measures.hcbByLane = hcbByLane;

    // ---- S4 Tier-1 lane: cursor loop, rank, equals, equalsValue, isSubsetOf, set, copy, BitMapper.bit/size --
    // Every key-matrix lane (signed AND unsigned). `inst` is READ-ONLY (its
    // value is re-checked unchanged); set/copy write a scratch instance, so the
    // unsigned lanes are measured too. Gated < 0.1 B/op, NaN fails closed.
    const s4ByLane = [];
    const scratch = new FB(0);
    const S4_NAMES = [];                                   // built once, cold
    for (let n = 0; n < 32; n++) S4_NAMES.push('c' + n);
    const s4Mapper = new ctx.Mapper(S4_NAMES);
    for (let li = 0; li < h.LANE_VALUES.length; li++) {
        const signed = h.LANE_SIGNED[li] === 1;
        const want = signed ? h.LANE_INT32[li] : h.LANE_VALUES[li];
        const inst = signed ? new FB(0).union(h.LANE_INT32[li]) : new FB(h.LANE_VALUES[li]);
        const twin = signed ? new FB(h.LANE_VALUES[li]) : new FB(0).union(h.LANE_VALUES[li] | 0);
        const op = (i) => {
            let acc = 0;
            for (let b = inst.nextSetBit(0); b !== -1; b = inst.nextSetBit(b + 1)) acc = (acc + b) | 0;
            h.SINK[0] = acc;
            h.SINK[2] = inst.rank(i & 31) | 0;
            h.SINK[3] = (inst.equals(twin) ? 1 : 0) | (inst.isSubsetOf(MASK) ? 2 : 0);
            scratch.set(inst.value);
            scratch.copy(inst);
            // every result reaches a sink (no dead store): prevSetBit, equalsValue,
            // BitMapper.bit (Map lookup + shift) and BitMapper.size (getter)
            h.SINK[1] = (inst.prevSetBit(i & 31) | 0) ^ (scratch.equalsValue(inst.value) ? 64 : 0) ^
                s4Mapper.bit(S4_NAMES[i & 31]) ^ s4Mapper.size;
            if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
        };
        const m = await bop(op);
        if (!Object.is(inst.value, want)) {
            fails.push('T6 S4: lane ' + h.LANE_NAMES[li] + ' value moved to ' + inst.value + ' during measurement (expected ' + want + ')');
        }
        s4ByLane.push({ name: h.LANE_NAMES[li], perOp: m.perOp, window0: m.window0, valid: m.valid, signed });
        if (m.valid < 3 || !(m.perOp < 0.1)) {
            fails.push('T6 S4: lane ' + h.LANE_NAMES[li] + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        }
    }
    measures.s4ByLane = s4ByLane;

    // ---- S5 Tier-2 lane: select, static nextSubset, static nextCombination --
    // Every key-matrix lane (signed AND unsigned). `inst` is READ-ONLY (value
    // re-checked unchanged). select(i % 33) sweeps k = 0..32 (32 is past every
    // count but the full word's: the -1 sentinel path). The static walk state
    // lives in an Int32Array(2) so nothing boxes: S5W[0] walks the submasks of
    // the lane word (nextSubset(0, m) wraps to m, so it cycles), S5W[1] walks
    // the 3-of-32 combinations from 7 and restarts at 7 on the 0 sentinel
    // (bit-31 words included). nextCombination(inst.value) feeds the raw lane
    // word (an unsigned double on the unsigned lanes). Gated < 0.1 B/op, >= 3
    // valid windows, NaN fails closed. The MEASURE line is printed here.
    const s5ByLane = [];
    const S5W = new Int32Array(2);
    for (let li = 0; li < h.LANE_VALUES.length; li++) {
        const signed = h.LANE_SIGNED[li] === 1;
        const want = signed ? h.LANE_INT32[li] : h.LANE_VALUES[li];
        const inst = signed ? new FB(0).union(h.LANE_INT32[li]) : new FB(h.LANE_VALUES[li]);
        S5W[0] = 0;
        S5W[1] = 7;
        const op = (i) => {
            h.SINK[0] = inst.select(i % 33);
            S5W[0] = FB.nextSubset(S5W[0], inst.value);
            const nc = FB.nextCombination(S5W[1]);
            S5W[1] = nc === 0 ? 7 : nc;
            h.SINK[1] = S5W[0] ^ nc;
            h.SINK[3] = FB.nextCombination(inst.value);
            if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
        };
        const m = await bop(op);
        if (!Object.is(inst.value, want)) {
            fails.push('T6 S5: lane ' + h.LANE_NAMES[li] + ' value moved to ' + inst.value + ' during measurement (expected ' + want + ')');
        }
        s5ByLane.push({ name: h.LANE_NAMES[li], perOp: m.perOp, window0: m.window0, valid: m.valid, signed });
        if (m.valid < 3 || !(m.perOp < 0.1)) {
            fails.push('T6 S5: lane ' + h.LANE_NAMES[li] + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        }
    }
    measures.s5ByLane = s5ByLane;
    for (const lane of s5ByLane) {
        console.error('MEASURE S5 select/nextSubset/nextCombination lane ' + lane.name + ' = ' + Number(lane.perOp).toFixed(3) + ' B/op (window0 ' + Number(lane.window0).toFixed(3) + ', ' + lane.valid + ' valid) [gated <0.1]');
    }

    // ---- S4b FastBit1024 lane: acquire+release, has, nextClearBit, lowest,
    // highest, the nextSetBit cursor loop, hasAll/hasAny. Two pool shapes: the
    // one free slot in word 0 (slot 5) and in word 31 (slot 1000); every other
    // word is full (bit 31 set in every word). The pool snapshot is re-checked
    // unchanged after the measurement. Gated < 0.1 B/op, NaN fails closed.
    const fb1024ByLane = [];
    const C1024 = ctx.FB1024;
    const sig1024 = new C1024().add(0).add(31).add(63).add(992).add(1023);
    for (const freeSlot of [5, 1000]) {
        const pool = new C1024();
        for (let i = 0; i < 1024; i++) if (i !== freeSlot) pool.add(i);
        const snap = ctx.oracle.fb1024Snapshot(pool);
        const op = (i) => {
            const x = pool.acquire();
            pool.release(x);
            let acc = x ^ (pool.has(i & 1023) ? 1 : 0) ^ pool.nextClearBit() ^ pool.lowest() ^ pool.highest();
            for (let b = sig1024.nextSetBit(0), n = 0; b !== -1 && n <= 1024; b = sig1024.nextSetBit(b + 1), n++) acc = (acc + b) | 0; // bounded: a wrapping cursor must not hang T6
            h.SINK[0] = acc ^ (pool.hasAll(sig1024) ? 2 : 0) ^ (pool.hasAny(sig1024) ? 4 : 0);
            if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
        };
        const m = await bop(op);
        const name = 'free slot ' + freeSlot + ' (word ' + (freeSlot >>> 5) + ')';
        if (ctx.oracle.fb1024Snapshot(pool) !== snap) fails.push('T6 FB1024: ' + name + ' pool state moved during measurement');
        fb1024ByLane.push({ name, perOp: m.perOp, window0: m.window0, valid: m.valid });
        if (m.valid < 3 || !(m.perOp < 0.1)) {
            fails.push('T6 FB1024: ' + name + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        }
    }
    measures.fb1024ByLane = fb1024ByLane;

    // ---- G2 (1.6.0) FastBit1024 counts + prevSetBit lane (its own measure key,
    // so fb1024ByLane keeps its 2 lanes): the same two pool shapes; the three
    // counts vs sig1024 and vs a cap-500 partner (full -1 words, bit-31 words,
    // a 0x55555555 word: every SWAR input outside the 31-bit Smi range), plus
    // the bounded prevSetBit reverse walk over sig1024 and one prevSetBit probe
    // into the pool. Pool, sig1024 and partner snapshots are re-checked
    // unchanged; the six counts are re-checked against a naive has() count. Gated
    // < 0.1 B/op with >= 3 valid windows, NaN fails closed; bop-box turns it red.
    const fb1024CountsByLane = [];
    const part500 = new C1024(500);
    for (let b = 0; b < 500; b++) if ((b >>> 5) === 3 || (b >>> 5) === 9 ? true : (b >>> 5) === 6 ? (b & 1) === 0 : (b % 3) === 0 || (b & 31) === 31) part500.add(b);
    const snapSig = ctx.oracle.fb1024Snapshot(sig1024), snapPart = ctx.oracle.fb1024Snapshot(part500);
    for (const freeSlot of [5, 1000]) {
        const pool = new C1024();
        for (let i = 0; i < 1024; i++) if (i !== freeSlot) pool.add(i);
        const snap = ctx.oracle.fb1024Snapshot(pool);
        const op = (i) => {
            let acc = pool.intersectionSize(sig1024) ^ (pool.unionSize(sig1024) << 11) ^ (pool.differenceSize(sig1024) << 22);
            acc = (acc + (pool.intersectionSize(part500) ^ (pool.unionSize(part500) << 11) ^ (part500.differenceSize(pool) << 22))) | 0;
            for (let b = sig1024.prevSetBit(1023), n = 0; b !== -1 && n <= 1024; b = sig1024.prevSetBit(b - 1), n++) acc = (acc + b) | 0; // bounded
            h.SINK[0] = acc ^ pool.prevSetBit(i & 1023);
            if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
        };
        const m = await bop(op);
        const name = 'free slot ' + freeSlot + ' (word ' + (freeSlot >>> 5) + ')';
        if (ctx.oracle.fb1024Snapshot(pool) !== snap || ctx.oracle.fb1024Snapshot(sig1024) !== snapSig || ctx.oracle.fb1024Snapshot(part500) !== snapPart) fails.push('T6 FB1024 counts+prev: ' + name + ' a set moved during measurement');
        let ni = 0, np = 0;
        for (let b = 0; b < 1024; b++) { if (b !== freeSlot && sig1024.has(b)) ni++; if (b < 500 && b !== freeSlot && part500.has(b)) np++; }
        if (pool.intersectionSize(sig1024) !== ni || pool.unionSize(sig1024) !== 1023 + sig1024.size - ni || pool.differenceSize(sig1024) !== 1023 - ni ||
            pool.intersectionSize(part500) !== np || pool.unionSize(part500) !== 1023 + part500.size - np || part500.differenceSize(pool) !== part500.size - np) {
            fails.push('T6 FB1024 counts+prev: ' + name + ' counts disagree with a naive has() count (inter ' + ni + ' / ' + np + ')');
        }
        fb1024CountsByLane.push({ name, perOp: m.perOp, window0: m.window0, valid: m.valid });
        if (m.valid < 3 || !(m.perOp < 0.1)) {
            fails.push('T6 FB1024 counts+prev: ' + name + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        }
    }
    measures.fb1024CountsByLane = fb1024CountsByLane;

    // ---- L3 (1.6.0) FastBit1024 addRange / removeRange lane (its own measure
    // key): capacity 1024, lo = i & 511, hi = lo + (i & 255) (so 1 in 256 ops is
    // the lo === hi early-out, and ranges span 1..9 words, partial edges both
    // ends). "empty base" runs addRange then removeRange on an empty set, "full
    // base" removeRange then addRange on a full one, so each op returns the set
    // to its base: the snapshot is re-checked unchanged after measuring, plus the
    // base fields read directly (empty: _n 0, _active 0, every word 0; full:
    // _n 1024, _full -1, every word -1). Gated < 0.1 B/op with >= 3 valid
    // windows, NaN fails closed, verified-optimized like every lane; bop-box
    // turns both red.
    const fb1024RangeByLane = [];
    for (const full of [false, true]) {
        const pool = new C1024();
        if (full) for (let b = 0; b < 1024; b++) pool.add(b);
        const snap = ctx.oracle.fb1024Snapshot(pool);
        const op = full
            ? (i) => {
                const lo = i & 511, hi = lo + (i & 255);
                pool.removeRange(lo, hi);
                h.SINK[1] = pool.size;
                h.SINK[0] = pool.addRange(lo, hi).size;
                if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
            }
            : (i) => {
                const lo = i & 511, hi = lo + (i & 255);
                pool.addRange(lo, hi);
                h.SINK[1] = pool.size;
                h.SINK[0] = pool.removeRange(lo, hi).size;
                if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
            };
        const m = await bop(op);
        const name = full ? 'full base (removeRange then addRange)' : 'empty base (addRange then removeRange)';
        let words = true;
        for (let w = 0; w < 32; w++) if (pool._data[w] !== (full ? -1 : 0)) words = false;
        const base = full ? pool._n === 1024 && pool._full === -1 : pool._n === 0 && pool._active === 0;
        if (ctx.oracle.fb1024Snapshot(pool) !== snap || !base || !words) fails.push('T6 FB1024 range: ' + name + ' pool state moved during measurement (_n ' + pool._n + ', _active ' + pool._active + ', _full ' + pool._full + ')');
        fb1024RangeByLane.push({ name, perOp: m.perOp, window0: m.window0, valid: m.valid, status: m.status });
        if (m.valid < 3 || !(m.perOp < 0.1)) {
            fails.push('T6 FB1024 range: ' + name + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        }
    }
    measures.fb1024RangeByLane = fb1024RangeByLane;

    // ---- G1 (1.6.0) image lanes (see fb1024ImageLanes) ----------------------
    try { await fb1024ImageLanes(ctx, fails, baseline, bopBox, bop); } catch (e) { fails.push('T6 FB1024 img: lanes threw ' + e.constructor.name + ': ' + e.message); }

    // ---- shared megamorphic site: actually measured, NaN fails closed -------
    const si = new FB(0).union(h.LANE_INT32[2]); // -1
    const shHasAll = (i) => { h.SINK[0] = h.sharedHasAll(si, MASK) ? 1 : 0; };
    const shForEach = (i) => { h.sharedForEach(si, sinkCb); };
    const mha = await bop(shHasAll);
    const mfe = await bop(shForEach);
    measures.sharedHasAllBop = mha.perOp;
    measures.sharedForEachBop = mfe.perOp;
    if (mha.valid < 3 || !(mha.perOp < 0.1)) fails.push('T6 shared: sharedHasAll = ' + Number(mha.perOp).toFixed(3) + ' B/op, valid=' + mha.valid + ' (expected < 0.1, >= 3 valid)' + optNote(mha));
    if (mfe.valid < 3 || !(mfe.perOp < 0.1)) fails.push('T6 shared: sharedForEach = ' + Number(mfe.perOp).toFixed(3) + ' B/op, valid=' + mfe.valid + ' (expected < 0.1, >= 3 valid)' + optNote(mfe));

    // ---- closure scavenge lane (FB-11 shape, direct forEach) ----------------
    const fcInst = new FB(0x0F0F0F0F);
    const closure = ctx.control.foreachClosure === true;
    const sharedOp = closure
        ? (i) => { let a = 0; fcInst.forEach((b) => { a = (a + b + i) | 0; }); h.SINK[3] = (h.SINK[3] + a) | 0; }
        : (i) => { fcInst.forEach(sinkCb); };
    const scav = await h.measureScavenges(sharedOp, 2000000);
    measures.closureScavenges = scav;
    if (!(scav <= 2)) fails.push('T6 scavenge: forEach closure lane churned ' + scav + ' scavenges over 2e6 ops (expected <= 2)');

    console.error('MEASURE T6 verified-optimized (TurboFan) measureBop lanes ' + bopOpt.verified + '/' + bopOpt.lanes + ', ' + bopOpt.tracked + ' functions forced + verified per lane' + (bopOpt.first === null ? '' : ' -- first unverified: ' + bopOpt.first) + ' [gated: every lane verified]');

    void green;
    return { fails, green };
}

// ---- G1 (1.6.0) FastBit1024 image lanes ------------------------------------
// Zero lanes (measureBop, gated < 0.1 B/op with >= 3 valid windows, NaN fails
// closed; the bop-box control turns each red): saveInto (offset 3), loadFrom
// (offset 2; the image holds -1, bit-30, bit-31, 0x7FFFFFFF and 0x55555555
// words, values outside the 31-bit Smi range), copy (alternating two sources,
// so every op writes), equals (a twin: the full scan; and a set differing in
// one word). Scavenge lane: the four mixed, 2e6 ops, gated <= 2. Must-fail
// lanes: serialize / deserialize / clone allocate by contract; a small-K
// window (K = 512, so a window stays far below the 4 MB semi-space) must read
// >= 100 B/op, else the lane is blind. d8 lane: test/torture/d8-loadfrom.mjs
// on a pointer-compressed d8 (`FASTBIT_D8` or ~/.jsvu/engines/v8/d8),
// scavenges counted between MARK lines: loadFrom <= 2 per 1e6 loads, the
// box control >= 2, gated only when the window and loadFrom were TurboFan
// before and after it (fb1024-d8-verdict.mjs); no d8 (or not pointer-compressed)
// prints SKIP, never PASS; a d8 that ran but failed (d8Lane { fail }) is one
// FAIL line, no counts.
const IMG_WORDS = new Int32Array([-1, 0x40000000, -0x80000000, 0x7FFFFFFF, 0x55555555, -0x55555556, 0x40000001, 0]);
const IMG_HOLD = [null, null, null, null];   // small-K results escape here
const SMALL_K = 512;

async function smallKWindow(h, fn, K) {
    const before = h.newSpaceUsed();
    const m0 = h.minorCount();
    for (let i = 0; i < K; i++) fn(i);
    const after = h.newSpaceUsed();
    await h.settle(10);
    return { delta: after - before, scav: h.minorCount() - m0 };
}

async function measureSmallK(h, fn, base, K) {
    let valid = 0, min = Infinity, window0 = NaN;
    for (let w = 0; w < 8; w++) {
        const b = await smallKWindow(h, base, K);
        const r = await smallKWindow(h, fn, K);
        const per = (r.delta - b.delta) / K;
        if (w === 0) { window0 = per; continue; }
        if (!(r.delta >= 0) || !(b.delta >= 0) || r.scav > 0 || b.scav > 0) continue;
        valid++;
        if (per < min) min = per;
    }
    return { perOp: valid >= 3 ? min : NaN, valid, window0 };
}

// One d8 run of a script in this directory: { skip } when there is no
// pointer-compressed d8 (d8Probe, d8-probe.mjs: the one probe the runner and the
// tests share; its skip strings are the 0b94d14 ones byte for byte); { fail: reason }
// when d8 hit the cap, did not start, was killed or exited non-zero (its partial
// counts are dropped); else { counts: { <window>: scavenges }, results: the
// RESULT lines, status: the `STATUS ` lines (az-d8), tail }. The cap is 60000 ms;
// FASTBIT_TEST_CAP_MS can only shorten it (tightCap); the cap kills with SIGKILL (a
// child can ignore SIGTERM). maxBuffer is 64 MiB: at the
// 1 MiB default a run with very many Scavenge lines would end as a spawn error
// instead of a verdict. `flags` go after the four GC flags and before the script
// (both lanes pass --allow-natives-syntax); `args` (script arguments, d8's global
// `arguments`) follow the script after `--`, only when non-empty. STATUS lines
// and d8's "V8 is running with developer-only features ..." banner (printed for
// --trace-gc, so every run had it before az-d8, FastBit1024's included) stay out
// of the tail, so its last 3 lines are normally script output (a trace-gc line
// that is not a Scavenge can land there; diagnostic only).
export function d8Lane(script, flags, args = []) {
    const { bin, skip } = d8Probe();
    if (skip !== null) return { skip };
    const capMs = tightCap(60000);
    const path = fileURLToPath(new URL(script, import.meta.url));
    const argv = ['--expose-gc', '--trace-gc', '--min-semi-space-size=1', '--max-semi-space-size=1', ...flags, path];
    if (args.length > 0) argv.push('--', ...args);
    const r = spawnSync(bin, argv, { encoding: 'utf8', timeout: capMs, killSignal: 'SIGKILL', maxBuffer: 1 << 26 });
    const out = (r.stdout || '') + (r.stderr || '');
    const tail = out.split('\n').filter((l) => l && !l.includes('Scavenge') && !l.startsWith('STATUS ') && !l.startsWith('V8 is running with developer-only features')).slice(-3).join(' | ');
    const why = childReason(r, capMs);
    if (why !== '' || r.status !== 0) return { fail: 'd8 ' + (why || 'exited ' + r.status) + ': ' + (tail || '(empty tail)') };
    const counts = {};
    const results = [];
    const status = [];
    let cur = null;
    for (const line of out.split('\n')) {
        const mb = /^MARK begin (\S+)/.exec(line);
        if (mb) { cur = mb[1]; counts[cur] = 0; continue; }
        if (line.startsWith('MARK end')) { cur = null; continue; }
        if (cur !== null && line.includes('Scavenge')) counts[cur]++;
        if (line.startsWith('RESULT ')) results.push(line);
        if (line.startsWith('STATUS ')) status.push(line);
    }
    return { counts, results, status, tail };
}

// The FastBit1024 loadFrom lane (d8-loadfrom.mjs): { skip }, { fail } or { loads, box, result, tail,
// status }. `args` = script arguments (['never'] = the must-fail mode).
export function fb1024D8Run(flags = [], args = []) {
    const d = d8Lane('./d8-loadfrom.mjs', ['--allow-natives-syntax', ...flags], args);
    if (d.skip !== undefined || d.fail !== undefined) return d;
    let result = null;
    for (const line of d.results) {
        const rm = /^RESULT size=(\d+) want=(\d+)/.exec(line);
        if (rm) result = rm[1] === rm[2];
    }
    return { loads: d.counts.loadFrom, box: d.counts.box, result, tail: d.tail, status: d.status };
}

// Gates that lane. On { fail }: one FAIL line and measures.fb1024ImgD8 stays unset
// (torture.mjs prints a count row for any record that is not a skip). Else
// fb1024D8Verdict gates the STATUS words, then the counts. Under the
// fb1024-d8-unoptimized control (ctx.control.fb1024D8Unoptimized, controls.mjs)
// the run is in never mode: the window line and the method line must both fire.
export function fb1024D8Row(ctx, fails) {
    const d = fb1024D8Run([], ctx.control.fb1024D8Unoptimized === true ? ['never'] : []);
    if (d.fail !== undefined) { fails.push('T6 FB1024 img: d8 lane ' + d.fail + ' -- fail closed'); return; }
    ctx.measures.fb1024ImgD8 = d;
    if (d.skip === undefined) {
        for (const line of fb1024D8Verdict(d)) fails.push(line);
    }
}

async function fb1024ImageLanes(ctx, fails, baseline, bopBox, bop) {
    const C = ctx.FB1024;
    const h = ctx.h;
    const o = ctx.oracle;
    const lanes = [];
    const fill = (s, rot) => { for (let w = 0; w < 32; w++) for (let b = 0; b < 32; b++) if (((IMG_WORDS[(w + rot) & 7] >>> b) & 1) === 1) s.add((w << 5) + b); return s; };
    const lane = async (name, op, after) => {
        let m;
        try { m = await bop(op); } catch (e) { fails.push('T6 FB1024 img: lane ' + name + ' threw ' + e.constructor.name + ': ' + e.message); return; }
        lanes.push({ name, perOp: m.perOp, window0: m.window0, valid: m.valid });
        if (m.valid < 3 || !(m.perOp < 0.1)) fails.push('T6 FB1024 img: lane ' + name + ' = ' + Number(m.perOp).toFixed(3) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        const v = after();
        if (v !== null) fails.push('T6 FB1024 img: lane ' + name + ' ' + v);
    };
    const src = fill(new C(1024), 0);
    const src2 = fill(new C(1024), 3);
    const twin = fill(new C(1024), 0);
    const snapSrc = o.fb1024Snapshot(src);
    // the image, built naively at offset 2 (header + LSB-first words)
    const IMG = new Int32Array(40);
    IMG[2] = 0x46420800 | 1024;
    for (let w = 0; w < 32; w++) IMG[3 + w] = IMG_WORDS[w & 7];
    const OUT = new Int32Array(40);

    await lane('saveInto', (i) => {
        h.SINK[0] = src.saveInto(OUT, 3);
        if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
    }, () => {
        for (let w = 0; w < 33; w++) if (OUT[3 + w] !== IMG[2 + w]) return 'wrote word ' + w + ' = ' + OUT[3 + w] + ' want ' + IMG[2 + w];
        return o.fb1024Snapshot(src) === snapSrc ? null : 'moved its source';
    });
    const recv = new C(1024);
    await lane('loadFrom (-1 / bit-30 / bit-31 words)', (i) => {
        h.SINK[0] = recv.loadFrom(IMG, 2);
        if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
    }, () => {
        const r = o.fb1024Snapshot(recv);
        return r === snapSrc ? null : 'loaded a wrong state';
    });
    const dst = new C(1024);
    await lane('copy', (i) => {
        dst.copy((i & 1) === 0 ? src : src2);
        h.SINK[0] = dst._n;
        if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
    }, () => {
        const v = o.fb1024Invariants(dst);
        return v === null ? null : 'left ' + v;
    });
    await lane('equals', (i) => {
        h.SINK[0] = (src.equals(twin) ? 1 : 0) ^ (src.equals(src2) ? 2 : 0);
        if (bopBox) { BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; }
    }, () => (h.SINK[0] === 1 ? null : 'answered ' + h.SINK[0] + ' want 1'));
    ctx.measures.fb1024ImgLanes = lanes;

    // scavenge lane: the four mixed, 2e6 ops
    try {
        const mix = (i) => {
            h.SINK[0] = src.saveInto(OUT, 3);
            h.SINK[1] = recv.loadFrom(IMG, 2);
            dst.copy((i & 1) === 0 ? src : src2);
            h.SINK[2] = src.equals(twin) ? 1 : 0;
        };
        const scav = await h.measureScavenges(mix, 2000000);
        ctx.measures.fb1024ImgScavenges = scav;
        if (!(scav <= 2)) fails.push('T6 FB1024 img: scavenge lane (saveInto + loadFrom + copy + equals) churned ' + scav + ' scavenges over 2e6 ops (expected <= 2)');
    } catch (e) {
        fails.push('T6 FB1024 img: scavenge lane threw ' + e.constructor.name + ': ' + e.message);
    }

    // must-fail lanes: allocating by contract, the detector must see >= 100 B/op
    const alloc = [];
    for (const [name, fn] of [
        ['serialize', (i) => { IMG_HOLD[i & 3] = src.serialize(); }],
        ['deserialize', (i) => { IMG_HOLD[i & 3] = C.deserialize(IMG, 2); }],
        ['clone', (i) => { IMG_HOLD[i & 3] = src.clone(); }]
    ]) {
        let m;
        try { m = await measureSmallK(h, fn, baseline, SMALL_K); } catch (e) { fails.push('T6 FB1024 img: must-fail lane ' + name + ' threw ' + e.constructor.name + ': ' + e.message); continue; }
        alloc.push({ name, perOp: m.perOp, window0: m.window0, valid: m.valid });
        if (m.valid < 3 || !(m.perOp >= 100)) fails.push('T6 FB1024 img: must-fail lane ' + name + ' = ' + Number(m.perOp).toFixed(1) + ' B/op, valid=' + m.valid + ' (expected >= 100 with >= 3 valid: the B/op detector is blind)');
    }
    IMG_HOLD.fill(null);
    ctx.measures.fb1024ImgAlloc = alloc;

    // d8 pointer-compressed lane
    fb1024D8Row(ctx, fails);
}

// ---- B-S3 / B-S5 (1.7.0) FastBit64 lanes -----------------------------------
// Census (B-S5): FB64_POISON_ROWS must equal harness mathFieldCensus(ctx.FB64,
// { field: /\.#(?:lo|hi)\b/, kernels: mathKernels(FastBit32.js text) }) both
// ways: a method whose body reads #lo / #hi AND reaches Math.* directly or
// through a Math-reaching private kernel (ctz32, popcnt32). Kernels live
// between the fb64-kernels markers (the contract): a field-reading method that
// calls a Math-reaching top-level function outside them (harness
// mathOutsideFunctions) fails the census closed, naming it. Args see only
// literals, `cb` (the harness no-op) and `x` (the caller's own instance, for
// countMasked(other)).
// Poisoning pass: the same harness pre-pass, through the caller store
// `x.setWords((~w) >>> 0, (~w) >>> 0)` after one `new C(0xFFFFFFFF, 0xFFFFFFFF)`,
// on ctx.FB64, on the u32 witness (fb64Variant('u32'): FastBit64 with its
// `| 0` word storage turned into `>>> 0`; a build failure is a FAIL row) AND on
// the public mirror Fb64PubMirror (its census rows only), all through ONE call
// site, fb64Poison (FB64_POISON_OPTS appears there and nowhere else).
// Witness lanes, word E = bit 63 only (A16, amending A3 for the Smi-first
// `#lo = 0; #hi = 0;` fields of A9): a private field that takes a uint32 >= 2^31
// is a Double field, holding the number in place. So the u32 mutant boxes on the
// poisoned READ (the double has to become a HeapNumber to enter the clz32 slot,
// 16.000 B/op, evidence/fb64pc-a/t0-z.log) and its `>>> 0` STORE is free
// (0.000 B/op, same log):
//   read  highest() ^ lowest(): ctx.FB64 < 0.1; the u32 witness >= 15.9 (one
//         HeapNumber per read -- proof, every run, that this lane sees the u32
//         storage mutant); the public mirror >= 15.9 (A4: its uint32 public word
//         boxes through the poisoned clz32 slot -- proof, every run, that the
//         FB64 pass took; the fb64-poison-opts-drop control drops the opts and
//         must turn the public row red; the u32 read row goes red with it).
//   store setWords(lo, hi) of words read from a Float64Array (never constants):
//         ctx.FB64 < 0.1 (`| 0` stores the int32 -2^31, a Smi); the u32 witness
//         < 0.1 on word E (`>>> 0` writes 2^31 in place in the Double field) and
//         on bit 62 only (0x40000000 fits the same field).
// Inlined lanes: fb64-lanes.mjs FB64_LANES on the bit-31 / bit-63 words, each
// verified TurboFan (bop: ctx.FB64's methods, the lane callees and every FB32
// lane callee forced + verified), gated < 0.1 B/op with >= 3 valid windows, NaN
// fails closed; the read-only words are read back after every lane. The
// fb64-bop-box control wraps each op with one HeapNumber per op (>= 15.9 on
// every lane). Scavenge mix: every lane op once per op, 2e6 ops, <= 2.
// Setup (fixtures, callers, census) allocates before any window opens.
const FB64_POISON_ROWS = [
    ['countMasked', 'x'],
    ['symmetricDifferenceSize', 'x'],
    ['count', ''],
    ['lowest', ''],
    ['highest', ''],
    ['nextClearBit', ''],
    ['highestClearBit', ''],
    ['nextSetBit', '0'],
    ['prevSetBit', '63'],
    ['rank', '63'],
    ['select', '0'],
    ['countRange', '0, 64'],
    ['forEach', 'cb'],
    ['toArray', '']
];
const FB64_FIELD = /\.#(?:lo|hi)\b/;
const FB64_POISON_OPTS = { store: 'x.setWords((~w) >>> 0, (~w) >>> 0)', ctorArgs: '0, 0', preArgs: [0xFFFFFFFF, 0xFFFFFFFF] };

// No feedback prime (B.B2 r2, FIX 2): r1 primed the isWord uint32 branch
// (256 uint32 constructions + setWords per class) before the pass, claiming the
// u32 witness never reached Math.clz32 without it. In the full T6 context that
// did not reproduce (r1 review mutE; r2 t6-only noPrime: pub read 16.000, u32
// store 16.000 B/op, fails 0), so the prime is gone.
// A4 read witness (the pass's proof): FastBit64's shape with PUBLIC words
// stored `>>> 0`. A public uint32 >= 2^31 is a Double field, so a read through
// a poisoned Math.clz32 slot boxes it (16 B/op, B.B2 review probe
// pub-read-poison-prime); without the FB64 pass the slot keeps its Number
// feedback and the read is free. highest / lowest are the shipped bodies with
// `this.#lo` -> `this.lo` (and the shipped ctz32 kernel, copied).
function fb64PubCtz32(x) { return 32 - Math.clz32(~x & (x - 1)); }
class Fb64PubMirror {
    constructor(lo = 0, hi = 0) {
        this.lo = lo >>> 0;
        this.hi = hi >>> 0;
    }

    setWords(lo, hi) {
        this.lo = lo >>> 0;
        this.hi = hi >>> 0;
        return this;
    }

    lowest() {
        const c = fb64PubCtz32(this.lo), t = c + (fb64PubCtz32(this.hi) & -(c >>> 5));
        return t | ~((t - 64) >> 31);
    }

    highest() {
        const c = Math.clz32(this.hi);
        return 63 - (c + (Math.clz32(this.lo) & -(c >>> 5)));
    }
}
// the mirror's rows: the census rows it has (never the row-drop control's list)
const FB64_PUB_ROWS = FB64_POISON_ROWS.filter((r) => typeof Fb64PubMirror.prototype[r[0]] === 'function');

// The ONE poisoning call site for every FastBit64 pass (ctx.FB64, the u32
// witness, the public mirror): dropping FB64_POISON_OPTS here reaches all three
// at once, and the fb64-poison-opts-drop control does exactly that.
function fb64Poison(h, ctx, K, rows, tag) {
    return h.poisonCallFeedback(K, rows, tag, ctx.control.fb64PoisonOptsDrop === true ? undefined : FB64_POISON_OPTS);
}

function fb64WitnessOp(h, inst) {
    return (i) => { h.SINK[0] = inst.highest() ^ inst.lowest(); };
}

function fb64StoreOp(h, inst, words) {
    return (i) => { inst.setWords(words[0], words[1]); h.SINK[0] = inst.lo ^ inst.hi; };
}

// fb64-bop-box: the lane op plus one HeapNumber per op (the op is a verified callee)
function fb64BoxWrap(h, inner) {
    return (i) => { inner(i); BOX[0] = i + 0.5; h.SINK[2] = BOX[0] | 0; };
}

const fmt3 = (x) => Number(x).toFixed(3);

async function fb64Lanes(ctx, fails, baseline, bop, bopOpts) {
    const h = ctx.h;
    const C = ctx.FB64;
    const measures = ctx.measures;

    // census, both ways
    let kernels = null;
    let census = [];
    try {
        const libSrc = readFileSync(LIB_PATH, 'utf8');
        kernels = h.mathKernels(libSrc);
        census = h.mathFieldCensus(C, { field: FB64_FIELD, kernels, outside: h.mathOutsideFunctions(libSrc) });
    } catch (e) { kernels = null; fails.push('T6 FB64 poison census: no census (' + e.message + ') -- fail closed'); }
    const drop = ctx.control.fb64PoisonRowDrop;
    const rows = drop === undefined ? FB64_POISON_ROWS : FB64_POISON_ROWS.filter((r) => r[0] !== drop);
    const rowNames = rows.map((r) => r[0]);
    if (kernels !== null) {
        const missing = census.filter((n) => !rowNames.includes(n));
        const extra = rowNames.filter((n) => !census.includes(n));
        if (missing.length > 0 || extra.length > 0 || census.length === 0) {
            fails.push('T6 FB64 poison census: FB64_POISON_ROWS != mathFieldCensus(FB64, field ' + FB64_FIELD + ', kernels [' + kernels.join(',') + ']) (constructor excluded): missing rows [' + missing.join(',') + '], rows not in the census [' + extra.join(',') + '] -- fail closed');
        }
    }

    // the u32 witness class
    let wv;
    try { wv = await fb64Variant('u32'); } catch (e) { wv = { C: null, fails: ['build threw ' + e.constructor.name + ': ' + e.message] }; }
    const U = wv.C;
    if (U === null) fails.push('T6 FB64 u32 witness: variant not built (' + (wv.fails.length > 0 ? wv.fails.join(' | ') : 'no reason') + ') -- fail closed');

    // poisoning pass (setup: callers allocate here, before any window)
    const pz = fb64Poison(h, ctx, C, rows, 't6poison_fb64');
    if (pz.fail !== null) fails.push('T6 FB64 poison pre-pass: ' + pz.fail);
    const pw = U === null ? null : fb64Poison(h, ctx, U, rows, 't6poison_fb64u32');
    if (pw !== null && pw.fail !== null) fails.push('T6 FB64 poison pre-pass (u32 witness): ' + pw.fail);
    const pp = fb64Poison(h, ctx, Fb64PubMirror, FB64_PUB_ROWS, 't6poison_fb64pub');
    if (pp.fail !== null) fails.push('T6 FB64 poison pre-pass (pub mirror): ' + pp.fail);
    measures.fb64Poison = {
        rows: rows.length | 0,
        census: census.length | 0,
        censusNames: census.join(','),
        kernels: kernels === null ? '' : kernels.join(','),
        maglev: pz.maglev | 0,
        deopted: pz.deopted.join(','),
        witnessMaglev: pw === null ? 0 : pw.maglev | 0,
        witnessDeopted: pw === null ? '' : pw.deopted.join(','),
        pubRows: FB64_PUB_ROWS.length | 0,
        pubMaglev: pp.maglev | 0,
        pubDeopted: pp.deopted.join(','),
        fail: [pz.fail, pw === null ? 'u32 witness not built' : pw.fail, pp.fail].filter((x) => x !== null).join(' | ')
    };
    console.error('MEASURE T6 FastBit64 poison pass rows=' + rows.length + ' census=' + census.length + ' (constructor excluded; kernels [' + measures.fb64Poison.kernels + ']) maglev=' + pz.maglev + '/' + rows.length +
        ' deopted=[' + measures.fb64Poison.deopted + ']; u32 witness maglev=' + measures.fb64Poison.witnessMaglev + '/' + rows.length + ' deopted=[' + measures.fb64Poison.witnessDeopted + ']; pub mirror maglev=' + measures.fb64Poison.pubMaglev + '/' + FB64_PUB_ROWS.length + ' deopted=[' + measures.fb64Poison.pubDeopted + '] [gated: rows == census both ways, every caller Maglev-compiled]');

    // witness lanes (measured right after the pass)
    const callees = [...bopOpts.callees, ...h.collectMethods(C)];
    fb64WitnessOp(h, new C(0, 0));                             // throwaway first closures
    fb64StoreOp(h, new C(0, 0), new Float64Array(2));
    fb64WitnessOp(h, new Fb64PubMirror(0, 0));
    const witness = [];
    // boxes: false = gated < 0.1; 'u32read' / 'read' = gated >= 15.9 (private u32 read, pub read)
    const wrows = [['shipped E (bit 63 only)', 'highest^lowest', C, 0, -0x80000000, false, '']];
    if (U !== null) wrows.push(['u32 E (bit 63 only)', 'highest^lowest', U, 0, -0x80000000, 'u32read', '']);
    wrows.push(['pub E (bit 63 only)', 'highest^lowest', Fb64PubMirror, 0, -0x80000000, 'read', ' [A4: a public uint32 field boxes through the FB64-poisoned clz32 slot]']);
    wrows.push(['shipped E (bit 63 only)', 'setWords store', C, 0, -0x80000000, false, '']);
    if (U !== null) wrows.push(['u32 E (bit 63 only)', 'setWords store', U, 0, -0x80000000, false, ''], ['u32 E62 (bit 62 only)', 'setWords store', U, 0, 0x40000000, false, '']);
    const wCallees = [...callees, ...h.collectMethods(Fb64PubMirror), fb64PubCtz32];
    const wOpts = { callees: U === null ? wCallees : [...wCallees, ...h.collectMethods(U)], withhold: bopOpts.withhold };
    for (const [name, kind, K, lo, hi, boxes, note] of wrows) {
        const inst = new K(lo, hi);
        const l0 = inst.lo, h0 = inst.hi;
        const op = kind === 'setWords store' ? fb64StoreOp(h, inst, new Float64Array([lo, hi])) : fb64WitnessOp(h, inst);
        const m = await bop(op, wOpts);
        witness.push({ name, kind, perOp: m.perOp, window0: m.window0, valid: m.valid, status: m.status, boxes: boxes !== false });
        console.error('MEASURE T6 FastBit64 witness lane ' + name + ' ' + kind + ' = ' + fmt3(m.perOp) + ' B/op (window0 ' + fmt3(m.window0) + ', ' + m.valid + ' valid, ' + m.status + ') [gated ' + (boxes ? '>=15.9' : '<0.1') + ']' + note);
        if (boxes === 'read') {
            if (m.valid < 3 || !(m.perOp >= 15.9)) fails.push('T6 FB64 witness: ' + name + ' ' + kind + ' = ' + fmt3(m.perOp) + ' B/op, valid=' + m.valid + ' (expected >= 15.9, >= 3 valid: a public uint32 word read through a poisoned clz32 slot is one HeapNumber per read) -- the FB64 poisoning pass did not take' + optNote(m));
        } else if (boxes === 'u32read') {
            if (m.valid < 3 || !(m.perOp >= 15.9)) fails.push('T6 FB64 witness: ' + name + ' ' + kind + ' = ' + fmt3(m.perOp) + ' B/op, valid=' + m.valid + ' (expected >= 15.9, >= 3 valid: a private uint32 word in a Double field is one HeapNumber per read through a poisoned clz32 slot) -- the lane cannot see the u32 storage mutant' + optNote(m));
        } else if (m.valid < 3 || !(m.perOp < 0.1)) {
            const why = kind !== 'setWords store' ? 'an int32 word passes a poisoned slot as a Smi' : name.startsWith('u32 ') ? 'a private word of the u32 witness stores in place in a Double field' : 'an int32 word stores as a Smi';
            fails.push('T6 FB64 witness: ' + name + ' ' + kind + ' = ' + fmt3(m.perOp) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid: ' + why + ')' + optNote(m));
        }
        if (!Object.is(inst.lo, l0) || !Object.is(inst.hi, h0)) fails.push('T6 FB64 witness: ' + name + ' ' + kind + ' words moved to (' + inst.lo + ', ' + inst.hi + ') during measurement (expected (' + l0 + ', ' + h0 + '))');
    }
    measures.fb64Witness = witness;

    // inlined lanes on the bit-31 / bit-63 words
    const tf = fb64Fixture(C, h.SINK);                         // throwaway first closures
    for (const L of FB64_LANES) fb64BoxWrap(h, L.op(tf));
    const f = fb64Fixture(C, h.SINK);
    const built = fb64FixtureMoved(f);
    if (built !== null) fails.push('T6 FB64 lanes: fixture built off the int32 word contract: ' + built + ' -- fail closed');
    const laneCallees = [...callees, ...fb64LaneCallees(f)];
    const boxOn = ctx.control.fb64BopBox === true;
    const ops = [];
    const byLane = [];
    for (const L of FB64_LANES) {
        const inner = L.op(f);
        ops.push(inner);
        const m = boxOn
            ? await bop(fb64BoxWrap(h, inner), { callees: [...laneCallees, inner], withhold: bopOpts.withhold })
            : await bop(inner, { callees: laneCallees, withhold: bopOpts.withhold });
        byLane.push({ name: L.name, control: L.control === true, perOp: m.perOp, window0: m.window0, valid: m.valid, status: m.status });
        if (m.valid < 3 || !(m.perOp < 0.1)) fails.push('T6 FB64 lane ' + L.name + ' = ' + fmt3(m.perOp) + ' B/op, valid=' + m.valid + ' (expected < 0.1, >= 3 valid)' + optNote(m));
        const moved = built === null ? fb64FixtureMoved(f) : null;
        if (moved !== null) fails.push('T6 FB64 lane ' + L.name + ': a read-only word moved during measurement: ' + moved);
    }
    measures.fb64ByLane = byLane;

    // scavenge mix: every lane op once per op
    const mix = (i) => { for (let k = 0; k < ops.length; k++) ops[k](i); };
    const sc = await h.measureScavenges(mix, 2000000);
    measures.fb64Scavenges = sc;
    if (!(sc <= 2)) fails.push('T6 FB64 scavenge mix: all ' + ops.length + ' lanes churned ' + sc + ' scavenges over 2e6 ops (expected <= 2; NaN = an unclassifiable GC, fail closed)');
    const movedMix = built === null ? fb64FixtureMoved(f) : null;
    if (movedMix !== null) fails.push('T6 FB64 scavenge mix: a read-only word moved: ' + movedMix);
}

// ---- B-S4 (1.7.0) FastBit64 lanes under --no-turbo-inlining (child) --------
// t6-fb64-noinline.mjs runs the SAME FB64_LANES table on the kexport variant
// (its private kernels exported and verified TurboFan as callees) in a child
// spawned with the torture flags + --no-turbo-inlining, and prints one
// `RESULT <json>` line. Gated here: the child ran (within its cap, no spawn
// error, exit 0), exactly one parsable RESULT, the flag in
// the child's own execArgv, variant kexport built with its 4 kernels all
// TurboFan, every lane verified-optimized (status 'optimized'), every
// non-control lane < 0.1 B/op with >= 3 valid windows, the u32 control lane
// >= 15.9 B/op with >= 3 valid (a uint32 returned through a call that is not
// inlined is one HeapNumber per op: proof the run can see boxing), and no
// fixture word moved. JSON carries NaN as null: every number read here goes
// through num(), so a null reads NaN (fails closed), never 0. The child never
// poisons feedback (A5: fb64Poison stays the one call site).
// ctx.control.fb64NoinlineFlagDrop (control fb64-noinline-flag-drop) spawns
// the child WITHOUT --no-turbo-inlining, everything else identical: the
// control lane inlines, reads ~0 B/op, and its >= 15.9 row must fail.
// ctx.control.fb64NoinlineVariant (default 'kexport') is the child's
// FB64_VARIANT; the child must report back exactly that variant.
// Env T6_WITHHOLD = withholdMode(ctx) (off | op | callee) is always set, so an
// inherited value never reaches the child; the child must report it back. Under
// bop-unoptimized / bop-unoptimized-callee every lane must read NaN with that
// control's reason (controls.mjs withheldExpect).
const FB64_NOINLINE_FLAGS = ['--allow-natives-syntax', '--expose-gc', '--min-semi-space-size=4', '--max-semi-space-size=4'];
// The default cap of the FB64 and FB32 noinline children; FASTBIT_TEST_CAP_MS can
// only shorten it (tightCap); the cap kills with SIGKILL (a child can ignore SIGTERM).
// Generous: a child takes ~5 s on an idle host.
const FB64_NOINLINE_TIMEOUT_MS = 180000;
const num = (x) => (typeof x === 'number' ? x : NaN);

export function fb64NoinlineLane(ctx, fails) {
    const F = (m) => fails.push('T6 FB64 noinline: ' + m);
    const script = fileURLToPath(new URL('./t6-fb64-noinline.mjs', import.meta.url));
    const flags = ctx.control.fb64NoinlineFlagDrop === true ? FB64_NOINLINE_FLAGS : [...FB64_NOINLINE_FLAGS, '--no-turbo-inlining'];
    const variant = ctx.control.fb64NoinlineVariant ?? 'kexport';
    const withhold = withholdMode(ctx);
    const capMs = tightCap(FB64_NOINLINE_TIMEOUT_MS);
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [...flags, script], {
        env: { ...process.env, FB64_VARIANT: variant, T6_WITHHOLD: withhold },
        encoding: 'utf8',
        timeout: capMs,
        killSignal: 'SIGKILL',
        maxBuffer: 1 << 24
    });
    const wallMs = Date.now() - t0;
    const tail = () => ((r.stderr || '') + (r.stdout || '')).split('\n').filter((l) => l && !l.startsWith('RESULT ')).slice(-3).join(' | ');
    const why = childReason(r, capMs);
    if (why.startsWith('timed out')) { F('child ' + why + ' -- fail closed'); return; }
    if (r.error) { F('child spawn error ' + (r.error.code || '') + ' ' + r.error.message + ' (timeout ' + capMs + ' ms, signal ' + r.signal + ') -- fail closed'); return; }
    if (r.status !== 0) { F('child exited ' + r.status + (r.signal ? ' (signal ' + r.signal + ')' : '') + ' -- fail closed: ' + tail()); return; }
    const lines = (r.stdout || '').split('\n').filter((l) => l.startsWith('RESULT '));
    if (lines.length !== 1) { F('child printed ' + lines.length + ' RESULT line(s) (want exactly 1) -- fail closed: ' + tail()); return; }
    let res;
    try { res = JSON.parse(lines[0].slice(7)); } catch (e) { F('child RESULT is not JSON (' + e.message + ') -- fail closed'); return; }
    if (res === null || typeof res !== 'object' || !Array.isArray(res.execArgv) || !Array.isArray(res.lanes) || !Array.isArray(res.fails)) { F('child RESULT lacks execArgv / lanes / fails -- fail closed'); return; }
    const flagOk = res.execArgv.includes('--no-turbo-inlining');
    const kernels = Array.isArray(res.kernels) ? res.kernels : [];
    const kernelsTf = Array.isArray(res.kernelsTurbofan) ? res.kernelsTurbofan : [];
    const lanes = res.lanes.map((l) => ({ name: String(l.name), control: l.control === true, perOp: num(l.perOp), window0: num(l.window0), valid: num(l.valid), status: String(l.status) }));
    ctx.measures.fb64Noinline = { variant: res.variant, withhold: res.withhold, execArgv: res.execArgv.join(' '), flagOk, kernels, kernelsTurbofan: kernelsTf, lanes, moved: res.moved, wallMs };
    if (!flagOk) F('child execArgv [' + res.execArgv.join(' ') + '] lacks --no-turbo-inlining: the run is inlined and cannot see a non-inlined box -- fail closed');
    if (res.pins !== true) F('child semi-space pins not both 4 (execArgv [' + res.execArgv.join(' ') + ']) -- fail closed');
    if (res.variant !== variant) F('child variant ' + JSON.stringify(res.variant) + ' (want ' + JSON.stringify(variant) + ') -- fail closed');
    if (res.withhold !== withhold) F('child withhold ' + JSON.stringify(res.withhold) + ' (want ' + JSON.stringify(withhold) + ') -- fail closed');
    for (const f of res.fails) F('child: ' + f);
    if (kernels.length !== KEXPORT_KERNELS.length || kernelsTf.length !== KEXPORT_KERNELS.length) {
        F('kexport kernels verified TurboFan [' + kernelsTf.join(',') + '] of callees [' + kernels.join(',') + '] (want all of [' + KEXPORT_KERNELS.join(',') + ']) -- fail closed');
    }
    const want = FB64_LANES.map((L) => L.name).join(',');
    if (lanes.length !== FB64_LANES.length || lanes.some((l, i) => l.name !== FB64_LANES[i].name)) F('child lanes [' + lanes.map((l) => l.name).join(',') + '] != FB64_LANES [' + want + '] -- fail closed');
    // the control flag is the parent's, never the child's (a child marking every lane control would pass)
    lanes.forEach((l, i) => { l.control = i < FB64_LANES.length && FB64_LANES[i].control === true; });
    for (const l of lanes) {
        const note = l.status === 'optimized' ? '' : ' -- ' + l.status;
        if (l.control) {
            if (!(l.valid >= 3) || !(l.perOp >= 15.9)) F('control lane ' + l.name + ' = ' + fmt3(l.perOp) + ' B/op, valid=' + l.valid + ' (expected >= 15.9, >= 3 valid: a uint32 returned through a call that is not inlined is one HeapNumber per op) -- the run cannot see boxing' + note);
            else if (note !== '') F('control lane ' + l.name + ' not verified-optimized' + note);
        } else if (!(l.valid >= 3) || !(l.perOp < 0.1)) {
            F('lane ' + l.name + ' = ' + fmt3(l.perOp) + ' B/op, valid=' + l.valid + ' (expected < 0.1, >= 3 valid)' + note);
        } else if (note !== '') F('lane ' + l.name + ' not verified-optimized' + note);
    }
    if (res.moved !== null) F('a read-only fixture word moved: ' + res.moved);
}

// ---- AF-1 (PLAN-af1 task 10) FastBit32 countRange under --no-turbo-inlining (child) ----
// t6-fb32-noinline.mjs, spawned with FB64_NOINLINE_FLAGS + --no-turbo-inlining
// and argv[2] = target (default LIB_PATH; a scratch driver passes a frozen copy
// for the must-fail run), measures FB32_NOINLINE_LANES and prints one
// `RESULT <json>` line. Gated here: the child ran (within its cap, no spawn
// error, exit 0), exactly one parsable RESULT, the flag in
// the child's own execArgv, res.target === target, both semi-space pins 4,
// lane names == FB32_NOINLINE_LANES in order, every lane verified-optimized
// (status 'optimized') with EVERY callee in its table row carrying the
// TurboFan bit (the child reports the callee names it measured; they must
// equal the row), no lane word moved; the live lanes < 0.1 B/op and the
// witness lane (de9a5d9 body) >= 15.9 B/op, each with >= 3 valid windows.
// Which lane is the witness, its callees and its reason text are the parent's
// table, never the child's. JSON carries NaN as null: every number goes
// through num() (null reads NaN, fails closed). Expected: on de9a5d9 the
// countRange(i & 15, 31) lane reads ~16 B/op and is the only fail row.
// 1.8.0 word ops (3 live lanes, M = Int32Array [WORD, -0x80000000, -1,
// 0x40000001] read as M[i & 3]): xor(M)+serialize and invert+serialize write
// the child's scratch instances, symmetricDifferenceSize(M) reads the lane
// word. ctx.control.fb32NoinlineVariant is the child's FB32_VARIANT (unset =
// the shipped class; 'invert-u32' = a subclass whose invert stores
// `~this.value >>> 0`): the child must report back exactly that variant, and
// under 'invert-u32' the invert+serialize lane MUST read ~8 B/op (one box per
// 2 ops) -- its own < 0.1 row is the fail line. Env T6_WITHHOLD: always set and
// echoed, as in fb64NoinlineLane. The table is in fb32-lanes.mjs.
export function fb32NoinlineLane(ctx, fails, target = LIB_PATH) {
    const F = (m) => fails.push('T6 FB32 noinline: ' + m);
    const script = fileURLToPath(new URL('./t6-fb32-noinline.mjs', import.meta.url));
    const flags = [...FB64_NOINLINE_FLAGS, '--no-turbo-inlining'];
    const variant = ctx.control.fb32NoinlineVariant ?? null;
    const env = { ...process.env };
    delete env.FB32_VARIANT;                       // the parent's control decides, never the inherited env
    if (variant !== null) env.FB32_VARIANT = variant;
    const withhold = withholdMode(ctx);
    env.T6_WITHHOLD = withhold;
    const capMs = tightCap(FB64_NOINLINE_TIMEOUT_MS);
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [...flags, script, target], {
        env,
        encoding: 'utf8',
        timeout: capMs,
        killSignal: 'SIGKILL',
        maxBuffer: 1 << 24
    });
    const wallMs = Date.now() - t0;
    const tail = () => ((r.stderr || '') + (r.stdout || '')).split('\n').filter((l) => l && !l.startsWith('RESULT ')).slice(-3).join(' | ');
    const why = childReason(r, capMs);
    if (why.startsWith('timed out')) { F('child ' + why + ' -- fail closed'); return; }
    if (r.error) { F('child spawn error ' + (r.error.code || '') + ' ' + r.error.message + ' (timeout ' + capMs + ' ms, signal ' + r.signal + ') -- fail closed'); return; }
    if (r.status !== 0) { F('child exited ' + r.status + (r.signal ? ' (signal ' + r.signal + ')' : '') + ' -- fail closed: ' + tail()); return; }
    const lines = (r.stdout || '').split('\n').filter((l) => l.startsWith('RESULT '));
    if (lines.length !== 1) { F('child printed ' + lines.length + ' RESULT line(s) (want exactly 1) -- fail closed: ' + tail()); return; }
    let res;
    try { res = JSON.parse(lines[0].slice(7)); } catch (e) { F('child RESULT is not JSON (' + e.message + ') -- fail closed'); return; }
    if (res === null || typeof res !== 'object' || !Array.isArray(res.execArgv) || !Array.isArray(res.lanes) || !Array.isArray(res.fails)) { F('child RESULT lacks execArgv / lanes / fails -- fail closed'); return; }
    const flagOk = res.execArgv.includes('--no-turbo-inlining');
    // witness, callee names and reason text are the parent's table row (an out-of-table lane has none: it fails the name row)
    const lanes = res.lanes.map((l, i) => {
        const row = i < FB32_NOINLINE_LANES.length ? FB32_NOINLINE_LANES[i] : null;
        return {
            name: String(l.name),
            witness: row !== null && row.witness === true,
            callees: row === null ? [] : row.callees,
            reason: row === null ? 'no table row' : row.reason,
            childCallees: Array.isArray(l.callees) ? l.callees.map(String).join(',') : '',
            perOp: num(l.perOp), window0: num(l.window0), valid: num(l.valid), status: String(l.status), calleesTurbofan: num(l.calleesTurbofan)
        };
    });
    ctx.measures.fb32Noinline = { target: res.target, variant: res.variant, withhold: res.withhold, execArgv: res.execArgv.join(' '), flagOk, lanes, moved: res.moved, wallMs };
    for (const l of lanes) {
        console.error('MEASURE T6 FastBit32 noinline lane ' + l.name + ' = ' + fmt3(l.perOp) + ' B/op (window0 ' + fmt3(l.window0) + ', ' + l.valid + ' valid, ' + l.status +
            ', callees TurboFan ' + l.calleesTurbofan + '/' + l.callees.length + ')' + (l.witness ? ' [gated >=15.9]' : ' [gated <0.1]'));
    }
    console.error('MEASURE T6 FastBit32 noinline child --no-turbo-inlining in execArgv=' + flagOk + ' pins=' + (res.pins === true) + ' variant=' + JSON.stringify(res.variant) + ' lanes=' + lanes.length + ' wallMs=' + wallMs + ' [gated: flag in execArgv, target, variant, pins, every lane verified + every table callee TurboFan]');
    if (!flagOk) F('child execArgv [' + res.execArgv.join(' ') + '] lacks --no-turbo-inlining: countRange inlines countMasked and the run cannot see a mask box -- fail closed');
    if (res.target !== target) F('child measured target ' + JSON.stringify(res.target) + ' (want ' + JSON.stringify(target) + ') -- fail closed');
    if (res.variant !== variant) F('child variant ' + JSON.stringify(res.variant) + ' (want ' + JSON.stringify(variant) + ') -- fail closed');
    if (res.withhold !== withhold) F('child withhold ' + JSON.stringify(res.withhold) + ' (want ' + JSON.stringify(withhold) + ') -- fail closed');
    if (res.pins !== true) F('child semi-space pins not both 4 (execArgv [' + res.execArgv.join(' ') + ']) -- fail closed');
    for (const f of res.fails) F('child: ' + f);
    const want = FB32_NOINLINE_LANES.map((L) => L.name).join(',');
    if (lanes.length !== FB32_NOINLINE_LANES.length || lanes.some((l, i) => l.name !== FB32_NOINLINE_LANES[i].name)) F('child lanes [' + lanes.map((l) => l.name).join(',') + '] != FB32_NOINLINE_LANES [' + want + '] -- fail closed');
    for (const l of lanes) {
        const note = l.status === 'optimized' ? '' : ' -- ' + l.status;
        if (l.witness) {
            if (!(l.valid >= 3) || !(l.perOp >= 15.9)) F('witness lane ' + l.name + ' = ' + fmt3(l.perOp) + ' B/op, valid=' + l.valid + ' (expected >= 15.9, >= 3 valid: ' + l.reason + ') -- the run cannot see the countRange mask box' + note);
            else if (note !== '') F('witness lane ' + l.name + ' not verified-optimized' + note);
        } else if (!(l.valid >= 3) || !(l.perOp < 0.1)) {
            F('lane ' + l.name + ' = ' + fmt3(l.perOp) + ' B/op, valid=' + l.valid + ' (expected < 0.1, >= 3 valid: ' + l.reason + ')' + note);
        } else if (note !== '') F('lane ' + l.name + ' not verified-optimized' + note);
        if (l.childCallees !== l.callees.join(',')) F('lane ' + l.name + ': child measured callees [' + l.childCallees + '] (want [' + l.callees.join(',') + ']) -- fail closed');
        if (!(l.callees.length > 0) || !(l.calleesTurbofan === l.callees.length)) F('lane ' + l.name + ': ' + l.calleesTurbofan + '/' + l.callees.length + ' callees (' + l.callees.join(', ') + ') carry the TurboFan bit -- fail closed');
    }
    if (res.moved !== null) F('a lane word moved: ' + res.moved);
}

// ---- B-S6 (1.7.0, amended by SPEC-fastbit64 A7 + A8 + A10) FastBit64 d8 lane ---
// d8-fb64.mjs on words 0x40000000 / -0x40000001 (not 31-bit Smis), twice:
// flags [] = inlined: the READ, STORE (setWords from memory + loadFrom) and MUTATOR
// (toggle / add / union) windows GATED (each <= 2 scavenges per 1e6 ops, A8 + A10;
// box >= 2, result ok); ['--no-turbo-inlining']: gated only on a clean harness
// (result ok, box >= 2), its three counts REPORTED. A missing or non-numeric
// read / store / mutator count fails closed in either run, REPORTED or not.
// No d8 / not pointer-compressed = one named SKIP (measures.fb64D8.skip), never ok.
// A run that failed (d8Lane { fail }) is one FAIL line and ends the lane, with
// measures.fb64D8 unset; after a failed inlined run the second run never starts.
// az-d8 (PLAN-d8 task 3): d8-fb64.mjs forces TurboFan before each window and
// prints STATUS lines (pre / post per window + two layout probes), so every run
// gets --allow-natives-syntax; fb64D8Verdict (fb64-d8-verdict.mjs) gates the
// STATUS words of BOTH runs (the --no-turbo-inlining counts stay REPORTED) and
// gives an unverified run a named fail-closed line instead of a count verdict.
// `args` = d8-fb64.mjs script arguments (['never'] = the must-fail mode).
// bb-g: under the fb64-d8-unoptimized control (ctx.control.fb64D8Unoptimized,
// controls.mjs) fb64D8Lane passes ['never'] to BOTH runs, so each verdict call
// must name its three windows unverified: 6 lines, or the control is BAD. That
// makes a dropped or duplicated verdict call (M3b) fail the control, not only the
// Fb64D8Verdict.test.mjs source count. The two verdict call texts below are
// read by that count: keep them byte for byte.
export function fb64D8Run(flags, args = []) {
    const d = d8Lane('./d8-fb64.mjs', ['--allow-natives-syntax', ...flags], args);
    if (d.skip !== undefined || d.fail !== undefined) return d;
    let result = null;
    for (const line of d.results) {
        const rm = /^RESULT ok=(true|false)\b/.exec(line);
        if (rm) result = rm[1] === 'true';
    }
    return { read: d.counts.read, store: d.counts.store, mutator: d.counts.mutator, box: d.counts.box, result, tail: d.tail, status: d.status };
}

export function fb64D8Lane(ctx, fails) {
    const args = ctx.control.fb64D8Unoptimized === true ? ['never'] : [];
    const inl = fb64D8Run([], args);
    if (inl.skip !== undefined) { ctx.measures.fb64D8 = { skip: inl.skip }; return; }
    if (inl.fail !== undefined) { fails.push('T6 FB64 d8: inlined lane ' + inl.fail + ' -- fail closed'); return; }
    for (const line of fb64D8Verdict('inlined', inl, true)) fails.push(line);
    const noinl = fb64D8Run(['--no-turbo-inlining'], args);
    if (noinl.skip !== undefined) { ctx.measures.fb64D8 = { skip: noinl.skip }; fails.push('T6 FB64 d8: the --no-turbo-inlining run skipped after the inlined run ran (' + noinl.skip + ') -- fail closed'); return; }
    if (noinl.fail !== undefined) { fails.push('T6 FB64 d8: --no-turbo-inlining lane ' + noinl.fail + ' -- fail closed'); return; }
    ctx.measures.fb64D8 = { inl, noinl };
    for (const line of fb64D8Verdict('--no-turbo-inlining', noinl, false)) fails.push(line);
}
