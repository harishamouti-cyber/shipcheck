import type { CodeUsage, Rule } from "../../types.js";
import { MAC_RESOURCES, SHARED_TO_MAC } from "../../knowledge/mac.js";
import { IOS_RESOURCE_HINTS } from "../../knowledge/ios-resources.js";
import { VERIFIED_P9, type F, limit } from "../helpers.js";

/** Resource ids the app's code uses, from the shared protected-resource scan plus the Mac-only one. */
export function macResourceUse(facts: Parameters<Rule["check"]>[0]): Map<string, CodeUsage[]> {
  const out = new Map<string, CodeUsage[]>();
  const add = (id: string, u: CodeUsage) => out.set(id, [...(out.get(id) ?? []), u]);
  for (const u of facts.ios?.usesProtectedResources ?? []) {
    const id = SHARED_TO_MAC[u.key] ?? (u.key === "apple-events" ? "apple-events" : undefined);
    if (id && u.origin !== "sdk") add(id, u);
  }
  for (const u of facts.macos?.resourceUse ?? []) add(u.key, u);
  return out;
}

export const MAC_SBX_003: Rule = {
  id: "MAC-SBX-003",
  platform: "macos",
  title: "Sandbox entitlements don't match what the app uses",
  guideline: "Apple 2.4.5(i)",
  severity: "warning",
  confidence: "likely",
  fix: "In Xcode > Signing & Capabilities > App Sandbox, tick the access the app really uses (Camera, Audio Input, Outgoing Connections, User Selected File…) and untick the rest. Without the entitlement the sandbox silently blocks the feature; an entitlement nothing uses gets questioned in review.",
  sourceUrl: "https://developer.apple.com/documentation/xcode/configuring-the-macos-app-sandbox",
  lastVerified: VERIFIED_P9,
  check(facts) {
    const mac = facts.macos;
    if (!mac || mac.sandboxEnabled !== true) return [];
    const ents = mac.code.find((c) => c.role === "main")?.entitlements ?? {};
    const on = (k: string) => ents[k] === true || (Array.isArray(ents[k]) && (ents[k] as unknown[]).length > 0);
    const use = macResourceUse(facts);
    const out: F[] = [];
    for (const r of MAC_RESOURCES) {
      const hits = use.get(r.id);
      if (hits?.length && !r.sandbox.some(on)) {
        out.push({
          // Mac Catalyst: iPad code is often left out of the Mac build or unavailable there (e.g. the camera picker).
          severity: mac.catalyst ? "info" : "warning",
          confidence: "likely",
          message: `The ${hits.some((h) => h.origin === "code") ? "code" : "app binary"} uses ${r.label}, but the app has no ${r.sandbox[0]} entitlement, so the sandbox blocks it.${mac.catalyst ? " Ignore this if that code is iPad-only and not in the Mac Catalyst build." : ""}`,
          evidence: [...limit(hits.map((h) => h.evidence), 2), ...(mac.entitlementsEvidence ? [mac.entitlementsEvidence] : [])],
        });
      }
    }
    // "Entitled but unused" needs the source: a binary hides what frameworks call.
    if (!mac.builtBinary && facts.signals?.codeScanned) {
      const deps = facts.ios?.allDependencies ?? [];
      for (const r of MAC_RESOURCES) {
        if (!r.checkUnused) continue;
        const key = r.sandbox.find(on);
        if (!key || use.get(r.id)?.length) continue;
        const shared = Object.entries(SHARED_TO_MAC).filter(([, v]) => v === r.id).map(([k]) => k);
        if (deps.some((d) => shared.some((id) => IOS_RESOURCE_HINTS[id]?.depHint.test(d)))) continue;
        out.push({
          severity: "warning",
          confidence: "likely",
          message: `The app is entitled to ${r.label} (${key}), but no code using it was found. Reviewers ask apps to request only the access they need; remove it if nothing uses it.`,
          evidence: mac.entitlementsEvidence ? [{ ...mac.entitlementsEvidence, detail: key }] : [],
        });
      }
    }
    return out;
  },
};
