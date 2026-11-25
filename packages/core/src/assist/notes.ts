import type { AppFacts } from "../types.js";
import { BACKGROUND_MODES } from "../knowledge/app-signals.js";
import { MAC_RESOURCES } from "../knowledge/mac.js";

export type NoteSection = { title: string; lines: string[]; todo: boolean };

/**
 * Draft App Review notes from what the build shows: the things reviewers ask about (how to sign in,
 * why a background mode or entitlement is needed, AI data, account deletion, purchases). Anything the
 * build can't show is a clear TODO for the developer. Facts only, never invented claims.
 */
export function reviewNotes(facts: AppFacts): { sections: NoteSection[]; markdown: string } {
  const s = facts.signals;
  const sections: NoteSection[] = [];
  const add = (title: string, lines: string[], todo = false) => lines.length && sections.push({ title, lines, todo: todo || lines.some((l) => l.includes("TODO")) });
  const at = (e?: { file?: string; line?: number }) => (e?.file ? ` (${e.file}${e.line ? `:${e.line}` : ""})` : "");

  if ((s?.signIn?.length || s?.accountCreation.length || s?.thirdPartyLogin.length)) {
    const ri = facts.reviewInfo;
    const have = ri?.demoUser && ri.demoPassword;
    add("Sign in", have ? [`Demo account: ${ri!.demoUser} (password in the App Review Information field).`] : ["TODO: add a demo account (username and password) with sample data, or describe the demo mode.", "Keep the account and backend working until review is done."], !have);
  }
  const ios = facts.ios;
  const modes = Array.isArray(ios?.infoPlist.UIBackgroundModes) ? (ios!.infoPlist.UIBackgroundModes as unknown[]).filter((m): m is string => typeof m === "string") : [];
  for (const m of modes.filter((x) => x !== "remote-notification")) {
    const label = BACKGROUND_MODES[m]?.label;
    const used = s?.backgroundUses?.find((u) => u.id === m);
    add("Background modes", [`${m}: ${label ? `to ${label}` : "TODO: explain why"}${used ? `${at(used.evidence)} uses it` : ""}. TODO: say which feature, e.g. "keeps playing podcasts when the screen is off".`], true);
  }
  for (const t of facts.macos?.temporaryExceptionEntitlements ?? []) {
    add("Sandbox temporary exceptions (usage information)", [`${t.key}: TODO: explain why the app needs it and what it enables. If it works around a missing sandbox feature, include your Feedback ID.`], true);
  }
  const mac = facts.macos;
  if (mac?.sandboxEnabled && mac.code[0]?.entitlements) {
    const e = mac.code[0].entitlements;
    const granted = MAC_RESOURCES.filter((r) => r.sandbox.some((k) => e[k] === true));
    if (granted.length) add("Sandbox access used", granted.map((r) => `${r.label}: TODO: one sentence on the feature that needs it.`), true);
  }
  if (s?.aiProviders.length) {
    const names = [...new Set(s.aiProviders.map((a) => a.name))].join(", ");
    const consent = s.aiConsent.length > 0;
    add("AI and user data", [
      `The app sends data to ${names}${at(s.aiProviders[0]?.evidence)}.`,
      consent ? `TODO: confirm users are asked before anything is sent. Text found: "${s.aiConsent[0]!.evidence.detail ?? "consent text"}"${at(s.aiConsent[0]!.evidence)}.` : "TODO: say where users give permission before their data is sent to the AI provider.",
      s.aiReporting.length ? `TODO: confirm how users report AI output. Found${at(s.aiReporting[0]!.evidence)}.` : "TODO: if people can create content with AI, say how they report it.",
    ], !consent);
  }
  if (s?.accountCreation.length || s?.thirdPartyLogin.length) {
    add("Account deletion", s.accountDeletion.length ? [`TODO: describe the steps to reach it. Found: "${s.accountDeletion[0]!.evidence.detail ?? "Delete account"}"${at(s.accountDeletion[0]!.evidence)}.`] : ["TODO: say where in the app users can delete their account (required by 5.1.1(v))."], !s.accountDeletion.length);
  }
  if (s?.purchases?.length) {
    add("In-app purchases", [
      s.restorePurchases?.length ? `TODO: say where the Restore Purchases option is. Found${at(s.restorePurchases[0]!.evidence)}.` : "TODO: say where users restore purchases.",
      ...(s.subscriptions?.length ? ["TODO: confirm the subscription name, price and length are shown before purchase (guideline 3.1.2)."] : []),
    ], !s.restorePurchases?.length);
  }
  if (s?.ugc?.length) {
    add("User-generated content", [
      s.ugcReport?.length ? `TODO: say how users report content. Report action found${at(s.ugcReport[0]!.evidence)}.` : "TODO: say how users report objectionable content.",
      s.ugcBlock?.length ? `TODO: say how users block others. Block action found${at(s.ugcBlock[0]!.evidence)}.` : "TODO: say how users block other users.",
      "TODO: contact details for content complaints, and how fast you act.",
    ], true);
  }
  const perms = Object.entries(ios?.infoPlist ?? {}).filter(([k, v]) => /UsageDescription$/.test(k) && typeof v === "string" && v.trim());
  if (perms.length) add("Permissions the app asks for", perms.map(([k, v]) => `${k.replace(/^NS|UsageDescription$/g, "")}: ${(v as string).trim()}`));
  return { sections, markdown: render(facts, sections) };
}

function render(facts: AppFacts, sections: NoteSection[]): string {
  const seen = new Map<string, string[]>();
  for (const sec of sections) seen.set(sec.title, [...(seen.get(sec.title) ?? []), ...sec.lines]);
  const out = [
    `# App Review notes draft${facts.bundleId ? ` for ${facts.bundleId}` : ""}`,
    "",
    "Drafted from the build. Lines marked TODO need your words; delete sections that don't apply.",
    facts.platform === "android" ? "" : "Paste into App Store Connect → your version → App Review Information → Notes (4,000 characters max).",
    "",
  ];
  for (const [title, lines] of seen) out.push(`## ${title}`, ...lines.map((l) => `- ${l}`), "");
  if (!seen.size) out.push("Nothing in the build needs explaining. A short note about your main features is still helpful.", "");
  return out.join("\n");
}
