import type { CodeUsage } from "../types.js";
import { isCommentLine, lineOf, readText, rel } from "../util/fs.js";

export type PatternGroup = { key: string; patterns: RegExp[] };

/**
 * Scan source files for pattern groups. Returns at most `maxPerKey` evidence items per key,
 * skipping matches on comment lines.
 */
export function scanSources(root: string, files: string[], groups: PatternGroup[], maxPerKey = 3): CodeUsage[] {
  const out: CodeUsage[] = [];
  const counts = new Map<string, number>();
  for (const file of files) {
    const text = readText(file);
    if (!text) continue;
    for (const g of groups) {
      if ((counts.get(g.key) ?? 0) >= maxPerKey) continue;
      for (const re of g.patterns) {
        const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
        let m: RegExpExecArray | null;
        let found = false;
        while ((m = global.exec(text))) {
          if (isCommentLine(text, m.index)) continue;
          out.push({
            key: g.key,
            symbol: m[0].trim().slice(0, 80),
            origin: "code",
            evidence: { file: rel(root, file), line: lineOf(text, m.index), detail: m[0].trim().slice(0, 80) },
          });
          counts.set(g.key, (counts.get(g.key) ?? 0) + 1);
          found = true;
          break;
        }
        if (found) break;
      }
    }
  }
  return out;
}

/** Search a compiled binary for symbol strings. A trailing "\0" means match as an exact C symbol. */
export function scanBinary(binary: Buffer, file: string, groups: { key: string; symbols: string[] }[]): CodeUsage[] {
  const out: CodeUsage[] = [];
  for (const g of groups) {
    for (const sym of g.symbols) {
      const needle = sym.endsWith("\0") ? "\0" + sym : sym;
      if (binary.indexOf(needle, 0, "latin1") >= 0) {
        const clean = sym.replace(/\0/g, "");
        out.push({ key: g.key, symbol: clean, origin: "binary", evidence: { file, detail: `binary references ${clean}` } });
        break;
      }
    }
  }
  return out;
}
