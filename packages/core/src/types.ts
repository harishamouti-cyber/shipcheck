export type Platform = "ios" | "macos" | "android";
export type RulePlatform = Platform | "apple" | "all";
export type Severity = "blocker" | "warning" | "info";
export type Confidence = "certain" | "likely";

export type InputKind =
  | "xcode-project"
  | "ipa"
  | "android-project"
  | "apk"
  | "aab"
  /** Expo managed project read from app.json (no ios/ or android/ folder yet). */
  | "expo-config";

export type Framework = "native" | "flutter" | "react-native" | "expo" | "unknown";

/** Where a fact came from. Every finding carries at least one. */
export type Evidence = {
  file?: string; // path relative to scan root
  line?: number;
  detail?: string; // e.g. the matched symbol or plist key
};

export type DetectedSdk = {
  /** Signature id from sdk-signatures.ts, or the raw dependency name if unknown. */
  id: string;
  name: string;
  /** How we found it: pod, spm, framework, gradle, npm, pub, class */
  via: "pod" | "spm" | "framework" | "bundle" | "gradle" | "npm" | "pub" | "binary";
  version?: string;
  evidence: Evidence;
  /** True when we can see the SDK's own files (e.g. Pods/ folder or IPA Frameworks/). */
  filesAvailable: boolean;
  /** Set only when filesAvailable is true. */
  hasPrivacyManifest?: boolean;
};

export type PrivacyManifest = {
  NSPrivacyTracking?: boolean;
  NSPrivacyTrackingDomains?: string[];
  NSPrivacyCollectedDataTypes?: Array<Record<string, unknown>>;
  NSPrivacyAccessedAPITypes?: Array<{
    NSPrivacyAccessedAPIType?: string;
    NSPrivacyAccessedAPITypeReasons?: string[];
  }>;
};

export type CodeUsage = {
  /** Protected resource id (e.g. "camera") or required-reason category (e.g. "NSPrivacyAccessedAPICategoryUserDefaults"). */
  key: string;
  symbol: string;
  evidence: Evidence;
  /**
   * "code" = native app source. "plugin" = Dart/JS code calls a Flutter/React Native plugin that asks for it.
   * "binary" = symbol in a built binary. "sdk" = implied by a linked SDK.
   */
  origin: "code" | "plugin" | "binary" | "sdk";
};

export type ListingField = {
  locale: string;
  field: string; // e.g. "description", "name", "support_url"
  text: string;
  file: string;
};

export type AndroidComponent = {
  name: string;
  foregroundServiceTypes?: string[]; // decoded type names
  rawTypeMissing?: boolean;
  /** Manifest file this component came from (app or a merged local module). */
  manifestFile?: string;
  line?: number;
};

export type AndroidManifestFacts = {
  packageName?: string;
  versionName?: string;
  usesSdk?: { minSdk?: number; targetSdk?: number };
  permissions: string[];
  features: { name: string; required: boolean }[];
  services: AndroidComponent[];
  metaData: Record<string, string>;
  launcherCategories: string[];
  /** Where each permission is declared (source manifests only). */
  permissionEvidence?: Record<string, Evidence>;
};

export type NativeLib = {
  path: string;
  abi: string;
  /** Smallest PT_LOAD alignment found in the ELF program headers. */
  minLoadAlign?: number;
  /** True when stored uncompressed in the APK and its data offset is not 16 KB aligned. */
  zipMisaligned16k?: boolean;
};

/** What the developer declared to the store (App Store privacy label / Play Data safety form). */
export type StoreDeclaration = {
  /** Where it came from: a file in the repo, the dashboard checklist, or a Play Console CSV export. */
  source: "file" | "manual" | "csv" | "asc";
  /** False when the developer declared that the app collects no data at all. */
  collectsData: boolean;
  /** Store vocabulary: Apple keys (DeviceID…) or Play response IDs (PSL_DEVICE_ID…). */
  dataTypes: string[];
  /** Play only: types marked "Shared" (subset of dataTypes). */
  shared?: string[];
  file?: string;
};
export type StoreDeclarations = { appStore?: StoreDeclaration; googlePlay?: StoreDeclaration };

/** One reason the build handles a data type. */
export type DataUseSource = {
  /** manifest: a PrivacyInfo.xcprivacy lists it. sdk: our SDK table. permission: the app can read it. */
  kind: "app-manifest" | "sdk-manifest" | "sdk" | "permission";
  name: string;
  dataTypes: string[];
  evidence: Evidence;
  /** sdk only: the vendor's own disclosure page confirms these are collected by default. */
  verified?: boolean;
  docs?: string;
};
/** What the build handles, in the target store's vocabulary. Uploaded with results (SDK and type names only). */
export type DataUse = { store: "app_store" | "google_play"; sources: DataUseSource[] };

/** One place a signal was found (app code, a dependency, or text inside a built binary). */
export type Signal = { id: string; name: string; evidence: Evidence; via: "code" | "dependency" | "binary" | "config" };

/**
 * Behaviour the rules care about, found by searching the app's own code in the language its
 * framework uses (Swift/Obj-C, Kotlin/Java, Dart, JS/TS), its UI strings, its dependencies,
 * or the text inside a built binary. Heuristic: rules that use it say "likely".
 */
export type AppSignals = {
  /** False when no app code or binary text could be searched; rules then stay silent. */
  codeScanned: boolean;
  /** What was searched, e.g. ["Swift", "Dart"] or ["JS bundle"]. */
  searched: string[];
  accountCreation: Signal[];
  accountDeletion: Signal[];
  /** Third-party / social login (Google, Facebook…), guideline 4.8. */
  thirdPartyLogin: Signal[];
  /** A login option with 4.8's privacy features (Sign in with Apple). */
  privacyLogin: Signal[];
  /** Calls or SDKs of third-party AI providers. */
  aiProviders: Signal[];
  /** UI text asking permission before sending data to an AI provider. */
  aiConsent: Signal[];
  /** UI for reporting / flagging AI output. */
  aiReporting: Signal[];
};

export type AppFacts = {
  platform: Platform;
  inputKind: InputKind;
  framework: Framework;
  /** Why we think the framework is what it is (pubspec.yaml, libflutter.so, main.jsbundle…). */
  frameworkEvidence?: Evidence;
  signals?: AppSignals;
  /** Absolute path that was scanned. Evidence paths are relative to this. */
  root: string;
  /** Gradle module path when a repo has more than one app (e.g. "app", "app-wearos"). */
  module?: string;
  bundleId?: string;
  version?: string;
  /** Things the parser could not determine. Shown in the report so silence is never mistaken for a pass. */
  notAudited: string[];
  listing: ListingField[];
  /** From .shipcheck/app-privacy.json / .shipcheck/data-safety.csv, or supplied by the dashboard. */
  storeDeclarations?: StoreDeclarations;
  ios?: {
    infoPlist: Record<string, unknown>;
    infoPlistPath?: string;
    /** File + line where each Info.plist key is set (Info.plist or project.pbxproj build settings). */
    infoPlistKeyEvidence?: Record<string, Evidence>;
    privacyManifests: { path: string; owner: "app" | string; data: PrivacyManifest; inBuild?: boolean }[];
    linkedSdks: DetectedSdk[];
    /** Every dependency name we saw (pods, SPM, npm, pub), known to the SDK table or not. */
    allDependencies?: string[];
    entitlements: Record<string, unknown>;
    usesRequiredReasonApis: CodeUsage[];
    usesProtectedResources: CodeUsage[];
    /** Raw pbxproj text if present, used to check file membership. */
    pbxprojText?: string;
  };
  android?: {
    manifest: AndroidManifestFacts;
    manifestPath?: string;
    targetSdk?: number;
    targetSdkSource?: Evidence;
    minSdk?: number;
    formFactor: "phone" | "wear" | "tv" | "auto" | "xr";
    permissions: string[];
    linkedSdks: DetectedSdk[];
    /** Every dependency name we saw (Gradle, npm, pub), known to the SDK table or not. */
    allDependencies?: string[];
    playBillingVersion?: string;
    playBillingEvidence?: Evidence;
    nativeLibs: NativeLib[];
    /**
     * Declared permissions with evidence that the app (code, a plugin, or a dependency) uses them.
     * Only filled when source is available; keys are full permission names.
     */
    permissionUsage?: Record<string, Evidence>;
    /** Source files that call startForeground(), keyed by simple class name. */
    startForegroundClasses: string[];
    hasSource: boolean;
  };
};

export type Finding = {
  ruleId: string;
  severity: Severity;
  confidence: Confidence;
  message: string;
  evidence: Evidence[];
};

export type Rule = {
  id: string;
  platform: RulePlatform;
  title: string;
  guideline: string;
  /** Apple ITMS error codes or Play Console errors this rule prevents. */
  storeCodes?: string[];
  severity: Severity;
  confidence: Confidence;
  check: (facts: AppFacts, ctx: RuleContext) => Omit<Finding, "ruleId">[];
  fix: string;
  sourceUrl: string;
  lastVerified: string;
};

export type RuleContext = {
  policy: Policy;
  now: Date;
};

export type Policy = {
  version: string;
  android: {
    targetSdk: {
      effectiveDate: string;
      phone: number;
      wear: number;
      auto: number;
      tv: number;
      xr: number;
      extensionUntil?: string;
      sourceUrl: string;
    };
    nextTargetSdk?: {
      effectiveDate: string;
      phone: number;
      wear: number;
      auto: number;
      tv: number;
      xr: number;
    };
    billing: { minMajor: number; effectiveDate: string; sourceUrl: string };
    pageSize16k: { enforcementDate: string; sourceUrl: string };
  };
};

export type ScanReport = {
  tool: { name: string; version: string };
  scannedAt: string;
  facts: Pick<AppFacts, "platform" | "inputKind" | "framework" | "bundleId" | "version" | "notAudited" | "module"> & {
    formFactor?: string;
    root: string;
  };
  findings: (Finding & { rule: Omit<Rule, "check"> })[];
  /** The build's data use, so the dashboard can compare it with a store declaration later. */
  dataUse?: DataUse;
  summary: {
    blocker: number;
    warning: number;
    info: number;
    score: number;
    verdict: "GREEN" | "YELLOW" | "RED";
  };
};
