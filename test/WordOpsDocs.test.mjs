// Word-ops docs pin (1.8.0 program WO, unit G3, SPEC A1 Q-DOCPIN, PLAN-wo-G3 ASSERTIONS A1 + A5).
// Pins: README.md and llms.txt FastBit32 API sections carry exactly one table row each for
// .xor(mask), .invert(), .symmetricDifferenceSize(mask) with the right Returns cell (and int32 on
// xor / invert); the FastBit1024 sections carry symmetricDifferenceSize(other) and offer no in-place
// xor( / invert( row; the names xorSize / countXor / flip( appear nowhere in README.md / llms.txt;
// no FastBit32 API line pairs xor / invert with `>>> 0` (a negation such as "never `>>> 0`" is allowed).
// WO_DOCS_ROOT=<dir> points the doc reads at a copy. Must-fail recipe: WO_DOCS_ROOT=<pre-WO docs dir>
// (.handoff/frozen-wo-bdb8562-3bbc2dd4) turns every A1 row red; so does any hand mutant of the live docs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PKG = fileURLToPath(new URL('..', import.meta.url));
const DOCS = process.env.WO_DOCS_ROOT ? process.env.WO_DOCS_ROOT.replace(/\/?$/, '/') : PKG;
const read = (f) => readFileSync(DOCS + f, 'utf8');

function section(text, head, file) {
    const at = text.indexOf(head);
    assert.ok(at >= 0, file + ': heading missing: ' + head);
    const next = text.indexOf('\n## ', at + head.length);
    return text.slice(at, next < 0 ? text.length : next);
}
const F32 = [
    ['README.md', '## API'],
    ['llms.txt', '## API Reference'],
];
const F1024 = [
    ['README.md', '## FastBit1024: 32 x 32 pools up to 1024'],
    ['llms.txt', '## FastBit1024 -- 32 x 32 two-level bitmap (1.4.0)'],
];
const f32Sec = (file, head) => {
    // heading must be a whole line, so '## API' never matches '## API Reference' or a '### ' line
    const t = read(file);
    const m = new RegExp('^' + head.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[ \\t]*$', 'm').exec(t);
    assert.ok(m, file + ': heading missing: ' + head);
    const next = t.indexOf('\n## ', m.index + m[0].length);
    return t.slice(m.index, next < 0 ? t.length : next);
};
const lines = (s) => s.split('\n');

// [member, signature, Returns cell, needs int32]
const MEMBERS = [
    ['xor', '.xor(mask)', 'this', true],
    ['invert', '.invert()', 'this', true],
    ['symmetricDifferenceSize', '.symmetricDifferenceSize(mask)', 'number', false],
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('A1 FastBit32 API rows', () => {
    for (const [file, head] of F32) {
        for (const [name, sig, ret, int32] of MEMBERS) {
            test(file + ': one row for ' + sig, () => {
                const rows = lines(f32Sec(file, head)).filter((l) => new RegExp('^\\| `' + esc(sig) + '` \\|').test(l));
                assert.equal(rows.length, 1, file + ': rows for ' + sig + ' = ' + rows.length);
                const cells = rows[0].split(/(?<!\\)\|/).map((c) => c.trim());
                // cells: '', signature, Returns, description..., ''
                assert.equal(cells[2], '`' + ret + '`', file + ': Returns cell of ' + sig);
                if (int32) assert.match(rows[0], /Stores an int32\b/, file + ': ' + name + ' row names int32');
            });
        }
    }
});

describe('A1 FastBit1024 sections', () => {
    for (const [file, head] of F1024) {
        const sec = () => section(read(file), head, file);
        const rows = () => lines(sec()).filter((l) => /^\| /.test(l));
        test(file + ': a row names symmetricDifferenceSize(other)', () => {
            const hits = rows().filter((l) => l.includes('symmetricDifferenceSize(other)'));
            assert.ok(hits.length >= 1, file + ': no FastBit1024 table row names symmetricDifferenceSize(other)');
        });
        test(file + ': no row offers xor( or invert( (nothing in place on FastBit1024)', () => {
            const bad = rows().filter((l) => /\bxor\(|\binvert\(/.test(l));
            assert.deepEqual(bad, [], file + ': FastBit1024 rows offering xor( / invert(');
        });
    }
});

describe('A5 names', () => {
    for (const file of ['README.md', 'llms.txt']) {
        for (const bad of ['xorSize', 'countXor', 'flip(']) {
            test(file + ': never says ' + bad, () => {
                const t = read(file);
                assert.ok(t.length > 0, file + ' empty');
                assert.equal(t.split(bad).length - 1, 0, file + ' contains ' + bad);
            });
        }
    }
});

describe('no >>> 0 on a word-op result in the FastBit32 API sections', () => {
    for (const [file, head] of F32) {
        test(file, () => {
            const bad = lines(f32Sec(file, head)).filter((l) => /xor|invert/.test(l) && />>> 0/.test(l.replace(/\b(never|not|no) `>>> 0`/gi, '')));
            assert.deepEqual(bad, [], file + ': xor / invert line documents >>> 0');
        });
    }
});
