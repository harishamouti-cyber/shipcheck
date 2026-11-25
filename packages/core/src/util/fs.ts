import { readdirSync, statSync, readFileSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Folders that belong to dependencies or build output, never app code. */
export const VENDOR_DIRS = new Set([
  "node_modules",
  "Pods",
  "Carthage",
  ".build",
  "build",
  "DerivedData",
  "SourcePackages",
  ".git",
  ".gradle",
  ".idea",
  ".dart_tool",
  ".expo",
  "vendor",
  ".turbo",
  "dist",
  "fastlane", // scanned separately for listing text
]);

export type WalkOptions = {
  exts?: string[];
  skipDirs?: Set<string>;
  maxFiles?: number;
  /** Max file size to include, bytes. Default 2 MB. */
  maxSize?: number;
  /** Also look inside asset catalogs (skipped by default: thousands of images). */
  assets?: boolean;
};

/** Recursively list files under root (absolute paths), skipping vendor dirs. */
export function walk(root: string, opts: WalkOptions = {}): string[] {
  const skip = opts.skipDirs ?? VENDOR_DIRS;
  const maxFiles = opts.maxFiles ?? 50_000;
  const maxSize = opts.maxSize ?? 2 * 1024 * 1024;
  const out: string[] = [];
  const stack = [root];
  while (stack.length && out.length < maxFiles) {
    const dir = stack.pop()!;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const full = join(dir, name);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (skip.has(name) || (!opts.assets && name.endsWith(".xcassets"))) continue;
        stack.push(full);
      } else if (st.isFile()) {
        if (st.size > maxSize) continue;
        if (!opts.exts || opts.exts.some((e) => name.endsWith(e))) out.push(full);
      }
    }
  }
  return out.sort();
}

export function rel(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

/** Read a text file, with Windows line endings normalised so line-based parsing works. */
export function readText(file: string): string | undefined {
  try {
    const t = readFileSync(file, "utf8");
    return t.includes("\r") ? t.replace(/\r\n?/g, "\n") : t;
  } catch {
    return undefined;
  }
}

export function exists(p: string): boolean {
  return existsSync(p);
}

export function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** True if a line is a comment in C-like languages (rough, good enough to skip obvious comments). */
export function isCommentLine(text: string, index: number): boolean {
  const start = text.lastIndexOf("\n", index) + 1;
  const prefix = text.slice(start, index).trimStart();
  return prefix.startsWith("//") || prefix.startsWith("*") || prefix.startsWith("/*") || prefix.startsWith("#");
}
