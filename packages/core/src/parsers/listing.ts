import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ListingField } from "../types.js";
import { exists, readText, rel } from "../util/fs.js";

const APPLE_FIELDS = new Set([
  "name", "subtitle", "description", "keywords", "promotional_text", "release_notes",
  "marketing_url", "support_url", "privacy_url",
]);

/**
 * Read App Store listing text from fastlane's metadata folder
 * (fastlane/metadata/<locale>/<field>.txt), the de facto standard layout.
 */
export function readAppleListing(root: string, searchDirs: string[]): ListingField[] {
  const out: ListingField[] = [];
  for (const dir of searchDirs) {
    const meta = join(dir, "fastlane", "metadata");
    if (!exists(meta)) continue;
    for (const locale of safeList(meta)) {
      const ldir = join(meta, locale);
      if (locale === "android" || locale === "review_information" || !isDir(ldir)) continue;
      for (const f of safeList(ldir)) {
        const field = f.replace(/\.txt$/, "");
        if (!f.endsWith(".txt") || !APPLE_FIELDS.has(field)) continue;
        const text = readText(join(ldir, f));
        if (text !== undefined) out.push({ locale, field, text, file: rel(root, join(ldir, f)) });
      }
    }
    if (out.length) break;
  }
  return out;
}

/**
 * fastlane deliver's App Review details (fastlane/metadata/review_information/*.txt).
 * Only returned when the folder exists; values are trimmed. Passwords are read only to check they're set.
 */
export function readAppleReviewInfo(root: string, searchDirs: string[]): { demoUser?: string; demoPassword?: string; notes?: string; file: string } | undefined {
  for (const dir of searchDirs) {
    const ri = join(dir, "fastlane", "metadata", "review_information");
    if (!exists(ri) || !isDir(ri)) continue;
    const read = (f: string) => readText(join(ri, f))?.trim() || undefined;
    return { demoUser: read("demo_user.txt"), demoPassword: read("demo_password.txt") ? "set" : undefined, notes: read("notes.txt"), file: rel(root, ri) };
  }
  return undefined;
}

function safeList(d: string): string[] {
  try {
    return readdirSync(d);
  } catch {
    return [];
  }
}
function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
