import { gunzipSync, inflateSync } from "node:zlib";
import { XMLParser } from "fast-xml-parser";
import { readCms, certKindOf, type CertKind } from "./macho.js";

/**
 * Reader for xar archives (the container of a macOS .pkg installer).
 * Header (big-endian): "xar!", u16 header size, u16 version, u64 TOC compressed length,
 * u64 TOC uncompressed length, u32 checksum algorithm. The TOC is zlib-compressed XML;
 * file data lives in the heap right after it, at <data><offset> with <encoding style=…>.
 * Verified against pkgbuild / productbuild output (gzip-compressed cpio Payload).
 */
export type XarFile = { path: string; type: string; offset?: number; length?: number; size?: number; encoding?: string };
export type XarSignature = { style: string; authority?: string; certKind?: CertKind; secureTimestamp: boolean };

export class XarArchive {
  readonly files: XarFile[] = [];
  readonly signature?: XarSignature;
  private readonly heap: number;
  private readonly byPath = new Map<string, XarFile>();

  constructor(private readonly buf: Buffer) {
    if (buf.length < 28 || buf.toString("latin1", 0, 4) !== "xar!") throw new Error("Not a .pkg installer (no xar header)");
    const headerSize = buf.readUInt16BE(4);
    const tocLen = Number(buf.readBigUInt64BE(8));
    this.heap = headerSize + tocLen;
    const tocXml = inflateSync(buf.subarray(headerSize, headerSize + tocLen)).toString("utf8");
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", isArray: (name) => name === "file" || name === "X509Certificate" });
    const toc = (parser.parse(tocXml) as { xar?: { toc?: Record<string, unknown> } }).xar?.toc;
    if (!toc) throw new Error("Not a .pkg installer (empty table of contents)");
    const walk = (nodes: unknown, prefix: string) => {
      for (const n of (nodes as Record<string, any>[] | undefined) ?? []) {
        const name = String(Array.isArray(n.name) ? n.name[0] : n.name);
        const path = prefix ? `${prefix}/${name}` : name;
        const data = n.data as Record<string, any> | undefined;
        const f: XarFile = {
          path,
          type: String(n.type ?? "file"),
          offset: data ? Number(data.offset) : undefined,
          length: data ? Number(data.length) : undefined,
          size: data ? Number(data.size) : undefined,
          encoding: data?.encoding?.["@style"],
        };
        this.files.push(f);
        this.byPath.set(path, f);
        if (n.file) walk(n.file, path);
      }
    };
    walk(toc.file, "");

    // Installer signature: the TOC's <signature> holds the certificate chain (leaf first);
    // <x-signature style="CMS"> holds a CMS blob, which carries the trusted timestamp.
    const sig = toc.signature as Record<string, any> | undefined;
    const xsig = toc["x-signature"] as Record<string, any> | undefined;
    if (sig || xsig) {
      const certs: string[] = (sig ?? xsig)?.KeyInfo?.X509Data?.X509Certificate ?? [];
      const leafDer = certs[0] ? Buffer.from(String(certs[0]).replace(/\s+/g, ""), "base64") : undefined;
      const authority = leafDer ? matchInstallerCert(leafDer.toString("latin1")) ?? readCms(leafDer).authority : undefined;
      let secureTimestamp = false;
      if (xsig && xsig.offset !== undefined) {
        const off = this.heap + Number(xsig.offset);
        secureTimestamp = readCms(buf.subarray(off, off + Number(xsig.size ?? 0))).secureTimestamp;
      }
      this.signature = { style: String(sig?.["@style"] ?? xsig?.["@style"] ?? ""), authority, certKind: installerKind(authority), secureTimestamp };
    }
  }

  has(path: string): boolean {
    return this.byPath.has(path);
  }

  /** Decoded contents of a file (gzip / zlib / stored). Throws for bzip2/xz, which Node can't decode. */
  read(path: string): Buffer {
    const f = this.byPath.get(path);
    if (!f || f.offset === undefined || f.length === undefined) throw new Error(`Not in package: ${path}`);
    const raw = this.buf.subarray(this.heap + f.offset, this.heap + f.offset + f.length);
    const enc = f.encoding ?? "application/octet-stream";
    if (enc === "application/octet-stream") return Buffer.from(raw);
    if (enc === "application/x-gzip") return raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : inflateSync(raw);
    throw new Error(`${path} uses ${enc} compression, which ShipCheck can't read yet`);
  }
}

function matchInstallerCert(text: string): string | undefined {
  return text.match(/(Developer ID Installer|3rd Party Mac Developer Installer|Mac Installer Distribution)(: [\x20-\x7e]{1,120}?\([A-Z0-9]{10}\))?/)?.[0];
}

/** Installer certificates have their own names; map them onto the app certificate kinds. */
function installerKind(authority: string | undefined): CertKind | undefined {
  if (!authority) return undefined;
  if (/Developer ID Installer/.test(authority)) return "developer-id";
  if (/3rd Party Mac Developer Installer|Mac Installer Distribution/.test(authority)) return "mac-app-distribution";
  return certKindOf(authority);
}

// ---------------------------------------------------------------- cpio (Payload)

export type CpioEntry = { path: string; mode: number; data: Buffer };

/**
 * Decode a cpio archive in "odc" (070707, what pkgbuild writes) or "newc"/"crc" (070701/070702) format.
 * Paths are returned without a leading "./".
 */
export function parseCpio(buf: Buffer): CpioEntry[] {
  const out: CpioEntry[] = [];
  let p = 0;
  while (p + 6 <= buf.length) {
    const magic = buf.toString("latin1", p, p + 6);
    let nameSize: number;
    let fileSize: number;
    let mode: number;
    let hdr: number;
    let pad = (n: number) => n;
    if (magic === "070707") {
      const oct = (o: number, n: number) => parseInt(buf.toString("latin1", p + o, p + o + n), 8);
      mode = oct(18, 6);
      nameSize = oct(59, 6);
      fileSize = oct(65, 11);
      hdr = 76;
    } else if (magic === "070701" || magic === "070702") {
      const hex = (i: number) => parseInt(buf.toString("latin1", p + 6 + i * 8, p + 14 + i * 8), 16);
      mode = hex(1);
      fileSize = hex(6);
      nameSize = hex(11);
      hdr = 110;
      pad = (n: number) => (n + 3) & ~3;
    } else break;
    const nameStart = p + hdr;
    const name = buf.toString("utf8", nameStart, nameStart + nameSize - 1);
    const dataStart = magic === "070707" ? nameStart + nameSize : p + pad(hdr + nameSize);
    if (name === "TRAILER!!!") break;
    const data = buf.subarray(dataStart, dataStart + fileSize);
    out.push({ path: name.replace(/^\.\//, "").replace(/^\.$/, ""), mode, data });
    p = magic === "070707" ? dataStart + fileSize : p + pad(dataStart - p + fileSize);
  }
  return out.filter((e) => e.path);
}
