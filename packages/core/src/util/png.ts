import { inflateSync } from "node:zlib";

/**
 * How many pixels of an 8- or 16-bit PNG are clearly see-through (alpha below 250 of 255, so rounding at
 * the edges of an opaque image doesn't count). 0 for images without an alpha channel or that can't be read.
 */
export function transparentPixels(png: Buffer): number {
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) return 0;
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  const depth = png[24]!;
  const color = png[25]!;
  const channels = color === 6 ? 4 : color === 4 ? 2 : 0;
  if (!channels || (depth !== 8 && depth !== 16) || png[28] !== 0 || w * h > 4096 * 4096) return 0;
  const idat: Buffer[] = [];
  for (let p = 8; p + 12 <= png.length; ) {
    const len = png.readUInt32BE(p);
    const type = png.toString("latin1", p + 4, p + 8);
    if (type === "IDAT") idat.push(png.subarray(p + 8, p + 8 + len));
    if (type === "IEND") break;
    p += 12 + len;
  }
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch {
    return 0;
  }
  const bpp = (channels * depth) / 8;
  const stride = w * bpp;
  if (raw.length < (stride + 1) * h) return 0;
  let prev = new Uint8Array(stride);
  let clear = 0;
  for (let y = 0; y < h; y++) {
    const at = y * (stride + 1);
    const filter = raw[at]!;
    const row = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? row[x - bpp]! : 0;
      const up = prev[x]!;
      const corner = x >= bpp ? prev[x - bpp]! : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const e = left + up - corner;
        const a = Math.abs(e - left);
        const b = Math.abs(e - up);
        const c = Math.abs(e - corner);
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      row[x] = (raw[at + 1 + x]! + add) & 255;
    }
    const alphaAt = bpp - depth / 8; // high byte first for 16-bit
    for (let x = alphaAt; x < stride; x += bpp) if (row[x]! < 250) clear++;
    prev = row;
  }
  return clear;
}
