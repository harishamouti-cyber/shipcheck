export type Platform = "ios" | "macos" | "android";
export type RulePlatform = Platform | "apple" | "all";
export type Severity = "blocker" | "warning" | "info";
export type Confidence = "certain" | "likely";

export type InputKind =
  | "xcode-project"
  | "ipa"
  | "android-project"
  | "apk";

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
  /** "code" = found in app source/binary. "sdk" = implied by a linked SDK. */
  origin: "code" | "binary" | "sdk";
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

export type AppFacts = {
  platform: Platform;
  inputKind: InputKind;
  framework: Framework;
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
    playBillingVersion?: string;
    playBillingEvidence?: Evidence;
    nativeLibs: NativeLib[];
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
