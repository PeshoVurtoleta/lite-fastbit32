// test/fixtures/foreign-lines.mjs -- fail lines that are never a control's own reason: a grandchild or a
// lane that failed. Every control expect must reject them (ControlsExpect, Fb64D8Control). Each line is
// what its producer prints at its default cap: t6-alloc.mjs fb64NoinlineLane / fb32NoinlineLane / the image
// lanes' catch, t7-soak.mjs framePinLane / the FastBit64 retention catch. Four samples can be shorter than
// the real line: a real EAGAIN line names the full node path (3 lines), and the T7 "exit null" tail can
// hold an engine warning.
// GrandchildTimeout checks the "timed out" and "exited null" lines against live lanes; the others are not tied.
export const FOREIGN = Object.freeze([
    'T6 FB64 noinline: child timed out after 180000 ms (killed by SIGKILL) -- fail closed',
    'T6 FB32 noinline: child timed out after 180000 ms (killed by SIGKILL) -- fail closed',
    'T7 frame-pin lane: child timed out after 300000 ms (killed by SIGKILL) -- fail closed',
    'T6 FB64 noinline: child spawn error EAGAIN spawnSync node EAGAIN (timeout 180000 ms, signal null) -- fail closed',
    'T6 FB32 noinline: child spawn error EAGAIN spawnSync node EAGAIN (timeout 180000 ms, signal null) -- fail closed',
    'T7 frame-pin lane: child spawn error EAGAIN spawnSync node EAGAIN (timeout 300000 ms, signal null) -- fail closed',
    'T6 FB64 noinline: child exited 70 -- fail closed: ',
    'T6 FB64 noinline: child exited null (signal SIGKILL) -- fail closed: ',
    'T6 FB32 noinline: child exited null (signal SIGKILL) -- fail closed: ',
    'T7 frame-pin lane: child exit null signal SIGKILL (stderr tail: ) -- fail closed',
    'T6 FB1024 img: lanes threw TypeError: x is not a function',
    'T7: FastBit64 retention row threw TypeError: x is not a function'
]);
