import type { AppFacts, DataUse, DataUseSource, Evidence } from "../types.js";
import { SDK_SIGNATURES } from "../sdk-signatures.js";
import { appleDataType } from "./apple-types.js";
import { playTypesForApple, PLAY_PERMISSION_TYPES } from "./play-types.js";

/**
 * What the build itself says about the data it handles, in the store's own vocabulary
 * (Apple keys for iOS/macOS, Play PSL_ ids for Android). This is the "actual" side that
 * IOS-PRIV-005 and AND-DS-001 compare with the store declaration. It holds SDK names and
 * data-type names only: safe to upload with the results, never source code.
 *
 * Strength, strongest first:
 *   manifest   - an SDK's (or the app's own) PrivacyInfo.xcprivacy lists the type: certain
 *   sdk        - our SDK table says this SDK collects it (vendor docs): likely
 *   permission - the app can read this data (a permission or protected API): likely, and only
 *                counts as "collected" if it leaves the device
 */

const sigById = new Map(SDK_SIGNATURES.map((s) => [s.id, s]));

/** iOS protected resources that, when sent off the device, are an App Privacy data type. */
const IOS_RESOURCE_TYPES: Record<string, string[]> = {
  location: ["PreciseLocation"],
  "location-always": ["PreciseLocation"],
  contacts: ["Contacts"],
  photos: ["PhotosOrVideos"],
  microphone: ["AudioData"],
  health: ["Health", "Fitness"],
};

function uniq<T>(a: T[]): T[] {
  return [...new Set(a)];
}

export function buildDataUse(facts: AppFacts): DataUse | undefined {
  if (facts.ios) return appleDataUse(facts);
  if (facts.android) return playDataUse(facts);
  return undefined;
}

function appleDataUse(facts: AppFacts): DataUse {
  const ios = facts.ios!;
  const sources: DataUseSource[] = [];
  const withManifest = new Set<string>();

  for (const m of ios.privacyManifests) {
    if (m.inBuild === false) continue;
    const types = uniq(
      (m.data.NSPrivacyCollectedDataTypes ?? [])
        .map((t) => appleDataType(t?.NSPrivacyCollectedDataType)?.key)
        .filter((k): k is string => !!k),
    );
    if (m.owner !== "app") withManifest.add(m.owner.toLowerCase());
    if (!types.length) continue;
    sources.push({
      kind: m.owner === "app" ? "app-manifest" : "sdk-manifest",
      name: m.owner === "app" ? "Your app's privacy manifest" : m.owner,
      dataTypes: types,
      evidence: { file: m.path, detail: "NSPrivacyCollectedDataTypes" },
    });
  }

  for (const sdk of ios.linkedSdks) {
    const sig = sigById.get(sdk.id);
    if (!sig?.collects.length) continue;
    // The SDK's own manifest is the better source when we can read it.
    if (sdk.filesAvailable && withManifest.has(sdk.name.toLowerCase())) continue;
    sources.push({
      kind: "sdk",
      name: sig.name,
      dataTypes: uniq(sig.collects.filter((k) => appleDataType(k))),
      evidence: sdk.evidence,
      verified: !!sig.verified?.apple,
      docs: sig.privacyDocs,
    });
  }

  const byResource = new Map<string, Evidence>();
  for (const u of ios.usesProtectedResources) if (IOS_RESOURCE_TYPES[u.key] && !byResource.has(u.key)) byResource.set(u.key, u.evidence);
  for (const [key, evidence] of byResource) {
    sources.push({ kind: "permission", name: key, dataTypes: IOS_RESOURCE_TYPES[key]!, evidence });
  }
  return { store: "app_store", sources };
}

function playDataUse(facts: AppFacts): DataUse {
  const a = facts.android!;
  const sources: DataUseSource[] = [];
  for (const sdk of a.linkedSdks) {
    const sig = sigById.get(sdk.id);
    if (!sig) continue;
    const types = sig.playCollects ?? uniq(sig.collects.flatMap((k) => playTypesForApple(k)));
    if (!types.length) continue;
    sources.push({
      kind: "sdk",
      name: sig.name,
      dataTypes: types,
      evidence: sdk.evidence,
      verified: !!(sig.playCollects && sig.verified?.play),
      docs: sig.playDocs ?? sig.privacyDocs,
    });
  }
  const seen = new Set<string>();
  for (const p of a.permissions) {
    const types = PLAY_PERMISSION_TYPES[p];
    if (!types || seen.has(p)) continue;
    seen.add(p);
    sources.push({
      kind: "permission",
      name: p.replace("android.permission.", ""),
      dataTypes: types,
      evidence: a.manifest.permissionEvidence?.[p] ?? { file: a.manifestPath, detail: p },
    });
  }
  return { store: "google_play", sources };
}
