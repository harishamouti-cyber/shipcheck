export const PLATFORM_LABEL = { ios: "iOS", macos: "macOS", android: "Android" } as const;
/** Friendly names for what was scanned. */
export const INPUT_LABEL: Record<string, string> = { "xcode-project": "Xcode project", "android-project": "Android project", "expo-config": "Expo project", ipa: "iOS build (.ipa)", apk: "Android build (.apk)", aab: "Android App Bundle (.aab)", "mac-app": "Mac app (.app)", pkg: "Mac installer (.pkg)" };
export const DISTRIBUTION_LABEL: Record<string, string> = { "app-store": "Mac App Store", direct: "Outside the store" };
export const SOURCE_LABEL = { cli: "CLI", action: "GitHub Action", web: "Browser upload" } as const;

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
}
