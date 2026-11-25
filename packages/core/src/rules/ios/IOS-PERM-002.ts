import type { Rule } from "../../types.js";
import { VERIFIED, type F } from "../helpers.js";

const PLACEHOLDER = /\b(todo|tbd|fixme|lorem|ipsum|placeholder|test(ing)?|xxx+|asdf|foo|bar|description here|change me)\b/i;
const VAR_ONLY = /^\s*\$\([A-Z0-9_]+\)\s*$/;
const PURPOSE = /\b(to|so|for|when|while|lets?|allows?|enables?|helps?|in order|used|uses|use|so that|because|scan|share|save|upload|record|take|find|show|attach|connect|track|measure|verify|based on|get|see|view|play|import|export|add|choose|pick|select|detect|locate|nearby|recommend\w*|suggest\w*|personali[sz]\w*|send|receive|sync|unlock|search|explore|discover|navigate|remind\w*|identify|provide)\b/i;
const GENERIC = /^(this app|the app|app|\$\(PRODUCT_NAME\)|we)\s+(needs?|requires?|wants?|would like|is requesting)\s+(to\s+)?(access|permission|use)(\s+(to|of))?(\s+(your|the))?\s+[\w\s]{0,20}\.?$/i;

export const IOS_PERM_002: Rule = {
  id: "IOS-PERM-002",
  platform: "apple",
  title: "Purpose string is empty, a placeholder, or too vague",
  guideline: "Apple 5.1.1(ii)",
  severity: "warning",
  confidence: "likely",
  fix: "Rewrite the purpose string to say what feature uses the data and how it helps the user. Apple rejects vague text like \"This app needs camera access\". Good: \"Take a photo of your plant so we can identify it.\"",
  sourceUrl: "https://developer.apple.com/design/human-interface-guidelines/privacy#Requesting-permission",
  lastVerified: VERIFIED,
  check(facts) {
    const ios = facts.ios;
    if (!ios) return [];
    // Expo project whose config couldn't be read (dynamic app.config.js): we don't know its Info.plist.
    if (facts.inputKind === "expo-config" && !ios.infoPlistPath) return [];
    const out: F[] = [];
    for (const [key, value] of Object.entries(ios.infoPlist)) {
      if (!/UsageDescription$/.test(key) && key !== "NFCReaderUsageDescription") continue;
      const at = ios.infoPlistKeyEvidence?.[key] ?? { file: ios.infoPlistPath };
      const evidence = [{ ...at, detail: `${key} = "${String(value).slice(0, 120)}"` }];
      if (typeof value !== "string" || !value.trim()) {
        out.push({ severity: "warning", confidence: "certain", message: `${key} is empty.`, evidence });
        continue;
      }
      const v = value.trim();
      if (VAR_ONLY.test(v)) {
        out.push({ severity: "warning", confidence: "likely", message: `${key} is only a build variable (${v}). Make sure it resolves to a real sentence in every configuration.`, evidence });
      } else if (PLACEHOLDER.test(v)) {
        out.push({ severity: "warning", confidence: "certain", message: `${key} looks like placeholder text: "${v}".`, evidence });
      } else if (!isLatin(v)) {
        continue; // Non-English text: length/wording heuristics don't apply.
      } else if (GENERIC.test(v)) {
        out.push({ severity: "warning", confidence: "likely", message: `${key} says the app needs access but not why: "${v}".`, evidence });
      } else if (v.length < 25) {
        out.push({ severity: "warning", confidence: "likely", message: `${key} is very short (${v.length} characters): "${v}". Reviewers reject purpose strings that don't explain the feature.`, evidence });
      } else if (!PURPOSE.test(v)) {
        out.push({ severity: "warning", confidence: "likely", message: `${key} may not explain why access is needed: "${v}".`, evidence });
      }
    }
    return out;
  },
};

function isLatin(s: string): boolean {
  const letters = s.replace(/[^\p{L}]/gu, "");
  if (!letters.length) return true;
  return letters.replace(/[A-Za-z]/g, "").length / letters.length < 0.2;
}
