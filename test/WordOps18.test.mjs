// test/WordOps18.test.mjs -- program WO (1.8.0 word ops), batch B4: the INDEPENDENT oracle family.
// Members under test: FastBit32 / FastBit64 xor, invert, symmetricDifferenceSize; FastBit1024 symmetricDifferenceSize.
// Every expected value is lib-free per-bit arithmetic (bit i of a word is (v >>> i) & 1; a count is a loop over
// bit positions; a FastBit1024 set is a plain Uint8Array of bits). No expected value is read from the engine's
// words, summaries or its own count paths. Sources: .handoff/PLAN-wo-G1.md ASSERTIONS A1..A6.
// Mutants are subclasses run through the SAME checker function and must FAIL with an asserted count > 0
// (law 3: a gate that cannot fail is not a gate). Comparisons are bitwise (equalsValue / equals / equalsWords /
// has(i)), never `.value ===` (LEDGER A10), except the deliberate Object.is int32 rows (A3) and the A4 receiver row.
// Deterministic: seeded 32-bit xorshift, independent streams per key / op / form. Node 18 APIs only.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as HEAD from '../FastBit32.js';
import { FastBit32, FastBit64, FastBit1024 } from '../FastBit32.js';

// ---- seeded xorshift32 (32-bit exact), one factory, one state per stream ----
function stream(seed) {
    let x = seed | 0;
    if (x === 0) x = 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x >>> 0; };
}

// ---- lib-free bit arithmetic ----
const bitOf = (v, i) => (v >>> i) & 1;
function pc32(v) { let c = 0; for (let i = 0; i < 32; i++) c += (v >>> i) & 1; return c; }
const sameBits32 = (a, b) => ((a ^ b) | 0) === 0;

// ---------------------------------------------------------------------------------------------------------------
// FastBit32 pair set: 14 edge words squared (196) + 20,000 seeded = 20,196
// ---------------------------------------------------------------------------------------------------------------
const W32 = [0, 1, 6, 2 ** 31 - 1, 2 ** 31, -(2 ** 31), 2 ** 32 - 1, -1,
    0x55555555, 0xAAAAAAAA, 0x0F0F0F0F, 0xF0F0F0F0, 0x80000001, 0x00FF00FF];
const PAIRS32 = [];
for (const x of W32) for (const m of W32) PAIRS32.push([x, m]);
{
    const kx = stream(0x1badf00d), km = stream(0x2545f491), kf = stream(0x9e3779b9);
    for (let n = 0; n < 20000; n++) {
        const x = kx(), m = km(), f = kf();
        // form stream: bit 0 picks the mask form (uint / int32), bit 1 the receiver form (uint / int32)
        PAIRS32.push([(f & 2) ? (x | 0) : x, (f & 1) ? (m | 0) : m]);
    }
}

// the checker: counts failures per row family; subclass mutants run through it unchanged
function checkFB32(Cls) {
    const c = { pairs: 0, xorBit: 0, xorRet: 0, invBit: 0, invRet: 0, cnt: 0, cntUnion: 0,
        lawXor2: 0, lawInv2: 0, lawSelf: 0, lawNot: 0, i32x: 0, i32i: 0, recv: 0,
        // oracle-side event counters
        evXorHi: 0, evInvHi: 0, evZeroCnt: 0, evFullCnt: 0, evMidCnt: 0 };
    for (const [x, m] of PAIRS32) {
        c.pairs++;
        // --- xor: bit i == a_i ^ m_i
        const r = new Cls(x);
        if (r.xor(m) !== r) c.xorRet++;
        let bad = false;
        for (let i = 0; i < 32; i++) if (r.has(i) !== ((bitOf(x, i) ^ bitOf(m, i)) === 1)) bad = true;
        if (bad) c.xorBit++;
        if (!Object.is(r.value, r.value | 0)) c.i32x++;
        if ((bitOf(x, 31) ^ bitOf(m, 31)) === 1) c.evXorHi++;
        // --- invert: bit i == !a_i
        const q = new Cls(x);
        if (q.invert() !== q) c.invRet++;
        bad = false;
        for (let i = 0; i < 32; i++) if (q.has(i) !== (bitOf(x, i) === 0)) bad = true;
        if (bad) c.invBit++;
        if (!Object.is(q.value, q.value | 0)) c.i32i++;
        if (bitOf(x, 31) === 0) c.evInvHi++;
        // --- count: oracle, and union - countMasked
        let want = 0;
        for (let i = 0; i < 32; i++) want += bitOf(x, i) ^ bitOf(m, i);
        const got = new Cls(x).symmetricDifferenceSize(m);
        if (got !== want) c.cnt++;
        const viaUnion = new Cls(x).union(m).count() - new Cls(x).countMasked(m);
        if (got !== viaUnion) c.cntUnion++;
        if (want === 0) c.evZeroCnt++; else if (want === 32) c.evFullCnt++; else c.evMidCnt++;
        // --- A2 laws, bitwise
        const t = new Cls(x); t.xor(m).xor(m);
        if (!t.equalsValue(x)) c.lawXor2++;
        const u = new Cls(x); u.invert().invert();
        if (!u.equalsValue(x)) c.lawInv2++;
        const s = new Cls(x); s.xor(s.value);
        if (!s.isEmpty()) c.lawSelf++;
        const a = new Cls(x).invert(), b = new Cls(x).xor(-1);
        if (!a.equalsValue(b.value)) c.lawNot++;
        // --- A4 receiver unchanged (Object.is on the stored word: the uint form must survive)
        const rr = new Cls(x), before = rr.value;
        rr.symmetricDifferenceSize(m);
        if (!Object.is(rr.value, before)) c.recv++;
    }
    return c;
}

// mutants (FastBit32): each overrides only the member it breaks
class M32Or extends FastBit32 { xor(m) { this.value |= m; return this; } }
class M32And extends FastBit32 { xor(m) { this.value &= m; return this; } }
class M32CntOr extends FastBit32 { symmetricDifferenceSize(m) { return pc32(this.value | m); } }
class M32CntAnd extends FastBit32 { symmetricDifferenceSize(m) { return pc32(this.value & m); } }
class M32Shared extends FastBit32 { // xor is the m-or body, the count is the "self-consistent" clone().xor(m).count()
    xor(m) { this.value |= m; return this; }
    symmetricDifferenceSize(m) { return new M32Shared(this.value).xor(m).count(); }
}
class M32InvNeg extends FastBit32 { invert() { this.value = -this.value; return this; } }
class M32Inv7f extends FastBit32 { invert() { this.value = this.value ^ 0x7FFFFFFF; return this; } }
class M32InvU32 extends FastBit32 { invert() { this.value = ~this.value >>> 0; return this; } }
class M32XorU32 extends FastBit32 { xor(m) { this.value = (this.value ^ m) >>> 0; return this; } }
class M32Restore extends FastBit32 { // mutate-and-restore: leaves the int32 form of the receiver
    symmetricDifferenceSize(m) { this.value ^= m; const c = pc32(this.value); this.value ^= m; return c; }
}

describe('A1 FastBit32 oracle: 196 edge + 20,000 seeded = 20,196 pairs (xor / invert / count vs per-bit oracle)', () => {
    const c = checkFB32(FastBit32);
    it('pair count, coverage floors', () => {
        assert.equal(c.pairs, 20196);
        assert.equal(PAIRS32.length, 20196);
        // coverage floors on oracle-side events (independent of the engine)
        assert.ok(c.evXorHi > 8000, 'xor results with bit 31 set: ' + c.evXorHi);
        assert.ok(c.evInvHi > 8000, 'invert results with bit 31 set: ' + c.evInvHi);
        assert.ok(c.evZeroCnt >= 14, 'zero-distance pairs: ' + c.evZeroCnt);
        assert.ok(c.evFullCnt >= 3, 'all-32 pairs: ' + c.evFullCnt);
        assert.ok(c.evMidCnt > 19000, 'mid counts: ' + c.evMidCnt);
        console.log('A1 FB32 pairs ' + c.pairs + ' xorHi ' + c.evXorHi + ' invHi ' + c.evInvHi + ' zero ' + c.evZeroCnt + ' full ' + c.evFullCnt + ' mid ' + c.evMidCnt);
    });
    it('xor / invert / count rows all pass', () => {
        assert.equal(c.xorBit, 0); assert.equal(c.invBit, 0);
        assert.equal(c.xorRet, 0); assert.equal(c.invRet, 0);
        assert.equal(c.cnt, 0); assert.equal(c.cntUnion, 0);
    });
    it('mutant m-or xor fails the xor oracle (asserted count > 0)', () => {
        const m = checkFB32(M32Or);
        assert.ok(m.xorBit > 0, 'xorBit ' + m.xorBit);
        assert.ok(m.lawXor2 > 0 || m.lawSelf > 0, 'laws also notice');
        console.log('mutant m-or: xorBit ' + m.xorBit + ' lawXor2 ' + m.lawXor2 + ' lawSelf ' + m.lawSelf);
    });
    it('mutant m-and xor fails the xor oracle', () => {
        const m = checkFB32(M32And);
        assert.ok(m.xorBit > 0, 'xorBit ' + m.xorBit);
        console.log('mutant m-and: xorBit ' + m.xorBit);
    });
    it('mutant count with | fails the count oracle and the union - countMasked row', () => {
        const m = checkFB32(M32CntOr);
        assert.ok(m.cnt > 0 && m.cntUnion > 0, 'cnt ' + m.cnt + ' cntUnion ' + m.cntUnion);
        console.log('mutant count-or: cnt ' + m.cnt + ' cntUnion ' + m.cntUnion);
    });
    it('mutant count with & fails the count oracle', () => {
        const m = checkFB32(M32CntAnd);
        assert.ok(m.cnt > 0, 'cnt ' + m.cnt);
        console.log('mutant count-and: cnt ' + m.cnt);
    });
    it('shared-body mutant (m-or xor + count == clone().xor(m).count()) fails the oracle', () => {
        const m = checkFB32(M32Shared);
        assert.ok(m.cnt > 0, 'cnt ' + m.cnt);
        assert.ok(m.cntUnion > 0, 'cntUnion ' + m.cntUnion);
        console.log('mutant shared-body: cnt ' + m.cnt + ' cntUnion ' + m.cntUnion + ' xorBit ' + m.xorBit);
    });
});

describe('A2 FastBit32 laws via equalsValue / has, never .value ===', () => {
    const c = checkFB32(FastBit32);
    it('xor twice, invert twice, x.xor(x.value) empty, invert ~ xor(-1): zero failures over 20,196 pairs', () => {
        assert.equal(c.lawXor2, 0); assert.equal(c.lawInv2, 0);
        assert.equal(c.lawSelf, 0); assert.equal(c.lawNot, 0);
    });
    it('both mutators return the receiver (identity rows)', () => {
        assert.equal(c.xorRet, 0); assert.equal(c.invRet, 0);
        const r = new FastBit32(5);
        assert.strictEqual(r.xor(3), r);
        assert.strictEqual(r.invert(), r);
    });
    it('characterization: xor(new FastBit32(6)) leaves the set unchanged; its symmetricDifferenceSize == count()', () => {
        for (const x of [0, 1, 6, 0xAAAAAAAA, 2 ** 31, 2 ** 32 - 1]) {
            const r = new FastBit32(x), obj = new FastBit32(6);
            r.xor(obj);
            assert.ok(r.equalsValue(x), 'set changed for x=' + x);
            assert.equal(new FastBit32(x).symmetricDifferenceSize(obj), new FastBit32(x).count());
        }
    });
    it('mutant invert as -v fails the invert oracle and the invert ~ xor(-1) law', () => {
        const m = checkFB32(M32InvNeg);
        assert.ok(m.invBit > 0 && m.lawNot > 0, 'invBit ' + m.invBit + ' lawNot ' + m.lawNot);
        console.log('mutant -v: invBit ' + m.invBit + ' lawNot ' + m.lawNot);
    });
    it('mutant invert as v ^ 0x7FFFFFFF fails the invert oracle and the invert ~ xor(-1) law', () => {
        const m = checkFB32(M32Inv7f);
        assert.ok(m.invBit > 0 && m.lawNot > 0, 'invBit ' + m.invBit + ' lawNot ' + m.lawNot);
        console.log('mutant v^0x7FFFFFFF: invBit ' + m.invBit + ' lawNot ' + m.lawNot);
    });
});

describe('A3 FastBit32 int32 rows: Object.is(v, v | 0) after every xor and invert', () => {
    it('engine: zero int32 failures over 20,196 pairs', () => {
        const c = checkFB32(FastBit32);
        assert.equal(c.i32x, 0); assert.equal(c.i32i, 0);
    });
    it('invert >>> 0 control fails on exactly the rows whose oracle result has bit 31 set', () => {
        const c = checkFB32(FastBit32), m = checkFB32(M32InvU32);
        assert.ok(c.evInvHi > 0);
        assert.equal(m.i32i, c.evInvHi, 'i32i ' + m.i32i + ' vs oracle ' + c.evInvHi);
        assert.equal(m.i32x, 0);
        console.log('mutant invert>>>0: i32i ' + m.i32i + ' (oracle bit-31 rows ' + c.evInvHi + ')');
    });
    it('xor >>> 0 control fails on exactly the rows whose oracle result has bit 31 set', () => {
        const c = checkFB32(FastBit32), m = checkFB32(M32XorU32);
        assert.ok(c.evXorHi > 0);
        assert.equal(m.i32x, c.evXorHi, 'i32x ' + m.i32x + ' vs oracle ' + c.evXorHi);
        console.log('mutant xor>>>0: i32x ' + m.i32x + ' (oracle bit-31 rows ' + c.evXorHi + ')');
    });
});

describe('A4 FastBit32 receiver unchanged (Object.is on the stored word)', () => {
    it('named row: new FastBit32(2**31), m = -1: value keeps its form after symmetricDifferenceSize', () => {
        const r = new FastBit32(2 ** 31), before = r.value;
        const n = r.symmetricDifferenceSize(-1);
        assert.equal(n, 31); // 0x80000000 ^ 0xFFFFFFFF = 0x7FFFFFFF: 31 bits set (by hand)
        assert.ok(Object.is(r.value, before), 'value ' + r.value + ' vs ' + before);
    });
    it('all 20,196 pairs: no receiver change; mutate-and-restore mutant fails (count > 0)', () => {
        assert.equal(checkFB32(FastBit32).recv, 0);
        const m = checkFB32(M32Restore);
        assert.ok(m.recv > 0, 'recv ' + m.recv);
        assert.equal(m.cnt, 0, 'the mutant counts correctly; only the receiver form betrays it');
        console.log('mutant mutate-and-restore: recv ' + m.recv);
    });
});

// ---------------------------------------------------------------------------------------------------------------
// FastBit64
// ---------------------------------------------------------------------------------------------------------------
const V64 = [[0, 0], [-1, -1], [1, 0], [0, -(2 ** 31)], [2 ** 31, 0], [0x7FFFFFFF, -1],
    [0xAAAAAAAA, 0x55555555], [0xFFFFFFFF, 0], [0, -1]];
const PAIRS64 = [];
for (const a of V64) for (const b of V64) PAIRS64.push([a[0], a[1], b[0], b[1]]);
{
    const k1 = stream(0x6a09e667), k2 = stream(0xbb67ae85), k3 = stream(0x3c6ef372), k4 = stream(0xa54ff53a), kf = stream(0x510e527f);
    for (let n = 0; n < 20000; n++) {
        const lo = k1(), hi = k2(), mlo = k3(), mhi = k4(), f = kf();
        PAIRS64.push([(f & 1) ? lo | 0 : lo, (f & 2) ? hi | 0 : hi, (f & 4) ? mlo | 0 : mlo, (f & 8) ? mhi | 0 : mhi]);
    }
}
const bit64 = (lo, hi, i) => (i < 32 ? bitOf(lo, i) : bitOf(hi, i - 32));

function checkFB64(Cls) {
    const c = { pairs: 0, xorBit: 0, xorRet: 0, xorOther: 0, invBit: 0, invRet: 0, cnt: 0, cntUnion: 0,
        lawXor2: 0, lawInv2: 0, lawSelf: 0, lawFull: 0, i32x: 0, i32i: 0, recv: 0,
        evXorHi: 0, evInvHi: 0, evZeroCnt: 0, evMidCnt: 0, evFull: 0 };
    for (const [lo, hi, mlo, mhi] of PAIRS64) {
        c.pairs++;
        const r = new Cls(lo, hi), o = new Cls(mlo, mhi);
        if (r.xor(o) !== r) c.xorRet++;
        let bad = false;
        for (let i = 0; i < 64; i++) if (r.has(i) !== ((bit64(lo, hi, i) ^ bit64(mlo, mhi, i)) === 1)) bad = true;
        if (bad) c.xorBit++;
        if (!o.equalsWords(mlo, mhi)) c.xorOther++;
        if (!Object.is(r.lo, r.lo | 0) || !Object.is(r.hi, r.hi | 0)) c.i32x++;
        if (bitOf(lo, 31) ^ bitOf(mlo, 31) || bitOf(hi, 31) ^ bitOf(mhi, 31)) c.evXorHi++;
        const q = new Cls(lo, hi);
        if (q.invert() !== q) c.invRet++;
        bad = false;
        for (let i = 0; i < 64; i++) if (q.has(i) !== (bit64(lo, hi, i) === 0)) bad = true;
        if (bad) c.invBit++;
        if (!Object.is(q.lo, q.lo | 0) || !Object.is(q.hi, q.hi | 0)) c.i32i++;
        if (bitOf(lo, 31) === 0 || bitOf(hi, 31) === 0) c.evInvHi++;
        // count: oracle and union - countMasked
        let want = 0;
        for (let i = 0; i < 64; i++) want += bit64(lo, hi, i) ^ bit64(mlo, mhi, i);
        const a = new Cls(lo, hi), b = new Cls(mlo, mhi);
        const got = a.symmetricDifferenceSize(b);
        if (got !== want) c.cnt++;
        const viaUnion = new Cls(lo, hi).union(b).count() - new Cls(lo, hi).countMasked(b);
        if (got !== viaUnion) c.cntUnion++;
        if (want === 0) c.evZeroCnt++; else c.evMidCnt++;
        // A4: both operands' words unchanged by the count
        if (!Object.is(a.lo, a.lo | 0) || a.lo !== (lo | 0) || a.hi !== (hi | 0) || b.lo !== (mlo | 0) || b.hi !== (mhi | 0)) c.recv++;
        // A2 laws, bitwise
        const t = new Cls(lo, hi); t.xor(new Cls(mlo, mhi)).xor(new Cls(mlo, mhi));
        if (!t.equalsWords(lo, hi)) c.lawXor2++;
        const u = new Cls(lo, hi); u.invert().invert();
        if (!u.equalsWords(lo, hi)) c.lawInv2++;
        const s = new Cls(lo, hi); s.xor(s);
        if (!s.isEmpty()) c.lawSelf++;
        const w = new Cls(lo, hi);
        const wasFull = w.isFull();
        if (w.invert().isEmpty() !== wasFull) c.lawFull++;
        if (wasFull) c.evFull++;
    }
    return c;
}

class M64Or extends FastBit64 { xor(o) { return this.setWords(this.lo | o.lo, this.hi | o.hi); } }
class M64And extends FastBit64 { xor(o) { return this.setWords(this.lo & o.lo, this.hi & o.hi); } }
class M64CntOr extends FastBit64 { symmetricDifferenceSize(o) { return pc32(this.lo | o.lo) + pc32(this.hi | o.hi); } }
class M64CntAnd extends FastBit64 { symmetricDifferenceSize(o) { return pc32(this.lo & o.lo) + pc32(this.hi & o.hi); } }
class M64Shared extends FastBit64 {
    xor(o) { return this.setWords(this.lo | o.lo, this.hi | o.hi); }
    symmetricDifferenceSize(o) { const c = new M64Shared(this.lo, this.hi).xor(o); return c.count(); }
}
class M64InvNeg extends FastBit64 { invert() { return this.setWords(-this.lo, -this.hi); } }
class M64Inv7f extends FastBit64 { invert() { return this.setWords(this.lo ^ 0x7FFFFFFF, this.hi ^ 0x7FFFFFFF); } }
// a >>> 0 store as read back through the getters (the private words stay int32; the getters hand out the uint form)
class M64U32 extends FastBit64 {
    get lo() { return super.lo >>> 0; }
    get hi() { return super.hi >>> 0; }
}

describe('A1 FastBit64 oracle: 81 edge + 20,000 seeded = 20,081 pairs', () => {
    const c = checkFB64(FastBit64);
    it('pair count, coverage floors, all rows pass', () => {
        assert.equal(c.pairs, 20081);
        assert.equal(PAIRS64.length, 20081);
        assert.ok(c.evXorHi > 8000, 'xor words with bit 31 set: ' + c.evXorHi);
        assert.ok(c.evInvHi > 8000, 'invert words with bit 31 set: ' + c.evInvHi);
        assert.ok(c.evZeroCnt >= 9, 'zero-distance pairs: ' + c.evZeroCnt);
        assert.ok(c.evMidCnt > 20000, 'non-zero counts: ' + c.evMidCnt);
        assert.ok(c.evFull >= 1, 'full receivers: ' + c.evFull);
        assert.equal(c.xorBit, 0); assert.equal(c.invBit, 0);
        assert.equal(c.cnt, 0); assert.equal(c.cntUnion, 0);
        console.log('A1 FB64 pairs ' + c.pairs + ' xorHi ' + c.evXorHi + ' invHi ' + c.evInvHi + ' zero ' + c.evZeroCnt + ' nonzero ' + c.evMidCnt + ' full ' + c.evFull);
    });
    for (const [name, Cls, key] of [['m-or xor', M64Or, 'xorBit'], ['m-and xor', M64And, 'xorBit'],
        ['count with |', M64CntOr, 'cnt'], ['count with &', M64CntAnd, 'cnt'], ['shared-body', M64Shared, 'cnt'],
        ['invert as -v', M64InvNeg, 'invBit'], ['invert as v ^ 0x7FFFFFFF', M64Inv7f, 'invBit']]) {
        it('mutant ' + name + ' fails (' + key + ' > 0)', () => {
            const m = checkFB64(Cls);
            assert.ok(m[key] > 0, key + ' ' + m[key]);
            console.log('FB64 mutant ' + name + ': ' + key + ' ' + m[key]);
        });
    }
});

describe('A2 FastBit64 laws via equals / equalsWords / isEmpty / isFull', () => {
    const c = checkFB64(FastBit64);
    it('xor twice, invert twice, x.xor(x) empty, invert().isEmpty() === isFull() (before): zero failures', () => {
        assert.equal(c.lawXor2, 0); assert.equal(c.lawInv2, 0);
        assert.equal(c.lawSelf, 0); assert.equal(c.lawFull, 0);
    });
    it('both mutators return the receiver; the operand of xor is unchanged', () => {
        assert.equal(c.xorRet, 0); assert.equal(c.invRet, 0); assert.equal(c.xorOther, 0);
        const r = new FastBit64(1, 2);
        assert.strictEqual(r.xor(new FastBit64(3, 4)), r);
        assert.strictEqual(r.invert(), r);
    });
    it('invert on a full receiver gives empty (named row)', () => {
        const f = new FastBit64(-1, -1);
        assert.ok(f.isFull());
        assert.ok(f.invert().isEmpty());
    });
});

describe('A3 FastBit64 int32 rows: Object.is(v, v | 0) on lo / hi after every xor and invert', () => {
    it('engine: zero failures', () => {
        const c = checkFB64(FastBit64);
        assert.equal(c.i32x, 0); assert.equal(c.i32i, 0);
    });
    it('uint-getter control (>>> 0 as read back) fails on every row with a bit-31 word (count > 0)', () => {
        const m = checkFB64(M64U32);
        assert.ok(m.i32x > 0 && m.i32i > 0, 'i32x ' + m.i32x + ' i32i ' + m.i32i);
        // exact: the control fails on exactly the rows whose oracle result has bit 31 set (A3), as the FB32 rows do
        const c0 = checkFB64(FastBit64); assert.equal(m.i32x, c0.evXorHi); assert.equal(m.i32i, c0.evInvHi);
        // a row is clean only when both result words have bit 31 clear: oracle-side count of such xor rows is the complement
        console.log('FB64 u32 control: i32x ' + m.i32x + ' i32i ' + m.i32i + ' of ' + m.pairs);
    });
});

describe('A4 FastBit64 / FastBit1024 receiver unchanged', () => {
    it('FastBit64: lo / hi of both operands unchanged after the count, over 20,081 pairs', () => {
        assert.equal(checkFB64(FastBit64).recv, 0);
        const a = new FastBit64(2 ** 31, 0xFFFFFFFF), b = new FastBit64(-1, 5);
        a.symmetricDifferenceSize(b);
        assert.ok(Object.is(a.lo, -(2 ** 31)) && Object.is(a.hi, -1) && Object.is(b.lo, -1) && Object.is(b.hi, 5));
    });
    it('FastBit1024: size and serialize() of both operands unchanged', () => {
        const a = new FastBit1024(100), b = new FastBit1024(40);
        for (const i of [0, 3, 31, 32, 63, 99]) a.add(i);
        for (const i of [3, 4, 39]) b.add(i);
        const sa = a.serialize().slice(), sb = b.serialize().slice(), na = a.size, nb = b.size;
        a.symmetricDifferenceSize(b); b.symmetricDifferenceSize(a);
        assert.equal(a.size, na); assert.equal(b.size, nb);
        assert.deepStrictEqual(Array.from(a.serialize()), Array.from(sa));
        assert.deepStrictEqual(Array.from(b.serialize()), Array.from(sb));
    });
});

// ---------------------------------------------------------------------------------------------------------------
// A5 brand rows
// ---------------------------------------------------------------------------------------------------------------
function nonInstances64() {
    const real = new FastBit64(1, 2);
    return [
        ['{lo,hi}', { lo: 1, hi: 2 }],
        ['Proxy', new Proxy(real, {})],
        ['forgery', Object.create(FastBit64.prototype)],
        ['FastBit32', new FastBit32(3)],
        ['FastBit1024', new FastBit1024(64)],
        ['null', null],
        ['undefined', undefined],
        ['5', 5],
    ];
}
// returns { rows, bad, touched }: rows = TypeError expectations, bad = rows that did not throw a TypeError
function brandRows64(Cls) {
    let rows = 0, bad = 0, touched = 0;
    for (const [, v] of nonInstances64()) {
        for (const op of ['xor', 'symmetricDifferenceSize']) {
            const r = new Cls(0x12345678, -1);
            rows++;
            try { r[op](v); bad++; } catch (e) { if (!(e instanceof TypeError)) bad++; }
            if (!r.equalsWords(0x12345678, -1)) touched++;
        }
    }
    return { rows, bad, touched };
}
// getter-based brand forgery: reads the operand through the public lo / hi getters instead of the private names
class M64Getter extends FastBit64 {
    xor(o) { return this.setWords(this.lo ^ o.lo, this.hi ^ o.hi); }
    symmetricDifferenceSize(o) { return pc32(this.lo ^ o.lo) + pc32(this.hi ^ o.hi); }
}

describe('A5 brand: FastBit64 xor + count vs 8 non-instances (16 TypeError rows)', () => {
    it('engine: 16 rows all TypeError, receiver unchanged', () => {
        const b = brandRows64(FastBit64);
        assert.equal(b.rows, 16);
        assert.equal(b.bad, 0);
        assert.equal(b.touched, 0);
    });
    it('a subclass instance passes as operand', () => {
        class Sub extends FastBit64 {}
        const r = new FastBit64(0b1100, 0), s = new Sub(0b1010, 0);
        assert.strictEqual(r.xor(s), r);
        assert.ok(r.equalsWords(0b0110, 0));
        assert.equal(new FastBit64(0b1100, 0).symmetricDifferenceSize(s), 2);
    });
    it('getter-based brand forgery control is red (asserted count > 0)', () => {
        const b = brandRows64(M64Getter);
        assert.equal(b.rows, 16);
        assert.ok(b.bad > 0 || b.touched > 0, 'bad ' + b.bad + ' touched ' + b.touched);
        // regression pin: exact control counts (observed twice, equal to the r1 reviewer's numbers).
        assert.equal(b.bad, 8); assert.equal(b.touched, 1);
        console.log('FB64 getter-brand control: bad ' + b.bad + ' touched ' + b.touched + ' of ' + b.rows);
    });
});

const CAPS = [1, 31, 32, 33, 63, 64, 65, 500, 1023, 1024];
const DENS = [0, 10, 100, 500, 900, 1000]; // per mille: 0, .01, .1, .5, .9, 1
function fill1024(Cls, cap, density, bits) {
    const s = new Cls(cap), o = new Uint8Array(cap);
    for (let i = 0; i < cap; i++) if (bits() % 1000 < density) { s.add(i); o[i] = 1; }
    return [s, o];
}
// 600 pairs: CAPS^2 x DENS; one stream builds the left operand, an independent one the right
function check1024(Cls) {
    const c = { pairs: 0, cnt: 0, cntUnion: 0, sym: 0, self: 0, evZero: 0, evNonZero: 0, evMismatch: 0, evBigger: 0 };
    const ka = stream(0xc0ffee11), kb = stream(0x7f4a7c15);
    for (const ca of CAPS) for (const cb of CAPS) for (const d of DENS) {
        const [a, oa] = fill1024(Cls, ca, d, ka), [b, ob] = fill1024(Cls, cb, d, kb);
        c.pairs++;
        const n = Math.max(ca, cb);
        let want = 0;
        for (let i = 0; i < n; i++) want += (i < ca ? oa[i] : 0) ^ (i < cb ? ob[i] : 0);
        const got = a.symmetricDifferenceSize(b);
        if (got !== want) c.cnt++;
        if (got !== a.unionSize(b) - a.intersectionSize(b)) c.cntUnion++;
        if (b.symmetricDifferenceSize(a) !== got) c.sym++;
        if (a.symmetricDifferenceSize(a) !== 0) c.self++;
        if (want === 0) c.evZero++; else c.evNonZero++;
        if (ca !== cb) c.evMismatch++;
        if (want > 2 * 31) c.evBigger++;
    }
    return c;
}
class M1024Union extends FastBit1024 { symmetricDifferenceSize(o) { return this.unionSize(o); } }
class M1024NoTwo extends FastBit1024 { symmetricDifferenceSize(o) { return this.size + o.size - this.intersectionSize(o); } }
describe('A5 FastBit1024: brand rows (9, exact message) and 600 capacity pairs', () => {
    const rows = [
        ['{}', {}, 'object'], ['forgery', Object.create(FastBit1024.prototype), 'object'],
        ['Proxy', new Proxy(new FastBit1024(8), {}), 'object'], ['FastBit32', new FastBit32(1), 'object'],
        ['FastBit64', new FastBit64(1, 2), 'object'], ['null', null, 'null'], ['undefined', undefined, 'undefined'],
        ['5', 5, 'number'], ['function', () => 0, 'function'],
    ];
    it('9 rows: TypeError with the exact message', () => {
        assert.equal(rows.length, 9);
        for (const [name, v, ty] of rows) {
            const r = new FastBit1024(64); r.add(1);
            assert.throws(() => r.symmetricDifferenceSize(v), (e) => e instanceof TypeError &&
                e.message === 'FastBit1024: expected a FastBit1024, got ' + ty, 'row ' + name);
            assert.equal(r.size, 1);
        }
    });
    // A Proxy operand with a counting get trap: the brand check (`#brand in other`) fires no trap, so the
    // shipped body reads 0 properties before it throws. A typeof-only brand (or a body that reads `other.size`
    // first) reads >= 1. The mutant class below is the must-fail control (reads must be > 0 on it).
    it('Proxy operand: TypeError with 0 property reads (kills a typeof-only brand); mutant control reads > 0', () => {
        const probe = (Cls) => {
            let reads = 0;
            const p = new Proxy(new FastBit1024(8), { get(t, k, r) { reads++; return Reflect.get(t, k, r); } });
            const r = new Cls(8);
            let threw = null;
            try { r.symmetricDifferenceSize(p); } catch (e) { threw = e; }
            return { threw, reads };
        };
        const h = probe(FastBit1024);
        assert.ok(h.threw instanceof TypeError, 'head throws TypeError');
        assert.equal(h.reads, 0, 'head reads 0 properties of the Proxy');
        class M1024NoBrand extends FastBit1024 {
            symmetricDifferenceSize(o) { return this.size + o.size - 2 * this.intersectionSize(o); }
        }
        const m = probe(M1024NoBrand);
        console.log('FB1024 no-brand mutant: reads ' + m.reads + ', threw ' + (m.threw && m.threw.constructor.name));
        assert.ok(m.reads >= 1, 'mutant reads ' + m.reads);
    });
    it('a subclass instance passes as operand', () => {
        class Sub extends FastBit1024 {}
        const r = new FastBit1024(64), s = new Sub(64);
        r.add(1); r.add(2); s.add(2); s.add(3);
        assert.equal(r.symmetricDifferenceSize(s), 2);
    });
    it('600 pairs: == set oracle and == unionSize - intersectionSize; symmetric; self == 0', () => {
        const c = check1024(FastBit1024);
        assert.equal(c.pairs, 600);
        assert.equal(c.cnt, 0); assert.equal(c.cntUnion, 0); assert.equal(c.sym, 0); assert.equal(c.self, 0);
        // coverage floors: density 0 x 0 and 1000 x 1000 same-cap pairs give zeros; most pairs differ; 90 mismatched caps x 6
        assert.ok(c.evZero >= 10, 'zero results ' + c.evZero);
        assert.ok(c.evNonZero >= 400, 'non-zero results ' + c.evNonZero);
        assert.equal(c.evMismatch, 540); // 100 - 10 equal-capacity combos = 90, x 6 densities
        assert.ok(c.evBigger >= 100, 'wide results ' + c.evBigger);
        console.log('A5 FB1024 pairs ' + c.pairs + ' zero ' + c.evZero + ' nonzero ' + c.evNonZero + ' mismatched ' + c.evMismatch + ' wide ' + c.evBigger);
    });
    it('mutant unionSize-as-count fails (count > 0)', () => {
        const m = check1024(M1024Union);
        assert.ok(m.cnt > 0 && m.cntUnion > 0, 'cnt ' + m.cnt + ' cntUnion ' + m.cntUnion);
        console.log('FB1024 mutant unionSize-as-count: cnt ' + m.cnt + ' self ' + m.self);
    });
    it('mutant missing 2 * fails (count > 0)', () => {
        const m = check1024(M1024NoTwo);
        assert.ok(m.cnt > 0 && m.cntUnion > 0, 'cnt ' + m.cnt + ' cntUnion ' + m.cntUnion);
        console.log('FB1024 mutant missing-2*: cnt ' + m.cnt + ' self ' + m.self);
    });
});

// ---------------------------------------------------------------------------------------------------------------
// A6 parity vs bdb8562 (fails closed)
// ---------------------------------------------------------------------------------------------------------------
const BASE = 'bdb8562';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
let baseSrc = null, OLD = null, baseErr = null;
try {
    baseSrc = execFileSync('git', ['show', BASE + ':FastBit32.js'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const sha8 = createHash('sha256').update(baseSrc).digest('hex').slice(0, 8);
    if (sha8 !== '3bbc2dd4') throw new Error('base sha256/8 is ' + sha8 + ', expected 3bbc2dd4');
    OLD = await import('data:text/javascript;base64,' + Buffer.from(baseSrc).toString('base64'));
} catch (e) { baseErr = e; }
const headSrc = readFileSync(new URL('../FastBit32.js', import.meta.url), 'utf8');

const WANT7 = ['FastBit1024.symmetricDifferenceSize', 'FastBit32.invert', 'FastBit32.symmetricDifferenceSize', 'FastBit32.xor',
    'FastBit64.invert', 'FastBit64.symmetricDifferenceSize', 'FastBit64.xor'];

// Align the head lines against the base lines: head = base + inserted runs. Returns { ok, runs: [{cls, text}] }.
// A run is the head lines between two aligned stretches (a 6-line lookahead pins each re-sync).
// The VERSION stamp is the one line a /release changes (Hygiene pins it to package.json): both sides normalize it,
// and each side must hold exactly one, else the cut fails closed.
const VLINE = /^export const VERSION = '[^']*';$/gm;
function cutBlocks(head, base) {
    const hv = head.match(VLINE), bv = base.match(VLINE);
    if (!hv || hv.length !== 1 || !bv || bv.length !== 1) {
        return { ok: false, runs: [], why: 'VERSION lines: head ' + (hv ? hv.length : 0) + ', base ' + (bv ? bv.length : 0) };
    }
    const VX = 'export const VERSION = X;';
    const H = head.replace(VLINE, VX).split('\n'), B = base.replace(VLINE, VX).split('\n'), LOOK = 6;
    const runs = [];
    let i = 0, j = 0;
    while (i < B.length) {
        if (j < H.length && H[j] === B[i]) { i++; j++; continue; }
        let k = j + 1, found = -1;
        for (; k < H.length; k++) {
            let all = true;
            for (let t = 0; t < LOOK && i + t < B.length; t++) if (H[k + t] !== B[i + t]) { all = false; break; }
            if (all) { found = k; break; }
        }
        if (found < 0) return { ok: false, runs, why: 'base line ' + (i + 1) + ' not found in head' };
        let cls = '?';
        for (let n = j - 1; n >= 0; n--) { const m = /^(?:export )?class (\w+)/.exec(H[n]); if (m) { cls = m[1]; break; } }
        runs.push({ cls, text: H.slice(j, found).join('\n') });
        j = found;
    }
    if (j < H.length) return { ok: false, runs, why: 'head has trailing lines past the base' };
    return { ok: true, runs };
}
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'return', 'catch', 'function']);
function declared(runs) {
    const out = [];
    for (const r of runs) {
        const re = /^ {4}(?:static +)?([A-Za-z_$][\w$]*) *\(/gm;
        let m;
        while ((m = re.exec(r.text)) !== null) if (!KEYWORDS.has(m[1])) out.push(r.cls + '.' + m[1]);
    }
    return out.sort();
}
function fnText(d) {
    const o = [];
    if (typeof d.value === 'function') o.push('v:' + d.value.toString());
    if (d.get) o.push('g:' + d.get.toString());
    if (d.set) o.push('s:' + d.set.toString());
    return o.join('|');
}
function membersOf(M) {
    const out = new Map();
    for (const cname of Object.keys(M)) {
        const C = M[cname];
        if (typeof C !== 'function' || !/^class\b/.test(Function.prototype.toString.call(C))) continue;
        for (const [holder, tag] of [[C.prototype, 'p'], [C, 's']]) {
            for (const n of Reflect.ownKeys(holder)) {
                if (n === 'constructor' || n === 'prototype' || n === 'length' || n === 'name') continue;
                out.set(cname + '.' + tag + ':' + String(n), fnText(Object.getOwnPropertyDescriptor(holder, n)));
            }
        }
    }
    return out;
}

describe('A6 parity vs bdb8562 (git show, sha256/8 3bbc2dd4; fails closed)', () => {
    it('base is available and is the pinned build (a missing base FAILS, never skips)', () => {
        assert.equal(baseErr, null, 'base unavailable: ' + (baseErr && baseErr.message));
        assert.ok(baseSrc.length > 1000);
    });
    it('head with its 3 inserted blocks cut == base; the blocks declare exactly the 7 names', () => {
        assert.equal(baseErr, null);
        const r = cutBlocks(headSrc, baseSrc);
        assert.ok(r.ok, r.why);
        assert.equal(r.runs.length, 3, 'inserted runs: ' + r.runs.map((x) => x.cls).join(','));
        assert.deepStrictEqual(r.runs.map((x) => x.cls), ['FastBit32', 'FastBit1024', 'FastBit64']); // file order
        assert.deepStrictEqual(declared(r.runs), WANT7);
    });
    it('every base member keeps its Function#toString; ADDED is exactly the 7 names; nothing removed; exports unchanged', () => {
        assert.equal(baseErr, null);
        assert.deepStrictEqual(Object.keys(HEAD).sort(), Object.keys(OLD).sort());
        const mo = membersOf(OLD), mh = membersOf(HEAD);
        const removed = [], changed = [], added = [];
        for (const [k, v] of mo) { if (!mh.has(k)) removed.push(k); else if (mh.get(k) !== v) changed.push(k); }
        for (const k of mh.keys()) if (!mo.has(k)) added.push(k);
        assert.deepStrictEqual(removed, []);
        assert.deepStrictEqual(changed, []);
        const want = WANT7.map((s) => s.replace('.', '.p:'));
        assert.deepStrictEqual(added.sort(), want.sort());
        assert.ok(mo.size > 100, 'base members compared: ' + mo.size);
        console.log('A6 base members compared ' + mo.size + ', added ' + added.length);
    });
    it('must-fail: one byte changed in a scratch copy of the head text -> the comparison fails', () => {
        assert.equal(baseErr, null);
        // (1) a byte inside an existing body (the FastBit32 union line)
        const at = headSrc.indexOf('union(mask) {');
        assert.ok(at > 0);
        const bytes1 = headSrc.slice(0, at) + 'unioN(mask) {' + headSrc.slice(at + 'union(mask) {'.length);
        assert.equal(bytes1.length, headSrc.length);
        const r1 = cutBlocks(bytes1, baseSrc);
        assert.ok(!r1.ok || r1.runs.length !== 3 || JSON.stringify(declared(r1.runs)) !== JSON.stringify(WANT7), 'base-region byte change must break the cut');
        // (2) a byte inside an inserted block (a declared name)
        const at2 = headSrc.search(/^ {4}xor\(/m);
        assert.ok(at2 > 0);
        const bytes2 = headSrc.slice(0, at2) + '    xoR(' + headSrc.slice(at2 + '    xor('.length);
        const r2 = cutBlocks(bytes2, baseSrc);
        assert.notDeepStrictEqual(declared(r2.runs), WANT7);
        // (3) the VERSION normalization covers exactly the one stamp line: a head with that line dropped fails the cut
        const r3 = cutBlocks(headSrc.replace(/^export const VERSION = '[^']*';\n/m, ''), baseSrc);
        assert.ok(!r3.ok, 'a head without its VERSION line must fail the cut');
        // (4) the exactly-one check has its own teeth: a head with the VERSION line doubled fails on that check
        const r4 = cutBlocks(headSrc.replace(VLINE, '$&\n$&'), baseSrc);
        assert.ok(!r4.ok && /VERSION lines/.test(r4.why), 'a head with two VERSION lines must fail the cut');
    });
});
