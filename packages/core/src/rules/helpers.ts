import type { Evidence, Finding } from "../types.js";

export type F = Omit<Finding, "ruleId">;
export const VERIFIED = "2026-11-22";
/** Rules added in Phase 8, checked against the official pages on this date. */
export const VERIFIED_P8 = "2026-11-23";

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
