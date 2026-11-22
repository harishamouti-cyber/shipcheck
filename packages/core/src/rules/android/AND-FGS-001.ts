import type { Rule } from "../../types.js";
import { VERIFIED, type F } from "../helpers.js";

const TYPE_PERMISSION: Record<string, string | null> = {
  camera: "android.permission.FOREGROUND_SERVICE_CAMERA",
  connectedDevice: "android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE",
  dataSync: "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
  health: "android.permission.FOREGROUND_SERVICE_HEALTH",
  location: "android.permission.FOREGROUND_SERVICE_LOCATION",
  mediaPlayback: "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  mediaProcessing: "android.permission.FOREGROUND_SERVICE_MEDIA_PROCESSING",
  mediaProjection: "android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION",
  microphone: "android.permission.FOREGROUND_SERVICE_MICROPHONE",
  phoneCall: "android.permission.FOREGROUND_SERVICE_PHONE_CALL",
  remoteMessaging: "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
  specialUse: "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
  systemExempted: "android.permission.FOREGROUND_SERVICE_SYSTEM_EXEMPTED",
  shortService: null,
  fileManagement: null,
};

/** Runtime permissions the system checks before allowing these types. Any one satisfies it. */
const PREREQ: Record<string, string[]> = {
  camera: ["android.permission.CAMERA"],
  microphone: ["android.permission.RECORD_AUDIO"],
  location: ["android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION"],
};

export const AND_FGS_001: Rule = {
  id: "AND-FGS-001",
  platform: "android",
  title: "Foreground service type or permission missing",
  guideline: "Play: Foreground service requirements (Android 14+)",
  severity: "blocker",
  confidence: "certain",
  fix: "Add android:foregroundServiceType to each <service> that calls startForeground(), and declare both FOREGROUND_SERVICE and the matching FOREGROUND_SERVICE_<TYPE> permission. Then fill in the foreground service declaration in Play Console.",
  sourceUrl: "https://developer.android.com/develop/background-work/services/fgs/service-types",
  lastVerified: VERIFIED,
  check(facts) {
    const a = facts.android;
    if (!a) return [];
    if (a.targetSdk !== undefined && a.targetSdk < 34) return [];
    const perms = new Set(a.permissions);
    const out: F[] = [];
    const pkg = a.manifest.packageName ?? facts.bundleId ?? "";

    for (const s of a.manifest.services) {
      const simple = s.name.split(".").pop() ?? s.name;
      const types = s.foregroundServiceTypes ?? [];
      const where = { file: s.manifestFile ?? a.manifestPath, line: s.line };
      if (types.length) {
        if (!perms.has("android.permission.FOREGROUND_SERVICE")) {
          out.push({ severity: "blocker", confidence: "certain", message: `${s.name} declares a foreground service type but the app doesn't request android.permission.FOREGROUND_SERVICE.`, evidence: [{ ...where, detail: s.name }] });
        }
        for (const t of types) {
          const need = TYPE_PERMISSION[t];
          if (need === undefined) continue;
          if (need && !perms.has(need)) {
            out.push({ severity: "blocker", confidence: "certain", message: `${s.name} has foregroundServiceType="${t}" but ${need} is not declared. startForeground() throws a SecurityException on Android 14+.`, evidence: [{ ...where, detail: `${s.name} → ${t}` }] });
          }
          const pre = PREREQ[t];
          if (pre && !pre.some((p) => perms.has(p))) {
            out.push({ severity: "warning", confidence: "certain", message: `${s.name} uses type "${t}", which also needs ${pre.join(" or ")} granted at runtime. It isn't declared in the manifest.`, evidence: [{ ...where, detail: `${s.name} → ${t}` }] });
          }
        }
        continue;
      }
      if (!s.rawTypeMissing) continue;
      if (a.hasSource && a.startForegroundClasses.includes(simple)) {
        out.push({ severity: "blocker", confidence: "certain", message: `${s.name} calls startForeground() but has no android:foregroundServiceType. On Android 14+ this throws MissingForegroundServiceTypeException.`, evidence: [{ ...where, detail: s.name }] });
      } else if (!a.hasSource && perms.has("android.permission.FOREGROUND_SERVICE") && (s.name.startsWith(pkg) || s.name.startsWith("."))) {
        out.push({ severity: "warning", confidence: "likely", message: `${s.name} has no foregroundServiceType, and the app requests FOREGROUND_SERVICE. If this service calls startForeground(), it will crash on Android 14+.`, evidence: [{ ...where, detail: s.name }] });
      }
    }
    return out;
  },
};
