/** Test-only writers for ZIP, Android binary XML and ELF so binary fixtures are generated, not committed. */
import { writeFileSync } from "node:fs";
import { deflateRawSync, deflateSync, gzipSync } from "node:zlib";

export type ZipFile = { name: string; data: Buffer | string; store?: boolean; symlink?: boolean };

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
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(f.symlink ? 0x0314 : 20, 4);
    if (f.symlink) ch.writeUInt32LE((0o120755 << 16) >>> 0, 38); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10);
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


// ---------------------------------------------------------------- macOS: Mach-O, cpio, xar

export type MachOSpec = {
  fileType?: "execute" | "dylib";
  entitlements?: Record<string, unknown> | string;
  /** Raw DER entitlements blob (slot 7) instead of / besides XML. */
  derEntitlements?: Buffer;
  teamId?: string;
  identifier?: string;
  flags?: number;
  /** Leaf certificate name placed in the CMS blob, e.g. "Developer ID Application: Jane (ABCDE12345)". */
  authority?: string;
  timestamp?: boolean;
  sdk?: [number, number];
  dylibs?: string[];
  unsigned?: boolean;
  /** Extra strings for the binary's text (symbols the scanners look for). */
  strings?: string[];
};

function plistDict(d: Record<string, unknown>): string {
  const val = (v: unknown): string =>
    v === true ? "<true/>" : v === false ? "<false/>" : Array.isArray(v) ? `<array>${v.map(val).join("")}</array>`
    : typeof v === "object" && v ? `<dict>${Object.entries(v).map(([k, x]) => `<key>${k}</key>${val(x)}`).join("")}</dict>` : `<string>${String(v)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${val(d)}\n</plist>\n`;
}
export { plistDict };

const TS_OID = Buffer.from([0x06, 0x0b, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x02, 0x0e]);

/** A thin arm64 Mach-O with LC_BUILD_VERSION, LC_LOAD_DYLIB(s) and an embedded code signature. */
export function buildMachO(spec: MachOSpec = {}): Buffer {
  const cmds: Buffer[] = [];
  const bv = Buffer.alloc(24);
  const [maj, min] = spec.sdk ?? [14, 0];
  bv.writeUInt32LE(0x32, 0); bv.writeUInt32LE(24, 4); bv.writeUInt32LE(1, 8);
  bv.writeUInt32LE((12 << 16) | 0, 12); bv.writeUInt32LE((maj << 16) | (min << 8), 16);
  cmds.push(bv);
  for (const d of spec.dylibs ?? ["/usr/lib/libSystem.B.dylib"]) {
    const name = Buffer.from(d + "\0");
    const size = (24 + name.length + 7) & ~7;
    const c = Buffer.alloc(size);
    c.writeUInt32LE(0xc, 0); c.writeUInt32LE(size, 4); c.writeUInt32LE(24, 8);
    name.copy(c, 24);
    cmds.push(c);
  }
  const text = Buffer.from(["\0", ...(spec.strings ?? []), "padding-padding-padding"].join("\0") + "\0");
  const sigCmd = Buffer.alloc(16);
  if (!spec.unsigned) { sigCmd.writeUInt32LE(0x1d, 0); sigCmd.writeUInt32LE(16, 4); cmds.push(sigCmd); }
  const cmdsLen = cmds.reduce((n, c) => n + c.length, 0);
  const header = Buffer.alloc(32);
  header.writeUInt32LE(0xfeedfacf, 0); header.writeUInt32LE(0x0100000c, 4);
  header.writeUInt32LE(spec.fileType === "dylib" ? 6 : 2, 12);
  header.writeUInt32LE(cmds.length, 16); header.writeUInt32LE(cmdsLen, 20);
  const body = Buffer.concat([header, ...cmds, text]);
  if (spec.unsigned) return Buffer.concat([body, Buffer.alloc(4096)]);
  const sig = buildSignature(spec);
  const off = (body.length + 15) & ~15;
  sigCmd.writeUInt32LE(off, 8); sigCmd.writeUInt32LE(sig.length, 12);
  const out = Buffer.concat([header, ...cmds, text]);
  return Buffer.concat([out, Buffer.alloc(off - out.length), sig, Buffer.alloc(4096)]);
}

function blob(magic: number, data: Buffer): Buffer {
  const h = Buffer.alloc(8);
  h.writeUInt32BE(magic, 0); h.writeUInt32BE(8 + data.length, 4);
  return Buffer.concat([h, data]);
}

function buildSignature(spec: MachOSpec): Buffer {
  const ident = Buffer.from((spec.identifier ?? "com.example.app") + "\0");
  const team = spec.teamId ? Buffer.from(spec.teamId + "\0") : undefined;
  const cd = Buffer.alloc(96);
  cd.writeUInt32BE(0x20500, 8);
  cd.writeUInt32BE(spec.flags ?? 0, 12);
  cd.writeUInt32BE(96, 20); // identOffset
  if (team) cd.writeUInt32BE(96 + ident.length, 48);
  const cdBody = Buffer.concat([cd.subarray(8), ident, team ?? Buffer.alloc(0)]);
  const blobs: [number, Buffer][] = [[0, blob(0xfade0c02, cdBody)]];
  if (spec.entitlements !== undefined) {
    const xml = typeof spec.entitlements === "string" ? spec.entitlements : plistDict(spec.entitlements);
    blobs.push([5, blob(0xfade7171, Buffer.from(xml))]);
  }
  if (spec.derEntitlements) blobs.push([7, blob(0xfade7172, spec.derEntitlements)]);
  const cms = spec.authority || spec.timestamp
    ? Buffer.concat([Buffer.from([0x30, 0x80]), Buffer.from(`\x0c\x40${spec.authority ?? ""}`, "latin1"), spec.timestamp ? TS_OID : Buffer.alloc(0), Buffer.alloc(16)])
    : Buffer.alloc(0);
  blobs.push([0x10000, blob(0xfade0b01, cms)]);
  const index = Buffer.alloc(12 + blobs.length * 8);
  let off = index.length;
  blobs.forEach(([type, b], i) => { index.writeUInt32BE(type, 12 + i * 8); index.writeUInt32BE(off, 16 + i * 8); off += b.length; });
  index.writeUInt32BE(0xfade0cc0, 0); index.writeUInt32BE(off, 4); index.writeUInt32BE(blobs.length, 8);
  return Buffer.concat([index, ...blobs.map(([, b]) => b)]);
}

export type CpioFile = { path: string; data?: Buffer | string; mode?: number; link?: string };

/** cpio "odc" (070707), as pkgbuild writes it. */
export function buildCpio(files: CpioFile[]): Buffer {
  const parts: Buffer[] = [];
  const oct = (n: number, w: number) => n.toString(8).padStart(w, "0");
  const entry = (name: string, mode: number, data: Buffer) => {
    const nm = Buffer.from(name + "\0");
    parts.push(Buffer.from(`070707${oct(0, 6)}${oct(0, 6)}${oct(mode, 6)}${oct(0, 6)}${oct(0, 6)}${oct(1, 6)}${oct(0, 6)}${oct(0, 11)}${oct(nm.length, 6)}${oct(data.length, 11)}`, "latin1"), nm, data);
  };
  entry(".", 0o40755, Buffer.alloc(0));
  for (const f of files) {
    if (f.link !== undefined) entry(`./${f.path}`, 0o120755, Buffer.from(f.link));
    else entry(`./${f.path}`, f.mode ?? 0o100644, Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data ?? ""));
  }
  entry("TRAILER!!!", 0, Buffer.alloc(0));
  return Buffer.concat(parts);
}

export type XarEntry = { path: string; data: Buffer; gzip?: boolean };

/** A xar archive (flat .pkg). `cert` adds a <signature> whose leaf certificate contains that name. */
export function buildXar(entries: XarEntry[], opts: { cert?: string; timestamp?: boolean } = {}): Buffer {
  const heap: Buffer[] = [Buffer.alloc(20)]; // checksum slot
  let off = 20;
  type Node = { name: string; children: Map<string, Node>; file?: { offset: number; length: number; size: number; gzip: boolean } };
  const root: Node = { name: "", children: new Map() };
  for (const e of entries) {
    const stored = e.gzip ? gzipSync(e.data) : e.data;
    let n = root;
    const parts = e.path.split("/");
    parts.forEach((p, i) => {
      if (!n.children.has(p)) n.children.set(p, { name: p, children: new Map() });
      n = n.children.get(p)!;
      if (i === parts.length - 1) n.file = { offset: off, length: stored.length, size: e.data.length, gzip: !!e.gzip };
    });
    heap.push(stored);
    off += stored.length;
  }
  let id = 1;
  const xmlOf = (n: Node): string =>
    `<file id="${id++}"><name>${n.name}</name>` +
    (n.file
      ? `<type>file</type><data><offset>${n.file.offset}</offset><length>${n.file.length}</length><size>${n.file.size}</size><encoding style="application/${n.file.gzip ? "x-gzip" : "octet-stream"}"/></data>`
      : `<type>directory</type>${[...n.children.values()].map(xmlOf).join("")}`) +
    `</file>`;
  let sig = "";
  if (opts.cert) {
    const cert = Buffer.concat([Buffer.from([0x30, 0x82, 0x01, 0x00]), Buffer.from(`\x0c\x40${opts.cert}`, "latin1"), Buffer.alloc(32)]);
    sig = `<signature style="RSA"><offset>0</offset><size>0</size><KeyInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><X509Data><X509Certificate>${cert.toString("base64")}</X509Certificate></X509Data></KeyInfo></signature>`;
    if (opts.timestamp) {
      const cms = Buffer.concat([Buffer.from([0x30, 0x80]), TS_OID, Buffer.alloc(8)]);
      sig += `<x-signature style="CMS"><offset>${off}</offset><size>${cms.length}</size></x-signature>`;
      heap.push(cms);
      off += cms.length;
    }
  }
  const toc = `<?xml version="1.0" encoding="UTF-8"?><xar><toc><checksum style="sha1"><offset>0</offset><size>20</size></checksum>${sig}${[...root.children.values()].map(xmlOf).join("")}</toc></xar>`;
  const z = deflateSync(Buffer.from(toc));
  const h = Buffer.alloc(28);
  h.write("xar!", 0, "latin1"); h.writeUInt16BE(28, 4); h.writeUInt16BE(1, 6);
  h.writeBigUInt64BE(BigInt(z.length), 8); h.writeBigUInt64BE(BigInt(toc.length), 16); h.writeUInt32BE(1, 24);
  return Buffer.concat([h, z, ...heap]);
}

/** Electron app.asar: pickle header + JSON tree + file data. */
export function buildAsar(files: Record<string, string>): Buffer {
  const tree: { files: Record<string, unknown> } = { files: {} };
  const data: Buffer[] = [];
  let off = 0;
  for (const [path, text] of Object.entries(files)) {
    const b = Buffer.from(text);
    let node = tree;
    const parts = path.split("/");
    parts.slice(0, -1).forEach((p) => {
      node.files[p] ??= { files: {} };
      node = node.files[p] as typeof tree;
    });
    node.files[parts[parts.length - 1]!] = { offset: String(off), size: b.length };
    data.push(b);
    off += b.length;
  }
  const json = Buffer.from(JSON.stringify(tree));
  const padded = (json.length + 3) & ~3;
  const pickle = Buffer.alloc(8 + padded);
  pickle.writeUInt32LE(4 + padded, 0); pickle.writeUInt32LE(json.length, 4); json.copy(pickle, 8);
  const head = Buffer.alloc(8);
  head.writeUInt32LE(4, 0); head.writeUInt32LE(pickle.length, 4);
  return Buffer.concat([head, pickle, ...data]);
}
