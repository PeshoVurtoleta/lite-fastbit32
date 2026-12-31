// test/ControlsExpect.test.mjs -- F1 (burst ay, G1): the 5 non-cheap torture controls must
// fail for THEIR OWN reason (exclusive `expect`), the runner must name a timeout, and a
// crashed grandchild must turn a control BAD (fail closed, FB LEDGER law 3 / 5; lite-utils U1 / U2 / U6).
//
// Expected values come from PLAN-G1 A1-A4 and from the captured FAIL blocks below
// (cut verbatim from real runs of the 5 controls on ba479b1, node v26.8.2 / V8 14.6,
// FAST mode). .handoff is gitignored, so the blocks are embedded here. Nothing is
// copied from what the new expects return.
//
// Revert behaviour on HEAD: every A1 / A4 row fails (no expect); A2 prints "-> ok" /
// exit 0 (no cap); A3 prints "-> ok" (no expect); named exports are read through a
// namespace so a missing export fails its own row, not the whole file.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as C from './torture/controls.mjs';
import { LANE_NAMES, LANE_SIGNED } from './torture/harness.mjs';
import { parseNightlyCycles } from './nightly/soak-lane.mjs';
import { childDiag } from './fixtures/child-diag.mjs';
import { FOREIGN } from './fixtures/foreign-lines.mjs';

// Captured FAIL blocks (line 0 = "FAIL <tier>", then the two-space-indented fail lines).
const FIX = {
    "foreach-closure": [
        "FAIL T6",
        "  T6 scavenge: forEach closure lane churned 50 scavenges over 2e6 ops (expected <= 2)"
    ],
    "budget-major": [
        "FAIL T6",
        "  T6 budget: checkNoGc fail (major=4 maxMs=1.25)"
    ],
    "bop-box": [
        "FAIL T6",
        "  T6 B/op: SIGNED lane 0 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 B/op: SIGNED lane 1<<30 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 B/op: SIGNED lane -1 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 B/op: SIGNED lane -2^31 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 B/op: unsigned lane 0xFFFFFFFF = 15.999 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 B/op: unsigned lane 2**31 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S4: lane 0 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S4: lane 1<<30 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S4: lane -1 = 16.000 B/op, valid=6 (expected < 0.1, >= 3 valid)",
        "  T6 S4: lane -2^31 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S4: lane 0xFFFFFFFF = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S4: lane 2**31 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S5: lane 0 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S5: lane 1<<30 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S5: lane -1 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S5: lane -2^31 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S5: lane 0xFFFFFFFF = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 S5: lane 2**31 = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024: free slot 5 (word 0) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024: free slot 1000 (word 31) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 counts+prev: free slot 5 (word 0) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 counts+prev: free slot 1000 (word 31) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 range: empty base (addRange then removeRange) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 range: full base (removeRange then addRange) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 img: lane saveInto = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 img: lane loadFrom (-1 / bit-30 / bit-31 words) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 img: lane copy = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)",
        "  T6 FB1024 img: lane equals = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)"
    ],
    "soak-stash": [
        "FAIL T7",
        "  T7: segment 0 did not drain to 0 (live=66560); survivors: 66560 survivors (fb32=65536 fb1024=1024 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: segment 1 did not drain to 0 (live=133120); survivors: 133120 survivors (fb32=131072 fb1024=2048 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: segment 2 did not drain to 0 (live=199680); survivors: 199680 survivors (fb32=196608 fb1024=3072 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: segment 3 did not drain to 0 (live=266240); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit1024 image cycle 0 did not drain to 0 (live=266240; clone / deserialize / serialize results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit1024 image cycle 1 did not drain to 0 (live=266240; clone / deserialize / serialize results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit1024 image cycle 2 did not drain to 0 (live=266240; clone / deserialize / serialize results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit1024 image cycle 3 did not drain to 0 (live=266240; clone / deserialize / serialize results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit1024 image cycle 4 did not drain to 0 (live=266240; clone / deserialize / serialize results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit64 retention cycle 0 did not drain to 0 (live=266240; clone / serialize / deserialize / toArray results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit64 retention cycle 1 did not drain to 0 (live=266240; clone / serialize / deserialize / toArray results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit64 retention cycle 2 did not drain to 0 (live=266240; clone / serialize / deserialize / toArray results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit64 retention cycle 3 did not drain to 0 (live=266240; clone / serialize / deserialize / toArray results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: FastBit64 retention cycle 4 did not drain to 0 (live=266240; clone / serialize / deserialize / toArray results retained); survivors: 266240 survivors (fb32=262144 fb1024=4096 img=0 fb64=0 other=0); first 8: fb32 seg=0 cyc=0 n=0 tag=0 | fb32 seg=0 cyc=0 n=1 tag=1 | fb32 seg=0 cyc=0 n=2 tag=2 | fb32 seg=0 cyc=0 n=3 tag=3 | fb32 seg=0 cyc=0 n=4 tag=4 | fb32 seg=0 cyc=0 n=5 tag=5 | fb32 seg=0 cyc=0 n=6 tag=6 | fb32 seg=0 cyc=0 n=7 tag=7",
        "  T7: tracker.size() = 266240 (expected 0 after drain)",
        "  T7: post-drain heap grew 76042KB across the soak (expected < 1024KB)"
    ],
    "soak-retain": [
        "FAIL T7",
        "  T7: FastBit1024 image cycle 0 did not drain to 0 (live=3000; clone / deserialize / serialize results retained); survivors: 3000 survivors (fb32=0 fb1024=0 img=3000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit1024 image cycle 1 did not drain to 0 (live=6000; clone / deserialize / serialize results retained); survivors: 6000 survivors (fb32=0 fb1024=0 img=6000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit1024 image cycle 2 did not drain to 0 (live=9000; clone / deserialize / serialize results retained); survivors: 9000 survivors (fb32=0 fb1024=0 img=9000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit1024 image cycle 3 did not drain to 0 (live=12000; clone / deserialize / serialize results retained); survivors: 12000 survivors (fb32=0 fb1024=0 img=12000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit1024 image cycle 4 did not drain to 0 (live=15000; clone / deserialize / serialize results retained); survivors: 15000 survivors (fb32=0 fb1024=0 img=15000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit64 retention cycle 0 did not drain to 0 (live=15000; clone / serialize / deserialize / toArray results retained); survivors: 15000 survivors (fb32=0 fb1024=0 img=15000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit64 retention cycle 1 did not drain to 0 (live=15000; clone / serialize / deserialize / toArray results retained); survivors: 15000 survivors (fb32=0 fb1024=0 img=15000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit64 retention cycle 2 did not drain to 0 (live=15000; clone / serialize / deserialize / toArray results retained); survivors: 15000 survivors (fb32=0 fb1024=0 img=15000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit64 retention cycle 3 did not drain to 0 (live=15000; clone / serialize / deserialize / toArray results retained); survivors: 15000 survivors (fb32=0 fb1024=0 img=15000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: FastBit64 retention cycle 4 did not drain to 0 (live=15000; clone / serialize / deserialize / toArray results retained); survivors: 15000 survivors (fb32=0 fb1024=0 img=15000 fb64=0 other=0); first 8: img cyc=0 k=0 clone tag=16777216 | img cyc=0 k=0 deserialize tag=16777217 | img cyc=0 k=0 serialize tag=16777218 | img cyc=0 k=1 clone tag=16777219 | img cyc=0 k=1 deserialize tag=16777220 | img cyc=0 k=1 serialize tag=16777221 | img cyc=0 k=2 clone tag=16777222 | img cyc=0 k=2 deserialize tag=16777223",
        "  T7: tracker.size() = 15000 (expected 0 after drain)",
        "  T7: post-drain heap grew 12483KB across the soak (expected < 1024KB)"
    ]
};

// ---------------------------------------------------------------------------
// Rows. Expected values come from the plan (PLAN-G1 A1-A4 + ADDENDUM A1) and the
// captured FAIL blocks above, never from running the new expects.
// ---------------------------------------------------------------------------
const NAMES = ['foreach-closure', 'budget-major', 'bop-box', 'soak-stash', 'soak-retain'];
const TIER = { 'foreach-closure': 'T6', 'budget-major': 'T6', 'bop-box': 'T6', 'soak-stash': 'T7', 'soak-retain': 'T7' };
const CONTROLS = C.CONTROLS;
const V8_MAJOR = Number(process.versions.v8.split('.')[0]);
const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = join(HERE, 'torture', 'controls-runner.mjs');
const FIXTURE = join(HERE, 'fixtures', 'grandchild-crash.cjs');
const HANG = join(HERE, 'fixtures', 'hang.cjs');
const TORTURE_FLAGS = ['--allow-natives-syntax', '--expose-gc', '--min-semi-space-size=4', '--max-semi-space-size=4'];
const OLD_V8 = V8_MAJOR < 11 ? 'V8 ' + process.versions.v8 + ' < 11 (Node 18 leg): torture needs Node 20+' : false;
const OLD_T6 = V8_MAJOR < 14 ? 'V8 ' + process.versions.v8 + ' < 14: T6 does not run here (CI-5 floor)' : false;
const RUNNER_CAP_MS = 720000; // CONTROL_CAP_MS (600000, pinned below) + 120000

const block = (name) => FIX[name].join('\n') + '\n';
const clean = (re) => new RegExp(re.source, re.flags.replace(/[gy]/g, ''));
const hit = (re, s) => clean(re).test(s);
const expectOf = (name) => {
    const e = CONTROLS[name] && CONTROLS[name].expect;
    assert.ok(e instanceof RegExp, '[control ' + name + '] has no RegExp expect (F1: any failure reads ok)');
    return e;
};
// insert one extra indented line right after the "FAIL <tier>" line
const withLine = (name, line) => { const L = FIX[name].slice(); L.splice(1, 0, '  ' + line); return L.join('\n') + '\n'; };

// U1/U2: named timeout first, then spawn error, then signal.
function capped(args, env, cap, bin = process.execPath) {
    const r = spawnSync(bin, args, { env, encoding: 'utf8', timeout: cap, killSignal: 'SIGKILL', maxBuffer: 1 << 26 });
    if (r.error && r.error.code === 'ETIMEDOUT') assert.fail('timed out after ' + cap + ' ms');
    assert.strictEqual(r.error, undefined, 'spawn error: ' + (r.error && r.error.message));
    assert.strictEqual(r.signal, null, 'killed by signal ' + r.signal);
    return r;
}
function childEnv(extra) {
    const env = { ...process.env };
    for (const k of ['NODE_OPTIONS', 'TORTURE_SEED', 'TORTURE_CONTROL', 'TORTURE_FAST', 'FASTBIT_CONTROL_CAP_MS', 'FASTBIT_CRASH_SCRIPT', 'FASTBIT_CRASH_MARK']) delete env[k];
    return { ...env, ...extra };
}


describe('A1 matcher: every non-cheap control carries an exclusive expect', () => {
    it('FOREIGN is frozen and holds no line of a SIGTERM cap', () => {
        assert.ok(Object.isFrozen(FOREIGN));
        assert.deepStrictEqual(FOREIGN.filter((f) => /SIGTERM|ETIMEDOUT/.test(f)), []);
    });
    for (const name of NAMES) {
        it(name + ': expect is a RegExp and matches its own captured FAIL block (+ MEASURE preamble)', { timeout: 60000 }, () => {
            const e = expectOf(name);
            assert.ok(hit(e, block(name)), 'own block rejected');
            assert.ok(hit(e, 'MEASURE T6 something = 0.000 B/op\n' + block(name)), 'own block rejected after a MEASURE preamble');
        });
        it(name + ': rejects '+ FOREIGN.length + ' foreign lines added to its own block, and ""', { timeout: 60000 }, () => {
            const e = expectOf(name);
            assert.ok(!hit(e, ''), 'accepts empty stderr');
            for (const f of FOREIGN) assert.ok(!hit(e, withLine(name, f)), 'accepted foreign line: ' + f);
            // a foreign line at the END of the block too
            for (const f of FOREIGN) assert.ok(!hit(e, block(name) + '  ' + f + '\n'), 'accepted trailing foreign line: ' + f);
        });
        it(name + ': foreign-only stderr (FAIL <tier> + one foreign line) does not match', { timeout: 60000 }, () => {
            const e = expectOf(name);
            for (const f of FOREIGN) assert.ok(!hit(e, 'FAIL ' + TIER[name] + '\n  ' + f + '\n'), 'matched foreign-only: ' + f);
        });
    }

    it('extra teeth: budget-major major=3 and foreach-closure churned NaN are rejected', () => {
        assert.ok(!hit(expectOf('budget-major'), block('budget-major').replace('major=4', 'major=3')));
        assert.ok(!hit(expectOf('foreach-closure'), block('foreach-closure').replace('churned 50', 'churned NaN')));
    });

    it('extra teeth: bop-box minus ANY one of the 28 captured rows is rejected (28/28)', { timeout: 60000 }, () => {
        const e = expectOf('bop-box');
        const rows = FIX['bop-box'].length - 1;
        assert.strictEqual(rows, 28, 'fixture row count');
        for (let i = 1; i <= rows; i++) {
            const L = FIX['bop-box'].slice(); const gone = L.splice(i, 1)[0];
            assert.ok(!hit(e, L.join('\n') + '\n'), 'accepted without row: ' + gone);
        }
    });

    it('extra teeth: bop-box plus a 29th row is rejected', () => {
        assert.ok(!hit(expectOf('bop-box'), withLine('bop-box', 'T6 FB1024: free slot 7 (word 0) = 16.000 B/op, valid=5 (expected < 0.1, >= 3 valid)')));
    });

    it('extra teeth: bop-box row below the box threshold (0.000 B/op) or valid=2 is rejected', () => {
        const e = expectOf('bop-box');
        const L = FIX['bop-box'];
        assert.ok(!hit(e, block('bop-box').replace('SIGNED lane 0 = 16.000', 'SIGNED lane 0 = 0.000')), 'accepted a 0.000 row');
        assert.ok(!hit(e, block('bop-box').replace('SIGNED lane 0 = 16.000 B/op, valid=5', 'SIGNED lane 0 = 16.000 B/op, valid=2')), 'accepted valid=2');
        assert.ok(L.length === 29);
    });

    it('extra teeth: soak-stash minus segment 3, and one survivor img=1, are rejected', () => {
        const e = expectOf('soak-stash');
        const noSeg3 = FIX['soak-stash'].filter((l) => !l.startsWith('  T7: segment 3 did not drain'));
        assert.strictEqual(noSeg3.length, FIX['soak-stash'].length - 1, 'fixture has exactly one segment-3 line');
        assert.ok(!hit(e, noSeg3.join('\n') + '\n'), 'accepted without segment 3');
        const L = FIX['soak-stash'].slice();
        L[1] = L[1].replace('img=0 fb64=0 other=0', 'img=1 fb64=0 other=0');
        assert.notStrictEqual(L[1], FIX['soak-stash'][1]);
        assert.ok(!hit(e, L.join('\n') + '\n'), 'accepted a survivor with img=1');
    });

    it('extra teeth: soak-retain plus a segment-drain line is rejected', () => {
        assert.ok(!hit(expectOf('soak-retain'), withLine('soak-retain', 'T7: segment 0 did not drain to 0 (live=1); survivors: 1 survivors (fb32=1 fb1024=0 img=0 fb64=0 other=0)')));
    });

    it('fixture sanity: the 28 bop-box rows are exactly the 18 harness-derived prefixes + 10 literal FB1024 rows', () => {
        const rows = FIX['bop-box'].slice(1);
        const want = [];
        LANE_NAMES.forEach((n, i) => want.push('T6 B/op: ' + (LANE_SIGNED[i] ? 'SIGNED' : 'unsigned') + ' lane ' + n));
        for (const t of ['T6 S4: lane ', 'T6 S5: lane ']) for (const n of LANE_NAMES) want.push(t + n);
        for (const w of want) assert.ok(rows.some((r) => r.startsWith('  ' + w + ' = ')), 'fixture lacks ' + w);
        assert.strictEqual(want.length, 18);
        assert.strictEqual(rows.length - 18, 10);
    });

    it('BOP_BOX_PREFIXES is the 28 captured row prefixes in order, BOP_BOX_ROWS the last 10 (frozen)', () => {
        const cap = FIX['bop-box'].slice(1).map((l) => l.replace(/^ {2}/, '').split(' = ')[0]);
        assert.strictEqual(cap.length, 28);
        assert.ok(Array.isArray(C.BOP_BOX_PREFIXES) && Object.isFrozen(C.BOP_BOX_PREFIXES), 'BOP_BOX_PREFIXES missing or not frozen');
        assert.ok(Array.isArray(C.BOP_BOX_ROWS) && Object.isFrozen(C.BOP_BOX_ROWS), 'BOP_BOX_ROWS missing or not frozen');
        assert.deepStrictEqual([...C.BOP_BOX_PREFIXES], cap);
        assert.deepStrictEqual([...C.BOP_BOX_ROWS], cap.slice(18));
    });

    it('CONTROL_CAP_MS is the nominal 600000 (T6Floor / A3 outer caps of 720000 assume it)', () => {
        assert.strictEqual(C.CONTROL_CAP_MS, 600000);
    });

    // ---- az C1: volume-scaled cap (R1). Expected values are max(600000, segments x 60000) by hand.
    it('az C1: SOAK_SEG_BUDGET_MS is 60000 (HEAD: not exported)', () => {
        assert.strictEqual(C.SOAK_SEG_BUDGET_MS, 60000);
    });
    it('az C1: controlCapMs table (the 16 / 64 rows fail on a flat 600000; every row fails on HEAD: no export)', () => {
        assert.strictEqual(typeof C.controlCapMs, 'function', 'controlCapMs not exported');
        const rows = [
            [['T7'], 4, 600000],          // 4 x 60000 = 240000 < floor
            [['T7'], 16, 960000],         // 16 x 60000
            [['T7'], 64, 3840000],        // 64 x 60000
            [['T6'], 16, 600000],         // no T7 -> flat
            [['T6', 'T7'], 16, 960000],   // includes T7
            [['T7'], 0, 600000]           // invalid TORTURE_SOAK_CYCLES -> floor
        ];
        for (const [t, seg, want] of rows) assert.strictEqual(C.controlCapMs(t, seg), want, JSON.stringify(t) + ' x ' + seg);
    });
    it('az C1: SOAK_SEGMENTS is exported (HEAD: module-private)', () => {
        assert.ok(Number.isInteger(C.SOAK_SEGMENTS) && C.SOAK_SEGMENTS >= 0, 'SOAK_SEGMENTS = ' + C.SOAK_SEGMENTS);
    });

    // ---- az C4 (NIT m1): NO_FOREIGN's unique job. The segment-0 line's "; first 8:" tail is free text, so only
    // NO_FOREIGN can reject a foreign token placed there. Fails if NO_FOREIGN is dropped from exclusiveExpect.
    it('az C4: soak-stash with each of the 7 FOREIGN tokens inside the segment-0 "; first 8:" tail is rejected (7/7)', { timeout: 60000 }, () => {
        const e = expectOf('soak-stash');
        const tokens = ['child spawn error', 'timed out', 'ETIMEDOUT', 'threw', 'THROW:', 'child exited', 'green expected-red'];
        assert.ok(hit(e, block('soak-stash')), 'own block rejected (control)');
        assert.ok(FIX['soak-stash'][1].includes('; first 8: '), 'fixture segment-0 line has a first-8 tail');
        let n = 0;
        for (const tok of tokens) {
            const L = FIX['soak-stash'].slice();
            L[1] = L[1] + ' | ' + tok;
            assert.ok(!hit(e, L.join('\n') + '\n'), 'accepted foreign token in the tail: ' + tok);
            n++;
        }
        assert.strictEqual(n, 7);
    });

    // ---- az C5 (NIT m4): a duplicated bop-box row (adjacent, and at the end) must be rejected, 28/28 each.
    // Fails if the per-prefix "no second occurrence" lookahead in BOP_BOX_EXPECT is dropped.
    it('az C5: bop-box with any one of its 28 rows duplicated (adjacent copy, end copy) is rejected (28/28 each)', { timeout: 60000 }, () => {
        const e = expectOf('bop-box');
        const rows = FIX['bop-box'].length - 1;
        assert.strictEqual(rows, 28, 'fixture row count');
        for (let i = 1; i <= rows; i++) {
            const adj = FIX['bop-box'].slice(); adj.splice(i, 0, FIX['bop-box'][i]);
            assert.ok(!hit(e, adj.join('\n') + '\n'), 'accepted adjacent duplicate of row ' + i + ': ' + FIX['bop-box'][i]);
            const end = FIX['bop-box'].slice(); end.push(FIX['bop-box'][i]);
            assert.ok(!hit(e, end.join('\n') + '\n'), 'accepted end duplicate of row ' + i + ': ' + FIX['bop-box'][i]);
        }
    });

    // ---- az C6 (NIT m5): exclusive expects carry no flags (so the leading ^ is the start of the whole stderr and
    // the lookaheads scan all of it), and a foreign indented line BEFORE "FAIL <tier>" is still rejected.
    // Fails if an `m` flag is added or NO_FOREIGN is anchored after the FAIL line.
    it('az C6: the 5 exclusive expects have flags === ""', () => {
        for (const n of NAMES) assert.strictEqual(expectOf(n).flags, '', n + ' flags');
    });
    it('az C6: a foreign indented line BEFORE the FAIL line is rejected (5/5)', { timeout: 60000 }, () => {
        const line = '  ' + FOREIGN[0];
        assert.match(line, /timed out/);
        let n = 0;
        for (const name of NAMES) {
            assert.ok(hit(expectOf(name), block(name)), name + ' own block rejected (control)');
            assert.ok(!hit(expectOf(name), line + '\n' + block(name)), name + ' accepted a foreign line before FAIL');
            n++;
        }
        assert.strictEqual(n, 5);
    });
});

// ---------------------------------------------------------------------------
// az C2: ceiling tie (cross-file). soak-lane.mjs's nightly ceiling x the per-segment budget must stay under the
// soakcontrols step's timeout-minutes in soak-nightly.yml. Fails if the ceiling or the budget is raised past it.
// ---------------------------------------------------------------------------
describe('az C2 ceiling tie', () => {
    it('parseNightlyCycles accepts 16384 and rejects 17408 (HEAD: 17408 is accepted)', () => {
        assert.strictEqual(parseNightlyCycles('16384'), 16384);
        assert.strictEqual(parseNightlyCycles('17408'), null);
    });
    it('controlCapMs(["T7"], ceiling / 1024) < the soakcontrols step timeout-minutes x 60000', () => {
        const yml = readFileSync(join(HERE, '..', '.github', 'workflows', 'soak-nightly.yml'), 'utf8');
        const i = yml.indexOf('id: soakcontrols');
        assert.ok(i >= 0, 'no step with id: soakcontrols');
        const rest = yml.slice(i);
        const end = rest.search(/\n {6}- name:/);
        const stepText = end < 0 ? rest : rest.slice(0, end);
        const m = /\n\s*timeout-minutes:\s*(\d+)\b/.exec(stepText);
        assert.ok(m, 'soakcontrols step has no timeout-minutes');
        const stepMs = Number(m[1]) * 60000;
        assert.strictEqual(typeof C.controlCapMs, 'function', 'controlCapMs not exported');
        const cap = C.controlCapMs(['T7'], 16384 / 1024);
        assert.ok(cap < stepMs, 'cap ' + cap + ' ms >= step ' + stepMs + ' ms');
    });
});

// ---------------------------------------------------------------------------
// A4 census. The predicate is local (independent of the coder's).
// ---------------------------------------------------------------------------
const lackingExpect = (controls) => Object.keys(controls).filter((n) => controls[n].cheap !== true && !(controls[n].expect instanceof RegExp));
const cheapNoExpect = (controls) => Object.keys(controls).filter((n) => controls[n].cheap === true && controls[n].expect === undefined);

describe('A4 census', () => {
    it('must-fail: the predicate flags a synthetic non-cheap control without expect', () => {
        assert.deepStrictEqual(lackingExpect({ x: { tiers: ['T6'], cheap: false } }), ['x']);
        assert.deepStrictEqual(lackingExpect({ x: { tiers: ['T6'], cheap: false, expect: /y/ } }), []);
    });
    it('exported predicates: must-fail on the synthetic table, and nonCheapNoExpect(CONTROLS) is []', () => {
        assert.strictEqual(typeof C.nonCheapNoExpect, 'function', 'nonCheapNoExpect not exported');
        assert.strictEqual(typeof C.cheapNoExpect, 'function', 'cheapNoExpect not exported');
        assert.deepStrictEqual(C.nonCheapNoExpect({ x: { tiers: ['T6'], cheap: false } }), ['x']);
        assert.deepStrictEqual(C.nonCheapNoExpect({ x: { tiers: ['T6'], cheap: false, expect: /y/ } }), []);
        assert.deepStrictEqual(C.nonCheapNoExpect(CONTROLS), []);
        assert.deepStrictEqual([...C.cheapNoExpect(CONTROLS)].sort(), cheapNoExpect(CONTROLS).sort());
    });
    it('non-cheap controls lacking a RegExp expect: none (HEAD: the 5 F1 controls)', () => {
        assert.deepStrictEqual(lackingExpect(CONTROLS), []);
        for (const n of NAMES) assert.strictEqual(CONTROLS[n].cheap, false, n + ' should be non-cheap');
    });
    it('cheap no-expect set equals the frozen CHEAP_NO_EXPECT (18 names; can only shrink)', () => {
        assert.ok(C.CHEAP_NO_EXPECT, 'CHEAP_NO_EXPECT not exported');
        const frozen = [...C.CHEAP_NO_EXPECT].sort();
        assert.strictEqual(frozen.length, 18);
        assert.deepStrictEqual(cheapNoExpect(CONTROLS).sort(), frozen);
    });
    it('every non-cheap expect rejects "" and each foreign-only stderr (coverage floor: >= 5 controls)', { timeout: 60000 }, () => {
        let n = 0;
        for (const name of Object.keys(CONTROLS)) {
            const c = CONTROLS[name];
            if (c.cheap === true || !(c.expect instanceof RegExp)) continue;
            n++;
            assert.ok(!hit(c.expect, ''), name + ' accepts empty stderr');
            for (const t of c.tiers) for (const f of FOREIGN) assert.ok(!hit(c.expect, 'FAIL ' + t + '\n  ' + f + '\n'), name + ' matched foreign-only: ' + f);
        }
        assert.ok(n >= 5, 'only ' + n + ' non-cheap expects checked');
    });
});

// ---------------------------------------------------------------------------
// A2 runner cap (V8 >= 11): soak-stash cannot finish in 2000 ms.
// The mapper-dedup rows run on every Node: a --require hook stops the child
// before torture.mjs starts. mapper-dedup is T4 only (no d8, no nodeFlags), so the
// runner never skips it, and an unhooked child ends by itself.
// ---------------------------------------------------------------------------
function hookEnv(dir, body, env, control = 'mapper-dedup') {
    const hook = join(dir, 'hook.cjs');
    writeFileSync(hook, "if (process.env.TORTURE_CONTROL === '" + control + "') {\n" + body + '\n}\n');
    return childEnv({ NODE_OPTIONS: '--require=' + JSON.stringify(hook), ...env });
}
const HOOKED = [...TORTURE_FLAGS, RUNNER, 'mapper-dedup'];
const runHooked = (dir, body, env, control) => capped(HOOKED, hookEnv(dir, body, env, control), 60000);
// the bounded wait only keeps torture.mjs from starting first
const SELF_KILL = "process.kill(process.pid, 'SIGKILL');\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);";
// 120 indented lines, then one unindented (a fail block, then a MEASURE line)
const markedLines = (pad) => [...Array.from({ length: 120 }, (_, i) => '  MARK ' + i + pad), 'MEASURE MARK 120' + pad];
const writeThen = (lines, end) => "require('node:fs').writeFileSync(2, " + JSON.stringify(lines.join('\n') + '\n') + ');\n' + end;
const printedLines = (text) => text.split('\n').filter((l) => l.startsWith('  stderr: ') && l.includes('MARK ')).map((l) => l.slice(10));
describe('A2 controls-runner cap', () => {
    it('FASTBIT_CONTROL_CAP_MS=2000 soak-stash -> named "timed out after 2000 ms -> BAD", exit 1, wall < 15000', { skip: OLD_V8, timeout: 130000 }, () => {
        const t0 = Date.now();
        const r = capped([...TORTURE_FLAGS, RUNNER, 'soak-stash'], childEnv({ FASTBIT_CONTROL_CAP_MS: '2000' }), 120000);
        const wall = Date.now() - t0;
        assert.match(r.stderr, /\[control soak-stash\] timed out after 2000 ms -> BAD/);
        assert.strictEqual(r.status, 1, 'want exit 1; ' + childDiag(r));
        assert.ok(wall < 15000, 'wall ' + wall + ' ms (want < 15000)');
    });
    for (const bad of ['abc', '0', '', '1e3', '-5', '1234567890']) {
        it('FASTBIT_CONTROL_CAP_MS=' + JSON.stringify(bad) + ' -> exit 2 with a named message', { skip: OLD_V8, timeout: 70000 }, () => {
            const r = capped([...TORTURE_FLAGS, RUNNER, 'soak-stash'], childEnv({ FASTBIT_CONTROL_CAP_MS: bad }), 60000);
            assert.strictEqual(r.status, 2, 'want exit 2; ' + childDiag(r));
            assert.match(r.stderr, /FASTBIT_CONTROL_CAP_MS/);
        });
    }
    it('a control child that ignores SIGTERM is killed at the cap: named timeout, exit 1, wall < child life', { timeout: 130000 }, (t) => {
        const dir = mkdtempSync(join(tmpdir(), 'fb-cap-kill-'));
        try {
            // rungs of [cap, child life] ms; the second runs only when the child was capped before it was
            // armed (SIGTERM ignored and survived once). The child ends by itself after its life, so a cap
            // that does not kill it shows as wall >= life and leaves no orphan.
            for (const [cap, life] of [[1500, 12000], [6000, 24000]]) {
                const armed = join(dir, 'armed-' + cap + '.pid');
                const t0 = performance.now();
                const r = runHooked(dir, 'require(' + JSON.stringify(HANG) + ');',
                    { FASTBIT_CONTROL_CAP_MS: String(cap), HANG_IGNORE_TERM: '1', HANG_MS: String(life), HANG_PIDFILE: armed });
                const ms = performance.now() - t0;
                assert.ok(ms < life, 'the child outlived the ' + cap + ' ms cap: wall ' + ms.toFixed(0) + ' ms, child life ' + life + ' ms; ' + childDiag(r));
                assert.match(r.stderr, new RegExp('^\\[control mapper-dedup\\] timed out after ' + cap + ' ms -> BAD$', 'm'), childDiag(r));
                assert.strictEqual(r.status, 1, 'want exit 1; ' + childDiag(r));
                if (existsSync(armed)) {
                    const pid = Number(readFileSync(armed, 'utf8'));
                    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, 'capped child ' + pid + ' must be gone');
                    return;
                }
                t.diagnostic('not armed: the child was capped at ' + cap + ' ms before it ignored SIGTERM');
            }
            assert.fail('coverage: the child was never armed, not even at a 6000 ms cap');
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('a control child that dies by SIGKILL before the cap is "killed by signal SIGKILL", not a timeout', { timeout: 70000 }, () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb-cap-kill-'));
        try {
            const r = runHooked(dir, SELF_KILL, {});
            assert.match(r.stderr, /^\[control mapper-dedup\] killed by signal SIGKILL -> BAD$/m, childDiag(r));
            assert.strictEqual(r.status, 1, 'want exit 1; ' + childDiag(r));
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    for (const [how, end, verdict] of [
        ['exits 1', 'process.exit(1);', 'exit=1 tiers=T4 -> BAD'],
        ['dies by SIGKILL', SELF_KILL, 'killed by signal SIGKILL -> BAD']
    ]) {
        it('a BAD control child that writes 121 stderr lines and ' + how + ': the runner prints every line, in order', { timeout: 70000 }, () => {
            const dir = mkdtempSync(join(tmpdir(), 'fb-bad-stderr-'));
            try {
                const lines = markedLines('');
                const r = runHooked(dir, writeThen(lines, end), {});
                assert.ok(r.stderr.includes('[control mapper-dedup] ' + verdict + '\n'), childDiag(r));
                assert.deepStrictEqual(printedLines(r.stderr), lines);
                assert.ok(!r.stderr.includes('more)'), childDiag(r));
                assert.strictEqual(r.status, 1, 'want exit 1; ' + childDiag(r));
            } finally { rmSync(dir, { recursive: true, force: true }); }
        });
    }
    // The pipe is full until the reader wakes, so a runner that ends by process.exit loses the rest. A runner that
    // starts after the reader woke can only hide that, never fail a correct one.
    it('a slow reader of the runner stderr still gets every line and the closing line', { skip: process.platform === 'win32' ? 'win32: needs /bin/sh' : false, timeout: 70000 }, () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb-bad-stderr-'));
        try {
            const lines = markedLines(' ' + 'x'.repeat(4000));
            const sh = '"$@" 2>&1 >/dev/null | { sleep 3; cat; }';
            const r = capped(['-c', sh, 'sh', process.execPath, ...HOOKED], hookEnv(dir, writeThen(lines, 'process.exit(1);'), {}), 60000, '/bin/sh');
            const got = printedLines(r.stdout);
            assert.strictEqual(got.length, lines.length, 'lines that arrived; last: ' + r.stdout.slice(-80));
            assert.ok(got.every((l, i) => l === lines[i]), 'a line was cut or out of order');
            assert.match(r.stdout, /\n\d+ control\(s\) misbehaved\n$/);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    for (const [how, end, verdict] of [
        ['exits 1', 'process.exit(1);', 'exit=1 -> BAD'],
        ['dies by SIGKILL', SELF_KILL, 'killed by signal SIGKILL -> BAD']
    ]) {
        it('the does-not-exist probe that ' + how + ' is BAD and its stderr is printed', { timeout: 70000 }, () => {
            const dir = mkdtempSync(join(tmpdir(), 'fb-bad-stderr-'));
            try {
                const r = runHooked(dir, writeThen(['MARK probe'], end), {}, 'does-not-exist');
                assert.ok(r.stderr.includes('[control does-not-exist] ' + verdict + '\n'), childDiag(r));
                assert.deepStrictEqual(printedLines(r.stderr), ['MARK probe']);
                assert.strictEqual(r.status, 1, 'want exit 1; ' + childDiag(r));
            } finally { rmSync(dir, { recursive: true, force: true }); }
        });
    }
});

// ---------------------------------------------------------------------------
// A3 real grandchild crash (V8 >= 14): t6-fb64-noinline.mjs exits 70 -> "child
// exited 70" -> FAIL T6 with a foreign line -> bop-box must read BAD.
// ---------------------------------------------------------------------------
describe('A3 crashed grandchild', () => {
    it('fixture is inert when its selector is unset or different (exit 0, no mark)', { timeout: 60000 }, () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb-crash-inert-'));
        try {
            const mark = join(dir, 'mark');
            for (const sel of [{}, { FASTBIT_CRASH_SCRIPT: 'some-other-script.mjs' }]) {
                const r = capped(['--require', FIXTURE, '-e', '1'], childEnv({ FASTBIT_CRASH_MARK: mark, ...sel }), 30000);
                assert.strictEqual(r.status, 0, 'fixture not inert: exit ' + r.status);
            }
            assert.strictEqual(existsSync(mark), false, 'inert fixture wrote a mark');
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('fixture crashes (exit 70, one pid) only the selected script', { timeout: 60000 }, () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb-crash-hit-'));
        try {
            const mark = join(dir, 'mark');
            const script = join(dir, 'victim.mjs');
            writeFileSync(script, 'process.stdout.write("alive\\n");\n');
            const r = capped(['--require', FIXTURE, script], childEnv({ FASTBIT_CRASH_SCRIPT: 'victim.mjs', FASTBIT_CRASH_MARK: mark }), 30000);
            assert.strictEqual(r.status, 70);
            assert.strictEqual(r.stdout, '');
            assert.strictEqual(readFileSync(mark, 'utf8').trim().split('\n').length, 1);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('bop-box with t6-fb64-noinline.mjs crashed -> "-> BAD", exit 1, exactly one crash mark', { skip: OLD_T6, timeout: RUNNER_CAP_MS + 10000 }, () => {
        const dir = mkdtempSync(join(tmpdir(), 'fb-crash-run-'));
        try {
            const mark = join(dir, 'mark');
            const env = childEnv({ NODE_OPTIONS: '--require ' + FIXTURE, FASTBIT_CRASH_SCRIPT: 't6-fb64-noinline.mjs', FASTBIT_CRASH_MARK: mark });
            const r = capped([...TORTURE_FLAGS, RUNNER, 'bop-box'], env, RUNNER_CAP_MS);
            assert.match(r.stderr, /\[control bop-box\] exit=1 tiers=T6 -> BAD/, childDiag(r));
            assert.strictEqual(r.status, 1);
            assert.strictEqual(existsSync(mark), true, 'the crash fixture never fired');
            const pids = readFileSync(mark, 'utf8').trim().split('\n');
            assert.strictEqual(pids.length, 1, 'crash marks: ' + pids.join(','));
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
});

// ---------------------------------------------------------------------------
// az C3: runner --caps mode prints each control's cap to stderr and exits 0 without spawning anything.
// Must-fail: HEAD's runner exits 2 on `--caps` (unknown control "--caps").
// ---------------------------------------------------------------------------
function capsEnv(extra, unset) {
    const env = childEnv(extra);
    for (const k of unset || []) delete env[k];
    return env;
}
const capsRun = (args, env) => capped([...TORTURE_FLAGS, RUNNER, '--caps', ...args], env, 30000);
describe('az C3 controls-runner --caps', () => {
    it('TORTURE_SOAK_CYCLES=16384 soak-stash soak-retain bop-box -> exactly 3 lines, exit 0', { skip: OLD_V8, timeout: 40000 }, () => {
        const r = capsRun(['soak-stash', 'soak-retain', 'bop-box'], capsEnv({ TORTURE_SOAK_CYCLES: '16384' }));
        assert.strictEqual(r.status, 0, childDiag(r));
        assert.deepStrictEqual(r.stderr.split('\n').filter((l) => l !== ''), [
            '[control soak-stash] cap 960000 ms',    // 16 x 60000
            '[control soak-retain] cap 960000 ms',
            '[control bop-box] cap 600000 ms'        // T6 only -> flat
        ]);
    });
    it('TORTURE_SOAK_CYCLES unset soak-stash -> 600000 (4 default segments x 60000 < floor)', { skip: OLD_V8, timeout: 40000 }, () => {
        const r = capsRun(['soak-stash'], capsEnv({}, ['TORTURE_SOAK_CYCLES']));
        assert.strictEqual(r.status, 0, childDiag(r));
        assert.deepStrictEqual(r.stderr.split('\n').filter((l) => l !== ''), ['[control soak-stash] cap 600000 ms']);
    });
    for (const ov of ['2000', '1200000']) {
        it('FASTBIT_CONTROL_CAP_MS=' + ov + ' replaces the computed cap (R3, lower and raise)', { skip: OLD_V8, timeout: 40000 }, () => {
            const r = capsRun(['soak-stash'], capsEnv({ TORTURE_SOAK_CYCLES: '16384', FASTBIT_CONTROL_CAP_MS: ov }));
            assert.strictEqual(r.status, 0, childDiag(r));
            assert.deepStrictEqual(r.stderr.split('\n').filter((l) => l !== ''), ['[control soak-stash] cap ' + ov + ' ms']);
        });
    }
    it('--caps nope -> exit 2 naming the control', { skip: OLD_V8, timeout: 40000 }, () => {
        const r = capsRun(['nope'], capsEnv({}));
        assert.strictEqual(r.status, 2, childDiag(r));
        assert.match(r.stderr, /unknown control "nope"/);
    });
    it('no names -> one line per CONTROL_NAMES entry in order, exit 0, wall < 10 s (nothing spawns)', { skip: OLD_V8, timeout: 40000 }, () => {
        const t0 = Date.now();
        const r = capsRun([], capsEnv({}, ['TORTURE_SOAK_CYCLES']));
        const wall = Date.now() - t0;
        assert.strictEqual(r.status, 0, childDiag(r));
        const lines = r.stderr.split('\n').filter((l) => l !== '');
        const names = Object.keys(CONTROLS);
        assert.ok(names.length >= 5);
        assert.strictEqual(lines.length, names.length);
        names.forEach((n, i) => assert.match(lines[i], new RegExp('^\\[control ' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\] cap \\d+ ms$')));
        assert.ok(wall < 10000, 'wall ' + wall + ' ms (want < 10000)');
    });
});

// ---------------------------------------------------------------------------
// bc U1 (PLAN-bc task 6): fb64-sab-flip. The new writer at hold 0 never stores the invalid word, so the
// row reads dwell 0 / mixed 0 and the reread control stays at 0 up to the 1024-chunk cap. Expected lines
// are written from the plan.
// ---------------------------------------------------------------------------
const SAB_INC = '  T3: FB64 SAB coverage: INCONCLUSIVE -- the reread control failed open 0 times in 1024 chunk(s) of 20000 calls (need >= 20; 20480000 accepted): the race was not shown hit -- fail closed';
const sabDwell = (neg, mixed) => '  T3: FB64 SAB coverage: writer dwell -- ' + neg + ' of 200000 sampled reads saw the invalid high word, ' + mixed + ' of 20 bursts saw both values (need >= 20000 and >= 1) -- fail closed';
const flipBlock = (...lines) => ['FAIL T3', ...lines].join('\n') + '\n';
const FLIP_OK = flipBlock(sabDwell(0, 0), SAB_INC);
// the f252867 expect, embedded so the old block has a must-accept side
const FLIP_F252867 = /^(?![\s\S]*FB64 SAB: \d+ fail-open)[\s\S]*T3: FB64 SAB coverage: writer dwell -- \d+ of 200000 sampled reads saw the invalid high word, \d+ of 20 bursts saw both values \(need >= 20000 and >= 1\) -- fail closed/;
// cut from a TORTURE_CONTROL=fb64-sab-flip TORTURE_FAST=1 run of the f252867 build (burst bc, TASK 0)
const FLIP_OLD = flipBlock('  T3: FB64 SAB coverage: writer dwell -- 1341 of 200000 sampled reads saw the invalid high word, 18 of 20 bursts saw both values (need >= 20000 and >= 1) -- fail closed');

describe('bc fb64-sab-flip expect', () => {
    const flip = () => expectOf('fb64-sab-flip');
    it('accepts the 0 / 0 block with the INCONCLUSIVE line, also with another T3 row beside it (regression pin)', () => {
        assert.ok(hit(flip(), FLIP_OK));
        assert.ok(hit(flip(), flipBlock(sabDwell(0, 0), SAB_INC, '  T3: some other row')), 'the expect must stay non-exclusive');
    });
    it('rejects the f252867 old-writer block, which the f252867 expect accepts', () => {
        assert.ok(hit(FLIP_F252867, FLIP_OLD), 'the captured old block is not an old-expect match');
        assert.ok(!hit(flip(), FLIP_OLD), 'accepted the old writer');
    });
    it('rejects dwell 1 of 200000, mixed 1 of 20, and a missing INCONCLUSIVE line', () => {
        assert.ok(!hit(flip(), flipBlock(sabDwell(1, 0), SAB_INC)), 'accepted 1 of 200000');
        assert.ok(!hit(flip(), flipBlock(sabDwell(0, 1), SAB_INC)), 'accepted 1 of 20');
        assert.ok(!hit(flip(), flipBlock(sabDwell(0, 0))), 'accepted without the INCONCLUSIVE line');
    });
    it('rejects a shipped fail-open line and a GREEN-only stderr (regression pin)', () => {
        assert.ok(!hit(flip(), FLIP_OK + '  T3: FB64 SAB: 3 fail-open(s) by the shipped class (x)\n'));
        assert.ok(!hit(flip(), 'control "fb64-sab-flip" left T3 GREEN (decorative gate)\n'));
    });
});

// ---------------------------------------------------------------------------
// bc U2 (PLAN-bc task 7): a runner BAD text is shown whole. The text is built as controls-runner.mjs
// builds it, from the captured stderr (one foreign line first, then the 28 rows).
// ---------------------------------------------------------------------------
describe('bc childDiag shows the whole stderr', () => {
    it('the foreign line is in childDiag(r) and is cut off by a 600-character tail', () => {
        const child = readFileSync(join(HERE, 'fixtures', 'controls-bad-stderr.txt'), 'utf8');
        const rows = C.badStderrLines(child);
        assert.strictEqual(rows.length, 30, 'FAIL T6 + 1 foreign line + 28 rows');
        const foreign = rows[1];
        assert.ok(foreign.startsWith('  T6 FB64 d8: '), foreign);
        const text = '[control bop-box] exit=1 tiers=T6 -> BAD\n  stderr tail: ' + child.split('\n').slice(-6).join(' | ') + '\n' +
            rows.map((l) => '  stderr: ' + l).join('\n') + '\n';
        const d = childDiag({ status: 1, signal: null, stderr: text });
        assert.ok(d.includes(foreign), 'childDiag lost the foreign line');
        assert.ok(d.includes(text), 'childDiag does not carry the complete stderr');
        assert.match(d, /^status=1 signal=null; /);
        assert.ok(!text.slice(-600).includes(foreign), 'the fixture no longer shows the cut');
    });
    it('T6Floor and ControlsExpect never print a stderr tail slice', () => {
        const needle = 'stderr.slice' + '(-';
        for (const f of ['T6Floor.test.mjs', 'ControlsExpect.test.mjs']) {
            assert.strictEqual(readFileSync(join(HERE, f), 'utf8').split(needle).length - 1, 0, f);
        }
    });
});
