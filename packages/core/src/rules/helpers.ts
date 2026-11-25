import type { Evidence, Finding } from "../types.js";

export type F = Omit<Finding, "ruleId">;
export const VERIFIED = "2026-11-22";
/** Rules added in Phase 8, checked against the official pages on this date. */
export const VERIFIED_P8 = "2026-11-23";
/** Mac rules (Phase 9), checked against App Review Guidelines (Last Updated October 16, 2026) and Apple's docs on this date. */
export const VERIFIED_P9 = "2026-11-23";
/** Phase 10 rules (top rejection reasons), checked on this date. */
export const VERIFIED_P10 = "2026-11-23";
/** Upload-validation and security rules, checked on this date. */
export const VERIFIED_P11 = "2026-11-25";
export const GUIDELINES_URL = "https://developer.apple.com/app-store/review/guidelines/";

/** Path inside a Mac bundle shown to people: "Contents/XPCServices/Foo.xpc" rather than the full scan path. */
export function shortPath(p: string): string {
  const i = p.indexOf(".app/Contents/");
  return i >= 0 ? p.slice(i + 5).replace(/\/Contents\/MacOS\/[^/]+$/, "") : p;
}

/** Short list of names: "A, B and 2 more". */
export function names(list: string[], max = 3): string {
  const u = [...new Set(list)];
  if (u.length <= max) return u.length > 1 ? `${u.slice(0, -1).join(", ")} and ${u[u.length - 1]}` : u[0] ?? "";
  return `${u.slice(0, max).join(", ")} and ${u.length - max} more`;
}

export function plural(n: number, word: string, pluralWord = word + "s"): string {
  return `${n} ${n === 1 ? word : pluralWord}`;
}

export function limit<T>(arr: T[], n = 5): T[] {
  return arr.slice(0, n);
}

export function ev(e: Evidence | undefined): Evidence[] {
  return e ? [e] : [];
}

/** Compare dotted versions. Returns NaN when either side isn't numeric. */
export function majorOf(version: string | undefined): number {
  if (!version) return NaN;
  const m = version.match(/^\D*(\d+)/);
  return m ? parseInt(m[1]!, 10) : NaN;
}
