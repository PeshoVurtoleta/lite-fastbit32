// test/fixtures/grandchild-crash.cjs -- a --require hook that crashes ONE named
// grandchild (ay G1 A3). Inert unless FASTBIT_CRASH_SCRIPT equals the basename of
// process.argv[1]; when it matches it appends its pid to FASTBIT_CRASH_MARK and
// exits 70 (no output, so the parent sees "child exited 70").
'use strict';
const path = require('node:path');
const fs = require('node:fs');

const selector = process.env.FASTBIT_CRASH_SCRIPT;
if (selector && process.argv[1] && path.basename(process.argv[1]) === selector) {
    const mark = process.env.FASTBIT_CRASH_MARK;
    if (mark) fs.appendFileSync(mark, process.pid + '\n');
    process.exit(70);
}
