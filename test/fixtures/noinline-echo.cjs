// test/fixtures/noinline-echo.cjs -- a --require hook for test/T6Withhold.test.mjs: it stands in for the two
// T6 noinline children. Inert unless the script is t6-fb32-noinline.mjs or t6-fb64-noinline.mjs; then it
// prints one RESULT line with no lanes and exits 0 before the script loads. `withhold` is the T6_WITHHOLD the
// child received; NOINLINE_ECHO=wrong reports "bogus", NOINLINE_ECHO=missing leaves the field out.
'use strict';
const path = require('node:path');
const fs = require('node:fs');

const name = path.basename(process.argv[1] || '');
if (name === 't6-fb32-noinline.mjs' || name === 't6-fb64-noinline.mjs') {
    const env = process.env;
    const variant = name === 't6-fb32-noinline.mjs' ? env.FB32_VARIANT : env.FB64_VARIANT;
    const res = {
        execArgv: process.execArgv, target: process.argv[2] ?? null, variant: variant ?? null,
        withhold: env.NOINLINE_ECHO === 'wrong' ? 'bogus' : (env.T6_WITHHOLD ?? null),
        pins: true, lanes: [], moved: null, kernels: [], kernelsTurbofan: [], fails: []
    };
    if (env.NOINLINE_ECHO === 'missing') delete res.withhold;
    fs.writeSync(1, 'RESULT ' + JSON.stringify(res) + '\n');
    process.exit(0);
}
