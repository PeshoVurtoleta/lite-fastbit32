// test/HarnessHygiene.test.mjs -- burst bd g3 (PLAN-g3-delta tasks 9-10, A2 / A3): a census of the
// harness under test/, and the AF-2 runners' scratch dirs.
//   R1 every temp-root use is a listed shape   R2 a file that makes a scratch dir also removes one
//   R3 every history pin read by a test is listed in ci.yml
//   R4 - R6 the two AF-2 runners own a fresh scratch dir under an existing parent, and remove it.
// The census drops whole-line comments only; trailing and block comments count (errs towards red),
// except R2, where a block-comment rmSync( counts as a call.
// This file is not exempt, so it builds the counted tokens by concatenation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, mkdtempSync, rmSync, cpSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGroup, childReason } from './witness/child-cap.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const SOURCES = readdirSync(join(ROOT, 'test'), { recursive: true })
    .map((f) => 'test/' + String(f).replaceAll('\\', '/'))
    .filter((f) => /\.(mjs|cjs|js|ts)$/.test(f))
    .sort();
const code = (text) => text.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');

// ---- R1: temp-root uses -------------------------------------------------------------------------------------
const T = 'tmp' + 'dir';
const AF2_DTS = 'test/types/af2-dts-mutants.mjs';
const AF2_MUT = 'test/fixtures/af2-mutants.mjs';
const SNIPPETS = [
    ['test/Fb1024D8.test.mjs', 'join(' + T + "(), 'fb1024d8-definitely-missing', 'd8')"],
    ['test/Fb64D8Control.test.mjs', 'join(' + T + "(), 'fb64d8ctl-definitely-missing', 'd8')"],
    ['test/PerfNightly.test.mjs', 'join(' + T + '(), `pn-test-${process.pid}-${++dirSeq}`)'],
    ['test/PerfNightly.test.mjs', "main(['--out', " + T + '()]'],
    ['test/perf-nightly.mjs', 'opts.tmpBase || ' + T + '()'],
    [AF2_DTS, 'process.env.AF2_SCRATCH || ' + T + '()'],
    [AF2_MUT, 'process.env.AF2_MUT_ROOT || ' + T + '()']
];

function tmpProblems(rel, text) {
    const src = code(text), problems = [];
    const uses = [...src.matchAll(new RegExp('\\b' + T + '\\b', 'g'))].map((m) => m.index);
    const ok = new Set();
    const allow = (from, len) => { for (const i of uses) if (i >= from && i < from + len) ok.add(i); };
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'node:os';/g)) {
        if (m[1].split(',').every((n) => n.trim() === T || !n.includes(T))) allow(m.index, m[0].length);
    }
    for (const m of src.matchAll(new RegExp('mkdtempSync\\(join\\(' + T + "\\(\\), '[^'\\n]*'\\)\\)", 'g'))) allow(m.index, m[0].length);
    for (const [file, snip] of SNIPPETS) {
        if (file !== rel) continue;
        let n = 0;
        for (let i = src.indexOf(snip); i !== -1; i = src.indexOf(snip, i + 1)) { n++; allow(i, snip.length); }
        if (n !== 1) problems.push(rel + ': listed snippet matched ' + n + ' (want 1): ' + snip);
    }
    for (const i of uses) {
        if (ok.has(i)) continue;
        const line = src.slice(src.lastIndexOf('\n', i) + 1).split('\n')[0].trim();
        problems.push(rel + ': unlisted ' + T + ' use: ' + line);
    }
    return problems;
}

// ---- R2: a scratch maker also removes -----------------------------------------------------------------------
const makes = (text) => /\bmkdtempSync\(/.test(code(text));
function rmProblems(rel, text) {
    const rmSide = code(text).split('\n').map((l) => l.split('//')[0]).join('\n');
    return makes(text) && !/\brmSync\(/.test(rmSide) ? [rel + ': mkdtempSync( call with no rmSync( call'] : [];
}

// ---- R3: history pins ---------------------------------------------------------------------------------------
function showSites(rel, text) {
    const src = code(text), problems = [], pins = [];
    let sites = 0;
    for (const m of src.matchAll(new RegExp('([\'"`])sh' + 'ow\\1', 'g'))) {
        sites++;
        const at = /^\['sh[o]w',\s*(?:([A-Za-z_$][\w$]*)\s*\+\s*':|'([0-9a-f]{7,40}):)/.exec(src.slice(m.index - 1));
        if (!at) { problems.push(rel + ": git " + 'sh' + "ow argument is not IDENT + ':' or '<hex>:' (site " + sites + ')'); continue; }
        if (at[2]) { pins.push(at[2]); continue; }
        const decl = [...src.matchAll(new RegExp('^const ' + at[1].replaceAll('$', '\\$') + " = '([0-9a-f]{7,40})';", 'gm'))];
        if (decl.length !== 1) problems.push(rel + ': ' + at[1] + ' has ' + decl.length + ' unindented hex const declarations (want 1)');
        else pins.push(decl[0][1]);
    }
    return { problems, pins, sites };
}

function ciProblems(ci, pins) {
    const lines = ci.split('\n'), problems = [];
    const names = lines.filter((l) => l === 'name: ci').length;
    if (names !== 1) return ['ci.yml: `name: ci` lines: ' + names + ' (want 1)'];
    const head = lines.slice(0, lines.indexOf('name: ci')).join('\n');
    const want = [...new Set(pins.map((p) => p.slice(0, 7)))];
    const missing = want.filter((p) => !head.includes(p));
    if (missing.length) problems.push('ci.yml: pins missing above `name: ci`: ' + missing.join(' '));
    const n = [...head.matchAll(/fetch-depth 0: (\d+) history pins/g)];
    if (n.length !== 1 || Number(n[0][1]) !== want.length) {
        problems.push('ci.yml: "fetch-depth 0: N history pins" says ' + (n.map((x) => x[1]).join(',') || 'nothing') + ', tests read ' + want.length);
    }
    return problems;
}

// ---- live rows ----------------------------------------------------------------------------------------------
test('R1 every temp-root use under test/ is a listed shape', () => {
    for (const [file] of SNIPPETS) assert.ok(SOURCES.includes(file), 'listed file not scanned: ' + file);
    assert.deepEqual(SOURCES.flatMap((f) => tmpProblems(f, read(f))), []);
});

test('R2 every file under test/ that calls mkdtempSync also calls rmSync; both AF-2 runners call it', () => {
    const callers = SOURCES.filter((f) => makes(read(f)));
    const problems = SOURCES.flatMap((f) => rmProblems(f, read(f)));
    for (const f of [AF2_DTS, AF2_MUT]) if (!callers.includes(f)) problems.push(f + ': does not call mkdtempSync');
    assert.deepEqual(problems, []);
});

test('R3 every history pin read by a test is listed in ci.yml', () => {
    const all = SOURCES.filter((f) => /^test\/[^/]+\.test\.mjs$/.test(f)).map((f) => showSites(f, read(f)));
    const pins = all.flatMap((s) => s.pins);
    assert.deepEqual([...all.flatMap((s) => s.problems), ...ciProblems(read('.github/workflows/ci.yml'), pins)], []);
    assert.equal(all.reduce((n, s) => n + s.sites, 0), 12, 'git ' + 'sh' + 'ow sites');
    assert.equal(new Set(pins.map((p) => p.slice(0, 7))).size, 10, 'distinct pinned commits');
});

test('controls: each census checker reports a synthetic violation', () => {
    const hit = (problems, re, what) => assert.ok(problems.some((p) => re.test(p)), what + ': ' + JSON.stringify(problems));
    // R1
    hit(tmpProblems('x.mjs', 'const d = join(' + T + "(), 'af2-dts');"), /unlisted/, 'bare join');
    const [file, snip] = SNIPPETS[5];
    hit(tmpProblems(file, 'const a = 1;'), /matched 0/, 'snippet 0 times');
    hit(tmpProblems(file, snip + ';\n' + snip + ';'), /matched 2/, 'snippet 2 times');
    hit(tmpProblems('x.mjs', 'f(); // ' + T + '()'), /unlisted/, 'trailing comment');
    hit(tmpProblems('x.mjs', 'import { ' + T + " as t } from 'node:os';"), /unlisted/, 'aliased import');
    assert.deepEqual(tmpProblems('x.mjs', '  // ' + T + '()'), [], 'a whole-line comment is not a use');
    // R2
    hit(rmProblems('x.mjs', 'const d = mkdtempSync(p); // rmSync(d)'), /no rmSync/, 'rmSync only in a comment');
    // R3
    const q = "'sh" + "ow'", sha = 'abcdef1';
    hit(showSites('x.mjs', 'const X = process.env.Y || Z;\ngit([' + q + ", X + ':f']);").problems, /0 unindented/, 'non-literal const');
    hit(showSites('x.mjs', 'git(["sh' + 'ow", \'' + sha + ':f\']);').problems, /argument is not/, 'double-quoted token');
    const ci = (head, tail) => head + '\nname: ci\n' + tail;
    hit(ciProblems(ci('# fetch-depth 0: 1 history pins', '# ' + sha), [sha]), /missing above .*abcdef1/, 'pin named only below name: ci');
    hit(ciProblems(ci('# fetch-depth 0: 2 history pins: ' + sha, ''), [sha]), /says 2/, 'wrong N');
});

// ---- behaviour: the AF-2 runners ----------------------------------------------------------------------------
const CAP_MS = 120000;
function scratch(t) {
    const d = mkdtempSync(join(tmpdir(), 'hh-af2-'));
    t.after(() => rmSync(d, { recursive: true, force: true }));
    return d;
}
// run a runner in its own process group (the cap kills its tsc too), AF2_* from this process removed
async function runner(script, cwd, set) {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (k.startsWith('AF2_')) delete env[k];
    delete env.NODE_TEST_CONTEXT;
    const r = await runGroup(process.execPath, [script], { capMs: CAP_MS, cwd, env: { ...env, ...set } });
    assert.equal(childReason(r, CAP_MS), '', r.stdout + r.stderr);
    return r;
}
// a private package whose d.ts no longer holds the first mutant's anchor: the runner runs its control
// (real tsc), then fails closed on the anchor, so the failure path is the one that must clean up.
function brokenPackage(t) {
    assert.ok(existsSync(join(ROOT, 'node_modules', '.bin', 'tsc')), 'node_modules/.bin/tsc is missing (npm install); no skip');
    const p = scratch(t);
    for (const f of ['FastBit32.js', 'FastBit32.d.ts', 'package.json']) cpSync(join(ROOT, f), join(p, f));
    cpSync(join(ROOT, 'test', 'types'), join(p, 'test', 'types'), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(p, 'node_modules'));
    const dts = join(p, 'FastBit32.d.ts'), s = readFileSync(dts, 'utf8');
    const head = '/** Number of set bits (exact, O(1)). */', tail = '\n    readonly size: number;';
    assert.equal(s.split(head + tail).length - 1, 1, 'd.ts anchor');
    writeFileSync(dts, s.split(head + tail).join('/** Number of set bits. */' + tail));
    return p;
}
function anchorFailure(r) {
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /FAIL-CLOSED: anchor matched 0 \(want 1\) in FastBit32\.d\.ts/);
    assert.match(r.stdout, /^control \(unmutated\): exit 0$/m, 'tsc ran on the control');
}

test('R4 af2-dts: a leftover in the temp dir neither blocks a run nor is touched, three runs in a row', async (t) => {
    const p = brokenPackage(t), tmp = join(p, 'tmp');
    mkdirSync(join(tmp, 'af2-dts'), { recursive: true });
    for (let i = 0; i < 3; i++) {
        anchorFailure(await runner(join(p, AF2_DTS), p, { TMPDIR: tmp }));
        assert.deepEqual(readdirSync(tmp), ['af2-dts'], 'run ' + (i + 1) + ' left its scratch dir');
    }
});

test('R5 af2-dts: AF2_SCRATCH is the parent of a per-run dir that is removed after a failure', async (t) => {
    const p = brokenPackage(t), alt = join(p, 'alt');
    mkdirSync(alt);
    const r = await runner(join(p, AF2_DTS), p, { AF2_SCRATCH: alt });
    anchorFailure(r);
    const m = /^scratch (.*)$/m.exec(r.stdout);
    assert.ok(m, 'no `scratch <dir>` line:\n' + r.stdout);
    assert.ok(m[1].startsWith(join(alt, 'af2-dts-')), 'scratch dir ' + m[1]);
    assert.deepEqual(readdirSync(alt), []);
});

test('R6 both runners refuse a bad id or a missing scratch parent and create nothing', async (t) => {
    const p = scratch(t), alt = join(p, 'alt'), none = join(p, 'none');
    mkdirSync(alt);
    const bad = [];
    const refuse = async (what, script, set, re) => {
        const r = await runner(join(ROOT, script), ROOT, set);
        if (r.status !== 1) bad.push(what + ': exit ' + r.status);
        if (!re.test(r.stderr)) bad.push(what + ': stderr lacks ' + re + ': ' + (/(FAIL[ -]CLOSED:.*)/.exec(r.stderr)?.[1] ?? r.stderr.slice(-300)));
        if (existsSync(none)) { bad.push(what + ': created the missing parent'); rmSync(none, { recursive: true, force: true }); }
    };
    await refuse('af2-mutants unknown id', AF2_MUT, { AF2_ONLY: 'nope', AF2_MUT_ROOT: alt }, /AF2_ONLY: unknown mutant nope/);
    assert.deepEqual(readdirSync(alt), []);
    await refuse('af2-mutants missing parent', AF2_MUT, { AF2_ONLY: 'nope', AF2_MUT_ROOT: none }, /scratch parent missing/);
    await refuse('af2-dts missing parent', AF2_DTS, { AF2_SCRATCH: none }, /scratch parent missing/);
    assert.deepEqual(bad, []);
});
