// test/fixtures/child-diag.mjs -- failure text for a spawnSync result: status, signal and the COMPLETE
// stderr. A tail slice cut the part of a hosted bop-box red that could show what deviated (burst bc, N2:
// cause unknown).
export function childDiag(r) {
    return 'status=' + r.status + ' signal=' + r.signal + '; stderr:\n' + String(r.stderr ?? '');
}
