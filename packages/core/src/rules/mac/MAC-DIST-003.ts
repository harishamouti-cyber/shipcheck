import type { Rule } from "../../types.js";
import { GET_TASK_ALLOW } from "../../knowledge/mac.js";
import { compareVersions } from "../../util/macho.js";
import { VERIFIED_P9, type F, limit, names, shortPath } from "../helpers.js";

export const MAC_DIST_003: Rule = {
  id: "MAC-DIST-003",
  platform: "macos",
  distribution: "direct",
  title: "Other notarization problems (debug entitlement, old SDK, no stapled ticket)",
  guideline: "Notarization requirements",
  severity: "blocker",
  confidence: "certain",
  fix: "Archive and export from Xcode (it strips com.apple.security.get-task-allow), build against the macOS 10.9 SDK or later, keep entitlements as XML, then notarize with `xcrun notarytool submit --wait` and staple with `xcrun stapler staple`.",
  sourceUrl: "https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution",
  lastVerified: VERIFIED_P9,
  check(facts, ctx) {
    const mac = facts.macos;
    if (!mac?.builtBinary) return [];
    const out: F[] = [];
    const debug = mac.code.filter((c) => c.entitlements?.[GET_TASK_ALLOW] === true && c.entitlements?.["com.apple.security.cs.disable-library-validation"] !== true);
    if (debug.length) {
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `${names(debug.map((c) => shortPath(c.path)))} ${debug.length === 1 ? "has" : "have"} the com.apple.security.get-task-allow entitlement (a debug build). The notary service rejects it.`,
        evidence: limit(debug.map((c) => ({ ...c.evidence, detail: GET_TASK_ALLOW })), 4),
      });
    }
    const minSdk = ctx.policy.macos?.notarizationMinSdk ?? "10.9";
    const old = mac.code.filter((c) => c.sdk && c.sdk !== "0.0" && compareVersions(c.sdk, minSdk) < 0);
    if (old.length) {
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `${names(old.map((c) => `${shortPath(c.path)} (SDK ${c.sdk})`))} ${old.length === 1 ? "was" : "were"} built with an SDK older than macOS ${minSdk}. Notarization only works for binaries linked against ${minSdk} or later.`,
        evidence: limit(old.map((c) => c.evidence), 4),
      });
    }
    const bplist = mac.code.filter((c) => c.entitlementsBinaryPlist);
    if (bplist.length) {
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `${names(bplist.map((c) => shortPath(c.path)))} embed entitlements as a binary plist. The notary service rejects these ("Embedded entitlements are invalid").`,
        evidence: limit(bplist.map((c) => c.evidence), 4),
      });
    }
    if (facts.inputKind === "mac-app" && mac.stapled === false) {
      out.push({
        severity: "info",
        confidence: "likely",
        message: "No notarization ticket is stapled to the app. Gatekeeper can still look it up online if it was notarized, but staple it (xcrun stapler staple) so it opens for users who are offline.",
        evidence: [{ file: facts.root, detail: "Contents/CodeResources not found" }],
      });
    }
    return out;
  },
};
