import type { Rule } from "../../types.js";
import { limit, names, plural, VERIFIED_P11, type F } from "../helpers.js";

export const AND_MAN_001: Rule = {
  id: "AND-MAN-001",
  platform: "android",
  title: "Manifest setting that stops install or upload",
  guideline: "Android 12 behavior changes / Play Console upload checks",
  storeCodes: ["Play Console: debuggable APK", "INSTALL_PARSE_FAILED_MANIFEST_MALFORMED"],
  severity: "blocker",
  confidence: "certain",
  fix: "Add android:exported (true only for components other apps must start, such as the launcher activity) to every component with an intent filter. Remove android:debuggable: the build type sets it. Upload the release build.",
  sourceUrl: "https://developer.android.com/about/versions/12/behavior-changes-12#exported",
  lastVerified: VERIFIED_P11,
  check(facts) {
    const a = facts.android;
    if (!a) return [];
    const out: F[] = [];
    const built = facts.inputKind !== "android-project";
    const missing = (a.targetSdk ?? 0) >= 31 ? (a.manifest.missingExported ?? []) : [];
    if (missing.length)
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `${plural(missing.length, "component")} with an intent filter ${missing.length === 1 ? "doesn't" : "don't"} set android:exported (${names(missing.map((m) => m.split(".").pop()!))}). From Android 12 (target 31) the app doesn't build or install without it.`,
        evidence: limit(missing.map((m) => ({ file: a.manifestPath, detail: m }))),
      });
    if (a.manifest.debuggable)
      out.push({
        severity: built ? "warning" : "blocker",
        confidence: "certain",
        message: built
          ? "This is a debug build (android:debuggable is true). Play Console doesn't accept debuggable builds: upload the release build."
          : "The manifest sets android:debuggable=\"true\", so release builds are debuggable too. Play Console rejects them.",
        evidence: [{ file: a.manifestPath, detail: "android:debuggable = true" }],
      });
    return out;
  },
};
