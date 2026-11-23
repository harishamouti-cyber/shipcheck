import type { Rule } from "../../types.js";
import { VERIFIED_P10, type F } from "../helpers.js";

export const IOS_PRIV_006: Rule = {
  id: "IOS-PRIV-006",
  platform: "apple",
  title: "Privacy policy link missing from the listing or the app",
  guideline: "Apple 5.1.1(i)",
  severity: "warning",
  confidence: "certain",
  fix: "Add your privacy policy URL in App Store Connect (App Privacy > Privacy Policy URL, or fastlane/metadata/<locale>/privacy_url.txt) and link to it from inside the app, for example in Settings or on the sign-up screen.",
  sourceUrl: "https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage",
  lastVerified: VERIFIED_P10,
  check(facts) {
    const out: F[] = [];
    const locales = [...new Set(facts.listing.map((f) => f.locale))];
    // Listing check: only when fastlane metadata exists (otherwise it lives in App Store Connect).
    if (locales.length) {
      const withUrl = new Set(facts.listing.filter((f) => f.field === "privacy_url" && f.text.trim()).map((f) => f.locale));
      const missing = locales.filter((l) => !withUrl.has(l));
      if (!withUrl.size) {
        out.push({
          severity: "warning",
          confidence: "certain",
          message: `No privacy policy URL in the App Store metadata (no privacy_url.txt in ${missing.join(", ")}). Every app must link to its privacy policy in App Store Connect.`,
          evidence: [{ file: facts.listing[0]!.file.replace(/[^/]+\/[^/]+$/, ""), detail: "privacy_url.txt missing" }],
        });
      }
    }
    const s = facts.signals;
    // In-app check: only from source code, where all UI text is visible; a binary can load the link from a server.
    if (s?.codeScanned && s.privacyLink && !s.privacyLink.length && (facts.inputKind === "xcode-project" || facts.inputKind === "expo-config")) {
      out.push({
        severity: "info",
        confidence: "likely",
        message: `No privacy policy link was found inside the app (searched ${s.searched.join(", ")}). Apple asks for one that's easy to find in the app too, not only in the listing.`,
        evidence: [],
      });
    }
    return out;
  },
};
