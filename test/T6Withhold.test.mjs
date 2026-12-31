// test/T6Withhold.test.mjs -- burst bf1: the controls bop-unoptimized and bop-unoptimized-callee reach the 34
// lanes of the two --no-turbo-inlining children, and measureBop refuses a withhold value it does not know.
//   W1 measureBop's `withhold` check   W2 the two expects: all 34 child lanes, each for the control's own reason
//   W3 the parent sets T6_WITHHOLD and checks the echo (fake child)   W4 the real children refuse an unknown mode
//   W5 both real lanes under both controls (V8 >= 14)
// DETERMINISTIC: no timing assertion, and no B/op window opens under a withheld op or callee; the 60 s cap only
// names a hung child.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as h from './torture/harness.mjs';
import * as t6 from './torture/t6-alloc.mjs';
import { CONTROLS } from './torture/controls.mjs';
import { FB64_LANES } from './torture/fb64-lanes.mjs';
import { FB32_NOINLINE_LANES } from './torture/fb32-lanes.mjs';
import { childDiag } from './fixtures/child-diag.mjs';
import { childReason } from './witness/child-cap.mjs';

const at = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const ECHO = at('./fixtures/noinline-echo.cjs');
const LIB = at('../FastBit32.js');
const CHILD_FLAGS = ['--allow-natives-syntax', '--expose-gc', '--min-semi-space-size=4', '--max-semi-space-size=4', '--no-turbo-inlining'];
const CHILD_CAP_MS = 60000;
const SKIP = h.t6Floor(process.versions.v8) || false;

// control -> its mode, and the reason every lane must give
const WITHHELD = [
    { control: 'bop-unoptimized', mode: 'op', why: 'op not optimized' },
    { control: 'bop-unoptimized-callee', mode: 'callee', why: 'callee get imageLength not optimized and not inlined' }
];
const LANES = [
    { tag: 'FB64', run: (ctx, fails) => t6.fb64NoinlineLane(ctx, fails), measures: (ctx) => ctx.measures.fb64Noinline },
    { tag: 'FB32', run: (ctx, fails) => t6.fb32NoinlineLane(ctx, fails), measures: (ctx) => ctx.measures.fb32Noinline }
];

function ctxFor(control) {
    const ctx = { control: {}, measures: {} };
    if (control !== null) CONTROLS[control].apply(ctx);
    return ctx;
}
// set (string) or unset (undefined) env keys around fn, then put back what was there
function withEnv(vars, fn) {
    const old = {};
    for (const k of Object.keys(vars)) old[k] = process.env[k];
    const put = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
    try {
        for (const [k, v] of Object.entries(vars)) put(k, v);
        return fn();
    } finally {
        for (const [k, v] of Object.entries(old)) put(k, v);
    }
}

describe('W1 measureBop checks `withhold` before it touches the natives', () => {
    const fn = (i) => i | 0;
    const call = (opts) => h.measureBop(fn, (i) => i | 0, opts);
    // regression pins: '' and NaN pass a truthy guard; the Symbol message needs String()
    for (const [bad, shown] of [['op', '"op"'], ['calle', '"calle"'], ['true', '"true"'], [1, '1'], [null, 'null'], ['', '""'], [NaN, 'NaN'], [Symbol('callee'), 'Symbol(callee)']]) {
        it('withhold ' + shown + ' throws, naming the value', async () => {
            await assert.rejects(call({ callees: [fn], withhold: bad }), { name: 'TypeError', message: 'measureBop: withhold ' + shown + ' is not undefined, false, true or "callee"' });
        });
    }
    for (const [label, opts] of [['absent', {}], ['[]', { callees: [] }], ['[undefined]', { callees: [undefined] }]]) {
        it('withhold "callee" with callees ' + label + ' throws', async () => {
            await assert.rejects(call({ ...opts, withhold: 'callee' }), { name: 'TypeError', message: 'measureBop: withhold "callee" needs a function in callees[0], got undefined' });
        });
    }
    it('undefined, false, true and "callee" are accepted', async () => {
        for (const ok of [undefined, false, true, 'callee']) assert.strictEqual(typeof (await call({ callees: [fn], withhold: ok })).status, 'string', String(ok));
    });
});

// One fail line as torture.mjs prints it, hand-written from the parents' texts. `gate` is the text between
// "(expected " and the reason.
const nanLine = (prefix, gate, why, status) => '  ' + prefix + ' = NaN B/op, valid=0 (expected ' + gate + ' -- not verified-optimized: ' + why + ' (status ' + status + ')';
// the inlined line and the 34 child lines of a control: rows [prefix, gate]
const INLINED = ['T6 B/op: unsigned lane 0xFFFFFFFF', '< 0.1, >= 3 valid)'];
const CHILD_ROWS = [
    ...FB64_LANES.map((l) => (l.control === true
        ? ['T6 FB64 noinline: control lane ' + l.name, '>= 15.9, >= 3 valid: a uint32 returned through a call that is not inlined is one HeapNumber per op) -- the run cannot see boxing']
        : ['T6 FB64 noinline: lane ' + l.name, '< 0.1, >= 3 valid)'])),
    ...FB32_NOINLINE_LANES.map((l) => (l.witness
        ? ['T6 FB32 noinline: witness lane ' + l.name, '>= 15.9, >= 3 valid: ' + l.reason + ') -- the run cannot see the countRange mask box']
        : ['T6 FB32 noinline: lane ' + l.name, '< 0.1, >= 3 valid: ' + l.reason + ')']))
];
const STATUSES = ['0x4001 sparkplug', '0x41 interpreted', '0x1 '];    // '0x1 ': no tier bit, empty tier text
const stderrOf = (lines) => ['seed', 'FAIL T6', ...lines,
    '  T6 FB32 noinline: lane countRange(0, 15): 0/2 callees (countRange, countMasked) carry the TurboFan bit -- fail closed', ''].join('\n');

describe('W2 the two expects need the inlined lane and all 34 child lanes', () => {
    it('the lane tables hold 28 FastBit64 and 6 FastBit32 lanes', () => {
        assert.strictEqual(FB64_LANES.length, 28);
        assert.strictEqual(FB32_NOINLINE_LANES.length, 6);
        assert.strictEqual(new Set([INLINED, ...CHILD_ROWS].map((r) => r[0])).size, 35);
    });
    for (const { control, why } of WITHHELD) {
        it(control + ': the full block matches; one deviating lane does not', () => {
            const { expect } = CONTROLS[control];
            const other = WITHHELD.find((w) => w.control !== control).why;
            const rows = [INLINED, ...CHILD_ROWS];
            const line = (r, i, w = why, status = STATUSES[i % STATUSES.length]) => nanLine(r[0], r[1], w, status);
            const lines = rows.map((r, i) => line(r, i));
            assert.ok(expect.test(stderrOf(lines)), 'the full block must match');
            assert.ok(!expect.test(stderrOf(lines.slice(0, 1))), 'the inlined lane alone must not match');
            const swap = (i, l) => stderrOf([...lines.slice(0, i), ...l, ...lines.slice(i + 1)]);
            const accepted = [];
            rows.forEach((r, i) => {
                const cases = {
                    missing: [],
                    'the other control\'s reason': [line(r, i, other)],
                    'reads 0.000': [lines[i].replace('NaN B/op, valid=0', '0.000 B/op, valid=7')],
                    'turbofan status': [line(r, i, why, '0x20 turbofan')],
                    'not indented': [lines[i].trimStart()]
                };
                for (const [k, l] of Object.entries(cases)) if (expect.test(swap(i, l))) accepted.push(r[0] + ': ' + k);
            });
            assert.deepStrictEqual(accepted, []);
        });
    }
});

describe('W3 the parent decides T6_WITHHOLD and checks the echo (fake child)', () => {
    const nodeOptions = (process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : '') + '--require=' + JSON.stringify(ECHO);
    const runFake = (lane, control, inherited, echo) => {
        const ctx = ctxFor(control), fails = [];
        withEnv({ NODE_OPTIONS: nodeOptions, T6_WITHHOLD: inherited, NOINLINE_ECHO: echo, FASTBIT_TEST_CAP_MS: String(CHILD_CAP_MS) }, () => lane.run(ctx, fails));
        assert.ok(lane.measures(ctx) !== undefined, 'the fake child gave no RESULT: ' + fails.join(' | '));
        return { recorded: lane.measures(ctx).withhold, lines: fails.filter((f) => f.includes('child withhold')) };
    };
    for (const lane of LANES) {
        for (const { control, mode } of [{ control: null, mode: 'off' }, ...WITHHELD]) {
            it(lane.tag + ' ' + mode + ': an inherited T6_WITHHOLD never reaches the child', () => {
                for (const inherited of ['op', 'bogus']) assert.deepStrictEqual(runFake(lane, control, inherited, undefined), { recorded: mode, lines: [] }, 'inherited ' + inherited);
            });
            it(lane.tag + ' ' + mode + ': a wrong or missing echo is one fail line', () => {
                const text = (got) => ['T6 ' + lane.tag + ' noinline: child withhold ' + got + ' (want "' + mode + '") -- fail closed'];
                assert.deepStrictEqual(runFake(lane, control, undefined, 'wrong').lines, text('"bogus"'));
                assert.deepStrictEqual(runFake(lane, control, undefined, 'missing').lines, text('undefined'));
            });
        }
    }
});

describe('W4 the real children refuse an unknown T6_WITHHOLD before any lane', () => {
    const CHILDREN = [
        { file: 't6-fb32-noinline.mjs', args: [LIB], env: {} },
        { file: 't6-fb64-noinline.mjs', args: [], env: { FB64_VARIANT: 'kexport' } }
    ];
    // regression pins: '' passes a truthy check in the child; '__proto__' passes an `in` check
    for (const { file, args, env: own } of CHILDREN) {
        for (const mode of ['calle', 'constructor', '', '__proto__', undefined]) {
            it(file + ' with T6_WITHHOLD ' + (mode === undefined ? 'unset' : JSON.stringify(mode)), () => {
                const env = { ...process.env, ...own };
                for (const k of ['NODE_OPTIONS', 'FB32_VARIANT', 'T6_WITHHOLD']) delete env[k];
                if (mode !== undefined) env.T6_WITHHOLD = mode;
                const r = spawnSync(process.execPath, [...CHILD_FLAGS, at('./torture/' + file), ...args], { env, encoding: 'utf8', timeout: CHILD_CAP_MS, killSignal: 'SIGKILL' });
                const why = childReason(r, CHILD_CAP_MS);
                assert.strictEqual(why, '', 'child ' + why + '; ' + childDiag(r));
                assert.strictEqual(r.status, 0, childDiag(r));
                const lines = r.stdout.split('\n').filter((l) => l.startsWith('RESULT '));
                assert.strictEqual(lines.length, 1, r.stdout);
                const { fails, lanes } = JSON.parse(lines[0].slice(7));
                assert.deepStrictEqual({ fails, lanes: lanes.length }, { fails: ['T6_WITHHOLD ' + (mode === undefined ? 'null' : '"' + mode + '"') + ': unknown (known: off, op, callee)'], lanes: 0 });
            });
        }
    }
});

describe('W5 both controls fail all 34 real child lanes for their own reason', () => {
    for (const { control, why } of WITHHELD) {
        it(control, { skip: SKIP }, () => {
            const ctx = ctxFor(control), fails = [];
            withEnv({ NODE_OPTIONS: undefined, FASTBIT_TEST_CAP_MS: String(CHILD_CAP_MS) }, () => { for (const lane of LANES) lane.run(ctx, fails); });
            const all = LANES.flatMap((lane) => { const m = lane.measures(ctx); return m === undefined ? [] : m.lanes; });
            const text = fails.join('\n');
            assert.strictEqual(all.filter((l) => Number.isNaN(l.perOp) && l.valid === 0).length, 34, 'lanes without a number\n' + text);
            const stderr = ['FAIL T6', nanLine(INLINED[0], INLINED[1], why, STATUSES[0]), ...fails.map((f) => '  ' + f), ''].join('\n');
            for (const w of WITHHELD) assert.strictEqual(CONTROLS[w.control].expect.test(stderr), w.control === control, w.control + '\n' + text);
        });
    }
});
