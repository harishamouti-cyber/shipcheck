import type { Rule } from "../../types.js";
import { GUIDELINES_URL, VERIFIED_P9, type F, limit } from "../helpers.js";

const LABEL = { kext: "a kernel extension", installer: "an installer package", "privileged-helper": "a privileged helper tool (SMJobBless)", "launch-daemon": "a launch daemon (runs as root)" } as const;

export const MAC_SELF_001: Rule = {
  id: "MAC-SELF-001",
  platform: "macos",
  title: "Bundles an installer or kext, or installs outside its container",
  guideline: "Apple 2.4.5(ii), (iv), (v)",
  severity: "blocker",
  confidence: "certain",
  fix: "Ship one self-contained app bundle: remove bundled .pkg installers, kernel extensions, privileged helpers and launch daemons, drop code that asks for root, and keep files inside the app's container (or folders the user picks). Extra features belong in the app itself or in app/system extensions Apple allows.",
  sourceUrl: GUIDELINES_URL,
  lastVerified: VERIFIED_P9,
  check(facts) {
    const mac = facts.macos;
    if (!mac) return [];
    const out: F[] = [];
    for (const kind of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
      const items = mac.bundledInstallers.filter((b) => b.kind === kind);
      if (!items.length) continue;
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `The app contains ${LABEL[kind]}. Mac App Store apps must be self-contained, may not install code in shared locations, and may not ask for root.`,
        evidence: limit(items.map((i) => i.evidence), 3),
      });
    }
    const root = mac.installOutsideContainer.filter((u) => u.key !== "shared-location");
    if (root.length) {
      out.push({
        severity: "blocker",
        confidence: "likely",
        message: `The ${root.some((u) => u.origin === "code") ? "code" : "app binary"} uses ${[...new Set(root.map((u) => u.symbol))].join(", ")}. Mac App Store apps may not escalate to root, use setuid, or install kexts and packages.`,
        evidence: limit(root.map((u) => u.evidence), 3),
      });
    }
    const shared = mac.installOutsideContainer.filter((u) => u.key === "shared-location");
    if (shared.length) {
      out.push({
        severity: "warning",
        confidence: "likely",
        message: "The app refers to shared system folders (/Library/…, /usr/local/…, /Applications). A sandboxed app can't write there, and installing files outside the container isn't allowed. Check it only reads these paths.",
        evidence: limit(shared.map((u) => u.evidence), 3),
      });
    }
    return out;
  },
};
