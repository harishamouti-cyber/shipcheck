/**
 * Reader for Electron's app.asar archive. Layout: a Chromium "pickle" header (uint32 4,
 * uint32 header-pickle size), then the pickle (uint32 payload size, uint32 JSON length, JSON),
 * then file data. The JSON is a tree: { files: { name: { files } | { offset: "n", size, unpacked? } } }.
 * Offsets are relative to the end of the header (8 + header-pickle size).
 */
export type AsarFile = { path: string; offset: number; size: number; unpacked: boolean };

export class AsarArchive {
  readonly files: AsarFile[] = [];
  private readonly base: number;

  constructor(private readonly buf: Buffer) {
    if (buf.length < 16 || buf.readUInt32LE(0) !== 4) throw new Error("Not an asar archive");
    const headerSize = buf.readUInt32LE(4);
    const jsonLen = buf.readUInt32LE(12);
    if (16 + jsonLen > buf.length) throw new Error("Truncated asar header");
    const tree = JSON.parse(buf.toString("utf8", 16, 16 + jsonLen)) as Node;
    this.base = 8 + headerSize;
    const walk = (n: Node, prefix: string) => {
      for (const [name, child] of Object.entries(n.files ?? {})) {
        const p = prefix ? `${prefix}/${name}` : name;
        if (child.files) walk(child, p);
        else if (child.size !== undefined) this.files.push({ path: p, offset: Number(child.offset ?? 0), size: Number(child.size), unpacked: !!child.unpacked });
      }
    };
    walk(tree, "");
  }

  /** Contents of a packed file; undefined for unpacked ones (they live in app.asar.unpacked/). */
  read(f: AsarFile): Buffer | undefined {
    if (f.unpacked) return undefined;
    const start = this.base + f.offset;
    return start + f.size <= this.buf.length ? this.buf.subarray(start, start + f.size) : undefined;
  }
}

type Node = { files?: Record<string, Node>; offset?: string; size?: number; unpacked?: boolean };
