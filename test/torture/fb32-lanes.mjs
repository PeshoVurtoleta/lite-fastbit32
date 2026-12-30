// test/torture/fb32-lanes.mjs -- AF-1 / 1.8.0: the parent's table of the FastBit32
// --no-turbo-inlining lanes. t6-alloc.mjs fb32NoinlineLane gates the child
// (t6-fb32-noinline.mjs) against it: names in order, which lane is the witness,
// the callees and the reason text. The child keeps its own LANE_NAMES, so a lane
// renamed or dropped on one side fails the name row.
// controls.mjs reads the names too. Free of imports: from t6-alloc.mjs they would
// bring lite-gc-profiler in ahead of torture.mjs guard 3 (a dev dependency missing).
export const FB32_NOINLINE_LANES = [
    { name: 'countRange(i & 15, 31)', witness: false, callees: ['countRange', 'countMasked'], reason: 'an int32 mask crosses the countMasked call as a Smi' },
    { name: 'countRange(0, 15)', witness: false, callees: ['countRange', 'countMasked'], reason: 'an int32 mask crosses the countMasked call as a Smi' },
    { name: 'witness de9a5d9 countRange(i & 15, 31)', witness: true, callees: ['countRange', 'countMasked'], reason: 'the de9a5d9 countRange passes a uint32 mask >= 2^31 to a countMasked call that is not inlined, one HeapNumber per op' },
    { name: 'xor(M)+serialize', witness: false, callees: ['xor', 'serialize'], reason: 'xor stores an int32 and serialize returns it as a Smi' },
    { name: 'symmetricDifferenceSize(M)', witness: false, callees: ['symmetricDifferenceSize'], reason: 'an int32 mask crosses the call as a Smi and the count returns as a Smi' },
    { name: 'invert+serialize', witness: false, callees: ['invert', 'serialize'], reason: 'invert stores ~value, an int32, and serialize returns it as a Smi; a `>>> 0` store would return a uint32 >= 2^31 every second op' }
];
