import type { AppFacts, Rule } from "../../types.js";

/** Essential things a scan of this kind must be able to read. Anything missing means other rules couldn't run. */
export function unreadable(facts: AppFacts): string[] {
  const out: string[] = [];
  const project = facts.inputKind === "xcode-project" || facts.inputKind === "android-project";
  // app.config.js/ts is code; Okayed never runs it, so the settings inside it are unknown.
  if (facts.inputKind === "expo-config" && !(facts.ios ? facts.ios.infoPlistPath : facts.android?.manifestPath))
    out.push("app.config.js/ts (purpose strings, permissions and SDK versions weren't checked). Run `npx expo config --json > .okayed/expo-config.json` and scan again");
  if (facts.ios) {
    if (facts.inputKind !== "expo-config" && !Object.keys(facts.ios.infoPlist).length) out.push("the app's Info.plist (purpose strings, background modes and export compliance weren't checked)");
    if (!facts.bundleId && facts.inputKind !== "expo-config") out.push("the bundle identifier (the wrong target may have been scanned)");
    else if (facts.bundleId && /\b(?:ui)?tests?$/i.test(facts.bundleId)) out.push(`the app target (found ${facts.bundleId}, which looks like a test target)`);
  }
  if (facts.android && facts.inputKind === "android-project") {
    if (facts.android.targetSdk === undefined && !facts.android.targetSdkFromFlutter) out.push("targetSdk (the Google Play target API rule couldn't run)");
    if (!facts.android.manifestPath && !facts.android.manifest.packageName && !facts.android.permissions.length) out.push("AndroidManifest.xml (permissions and services weren't checked)");
  }
  if (project && facts.signals && !facts.signals.codeScanned) out.push("app source code (account, login, purchase and AI rules couldn't run)");
  if (facts.macos?.builtBinary && facts.macos.code[0]?.signed === false) out.push("the app's entitlements (it isn't code-signed)");
  return out;
}

/** Never let a scan that couldn't read the essentials look like a clean pass. */
export const SCAN_001: Rule = {
  id: "SCAN-001",
  platform: "all",
  distribution: "any",
  title: "Some checks couldn't run",
  guideline: "Okayed scan coverage",
  severity: "warning",
  confidence: "certain",
  fix: "Scan the folder that holds the .xcodeproj or Gradle settings, or scan the built app (.ipa, .apk, .aab, Mac .app/.pkg), which always contains the final values. If the project uses an unusual setup, please report it so Okayed can read it.",
  sourceUrl: "https://github.com/useokayed/action#readme",
  lastVerified: "2026-11-25",
  check(facts) {
    const list = unreadable(facts);
    if (!list.length) {
      // Normal for Flutter: the value only exists once the Flutter SDK is installed. Say so, but don't warn.
      if (!facts.android?.targetSdkFromFlutter) return [];
      return [{
        severity: "info",
        confidence: "certain",
        message: "targetSdk is your Flutter SDK's default (flutter.targetSdkVersion), so the Google Play target API rule couldn't run here. Run `flutter pub get` first or scan the .aab to check it.",
        evidence: facts.android.manifestPath ? [{ file: facts.android.manifestPath }] : [],
      }];
    }
    return [{
      severity: "warning",
      confidence: "certain",
      message: `Okayed couldn't read ${list.join("; ")}. Treat this result as incomplete: a clean score here doesn't mean the app was fully checked.`,
      evidence: [],
    }];
  },
};
