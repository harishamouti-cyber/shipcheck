/**
 * What the MAC-* rules look for. Sources (checked 2026-11-23):
 * - App Review Guidelines 2.4.5 (Mac App Store) and 2.5.2, "Last Updated: October 16, 2026".
 * - App Sandbox entitlement pages and Hardened Runtime "Resource Access" entitlements (developer.apple.com).
 * - Xcode build settings reference: ENABLE_APP_SANDBOX, ENABLE_HARDENED_RUNTIME, ENABLE_RESOURCE_ACCESS_*,
 *   ENABLE_USER_SELECTED_FILES, ENABLE_*_NETWORK_CONNECTIONS, ENABLE_FILE_ACCESS_*_FOLDER.
 * - SMAppService (macOS 13+) replaces SMLoginItemSetEnabled and hand-installed LaunchAgents plists.
 *
 * `code` patterns run on Swift/Obj-C source; `binary` strings on the built executable.
 */

export const SANDBOX = "com.apple.security.app-sandbox";
export const INHERIT = "com.apple.security.inherit";
export const GET_TASK_ALLOW = "com.apple.security.get-task-allow";
export const TEMP_EXCEPTION_PREFIX = "com.apple.security.temporary-exception.";

/** A resource a sandboxed (Mac App Store) or hardened-runtime (direct) app must be entitled to use. */
export type MacResource = {
  id: string;
  label: string;
  /** Any one of these App Sandbox entitlements allows it. */
  sandbox: string[];
  /** Hardened Runtime resource-access entitlement (direct distribution), if one exists. */
  hardened?: string;
  /** Extra source patterns beyond the shared protected-resource ones (keyed by the same id). */
  code?: RegExp[];
  binary?: string[];
  /** Only judge "unused" for resources we can see clearly in code. */
  checkUnused: boolean;
};

export const MAC_RESOURCES: MacResource[] = [
  { id: "camera", label: "camera", sandbox: ["com.apple.security.device.camera"], hardened: "com.apple.security.device.camera", checkUnused: true },
  { id: "microphone", label: "microphone", sandbox: ["com.apple.security.device.microphone", "com.apple.security.device.audio-input"], hardened: "com.apple.security.device.audio-input", checkUnused: true },
  { id: "location", label: "location", sandbox: ["com.apple.security.personal-information.location"], hardened: "com.apple.security.personal-information.location", checkUnused: true },
  { id: "contacts", label: "contacts", sandbox: ["com.apple.security.personal-information.addressbook"], hardened: "com.apple.security.personal-information.addressbook", checkUnused: true },
  { id: "calendars", label: "calendars and reminders", sandbox: ["com.apple.security.personal-information.calendars"], hardened: "com.apple.security.personal-information.calendars", checkUnused: true },
  { id: "photos", label: "Photos library", sandbox: ["com.apple.security.personal-information.photos-library", "com.apple.security.assets.pictures.read-only", "com.apple.security.assets.pictures.read-write"], hardened: "com.apple.security.personal-information.photos-library", checkUnused: true },
  { id: "bluetooth", label: "Bluetooth", sandbox: ["com.apple.security.device.bluetooth"], checkUnused: true },
  {
    id: "usb", label: "USB devices", sandbox: ["com.apple.security.device.usb"], checkUnused: true,
    code: [/\bIOUSBHost(?:Device|Interface)\b/, /\bkIOUSB(?:Host)?DeviceClassName\b/, /IOServiceMatching\s*\(\s*"IOUSB/],
    binary: ["IOUSBHostDevice", "IOUSBHostInterface"],
  },
  {
    id: "print", label: "printing", sandbox: ["com.apple.security.print"], checkUnused: true,
    code: [/\bNSPrintOperation\b/, /\.printOperation\s*\(/, /\bPDFView\b[^\n]*\bprint\s*\(/],
    binary: ["NSPrintOperation"],
  },
  {
    id: "network", label: "outgoing network connections", sandbox: ["com.apple.security.network.client"], checkUnused: false,
    code: [/\bURLSession\b/, /\bNSURLSession\b/, /\bAF\.request\s*\(/, /\bAlamofire\b/, /\bNWConnection\s*\(/, /\bURLSessionWebSocketTask\b/],
    binary: ["NSURLSessionDataTask", "NSURLSessionWebSocketTask", "nw_connection_create"],
  },
  {
    id: "user-files", label: "files the user picks (Open/Save panels)", sandbox: ["com.apple.security.files.user-selected.read-only", "com.apple.security.files.user-selected.read-write"], checkUnused: false,
    code: [/\bNSOpenPanel\b/, /\.fileImporter\s*\(/, /\bNSDocumentController\b/],
    binary: ["NSOpenPanel"],
  },
  {
    id: "user-files-write", label: "saving files where the user chooses (Save panel)", sandbox: ["com.apple.security.files.user-selected.read-write"], checkUnused: false,
    code: [/\bNSSavePanel\b/, /\.fileExporter\s*\(/],
    binary: ["NSSavePanel"],
  },
  {
    id: "apple-events", label: "sending Apple events to other apps", sandbox: ["com.apple.security.automation.apple-events", "com.apple.security.temporary-exception.apple-events", "com.apple.security.scripting-targets"], hardened: "com.apple.security.automation.apple-events", checkUnused: false,
    code: [/\bNSAppleScript\s*\(/, /\[\s*NSAppleScript\s+alloc\s*\]/, /\bSBApplication\s*\(/, /\bAESendMessage\s*\(/, /\bNSAppleEventDescriptor\b[^\n]*\bsendEvent\b/],
    binary: ["NSAppleScript", "SBApplication", "_AESendMessage"],
  },
];

/** Shared protected-resource ids (ios-resources.ts) that map onto a Mac resource above. */
export const SHARED_TO_MAC: Record<string, string> = {
  camera: "camera", microphone: "microphone", location: "location", "location-always": "location",
  contacts: "contacts", calendars: "calendars", reminders: "calendars", photos: "photos", "photos-add": "photos", bluetooth: "bluetooth",
};

/** Xcode 15+ build settings that add sandbox / hardened runtime entitlements at signing time. */
export const BUILD_SETTING_ENTITLEMENTS: Record<string, string[]> = {
  ENABLE_OUTGOING_NETWORK_CONNECTIONS: ["com.apple.security.network.client"],
  ENABLE_INCOMING_NETWORK_CONNECTIONS: ["com.apple.security.network.server"],
  ENABLE_RESOURCE_ACCESS_CAMERA: ["com.apple.security.device.camera"],
  ENABLE_RESOURCE_ACCESS_AUDIO_INPUT: ["com.apple.security.device.audio-input", "com.apple.security.device.microphone"],
  ENABLE_RESOURCE_ACCESS_USB: ["com.apple.security.device.usb"],
  ENABLE_RESOURCE_ACCESS_BLUETOOTH: ["com.apple.security.device.bluetooth"],
  ENABLE_RESOURCE_ACCESS_PRINTING: ["com.apple.security.print"],
  ENABLE_RESOURCE_ACCESS_LOCATION: ["com.apple.security.personal-information.location"],
  ENABLE_RESOURCE_ACCESS_CONTACTS: ["com.apple.security.personal-information.addressbook"],
  ENABLE_RESOURCE_ACCESS_CALENDARS: ["com.apple.security.personal-information.calendars"],
  ENABLE_RESOURCE_ACCESS_PHOTO_LIBRARY: ["com.apple.security.personal-information.photos-library"],
};

export type MacPattern = { id: string; name: string; code: RegExp[]; binary: string[] };

/** Self-updating frameworks (2.4.5(vii): Mac App Store apps must update through the store). */
export const AUTO_UPDATERS: { id: string; name: string; frameworks: RegExp; deps: RegExp; code: RegExp[]; binary: string[]; plistKeys: string[] }[] = [
  {
    id: "sparkle", name: "Sparkle", frameworks: /^Sparkle$/, deps: /^(Sparkle|sparkle|sparkle-project\/Sparkle)$/i,
    code: [/\bSPUStandardUpdaterController\b/, /\bSPUUpdater\b/, /\bSUUpdater\b/, /^\s*import\s+Sparkle\b/m, /#import\s+<Sparkle\//],
    binary: ["SPUStandardUpdaterController", "SPUUpdater", "SUUpdater"],
    plistKeys: ["SUFeedURL", "SUPublicEDKey", "SUPublicDSAKeyFile", "SUEnableAutomaticChecks"],
  },
  { id: "squirrel", name: "Squirrel.Mac (Electron autoUpdater)", frameworks: /^Squirrel$/, deps: /^(Squirrel|squirrel\.mac|Squirrel\/Squirrel\.Mac|electron-updater|update-electron-app)$/i, code: [/\bSQRLUpdater\b/, /\bautoUpdater\s*\.\s*(?:checkForUpdates(?:AndNotify)?|setFeedURL)\s*\(/], binary: ["SQRLUpdater"], plistKeys: [] },
  { id: "devmate", name: "DevMate", frameworks: /^DevMateKit$/, deps: /^DevMateKit$/i, code: [/\bDM_SUUpdater\b|\bDevMateKit\b/], binary: ["DM_SUUpdater"], plistKeys: [] },
];

/** How an app can start at login. Only SMAppService (macOS 13+) and the LoginItems helper API are approved. */
export const LOGIN_APIS: (MacPattern & { approved: boolean; deprecated?: boolean })[] = [
  { id: "SMAppService", name: "SMAppService", approved: true, code: [/\bSMAppService\b/], binary: ["SMAppService"] },
  { id: "LaunchAtLogin", name: "LaunchAtLogin package (uses SMAppService)", approved: true, code: [/\bLaunchAtLogin\s*\.\s*(?:isEnabled|Toggle)\b/], binary: [] },
  { id: "electron-login", name: "Electron app.setLoginItemSettings (uses SMAppService)", approved: true, code: [/\bsetLoginItemSettings\s*\(\s*\{[^}]*\bopenAtLogin\s*:\s*true/], binary: [] },
  { id: "SMLoginItemSetEnabled", name: "SMLoginItemSetEnabled", approved: true, deprecated: true, code: [/\bSMLoginItemSetEnabled\s*\(/], binary: ["_SMLoginItemSetEnabled"] },
  { id: "LSSharedFileList", name: "LSSharedFileList login items", approved: false, code: [/\bkLSSharedFileListSessionLoginItems\b/, /\bLSSharedFileListInsertItemURL\b/], binary: ["_kLSSharedFileListSessionLoginItems", "_LSSharedFileListInsertItemURL"] },
  { id: "LaunchAgent file", name: "a hand-written LaunchAgents plist", approved: false, code: [/Library\/LaunchAgents\//, /\blaunchctl\b[^\n]{0,40}\b(?:load|bootstrap)\b/], binary: ["Library/LaunchAgents/", "launchctl load", "launchctl bootstrap"] },
  { id: "AppleScript", name: "a System Events login item (AppleScript)", approved: false, code: [/make\s+(?:new\s+)?login item/i], binary: ["make login item", "make new login item"] },
];

/** UI text for a user-controlled launch-at-login setting (2.4.5(iii) needs consent). */
export const LOGIN_CONSENT = /\b(?:launch|open|start|run)(?:s|ing)?\s+(?:\w+\s+){0,2}(?:at|on|when you)\s+(?:log ?in|login|start-?up|system start)|\bLaunchAtLogin\.Toggle\b|\bLogin Items?\b/i;

/** Installing outside the container, or asking for root (2.4.5(ii), (v)). */
export const INSTALL_OUTSIDE: MacPattern[] = [
  { id: "privileged-helper", name: "SMJobBless privileged helper", code: [/\bSMJobBless\s*\(/], binary: ["_SMJobBless"] },
  { id: "root", name: "AuthorizationExecuteWithPrivileges (root)", code: [/\bAuthorizationExecuteWithPrivileges\s*\(/], binary: ["_AuthorizationExecuteWithPrivileges"] },
  { id: "setuid", name: "setuid", code: [/\bsetuid\s*\(\s*0\s*\)/, /chmod\s+[ug]\+s\b/, /\bS_ISUID\b/], binary: ["chmod u+s", "chmod 4755"] },
  { id: "kext", name: "loads a kernel extension", code: [/\bkextload\b/, /\bKextManagerLoadKext\w*\s*\(/], binary: ["kextload", "_KextManagerLoadKextWithURL"] },
  { id: "installer", name: "runs the macOS installer", code: [/\/usr\/sbin\/installer\b/], binary: ["/usr/sbin/installer"] },
  { id: "shared-location", name: "writes to a shared system folder", code: [/["']\/(?:Library\/(?:LaunchDaemons|Extensions|PrivilegedHelperTools|Application Support)|usr\/local\/(?:bin|lib)|Applications)\/[^"']*["']/], binary: ["/Library/LaunchDaemons/", "/Library/PrivilegedHelperTools/", "/usr/local/bin/"] },
];

/** Running or loading code that isn't part of the reviewed bundle (2.5.2, 2.4.5(iv)). */
export const CODE_EXECUTION: MacPattern[] = [
  { id: "dlopen", name: "loads a library at runtime (dlopen)", code: [/\bdlopen\s*\(\s*(?!["'](?:\/usr\/lib|\/System)\/)(?!NULL|nil\b)/], binary: [] },
  { id: "bundle-load", name: "loads a code bundle at runtime", code: [/\bBundle\s*\(\s*(?:url|path):[^)\n]*\)\s*[?!]?\s*\.\s*load(?:AndReturnError)?\s*\(/, /\[\s*\[\s*NSBundle\s+bundleWith(?:Path|URL):[^\]]*\]\s+load(?:AndReturnError:[^\]]*)?\]/], binary: [] },
  { id: "chmod-exec", name: "makes a file executable", code: [/posixPermissions[^\n]{0,60}(?:0o?7[57]5|\b493\b|\b511\b)/, /chmod\s*\([^\n]{0,60}0o?7[57]5/, /chmod\s+\+x\b/, /chmod\s+7[57]5\b/], binary: ["chmod +x", "chmod 755"] },
];
/** A shell or interpreter launched as a child process. Only counted next to a process API. */
export const SHELL_PATHS = /["'](?:\/bin\/(?:ba|z|c|tc)?sh|\/usr\/bin\/(?:env|python3?|ruby|perl|osascript|curl))["']/;
export const PROCESS_API = /\bProcess\s*\(\s*\)|\bNSTask\b|\bposix_spawn\w*\s*\(|\bsystem\s*\(\s*"|\bpopen\s*\(|\bchild_process\b|\bexecSync\s*\(|\bspawn(?:Sync)?\s*\(/;
export const SHELL_BINARY = ["/bin/bash", "/bin/zsh", "/bin/sh", "/usr/bin/python3", "/usr/bin/osascript", "/usr/bin/ruby", "/usr/bin/perl", "/usr/bin/env"];
export const PROCESS_BINARY = ["NSTask", "_posix_spawn", "_system"];
