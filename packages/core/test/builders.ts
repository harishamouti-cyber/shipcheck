/** Test-only writers for ZIP, Android binary XML and ELF so binary fixtures are generated, not committed. */
import { writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";

export type ZipFile = { name: string; data: Buffer | string; store?: boolean };

export function buildZip(files: ZipFile[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data);
    const method = f.store ? 0 : 8;
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const name = Buffer.from(f.name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    parts.push(lh, name, data);
    central.push(ch, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, eocd]);
}

export type El = { tag: string; attrs?: Record<string, string | number>; children?: El[] };

/** Encode an element tree as Android binary XML (UTF-16 string pool). */
export function buildAxml(root: El): Buffer {
  const strings: string[] = [];
  const idx = (s: string) => { let i = strings.indexOf(s); if (i < 0) { i = strings.length; strings.push(s); } return i; };
  const body: Buffer[] = [];
  const walk = (el: El) => {
    const attrs = Object.entries(el.attrs ?? {});
    const start = Buffer.alloc(16 + 20 + attrs.length * 20);
    start.writeUInt16LE(0x0102, 0); start.writeUInt16LE(16, 2); start.writeUInt32LE(start.length, 4);
    start.writeUInt32LE(1, 8); start.writeInt32LE(-1, 12);
    start.writeInt32LE(-1, 16); start.writeUInt32LE(idx(el.tag), 20);
    start.writeUInt16LE(20, 24); start.writeUInt16LE(20, 26); start.writeUInt16LE(attrs.length, 28);
    attrs.forEach(([k, v], i) => {
      const a = 36 + i * 20;
      start.writeInt32LE(-1, a); start.writeUInt32LE(idx(k), a + 4);
      start.writeUInt16LE(8, a + 12);
      if (typeof v === "number") { start.writeInt32LE(-1, a + 8); start[a + 15] = 0x10; start.writeInt32LE(v | 0, a + 16); }
      else { const s = idx(v); start.writeUInt32LE(s, a + 8); start[a + 15] = 0x03; start.writeUInt32LE(s, a + 16); }
    });
    body.push(start);
    for (const c of el.children ?? []) walk(c);
    const end = Buffer.alloc(24);
    end.writeUInt16LE(0x0103, 0); end.writeUInt16LE(16, 2); end.writeUInt32LE(24, 4);
    end.writeInt32LE(-1, 12); end.writeInt32LE(-1, 16); end.writeUInt32LE(idx(el.tag), 20);
    body.push(end);
  };
  walk(root);
  const strData = Buffer.concat(strings.map((s) => {
    const b = Buffer.alloc(2 + s.length * 2 + 2);
    b.writeUInt16LE(s.length, 0); b.write(s, 2, "utf16le");
    return b;
  }));
  const pad = (4 - (strData.length % 4)) % 4;
  const header = 28, offsets = strings.length * 4;
  const pool = Buffer.alloc(header + offsets + strData.length + pad);
  pool.writeUInt16LE(0x0001, 0); pool.writeUInt16LE(header, 2); pool.writeUInt32LE(pool.length, 4);
  pool.writeUInt32LE(strings.length, 8); pool.writeUInt32LE(0, 12); pool.writeUInt32LE(0, 16);
  pool.writeUInt32LE(header + offsets, 20);
  let off = 0;
  strings.forEach((s, i) => { pool.writeUInt32LE(off, header + i * 4); off += 2 + s.length * 2 + 2; });
  strData.copy(pool, header + offsets);
  const content = Buffer.concat([pool, ...body]);
  const xml = Buffer.alloc(8);
  xml.writeUInt16LE(0x0003, 0); xml.writeUInt16LE(8, 2); xml.writeUInt32LE(8 + content.length, 4);
  return Buffer.concat([xml, content]);
}

/** Minimal ELF64 shared object with PT_LOAD segments of the given alignment. */
export function buildElf(align: number, loads = 2): Buffer {
  const b = Buffer.alloc(64 + loads * 56);
  b.writeUInt32BE(0x7f454c46, 0); b[4] = 2; b[5] = 1; b[6] = 1;
  b.writeUInt16LE(3, 0x10); b.writeUInt16LE(183, 0x12);
  b.writeBigUInt64LE(64n, 0x20); b.writeUInt16LE(64, 0x34); b.writeUInt16LE(56, 0x36); b.writeUInt16LE(loads, 0x38);
  for (let i = 0; i < loads; i++) {
    const p = 64 + i * 56;
    b.writeUInt32LE(1, p); b.writeBigUInt64LE(BigInt(align), p + 0x30);
  }
  return b;
}

export function writeTmp(path: string, buf: Buffer) {
  writeFileSync(path, buf);
  return path;
}

export const plistXml = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${body}</dict></plist>`;

// ---- protobuf XML (Android App Bundle manifests), aapt.pb.XmlNode

function varint(n: number | bigint): Buffer {
  let v = BigInt.asUintN(64, BigInt(n));
  const out: number[] = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
}
const fieldLen = (no: number, data: Buffer) => Buffer.concat([varint((no << 3) | 2), varint(data.length), data]);
const fieldVar = (no: number, v: number | bigint) => Buffer.concat([varint((no << 3) | 0), varint(v)]);
const ANDROID_NS = "http://schemas.android.com/apk/res/android";

/**
 * Encode an element tree as aapt2 proto XML. Numbers become compiled int_decimal values,
 * `0x…` strings become int_hexadecimal (flags), other strings stay raw.
 */
export function buildProtoXml(root: El): Buffer {
  const element = (el: El): Buffer => {
    const parts: Buffer[] = [fieldLen(3, Buffer.from(el.tag))];
    for (const [k, v] of Object.entries(el.attrs ?? {})) {
      const ns = k === "package" ? "" : ANDROID_NS;
      const attr: Buffer[] = [];
      if (ns) attr.push(fieldLen(1, Buffer.from(ns)));
      attr.push(fieldLen(2, Buffer.from(k)));
      if (typeof v === "number") {
        attr.push(fieldLen(3, Buffer.from(String(v))));
        attr.push(fieldLen(6, fieldLen(7, fieldVar(6, v)))); // Item.prim.int_decimal_value
      } else if (/^0x[0-9a-f]+$/i.test(v)) {
        attr.push(fieldLen(3, Buffer.from("flags")));
        attr.push(fieldLen(6, fieldLen(7, fieldVar(7, parseInt(v, 16))))); // int_hexadecimal_value
      } else {
        attr.push(fieldLen(3, Buffer.from(v)));
      }
      parts.push(fieldLen(4, Buffer.concat(attr)));
    }
    for (const c of el.children ?? []) parts.push(fieldLen(5, fieldLen(1, element(c))));
    return Buffer.concat(parts);
  };
  return fieldLen(1, element(root));
}
