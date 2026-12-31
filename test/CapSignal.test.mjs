// test/CapSignal.test.mjs -- ck2-4: a census of the capped child calls under test/. A child can
// ignore SIGTERM and outlive its cap, so every capped call kills with SIGKILL.
//   R1 a call with a `timeout` key also has killSignal: 'SIGKILL', or is a listed SIGTERM call
//   R2 the number of capped calls is pinned for nine files
// A source check only: it starts no child. Whole-line comments are dropped. It does not see options
// that sit in a variable (R2 pins nine files for that), a method call such as cp.spawnSync(...), a
// renamed import or a quoted key, and it takes a killSignal in a nested object for the call's own.
// This file is scanned too, so it builds the counted names by concatenation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const SOURCES = readdirSync(join(ROOT, 'test'), { recursive: true })
    .map((f) => 'test/' + String(f).replaceAll('\\', '/'))
    .filter((f) => /\.(mjs|cjs|js)$/.test(f))
    .sort();

// file -> [exact number of SIGTERM calls, why they stay]
const TERM = {
    'test/ChildCap.test.mjs': [3, 'two rows are about a plain SIGTERM, one is the direct twin of spawnRoundAt'],
    'test/witness-release.mjs': [1, 'the child-cap supervisor kills its process group from its SIGTERM handler']
};
// file -> capped calls
const CAPPED = {
    'test/ChildCap.test.mjs': 9,
    'test/ControlsExpect.test.mjs': 1,
    'test/FastBit64SabSkip.test.mjs': 1,
    'test/Fb1024D8.test.mjs': 1,
    'test/Fb64D8Control.test.mjs': 1,
    'test/SoakLane.test.mjs': 3,
    'test/T6Floor.test.mjs': 2,
    'test/WitnessProgramQA.test.mjs': 1,
    'test/WitnessWarmup.test.mjs': 2
};

// ---- the scanner --------------------------------------------------------------------------------------------
const CALL = /(?<![\w$])(?:(?:spawn|execFile|exec)(?:Sync)?|fork)[ \t]*\(/g;
const NOT_A_CALL = /\bfunction[ \t*]*$|(?:^|[^.])\.[ \t]*$/;   // tested on the text before the name, same line only
const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?\*\//y;
const STRING = /'(?:[^'\\\n]|\\[\s\S])*'|"(?:[^"\\\n]|\\[\s\S])*"/y;
const TEMPLATE = /(?:[^`\\$]|\\[\s\S]|\$(?!\{))*/y;
const REGEX = /\/(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/\w*/y;
const REGEX_MAY_START = /(?:[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|void|delete|do|else|await|yield))$/;
const lenAt = (re, src, i) => { re.lastIndex = i; const m = re.exec(src); return m ? m[0].length : 0; };

// The argument text from the `(` at `open` to its matching `)`, same length as the source, with the
// contents of strings, templates, comments and regex literals blanked; null when no `)` matches.
function maskArgs(src, open) {
    const stack = [];
    let out = '';
    for (let i = open; i < src.length; i = open + out.length) {
        const c = src[i];
        let n = 0;
        if (stack[stack.length - 1] === '`') {
            n = lenAt(TEMPLATE, src, i);
            if (n) out += ' '.repeat(n);
            else if (c === '`') { stack.pop(); out += c; }
            else if (c === '$') { stack.push('${'); out += '  '; }
            else return null;
            continue;
        }
        if (c === '/') {
            n = lenAt(COMMENT, src, i);
            if (n) { out += ' '.repeat(n); continue; }
            if (REGEX_MAY_START.test(out.trimEnd())) n = lenAt(REGEX, src, i);
            if (n) { out += '0' + ' '.repeat(n - 1); continue; }
        }
        if (c === "'" || c === '"') {
            n = lenAt(STRING, src, i);
            if (!n) return null;
            out += c + ' '.repeat(n - 2) + c;
            continue;
        }
        if ('([{`'.includes(c)) stack.push(c);
        else if (')]}'.includes(c)) {
            const o = stack.pop();
            if (o === '${' && c === '}') { out += ' '; continue; }
            if (!['()', '[]', '{}'].includes(o + c)) return null;
            if (!stack.length) return out + c;
        }
        out += c;
    }
    return null;
}

// capped: [{ at: 'file:line', sig }]; sig is the killSignal literal, '' when there is no such key and
// '?' when it is not exactly one quoted literal.
function census(rel, text) {
    const src = text.split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n');
    const capped = [], problems = [];
    for (const m of src.matchAll(CALL)) {
        if (NOT_A_CALL.test(src.slice(Math.max(0, m.index - 40), m.index))) continue;
        const at = rel + ':' + src.slice(0, m.index).split('\n').length;
        const open = m.index + m[0].length - 1, args = maskArgs(src, open);
        if (args === null) { problems.push(at + ': no matching close paren found'); continue; }
        if (!/(?<![\w$.])timeout\s*[:,}]/.test(args)) continue;
        const keys = [...args.matchAll(/(?<![\w$.])killSignal\s*[:,}]/g)].length;
        const lit = /(?<![\w$.])killSignal\s*:\s*(['"]) *\1\s*[,}]/.exec(args);
        let sig = keys ? '?' : '';
        if (keys === 1 && lit) {
            const q = lit.index + lit[0].indexOf(lit[1]);
            sig = src.slice(open + q + 1, open + args.indexOf(lit[1], q + 1));
        }
        capped.push({ at, sig });
    }
    return { capped, problems };
}

function signalProblems(rel, text) {
    const { capped, problems } = census(rel, text), listed = TERM[rel];
    for (const { at, sig } of capped) {
        if (sig === 'SIGKILL' || (listed && sig === 'SIGTERM')) continue;
        problems.push(at + ': ' + (sig === '' ? 'timeout with no killSignal'
            : sig === '?' ? 'killSignal is not exactly one quoted literal' : 'killSignal is ' + sig) + " (want 'SIGKILL')");
    }
    const term = capped.filter((c) => c.sig === 'SIGTERM').map((c) => c.at);
    if (listed && term.length !== listed[0]) {
        problems.push(rel + ': ' + term.length + ' SIGTERM calls (want ' + listed[0] + ': ' + listed[1] + '): ' + term.join(' '));
    }
    return problems;
}

// ---- live rows ----------------------------------------------------------------------------------------------
test('R1 every capped child call under test/ kills with SIGKILL, or is a listed SIGTERM call', () => {
    for (const file of Object.keys(TERM)) assert.ok(SOURCES.includes(file), 'listed file not scanned: ' + file);
    const problems = SOURCES.flatMap((f) => signalProblems(f, read(f)));
    // a message string: assert's own diff may cut a long list
    if (problems.length) assert.fail(problems.length + ' problem(s):\n' + problems.join('\n'));
});

test('R2 the number of capped calls per file is pinned: a cap moved into a variable is not silent', () => {
    const seen = Object.keys(CAPPED).map((f) => [f, census(f, read(f)).capped.length]);
    assert.deepEqual(Object.fromEntries(seen), CAPPED);
});

test('controls: the checker reports each synthetic violation and accepts the correct forms', () => {
    const S = 'spawn' + 'Sync', KILL = "killSignal: 'SIGKILL'", TERMSIG = "killSignal: 'SIGTERM'";
    const call = (opts) => 'const r = ' + S + "(NODE, ['-e', 'f(1'], " + opts + ');\n';
    const hit = (problems, re, what) => assert.ok(problems.some((p) => re.test(p)), what + ': ' + JSON.stringify(problems));
    const bad = (text, re, what) => hit(signalProblems('x.mjs', text), re, what);
    const good = (text, count, what) => {
        assert.deepEqual(signalProblems('x.mjs', text), [], what);
        assert.equal(census('x.mjs', text).capped.length, count, what + ': capped calls');
    };
    // R1, red
    const NONE = /^x\.mjs:1: timeout with no killSignal/;
    bad(call('{ timeout: 5 }'), NONE, 'no killSignal');
    bad(call('{ timeout }'), NONE, 'shorthand timeout, no killSignal');
    bad(call('{ timeout: 5, ' + TERMSIG + ' }'), /^x\.mjs:1: killSignal is SIGTERM/, 'SIGTERM in an unlisted file');
    bad(call("{ timeout: 5, killSignal: 'SIGHUP' }"), /^x\.mjs:1: killSignal is SIGHUP/, 'SIGHUP');
    bad('\n' + call('{\n  env,\n  timeout: 5\n}'), /^x\.mjs:2: timeout with no killSignal/, 'options on a later line');
    bad(call('{ timeout: 5 /* ' + KILL + ' */ }'), NONE, 'only in a block comment');
    bad(call('{ timeout: 5, // ' + KILL + '\n}'), NONE, 'only in a trailing comment');
    bad(call('{\n  // ' + KILL + ',\n  timeout: 5\n}'), NONE, 'only in a whole-line comment');
    bad(call('{ timeout: 5, env: { A: "' + KILL + '," } }'), NONE, 'only in a string');
    bad(call('{ timeout: 5, killSignal }'), /not exactly one quoted literal/, 'shorthand killSignal');
    bad(call('{ timeout: 5, ' + KILL + ', ' + TERMSIG + ' }'), /not exactly one quoted literal/, 'two killSignal keys');
    bad('f(...' + call('{ timeout: 5 }').slice(10), NONE, 'a spread call is a call');
    bad('f(); // run it.\n' + call('{ timeout: 5 }').slice(10), /^x\.mjs:2: timeout with no killSignal/, 'after a comment that ends in a period');
    bad('f(); // a function\n' + call('{ timeout: 5 }').slice(10), /^x\.mjs:2: timeout with no killSignal/, 'after a comment that ends in "function"');
    bad(S + "(NODE, ['-e'", /^x\.mjs:1: no matching close paren/, 'no close paren');
    bad(S + "(NODE, [')'], `)${f(`)`)})`, /[)'/]\\)/, 1 / 2, { /* don't ) */ timeout: 5 });", NONE, 'parens and quotes that are not code');
    // R1, listed files: the exact count, and only SIGTERM is excused
    const [file, [want]] = Object.entries(TERM)[0], term = call('{ timeout: 5, ' + TERMSIG + ' }');
    assert.deepEqual(signalProblems(file, term.repeat(want)), [], 'the listed count');
    hit(signalProblems(file, term.repeat(want + 1)), /4 SIGTERM calls \(want 3/, 'one SIGTERM call too many');
    hit(signalProblems(file, term.repeat(want - 1)), /2 SIGTERM calls \(want 3/, 'one SIGTERM call too few');
    hit(signalProblems(file, term.repeat(want) + call('{ timeout: 5 }')), /mjs:4: timeout with no killSignal/, 'no killSignal in a listed file');
    // R2: options in a variable are not seen, so the count drops
    assert.equal(census('x.mjs', call('opts')).capped.length, 0, 'options in a variable');
    // green
    good(call('{ timeout: 5, ' + KILL + ' }'), 1, 'a correct call');
    good(call('{ timeout, killSignal: "SIGKILL" }'), 1, 'shorthand timeout, double quotes');
    good(call('{\n  timeout: 5,\n  ' + KILL + '\n}'), 1, 'a correct call over several lines');
    good(call('{ env }'), 0, 'a call without a cap');
    good("test('a row', { timeout: 60000 }, () => {});", 0, 'the timeout of a node:test row');
    good('re.exec(s, { timeout: 5 }); function ' + S + '(cmd, { timeout }) {}', 0, 'a method call and a declaration');
});
