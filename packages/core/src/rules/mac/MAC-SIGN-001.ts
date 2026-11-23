import type { Rule } from "../../types.js";
import { VERIFIED_P9, type F, limit, names, shortPath } from "../helpers.js";

export const MAC_SIGN_001: Rule = {
  id: "MAC-SIGN-001",
  platform: "macos",
  distribution: "any",
  title: "Code isn't signed, or is signed by different teams",
  guideline: "Apple code signing requirements",
  severity: "blocker",
  confidence: "certain",
  fix: "Archive in Xcode and export with Distribute App, which signs the app and everything inside it with your team's certificate. If you copy in prebuilt frameworks or helpers, enable Code Sign On Copy so they are re-signed with your team.",
  sourceUrl: "https://developer.apple.com/documentation/security/resolving-common-notarization-issues",
  lastVerified: VERIFIED_P9,
  check(facts) {
    const mac = facts.macos;
    if (!mac) return [];
    const out: F[] = [];
    const store = mac.distribution === "app-store";
    if (mac.builtBinary) {
      const unsigned = mac.code.filter((c) => c.signed === false);
      if (unsigned.length) {
        out.push({
          severity: "blocker",
          confidence: "certain",
          message: `${unsigned.length === 1 ? "1 piece of code isn't" : `${unsigned.length} pieces of code aren't`} code-signed (no signature, or only the linker's ad-hoc one): ${names(unsigned.map((c) => shortPath(c.path)))}. ${store ? "App Store Connect" : "The notary service"} rejects builds with unsigned code.`,
          evidence: limit(unsigned.map((c) => c.evidence), 5),
        });
      }
      const main = mac.code.find((c) => c.role === "main");
      const team = main?.teamId;
      if (team) {
        const others = mac.code.filter((c) => c.signed && c.teamId && c.teamId !== team && c.certKind !== "apple");
        if (others.length) {
          const relaxed = main?.entitlements?.["com.apple.security.cs.disable-library-validation"] === true;
          out.push({
            severity: relaxed ? "warning" : "blocker",
            confidence: "likely",
            message: `The app is signed by team ${team}, but ${names(others.map((c) => `${shortPath(c.path)} (${c.teamId})`))} ${others.length === 1 ? "is" : "are"} signed by another team. macOS refuses to load code from another team into a hardened or sandboxed app${relaxed ? " unless library validation is off, as it is here" : ""}.`,
            evidence: limit(others.map((c) => c.evidence), 5),
          });
        }
      }
      if (store && main?.signed && (main.adhoc || main.certKind === "development")) {
        out.push({
          severity: "warning",
          confidence: "likely",
          message: `This build is signed for development (${main.adhoc ? "ad hoc" : main.authority ?? "development certificate"}). App Store uploads need an Apple Distribution signature; if you scanned a debug build, scan the one you export instead.`,
          evidence: [main.evidence],
        });
      }
      const pkg = mac.installer;
      if (store && pkg && (!pkg.signed || pkg.certKind !== "mac-app-distribution")) {
        out.push({
          severity: "blocker",
          confidence: "likely",
          message: pkg.signed
            ? `The installer package is signed with "${pkg.authority ?? "an unknown certificate"}". Mac App Store packages must be signed with your Mac Installer Distribution (3rd Party Mac Developer Installer) certificate.`
            : "The installer package isn't signed. Mac App Store packages must be signed with your Mac Installer Distribution (3rd Party Mac Developer Installer) certificate.",
          evidence: [{ detail: "installer package signature (xar)" }],
        });
      }
    } else {
      const teams = new Map<string, string[]>();
      for (const c of mac.code) if (c.teamId) teams.set(c.teamId, [...(teams.get(c.teamId) ?? []), c.path]);
      if (teams.size > 1) {
        out.push({
          severity: "warning",
          confidence: "likely",
          message: `Targets use different DEVELOPMENT_TEAM values (${[...teams].map(([t, p]) => `${t}: ${names(p, 2)}`).join("; ")}). Everything embedded in the app should be signed by the app's team.`,
          evidence: limit(mac.code.filter((c) => c.teamId).map((c) => c.evidence), 4),
        });
      }
    }
    return out;
  },
};
