import type { Rule } from "../../types.js";
import { SANDBOX } from "../../knowledge/mac.js";
import { GUIDELINES_URL, VERIFIED_P9, type F, limit, names, shortPath } from "../helpers.js";

export const MAC_SBX_001: Rule = {
  id: "MAC-SBX-001",
  platform: "macos",
  title: "App Sandbox is not enabled",
  guideline: "Apple 2.4.5(i)",
  storeCodes: ["ITMS-90296"],
  severity: "blocker",
  confidence: "certain",
  fix: "In Xcode, select each macOS target (the app and every helper, login item and XPC service) > Signing & Capabilities > + Capability > App Sandbox, then tick only the access it needs. Command-line helper tools need com.apple.security.app-sandbox and com.apple.security.inherit.",
  sourceUrl: "https://developer.apple.com/documentation/security/app-sandbox",
  lastVerified: VERIFIED_P9,
  check(facts) {
    const mac = facts.macos;
    if (!mac) return [];
    const out: F[] = [];
    const main = mac.code.find((c) => c.role === "main");
    // Unsigned builds have no readable entitlements; MAC-SIGN-001 reports those instead.
    if (main && main.signed !== false && main.entitlements?.[SANDBOX] !== true) {
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: mac.builtBinary
          ? "The app's code signature has no com.apple.security.app-sandbox entitlement. Mac App Store apps must be sandboxed, and App Store Connect rejects the upload."
          : `The ${main.path} target doesn't enable App Sandbox (no com.apple.security.app-sandbox in its entitlements file, and ENABLE_APP_SANDBOX isn't YES). Mac App Store apps must be sandboxed.`,
        evidence: [main.evidence],
      });
    }
    const helpers = mac.code.filter((c) => c.role !== "main" && c.executable && c.signed !== false && c.entitlements?.[SANDBOX] !== true);
    if (helpers.length) {
      out.push({
        severity: "blocker",
        // An XPC service nested inside another helper, with no entitlements at all, may be covered by its parent; say "likely".
        confidence: mac.builtBinary && helpers.every((h) => Object.keys(h.entitlements ?? {}).length || (h.path.match(/\.(?:app|xpc|appex)\//g) ?? []).length < 3) ? "certain" : "likely",
        message: `${helpers.length === 1 ? "A helper isn't" : `${helpers.length} helpers aren't`} sandboxed: ${names(helpers.map((h) => `${shortPath(h.path)} (${h.role.replace(/-/g, " ")})`))}. Every executable in a Mac App Store app, including login items, XPC services and tools, needs its own App Sandbox entitlement.`,
        evidence: limit(helpers.map((h) => h.evidence), 5),
      });
    }
    return out;
  },
};
