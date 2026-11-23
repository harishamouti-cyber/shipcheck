import { closeSync, lstatSync, openSync, readFileSync, readSync, readdirSync, readlinkSync } from "node:fs";
import { basename, join, posix } from "node:path";
import type { ZipArchive } from "./zip.js";
import type { CpioEntry } from "./xar.js";

/**
 * A read-only view of the files of a macOS bundle, whatever it came in: a folder on disk,
 * a .zip, or the Payload of a .pkg. Paths are POSIX and relative to the view's root
 * (e.g. "Demo.app/Contents/Info.plist"). Symlinks are listed separately and resolved on read,
 * so framework aliases (Versions/Current, Foo.framework/Foo) are never scanned twice.
 */
export interface BundleFS {
  /** Regular files only. */
  readonly files: string[];
  /** Symlink path → target (as stored). */
  readonly links: Map<string, string>;
  read(path: string): Buffer | undefined;
  /** First `n` bytes, without reading a whole large file when the source allows it. */
  head(path: string, n: number): Buffer | undefined;
  size(path: string): number | undefined;
}

/** Resolve symlinks in `path` (one hop per component, max 16). */
export function resolvePath(fs: Pick<BundleFS, "links">, path: string): string {
  let parts = path.split("/");
  for (let guard = 0; guard < 16; guard++) {
    let changed = false;
    for (let i = 1; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join("/");
      const target = fs.links.get(prefix);
      if (target === undefined) continue;
      const base = target.startsWith("/") ? target.slice(1) : posix.join(posix.dirname(prefix), target);
      parts = posix.normalize([base, ...parts.slice(i)].join("/")).split("/");
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return parts.join("/");
}

/** A bundle folder on disk. Root = the folder that contains it, so paths start with "<Name>.app/". */
export class DirBundleFS implements BundleFS {
  readonly files: string[] = [];
  readonly links = new Map<string, string>();
  private readonly sizes = new Map<string, number>();
  constructor(private readonly parent: string, bundleDir: string, maxFiles = 200_000) {
    const stack = [basename(bundleDir)];
    while (stack.length && this.files.length < maxFiles) {
      const relDir = stack.pop()!;
      let names: string[];
      try {
        names = readdirSync(join(parent, relDir));
      } catch {
        continue;
      }
      for (const name of names) {
        const rel = `${relDir}/${name}`;
        let st;
        try {
          st = lstatSync(join(parent, rel));
        } catch {
          continue;
        }
        if (st.isSymbolicLink()) {
          try {
            this.links.set(rel, readlinkSync(join(parent, rel)));
          } catch {
            /* unreadable link */
          }
        } else if (st.isDirectory()) stack.push(rel);
        else if (st.isFile()) {
          this.files.push(rel);
          this.sizes.set(rel, st.size);
        }
      }
    }
    this.files.sort();
  }
  private abs(path: string): string {
    return join(this.parent, resolvePath(this, path));
  }
  read(path: string): Buffer | undefined {
    try {
      return readFileSync(this.abs(path));
    } catch {
      return undefined;
    }
  }
  head(path: string, n: number): Buffer | undefined {
    let fd: number | undefined;
    try {
      fd = openSync(this.abs(path), "r");
      const b = Buffer.alloc(n);
      const got = readSync(fd, b, 0, n, 0);
      return b.subarray(0, got);
    } catch {
      return undefined;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
  size(path: string): number | undefined {
    return this.sizes.get(resolvePath(this, path));
  }
}

/** Entries of a ZIP (e.g. "Demo.app.zip" from Finder's Compress or `ditto -c -k --keepParent`). */
export class ZipBundleFS implements BundleFS {
  readonly files: string[] = [];
  readonly links = new Map<string, string>();
  constructor(private readonly zip: ZipArchive) {
    for (const e of zip.entries) {
      if (e.name.endsWith("/") || e.name.startsWith("__MACOSX/") || /(^|\/)\._/.test(e.name)) continue;
      if (e.symlink) this.links.set(e.name, zip.read(e).toString("utf8"));
      else this.files.push(e.name);
    }
  }
  read(path: string): Buffer | undefined {
    const e = this.zip.get(resolvePath(this, path));
    return e ? this.zip.read(e) : undefined;
  }
  head(path: string, n: number): Buffer | undefined {
    const e = this.zip.get(resolvePath(this, path));
    return e ? this.zip.readHead(e, n) : undefined;
  }
  size(path: string): number | undefined {
    return this.zip.get(resolvePath(this, path))?.uncompressedSize;
  }
}

/** Files unpacked from a cpio Payload (a .pkg), already in memory. */
export class MemoryBundleFS implements BundleFS {
  readonly files: string[] = [];
  readonly links = new Map<string, string>();
  private readonly data = new Map<string, Buffer>();
  constructor(entries: CpioEntry[], prefix = "") {
    for (const e of entries) {
      const path = prefix + e.path;
      const type = e.mode & 0o170000;
      if (type === 0o120000) this.links.set(path, e.data.toString("utf8"));
      else if (type === 0o100000 || type === 0) {
        this.files.push(path);
        this.data.set(path, e.data);
      }
    }
  }
  read(path: string): Buffer | undefined {
    return this.data.get(resolvePath(this, path));
  }
  head(path: string, n: number): Buffer | undefined {
    return this.read(path)?.subarray(0, n);
  }
  size(path: string): number | undefined {
    return this.read(path)?.length;
  }
}
