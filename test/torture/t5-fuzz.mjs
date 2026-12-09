// test/torture/t5-fuzz.mjs -- differential fuzz against the oracle. 200k mixed
// ops (strict: every op checked; TORTURE_FAST=1: every 16th). Every 64th op
// re-derives the word and checks serialize() equality as a set. hasAll is
// signedness-agnostic from 1.2.1 / FB-01 on, so it is a plain oracle check over
// every word (the instance's own bits as an unsigned mask, bit 31 included). Any
// mismatch is a failure with a replay line. The oracle-flip control injects a
// wrong oracle -> mismatches -> this tier fails; the hasall-old control
// reinstalls the 1.2.0 body -> the self-mask hasAll check diverges -> fails.
// S4: nextSetBit/prevSetBit/rank/isSubsetOf/equalsValue and a bounded cursor
// walk (== toArray, ascending and descending) are subjects too. S5: select
// (random k and count(), both representations), nextSubset and nextCombination
// (word, unsigned twin, top block) against the oracle.

export function run(ctx) {
    const FB = ctx.FB;
    const o = ctx.oracle;
    const h = ctx.h;
    const fails = [];
    const strict = process.env.TORTURE_FAST !== '1';
    const stride = strict ? 1 : 16;
    const OPS = 200000;

    const fb = new FB();
    const ub = new FB();   // unsigned twin: .value = the oracle word (uint32 double)
    const model = new Uint8Array(32); // truth bits
    const wordOf = () => { let r = 0; for (let i = 0; i < 32; i++) if (model[i]) r += 2 ** i; return r >>> 0; };

    let firstFail = -1;

    for (let i = 0; i < OPS; i++) {
        const op = h.randBelow(7);
        const bit = h.randBelow(32);
        const mask = h.nextU32();
        switch (op) {
            case 0: fb.add(bit); model[bit] = 1; break;
            case 1: fb.remove(bit); model[bit] = 0; break;
            case 2: fb.toggle(bit); model[bit] ^= 1; break;
            case 3: fb.union(mask); for (let k = 0; k < 32; k++) if (((mask >>> k) & 1)) model[k] = 1; break;
            case 4: fb.difference(mask); for (let k = 0; k < 32; k++) if (((mask >>> k) & 1)) model[k] = 0; break;
            case 5: fb.intersect(mask); for (let k = 0; k < 32; k++) if (!((mask >>> k) & 1)) model[k] = 0; break;
            case 6: fb.clear(); model.fill(0); break;
        }

        if ((i % stride) === 0) {
            const ew = wordOf();
            // set identity first
            if (((fb.value ^ ew) >>> 0) !== 0 && firstFail < 0) { firstFail = i; fails.push('T5: value diverged op ' + i); }
            const checks = [
                ['count', fb.count(), o.oCount(ew)],
                ['lowest', fb.lowest(), o.oLowest(ew)],
                ['highest', fb.highest(), o.oHighest(ew)],
                ['nextClearBit', fb.nextClearBit(), o.oNextClearBit(ew)],
                ['highestClearBit', fb.highestClearBit(), o.oHighestClearBit(ew)],
                ['isEmpty', fb.isEmpty(), o.oIsEmpty(ew)],
                ['isFull', fb.isFull(), o.oIsFull(ew)],
                ['hasAny', fb.hasAny(mask), o.oHasAny(ew, mask)],
                ['hasNone', fb.hasNone(mask), o.oHasNone(ew, mask)],
                ['countMasked', fb.countMasked(mask), o.oCountMasked(ew, mask)]
            ];
            // S4 Tier-1 subjects: cursors at a random from, rank, isSubsetOf,
            // equalsValue (both mask forms), and a bounded full cursor walk.
            checks.push(
                ['nextSetBit', fb.nextSetBit(bit), o.oNextSetBit(ew, bit)],
                ['prevSetBit', fb.prevSetBit(bit), o.oPrevSetBit(ew, bit)],
                ['rank', fb.rank(bit), o.oRank(ew, bit)],
                ['isSubsetOf', fb.isSubsetOf(mask), o.oIsSubsetOf(ew, mask)],
                ['isSubsetOf(s)', fb.isSubsetOf(mask | 0), o.oIsSubsetOf(ew, mask)],
                ['equalsValue(u)', fb.equalsValue(ew), true],
                ['equalsValue(s)', fb.equalsValue(ew | 0), true],
                ['equalsValue(m)', fb.equalsValue(mask), o.oEquals(ew, mask)]
            );
            {
                let walk = '';
                for (let b = fb.nextSetBit(0), n = 0; b !== -1 && n < 33; b = fb.nextSetBit(b + 1), n++) walk += b + ',';
                let want = '';
                const ta = o.oToArray(ew);
                for (let k = 0; k < ta.length; k++) want += ta[k] + ',';
                checks.push(['cursor==toArray', walk, want]);
                let down = '';
                for (let b = fb.prevSetBit(31), n = 0; b !== -1 && n < 33; b = fb.prevSetBit(b - 1), n++) down = b + ',' + down;
                checks.push(['prevSetBit walk', down, want]);
                ub.value = ew; // ctor representation (unsigned) of the same set
                let uw = '';
                for (let b = ub.nextSetBit(0), n = 0; b !== -1 && n < 33; b = ub.nextSetBit(b + 1), n++) uw += b + ',';
                checks.push(['cursor==toArray(u)', uw, want]);
                checks.push(['equals(u,s)', ub.equals(fb), true]);
                checks.push(['rank(u)', ub.rank(bit), o.oRank(ew, bit)]);
                // S5 Tier-2 subjects: select at a random k and at count() (-1),
                // both representations; nextSubset on a submask of the random
                // mask (both input forms); nextCombination on the word, its
                // unsigned twin, and the top block of bit + 1 bits (sentinel 0).
                // The statics return a signed int32, so the oracle's uint32 is
                // compared as `| 0`.
                checks.push(
                    ['select(bit)', fb.select(bit), o.oSelect(ew, bit)],
                    ['select(count)', fb.select(fb.count()), -1],
                    ['select(bit)(u)', ub.select(bit), o.oSelect(ew, bit)],
                    ['select(count)(u)', ub.select(ub.count()), -1]
                );
                const sub = (ew & mask) >>> 0;
                const tb = -1 << (31 - bit);
                checks.push(
                    ['nextSubset', FB.nextSubset(sub, mask), o.oNextSubset(sub, mask) | 0],
                    ['nextSubset(s)', FB.nextSubset(sub | 0, mask | 0), o.oNextSubset(sub, mask) | 0],
                    ['nextCombination', FB.nextCombination(fb.value), o.oNextCombination(ew) | 0],
                    ['nextCombination(u)', FB.nextCombination(ub.value), o.oNextCombination(ew) | 0],
                    ['nextCombination(top)', FB.nextCombination(tb), o.oNextCombination(tb) | 0],
                    ['nextCombination(top u)', FB.nextCombination(tb >>> 0), o.oNextCombination(tb) | 0]
                );
            }
            for (const [name, got, want] of checks) {
                if (got !== want && firstFail < 0) { firstFail = i; fails.push('T5: ' + name + ' op ' + i + ' got ' + got + ' want ' + want); }
            }
            // hasAll on the instance's own bits as an unsigned mask (true
            // answer is true). Signedness-agnostic after the FB-01 fix: must
            // match the oracle for every word, bit 31 included.
            const selfMask = fb.value >>> 0;
            if (fb.hasAll(selfMask) !== o.oHasAll(ew, selfMask) && firstFail < 0) {
                firstFail = i; fails.push('T5: hasAll op ' + i);
            }
            // false case: a mask with one bit NOT in the word -> true answer is
            // false. Both unsigned and signed mask forms. The self-mask check
            // above is always-true, so a `return true` body would pass it; this
            // catches that (and the oracle-flip control stays caught elsewhere).
            const clr = o.oNextClearBit(ew);   // lowest clear bit, or -1 if full
            if (clr >= 0) {
                const missU = (ew | (1 << clr)) >>> 0;
                const missS = (ew | (1 << clr)) | 0;
                if (fb.hasAll(missU) !== o.oHasAll(ew, missU) && firstFail < 0) { firstFail = i; fails.push('T5: hasAll-false(u) op ' + i); }
                if (fb.hasAll(missS) !== o.oHasAll(ew, missS) && firstFail < 0) { firstFail = i; fails.push('T5: hasAll-false(s) op ' + i); }
            }
        }

        if ((i % 64) === 0) {
            const r = FB.deserialize(fb.serialize());
            if (((r.value ^ fb.value) >>> 0) !== 0 && firstFail < 0) { firstFail = i; fails.push('T5: serialize roundtrip op ' + i); }
        }
    }

    if (firstFail >= 0) fails.push('T5: replay -> ' + h.replayLine(ctx.seed, firstFail));

    // a broken variant (T9 control) may throw mid-sequence: that is a FAIL row, never a crash
    try { fb1024Fuzz(ctx, fails); } catch (e) { fails.push('T5 ' + 'FastBit1024 rows threw ' + e.constructor.name + ': ' + e.message); }
    // WO (1.8.0): the word-op fuzz is the LAST step (it draws no harness RNG)
    try { woFuzz(ctx, fails); } catch (e) { fails.push('T5 WO: rows threw ' + e.constructor.name + ': ' + e.message); }
    return { fails, green: 0 };
}

// ---- WO (1.8.0) word-op fuzz: run()'s LAST step, over a PRIVATE xorshift ----
// seeded from ctx.seed (no harness draw, so every h draw above, and every later
// tier's, is byte-identical). WO_OPS ops of add / remove / union / intersect /
// xor / invert on one FastBit32 against a Uint8Array(32) model (xor flips the
// model bits the mask holds, invert flips all 32); the mask is passed as a uint32
// or an int32 (one draw). Every op draws the same 5 words in strict and
// TORTURE_FAST runs, so both walk the same op sequence. After every op
// (TORTURE_FAST=1: every 16th) the value equals the model word as a SET
// ((value ^ word) >>> 0 === 0, LEDGER A10: bitwise, never .value ===), and
// symmetricDifferenceSize(m) === oCount(oXor(word, m)) for a fresh random m in
// both forms, the receiver unchanged by it. Coverage counted in events, gated
// fail closed (WO_MIN): xor ops, invert ops, xor / invert ops that flip bit 31
// (an xor whose mask holds bit 31, every invert), xor31 (xor ops whose mask
// holds bit 31; inverts alone cannot meet it) and sd checks. Must-fail: a
// FastBit32 whose xor is `|` diverges here (revert check, evidence wo/g2/b3).
const WO_OPS = 100000;
const WO_NAMES = ['add', 'remove', 'union', 'intersect', 'xor', 'invert'];
// ops are drawn 1 in 6 over WO_OPS (~16667 xor and ~16667 invert, ~25000 xor /
// invert bit-31 flips, in either mode); sd checks: WO_OPS strict, WO_OPS / 16
// under TORTURE_FAST. Floors sit ~3x below the expected TORTURE_FAST counts
// (nominal).
const WO_MIN = { xor: 5000, invert: 5000, flip31: 8000, xor31: 2500, sd: 2000 };
function woFuzz(ctx, fails) {
    const FB = ctx.FB;
    const o = ctx.oracle;
    const h = ctx.h;
    const stride = process.env.TORTURE_FAST === '1' ? 16 : 1;
    const KEY = new Int32Array(1);
    KEY[0] = (ctx.seed ^ 0x7f4a7c15) | 0 || 0x2545f491;
    const u32 = () => { let x = KEY[0]; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; KEY[0] = x; return x >>> 0; };
    const fb = new FB();
    const model = new Uint8Array(32);
    const wordOf = () => { let r = 0; for (let k = 0; k < 32; k++) if (model[k]) r += 2 ** k; return r >>> 0; };
    const cov = { xor: 0, invert: 0, flip31: 0, xor31: 0, sd: 0 };
    let firstFail = -1;
    const fail = (i, m) => { firstFail = i; fails.push('T5 WO: ' + m + ' op ' + i); };
    for (let i = 0; i < WO_OPS && firstFail < 0; i++) {
        const op = u32() % 6;
        const bit = u32() % 32;
        const raw = u32();
        const mask = (u32() & 1) === 0 ? raw : raw | 0;
        const m2 = u32();
        const b31 = model[31];
        switch (op) {
            case 0: fb.add(bit); model[bit] = 1; break;
            case 1: fb.remove(bit); model[bit] = 0; break;
            case 2: fb.union(mask); for (let k = 0; k < 32; k++) if (o.ubit(mask, k)) model[k] = 1; break;
            case 3: fb.intersect(mask); for (let k = 0; k < 32; k++) if (!o.ubit(mask, k)) model[k] = 0; break;
            case 4: fb.xor(mask); for (let k = 0; k < 32; k++) if (o.ubit(mask, k)) model[k] ^= 1; cov.xor++; if (model[31] !== b31) { cov.flip31++; cov.xor31++; } break;
            case 5: fb.invert(); for (let k = 0; k < 32; k++) model[k] ^= 1; cov.invert++; cov.flip31++; break;
        }
        if ((i % stride) !== 0) continue;
        const ew = wordOf();
        if (((fb.value ^ ew) >>> 0) !== 0) { fail(i, 'value diverged by op ' + i + (stride === 1 ? '' : ' (checked every ' + stride + 'th)') + ', last op ' + WO_NAMES[op] + ' (bit ' + bit + ', mask ' + mask + ') got ' + fb.value + ' want ' + ew); break; }
        const want = o.oCount(o.oXor(ew, m2));
        const gu = fb.symmetricDifferenceSize(m2);
        const gs = fb.symmetricDifferenceSize(m2 | 0);
        cov.sd++;
        if (gu !== want || gs !== want) { fail(i, 'symmetricDifferenceSize(' + m2 + ') got ' + gu + ' / ' + gs + ' (int32 mask) want ' + want); break; }
        if (((fb.value ^ ew) >>> 0) !== 0) { fail(i, 'symmetricDifferenceSize changed the receiver'); break; }
    }
    ctx.measures.woT5 = cov;
    if (firstFail >= 0) { fails.push('T5 WO: replay -> ' + h.replayLine(ctx.seed, firstFail)); return; }
    for (const k of Object.keys(WO_MIN)) {
        if (!(cov[k] >= WO_MIN[k])) fails.push('T5 WO coverage: ' + k + ' = ' + cov[k] + ' < ' + WO_MIN[k] + ' (fail closed: the word-op fuzz did not reach that event)');
    }
}

// ---- S4b FastBit1024 oracle fuzz (ported from benchmark/experiments/fb1024-check.mjs) --
// Trials over capacities {1, 2, 31, 32, 33, 63, 64, 65, 500, 991, 992, 993, 1023,
// 1024} plus random ones. Each trial PRE-FILLS by acquire to a random level
// (every 4th trial: to capacity, then one acquire must be -1), then runs a mixed
// op stream: the op comes from the harness RNG, the key from a SECOND xorshift
// stream. The clear decision is drawn FIRST, every op, from the key stream:
// clear() fires 1 in 50 ops below capacity 128 and 1 in 2000 at >= 128, so
// large pools stay near-full. Every 16th op (and the last) checks 8 queries +
// forEach + the cursor walk against O1024, and I1-I4; then hasAll/hasAny against
// a random other of the SAME or a DIFFERENT capacity. Coverage is COUNTED and
// fails closed when a minimum is unmet: acquire === -1 at cap >= 128, acquires
// in words >= 16, a full word >= 16 (read from the ORACLE, not the class),
// releases of bit 31 of a word, and clears at cap >= 512 while a word >= 16 holds
// a bit (the clear-low16 control's teeth). Strict: 3000 trials; TORTURE_FAST=1: 400. The fb1024-sparse (first
// EMPTY word) and fb1024-nofull controls MUST fail here.
// L3 (1.6.0) ranges: when the clear draw does not fire, a SECOND key draw fires a
// range op 1 in RANGE_ODDS: lo = key(cap + 1), hi = lo + key(min(cap - lo, 96) + 1),
// addRange or removeRange by key(2), applied to O1024 bit by bit. After EVERY
// range op: the return value is the receiver, I1-I4 hold and size === the
// oracle count. Range coverage is counted (from the ORACLE, before the op) and
// fails closed: rangeMulti (the range spans > 1 word), rangeFill (addRange
// covers a whole word that had a clear bit), rangeEmpty (removeRange covers a
// whole word that held a bit), rangeTail (addRange with hi < cap and bit hi
// clear: the fb1024-range-inclusive control's teeth), rangeNoop (lo === hi).
// fb1024-range-inclusive and fb1024-remove-keeps-active MUST fail here.
const CLEARBIG_MIN = 20;
const RANGE_ODDS = 32;
const FB1024_CAPS = [1, 2, 31, 32, 33, 63, 64, 65, 500, 991, 992, 993, 1023, 1024];
// Minimums sit ~3x below the TORTURE_FAST counts measured over 5 seeds (see
// CHANGELOG [1.4.0]; strict runs read ~7x those).
const FB1024_MIN = { fullBig: 50, acqHigh: 10000, fullHigh: 1000, rel31: 1000, clearBig: CLEARBIG_MIN };
// L3 R-5: floor(lowest TORTURE_FAST count / 3) over seeds 12345, 777001..777004 at
// RANGE_ODDS 32 (lowest 9194 / 2053 / 1907 / 4859 / 1951); strict runs read ~7x.
const FB1024_RANGE_MIN = { rangeMulti: 3064, rangeFill: 684, rangeEmpty: 635, rangeTail: 1619, rangeNoop: 650 };
function fb1024Fuzz(ctx, fails) {
    const C = ctx.FB1024;
    const O = ctx.oracle.O1024;
    const h = ctx.h;
    const trials = process.env.TORTURE_FAST === '1' ? 400 : 3000;
    const KEY = new Int32Array(1);
    KEY[0] = (h.nextU32() | 0) || 0x2545f491;
    const key = (n) => { let x = KEY[0]; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; KEY[0] = x; return (x >>> 0) % n; };
    const cov = { fullBig: 0, acqHigh: 0, fullHigh: 0, rel31: 0, clearBig: 0 };
    const rcov = { rangeMulti: 0, rangeFill: 0, rangeEmpty: 0, rangeTail: 0, rangeNoop: 0 };
    let bad = 0;
    const F = (m) => { if (bad++ < 5) fails.push('T5 FB1024: ' + m); };
    const LIST = [];
    const cb = (b) => { LIST.push(b); };
    const acq = (s, o, cap) => {
        const got = s.acquire();
        const want = o.clearLow();
        if (got !== want) F('acquire cap ' + cap + ' got ' + got + ' want ' + want);
        if (want !== -1) { o.b[want] = 1; if ((want >>> 5) >= 16) cov.acqHigh++; }
        else if (cap >= 128 && got === -1) cov.fullBig++;
    };
    for (let trial = 0; trial < trials && bad === 0; trial++) {
        const cap = trial < (trials * 2 / 3) ? FB1024_CAPS[trial % FB1024_CAPS.length] : 1 + key(1024);
        const s = new C(cap);
        const o = new O(cap);
        const level = (trial & 3) === 0 ? cap : key(cap + 1);
        for (let k = 0; k < level; k++) acq(s, o, cap);
        if (level === cap) acq(s, o, cap);                 // must be -1
        const clearOdds = cap >= 128 ? 2000 : 50;
        const steps = 50 + h.randBelow(3000);
        for (let k = 0; k < steps && bad === 0; k++) {
            const i = key(cap);
            const r = h.randBelow(100);
            if (key(clearOdds) === 0) {
                if (cap >= 512 && o.next(512) !== -1) cov.clearBig++;
                s.clear(); o.b.fill(0);
            } else if (key(RANGE_ODDS) === 0) {
                const lo = key(cap + 1);
                const span = cap - lo < 96 ? cap - lo : 96;
                const hi = lo + key(span + 1);
                const add = key(2) === 0;
                if (lo === hi) rcov.rangeNoop++;
                else if (((hi - 1) >>> 5) > (lo >>> 5)) rcov.rangeMulti++;
                if (add && hi < cap && o.b[hi] === 0 && lo < hi) rcov.rangeTail++;
                for (let w = (lo + 31) >>> 5; (w << 5) + 32 <= hi; w++) {
                    let ones = 0;
                    for (let b = w << 5; b < (w << 5) + 32; b++) ones += o.b[b];
                    if (add ? ones < 32 : ones > 0) { if (add) rcov.rangeFill++; else rcov.rangeEmpty++; break; }
                }
                const got = add ? s.addRange(lo, hi) : s.removeRange(lo, hi);
                for (let b = lo; b < hi; b++) o.b[b] = add ? 1 : 0;
                const what = (add ? 'addRange(' : 'removeRange(') + lo + ', ' + hi + ') cap ' + cap;
                if (got !== s) F(what + ' did not return the receiver');
                const rinv = ctx.oracle.fb1024Invariants(s);
                if (rinv !== null) F(what + ': ' + rinv);
                const rn = o.count();
                if (s.size !== rn) F(what + ': size ' + s.size + ' want ' + rn);
            } else if (r < 20) { s.add(i); o.b[i] = 1; }
            else if (r < 32) { s.remove(i); o.b[i] = 0; }
            else if (r < 40) { s.toggle(i); o.b[i] ^= 1; }
            else if (r < 70) acq(s, o, cap);
            else {
                const x = o.next(i);
                if (x !== -1) { s.release(x); o.b[x] = 0; if ((x & 31) === 31) cov.rel31++; }
                else if (o.b[i] === 0) {
                    let threw = false;
                    try { s.release(i); } catch { threw = true; }
                    if (!threw) F('release of free slot ' + i + ' did not throw cap ' + cap);
                }
            }
            if ((k & 15) !== 0 && k !== steps - 1) continue;
            if (o.fullWordFrom(16)) cov.fullHigh++;
            const f = key(cap + 1);
            const cnt = o.count();
            if (s.lowest() !== o.lowest()) F('lowest cap ' + cap + ' got ' + s.lowest() + ' want ' + o.lowest());
            if (s.highest() !== o.highest()) F('highest cap ' + cap + ' got ' + s.highest() + ' want ' + o.highest());
            if (s.nextClearBit() !== o.clearLow()) F('nextClearBit cap ' + cap + ' got ' + s.nextClearBit() + ' want ' + o.clearLow());
            if (s.size !== cnt) F('size cap ' + cap + ' got ' + s.size + ' want ' + cnt);
            if (s.isEmpty() !== (cnt === 0)) F('isEmpty cap ' + cap);
            if (s.isFull() !== (cnt === cap)) F('isFull cap ' + cap);
            if (s.has(i) !== (o.b[i] === 1)) F('has(' + i + ') cap ' + cap);
            if (s.nextSetBit(f) !== o.next(f)) F('nextSetBit(' + f + ') cap ' + cap + ' got ' + s.nextSetBit(f) + ' want ' + o.next(f));
            const want = o.list().join();
            LIST.length = 0;
            s.forEach(cb);
            if (LIST.join() !== want) F('forEach cap ' + cap);
            const walk = [];
            for (let b = s.nextSetBit(0), n = 0; b !== -1 && n <= cap; b = s.nextSetBit(b + 1), n++) walk.push(b);
            if (walk.join() !== want) F('cursor walk cap ' + cap);
            const inv = ctx.oracle.fb1024Invariants(s);
            if (inv !== null) F(inv + ' cap ' + cap);
        }
        // relations: a random other of the same capacity, or (every 3rd trial) a different one
        const ocap = (trial % 3) === 2 ? 1 + key(1024) : cap;
        const t = new C(ocap);
        const ot = new Uint8Array(ocap);
        const mode = key(4);
        for (let k = 0; k < 20; k++) {
            const i = key(ocap);
            if (mode === 0 ? (i < cap && o.b[i] === 1) : true) { t.add(i); ot[i] = 1; }
        }
        let all = true;
        let any = false;
        for (let b = 0; b < ocap; b++) {
            const here = b < cap && o.b[b] === 1;
            if (ot[b] === 1 && !here) all = false;
            if (ot[b] === 1 && here) any = true;
        }
        if (s.hasAll(t) !== all) F('hasAll cap ' + cap + ' other cap ' + ocap);
        if (s.hasAny(t) !== any) F('hasAny cap ' + cap + ' other cap ' + ocap);
    }
    if (bad > 0) { fails.push('T5 FB1024: ' + bad + ' mismatch(es); replay -> ' + h.replayLine(ctx.seed, 0)); return; }
    for (const k of Object.keys(FB1024_MIN)) {
        if (!(cov[k] >= FB1024_MIN[k])) fails.push('T5 FB1024 coverage: ' + k + ' = ' + cov[k] + ' < ' + FB1024_MIN[k] + ' (fail closed: the fuzz did not reach near-full pools)');
    }
    for (const k of Object.keys(FB1024_RANGE_MIN)) {
        if (!(rcov[k] >= FB1024_RANGE_MIN[k])) fails.push('T5 FB1024 range coverage: ' + k + ' = ' + rcov[k] + ' < ' + FB1024_RANGE_MIN[k] + ' (fail closed: the fuzz did not reach that range shape)');
    }
    ctx.measures.fb1024Coverage = cov;
    ctx.measures.fb1024RangeCoverage = rcov;
}
