import type { Rule } from "../../types.js";
import { VERIFIED, type F } from "../helpers.js";

const TEXT_FIELDS = new Set(["name", "subtitle", "description", "keywords", "promotional_text", "release_notes"]);
const URL_FIELDS = new Set(["marketing_url", "support_url", "privacy_url"]);
const OTHER_PLATFORMS = /\b(android|google play|play store|windows phone|blackberry|galaxy store|huawei appgallery)\b/i;
const PLACEHOLDER = /\b(lorem ipsum|todo|tbd|fixme|placeholder|insert [\w\s]{1,20} here|your app name|xxx+)\b/i;
const PROFANITY = /\b(fuck\w*|shit\w*|bitch\w*|cunt\w*|asshole\w*|motherfuck\w*)\b/i;
const LIMITS: Record<string, number> = { name: 30, subtitle: 30, keywords: 100, promotional_text: 170, description: 4000 };

export const IOS_META_001: Rule = {
  id: "IOS-META-001",
  platform: "apple",
  title: "App Store listing text problems",
  guideline: "Apple 2.3.1 / 2.3.10 / 2.3.7",
  severity: "warning",
  confidence: "certain",
  fix: "Edit the listing text in fastlane/metadata (or App Store Connect): remove references to other platforms, placeholder text and profanity, keep fields within Apple's length limits, and use full https:// URLs.",
  sourceUrl: "https://developer.apple.com/app-store/review/guidelines/#accurate-metadata",
  lastVerified: VERIFIED,
  check(facts) {
    const out: F[] = [];
    for (const f of facts.listing) {
      const text = f.text.trim();
      const evidence = [{ file: f.file, line: 1, detail: `${f.locale}/${f.field}` }];
      if (TEXT_FIELDS.has(f.field)) {
        const other = text.match(OTHER_PLATFORMS);
        if (other) out.push({ severity: "warning", confidence: "certain", message: `${f.locale} ${f.field} mentions "${other[0]}". Apple rejects listings that reference other mobile platforms (2.3.10).`, evidence });
        const ph = text.match(PLACEHOLDER);
        if (ph) out.push({ severity: "warning", confidence: "certain", message: `${f.locale} ${f.field} contains placeholder text: "${ph[0]}".`, evidence });
        const bad = text.match(PROFANITY);
        if (bad) out.push({ severity: "warning", confidence: "likely", message: `${f.locale} ${f.field} contains possible profanity ("${bad[0]}").`, evidence });
        const max = LIMITS[f.field];
        if (max && [...text].length > max) out.push({ severity: "warning", confidence: "certain", message: `${f.locale} ${f.field} is ${[...text].length} characters; App Store Connect allows ${max}.`, evidence });
      }
      if (URL_FIELDS.has(f.field) && text) {
        let ok = false;
        try {
          const u = new URL(text);
          ok = (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") && !/example\.(com|org)$/.test(u.hostname);
        } catch {
          ok = false;
        }
        if (!ok) out.push({ severity: "warning", confidence: "certain", message: `${f.locale} ${f.field} isn't a valid public URL: "${text}".`, evidence });
      }
    }
    return out;
  },
};
