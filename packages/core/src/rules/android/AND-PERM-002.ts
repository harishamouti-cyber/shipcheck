import type { Rule } from "../../types.js";
import { ANDROID_PERMISSION_USES } from "../../knowledge/android-permissions.js";
import { VERIFIED_P8, type F, names } from "../helpers.js";

export const AND_PERM_002: Rule = {
  id: "AND-PERM-002",
  platform: "android",
  title: "Permission declared but not used",
  guideline: "Play: Permissions and APIs that access sensitive information",
  severity: "info",
  confidence: "likely",
  fix: "Remove the uses-permission line from AndroidManifest.xml if no current feature needs it (for Expo, remove it from android.permissions or add it to android.blockedPermissions). Play only allows sensitive permissions that current features need. Check first that an SDK doesn't rely on it.",
  sourceUrl: "https://support.google.com/googleplay/android-developer/answer/9888170",
  lastVerified: VERIFIED_P8,
  check(facts) {
    const a = facts.android;
    // Needs source: built APKs/AABs contain every SDK's merged permissions, so "unused" can't be judged.
    if (!a?.permissionUsage) return [];
    const out: F[] = [];
    const where = facts.signals?.searched.filter((s) => s !== "UI strings").join("/") || "app";
    for (const use of ANDROID_PERMISSION_USES) {
      const declared = use.permissions.filter((p) => a.permissions.includes(p));
      if (!declared.length || declared.some((p) => a.permissionUsage![p])) continue;
      const short = declared.map((p) => p.replace("android.permission.", ""));
      out.push({
        severity: "info",
        confidence: "likely",
        message: `${names(short)} ${declared.length > 1 ? "are" : "is"} declared, but no ${use.label} use was found in your ${where} code or dependency names. Remove unused permissions: Play only allows the ones current features need.`,
        evidence: declared.map((p) => a.manifest.permissionEvidence?.[p] ?? { file: a.manifestPath, detail: p }),
      });
    }
    return out;
  },
};
