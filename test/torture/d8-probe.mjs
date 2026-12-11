// test/torture/d8-probe.mjs -- unit bb-g (az-d8-1): the ONE d8 probe. The T6 d8
// lanes (t6-alloc.mjs d8Lane), controls-runner.mjs (the d8 control SKIP) and
// test/Fb64D8Verdict.test.mjs import it, so the three can never disagree on
// whether this host has a pointer-compressed d8 (LEDGER law 5).
//
// d8Probe(env = process.env) -> { bin, skip }
//   bin  = env.FASTBIT_D8, or ~/.jsvu/engines/v8/d8 when that is unset or empty;
//   skip = null when bin exists AND v8_build_config.json beside it reads
//          pointer_compression === true; else the named reason, byte for byte
//          the 0b94d14 t6-alloc.mjs d8Lane strings:
//          'no d8 on this host (<bin>; set FASTBIT_D8 or install jsvu v8)', or
//          'd8 at <bin> is not a pointer-compressed build
//          (v8_build_config.json pointer_compression=<value>)' -- a missing or
//          unreadable config reads null (fail closed: never assumed compressed).
// A SKIP is never ok: the lane records it, the runner prints it as a named SKIP.
// Cold path (once per lane run / runner start); no node:test, no deps.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function d8Probe(env = process.env) {
    const bin = env.FASTBIT_D8 || join(homedir(), '.jsvu', 'engines', 'v8', 'd8');
    if (!existsSync(bin)) return { bin, skip: 'no d8 on this host (' + bin + '; set FASTBIT_D8 or install jsvu v8)' };
    let pc = null;
    try { pc = JSON.parse(readFileSync(join(dirname(bin), 'v8_build_config.json'), 'utf8')).pointer_compression; } catch (e) { pc = null; }
    if (pc !== true) return { bin, skip: 'd8 at ' + bin + ' is not a pointer-compressed build (v8_build_config.json pointer_compression=' + pc + ')' };
    return { bin, skip: null };
}
