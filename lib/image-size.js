// Reads the pixel size of a JPEG, PNG or WebP from the first bytes of the
// file, without decoding it. Returns { width, height } or null (HEIC, PDF,
// or when the size lies beyond the bytes given).

const u16be = (b, i) => (b[i] << 8) | b[i + 1];
const u32be = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u24le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b, from, to) => String.fromCharCode(...b.slice(from, to));
const ok = (width, height) => (width > 0 && height > 0 && width < 100000 && height < 100000 ? { width, height } : null);

export function imageSize(b) {
  if (!b || b.length < 24) return null;
  // PNG: IHDR holds the size
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ok(u32be(b, 16), u32be(b, 20));

  // JPEG: walk the segments to the first "start of frame"
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const marker = b[i + 1];
      if (marker === 0xff) { i += 1; continue; }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
      const length = u16be(b, i + 2);
      const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isFrame) return ok(u16be(b, i + 7), u16be(b, i + 5));
      if (length < 2) return null;
      i += 2 + length;
    }
    return null;
  }

  // WebP: lossy (VP8), lossless (VP8L) or extended (VP8X)
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') {
    const type = ascii(b, 12, 16);
    if (type === 'VP8X') return ok(u24le(b, 24) + 1, u24le(b, 27) + 1);
    if (type === 'VP8L' && b[20] === 0x2f) {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return ok((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (type === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return ok((b[26] | (b[27] << 8)) & 0x3fff, (b[28] | (b[29] << 8)) & 0x3fff);
  }
  return null;
}
