import type { Rule } from "../../types.js";
import { LOGIN_APIS } from "../../knowledge/mac.js";
import { GUIDELINES_URL, VERIFIED_P9, type F, limit } from "../helpers.js";

export const MAC_LOGIN_001: Rule = {
  id: "MAC-LOGIN-001",
  platform: "macos",
  title: "Starts at login without the approved API or the user's consent",
  guideline: "Apple 2.4.5(iii)",
  severity: "warning",
  confidence: "likely",
  fix: "Register the login item with SMAppService.mainApp (macOS 13+) or SMAppService.loginItem(identifier:), and only after the user turns on a \"Launch at login\" setting in your app. Don't write LaunchAgents plists or use the old LSSharedFileList / System Events tricks.",
  sourceUrl: "https://developer.apple.com/documentation/servicemanagement/smappservice",
  lastVerified: VERIFIED_P9,
  check(facts) {
    const mac = facts.macos;
    if (!mac?.loginItems.length) return [];
    const out: F[] = [];
    const api = (id: string) => LOGIN_APIS.find((l) => l.id === id);
    const unapproved = mac.loginItems.filter((l) => api(l.id) && !api(l.id)!.approved);
    if (unapproved.length) {
      out.push({
        severity: "warning",
        confidence: "likely",
        message: `The app starts itself at login with ${[...new Set(unapproved.map((l) => l.name))].join(", ")} instead of SMAppService. That bypasses the Login Items list the user controls.`,
        evidence: limit(unapproved.map((l) => l.evidence), 3),
      });
    }
    const legacy = mac.loginItems.filter((l) => l.id === "SMLoginItemSetEnabled");
    if (legacy.length && !mac.loginItems.some((l) => l.id === "SMAppService" || l.id === "LaunchAtLogin")) {
      out.push({
        severity: "info",
        confidence: "likely",
        message: "The app uses SMLoginItemSetEnabled, which Apple replaced with SMAppService in macOS 13. It still works, but move to SMAppService when you can drop older macOS versions.",
        evidence: limit(legacy.map((l) => l.evidence), 2),
      });
    }
    if (!mac.loginConsent.length) {
      out.push({
        severity: "warning",
        confidence: "likely",
        message: "The app can launch at login, but no \"Launch at login\" / \"Open at login\" setting was found in its text. Apps may not run at login without the user's consent; turn it on only from a user choice, and mention it in review notes.",
        evidence: limit(mac.loginItems.map((l) => l.evidence), 3),
      });
    }
    return out;
  },
};
