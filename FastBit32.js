/**
 * FastBit32 -- Zero-GC, Monomorphic 32-bit Flag Manager
 * Engineered for 60fps hot-path execution, ECS masking, and object pooling.
 * * WARNING: ENGINE PRIMITIVE CAVEATS:
 * - SILENT WRAPAROUND: JS bitwise shifts implicitly apply modulo 32.
 * Calling `add(32)` evaluates as `add(0)`. `add(40)` evaluates as `add(8)`.
 * - TRUNCATION: Floats and negative numbers are silently truncated and
 * converted to 32-bit integers: `value` is int32 after any bit mutator or
 * `set`; uint32 straight from the constructor / `clone` / `fromArray` /
 * `deserialize` (FB-03); `copy` stores `other.value` as-is. Compare with
 * `equalsValue` or `>>> 0`.
 * Sanitize your inputs upstream if your domain logic requires strict bounds!
 * - BIT INDEX IDIOM: always `31 - Math.clz32(x)`, never the XOR-31 form: `31 -` maps
 * x === 0 to the -1 "none" sentinel for free, so every scan is branchless.
 * - 1.3.0 (Tier 1): nextSetBit(from) [from 0..32], prevSetBit(from) [from -1..31],
 * rank(bit) [bit 0..31], equals, equalsValue, set, copy, isSubsetOf, static
 * rangeMask(start, end) [validated, throws RangeError], BitMapper bit(name) and
 * size. Raw-index ops are permissive outside their domain (pinned until S6).
 * - 1.4.0: FastBit1024, a fixed 32 x 32 two-level bitmap (capacity 1..1024)
 * that FAILS CLOSED on every index: add/remove/toggle/has, acquire/release,
 * size, capacity, isEmpty/isFull, lowest/highest, nextClearBit, nextSetBit,
 * hasAll/hasAny, forEach, clear. No coupling to FastBit32.
 * - 1.5.0 (Tier 2): select(k) [k 0..count()-1, else -1], static
 * nextSubset(sub, mask) and static nextCombination(v) [end sentinel 0], both
 * returning a signed int32. Branchless, no validation (pinned until S6). 0 B/op
 * on Node; on a pointer-compressed engine (31-bit Smi) a static's result
 * outside [-2^30, 2^30) boxes (12 B) when returned through a non-inlined call
 * (FB-12, S7).
 */

export const VERSION = '1.8.0';

export class FastBit32 {
    constructor(initial = 0) {
        this.value = initial >>> 0;
    }

    add(bit) {
        this.value |= (1 << bit);
        return this;
    }

    remove(bit) {
        this.value &= ~(1 << bit);
        return this;
    }

    toggle(bit) {
        this.value ^= (1 << bit);
        return this;
    }

    has(bit) {
        return (this.value & (1 << bit)) !== 0;
    }

    hasAll(mask) {
        return (~this.value & mask) === 0;
    }

    hasAny(mask) {
        return (this.value & mask) !== 0;
    }

    hasNone(mask) {
        return (this.value & mask) === 0;
    }

    clear() {
        this.value = 0;
        return this;
    }

    union(mask) {
        this.value |= mask;
        return this;
    }

    difference(mask) {
        this.value &= ~mask;
        return this;
    }

    intersect(mask) {
        this.value &= mask;
        return this;
    }

    /** Flips every bit present in the mask (bitwise XOR). Stores an int32. */
    xor(mask) {
        this.value ^= mask;
        return this;
    }

    /** Flips all 32 bits (bitwise NOT). Stores an int32. */
    invert() {
        this.value = ~this.value;
        return this;
    }

    /**
     * O(1) loop-free popcount of (value XOR mask): the number of bits set in
     * exactly one of the value and the mask. The value does not change.
     */
    symmetricDifferenceSize(mask) {
        let v = this.value ^ mask;
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
    }

    // -- Advanced AAA Engine Helpers --

    /**
     * O(1) loop-free popcount (Hamming Weight).
     * Returns the number of active bits (e.g., how many flags are active).
     */
    count() {
        let v = this.value;
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
    }

    /**
     * O(1) loop-free popcount applying a mask first.
     * Useful for counting active flags within a specific subsystem.
     */
    countMasked(mask) {
        let v = this.value & mask;
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
    }

    /**
     * Instantly finds the index of the lowest active bit.
     * Incredibly useful for Object Pools (finding the first available slot).
     * Returns -1 if empty.
     */
    lowest() {
        const v = this.value;
        // Isolate lowest set bit, then Count Leading Zeros; clz32(0) = 32 -> -1
        return 31 - Math.clz32(v & -v);
    }

    /**
     * Instantly finds the index of the highest active bit.
     * Useful for determining the bounds of active arrays/spatial grids.
     * Returns -1 if empty.
     */
    highest() {
        return 31 - Math.clz32(this.value | 0);
    }

    isEmpty() {
        return this.value === 0;
    }

    clone() {
        return new FastBit32(this.value);
    }

    // -- Serialization (For ECS Save States) --

    /**
     * Exports the raw 32-bit integer for ultra-lightweight JSON/binary storage.
     */
    serialize() {
        return this.value;
    }

    /**
     * Instantiates a new FastBit32 from a serialized integer.
     */
    static deserialize(value) {
        return new FastBit32(value);
    }

    /**
     * O(k) loop-free iteration over active bits.
     * @param {Function} callback - Called with (bit)
     */
    forEach(callback) {
        let v = this.value;
        while (v !== 0) {
            const bit = 31 - Math.clz32(v & -v);
            callback(bit);
            v &= v - 1; // Clear lowest active bit
        }
        return this;
    }

    // -- v1.2.0 AAA Engine Primitives --

    /**
     * O(1) loop-free bit-scan forward for the lowest INACTIVE (0) bit.
     * Essential for Object Pools to find the first available slot WITHOUT
     * allocating a scratch FastBit32 for the inverted mask.
     * Returns -1 if all 32 bits are active.
     */
    nextClearBit() {
        const v = this.value;
        // ~v & (v + 1) isolates the lowest 0 bit; full word -> 0 -> -1
        return 31 - Math.clz32(~v & (v + 1));
    }

    /**
     * O(1) loop-free bit-scan reverse for the highest INACTIVE (0) bit.
     * Returns -1 if all 32 bits are active.
     */
    highestClearBit() {
        return 31 - Math.clz32(~this.value);
    }

    /**
     * O(1) Returns true if all 32 bits are active.
     * Uses `~this.value === 0` because JS bitwise ops yield signed int32,
     * so a fully-set value reads as -1 rather than 0xFFFFFFFF.
     */
    isFull() {
        return ~this.value === 0;
    }

    /**
     * O(1) active bit count within an inclusive range [start, end].
     * Mask is built with `>>>` to avoid the `1 << 32` wraparound trap.
     * Caller must guarantee 0 <= start <= end <= 31.
     */
    countRange(start, end) {
        const mask = (0xFFFFFFFF >>> (31 - (end - start))) << start;
        return this.countMasked(mask);
    }

    // -- v1.3.0 Tier-1 Primitives (closure-free iteration + basics) --

    /**
     * O(1) branchless cursor: index of the lowest active bit >= from, or -1.
     * Domain: from in 0..32 (32 returns -1, so `nextSetBit(b + 1)` ends the walk).
     * `(from - 32) >> 31` is 0 at from === 32 and kills the `<< 32` wraparound.
     */
    nextSetBit(from) {
        const w = this.value & (-1 << (from & 31)) & ((from - 32) >> 31);
        return 31 - Math.clz32(w & -w);
    }

    /**
     * O(1) branchless descending cursor: index of the highest active bit <= from,
     * or -1. Domain: from in -1..31 (-1 returns -1).
     */
    prevSetBit(from) {
        return 31 - Math.clz32(this.value & (-1 >>> (31 - from)) & ~(from >> 31));
    }

    /**
     * O(1) number of active bits strictly below `bit`. Domain: bit in 0..31.
     * The packed-array slot index of `bit` (HAMT-style sparse storage).
     */
    rank(bit) {
        let v = this.value & ((1 << bit) - 1);
        v = v - ((v >>> 1) & 0x55555555);
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
    }

    /**
     * Same set as `other` (signedness-agnostic: compares the bit pattern).
     */
    equals(other) {
        return (this.value ^ other.value) === 0;
    }

    /**
     * Same set as the raw word `x` (signedness-agnostic).
     */
    equalsValue(x) {
        return (this.value ^ x) === 0;
    }

    /**
     * Overwrites the word with `x | 0` (signed int32, like every mutator).
     */
    set(x) {
        this.value = x | 0;
        return this;
    }

    /**
     * Overwrites the word with `other.value`. Zero-alloc alternative to clone().
     */
    copy(other) {
        this.value = other.value;
        return this;
    }

    /**
     * True when every active bit is also in `mask` (the dual of hasAll).
     */
    isSubsetOf(mask) {
        return (this.value & ~mask) === 0;
    }

    /**
     * COLD, validated: the inclusive [start, end] mask as a signed int32 (the
     * bit pattern countRange uses). Throws RangeError unless both are integers
     * with 0 <= start <= end <= 31.
     */
    static rangeMask(start, end) {
        if (typeof start !== 'number' || typeof end !== 'number' ||
            !Number.isInteger(start) || !Number.isInteger(end) ||
            !(start >= 0) || !(end <= 31) || !(start <= end)) {
            throw new RangeError('FastBit32.rangeMask: need integers 0 <= start <= end <= 31, got ' +
                (typeof start === 'number' ? String(start) : typeof start) + ', ' +
                (typeof end === 'number' ? String(end) : typeof end));
        }
        return (0xFFFFFFFF >>> (31 - (end - start))) << start;
    }

    // -- v1.5.0 Tier-2 --

    /**
     * The k-th set bit (0-based, ascending): select(0) === lowest(),
     * select(count() - 1) === highest(). Branchless 5-step popcount descent.
     * Domain: integers 0 <= k < count(). Sentinel: -1 for every int32 outside
     * that range (negative k, k >= count(), any k on an empty word).
     * Non-int32 input is read as `k | 0` (pinned until S6): select(x) ===
     * select(x | 0). Laws: select(rank(b)) === b for a set bit b;
     * rank(select(k)) === k for 0 <= k < count().
     */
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
        return s | (((((c16 + (c16 >>> 16)) & 63) + ~q) | q) >> 31);
    }

    /**
     * The next submask of `mask` below `sub`, as a signed int32: `(sub - 1) & mask`.
     * Domain: `sub` a submask of `mask`. Walk from `mask` down: visit, then stop
     * after 0 -- exactly 2^count(mask) distinct submasks, 0 last, bit 31
     * included. nextSubset(0, mask) wraps to `mask` (it is not a sentinel).
     * Out of domain (sub not a submask) the result is still `(sub - 1) & mask`.
     */
    static nextSubset(sub, mask) { return (sub - 1) & mask; }

    /**
     * The next word with the same popcount, strictly greater as uint32
     * (Gosper's hack, no division), as a signed int32. Walk every k-of-32 set
     * from `rangeMask(0, k - 1)` while the result is non-zero: exactly C(32, k)
     * words. Sentinel: 0 after the last combination (the top k bits set);
     * f(0) === 0 and f(-1) === 0. Never -1 (that is the k = 32 combination).
     * Numbers only: a string, array or Date makes `v + c` concatenate
     * (nextCombination('3') === 31); pinned until S6.
     */
    static nextCombination(v) {
        const c = v & -v, r = (v + c) | 0;
        return ((((r ^ v) >>> 2) >>> (31 - Math.clz32(c))) | r) & ((r | -r) >> 31);
    }

    // -- Debug & Init Helpers (allocate -- NOT hot-path safe) --

    /**
     * Returns the 32-bit binary string representation (LSB on the right).
     * Forces unsigned via `>>> 0` so the sign bit prints as a leading `1`
     * instead of triggering `toString(2)`'s minus-sign formatting.
     * WARNING: Allocates a String. Debug use only.
     */
    toBinaryString(padded = true) {
        const str = (this.value >>> 0).toString(2);
        return padded ? str.padStart(32, '0') : str;
    }

    /**
     * Returns an array of active bit indexes in ascending order.
     * Inlined O(k) scan -- no closure allocation vs. delegating to forEach.
     * WARNING: Allocates an Array. Do not use in hot loop!
     */
    toArray() {
        const result = [];
        let v = this.value;
        while (v !== 0) {
            result.push(31 - Math.clz32(v & -v));
            v &= v - 1;
        }
        return result;
    }

    /**
     * Replaces the mask from an array of bit indexes. Note: this OVERWRITES
     * the current value -- it does not OR into it. Accumulates in a local and
     * writes `this.value` once for monomorphic-friendly init.
     * WARNING: Intended for initialization / deserialization, not hot paths.
     */
    fromArray(bits) {
        let v = 0;
        for (let i = 0; i < bits.length; i++) {
            v |= (1 << bits[i]);
        }
        this.value = v >>> 0;
        return this;
    }
}

// -- BitMapper: names <-> bit indices (constructor is cold; get/bit/size are hot-safe) --
export class BitMapper {
    constructor(names = []) {
        if (names.length > 32) throw new Error('BitMapper: Maximum 32 flags supported.');

        this._map = new Map();
        this._reverse = new Array(32); // O(1) array lookup

        names.forEach((name, index) => {
            this._map.set(name, index);
            this._reverse[index] = name;
        });
    }

    get(name) {
        const bit = this._map.get(name);
        if (bit === undefined) throw new Error(`BitMapper: Unknown flag "${name}"`);
        return bit;
    }

    getMask(names) {
        let mask = 0;
        for (let i = 0; i < names.length; i++) mask |= (1 << this.get(names[i]));
        return mask >>> 0;
    }

    getActiveNames(FastBit32Instance) {
        const active = [];
        for (const [name, bit] of this._map.entries()) {
            if (FastBit32Instance.has(bit)) active.push(name);
        }
        return active;
    }

    /**
     * O(1) Reverse lookup. Integer -> String.
     */
    getName(bit) {
        return this._reverse[bit];
    }

    /**
     * One-bit mask for a name: `1 << get(name)` (signed int32; bit 31 gives
     * -2147483648). Throws on an unknown name, through get().
     */
    bit(name) {
        return 1 << this.get(name);
    }

    /**
     * Number of registered names.
     */
    get size() {
        return this._map.size;
    }
}

// -- O(k) Iteration Helpers --

export function forEachArray(mask, array, callback) {
    let v = mask.value;
    while (v !== 0) {
        const bit = 31 - Math.clz32(v & -v);
        callback(array[bit], bit);
        v &= v - 1;
    }
}

export function forEachObject(mask, keys, obj, callback) {
    let v = mask.value;
    while (v !== 0) {
        const bit = 31 - Math.clz32(v & -v);
        const key = keys[bit];
        callback(obj[key], key, bit);
        v &= v - 1;
    }
}

export function forEachMapped(mask, mapper, callback) {
    let v = mask.value;
    while (v !== 0) {
        const bit = 31 - Math.clz32(v & -v);
        callback(mapper.getName(bit), bit);
        v &= v - 1;
    }
}

export function forEachMappedObject(mask, mapper, obj, callback) {
    let v = mask.value;
    while (v !== 0) {
        const bit = 31 - Math.clz32(v & -v);
        const key = mapper.getName(bit);
        callback(obj[key], key, bit);
        v &= v - 1;
    }
}

export function forEachMaskPair(maskA, maskB, callback) {
    let v = maskA.value & maskB.value;
    while (v !== 0) {
        const bit = 31 - Math.clz32(v & -v);
        callback(bit);
        v &= v - 1;
    }
}

export function forEachMaskDiff(maskA, maskB, callback) {
    let v = maskA.value & ~maskB.value;
    while (v !== 0) {
        const bit = 31 - Math.clz32(v & -v);
        callback(bit);
        v &= v - 1;
    }
}

export function forEachMaskUnion(maskA, maskB, callback) {
    let v = maskA.value | maskB.value;
    while (v !== 0) {
        const bit = 31 - Math.clz32(v & -v);
        callback(bit);
        v &= v - 1;
    }
}
// -- FastBit1024 --
// A fixed 32 x 32 two-level bitmap: 1024 bits (or fewer, `capacity` 1..1024),
// for slot pools and dense id sets. No import or runtime coupling to FastBit32.
// Unlike FastBit32 (whose hot ops trust the caller; SC-3 is open, decided in
// S6), every FastBit1024 method that takes an index FAILS CLOSED (SC-5): a bad
// index throws RangeError (a Symbol/BigInt throws TypeError on `&`) and writes
// nothing; the argument's own conversion runs once, before the throw. Every op
// is loop-free except forEach/hasAll/hasAny/clear/copy/equals/intersectionSize/
// unionSize/differenceSize (O(non-empty words)), saveInto/loadFrom (O(image
// words), and loadFrom rewrites all 32 words; the cold serialize/deserialize
// reuse them, clone reuses copy) and addRange/removeRange (O(words touched)).
//
// State lives in underscore fields (_cap, _active, _full, _n, _data): they are
// internal, and writing them voids the invariants below.
// Invariants (every mutator keeps all four, so no reader repairs anything):
//   I1  _active bit w set  iff  _data[w] !== 0    (lowest/highest/nextSetBit/forEach)
//   I2  _full   bit w set  iff  _data[w] === -1   (nextClearBit/acquire)
//   I3  _n === popcount of every _data word        (size/isFull are O(1))
//   I4  no bit >= capacity is ever stored          (mutators reject it)
// Storage is Int32Array, so every word read is a signed int32 and every bitwise
// compare is to 0 (law 8). `clz32(x) >>> 5` is 1 iff x === 0: the summary
// updates are branch-free and never leave int32.

function fb1024Show(v) {
    return typeof v === 'number' ? String(v) : typeof v;
}

function fb1024BadOther(other) {
    throw new TypeError('FastBit1024: expected a FastBit1024, got ' + (other === null ? 'null' : typeof other));
}

function fb1024BadIndex(bit, limit) {
    throw new RangeError('FastBit1024: bit index must be an integer 0..' + (limit - 1) + ', got ' + fb1024Show(bit));
}

function fb1024BadRange(lo, hi, cap) {
    throw new RangeError('FastBit1024: range must be integers 0 <= lo <= hi <= ' + cap + ', got ' + fb1024Show(lo) + ', ' + fb1024Show(hi));
}

function fb1024BadFrom(from, cap) {
    throw new RangeError('FastBit1024: from must be an integer -1..' + (cap - 1) + ', got ' + fb1024Show(from));
}

// Image format (saveInto / loadFrom): word 0 = FB1024_IMG_TAG | capacity ('FB'
// in bits 16..31, format version 1 in bits 11..15, capacity in bits 0..10), then
// ceil(capacity / 32) data words, LSB-first. FB1024_IMG_MASK selects bits 11..31.
const FB1024_IMG_TAG = 0x46420800;
const FB1024_IMG_MASK = -2048;

// The intrinsic %TypedArray%.prototype `length` and @@toStringTag getters,
// captured at module init: a subclass getter, an own `length` property or a
// getter patched after import is never called. The tag is the internal
// [[TypedArrayName]] (a re-prototyped Uint8Array reads 'Uint8Array'); both
// return without allocating. Each is wrapped /* @__PURE__ */ so a bundle that never uses FastBit1024 drops them.
const fb1024TaLength = /* @__PURE__ */ (() => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Int32Array.prototype), 'length').get)();
const fb1024TaTag = /* @__PURE__ */ (() => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Int32Array.prototype), Symbol.toStringTag).get)();

// SWAR popcount for the COLD loadFrom rebuild only. Hot bodies inline the three
// lines instead, so no int32 outside Smi range crosses a call.
function fb1024Pop(v) {
    v = v - ((v >>> 1) & 0x55555555);
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
}

function fb1024BadBuf(what) {
    throw new TypeError('FastBit1024: ' + what + ' must be an Int32Array');
}

function fb1024BadOffset(off) {
    throw new RangeError('FastBit1024: offset must be a non-negative integer that fits the image, got ' + fb1024Show(off));
}

function fb1024BadImage(why) {
    throw new RangeError('FastBit1024: bad image: ' + why);
}

function fb1024BadFit(cap) {
    throw new RangeError('FastBit1024: a set bit is at or above capacity ' + cap);
}

export class FastBit1024 {
    // Private-name brand, stamped by the base constructor (subclass instances
    // carry it). Every method that takes another set checks `#brand in other`:
    // a Proxy, an Object.create(FastBit1024.prototype) forgery or an instance
    // from a second copy of this module throws TypeError.
    #brand;

    constructor(capacity = 1024) {
        if (typeof capacity !== 'number' || (capacity & 2047) !== capacity || capacity < 1 || capacity > 1024) {
            throw new RangeError('FastBit1024: capacity must be an integer 1..1024, got ' + fb1024Show(capacity));
        }
        this._cap = capacity;
        this._active = 0;
        this._full = 0;
        this._n = 0;
        this._data = new Int32Array(32);
    }

    add(bit) {
        if ((bit & 1023) !== bit || bit >= this._cap) fb1024BadIndex(bit, this._cap);
        const w = bit >>> 5, b = bit & 31, data = this._data, old = data[w], d = old | (1 << b);
        data[w] = d;
        this._n += ((old >>> b) & 1) ^ 1;
        this._active |= 1 << w;
        this._full |= (Math.clz32(~d) >>> 5) << w;
        return this;
    }

    remove(bit) {
        if ((bit & 1023) !== bit || bit >= this._cap) fb1024BadIndex(bit, this._cap);
        const w = bit >>> 5, b = bit & 31, data = this._data, old = data[w], d = old & ~(1 << b);
        data[w] = d;
        this._n -= (old >>> b) & 1;
        this._full &= ~(1 << w);
        this._active &= ~((Math.clz32(d) >>> 5) << w);
        return this;
    }

    toggle(bit) {
        if ((bit & 1023) !== bit || bit >= this._cap) fb1024BadIndex(bit, this._cap);
        return ((this._data[bit >>> 5] >>> (bit & 31)) & 1) === 0 ? this.add(bit) : this.remove(bit);
    }

    has(bit) {
        if ((bit & 1023) !== bit || bit >= this._cap) fb1024BadIndex(bit, this._cap);
        return (this._data[bit >>> 5] & (1 << (bit & 31))) !== 0;
    }

    /**
     * O(1) pool take: the LOWEST free slot, now held; -1 when full. The scan is
     * written out in this body (one word read reused for the write) instead of
     * a call to nextClearBit() with the same zero test.
     */
    acquire() {
        const f = ~this._full;
        if (f === 0) return -1;
        const w = 31 - Math.clz32(f & -f), data = this._data, old = data[w], c = ~old, m = c & -c;
        const s = (w << 5) + (31 - Math.clz32(m));
        if (s >= this._cap) return -1;
        const d = old | m;
        data[w] = d;
        this._n++;
        this._active |= 1 << w;
        this._full |= (Math.clz32(~d) >>> 5) << w;
        return s;
    }

    /** O(1) pool give-back. Throws RangeError on a bad index AND on a slot that is not held. */
    release(slot) {
        if ((slot & 1023) !== slot || slot >= this._cap) fb1024BadIndex(slot, this._cap);
        const w = slot >>> 5, m = 1 << (slot & 31), data = this._data, old = data[w];
        if ((old & m) === 0) throw new RangeError('FastBit1024: release of a free slot ' + slot);
        const d = old & ~m;
        data[w] = d;
        this._n--;
        this._full &= ~(1 << w);
        this._active &= ~((Math.clz32(d) >>> 5) << w);
        return this;
    }

    get size() { return this._n; }

    get capacity() { return this._cap; }

    isEmpty() { return this._active === 0; }

    isFull() { return this._n === this._cap; }

    lowest() {
        const a = this._active;
        if (a === 0) return -1;
        const w = 31 - Math.clz32(a & -a), d = this._data[w];
        return (w << 5) + (31 - Math.clz32(d & -d));
    }

    highest() {
        const a = this._active;
        if (a === 0) return -1;
        const w = 31 - Math.clz32(a), d = this._data[w];
        return (w << 5) + (31 - Math.clz32(d));
    }

    /** Lowest clear bit below capacity, or -1. I4: "lowest clear >= capacity" means none. */
    nextClearBit() {
        const f = ~this._full;
        if (f === 0) return -1;
        const w = 31 - Math.clz32(f & -f), c = ~this._data[w];
        const s = (w << 5) + (31 - Math.clz32(c & -c));
        return s < this._cap ? s : -1;
    }

    /**
     * Lowest set bit >= from, or -1. Domain: from in 0..capacity (capacity
     * returns -1, so `nextSetBit(b + 1)` ends the walk); anything else throws.
     * `(w - 32) >> 31` zeroes the word mask at w = 32 (from = 1024).
     */
    nextSetBit(from) {
        if ((from & 2047) !== from || from > this._cap) fb1024BadIndex(from, this._cap + 1);
        const w = from >>> 5;
        const d = w < 32 ? this._data[w] & (-1 << (from & 31)) : 0;
        if (d !== 0) return (w << 5) + (31 - Math.clz32(d & -d));
        const a = this._active & (-2 << w) & ((w - 32) >> 31);
        if (a === 0) return -1;
        const w2 = 31 - Math.clz32(a & -a), d2 = this._data[w2];
        return (w2 << 5) + (31 - Math.clz32(d2 & -d2));
    }

    /**
     * Highest set bit <= from (inclusive), or -1. Domain: from in -1..capacity-1
     * (-1 returns -1, so `prevSetBit(b - 1)` ends a reverse walk); anything else
     * throws. Loop-free: the mirror of nextSetBit and of the 32-bit prevSetBit.
     */
    prevSetBit(from) {
        if (from !== -1 && ((from & 1023) !== from || from >= this._cap)) fb1024BadFrom(from, this._cap);
        if (from < 0) return -1;
        const w = from >>> 5;
        const d = this._data[w] & ~(-2 << (from & 31));
        if (d !== 0) return (w << 5) + (31 - Math.clz32(d));
        const a = this._active & ~(-1 << w);
        if (a === 0) return -1;
        const w2 = 31 - Math.clz32(a);
        return (w2 << 5) + (31 - Math.clz32(this._data[w2]));
    }

    /**
     * Every bit of `other` (a FastBit1024) is set here. O(non-empty words of
     * other). Capacities may differ: words above a capacity are always 0.
     * Anything that is not a FastBit1024 throws TypeError.
     */
    hasAll(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        if ((other._active & ~this._active) !== 0) return false;
        const od = other._data, td = this._data;
        for (let a = other._active; a !== 0; a &= a - 1) {
            const w = 31 - Math.clz32(a & -a);
            if ((od[w] & ~td[w]) !== 0) return false;
        }
        return true;
    }

    /** Some bit of `other` (a FastBit1024) is set here. Capacities may differ. */
    hasAny(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        const od = other._data, td = this._data;
        for (let a = other._active & this._active; a !== 0; a &= a - 1) {
            const w = 31 - Math.clz32(a & -a);
            if ((od[w] & td[w]) !== 0) return true;
        }
        return false;
    }

    /**
     * Same set bits as `other` (a FastBit1024). Capacities may differ: a 500-set
     * and a 1024-set holding {3} are equal. O(non-empty words); early-out on the
     * size and the word summary. Neither set changes.
     */
    equals(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        if (this._n !== other._n || this._active !== other._active) return false;
        const d = this._data, od = other._data;
        for (let a = this._active; a !== 0; a &= a - 1) {
            const w = 31 - Math.clz32(a & -a);
            if (d[w] !== od[w]) return false;
        }
        return true;
    }

    /**
     * Number of bits set both here and in `other` (a FastBit1024). Capacities
     * may differ; the answer is exact. O(non-empty words of both); the SWAR
     * popcount is inlined. Neither set changes. Anything that is not a
     * FastBit1024 throws TypeError.
     */
    intersectionSize(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        const od = other._data, td = this._data;
        let n = 0;
        for (let a = other._active & this._active; a !== 0; a &= a - 1) {
            const w = 31 - Math.clz32(a & -a);
            let v = od[w] & td[w];
            v = v - ((v >>> 1) & 0x55555555);
            v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
            n += Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
        }
        return n;
    }

    /** Number of bits set here or in `other` (a FastBit1024). Capacities may differ; exact. Neither set changes. */
    unionSize(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        return this._n + other._n - this.intersectionSize(other);
    }

    /** Number of bits set here and not in `other` (a FastBit1024). Capacities may differ; exact. Neither set changes. */
    differenceSize(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        return this._n - this.intersectionSize(other);
    }

    /** Number of bits set in exactly one of this and `other` (a FastBit1024). Capacities may differ; exact. Neither set changes. */
    symmetricDifferenceSize(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        return this._n + other._n - 2 * this.intersectionSize(other);
    }

    /**
     * O(k + non-empty words), ascending. Hoist the callback: a capturing closure
     * allocates. Each word is read once, as a snapshot: a callback that removes
     * a later bit of the same word is still called for it. To mutate during the
     * walk, use the nextSetBit cursor.
     */
    forEach(callback) {
        const data = this._data;
        for (let a = this._active; a !== 0; a &= a - 1) {
            const w = 31 - Math.clz32(a & -a), base = w << 5;
            for (let d = data[w]; d !== 0; d &= d - 1) callback(base + (31 - Math.clz32(d & -d)));
        }
        return this;
    }

    /** O(non-empty words), not a 32-word fill. */
    clear() {
        const data = this._data;
        for (let a = this._active; a !== 0; a &= a - 1) data[31 - Math.clz32(a & -a)] = 0;
        this._active = 0;
        this._full = 0;
        this._n = 0;
        return this;
    }

    /** Set every bit in half-open [lo, hi), 0 <= lo <= hi <= capacity; RangeError before any write; returns this. O(words touched). */
    addRange(lo, hi) {
        const cap = this._cap;
        if ((lo & 2047) !== lo || (hi & 2047) !== hi || hi > cap || lo > hi) fb1024BadRange(lo, hi, cap);
        if (lo === hi) return this;
        const last = hi - 1, w0 = lo >>> 5, w1 = last >>> 5, data = this._data;
        let n = this._n, act = this._active, full = this._full;
        for (let w = w0; w <= w1; w++) {
            const m = (w === w0 ? -1 << (lo & 31) : -1) & (w === w1 ? ~(-2 << (last & 31)) : -1);
            const old = data[w], d = old | m;
            data[w] = d;
            let v = m & ~old;
            v = v - ((v >>> 1) & 0x55555555);
            v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
            n += Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
            act |= 1 << w;
            full |= (Math.clz32(~d) >>> 5) << w;
        }
        this._n = n; this._active = act; this._full = full;
        return this;
    }

    /** Clear every bit in half-open [lo, hi), 0 <= lo <= hi <= capacity; RangeError before any write; returns this. O(words touched). */
    removeRange(lo, hi) {
        const cap = this._cap;
        if ((lo & 2047) !== lo || (hi & 2047) !== hi || hi > cap || lo > hi) fb1024BadRange(lo, hi, cap);
        if (lo === hi) return this;
        const last = hi - 1, w0 = lo >>> 5, w1 = last >>> 5, data = this._data;
        let n = this._n, act = this._active, full = this._full;
        for (let w = w0; w <= w1; w++) {
            const m = (w === w0 ? -1 << (lo & 31) : -1) & (w === w1 ? ~(-2 << (last & 31)) : -1);
            const old = data[w], d = old & ~m;
            data[w] = d;
            let v = old & m;
            v = v - ((v >>> 1) & 0x55555555);
            v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
            n -= Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
            full &= ~(1 << w);
            act &= ~((Math.clz32(d) >>> 5) << w);
        }
        this._n = n; this._active = act; this._full = full;
        return this;
    }

    /**
     * Overwrite this set with `other`'s bits (a FastBit1024; words and summaries
     * copied, no rebuild). O(non-empty words of both). A differing capacity is
     * accepted when every set bit of `other` is below this capacity; otherwise
     * RangeError and nothing is written.
     */
    copy(other) {
        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);
        if (other === this) return this;
        const oa = other._active;
        if (oa !== 0) {
            const w = 31 - Math.clz32(oa), hi = (w << 5) + (31 - Math.clz32(other._data[w]));
            if (hi >= this._cap) fb1024BadFit(this._cap);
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

    /** COLD, allocating: a new FastBit1024, same capacity, same bits. */
    clone() {
        return new FastBit1024(this._cap).copy(this);
    }

    /** Words in this set's image: 1 header word + ceil(capacity / 32) data words (2..33). */
    get imageLength() { return 1 + ((this._cap + 31) >>> 5); }

    /**
     * Save the image at out[offset .. offset + imageLength); returns
     * offset + imageLength, so saves chain through one arena. `out` must be a
     * genuine Int32Array or a subclass (internal tag checked; its length is read
     * once, through the intrinsic getter). Throws before writing anything.
     */
    saveInto(out, offset = 0) {
        if (!(#brand in this)) fb1024BadOther(this);
        if (!ArrayBuffer.isView(out) || !(out instanceof Int32Array) || fb1024TaTag.call(out) !== 'Int32Array') fb1024BadBuf('out');
        if ((offset & 0x3FFFFFFF) !== offset) fb1024BadOffset(offset);
        const L = (this._cap + 31) >>> 5;
        if (offset + 1 + L > fb1024TaLength.call(out)) fb1024BadOffset(offset);
        const d = this._data;
        out[offset] = FB1024_IMG_TAG | this._cap;
        for (let w = 0; w < L; w++) out[offset + 1 + w] = d[w];
        return offset + 1 + L;
    }

    /**
     * Restore from the image at src[offset..]; returns the offset just past it.
     * Validates the WHOLE image first (tag and version, capacity 1..1024, length,
     * no bit at or above the image capacity, every set bit below THIS capacity),
     * then writes all 32 words and rebuilds _active / _full / _n from them (a
     * stored count is never trusted). Any failure throws with this set unchanged.
     * Under a concurrent writer on a shared buffer the invariants still hold and
     * the result is an unspecified (torn) image; no bit at or above the capacity
     * is ever stored.
     */
    loadFrom(src, offset = 0) {
        if (!ArrayBuffer.isView(src) || !(src instanceof Int32Array) || fb1024TaTag.call(src) !== 'Int32Array') fb1024BadBuf('src');
        if ((offset & 0x3FFFFFFF) !== offset) fb1024BadOffset(offset);
        const len = fb1024TaLength.call(src);
        if (offset >= len) fb1024BadOffset(offset);
        const h = src[offset];
        if ((h & FB1024_IMG_MASK) !== FB1024_IMG_TAG) fb1024BadImage('header');
        const icap = h & 2047;
        if (icap < 1 || icap > 1024) fb1024BadImage('capacity');
        const L = (icap + 31) >>> 5, base = offset + 1;
        if (base + L > len) fb1024BadImage('length');
        const r = icap & 31;
        if (r !== 0 && (src[base + L - 1] & (-1 << r)) !== 0) fb1024BadImage('bit >= image capacity');
        const cap = this._cap;
        if (icap > cap) {
            const cw = cap >>> 5, cr = cap & 31;
            if (cr !== 0 && (src[base + cw] & (-1 << cr)) !== 0) fb1024BadFit(cap);
            for (let w = cr !== 0 ? cw + 1 : cw; w < L; w++) if (src[base + w] !== 0) fb1024BadFit(cap);
        }
        const lim = icap < cap ? icap : cap, lw = (lim + 31) >>> 5, lm = ~(-2 << ((lim - 1) & 31));
        const d = this._data;
        let act = 0, full = 0, n = 0;
        for (let w = 0; w < 32; w++) {
            const v = w < lw ? (w === lw - 1 ? src[base + w] & lm : src[base + w] | 0) : 0;
            d[w] = v;
            n += fb1024Pop(v);
            act |= ((Math.clz32(v) >>> 5) ^ 1) << w;
            full |= (Math.clz32(~v) >>> 5) << w;
        }
        this._active = act;
        this._full = full;
        this._n = n;
        return base + L;
    }

    /** COLD, allocating: a fresh image of exactly imageLength words. */
    serialize() {
        const out = new Int32Array(this.imageLength);
        this.saveInto(out, 0);
        return out;
    }

    /**
     * COLD, allocating: a new FastBit1024 whose capacity is the image's. Throws as
     * loadFrom. Under a concurrent writer on a shared buffer the header is
     * re-checked against the loaded bits: the result is an unspecified (torn)
     * image, never a bit at or above its capacity.
     */
    static deserialize(src, offset = 0) {
        const s = new FastBit1024(1024);
        s.loadFrom(src, offset);
        const c = src[offset] & 2047, a = s._active, hw = 31 - Math.clz32(a);
        if (c < 1 || c > 1024 || (a !== 0 && (hw << 5) + (31 - Math.clz32(s._data[hw])) >= c)) fb1024BadImage('header');
        s._cap = c;
        return s;
    }
}
// -- FastBit64 --
// 64 flags in one flat object: two signed int32 words in private fields, bits
// 0..31 in #lo and 32..63 in #hi (SC-4), every body on the shared single-word
// kernels below. No import or runtime coupling to FastBit32; it reuses
// FastBit1024's image tag and its intrinsic TypedArray getter captures read-only.
// Every method that takes an index FAILS CLOSED (Q-3): a bad index throws
// RangeError (a Symbol/BigInt throws TypeError on `&`) and writes nothing. A word
// (constructor, setWords, equalsWords) is a number that is an int32 or a uint32,
// stored `| 0`; anything else throws RangeError and is never converted (Q-4).
// A cross-set method reads `other.#lo` before any write: anything that is not a
// FastBit64 (a Proxy, a forgery, a second module copy) throws V8's TypeError
// (Q-2 / Q-5); subclass instances pass. Every op is loop-free except forEach /
// toArray / fromArray (O(k)) and loadFrom (O(image words)).
// Zero-box rule (1.6.1 lesson): every stored field is an int32 by construction,
// and every Math.clz32 / Math.imul argument is an int32 field or the direct
// result of & | ^ ~ << >>, never >>>, +, - or a uint32. A `>>> 0` value is
// produced only in toBinaryString (isWord / fromArray use it only inside a compare).

// Single-word kernels: private, called by every FastBit64 body. popcnt32 is
// FastBit32#count's body and select32 is FastBit32#select's body with the word
// as a parameter (a test pins them to FastBit32's shipped bodies).
// fb64-kernels:begin
// lowest set bit of x, 0..31; 32 when x === 0
function ctz32(x) { return 32 - Math.clz32(~x & (x - 1)); }
// popcount, 0..32
function popcnt32(v) {
    v = v - ((v >>> 1) & 0x55555555);
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;
}
// the k-th set bit of v (0-based), -1 when k is outside 0..popcnt32(v)-1
function select32(v, k) {
    const q = k | 0;
    const c2 = v - ((v >>> 1) & 0x55555555);
    const c4 = (c2 & 0x33333333) + ((c2 >>> 2) & 0x33333333);
    const c8 = (c4 + (c4 >>> 4)) & 0x0F0F0F0F;
    const c16 = (c8 + (c8 >>> 8)) & 0x00FF00FF;
    let r = q, t = c16 & 31, m = (t - r - 1) >> 31, s = m & 16; r -= m & t;
    t = (c8 >>> s) & 15; m = (t - r - 1) >> 31; s += m & 8; r -= m & t;
    t = (c4 >>> s) & 7;  m = (t - r - 1) >> 31; s += m & 4; r -= m & t;
    t = (c2 >>> s) & 3;  m = (t - r - 1) >> 31; s += m & 2; r -= m & t;
    t = (v >>> s) & 1;   m = (t - r - 1) >> 31; s += m & 1;
    return s | (((((c16 + (c16 >>> 16)) & 63) + ~q) | q) >> 31);
}
// bits [0, n) of one word, n 0..32 (n = 32 gives -1, never the `1 << 32` trap);
// an int32 mask used only inside the range bodies
function upTo(n) { return ((1 << n) - 1) | -(n >>> 5); }
// fb64-kernels:end

// Cold throw helpers: every message starts 'FastBit64: '.
function fb64BadIndex(bit, limit) {
    throw new RangeError('FastBit64: bit index must be an integer 0..' + (limit - 1) + ', got ' + fb1024Show(bit));
}

function fb64BadFrom(from) {
    throw new RangeError('FastBit64: from must be an integer -1..63, got ' + fb1024Show(from));
}

function fb64BadWord(word) {
    throw new RangeError('FastBit64: a word must be an integer in [-2^31, 2^32), got ' + fb1024Show(word));
}

function fb64BadRange(lo, hi) {
    throw new RangeError('FastBit64: range must be integers 0 <= lo <= hi <= 64, got ' + fb1024Show(lo) + ', ' + fb1024Show(hi));
}

function fb64BadBuf(what) {
    throw new TypeError('FastBit64: ' + what + ' must be an Int32Array');
}

function fb64BadOffset(off) {
    throw new RangeError('FastBit64: offset must be a non-negative integer that fits the image, got ' + fb1024Show(off));
}

function fb64BadImage(why) {
    throw new RangeError('FastBit64: bad image: ' + why);
}

function fb64BadArray(bits) {
    throw new TypeError('FastBit64: fromArray expects an Array or a TypedArray, got ' + (bits === null ? 'null' : typeof bits));
}

// A word is a number that is an int32 or a uint32 (both forms of the same 32
// bits); a non-number is never converted (no valueOf call).
function isWord(x) {
    return typeof x === 'number' && ((x | 0) === x || (x >>> 0) === x);
}

export class FastBit64 {
    // The only state: two int32 words. `other.#lo` is the brand.
    // `= 0`, not bare: with 31-bit Smis a bare field is Tagged and boxes each out-of-Smi store; a Smi-first field is Double, stored in place.
    #lo = 0; #hi = 0;

    /** lo, hi: each an int32 or a uint32 number (default 0), stored `| 0`; else RangeError. */
    constructor(lo = 0, hi = 0) {
        if (!isWord(lo)) fb64BadWord(lo);
        if (!isWord(hi)) fb64BadWord(hi);
        this.#lo = lo | 0;
        this.#hi = hi | 0;
    }

    /** Bits 0..31 as a signed int32 (bit 31 set -> negative). Read-only. */
    get lo() { return this.#lo; }
    /** Bits 32..63 as a signed int32 (bit 63 set -> negative). Read-only. */
    get hi() { return this.#hi; }

    // -- one index, 0..63 --

    add(bit) {
        if ((bit & 63) !== bit) fb64BadIndex(bit, 64);
        if (bit < 32) this.#lo |= 1 << bit; else this.#hi |= 1 << bit;
        return this;
    }

    remove(bit) {
        if ((bit & 63) !== bit) fb64BadIndex(bit, 64);
        if (bit < 32) this.#lo &= ~(1 << bit); else this.#hi &= ~(1 << bit);
        return this;
    }

    toggle(bit) {
        if ((bit & 63) !== bit) fb64BadIndex(bit, 64);
        if (bit < 32) this.#lo ^= 1 << bit; else this.#hi ^= 1 << bit;
        return this;
    }

    has(bit) {
        if ((bit & 63) !== bit) fb64BadIndex(bit, 64);
        return ((bit < 32 ? this.#lo : this.#hi) & (1 << bit)) !== 0;
    }

    // -- another FastBit64 (other.#lo throws TypeError before any write) --

    hasAll(other) { return ((~this.#lo & other.#lo) | (~this.#hi & other.#hi)) === 0; }

    hasAny(other) { return ((this.#lo & other.#lo) | (this.#hi & other.#hi)) !== 0; }

    hasNone(other) { return ((this.#lo & other.#lo) | (this.#hi & other.#hi)) === 0; }

    isSubsetOf(other) { return ((this.#lo & ~other.#lo) | (this.#hi & ~other.#hi)) === 0; }

    equals(other) { return ((this.#lo ^ other.#lo) | (this.#hi ^ other.#hi)) === 0; }

    union(other) { this.#lo |= other.#lo; this.#hi |= other.#hi; return this; }

    difference(other) { this.#lo &= ~other.#lo; this.#hi &= ~other.#hi; return this; }

    intersect(other) { this.#lo &= other.#lo; this.#hi &= other.#hi; return this; }

    /** Flips every bit set in `other` (bitwise XOR, both words). */
    xor(other) { this.#lo ^= other.#lo; this.#hi ^= other.#hi; return this; }

    /** Flips all 64 bits. */
    invert() { this.#lo = ~this.#lo; this.#hi = ~this.#hi; return this; }

    /** Popcount of this ^ other: bits set in exactly one of the two sets. */
    symmetricDifferenceSize(other) { return popcnt32(this.#lo ^ other.#lo) + popcnt32(this.#hi ^ other.#hi); }

    copy(other) { const l = other.#lo, h = other.#hi; this.#lo = l; this.#hi = h; return this; }

    /** Popcount of this & other. */
    countMasked(other) { return popcnt32(this.#lo & other.#lo) + popcnt32(this.#hi & other.#hi); }

    // -- raw words (each checked on its own, lo before hi) --

    setWords(lo, hi) {
        if (!isWord(lo)) fb64BadWord(lo);
        if (!isWord(hi)) fb64BadWord(hi);
        this.#lo = lo | 0;
        this.#hi = hi | 0;
        return this;
    }

    equalsWords(lo, hi) {
        if (!isWord(lo)) fb64BadWord(lo);
        if (!isWord(hi)) fb64BadWord(hi);
        return ((this.#lo ^ lo) | (this.#hi ^ hi)) === 0;
    }

    // -- whole set --

    /** 0..64 */
    count() { return popcnt32(this.#lo) + popcnt32(this.#hi); }

    isEmpty() { return (this.#lo | this.#hi) === 0; }

    isFull() { return ~(this.#lo & this.#hi) === 0; }

    clear() { this.#lo = 0; this.#hi = 0; return this; }

    /** Lowest set bit, -1 when empty. */
    lowest() {
        const c = ctz32(this.#lo), t = c + (ctz32(this.#hi) & -(c >>> 5));
        return t | ~((t - 64) >> 31);
    }

    /** Highest set bit, -1 when empty. */
    highest() {
        const c = Math.clz32(this.#hi);
        return 63 - (c + (Math.clz32(this.#lo) & -(c >>> 5)));
    }

    /** Lowest clear bit, -1 when full. */
    nextClearBit() {
        const c = ctz32(~this.#lo), t = c + (ctz32(~this.#hi) & -(c >>> 5));
        return t | ~((t - 64) >> 31);
    }

    /** Highest clear bit, -1 when full. */
    highestClearBit() {
        const c = Math.clz32(~this.#hi);
        return 63 - (c + (Math.clz32(~this.#lo) & -(c >>> 5)));
    }

    // -- cursors --

    /** Lowest set bit >= from, or -1. from 0..64 (64 returns -1). */
    nextSetBit(from) {
        if ((from & 127) !== from || from > 64) fb64BadIndex(from, 65);
        const s = (from - 32) >> 31, sh = -1 << from;
        const l = this.#lo & sh & s, h = this.#hi & (s | (sh & ((from - 64) >> 31)));
        const c = ctz32(l), t = c + (ctz32(h) & -(c >>> 5));
        return t | ~((t - 64) >> 31);
    }

    /** Highest set bit <= from (inclusive), or -1. from -1..63 (-1 returns -1). */
    prevSetBit(from) {
        if (from !== -1 && (from & 63) !== from) fb64BadFrom(from);
        const inner = ~(-2 << from), h = (31 - from) >> 31;
        const l = this.#lo & (inner | h) & ~(from >> 31), hh = this.#hi & inner & h;
        const c = Math.clz32(hh);
        return 63 - (c + (Math.clz32(l) & -(c >>> 5)));
    }

    /** Set bits strictly below `bit`, bit 0..63. */
    rank(bit) {
        if ((bit & 63) !== bit) fb64BadIndex(bit, 64);
        const m = (1 << bit) - 1, s = (31 - bit) >> 31;
        return popcnt32(this.#lo & (m | s)) + popcnt32(this.#hi & m & s);
    }

    /** The k-th set bit, k 0..63; -1 when k >= count(). select(rank(b)) === b. */
    select(k) {
        if ((k & 63) !== k) fb64BadIndex(k, 64);
        const lo = this.#lo, cl = popcnt32(lo), u = (cl - 1 - k) >> 31;
        const s = select32((lo & ~u) | (this.#hi & u), k - (cl & u));
        return (s + (32 & u)) | (s >> 31);
    }

    // -- half-open ranges [lo, hi), 0 <= lo <= hi <= 64 (FastBit32.countRange is INCLUSIVE) --

    addRange(lo, hi) {
        if ((lo & 127) !== lo || (hi & 127) !== hi || hi > 64 || lo > hi) fb64BadRange(lo, hi);
        const a0 = lo < 32 ? lo : 32, b0 = hi < 32 ? hi : 32;
        this.#lo |= upTo(b0) & ~upTo(a0);
        this.#hi |= upTo(hi - b0) & ~upTo(lo - a0);
        return this;
    }

    removeRange(lo, hi) {
        if ((lo & 127) !== lo || (hi & 127) !== hi || hi > 64 || lo > hi) fb64BadRange(lo, hi);
        const a0 = lo < 32 ? lo : 32, b0 = hi < 32 ? hi : 32;
        this.#lo &= ~(upTo(b0) & ~upTo(a0));
        this.#hi &= ~(upTo(hi - b0) & ~upTo(lo - a0));
        return this;
    }

    countRange(lo, hi) {
        if ((lo & 127) !== lo || (hi & 127) !== hi || hi > 64 || lo > hi) fb64BadRange(lo, hi);
        const a0 = lo < 32 ? lo : 32, b0 = hi < 32 ? hi : 32;
        return popcnt32(this.#lo & upTo(b0) & ~upTo(a0)) + popcnt32(this.#hi & upTo(hi - b0) & ~upTo(lo - a0));
    }

    /** O(k) ascending. Hoist the callback: a capturing closure allocates. */
    forEach(callback) {
        for (let v = this.#lo; v !== 0; v &= v - 1) callback(31 - Math.clz32(v & -v));
        for (let v = this.#hi; v !== 0; v &= v - 1) callback(63 - Math.clz32(v & -v));
        return this;
    }

    // -- save / restore: the FastBit1024 image at capacity 64, [FB1024_IMG_TAG | 64, lo, hi] --

    static get imageLength() { return 3; }

    get imageLength() { return 3; }

    /**
     * Save [FB1024_IMG_TAG | 64, lo, hi] at out[offset .. offset + 3); returns
     * offset + 3. `out` must be a genuine Int32Array or a subclass; offset an
     * integer 0 <= offset < 2^30 that fits the image. Throws before any write.
     */
    saveInto(out, offset = 0) {
        if (!ArrayBuffer.isView(out) || !(out instanceof Int32Array) || fb1024TaTag.call(out) !== 'Int32Array') fb64BadBuf('out');
        if ((offset & 0x3FFFFFFF) !== offset) fb64BadOffset(offset);
        if (offset + 3 > fb1024TaLength.call(out)) fb64BadOffset(offset);
        out[offset + 1] = this.#lo;
        out[offset + 2] = this.#hi;
        out[offset] = FB1024_IMG_TAG | 64;
        return offset + 3;
    }

    /**
     * COLD. Restore from any FastBit1024-format image (capacity 1..1024) whose set
     * bits are all below 64; returns offset + 1 + ceil(capacity / 32). Checks in
     * FastBit1024's order; every source word is read ONCE into a local and
     * validated there, and the two fields are written last: on any throw this set
     * is unchanged, and under a concurrent writer on a shared buffer no bit is
     * stored that the checks did not see.
     */
    loadFrom(src, offset = 0) {
        if (!ArrayBuffer.isView(src) || !(src instanceof Int32Array) || fb1024TaTag.call(src) !== 'Int32Array') fb64BadBuf('src');
        if ((offset & 0x3FFFFFFF) !== offset) fb64BadOffset(offset);
        const len = fb1024TaLength.call(src);
        if (offset >= len) fb64BadOffset(offset);
        const h = src[offset];
        if ((h & FB1024_IMG_MASK) !== FB1024_IMG_TAG) fb64BadImage('header');
        const icap = h & 2047;
        if (icap < 1 || icap > 1024) fb64BadImage('capacity');
        const L = (icap + 31) >>> 5, base = offset + 1;
        if (base + L > len) fb64BadImage('length');
        const w0 = src[base], w1 = L > 1 ? src[base + 1] : 0;
        let last = L === 1 ? w0 : L === 2 ? w1 : src[base + L - 1];
        const r = icap & 31;
        if (r !== 0 && (last & (-1 << r)) !== 0) fb64BadImage('bit >= image capacity');
        for (let w = 2; w < L; w++) if ((w === L - 1 ? last : src[base + w]) !== 0) fb64BadImage('bit >= 64');
        this.#lo = w0; this.#hi = w1;
        return base + L;
    }

    /** COLD, allocating: a fresh 3-word image. */
    serialize() {
        const out = new Int32Array(3);
        this.saveInto(out, 0);
        return out;
    }

    /** COLD, allocating: `new FastBit64()` + loadFrom (offset and throws as loadFrom). */
    static deserialize(src, offset = 0) {
        const s = new FastBit64();
        s.loadFrom(src, offset);
        return s;
    }

    /** COLD, allocating: a new FastBit64 with the same words. */
    clone() { return new FastBit64(this.#lo, this.#hi); }

    /** COLD, allocating: the set bits, ascending. */
    toArray() {
        const result = [];
        for (let v = this.#lo; v !== 0; v &= v - 1) result.push(31 - Math.clz32(v & -v));
        for (let v = this.#hi; v !== 0; v &= v - 1) result.push(63 - Math.clz32(v & -v));
        return result;
    }

    /**
     * COLD. Overwrites the set from an Array or a TypedArray of indices (else
     * TypeError); every element is read once and must be an index 0..63 (else
     * RangeError), all checked before the single write.
     */
    fromArray(bits) {
        let n = 0;
        if (Array.isArray(bits)) n = bits.length;
        else if (fb1024TaTag.call(bits) !== undefined) n = fb1024TaLength.call(bits);
        else fb64BadArray(bits);
        if ((n >>> 0) !== n) fb64BadArray(bits);
        let l = 0, h = 0;
        for (let k = 0; k < n; k++) {
            const i = bits[k];
            if ((i & 63) !== i) fb64BadIndex(i, 64);
            if (i < 32) l |= 1 << i; else h |= 1 << i;
        }
        this.#lo = l;
        this.#hi = h;
        return this;
    }

    /** COLD, allocating: 64 chars, bit 63 first; unpadded drops leading zeros ('0' when empty). */
    toBinaryString(padded = true) {
        const s = (this.#hi >>> 0).toString(2).padStart(32, '0') + (this.#lo >>> 0).toString(2).padStart(32, '0');
        if (padded) return s;
        const k = s.indexOf('1');
        return k < 0 ? '0' : s.slice(k);
    }
}
