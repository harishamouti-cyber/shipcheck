import type { AppFacts, DataUseSource } from "../types.js";
import { buildDataUse } from "../declarations/data-use.js";
import { APPLE_DATA_TYPES, appleDataType } from "../declarations/apple-types.js";
import { PLAY_DATA_TYPES, playDataType } from "../declarations/play-types.js";

/** How sure we are an answer is right: "tick" = the build shows it; "check" = it depends on whether it leaves the device. */
export type PrivacyRow = { key: string; label: string; category: string; answer: "tick" | "check"; why: string[] };
export type PrivacyDraft = { store: "app_store" | "google_play"; rows: PrivacyRow[]; tracking: string[]; markdown: string };

const strongest = (s: DataUseSource): "tick" | "check" => (s.kind === "app-manifest" || s.kind === "sdk-manifest" || (s.kind === "sdk" && s.verified) ? "tick" : "check");
const reason = (s: DataUseSource): string => {
  switch (s.kind) {
    case "app-manifest": return "your app's privacy manifest lists it";
    case "sdk-manifest": return `${s.name} says so in its privacy manifest`;
    case "sdk": return s.verified ? `${s.name} collects it by default (vendor docs)` : `${s.name} may collect it (check its docs)`;
    case "permission": return `the app can read it (${s.name}); tick it only if it leaves the device`;
  }
};

/**
 * Draft the store's privacy form from what's in the build: which data types to tick, and why.
 * It's a starting point to review, never a substitute for the developer's own answer
 * (the store holds the developer responsible).
 */
export function privacyDraft(facts: AppFacts): PrivacyDraft | undefined {
  const use = buildDataUse(facts);
  if (!use) return undefined;
  const rows = new Map<string, PrivacyRow>();
  for (const s of use.sources) {
    for (const t of s.dataTypes) {
      const info = use.store === "app_store" ? appleDataType(t) : playDataType(t);
      if (!info) continue;
      const row = rows.get(info.key) ?? { key: info.key, label: info.label, category: info.category, answer: "check" as const, why: [] };
      if (strongest(s) === "tick") row.answer = "tick";
      const w = reason(s);
      if (!row.why.includes(w)) row.why.push(w);
      rows.set(info.key, row);
    }
  }
  const order = (use.store === "app_store" ? APPLE_DATA_TYPES : PLAY_DATA_TYPES).map((t) => t.key);
  const list = [...rows.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const tracking = (facts.ios?.privacyManifests ?? [])
    .filter((m) => m.data.NSPrivacyTracking === true)
    .map((m) => (m.owner === "app" ? "your app's privacy manifest sets NSPrivacyTracking" : `${m.owner} sets NSPrivacyTracking`));
  return { store: use.store, rows: list, tracking, markdown: render(facts, use.store, list, tracking) };
}

function render(facts: AppFacts, store: PrivacyDraft["store"], rows: PrivacyRow[], tracking: string[]): string {
  const apple = store === "app_store";
  const name = apple ? "App Privacy (App Store Connect)" : "Data safety (Play Console)";
  const out = [
    `# Privacy form draft: ${name}`,
    "",
    `App: ${facts.bundleId ?? "unknown"}${facts.version ? ` ${facts.version}` : ""}`,
    "",
    "Drafted from what's in the build. **Review every line**: you answer to the store for what you declare, and the build can't show",
    apple ? "what happens on your server or how data is used." : "server-side processing or what is shared with others.",
    "",
  ];
  const tick = rows.filter((r) => r.answer === "tick");
  const check = rows.filter((r) => r.answer === "check");
  const section = (title: string, list: PrivacyRow[]) => {
    if (!list.length) return;
    out.push(`## ${title}`, "");
    let cat = "";
    for (const r of list) {
      if (r.category !== cat) {
        cat = r.category;
        out.push(`**${cat}**`);
      }
      out.push(`- [ ] ${r.label}: ${r.why.join("; ")}`);
    }
    out.push("");
  };
  section("Tick these: the build shows them", tick);
  section("Check these: tick only if the data leaves the device", check);
  if (!rows.length) out.push("The build shows no data collection. If that's true for your server too, declare that the app collects no data.", "");
  out.push(
    "## Also answer",
    "",
    ...(apple
      ? [
          "- For each type: is it **linked to the user's identity**, and what is it used for (app functionality, analytics, ads…)?",
          tracking.length
            ? `- **Tracking:** ${tracking.join("; ")}. Answer "Yes" to tracking for those types and list tracking domains.`
            : "- **Tracking:** no tracking flag found in the build. Answer \"Yes\" if you combine user data with other companies' data for ads or data brokers.",
        ]
      : [
          "- For each type: collected, shared, or both? Processed only on the device doesn't count as collected.",
          "- Is data encrypted in transit? Can users ask for deletion? Is it required or optional?",
        ]),
    "",
    apple
      ? "Once you've submitted the label, save what you declared as `.okayed/app-privacy.json` (or fastlane's download) so Okayed can keep checking it."
      : "Once you've submitted the form, export it (Play Console → Data safety → Export to CSV) to `.okayed/data-safety.csv` so Okayed can keep checking it.",
    "",
  );
  return out.join("\n");
}
