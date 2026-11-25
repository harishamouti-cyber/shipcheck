import type { Rule } from "../../types.js";
import { VERIFIED_P11, type F } from "../helpers.js";

const ORIENTATIONS = ["Portrait", "PortraitUpsideDown", "LandscapeLeft", "LandscapeRight"].map((o) => `UIInterfaceOrientation${o}`);

/** Info.plist values App Store Connect checks by machine as soon as the build is uploaded. */
export const IOS_PLIST_001: Rule = {
  id: "IOS-PLIST-001",
  platform: "ios",
  title: "Info.plist value App Store Connect rejects",
  guideline: "App Store Connect upload validation",
  storeCodes: ["ITMS-90060", "ITMS-90474", "ITMS-90475", "ITMS-90713"],
  severity: "blocker",
  confidence: "certain",
  fix: "Version: use one to three numbers (1.4.2) and keep words like \"beta\" for the build notes. iPad: support all four orientations, or set \"Requires full screen\" if the app truly can't rotate. Launch screen: add a launch storyboard or UILaunchScreen. Icon: put the app icon in an asset catalog so CFBundleIconName is written.",
  sourceUrl: "https://developer.apple.com/documentation/bundleresources/information-property-list",
  lastVerified: VERIFIED_P11,
  check(facts) {
    const ios = facts.ios;
    const built = facts.inputKind === "ipa";
    if (!ios || (!built && facts.inputKind !== "xcode-project") || !Object.keys(ios.infoPlist).length) return [];
    const p = ios.infoPlist;
    const at = (k: string) => ios.infoPlistKeyEvidence?.[k] ?? { file: ios.infoPlistPath };
    const out: F[] = [];
    const add = (message: string, key: string, detail: string) =>
      out.push({ severity: "blocker", confidence: built ? "certain" : "likely", message, evidence: [{ ...at(key), detail }] });

    const v = facts.version;
    if (v !== undefined && !/\$[({]/.test(v) && !/^\d+(?:\.\d+){0,2}$/.test(v))
      add(`The app version "${v}" isn't one to three numbers separated by periods, so App Store Connect rejects the upload (ITMS-90060).`, "CFBundleShortVersionString", `CFBundleShortVersionString = ${v}`);

    const family = ios.deviceFamily;
    if (!family?.some((f) => f === 1 || f === 2)) return out;

    const launch = Object.keys(p).some((k) => /^UILaunch(?:StoryboardName|Storyboards|Screens?)\b/.test(k) || k === "UILaunchScreen_Generation");
    if (!launch) add("No launch screen is set (UILaunchStoryboardName or UILaunchScreen). Apple requires one for every iPhone and iPad app, and rejects iPad builds without it (ITMS-90475).", "UILaunchScreen", "no launch screen key");

    const listKey = ["UISupportedInterfaceOrientations~ipad", "UISupportedInterfaceOrientations_iPad", "UISupportedInterfaceOrientations"].find((k) => k in p);
    const raw = listKey ? p[listKey] : undefined;
    const list = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" && !raw.includes("$") ? raw.split(/\s+/).filter(Boolean) : undefined;
    const full = p.UIRequiresFullScreen === true || /^(?:YES|true)$/i.test(String(p.UIRequiresFullScreen ?? ""));
    if (family.includes(2) && list?.length && !full) {
      const missing = ORIENTATIONS.filter((o) => !list.includes(o));
      if (missing.length)
        add(`The app runs on iPad but doesn't support every orientation (missing ${missing.map((m) => m.replace("UIInterfaceOrientation", "")).join(", ")}). iPad multitasking needs all four unless the app requires full screen (ITMS-90474).`, listKey!, `${listKey} has ${list.length} of 4 orientations`);
    }
    if (built && !p.CFBundleIconName) add("CFBundleIconName is missing, so the app icon isn't in an asset catalog. App Store Connect rejects builds without it (ITMS-90713).", "CFBundleIconName", "CFBundleIconName not set");
    return out;
  },
};
