import type { Rule } from "../../types.js";
import { VERIFIED, limit } from "../helpers.js";

export const AND_16KB_001: Rule = {
  id: "AND-16KB-001",
  platform: "android",
  title: "Native libraries not aligned for 16 KB memory pages",
  guideline: "Play: 16 KB page size compatibility",
  storeCodes: ["Play Console: 16 KB page size"],
  severity: "blocker",
  confidence: "certain",
  fix: "Rebuild native code with NDK r28+ (16 KB alignment is the default) or add -Wl,-z,max-page-size=16384, upgrade SDKs that ship .so files, and use AGP 8.5.1+ so uncompressed libraries are zip-aligned at 16 KB. Verify with `zipalign -c -P 16 -v 4 app.apk`.",
  sourceUrl: "https://developer.android.com/guide/practices/page-sizes",
  lastVerified: VERIFIED,
  check(facts, { policy, now }) {
    const a = facts.android;
    if (!a) return [];
    const bad = a.nativeLibs.filter((l) => (l.minLoadAlign !== undefined && l.minLoadAlign < 16384) || l.zipMisaligned16k);
    if (!bad.length) return [];
    const deadline = policy.android.pageSize16k.enforcementDate;
    const enforced = now >= new Date(deadline);
    return [{
      severity: enforced ? "blocker" : "warning",
      confidence: "certain",
      message: `${bad.length} 64-bit native librar${bad.length === 1 ? "y is" : "ies are"} not 16 KB compatible. ${enforced ? "Play now blocks" : `From ${deadline} Play will block`} app updates that don't support 16 KB page sizes, and these libraries crash on 16 KB devices.`,
      evidence: limit(bad.map((l) => ({
        file: l.path,
        detail: l.zipMisaligned16k && !(l.minLoadAlign !== undefined && l.minLoadAlign < 16384)
          ? "stored uncompressed but not 16 KB zip-aligned"
          : `LOAD segment alignment 0x${(l.minLoadAlign ?? 0).toString(16)} (needs 0x4000)`,
      })), 10),
    }];
  },
};
