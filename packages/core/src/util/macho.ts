import { parsePlist } from "./plist.js";

/**
 * Pure-TypeScript reader for Mach-O files (thin or universal) and their embedded code signature.
 * It needs no `codesign`, so it works the same on Linux CI and on the web server.
 *
 * Layout references (Apple open source: xnu `loader.h`, `cs_blobs.h`):
 * - LC_CODE_SIGNATURE (0x1d) points at a SuperBlob (magic 0xfade0cc0) in __LINKEDIT.
 * - Slot 0 = CodeDirectory (0xfade0c02), slot 5 = XML entitlements (0xfade7171),
 *   slot 7 = DER entitlements (0xfade7172), slot 0x10000 = CMS signature (0xfade0b01).
 * - CodeDirectory flags: 0x2 adhoc, 0x10000 hardened runtime, 0x20000 linker-signed.
 */

export type MachOFileType = "execute" | "dylib" | "bundle" | "other";

export type CodeSignature = {
  identifier?: string;
  teamId?: string;
  flags: number;
  adhoc: boolean;
  hardenedRuntime: boolean;
  linkerSigned: boolean;
  /** XML entitlements; `{}` when the signature has none. */
  entitlements: Record<string, unknown>;
  /** Raw entitlements text was a binary plist (the notary service rejects that). */
  entitlementsBinaryPlist?: boolean;
  /** Leaf certificate summary, e.g. "Developer ID Application: Jane Doe (ABCDE12345)". */
  authority?: string;
  /** Certificate kind taken from `authority`. */
  certKind?: CertKind;
  /** The CMS signature carries a secure (Apple TSA) timestamp. */
  secureTimestamp: boolean;
};

export type CertKind =
  | "developer-id"
  | "apple-distribution"
  | "mac-app-distribution"
  | "development"
  | "app-store-resigned"
  | "apple"
  | "other";

export type MachOSlice = {
  cpu: string;
  fileType: MachOFileType;
  /** "macos", "ios", "maccatalyst"… from LC_BUILD_VERSION / LC_VERSION_MIN_*. */
  platform?: string;
  minOS?: string;
  sdk?: string;
  dylibs: string[];
  signature?: CodeSignature;
};

export type MachO = { slices: MachOSlice[] };

const CPU: Record<number, string> = { 7: "x86", 0x01000007: "x86_64", 12: "arm", 0x0100000c: "arm64", 0x0200000c: "arm64_32" };
const PLATFORM: Record<number, string> = { 1: "macos", 2: "ios", 3: "tvos", 4: "watchos", 6: "maccatalyst", 7: "ios-simulator", 11: "visionos" };

/** True when the first bytes look like a Mach-O or universal binary. */
export function isMachO(head: Buffer): boolean {
  if (head.length < 4) return false;
  const le = head.readUInt32LE(0);
  const be = head.readUInt32BE(0);
  if (le === 0xfeedfacf || le === 0xfeedface) return true;
  // 0xcafebabe is also the Java class magic; a fat header has a small arch count.
  if (be === 0xcafebabe || be === 0xcafebabf) return head.length < 8 || head.readUInt32BE(4) < 20;
  return false;
}

export function parseMachO(buf: Buffer): MachO | undefined {
  if (!isMachO(buf)) return undefined;
  const be = buf.readUInt32BE(0);
  if (be === 0xcafebabe || be === 0xcafebabf) {
    const is64 = be === 0xcafebabf;
    const n = buf.readUInt32BE(4);
    const slices: MachOSlice[] = [];
    for (let i = 0; i < n; i++) {
      const at = 8 + i * (is64 ? 32 : 20);
      if (at + 20 > buf.length) break;
      const offset = is64 ? Number(buf.readBigUInt64BE(at + 8)) : buf.readUInt32BE(at + 8);
      const size = is64 ? Number(buf.readBigUInt64BE(at + 16)) : buf.readUInt32BE(at + 12);
      const s = parseThin(buf.subarray(offset, offset + size));
      if (s) slices.push(s);
    }
    return slices.length ? { slices } : undefined;
  }
  const s = parseThin(buf);
  return s ? { slices: [s] } : undefined;
}

/** Architectures in a Mach-O file, read from its header only. */
export function machOArchs(buf: Buffer): string[] {
  if (buf.length < 8 || !isMachO(buf)) return [];
  const be = buf.readUInt32BE(0);
  const name = (c: number) => CPU[c] ?? `cpu${c}`;
  if (be !== 0xcafebabe && be !== 0xcafebabf) return [name(buf.readUInt32LE(4))];
  const step = be === 0xcafebabf ? 32 : 20;
  const out: string[] = [];
  for (let i = 0; i < buf.readUInt32BE(4) && 12 + i * step <= buf.length; i++) out.push(name(buf.readUInt32BE(8 + i * step)));
  return out;
}

/** The slice to report on: arm64 first (what new Macs run), else the first. */
export function primarySlice(m: MachO): MachOSlice {
  return m.slices.find((s) => s.cpu === "arm64") ?? m.slices[0]!;
}

function parseThin(b: Buffer): MachOSlice | undefined {
  if (b.length < 28) return undefined;
  const magic = b.readUInt32LE(0);
  const is64 = magic === 0xfeedfacf;
  if (!is64 && magic !== 0xfeedface) return undefined;
  const cputype = b.readUInt32LE(4);
  const filetype = b.readUInt32LE(12);
  const ncmds = b.readUInt32LE(16);
  let p = is64 ? 32 : 28;
  const slice: MachOSlice = {
    cpu: CPU[cputype] ?? `cpu${cputype}`,
    fileType: filetype === 2 ? "execute" : filetype === 6 ? "dylib" : filetype === 8 ? "bundle" : "other",
    dylibs: [],
  };
  for (let i = 0; i < ncmds && p + 8 <= b.length; i++) {
    const cmd = b.readUInt32LE(p);
    const size = b.readUInt32LE(p + 4);
    if (size < 8) break;
    if (cmd === 0x1d && p + 16 <= b.length) {
      const off = b.readUInt32LE(p + 8);
      const len = b.readUInt32LE(p + 12);
      if (off + len <= b.length) slice.signature = parseSignature(b.subarray(off, off + len));
    } else if ((cmd === 0xc || cmd === 0x80000018 || cmd === 0x8000001f || cmd === 0x80000023 || cmd === 0x20) && p + 12 <= b.length) {
      const nameOff = b.readUInt32LE(p + 8);
      const end = b.indexOf(0, p + nameOff);
      slice.dylibs.push(b.toString("utf8", p + nameOff, end > 0 && end < p + size ? end : p + size));
    } else if (cmd === 0x32 && p + 20 <= b.length) {
      slice.platform = PLATFORM[b.readUInt32LE(p + 8)] ?? `platform${b.readUInt32LE(p + 8)}`;
      slice.minOS = version(b.readUInt32LE(p + 12));
      slice.sdk = version(b.readUInt32LE(p + 16));
    } else if ((cmd === 0x24 || cmd === 0x25) && p + 16 <= b.length && !slice.platform) {
      slice.platform = cmd === 0x24 ? "macos" : "ios";
      slice.minOS = version(b.readUInt32LE(p + 8));
      slice.sdk = version(b.readUInt32LE(p + 12));
    }
    p += size;
  }
  return slice;
}

function version(v: number): string {
  const patch = v & 0xff;
  return `${v >>> 16}.${(v >>> 8) & 0xff}${patch ? `.${patch}` : ""}`;
}

/** Compare dotted versions: negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

const CERT_PREFIXES: [RegExp, CertKind][] = [
  [/Developer ID Application/, "developer-id"],
  [/Apple Distribution/, "apple-distribution"],
  [/3rd Party Mac Developer Application/, "mac-app-distribution"],
  [/Apple Development|Mac Developer|iPhone Developer/, "development"],
  [/Apple Mac OS Application Signing/, "app-store-resigned"],
  [/Software Signing|Apple Code Signing/, "apple"],
];
const LEAF_RE = /(Developer ID Application|Apple Distribution|3rd Party Mac Developer Application|Apple Development|Mac Developer|iPhone Developer|Apple Mac OS Application Signing|Software Signing)(: [\x20-\x7e]{1,120}?\([A-Z0-9]{10}\))?/;
/** DER OID 1.2.840.113549.1.9.16.2.14 (id-smime-aa-timeStampToken). */
const TIMESTAMP_OID = Buffer.from([0x06, 0x0b, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x02, 0x0e]);

export function certKindOf(authority: string | undefined): CertKind | undefined {
  if (!authority) return undefined;
  return CERT_PREFIXES.find(([re]) => re.test(authority))?.[1] ?? "other";
}

/** Leaf signing certificate name and secure-timestamp flag from a CMS/PKCS#7 blob or a DER certificate. */
export function readCms(der: Buffer): { authority?: string; secureTimestamp: boolean } {
  const text = der.toString("latin1");
  const m = text.match(LEAF_RE);
  return { authority: m?.[0], secureTimestamp: der.indexOf(TIMESTAMP_OID) >= 0 };
}

export function parseSignature(blob: Buffer): CodeSignature | undefined {
  if (blob.length < 12 || blob.readUInt32BE(0) !== 0xfade0cc0) return undefined;
  const count = blob.readUInt32BE(8);
  const sig: CodeSignature = { flags: 0, adhoc: false, hardenedRuntime: false, linkerSigned: false, entitlements: {}, secureTimestamp: false };
  let sawCd = false;
  for (let i = 0; i < count && 12 + i * 8 + 8 <= blob.length; i++) {
    const type = blob.readUInt32BE(12 + i * 8);
    const off = blob.readUInt32BE(16 + i * 8);
    if (off + 8 > blob.length) continue;
    const magic = blob.readUInt32BE(off);
    const len = Math.min(blob.readUInt32BE(off + 4), blob.length - off);
    const body = blob.subarray(off, off + len);
    if (magic === 0xfade0c02 && (type === 0 || !sawCd)) {
      sawCd = true;
      readCodeDirectory(body, sig);
    } else if (magic === 0xfade7171) {
      const raw = body.subarray(8);
      sig.entitlementsBinaryPlist = raw.subarray(0, 6).toString("latin1") === "bplist";
      sig.entitlements = parsePlist(Buffer.from(raw)) ?? {};
    } else if (magic === 0xfade7172 && !Object.keys(sig.entitlements).length) {
      sig.entitlements = decodeDerEntitlements(body.subarray(8)) ?? {};
    } else if (magic === 0xfade0b01 && len > 8) {
      const cms = readCms(body.subarray(8));
      sig.authority = cms.authority;
      sig.secureTimestamp = cms.secureTimestamp;
    }
  }
  if (!sawCd) return undefined;
  sig.certKind = certKindOf(sig.authority);
  return sig;
}

function readCodeDirectory(cd: Buffer, sig: CodeSignature) {
  if (cd.length < 44) return;
  const ver = cd.readUInt32BE(8);
  sig.flags = cd.readUInt32BE(12);
  sig.adhoc = (sig.flags & 0x2) !== 0;
  sig.hardenedRuntime = (sig.flags & 0x10000) !== 0;
  sig.linkerSigned = (sig.flags & 0x20000) !== 0;
  const identOff = cd.readUInt32BE(20);
  if (identOff && identOff < cd.length) sig.identifier = cstr(cd, identOff);
  if (ver >= 0x20200 && cd.length >= 52) {
    const teamOff = cd.readUInt32BE(48);
    if (teamOff && teamOff < cd.length) sig.teamId = cstr(cd, teamOff) || undefined;
  }
}

function cstr(b: Buffer, at: number): string {
  const end = b.indexOf(0, at);
  return b.toString("utf8", at, end < 0 ? b.length : end);
}

// ---------------------------------------------------------------- DER entitlements (fallback)

/**
 * Apple's DER entitlements: [APPLICATION 16] { INTEGER 1, [CONTEXT 16] dict }, where a dict is
 * a SET of SEQUENCE { UTF8String key, value } and values are BOOLEAN, INTEGER, UTF8String,
 * SEQUENCE (array) or [CONTEXT 16] (dict). Only used when the XML slot is missing.
 */
export function decodeDerEntitlements(buf: Buffer): Record<string, unknown> | undefined {
  try {
    const top = readTlv(buf, 0);
    if (!top) return undefined;
    let p = top.start;
    const ver = readTlv(buf, p);
    if (!ver) return undefined;
    p = ver.end;
    const dict = readTlv(buf, p);
    if (!dict) return undefined;
    const v = derValue(buf, dict);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

type Tlv = { tag: number; start: number; end: number };
function readTlv(b: Buffer, p: number): Tlv | undefined {
  if (p + 2 > b.length) return undefined;
  let tag = b[p++]!;
  if ((tag & 0x1f) === 0x1f) {
    let t = 0;
    let c: number;
    do {
      c = b[p++]!;
      t = (t << 7) | (c & 0x7f);
    } while (c & 0x80);
    tag = (tag & 0xe0) << 8 | t;
  }
  let len = b[p++]!;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + b[p++]!;
  }
  return { tag, start: p, end: p + len };
}

function derValue(b: Buffer, t: Tlv): unknown {
  const kids = (): Tlv[] => {
    const out: Tlv[] = [];
    for (let p = t.start; p < t.end; ) {
      const k = readTlv(b, p);
      if (!k) break;
      out.push(k);
      p = k.end;
    }
    return out;
  };
  switch (t.tag) {
    case 0x01: return b[t.start] !== 0;
    case 0x02: return b.readIntBE(t.start, Math.min(6, t.end - t.start));
    case 0x0c: return b.toString("utf8", t.start, t.end);
    case 0x30: return kids().map((k) => derValue(b, k));
    case 0x31: // SET of key/value SEQUENCEs
    case 0xa000 | 16: // [CONTEXT 16] constructed, long-form tag
    case 0xb0: {
      const o: Record<string, unknown> = {};
      const entries = t.tag === 0x31 ? kids() : kids().flatMap((k) => (k.tag === 0x31 ? derKids(b, k) : [k]));
      for (const e of entries) {
        const [k, v] = derKids(b, e);
        if (k && v) o[String(derValue(b, k))] = derValue(b, v);
      }
      return o;
    }
    default: return undefined;
  }
}
function derKids(b: Buffer, t: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let p = t.start; p < t.end; ) {
    const k = readTlv(b, p);
    if (!k) break;
    out.push(k);
    p = k.end;
  }
  return out;
}
