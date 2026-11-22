import type { Evidence, Finding } from "../types.js";

export type F = Omit<Finding, "ruleId">;
export const VERIFIED = "2026-11-22";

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
