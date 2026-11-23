import { readFileSync } from "node:fs";
import { constants, inflateRawSync } from "node:zlib";

export type ZipEntry = {
  name: string;
  method: number; // 0 = stored, 8 = deflate
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  /** Offset of the first byte of file data inside the archive. */
  dataOffset: number;
  /** Unix symlink (zipped macOS bundles keep framework symlinks this way). */
  symlink?: boolean;
};

/**
 * Minimal ZIP reader (IPA, APK, AAB are all ZIP files).
 * We read the central directory ourselves because we need raw data offsets
 * for the 16 KB alignment check, which common unzip libraries don't expose.
 */
export class ZipArchive {
  readonly entries: ZipEntry[] = [];
  private readonly byName = new Map<string, ZipEntry>();

  constructor(private readonly buf: Buffer) {
    this.readCentralDirectory();
  }

  static fromFile(path: string): ZipArchive {
    return new ZipArchive(readFileSync(path));
  }

  private readCentralDirectory() {
    const b = this.buf;
    // End of central directory record: signature 0x06054b50, search backwards (max comment 65535).
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
      if (b.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error("Not a valid ZIP file (no end of central directory record)");

    let count = b.readUInt16LE(eocd + 10);
    let cdOffset = b.readUInt32LE(eocd + 16);

    if (cdOffset === 0xffffffff || count === 0xffff) {
      // ZIP64: locator sits right before EOCD.
      const loc = eocd - 20;
      if (loc >= 0 && b.readUInt32LE(loc) === 0x07064b50) {
        const z64 = Number(b.readBigUInt64LE(loc + 8));
        count = Number(b.readBigUInt64LE(z64 + 32));
        cdOffset = Number(b.readBigUInt64LE(z64 + 48));
      }
    }

    let p = cdOffset;
    for (let n = 0; n < count; n++) {
      if (b.readUInt32LE(p) !== 0x02014b50) throw new Error("Corrupt ZIP central directory");
      const madeBy = b.readUInt16LE(p + 4) >> 8;
      const method = b.readUInt16LE(p + 10);
      let compressedSize = b.readUInt32LE(p + 20);
      let uncompressedSize = b.readUInt32LE(p + 24);
      const nameLen = b.readUInt16LE(p + 28);
      const extraLen = b.readUInt16LE(p + 30);
      const commentLen = b.readUInt16LE(p + 32);
      const externalAttrs = b.readUInt32LE(p + 38);
      let localHeaderOffset = b.readUInt32LE(p + 42);
      const name = b.toString("utf8", p + 46, p + 46 + nameLen);

      // ZIP64 extended info in extra field.
      let e = p + 46 + nameLen;
      const eEnd = e + extraLen;
      while (e + 4 <= eEnd) {
        const id = b.readUInt16LE(e);
        const size = b.readUInt16LE(e + 2);
        if (id === 0x0001) {
          let q = e + 4;
          if (uncompressedSize === 0xffffffff) { uncompressedSize = Number(b.readBigUInt64LE(q)); q += 8; }
          if (compressedSize === 0xffffffff) { compressedSize = Number(b.readBigUInt64LE(q)); q += 8; }
          if (localHeaderOffset === 0xffffffff) { localHeaderOffset = Number(b.readBigUInt64LE(q)); }
        }
        e += 4 + size;
      }

      const lhNameLen = b.readUInt16LE(localHeaderOffset + 26);
      const lhExtraLen = b.readUInt16LE(localHeaderOffset + 28);
      const dataOffset = localHeaderOffset + 30 + lhNameLen + lhExtraLen;

      const entry: ZipEntry = { name, method, compressedSize, uncompressedSize, localHeaderOffset, dataOffset };
      if (madeBy === 3 && ((externalAttrs >>> 16) & 0o170000) === 0o120000) entry.symlink = true;
      this.entries.push(entry);
      this.byName.set(name, entry);
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  get(name: string): ZipEntry | undefined {
    return this.byName.get(name);
  }

  read(entryOrName: ZipEntry | string): Buffer {
    const entry = typeof entryOrName === "string" ? this.byName.get(entryOrName) : entryOrName;
    if (!entry) throw new Error(`ZIP entry not found: ${String(entryOrName)}`);
    const raw = this.buf.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
    if (entry.method === 0) return Buffer.from(raw);
    if (entry.method === 8) return inflateRawSync(raw);
    throw new Error(`Unsupported ZIP compression method ${entry.method} for ${entry.name}`);
  }

  /** First `n` bytes of an entry without inflating all of it. */
  readHead(entry: ZipEntry, n: number): Buffer {
    const raw = this.buf.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
    if (entry.method === 0) return Buffer.from(raw.subarray(0, n));
    if (entry.method === 8) {
      try {
        return inflateRawSync(raw.subarray(0, Math.min(raw.length, n + 1024)), { finishFlush: constants.Z_SYNC_FLUSH }).subarray(0, n);
      } catch {
        return this.read(entry).subarray(0, n);
      }
    }
    return Buffer.alloc(0);
  }
}
