/**
 * Read the smallest PT_LOAD segment alignment from an ELF shared library.
 * Google Play requires 16 KB (0x4000) alignment for 64-bit native libraries.
 * Returns undefined if the buffer isn't an ELF file.
 */
export function minLoadAlignment(b: Buffer): number | undefined {
  if (b.length < 64 || b.readUInt32BE(0) !== 0x7f454c46) return undefined; // "\x7fELF"
  const is64 = b[4] === 2;
  const le = b[5] === 1;
  const u16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const u64 = (o: number) => Number(le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o));

  const phoff = is64 ? u64(0x20) : u32(0x1c);
  const phentsize = u16(is64 ? 0x36 : 0x2a);
  const phnum = u16(is64 ? 0x38 : 0x2c);

  let min: number | undefined;
  for (let i = 0; i < phnum; i++) {
    const ph = phoff + i * phentsize;
    if (ph + phentsize > b.length) break;
    const pType = u32(ph);
    if (pType !== 1) continue; // PT_LOAD
    const align = is64 ? u64(ph + 0x30) : u32(ph + 0x1c);
    if (min === undefined || align < min) min = align;
  }
  return min;
}
