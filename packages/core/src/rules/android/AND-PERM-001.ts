import type { Rule } from "../../types.js";
import { VERIFIED, type F } from "../helpers.js";

const SENSITIVE: Record<string, string> = {
  "android.permission.ACCESS_BACKGROUND_LOCATION": "Background location needs a Play Console declaration, a video of the feature, and a prominent in-app disclosure before the permission prompt.",
  "android.permission.MANAGE_EXTERNAL_STORAGE": "All-files access is only allowed for file managers, backup, antivirus and similar core uses, and needs a Play Console declaration.",
  "android.permission.QUERY_ALL_PACKAGES": "Seeing all installed apps needs a Play Console declaration and a core use case; most apps should use <queries> instead.",
  "android.permission.SCHEDULE_EXACT_ALARM": "Exact alarms need a Play Console declaration; non-calendar/alarm apps should use inexact alarms or WorkManager.",
  "android.permission.USE_EXACT_ALARM": "USE_EXACT_ALARM is restricted to alarm clock and calendar apps and needs a declaration.",
  "android.permission.READ_SMS": "SMS access is restricted to default SMS handlers and approved exceptions (Permissions Declaration Form).",
  "android.permission.SEND_SMS": "SMS access is restricted to default SMS handlers and approved exceptions (Permissions Declaration Form).",
  "android.permission.RECEIVE_SMS": "SMS access is restricted to default SMS handlers and approved exceptions (Permissions Declaration Form).",
  "android.permission.READ_CALL_LOG": "Call log access is restricted to default phone/assistant handlers and approved exceptions (Permissions Declaration Form).",
  "android.permission.WRITE_CALL_LOG": "Call log access is restricted to default phone/assistant handlers and approved exceptions.",
  "android.permission.PROCESS_OUTGOING_CALLS": "Call log/handling permissions are restricted to default handlers.",
  "android.permission.READ_MEDIA_IMAGES": "Photo and video permissions are only for apps whose core purpose needs broad media access. Others must use the Android photo picker.",
  "android.permission.READ_MEDIA_VIDEO": "Photo and video permissions are only for apps whose core purpose needs broad media access. Others must use the Android photo picker.",
  "android.permission.REQUEST_INSTALL_PACKAGES": "Installing other packages is only allowed when it's the app's core purpose (e.g. app stores, enterprise device management).",
  "android.permission.BIND_ACCESSIBILITY_SERVICE": "Accessibility services need a Play Console declaration and a prominent disclosure.",
};

export const AND_PERM_001: Rule = {
  id: "AND-PERM-001",
  platform: "android",
  title: "Sensitive permission needs a Play Console declaration",
  guideline: "Play: Permissions and APIs that access sensitive information",
  severity: "warning",
  confidence: "certain",
  fix: "Remove the permission if the feature isn't core to the app (check merged manifests from SDKs too, and use tools:node=\"remove\" if a library adds it). Otherwise complete the matching declaration in Play Console > App content before submitting.",
  sourceUrl: "https://support.google.com/googleplay/android-developer/answer/9888170",
  lastVerified: VERIFIED,
  check(facts) {
    const a = facts.android;
    if (!a) return [];
    const out: F[] = [];
    for (const p of a.permissions) {
      const why = SENSITIVE[p];
      if (why) out.push({ severity: "warning", confidence: "certain", message: `${p.replace("android.permission.", "")}: ${why}`, evidence: [a.manifest.permissionEvidence?.[p] ?? { file: a.manifestPath, detail: p }] });
    }
    for (const s of a.manifest.boundServices ?? []) {
      const vpn = /VPN/.test(s.permission);
      out.push({
        severity: "warning",
        confidence: "certain",
        message: vpn
          ? `${s.name.split(".").pop()} is a VPN service: only apps whose core feature is a VPN (or parental control, security…) may use it, and Play needs the VPN service declaration.`
          : `${s.name.split(".").pop()} is an accessibility service: Play needs the AccessibilityService declaration, a prominent disclosure and consent in the app.`,
        evidence: [{ file: a.manifestPath, detail: `${s.name} (${s.permission})` }],
      });
    }
    return out;
  },
};
