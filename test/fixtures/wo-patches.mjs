// test/fixtures/wo-patches.mjs -- the 1.8.0 word-ops INSERTIONS into FastBit32.js (SPEC-word-ops-1.8,
// PLAN-wo-G1 TASKS 1-4), as [from, to, why] entries in the af1-patches.mjs shape, with to = from + block.
// `from` is the WHOLE method text (indented signature line through the closing brace and its newline)
// of FastBit32#intersect(mask) (resp. FastBit1024#differenceSize(other)) as it stands at bdb8562 (v1.7.0)
// and in every parity base it is applied to (cd49e4d / 9f57c7c / fddf34e); `block` is the inserted text,
// cut byte-exact from the landed engine (FastBit32.js sha256/8 bbee71f9), so the parity suites
// (FastBit64Parity161, HighestParity161, FastBit1024Parity160) accept the insertion entry by entry and
// any other byte change still fails.
// The leading indent keeps `from` out of every single-member Function#toString (which starts at the
// method name), so a member-level patch touches only the class text that holds the whole method.
// Kept OUT of AF1_PATCHES / PATCHES on purpose: their (a0) loops assert "from x0 in the tree", and an
// insertion keeps `from` in the tree (it is the head of `to`); each suite has its own a0-WO row instead.
// The FastBit64 one-liners are not here: every suite compares only text before the '// -- FastBit64 --'
// marker and no FastBit64 member.
// The `to` texts DUPLICATE engine bytes: a later fix inside a new body must edit both this file and
// FastBit32.js. ASCII only.
const FB32_FROM = '    intersect(mask) {\n'
    + '        this.value &= mask;\n'
    + '        return this;\n'
    + '    }\n';
export const WO_FB32 = [
    FB32_FROM,
    FB32_FROM
        + '\n'
        + '    /** Flips every bit present in the mask (bitwise XOR). Stores an int32. */\n'
        + '    xor(mask) {\n'
        + '        this.value ^= mask;\n'
        + '        return this;\n'
        + '    }\n'
        + '\n'
        + '    /** Flips all 32 bits (bitwise NOT). Stores an int32. */\n'
        + '    invert() {\n'
        + '        this.value = ~this.value;\n'
        + '        return this;\n'
        + '    }\n'
        + '\n'
        + '    /**\n'
        + '     * O(1) loop-free popcount of (value XOR mask): the number of bits set in\n'
        + '     * exactly one of the value and the mask. The value does not change.\n'
        + '     */\n'
        + '    symmetricDifferenceSize(mask) {\n'
        + '        let v = this.value ^ mask;\n'
        + '        v = v - ((v >>> 1) & 0x55555555);\n'
        + '        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);\n'
        + '        return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24;\n'
        + '    }\n',
    'WO 1.8.0: FastBit32 xor / invert / symmetricDifferenceSize inserted after intersect (additive)',
];
const FB1024_FROM = '    differenceSize(other) {\n'
    + "        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);\n"
    + '        return this._n - this.intersectionSize(other);\n'
    + '    }\n';
export const WO_FB1024 = [
    FB1024_FROM,
    FB1024_FROM
        + '\n'
        + '    /** Number of bits set in exactly one of this and `other` (a FastBit1024). Capacities may differ; exact. Neither set changes. */\n'
        + '    symmetricDifferenceSize(other) {\n'
        + "        if (other === null || typeof other !== 'object' || !(#brand in other)) fb1024BadOther(other);\n"
        + '        return this._n + other._n - 2 * this.intersectionSize(other);\n'
        + '    }\n',
    'WO 1.8.0: FastBit1024 symmetricDifferenceSize inserted after differenceSize (additive)',
];
