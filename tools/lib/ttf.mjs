// Minimal TrueType 'cmap' reader: which Unicode code points a font file maps to glyphs.
// Used by build-single.mjs to warn when the embedded (subset) fonts lack characters the game uses.

export function ttfCodepoints(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const numTables = dv.getUint16(4);
  let cmapOff = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(dv.getUint8(rec), dv.getUint8(rec + 1), dv.getUint8(rec + 2), dv.getUint8(rec + 3));
    if (tag === 'cmap') { cmapOff = dv.getUint32(rec + 8); break; }
  }
  if (cmapOff < 0) throw new Error('font has no cmap table');
  const n = dv.getUint16(cmapOff + 2);
  // prefer a full-repertoire subtable (format 12), else the BMP one (format 4)
  let best = -1, bestFmt = 0;
  for (let i = 0; i < n; i++) {
    const r = cmapOff + 4 + i * 8;
    const pid = dv.getUint16(r), eid = dv.getUint16(r + 2), off = cmapOff + dv.getUint32(r + 4);
    const fmt = dv.getUint16(off);
    const unicode = pid === 0 || (pid === 3 && (eid === 1 || eid === 10));
    if (!unicode) continue;
    if ((fmt === 12 && bestFmt !== 12) || (fmt === 4 && bestFmt === 0)) { best = off; bestFmt = fmt; }
  }
  if (best < 0) throw new Error('font has no Unicode cmap subtable');
  const cps = new Set();
  if (bestFmt === 4) {
    const segX2 = dv.getUint16(best + 6);
    const ends = best + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    for (let s = 0; s < segX2; s += 2) {
      const end = dv.getUint16(ends + s), start = dv.getUint16(starts + s);
      const delta = dv.getInt16(deltas + s), ro = dv.getUint16(ranges + s);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g;
        if (ro === 0) g = (c + delta) & 0xffff;
        else {
          const gi = ranges + s + ro + (c - start) * 2;
          g = dv.getUint16(gi);
          if (g !== 0) g = (g + delta) & 0xffff;
        }
        if (g !== 0) cps.add(c);
      }
    }
  } else {
    const groups = dv.getUint32(best + 12);
    for (let i = 0; i < groups; i++) {
      const g = best + 16 + i * 12;
      const start = dv.getUint32(g), end = dv.getUint32(g + 4), sg = dv.getUint32(g + 8);
      for (let c = start; c <= end; c++) if (sg + (c - start) !== 0) cps.add(c);
    }
  }
  return cps;
}
