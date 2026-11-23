import type { Rule } from "../../types.js";
import { VERIFIED_P9, type F, limit } from "../helpers.js";

const TEXT_FIELDS = new Set(["name", "subtitle", "description", "keywords", "promotional_text", "release_notes"]);
/** Non-Apple desktop platforms. Android is IOS-META-001's job; Apple platforms are allowed (2.3.10). */
const OTHER_DESKTOP = /\b(windows(?! (?:key|menu|title))(?: ?(?:10|11|pc|version|users?))?|microsoft store|linux|ubuntu|chrome ?os|chromebook)\b/i;
/** Screenshots meant for other devices, by fastlane's file naming. */
const OTHER_DEVICE = /iphone|ipad|watch|apple ?tv|vision|APP_I(?:PHONE|PAD)/i;

export const MAC_META_001: Rule = {
  id: "MAC-META-001",
  platform: "macos",
  title: "Mac listing mentions other platforms, or screenshots aren't a Mac size",
  guideline: "Apple 2.3.10 / 2.3.3",
  severity: "warning",
  confidence: "certain",
  fix: "Remove references to Windows, Linux or other non-Apple platforms from the Mac listing. Upload Mac screenshots in a 16:10 size App Store Connect accepts (1280×800, 1440×900, 2560×1600 or 2880×1800) that show the app in use.",
  sourceUrl: "https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications",
  lastVerified: VERIFIED_P9,
  check(facts, ctx) {
    const out: F[] = [];
    for (const f of facts.listing) {
      if (!TEXT_FIELDS.has(f.field)) continue;
      const m = f.text.match(OTHER_DESKTOP);
      if (m) {
        out.push({
          severity: "warning",
          confidence: "likely",
          message: `${f.locale} ${f.field} mentions "${m[0]}". Apple asks Mac listings to focus on the Mac and leave out other platforms.`,
          evidence: [{ file: f.file, line: 1, detail: `${f.locale}/${f.field}` }],
        });
      }
    }
    const sizes = ctx.policy.macos?.screenshotSizes ?? [];
    const bad = (facts.macos?.screenshots ?? []).filter((s) => !OTHER_DEVICE.test(s.file) && s.width && s.height && !sizes.some(([w, h]) => w === s.width && h === s.height));
    if (bad.length && sizes.length) {
      out.push({
        severity: "warning",
        confidence: "certain",
        message: `${bad.length === 1 ? "1 screenshot isn't" : `${bad.length} screenshots aren't`} a Mac App Store size (${limit(bad, 3).map((b) => `${b.width}×${b.height}`).join(", ")}). App Store Connect accepts ${sizes.map(([w, h]) => `${w}×${h}`).join(", ")}.`,
        evidence: limit(bad.map((b) => ({ file: b.file, detail: `${b.width}×${b.height}` })), 5),
      });
    }
    return out;
  },
};
