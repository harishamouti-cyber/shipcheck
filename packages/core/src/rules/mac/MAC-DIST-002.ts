import type { Rule } from "../../types.js";
import { VERIFIED_P9, type F, limit, names, shortPath } from "../helpers.js";

const KIND_LABEL: Record<string, string> = {
  "apple-distribution": "Apple Distribution (App Store) certificate",
  "mac-app-distribution": "Mac App Distribution certificate",
  development: "development certificate",
  "app-store-resigned": "Mac App Store signature",
  other: "non-Developer ID certificate",
};

export const MAC_DIST_002: Rule = {
  id: "MAC-DIST-002",
  platform: "macos",
  distribution: "direct",
  title: "Not signed with Developer ID and a secure timestamp (outside the store)",
  guideline: "Notarization requirements",
  severity: "blocker",
  confidence: "certain",
  fix: "Export with Xcode Organizer > Distribute App > Direct Distribution (Developer ID), which signs everything with your Developer ID Application certificate and a secure timestamp. When signing by hand, use `codesign --timestamp --options runtime`; sign .pkg files with your Developer ID Installer certificate (`productsign`).",
  sourceUrl: "https://developer.apple.com/documentation/security/resolving-common-notarization-issues",
  lastVerified: VERIFIED_P9,
  check(facts) {
    const mac = facts.macos;
    if (!mac?.builtBinary) return [];
    const out: F[] = [];
    const signed = mac.code.filter((c) => c.signed);
    const wrongCert = signed.filter((c) => c.adhoc || (c.certKind && c.certKind !== "developer-id" && c.certKind !== "apple"));
    if (wrongCert.length) {
      const main = wrongCert.find((c) => c.role === "main") ?? wrongCert[0]!;
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `${names(wrongCert.map((c) => shortPath(c.path)))} ${wrongCert.length === 1 ? "is" : "are"} signed with ${main.adhoc ? "an ad hoc signature" : `a ${KIND_LABEL[main.certKind ?? "other"] ?? "non-Developer ID certificate"}`}${main.authority ? ` (${main.authority})` : ""}. Apps distributed outside the Mac App Store must be signed with a Developer ID Application certificate, or notarization fails.`,
        evidence: limit(wrongCert.map((c) => c.evidence), 4),
      });
    }
    const noTs = signed.filter((c) => !c.adhoc && c.certKind === "developer-id" && !c.secureTimestamp);
    if (noTs.length) {
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: `${names(noTs.map((c) => shortPath(c.path)))} ${noTs.length === 1 ? "has" : "have"} no secure timestamp. The notary service rejects it ("The signature does not include a secure timestamp").`,
        evidence: limit(noTs.map((c) => c.evidence), 4),
      });
    }
    const pkg = mac.installer;
    if (pkg && (!pkg.signed || pkg.certKind !== "developer-id")) {
      out.push({
        severity: "blocker",
        confidence: "certain",
        message: pkg.signed
          ? `The installer package is signed with "${pkg.authority ?? "an unknown certificate"}". Packages distributed outside the store must be signed with a Developer ID Installer certificate.`
          : "The installer package isn't signed. Sign it with your Developer ID Installer certificate (productsign) before notarizing.",
        evidence: [{ detail: "installer package signature (xar)" }],
      });
    } else if (pkg && pkg.secureTimestamp === false) {
      out.push({
        severity: "warning",
        confidence: "likely",
        message: "The installer package's signature has no trusted timestamp. productbuild and productsign add one by default when they can reach timestamp.apple.com.",
        evidence: [{ detail: "installer package signature (xar)" }],
      });
    }
    return out;
  },
};
