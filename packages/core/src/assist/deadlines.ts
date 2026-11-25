import type { AppFacts, Policy } from "../types.js";
import { DEFAULT_POLICY } from "../engine.js";

export type Deadline = { date: string; title: string; status: "overdue" | "due" | "upcoming" | "ok" | "check"; detail: string; url?: string };

const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

/** Store requirement dates that affect this app, from the policy file (soonest first). */
export function deadlines(facts: AppFacts, opts: { policy?: Policy; now?: Date } = {}): Deadline[] {
  const policy = opts.policy ?? DEFAULT_POLICY;
  const now = opts.now ?? new Date();
  const out: Deadline[] = [];
  const add = (date: string, title: string, fails: boolean | undefined, detail: string, url?: string) => {
    const left = days(now, new Date(date));
    // Unknown (the build doesn't say) is "check": never claim it's overdue or fine.
    const status = fails === undefined ? "check" : fails === false ? "ok" : left < 0 ? "overdue" : left <= 90 ? "due" : "upcoming";
    out.push({ date, title, status, detail, url });
  };
  if (facts.android) {
    const t = policy.android.targetSdk;
    const ff = facts.android.formFactor as keyof typeof t;
    const need = (t[ff] as number | undefined) ?? t.phone;
    const have = facts.android.targetSdk;
    add(t.effectiveDate, `Target Android ${need} (${facts.android.formFactor})`, have === undefined ? undefined : have < need, have === undefined ? "targetSdk could not be read." : `This build targets ${have}; Play needs ${need}${t.extensionUntil ? ` (extension until ${t.extensionUntil})` : ""}.`, t.sourceUrl);
    const n = policy.android.nextTargetSdk;
    if (n) {
      const nneed = ((n as unknown as Record<string, unknown>)[facts.android.formFactor] as number | undefined) ?? n.phone;
      add(n.effectiveDate, `Next: target Android ${nneed}`, have === undefined ? undefined : have < nneed, have === undefined ? "targetSdk could not be read." : `This build targets ${have}.`, t.sourceUrl);
    }
    const b = policy.android.billing;
    const major = facts.android.playBillingVersion ? parseInt(facts.android.playBillingVersion, 10) : undefined;
    if (major !== undefined) add(b.effectiveDate, `Play Billing Library ${b.minMajor}+`, major < b.minMajor, `This build uses Billing ${facts.android.playBillingVersion}.`, b.sourceUrl);
    const libs = facts.android.nativeLibs.filter((l) => /arm64|x86_64/.test(l.abi));
    if (libs.length) {
      const bad = libs.filter((l) => l.zipMisaligned16k || (l.minLoadAlign !== undefined && l.minLoadAlign < 16384));
      add(policy.android.pageSize16k.enforcementDate, "16 KB memory pages", bad.length > 0, bad.length ? `${bad.length} native librar${bad.length === 1 ? "y isn't" : "ies aren't"} 16 KB aligned: ${bad.slice(0, 3).map((l) => l.path.split("/").pop()).join(", ")}.` : "Native libraries are 16 KB aligned.", policy.android.pageSize16k.sourceUrl);
    }
  }
  if (facts.ios && facts.platform === "ios" && policy.apple) {
    const sdk = facts.ios.infoPlist.DTSDKName;
    const m = typeof sdk === "string" ? sdk.match(/^([a-z]+?)(\d+)/) : null;
    const need = m ? policy.apple.minSdk[m[1]!] : policy.apple.minSdk.iphoneos;
    const bad = m && need ? Number(m[2]) < need : undefined;
    add(policy.apple.minSdkEffectiveDate, `Build with Xcode ${policy.apple.minXcode} / iOS ${need} SDK`, bad, m ? `This build was made with ${sdk}.` : "Scan a built .ipa to see which SDK it was made with.", policy.apple.minSdkSourceUrl);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
