// test/torture/controls.mjs -- the control registry. Each control is a
// deliberately broken variant that MUST make its target tier(s) fail; if a
// control passes, the gate it targets is decorative (ROADMAP section 5, T9).
// `apply(ctx)` mutates the ctx in place. `cheap` controls run in-process inside
// T9; the rest are exercised as child processes by controls-runner.mjs.

import { FB64_LANES, FB64_LANE_NAMES } from './fb64-lanes.mjs';
import { FB32_NOINLINE_LANES } from './fb32-lanes.mjs';
import { LANE_NAMES, LANE_SIGNED, parseSoakCycles } from './harness.mjs';

// F1 (burst ay G1): the wall cap controls-runner.mjs puts on each torture.mjs
// control child (FASTBIT_CONTROL_CAP_MS overrides it there). NOMINAL, from
// max(4 x slowest measured control wall, sum of the T6 grandchild caps + the
// slowest T6 wall), rounded up to a whole minute:
//   4 x 44 s (soak-stash)                                   = 176000 ms
//   FB64 + FB32 noinline children 2 x 180000 (t6-alloc FB64_NOINLINE_TIMEOUT_MS)
//   + d8Lane 3 x 60000 (fb1024D8Run once, fb64D8Run twice)  = 540000 ms
//   + 24 s (slowest T6 control wall)                        = 564000 ms
//   max(176000, 564000) = 564000 -> 600000 ms.
// Walls: one capture per control, ba479b1, node v26.8.2, Apple M4, load1 2.85,
// battery (PRELIMINARY host): foreach-closure 24 s, budget-major 23 s, bop-box
// 24 s, soak-stash 44 s, soak-retain 16 s. Hosted x86 is slower: the override
// exists for that and for the short-cap proof.
// R1 / R2 (burst az, maintainer rulings 2026-12-10): a control whose tiers
// include T7 scales with the soak volume -- controlCapMs() below gives it
// max(CONTROL_CAP_MS, SOAK_SEGMENTS x SOAK_SEG_BUDGET_MS). NOMINAL, from the
// hosted soak-stash walls (the only volumes ever run; PRELIMINARY, few runs):
//   4096 cycles  =  4 segments: 63-74 s
//   16384 cycles = 16 segments: ubuntu 320 / 339 s, macOS 380 / 386 / 424 s
// 4x segments -> 5.1-5.7x wall (superlinear), so 65536 could not fit a 30-min
// step. At 16384: 16 x 60000 = 960000 ms = 2.26x the worst wall (424 s) and
// < the soak-nightly soakcontrols step's 30 min (1800000 ms). The soak-nightly
// ceiling 16384 is set by soak-lane.mjs parseNightlyCycles for this reason.
// FASTBIT_CONTROL_CAP_MS replaces the computed cap for every control (R3).
export const CONTROL_CAP_MS = 600000;
export const SOAK_SEG_BUDGET_MS = 60000;

export function controlCapMs(tiers, segments) {
    return tiers.includes('T7') ? Math.max(CONTROL_CAP_MS, segments * SOAK_SEG_BUDGET_MS) : CONTROL_CAP_MS;
}

function oldHasAll(FB) {
    // The 1.2.0 (pre-FB-01) body: `(value & mask) === mask` compares a signed
    // int32 to an unsigned double, so any mask carrying bit 31 in unsigned form
    // never matches. S1 fixed hasAll in place on the prototype, which also
    // reaches clone()/deserialize() results. This control REINSTALLS the buggy
    // body. clone() and static deserialize() hard-code `new FastBit32(...)`
    // (FastBit32.js), returning base (fixed) instances, so both are overridden
    // to construct the subclass -- otherwise the clone/deserialize build forms
    // in T2 would stay fixed and the control would leave rows green. With the
    // overrides every build form carries the bug and it MUST fail T0, T1, T2,
    // T3, T5, T8.
    return class extends FB {
        hasAll(mask) { return (this.value & mask) === mask; }
        clone() { return new this.constructor(this.value); }
        static deserialize(value) { return new this(value); }
    };
}

function lowestNoGuard(FB) {
    // The pre-S3 XOR-31 idiom with its zero guard removed. The shipped body
    // (S3, `31 - clz32`) needs no guard; this override keeps the T0/T1 empty-word
    // rows honest: they MUST see 63 instead of -1 and fail.
    return class extends FB {
        lowest() { return Math.clz32(this.value & -this.value) ^ 31; } // no zero guard -> 63 on empty
    };
}

function nextSetNoWrap(FB) {
    // S4 nextSetBit WITHOUT the `(from - 32) >> 31` term: at from === 32 the
    // shift count wraps to 0, so nextSetBit(32) returns lowest() instead of -1
    // and the cursor `b = nextSetBit(b + 1)` restarts at the bottom (an endless
    // walk on any word with bit 31 set). T0 (cursor == forEach, nextSetBit(32))
    // and T5 (bounded cursor walk) MUST fail.
    return class extends FB {
        nextSetBit(from) {
            const w = this.value & (-1 << (from & 31));
            return 31 - Math.clz32(w & -w);
        }
    };
}

function isFullUnsigned(FB) {
    return class extends FB {
        isFull() { return this.value === 0xFFFFFFFF; } // wrong on signed -1
    };
}

function fb1024Sparse(C) {
    // The SparseBit1024 policy (RESEARCH Appendix A, 11.2): nextClearBit and
    // acquire route through the first EMPTY word, `~_active & (_active + 1)`,
    // instead of the first NOT-FULL word. Lowest-slot reuse is lost (a free slot
    // in a partly used word is skipped). T1 (fill order) and T5 MUST fail.
    return class extends C {
        nextClearBit() {
            const a = this._active;
            const s = (31 - Math.clz32(~a & (a + 1))) << 5;
            return s >= 0 && s < this._cap ? s : -1;
        }
        acquire() {
            const s = this.nextClearBit();
            if (s !== -1) this.add(s);
            return s;
        }
    };
}

function fb1024NoFull(C) {
    // One summary instead of two (RESEARCH 11.3 d): the `_full` summary is never
    // set, so nextClearBit/acquire land on word 0 even when it is full. T0 (I2
    // after every op) and T5 MUST fail.
    return class extends C {
        add(bit) { super.add(bit); this._full = 0; return this; }
        acquire() { const s = super.acquire(); this._full = 0; return s; }
    };
}

function fb1024ClearLow16(C) {
    // The reviewer's clear-low16 mutant: clear() zeroes only words 0-15 but
    // resets every summary, so bits in words 16-31 survive under _active = 0
    // (I1 broken, has() answers true for a cleared slot). T0 and T5 MUST fail.
    return class extends C {
        clear() {
            const data = this._data;
            for (let a = this._active & 0xffff; a !== 0; a &= a - 1) data[31 - Math.clz32(a & -a)] = 0;
            this._active = 0; this._full = 0; this._n = 0;
            return this;
        }
    };
}

function fb1024AcqHighword(C) {
    // The reviewer's acq-highword mutant: in a word >= 16 that is non-empty, has
    // bit 0 clear and more than one clear bit, acquire takes the SECOND-lowest
    // clear bit. Unit tests miss it; T0 (acquire === prior nextClearBit) and T5
    // (oracle) MUST fail.
    return class extends C {
        acquire() {
            const f = ~this._full;
            if (f === 0) return -1;
            const w = 31 - Math.clz32(f & -f), data = this._data, old = data[w], c = ~old;
            const c2 = c & (c - 1);
            const m = (w >= 16 && old !== 0 && (old & 1) === 0 && c2 !== 0) ? (c2 & -c2) : (c & -c);
            const s = (w << 5) + (31 - Math.clz32(m));
            if (s >= this._cap) return -1;
            const d = old | m;
            data[w] = d;
            this._n++;
            this._active |= 1 << w;
            this._full |= (Math.clz32(~d) >>> 5) << w;
            return s;
        }
    };
}

// ---- S5 Tier-2 controls (T0 + T5 must both go red) --------------------------
function selectNoSentinel(FB) {
    // The shipped select WITHOUT the `| q` sign / count term: k >= count() and
    // k < 0 return the descent's leftover position instead of -1. T0 (oracle at
    // k = -1..33, select(count()-1) === highest() on an empty word) and T5
    // (select(count()) === -1) MUST fail.
    return class extends FB {
        select(k) {
            const v = this.value, q = k | 0;
            const c2 = v - ((v >>> 1) & 0x55555555);
            const c4 = (c2 & 0x33333333) + ((c2 >>> 2) & 0x33333333);
            const c8 = (c4 + (c4 >>> 4)) & 0x0F0F0F0F;
            const c16 = (c8 + (c8 >>> 8)) & 0x00FF00FF;
            let r = q, t = c16 & 31, m = (t - r - 1) >> 31, s = m & 16; r -= m & t;
            t = (c8 >>> s) & 15; m = (t - r - 1) >> 31; s += m & 8; r -= m & t;
            t = (c4 >>> s) & 7;  m = (t - r - 1) >> 31; s += m & 4; r -= m & t;
            t = (c2 >>> s) & 3;  m = (t - r - 1) >> 31; s += m & 2; r -= m & t;
            t = (v >>> s) & 1;   m = (t - r - 1) >> 31; s += m & 1;
            return s;
        }
    };
}

function selectDescentOff(FB) {
    // The off-by-one descent: `(t - r) >> 31` (go high when t < r) instead of
    // `(t - r - 1) >> 31` (go high when t <= r), so a half holding exactly r
    // bits is entered instead of skipped. Sentinel kept. T0 (oracle, both
    // inverse laws) and T5 (select(bit) vs the oracle) MUST fail.
    return class extends FB {
        select(k) {
            const v = this.value, q = k | 0;
            const c2 = v - ((v >>> 1) & 0x55555555);
            const c4 = (c2 & 0x33333333) + ((c2 >>> 2) & 0x33333333);
            const c8 = (c4 + (c4 >>> 4)) & 0x0F0F0F0F;
            const c16 = (c8 + (c8 >>> 8)) & 0x00FF00FF;
            let r = q, t = c16 & 31, m = (t - r) >> 31, s = m & 16; r -= m & t;
            t = (c8 >>> s) & 15; m = (t - r) >> 31; s += m & 8; r -= m & t;
            t = (c4 >>> s) & 7;  m = (t - r) >> 31; s += m & 4; r -= m & t;
            t = (c2 >>> s) & 3;  m = (t - r) >> 31; s += m & 2; r -= m & t;
            t = (v >>> s) & 1;   m = (t - r) >> 31; s += m & 1;
            return s | (((((c16 + (c16 >>> 16)) & 63) + ~q) | q) >> 31);
        }
    };
}

function nextSubsetNoMask(FB) {
    // nextSubset without the `& mask`: `(sub - 1) | 0` counts down through
    // every integer, not the submasks. T0 (bounded walk: oracle, submask,
    // 2^popcount values) and T5 (oracle on a random submask) MUST fail.
    return class extends FB {
        static nextSubset(sub, mask) { return (sub - 1) | 0; }
    };
}

function nextCombNoSentinel(FB) {
    // The brief's Gosper formula without the end mask `& ((r | -r) >> 31)`: the
    // r ^ v carry out of bit 31 is lost, so the top block of k >= 3 bits maps to
    // a low block (k = 3 -> 1) instead of 0, and f(-1) = 0x3FFFFFFF. T0 (walk
    // ends at 0 after C(32, k) words; pinned f(-1), f(0xE0000000)) and T5 (top
    // block vs the oracle) MUST fail.
    return class extends FB {
        static nextCombination(v) {
            const c = v & -v, r = (v + c) | 0;
            return (((r ^ v) >>> 2) >>> (31 - Math.clz32(c))) | r;
        }
    };
}

function dedupMapper(Mapper) {
    return class extends Mapper {
        constructor(names) {
            if (Array.isArray(names)) {
                const seen = new Set();
                const dd = [];
                for (const n of names) { if (!seen.has(n)) { seen.add(n); dd.push(n); } }
                super(dd);
            } else {
                super(names);
            }
        }
    };
}

// ---- G1 (1.6.0) save / restore / brand mutants ------------------------------
// fb1024Img(C, m) returns a subclass of the library class whose saveInto,
// loadFrom, copy, clone and static deserialize (G1) and prevSetBit,
// intersectionSize, unionSize and differenceSize (G2) are line-for-line copies
// of the shipped bodies (FastBit32.js 9bf93553), each mutation behind one flag of `m`.
// L3 addRange / removeRange (FastBit32.js 929849db) are thin overrides: the
// library body runs through super, and the flag adds one wrong step after it
// (M6 sets bit hi too, M7 puts _active back). With m = {} the subclass is
// FAITHFUL: test/torture.mjs re-runs T0, T3 and T5 on it and requires all green
// (control fidelity), so a control below fails its
// tier because of its one flag, not because the copy drifted. The copies
// cannot read the private brand; the unmutated guard is the library's own,
// borrowed side-effect free through C.prototype.hasAny.call(this, other).
// clone / deserialize construct `this` class (the library's construct the base
// class), so every build form carries the mutation.
const FB1024_TA = Object.getPrototypeOf(Int32Array.prototype);
const mTaLength = Object.getOwnPropertyDescriptor(FB1024_TA, 'length').get;
const mTaTag = Object.getOwnPropertyDescriptor(FB1024_TA, Symbol.toStringTag).get;
function mShow(v) { return typeof v === 'number' ? String(v) : typeof v; }
function mBadBuf(what) { throw new TypeError('FastBit1024: ' + what + ' must be an Int32Array'); }
function mBadOffset(off) { throw new RangeError('FastBit1024: offset must be a non-negative integer that fits the image, got ' + mShow(off)); }
function mBadImage(why) { throw new RangeError('FastBit1024: bad image: ' + why); }
function mBadFit(cap) { throw new RangeError('FastBit1024: a set bit is at or above capacity ' + cap); }
function mBadOther(o) { throw new TypeError('FastBit1024: expected a FastBit1024, got ' + (o === null ? 'null' : typeof o)); }
function mBadFrom(from, cap) { throw new RangeError('FastBit1024: from must be an integer -1..' + (cap - 1) + ', got ' + mShow(from)); }
function mPop(v) {
    v = v - ((v >>> 1) & 0x55555555);
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
}

function fb1024Img(C, m) {
    // the Int32Array brand (C-4) and its mutants M3 / M11 / M14
    const brand = (x) => {
        if (m.arrayBrand && Array.isArray(x)) return true;                       // M3
        if (m.instanceofOnly) return x instanceof Int32Array;                     // M11
        if (!ArrayBuffer.isView(x) || !(x instanceof Int32Array)) return false;
        return m.noTag === true || mTaTag.call(x) === 'Int32Array';               // M14
    };
    // one length read, through the intrinsic getter; M13 reads `.length`
    const len = (x) => (m.ownLength || Array.isArray(x) ? x.length : mTaLength.call(x));
    // the set brand (C-3); M12 / M6 / equals use `instanceof` instead
    const guard = (self, other, inst) => {
        if (inst) { if (!(other instanceof C)) mBadOther(other); } else C.prototype.hasAny.call(self, other);
    };
    class Img extends C {
        saveInto(out, offset = 0) {
            if (!brand(out)) mBadBuf('out');
            if ((offset & 0x3FFFFFFF) !== offset) mBadOffset(offset);
            const L = (this._cap + 31) >>> 5;
            if (offset + 1 + L > len(out)) mBadOffset(offset);
            const d = this._data;
            out[offset] = 0x46420800 | this._cap;
            for (let w = 0; w < L; w++) out[offset + 1 + w] = d[w];
            return offset + 1 + L;
        }

        loadFrom(src, offset = 0) {
            if (!brand(src)) mBadBuf('src');
            if ((offset & 0x3FFFFFFF) !== offset) mBadOffset(offset);
            const n0 = len(src);
            if (offset >= n0) mBadOffset(offset);
            const h = src[offset];
            if ((h & -2048) !== 0x46420800) mBadImage('header');
            const icap = h & 2047;
            if (icap < 1 || icap > 1024) mBadImage('capacity');
            const L = (icap + 31) >>> 5, base = offset + 1;
            if (base + L > n0) mBadImage('length');
            const r = icap & 31;
            if (m.noTail !== true && r !== 0 && (src[base + L - 1] & (-1 << r)) !== 0) mBadImage('bit >= image capacity'); // M1
            const cap = this._cap;
            if (m.noFit !== true && icap > cap) {                                                                       // M2
                const cw = cap >>> 5, cr = cap & 31;
                if (cr !== 0 && (src[base + cw] & (-1 << cr)) !== 0) mBadFit(cap);
                for (let w = cr !== 0 ? cw + 1 : cw; w < L; w++) if (src[base + w] !== 0) mBadFit(cap);
            }
            const lim = icap < cap ? icap : cap, lw = (lim + 31) >>> 5, lm = ~(-2 << ((lim - 1) & 31));
            const d = this._data;
            let act = 0, full = 0, n = 0;
            for (let w = 0; w < 32; w++) {
                const v = w < lw ? (w === lw - 1 && m.noMask !== true ? src[base + w] & lm : src[base + w] | 0) : 0;  // C-14 mask
                d[w] = v;
                n += mPop(v);
                act |= ((Math.clz32(v) >>> 5) ^ 1) << w;
                if (m.noFull !== true) full |= (Math.clz32(~v) >>> 5) << w;                                             // M5
            }
            this._active = act;
            this._full = full;
            this._n = n;
            return base + L;
        }

        static deserialize(src, offset = 0) {
            const s = new this(1024);
            s.loadFrom(src, offset);
            const c = src[offset] & 2047, a = s._active, hw = 31 - Math.clz32(a);
            if ((m.noCapRange !== true && (c < 1 || c > 1024)) || (a !== 0 && (hw << 5) + (31 - Math.clz32(s._data[hw])) >= c)) mBadImage('header'); // R6
            if (m.noCap !== true) s._cap = c;                                                                          // r1 M8
            return s;
        }

        copy(other) {
            guard(this, other, m.copyInstanceof === true);                                                             // M12
            if (other === this) return this;
            if (m.copyEarlyN === true) this._n = other._n;                                                             // r1 M3
            const oa = other._active;
            if (m.copyNoFit !== true && oa !== 0) {                                                                    // M4
                const w = 31 - Math.clz32(oa), hi = (w << 5) + (31 - Math.clz32(other._data[w]));
                if (hi >= this._cap) mBadFit(this._cap);
            }
            const d = this._data, od = other._data;
            for (let a = this._active | oa; a !== 0; a &= a - 1) {
                const w = 31 - Math.clz32(a & -a);
                d[w] = od[w];
            }
            this._active = oa;
            this._full = other._full;
            this._n = other._n;
            return this;
        }

        clone() { return new this.constructor(this._cap).copy(this); }

        // G2: the in-word mask keeps bit `from` (`-2 <<`); M8 drops it (`-1 <<`)
        prevSetBit(from) {
            if (from !== -1 && ((from & 1023) !== from || from >= this._cap)) mBadFrom(from, this._cap);
            if (from < 0) return -1;
            const w = from >>> 5;
            const d = this._data[w] & (m.prevStrict === true ? ~(-1 << (from & 31)) : ~(-2 << (from & 31)));      // M8
            if (d !== 0) return (w << 5) + (31 - Math.clz32(d));
            const a = this._active & ~(-1 << w);
            if (a === 0) return -1;
            const w2 = 31 - Math.clz32(a);
            return (w2 << 5) + (31 - Math.clz32(this._data[w2]));
        }

        // G2: M9 popcounts od[w] alone instead of od[w] & td[w]
        intersectionSize(other) {
            guard(this, other, false);
            const od = other._data, td = this._data;
            let n = 0;
            for (let a = other._active & this._active; a !== 0; a &= a - 1) {
                const w = 31 - Math.clz32(a & -a);
                let v = m.interOtherOnly === true ? od[w] : od[w] & td[w];                                           // M9
                v = v - ((v >>> 1) & 0x55555555);
                v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
                n += Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
            }
            return n;
        }

        unionSize(other) {
            guard(this, other, false);
            return this._n + other._n - this.intersectionSize(other);
        }

        differenceSize(other) {
            guard(this, other, false);
            return this._n - this.intersectionSize(other);
        }

        // L3: M6 makes the range INCLUSIVE ([lo, hi] instead of [lo, hi)); M7
        // leaves _active stale after a removeRange that empties a word
        addRange(lo, hi) {
            const r = super.addRange(lo, hi);
            if (m.rangeInclusive === true && lo < hi && hi < this._cap) this.add(hi);                                // M6
            return r;
        }

        removeRange(lo, hi) {
            const act = this._active;
            const r = super.removeRange(lo, hi);
            if (m.removeKeepsActive === true) this._active = act;                                                     // M7
            return r;
        }
    }
    if (m.hasAllInstanceof === true) {                                                                                 // M12
        Img.prototype.hasAll = function hasAll(other) {
            guard(this, other, true);
            if ((other._active & ~this._active) !== 0) return false;
            const od = other._data, td = this._data;
            for (let a = other._active; a !== 0; a &= a - 1) { const w = 31 - Math.clz32(a & -a); if ((od[w] & ~td[w]) !== 0) return false; }
            return true;
        };
    }
    if (m.hasAnyInstanceof === true) {                                                                                 // M12 / r1 M6
        Img.prototype.hasAny = function hasAny(other) {
            guard(this, other, true);
            const od = other._data, td = this._data;
            for (let a = other._active & this._active; a !== 0; a &= a - 1) { const w = 31 - Math.clz32(a & -a); if ((od[w] & td[w]) !== 0) return true; }
            return false;
        };
    }
    if (m.equalsInstanceof === true) {
        Img.prototype.equals = function equals(other) {
            guard(this, other, true);
            if (this._n !== other._n || this._active !== other._active) return false;
            const d = this._data, od = other._data;
            for (let a = this._active; a !== 0; a &= a - 1) { const w = 31 - Math.clz32(a & -a); if (d[w] !== od[w]) return false; }
            return true;
        };
    }
    return Img;
}

export function fb1024Faithful(C) { return fb1024Img(C, {}); }

function fb1024SabCopy(C, which) {
    // Not a library mutant: a harness control for the T3 SAB row's coverage
    // floors (DESER-FIX). 'deser': deserialize reads a private slice() of a
    // SharedArrayBuffer-backed source, so the writer can never land between its
    // two header reads. 'load': loadFrom does the same, so the tail check and
    // the write pass always see one word. Every other source passes through
    // untouched (ArrayBuffer.isView first: a Proxy never reaches .buffer).
    const shared = (x) => ArrayBuffer.isView(x) && x instanceof Int32Array && x.buffer instanceof SharedArrayBuffer;
    return class extends C {
        loadFrom(src, offset = 0) { return super.loadFrom(which === 'load' && shared(src) ? src.slice() : src, offset); }
        static deserialize(src, offset = 0) { return super.deserialize(which === 'deser' && shared(src) ? src.slice() : src, offset); }
    };
}

function highestOld(FB) {
    // T6-FIX2: reinstalls the 1.6.0 highest body `31 - Math.clz32(this.value)`
    // ON ctx.FB.prototype (the orch-confirm 3/3 mechanism: a prototype patch,
    // not a subclass, so every FB the T6 lanes build carries it). A method
    // (non-constructible, like a class method), non-enumerable as in a class.
    // cheap: false -- it mutates the shared FastBit32 prototype, so it runs only
    // in its own child process (t9-controls.mjs skips every non-cheap control).
    // The T6 pre-pass poisons its clz32 slot: both unsigned composite lanes MUST
    // read 16 B/op (optimized), no SIGNED lane may fail.
    const old = { highest() { return 31 - Math.clz32(this.value); } };
    Object.defineProperty(FB.prototype, 'highest', { value: old.highest, writable: true, enumerable: false, configurable: true });
}

// B.B2 fb64-bop-box: every FastBit64 inlined lane (fb64-lanes.mjs, the control
// lane included) must fail T6 at >= 15.9 B/op with >= 3 valid windows.
const FB64_BOXED = '(?:15\\.9\\d\\d|(?:1[6-9]|[2-9]\\d|\\d{3,})\\.\\d{3}) B\\/op, valid=[3-7] \\(expected < 0\\.1, >= 3 valid\\)';
const FB64_BOP_BOX_EXPECT = new RegExp('^' + FB64_LANE_NAMES.map((n) => '(?=[\\s\\S]*T6 FB64 lane ' + n.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + ' = ' + FB64_BOXED + ')').join(''));

// ---- F1 (burst ay G1): exclusive expects for the five non-cheap controls ----
// that had none. torture.mjs control mode prints `FAIL <tier>` and then every
// fail line indented two spaces; MEASURE lines are never indented. Each expect
// is an exclusive allow-list over the indented lines, cut from captured FAIL
// blocks: every indented line must be one of the control's own forms, the
// required forms must all be there, and no indented line may carry a foreign
// failure token (a grandchild spawn error / cap kill, a throw, a green row).
// So a control can no longer read ok because a hung or crashed grandchild, a
// throw, or another lane put a line under `FAIL <tier>` (LEDGER law 3; U1, U2).
// No `m` flag: the leading `^` stays the start of the WHOLE stderr, so a
// negative lookahead always scans all of it; a line start is `(?:^|\n)`.
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const IND = '(?:^|\\n)  ';                     // start of an indented (fail) line
const EOL = '(?=\\n|$)';
const FOREIGN = /child spawn error|timed out|ETIMEDOUT|threw|THROW:|child exited|green expected-red/.source;
const NO_FOREIGN = '(?![\\s\\S]*' + IND + '[^\\n]*(?:' + FOREIGN + '))';
const failTier = (t) => '(?=[\\s\\S]*(?:^|\\n)FAIL ' + t + EOL + ')';
const onlyLines = (forms) => '(?![\\s\\S]*' + IND + '(?!(?:' + forms.join('|') + ')' + EOL + '))';
const needLine = (form) => '(?=[\\s\\S]*' + IND + '(?:' + form + ')' + EOL + ')';
function exclusiveExpect(tier, required, allowed) {
    return new RegExp('^' + failTier(tier) + NO_FOREIGN + onlyLines([...required, ...allowed]) + required.map(needLine).join(''));
}

// foreach-closure: >= 3 scavenges (rejects NaN and the clean <= 2). Captured: 50.
const FOREACH_CLOSURE_LINE = /T6 scavenge: forEach closure lane churned (?:[3-9]|[1-9]\d+) scavenges over 2e6 ops \(expected <= 2\)/.source;
// budget-major: verdict `fail`, major >= 4 = all 4 injected gc() calls seen (law 3,
// counted in events). Captured: major=4 maxMs=1.25.
const BUDGET_MAJOR_LINE = /T6 budget: checkNoGc fail \(major=(?:[4-9]|[1-9]\d+) maxMs=\d+\.\d{2}\)/.source;

// bop-box: EVERY measureBop lane must read one box per op, exactly these 28 rows
// (captured ba479b1). The 18 composite / S4 / S5 rows come from harness
// LANE_NAMES / LANE_SIGNED; BOP_BOX_ROWS holds the 10 FastBit1024 rows. A
// renamed, missing, duplicated or extra lane, or a row with an optNote suffix
// (` -- not verified-optimized ...`), turns the control BAD: fail closed.
export const BOP_BOX_ROWS = Object.freeze([
    'T6 FB1024: free slot 5 (word 0)',
    'T6 FB1024: free slot 1000 (word 31)',
    'T6 FB1024 counts+prev: free slot 5 (word 0)',
    'T6 FB1024 counts+prev: free slot 1000 (word 31)',
    'T6 FB1024 range: empty base (addRange then removeRange)',
    'T6 FB1024 range: full base (removeRange then addRange)',
    'T6 FB1024 img: lane saveInto',
    'T6 FB1024 img: lane loadFrom (-1 / bit-30 / bit-31 words)',
    'T6 FB1024 img: lane copy',
    'T6 FB1024 img: lane equals'
]);
export const BOP_BOX_PREFIXES = Object.freeze([
    ...LANE_NAMES.map((n, i) => 'T6 B/op: ' + (LANE_SIGNED[i] === 1 ? 'SIGNED' : 'unsigned') + ' lane ' + n),
    ...LANE_NAMES.map((n) => 'T6 S4: lane ' + n),
    ...LANE_NAMES.map((n) => 'T6 S5: lane ' + n),
    ...BOP_BOX_ROWS
]);
const BOP_BOXED = /(?:15\.9\d\d|(?:1[6-9]|[2-9]\d|\d{3,})\.\d{3}) B\/op, valid=[3-7] \(expected < 0\.1, >= 3 valid\)/.source;
const BOP_BOX_FORMS = BOP_BOX_PREFIXES.map((p) => reEsc(p) + ' = ' + BOP_BOXED);
const BOP_BOX_EXPECT = new RegExp(exclusiveExpect('T6', BOP_BOX_FORMS, []).source +
    BOP_BOX_PREFIXES.map((p) => '(?![\\s\\S]*' + IND + reEsc(p) + ' = [\\s\\S]*\\n  ' + reEsc(p) + ' = )').join(''));

// soak-stash / soak-retain (T7). SOAK_SEGMENTS is t7-soak.mjs's SEGMENTS: the same
// parse of the same env var (soakCycles() -> parseSoakCycles(TORTURE_SOAK_CYCLES))
// over PER_SEG = 1024; TORTURE_FAST does not touch it (captured under
// TORTURE_FAST=1: segments 0..3 = 4096 / 1024). A bad TORTURE_SOAK_CYCLES makes
// the child exit 2; here it builds an expect that never matches (fail closed).
// controls-runner.mjs reads SOAK_SEGMENTS for the T7 caps (controlCapMs).
const SOAK_CYCLES = parseSoakCycles(process.env.TORTURE_SOAK_CYCLES);
export const SOAK_SEGMENTS = SOAK_CYCLES === null ? 0 : SOAK_CYCLES / 1024;
const FIRST_N = /(?:; first \d+: [^\n]*)?/.source;
const T7_SIZE_LINE = /T7: tracker\.size\(\) = \d+ \(expected 0 after drain\)/.source;
// t7-soak :336-337: the image and FastBit64 rows read the tracker's ABSOLUTE size,
// so under soak-stash they report the stashed FastBit32 / FastBit1024 instances.
const STASH_IMG_LINE = /T7: FastBit1024 image cycle [0-4] did not drain to 0 \(live=\d+; clone \/ deserialize \/ serialize results retained\); survivors: \d+ survivors \(fb32=\d+ fb1024=\d+ img=0 fb64=0 other=0\)/.source + FIRST_N;
const STASH_FB64_LINE = /T7: FastBit64 retention cycle [0-4] did not drain to 0 \(live=\d+; clone \/ serialize \/ deserialize \/ toArray results retained\); survivors: \d+ survivors \(fb32=\d+ fb1024=\d+ img=0 fb64=0 other=0\)/.source + FIRST_N;
const STASH_HEAP_LINE = /T7: post-drain heap grew \d+KB across the soak \(expected < 1024KB\)/.source;
// segment k stashes 1024 cycles x (64 FastBit32 + 1 FastBit1024) more: live = 66560 (k + 1).
const SOAK_STASH_EXPECT = SOAK_SEGMENTS === 0 ? /(?!)/ : exclusiveExpect('T7',
    Array.from({ length: SOAK_SEGMENTS }, (_, k) => {
        const L = 66560 * (k + 1);
        return 'T7: segment ' + k + ' did not drain to 0 \\(live=' + L + '\\); survivors: ' + L + ' survivors \\(fb32=' + 65536 * (k + 1) + ' fb1024=' + 1024 * (k + 1) + ' img=0 fb64=0 other=0\\)' + FIRST_N;
    }),
    [STASH_IMG_LINE, STASH_FB64_LINE, T7_SIZE_LINE, STASH_HEAP_LINE]);
// soak-retain: the heap gate must fire (>= 1000KB) with no segment drain line, so
// it is proven to see what size() cannot; t7-soak :311-312 pins 3000 image results
// per cycle on RETAIN -> image cycle k reads live = 3000 (k + 1); the FastBit64
// rows then report those image survivors (absolute size, :336-337).
const RETAIN_FB64_LINE = /T7: FastBit64 retention cycle [0-4] did not drain to 0 \(live=\d+; clone \/ serialize \/ deserialize \/ toArray results retained\); survivors: \d+ survivors \(fb32=0 fb1024=0 img=\d+ fb64=0 other=0\)/.source + FIRST_N;
const SOAK_RETAIN_EXPECT = exclusiveExpect('T7',
    [/T7: post-drain heap grew [1-9]\d{3,}KB across the soak \(expected < 1024KB\)/.source,
        ...Array.from({ length: 5 }, (_, k) => {
            const L = 3000 * (k + 1);
            return 'T7: FastBit1024 image cycle ' + k + ' did not drain to 0 \\(live=' + L + '; clone \\/ deserialize \\/ serialize results retained\\); survivors: ' + L + ' survivors \\(fb32=0 fb1024=0 img=' + L + ' fb64=0 other=0\\)' + FIRST_N;
        })],
    [RETAIN_FB64_LINE, T7_SIZE_LINE]);

// fb64-d8-unoptimized (unit bb-g, LEDGER law 3, B24): the must-fail control of
// the T6 FastBit64 d8 lane's TurboFan verification. ctx.control.fb64D8Unoptimized
// makes t6-alloc fb64D8Lane pass ['never'] (d8-fb64.mjs %NeverOptimizeFunction)
// to BOTH d8 runs, so fb64D8Verdict must name every window of both runs not
// verified TurboFan: exactly these 6 lines, run (inlined | --no-turbo-inlining)
// x window (read | store | mutator), and no other fail line. A dropped or
// duplicated verdict call (M3b) leaves 3 lines -> BAD; so does a lane that passes
// 'never' to one run only. The status words match as any hex word (PLAN-g ADDENDUM A1):
// the 0x4001 post word was captured once per run on one host, the line prints
// only when the verdict found the window unverified, so pinned digits would add
// no own-reason evidence and could read BAD for host load (the B24 lesson).
// d8: true -- with no pointer-compressed d8 the lane SKIPs, so controls-runner
// prints a named d8 SKIP for it instead of spawning (never ok, never BAD).
const D8_HEX = '0x[0-9a-f]{1,8}';
const FB64_D8_UNOPT_FORMS = ['inlined', '--no-turbo-inlining'].flatMap((run) => ['read', 'store', 'mutator'].map((w) =>
    reEsc('T6 FB64 d8: ' + run + ' lane ' + w + ' window not verified TurboFan (status pre ') + D8_HEX + reEsc(', post ') + D8_HEX + reEsc(') -- counts not gated -- fail closed')));
// fb1024-d8-unoptimized (az-d8-2, PLAN-azd82 task 5): the same must-fail control for
// the FastBit1024 loadFrom d8 lane. ctx.control.fb1024D8Unoptimized makes t6-alloc
// fb1024D8Row pass ['never'] (d8-loadfrom.mjs %NeverOptimizeFunction on the window
// function AND FastBit1024.prototype.loadFrom), so fb1024D8Verdict must name both:
// exactly these 2 lines and no other fail line. A never mode that misses the
// method leaves 1 line -> BAD. One that misses only the window function still
// prints both (without a forced compile `loads` is not TurboFan at MARK begin), so
// only the source pin in test/Fb1024D8.test.mjs sees it. Hex words unpinned, as above.
const FB1024_D8_UNOPT_FORMS = ['window', 'method'].map((w) =>
    reEsc('T6 FB1024 img: d8 lane loadFrom ' + w + ' not verified TurboFan (status pre ') + D8_HEX + reEsc(', post ') + D8_HEX + reEsc(') -- counts not gated -- fail closed'));

// bop-unoptimized / bop-unoptimized-callee (LEDGER law 3): one inlined lane and
// every lane of both --no-turbo-inlining children must read NaN with 0 valid windows
// for the control's own reason `why` (regex source), and the unoptimized status word
// must not name turbofan (its tier text may be empty: `(status 0x1 )`). Not
// exclusive: other T6 lanes fail under these controls too.
const WITHHELD_PREFIXES = [
    'T6 B/op: unsigned lane 0xFFFFFFFF',
    ...FB64_LANES.map((l) => 'T6 FB64 noinline: ' + (l.control === true ? 'control ' : '') + 'lane ' + l.name),
    ...FB32_NOINLINE_LANES.map((l) => 'T6 FB32 noinline: ' + (l.witness ? 'witness ' : '') + 'lane ' + l.name)
];
function withheldExpect(why) {
    return new RegExp('^' + WITHHELD_PREFIXES.map((p) => '(?=[\\s\\S]*' + IND + reEsc(p) + ' = NaN B\\/op, valid=0 \\(expected [^\\n]*-- not verified-optimized: ' + why +
        ' \\(status 0x[0-9a-f]+ (?![^)\\n]*turbofan)[^)\\n]*\\)' + EOL + ')').join(''));
}

function flipOracle(oracle) {
    // one corrupted function: popcount off by one -> every T5 count check diverges
    return { ...oracle, oCount: (v) => oracle.oCount(v) + 1 };
}

export const CONTROLS = {
    'hasall-old': { tiers: ['T0', 'T1', 'T2', 'T3', 'T5', 'T8'], cheap: true, expect: /T3: ECS size-1 idx 31(?!\d)/, apply(ctx) { ctx.FB = oldHasAll(ctx.FB); } },
    'lowest-noguard': { tiers: ['T0', 'T1'], cheap: true, apply(ctx) { ctx.FB = lowestNoGuard(ctx.FB); } },
    'nextset-nowrap': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB = nextSetNoWrap(ctx.FB); } },
    'isfull-unsigned': { tiers: ['T3'], cheap: true, expect: /T3: pool not full after 32 adds \(isFull teeth\)/, apply(ctx) { ctx.FB = isFullUnsigned(ctx.FB); } },
    'fb1024-sparse': { tiers: ['T1', 'T5'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024Sparse(ctx.FB1024); } },
    'fb1024-nofull': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024NoFull(ctx.FB1024); } },
    'fb1024-clear-low16': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024ClearLow16(ctx.FB1024); } },
    'fb1024-acq-highword': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024AcqHighword(ctx.FB1024); } },
    'select-nosentinel': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB = selectNoSentinel(ctx.FB); } },
    'select-descent-off': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB = selectDescentOff(ctx.FB); } },
    'nextsubset-nomask': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB = nextSubsetNoMask(ctx.FB); } },
    'nextcomb-nosentinel': { tiers: ['T0', 'T5'], cheap: true, apply(ctx) { ctx.FB = nextCombNoSentinel(ctx.FB); } },
    'mapper-dedup': { tiers: ['T4'], cheap: true, apply(ctx) { ctx.Mapper = dedupMapper(ctx.Mapper); } },
    'oracle-flip': { tiers: ['T5'], cheap: true, apply(ctx) { ctx.oracle = flipOracle(ctx.oracle); } },
    // G1 (1.6.0) save / restore / brand, all cheap; C-14 race controls are child-process only
    'fb1024-img-notail': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img cap \d+ bit == capacity: did not throw \(want RangeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { noTail: true }); } },
    'fb1024-img-nofit': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img cap \d+ load a 1024-image with bit \d+: did not throw \(want RangeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { noFit: true }); } },
    'fb1024-img-array': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img cap \d+ Array image: did not throw \(want TypeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { arrayBrand: true }); } },
    'fb1024-copy-nofit': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img cap \d+ copy from a 1024-set with bit \d+: did not throw \(want RangeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { copyNoFit: true }); } },
    'fb1024-img-nofull': { tiers: ['T0'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { noFull: true }); } },
    'fb1024-img-instanceof': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img cap \d+ Proxy\(Int32Array\) image: /, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { instanceofOnly: true }); } },
    'fb1024-set-instanceof': { tiers: ['T3'], cheap: true, expect: /^(?=[\s\S]*T3: FB1024 img Q-8 copy\(forgery\): did not throw)(?=[\s\S]*T3: FB1024 img Q-8 hasAll\(forgery\): did not throw)(?=[\s\S]*T3: FB1024 img Q-8 hasAny\(forgery\): did not throw)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { copyInstanceof: true, hasAllInstanceof: true, hasAnyInstanceof: true }); } },
    'fb1024-img-length': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img p8 Liar subclass \(5 real words of 17\) loadFrom: did not throw \(want RangeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { ownLength: true }); } },
    'fb1024-img-notag': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img Q-10 saveInto\(Int8Array re-prototyped\): did not throw \(want TypeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { noTag: true }); } },
    'fb1024-copy-early-n': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img cap \d+ copy from a 1024-set with bit \d+: receiver changed by a rejected call/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { copyEarlyN: true }); } },
    'fb1024-hasany-instanceof': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img Q-8 hasAny\(forgery\): did not throw \(want TypeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { hasAnyInstanceof: true }); } },
    'fb1024-equals-instanceof': { tiers: ['T3'], cheap: true, expect: /T3: FB1024 img Q-8 equals\(forgery\): did not throw \(want TypeError\)/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { equalsInstanceof: true }); } },
    'fb1024-deser-nocap': { tiers: ['T0'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { noCap: true }); } },
    // G2 (1.6.0) prevSetBit / counts
    'fb1024-prev-strict': { tiers: ['T0'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { prevStrict: true }); } },
    'fb1024-inter-other-only': { tiers: ['T0'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { interOtherOnly: true }); } },
    // L3 (1.6.0) addRange / removeRange
    'fb1024-range-inclusive': { tiers: ['T5'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { rangeInclusive: true }); } },
    'fb1024-remove-keeps-active': { tiers: ['T5'], cheap: true, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { removeKeepsActive: true }); } },
    'fb1024-img-nomask': { tiers: ['T3'], cheap: false, expect: /FB1024 SAB: \d+ invariant \/ capacity break\(s\) under a concurrent writer, first: loadFrom cap \d+: I4 bit \d+ >= cap \d+/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { noMask: true }); } },
    'fb1024-deser-norange': { tiers: ['T3'], cheap: false, expect: /FB1024 SAB: \d+ invariant \/ capacity break\(s\) under a concurrent writer, first: deserialize: _cap (?:0|2047) outside 1\.\.1024/, apply(ctx) { ctx.FB1024 = fb1024Img(ctx.FB1024, { noCapRange: true }); } },
    // DESER-FIX: the SAB row's window-coverage floors. Each reads a private copy
    // of the shared source, so the writer can never land inside the race window;
    // answers stay valid, so ONLY that coverage floor can fail T3.
    'fb1024-deser-snapshot': { tiers: ['T3'], cheap: false, expect: /^(?![\s\S]*FB1024 SAB: \d+ invariant)[\s\S]*FB1024 SAB coverage: deserialize hit the header re-read window 0 times in 64 chunk\(s\) \(need >= 64\) -- fail closed/, apply(ctx) { ctx.FB1024 = fb1024SabCopy(ctx.FB1024, 'deser'); } },
    'fb1024-load-snapshot': { tiers: ['T3'], cheap: false, expect: /^(?![\s\S]*FB1024 SAB: \d+ invariant)[\s\S]*FB1024 SAB coverage: loadFrom cap 500 hit the tail-word window 0 times in 64 chunk\(s\) \(need >= 8\) -- fail closed/, apply(ctx) { ctx.FB1024 = fb1024SabCopy(ctx.FB1024, 'load'); } },
    // T9's `expect` branch: isfull-unsigned is checked against fb1024-img-notail's
    // expect, so it still fails T3 but for the wrong reason -> T9 must go red.
    't9-expect-swap': { tiers: ['T9'], cheap: false, expect: /T9: control "isfull-unsigned" failed T3 but for another reason: no fail matched \/T3: FB1024 img cap/, apply(ctx) { ctx.control.t9ExpectSwap = ['isfull-unsigned', 'fb1024-img-notail']; } },
    // F1 (burst ay G1): these three and soak-stash / soak-retain carry exclusive
    // expects (exclusiveExpect above), cut from captured FAIL blocks.
    'foreach-closure': { tiers: ['T6'], cheap: false, expect: exclusiveExpect('T6', [FOREACH_CLOSURE_LINE], []), apply(ctx) { ctx.control.foreachClosure = true; } },
    'budget-major': { tiers: ['T6'], cheap: false, expect: exclusiveExpect('T6', [BUDGET_MAJOR_LINE], []), apply(ctx) { ctx.control.budgetMajor = true; } },
    'bop-box': { tiers: ['T6'], cheap: false, expect: BOP_BOX_EXPECT, apply(ctx) { ctx.control.bopBox = true; } },
    // T6-FIX: %NeverOptimizeFunction on every measured op. measureBop must refuse
    // the lane ("op not optimized") rather than measure it -- such an op reads
    // 0 B/op here (Sparkplug op, TurboFan callees), so only the check can fail it.
    // -callee: the same on callees[0]. Both noinline children get the mode too.
    'bop-unoptimized': { tiers: ['T6'], cheap: false, expect: withheldExpect('op not optimized'), apply(ctx) { ctx.control.bopUnoptimized = true; } },
    'bop-unoptimized-callee': { tiers: ['T6'], cheap: false, expect: withheldExpect('callee [^(\\n]+ not optimized and not inlined'), apply(ctx) { ctx.control.bopUnoptimizedCallee = true; } },
    't6-highest-old': { tiers: ['T6'], cheap: false, expect: /^(?=[\s\S]*T6 B\/op: unsigned lane 0xFFFFFFFF = (?:15\.9\d\d|16\.\d{3}) B\/op, valid=[3-7] \(expected < 0\.1, >= 3 valid\)(?! --))(?=[\s\S]*T6 B\/op: unsigned lane 2\*\*31 = (?:15\.9\d\d|16\.\d{3}) B\/op, valid=[3-7] \(expected < 0\.1, >= 3 valid\)(?! --))(?![\s\S]*T6 B\/op: SIGNED lane)/, apply(ctx) { highestOld(ctx.FB); } },
    'soak-stash': { tiers: ['T7'], cheap: false, expect: SOAK_STASH_EXPECT, apply(ctx) { ctx.control.soakStash = true; } },
    'soak-retain': { tiers: ['T7'], cheap: false, expect: SOAK_RETAIN_EXPECT, apply(ctx) { ctx.control.soakRetain = true; } },
    // B-S7: pins every FastBit64 row result; must fail T7 on THAT row (the soak
    // segments and the FastBit1024 image row stay clean; the final
    // `T7: tracker.size() = 20000` line also fires). live=4000 pins cycle 0 to
    // the full 1000 x 4 tracked results.
    'fb64-soak-retain': { tiers: ['T7'], cheap: false, expect: /^(?![\s\S]*T7: segment \d+ did not drain)(?![\s\S]*T7: FastBit1024 image cycle)[\s\S]*T7: FastBit64 retention cycle 0 did not drain to 0 \(live=4000; clone \/ serialize \/ deserialize \/ toArray results retained\); survivors: 4000 survivors \(fb32=0 fb1024=0 img=0 fb64=4000 other=0\); first 8: fb64 cyc=0 k=0 clone tag=33554432 \| fb64 cyc=0 k=0 serialize tag=33554433 \| fb64 cyc=0 k=0 deserialize tag=33554434 \| fb64 cyc=0 k=0 toArray tag=33554435/, apply(ctx) { ctx.control.fb64Retain = true; } },
    // T7-FIX: run() executes the pre-fix FastBit32 churn inline (a statement copy
    // of fb32Cycle, t7-soak.mjs), under --jitless, which pins it on node 20..27
    // (controls-runner appends nodeFlags). The segment's last instance stays in
    // run()'s suspended async frame across the drain -> segment 0 reads live=1
    // and names it. Under --jitless the last segment's instance is still in the
    // frame during the image and FastBit64 rows, so their absolute size() reads
    // live=1 too: allowed, but every survivor line must count fb32 only (fb1024,
    // img, fb64, other all 0), every row live must be 1, and the FastBit64
    // coverage (tracked 4000) and needs-flag lines must not appear, and no T7
    // row may have thrown (a `row threw` line is never the frame pin).
    't7-frame-pin': { tiers: ['T7'], cheap: false, nodeFlags: ['--jitless'], expect: /^(?![\s\S]*row threw)(?![\s\S]*survivors \(fb32=\d+ fb1024=(?!0 ))(?![\s\S]*survivors \(fb32=\d+ fb1024=\d+ img=(?!0 ))(?![\s\S]*survivors \(fb32=\d+ fb1024=\d+ img=\d+ fb64=(?!0 ))(?![\s\S]*survivors \(fb32=\d+ fb1024=\d+ img=\d+ fb64=\d+ other=(?!0\)))(?![\s\S]*did not drain to 0 \(live=(?!1[;)]))(?![\s\S]*T7: FastBit64 retention cycle \d+ tracked)(?![\s\S]*T7: t7-frame-pin control needs)[\s\S]*T7: segment 0 did not drain to 0 \(live=1\); survivors: 1 survivors \(fb32=1 fb1024=0 img=0 fb64=0 other=0\); first 1: fb32 seg=0 cyc=1023 n=63 tag=65535(?!\d)/, apply(ctx) { ctx.control.t7FramePin = true; } },
    // B-S5: the FB64 poison rows without 'highest' -> the census check names it.
    'fb64-poison-row-drop': { tiers: ['T6'], cheap: false, expect: /T6 FB64 poison census: [^\n]*missing rows \[highest\], rows not in the census \[\]/, apply(ctx) { ctx.control.fb64PoisonRowDrop = 'highest'; } },
    // B-S5, re-pinned by A16: ctx.FB64 = the u32 variant (`| 0` storage -> `>>> 0`,
    // torture.mjs applyFb64Variant before T6). Its fields are Double, so the store
    // is in place and the box is on the READ: the "shipped" word-E witness takes
    // 2^31 out of the private field through the poisoned clz32 slot, one HeapNumber
    // per read, on verified code. The fixture, lowest/highest and scavenge-mix rows
    // co-occur; this row names the mutant's read box.
    'fb64-u32-storage': { tiers: ['T6'], cheap: false, expect: /T6 FB64 witness: shipped E \(bit 63 only\) highest\^lowest = (?:15\.9\d\d|(?:1[6-9]|[2-9]\d|\d{3,})\.\d{3}) B\/op, valid=[3-7] \(expected < 0\.1, >= 3 valid: an int32 word passes a poisoned slot as a Smi\)(?! -- )/, apply(ctx) { ctx.control.fb64Variant = 'u32'; } },
    // B-S3: one HeapNumber per op on every FastBit64 inlined lane.
    'fb64-bop-box': { tiers: ['T6'], cheap: false, expect: FB64_BOP_BOX_EXPECT, apply(ctx) { ctx.control.fb64BopBox = true; } },
    // bb-g: both FastBit64 d8 runs in never mode -> the 6 window-not-verified lines (FB64_D8_UNOPT_FORMS above).
    'fb64-d8-unoptimized': { tiers: ['T6'], cheap: false, d8: true, expect: exclusiveExpect('T6', FB64_D8_UNOPT_FORMS, []), apply(ctx) { ctx.control.fb64D8Unoptimized = true; } },
    // az-d8-2: the FastBit1024 loadFrom d8 run in never mode -> the window and method lines (FB1024_D8_UNOPT_FORMS above).
    'fb1024-d8-unoptimized': { tiers: ['T6'], cheap: false, d8: true, expect: exclusiveExpect('T6', FB1024_D8_UNOPT_FORMS, []), apply(ctx) { ctx.control.fb1024D8Unoptimized = true; } },
    // A4: every FastBit64 poisoning pass runs WITHOUT FB64_POISON_OPTS (t6-alloc
    // fb64Poison, the one call site): the public-mirror read witness must read
    // < 15.9 B/op on verified code and name the pass.
    'fb64-poison-opts-drop': { tiers: ['T6'], cheap: false, expect: /T6 FB64 witness: pub E \(bit 63 only\) highest\^lowest = -?\d+\.\d{3} B\/op, valid=[3-7] \(expected >= 15\.9, >= 3 valid: a public uint32 word read through a poisoned clz32 slot is one HeapNumber per read\) -- the FB64 poisoning pass did not take(?! -- )/, apply(ctx) { ctx.control.fb64PoisonOptsDrop = true; } },
    // B-S4: the --no-turbo-inlining child spawned WITHOUT the flag (t6-alloc
    // fb64NoinlineLane): the u32 control lane inlines and reads < 15.9 B/op on
    // verified code. Only that row is expected (the execArgv row co-occurs);
    // no non-control noinline lane may fail.
    'fb64-noinline-flag-drop': { tiers: ['T6'], cheap: false, expect: /^(?![\s\S]*T6 FB64 noinline: lane )[\s\S]*T6 FB64 noinline: control lane CONTROL u32\(lo\) return = -?\d+\.\d{3} B\/op, valid=[3-7] \(expected >= 15\.9, >= 3 valid: a uint32 returned through a call that is not inlined is one HeapNumber per op\) -- the run cannot see boxing(?! -- )/, apply(ctx) { ctx.control.fb64NoinlineFlagDrop = true; } },
    // 1.8.0 word ops: `>>> 0` invert stores, measured in the --no-turbo-inlining
    // children (t6-alloc fb32NoinlineLane / fb64NoinlineLane). FastBit32: the
    // child's 'invert-u32' subclass returns a uint32 >= 2^31 from serialize every
    // second op -> its invert+serialize lane reads ~8 B/op. FastBit64: the
    // 'kexport-invu32' variant (fb64-variants.mjs) stores both inverted words as
    // uint32 -> the invert+lo/hi lane reads ~16 B/op. Each must fail on THAT
    // lane's own < 0.1 row on verified code; no other noinline line of either
    // child may appear.
    'fb32-noinline-invert-u32': { tiers: ['T6'], cheap: false, expect: /^(?![\s\S]*T6 FB64 noinline: )(?![\s\S]*T6 FB32 noinline: (?!lane invert\+serialize = ))[\s\S]*T6 FB32 noinline: lane invert\+serialize = (?:7\.9\d\d|(?:[89]|[1-9]\d|\d{3,})\.\d{3}) B\/op, valid=[3-7] \(expected < 0\.1, >= 3 valid: invert stores ~value, an int32, and serialize returns it as a Smi; a `>>> 0` store would return a uint32 >= 2\^31 every second op\)(?! -- )/, apply(ctx) { ctx.control.fb32NoinlineVariant = 'invert-u32'; } },
    'fb64-noinline-invert-u32': { tiers: ['T6'], cheap: false, expect: /^(?![\s\S]*T6 FB32 noinline: )(?![\s\S]*T6 FB64 noinline: (?!lane invert\+lo\/hi = ))[\s\S]*T6 FB64 noinline: lane invert\+lo\/hi = (?:15\.9\d\d|(?:1[6-9]|[2-9]\d|\d{3,})\.\d{3}) B\/op, valid=[3-7] \(expected < 0\.1, >= 3 valid\)(?! -- )/, apply(ctx) { ctx.control.fb64NoinlineVariant = 'kexport-invu32'; } },
    // B-S1 (T3 FB64 SAB row). Both cheap: false -- fb64-sab-reread needs torture.mjs
    // applyFb64Variant (T9's sub-ctx never applies a variant), and fb64-sab-blind runs
    // the row to its 1024-chunk cap. fb64-sab-reread: ctx.FB64 = the reread variant,
    // so the SHIPPED call site stores a second read of the high word -> the shipped
    // fail-open line. fb64-sab-blind: the in-run control is the faithful copy (no
    // window), so the control never fails open -> INCONCLUSIVE at the cap, and no
    // shipped fail-open line may appear.
    'fb64-sab-reread': { tiers: ['T3'], cheap: false, expect: /T3: FB64 SAB: \d+ fail-open\(s\) by the shipped class/, apply(ctx) { ctx.control.fb64Variant = 'reread'; } },
    'fb64-sab-blind': { tiers: ['T3'], cheap: false, expect: /^(?![\s\S]*FB64 SAB: \d+ fail-open)[\s\S]*T3: FB64 SAB coverage: INCONCLUSIVE -- the faithful control failed open 0 times in 1024 chunk\(s\) of 20000 calls \(need >= 20; \d+ accepted\): the race was not shown hit -- fail closed/, apply(ctx) { ctx.control.fb64SabControl = 'faithful'; } },
    // A17, re-cut in bc: fb64-sab-flip = a writer that never stores the invalid word (ctx.control.fb64SabHold
    // = 0: 0xFF only), so the dwell witness reads exactly 0 of 200000 and 0 of 20 on every host and the row
    // must FAIL the dwell gate. With no race the reread control never fails open: like fb64-sab-blind the row
    // runs to its 1024-chunk cap, every control call is accepted and the INCONCLUSIVE line must appear too; no
    // shipped fail-open line may. Other T3 rows are not excluded. The old back-to-back writer (both values, no
    // hold) was no control: it passed the gate on 3 of 280 hosted ubuntu legs (0 of 206 macOS; 2026-11-13..
    // 12-28). A non-zero dwell is no longer exercised here: the shipped row's own gate and the pins in
    // test/FastBit64SabSkip.test.mjs guard it.
    'fb64-sab-flip': { tiers: ['T3'], cheap: false, expect: /^(?![\s\S]*FB64 SAB: \d+ fail-open)(?=[\s\S]*T3: FB64 SAB coverage: INCONCLUSIVE -- the reread control failed open 0 times in 1024 chunk\(s\) of 20000 calls \(need >= 20; 20480000 accepted\))[\s\S]*T3: FB64 SAB coverage: writer dwell -- 0 of 200000 sampled reads saw the invalid high word, 0 of 20 bursts saw both values \(need >= 20000 and >= 1\) -- fail closed/, apply(ctx) { ctx.control.fb64SabHold = 0; } }
};

export const CONTROL_NAMES = Object.keys(CONTROLS);

// bb-g: the controls that need a pointer-compressed d8 (d8: true). Without one
// (d8-probe.mjs d8Probe skip !== null) controls-runner.mjs does not spawn them:
// it prints "[control <name>] SKIP tiers=<tiers>: d8 SKIP: <reason>" and counts
// them in its success line, never as ok (law 5). soak-lane.mjs check --controls
// reads this list to hold a --d8 skip log to exactly those SKIP lines.
export const D8_CONTROL_NAMES = Object.freeze(CONTROL_NAMES.filter((n) => CONTROLS[n].d8 === true));

// F1 census (burst ay G1). A non-cheap control runs as a torture.mjs child with
// grandchildren, so it must carry a RegExp expect: nonCheapNoExpect(CONTROLS)
// must be []. The cheap controls without one are frozen here (in-process, no
// grandchild; their own group later): the live set may only shrink.
export const CHEAP_NO_EXPECT = Object.freeze([
    'lowest-noguard', 'nextset-nowrap', 'fb1024-sparse', 'fb1024-nofull', 'fb1024-clear-low16',
    'fb1024-acq-highword', 'select-nosentinel', 'select-descent-off', 'nextsubset-nomask',
    'nextcomb-nosentinel', 'mapper-dedup', 'oracle-flip', 'fb1024-img-nofull', 'fb1024-deser-nocap',
    'fb1024-prev-strict', 'fb1024-inter-other-only', 'fb1024-range-inclusive', 'fb1024-remove-keeps-active'
]);
export function nonCheapNoExpect(table) {
    return Object.keys(table).filter((n) => table[n].cheap !== true && !(table[n].expect instanceof RegExp));
}
export function cheapNoExpect(table) {
    return Object.keys(table).filter((n) => table[n].cheap === true && !(table[n].expect instanceof RegExp));
}

// az-d8 TASK 4: the fail-block lines of a BAD control's stderr -- every line
// matching /^  \S/ (torture.mjs prints each tier's fail reasons indented two
// spaces under "FAIL <tier>"), in order, capped at `max` with a final
// "(+K more)" entry when cut. The stderr tail alone hid the one foreign
// "T6 FB64 d8: ..." line that made bop-box BAD. Cold path (runner BAD branch).
// A non-string stderr or a max that is not an integer >= 0 throws.
export function failBlockLines(stderr, max = 40) {
    if (typeof stderr !== 'string') throw new TypeError('failBlockLines: stderr must be a string, got ' + typeof stderr);
    if (!Number.isInteger(max) || max < 0) throw new RangeError('failBlockLines: max must be an integer >= 0, got ' + max);
    const lines = stderr.split('\n').filter((l) => /^  \S/.test(l));
    if (lines.length <= max) return lines;
    const out = lines.slice(0, max);
    out.push('(+' + (lines.length - max) + ' more)');
    return out;
}

// did-you-mean for an unknown control name (Levenshtein, cold path).
export function suggest(name) {
    let best = null;
    let bestD = Infinity;
    for (const c of CONTROL_NAMES) {
        const d = lev(name, c);
        if (d < bestD) { bestD = d; best = c; }
    }
    return bestD <= 4 ? best : null;
}

function lev(a, b) {
    const m = a.length;
    const n = b.length;
    const row = new Array(n + 1);
    for (let j = 0; j <= n; j++) row[j] = j;
    for (let i = 1; i <= m; i++) {
        let prev = row[0];
        row[0] = i;
        for (let j = 1; j <= n; j++) {
            const tmp = row[j];
            row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
            prev = tmp;
        }
    }
    return row[n];
}
