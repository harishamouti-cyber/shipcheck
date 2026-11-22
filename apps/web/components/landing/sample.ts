/**
 * Real output of `npx shipcheck fixtures/ios-fail` (ShipCheck 0.1.0), shown as sample data on the landing page.
 * Source lines are the fixture's Demo/Scanner.swift.
 */
export const SAMPLE_FILE = "Demo/Scanner.swift";

export const SAMPLE_LINES: { n: number; code: string }[] = [
  { n: 4, code: "final class Scanner {" },
  { n: 5, code: "    let manager = CLLocationManager()" },
  { n: 6, code: "    func start() throws {" },
  { n: 7, code: "        // AVCaptureDeviceInput in a comment must not count" },
  { n: 8, code: "        let device = AVCaptureDevice.default(for: .video)!" },
  { n: 9, code: "        let input = try AVCaptureDeviceInput(device: device)" },
  { n: 10, code: "        _ = input" },
  { n: 11, code: "        manager.requestWhenInUseAuthorization()" },
  { n: 12, code: "        let launched = ProcessInfo.processInfo.systemUptime" },
  { n: 13, code: "        UserDefaults.standard.set(launched, forKey: \"launch\")" },
  { n: 14, code: "    }" },
];

export type SampleFinding = {
  line: number;
  ruleId: string;
  severity: "blocker" | "warning";
  confidence: "certain" | "likely";
  title: string;
  message: string;
  code: string;
  guideline: string;
  fix: string;
  source: string;
};

export const SAMPLE_FINDINGS: SampleFinding[] = [
  {
    line: 9,
    ruleId: "IOS-PERM-001",
    severity: "blocker",
    confidence: "certain",
    title: "Protected resource used without a purpose string",
    message: "App code requests Camera access, but Info.plist has no NSCameraUsageDescription.",
    code: "ITMS-90683",
    guideline: "Apple 5.1.1",
    fix: "Add NSCameraUsageDescription to Info.plist with a specific sentence explaining why the app needs the camera.",
    source: "https://developer.apple.com/documentation/bundleresources/information-property-list/protected-resources",
  },
  {
    line: 12,
    ruleId: "IOS-PRIV-002",
    severity: "blocker",
    confidence: "certain",
    title: "Required-reason API used but not declared",
    message: "System boot time APIs used, but NSPrivacyAccessedAPICategorySystemBootTime is not in the privacy manifest.",
    code: "ITMS-91053",
    guideline: "Apple 5.1.1 · Required reason API",
    fix: "Add an NSPrivacyAccessedAPITypes entry to PrivacyInfo.xcprivacy with the category and an approved reason code.",
    source: "https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api",
  },
  {
    line: 13,
    ruleId: "IOS-PRIV-002",
    severity: "blocker",
    confidence: "certain",
    title: "Required-reason API used but not declared",
    message: "UserDefaults used, but NSPrivacyAccessedAPICategoryUserDefaults is not in the privacy manifest.",
    code: "ITMS-91053",
    guideline: "Apple 5.1.1 · Required reason API",
    fix: "Add an NSPrivacyAccessedAPITypes entry to PrivacyInfo.xcprivacy with the category and an approved reason code.",
    source: "https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api",
  },
];

export const SAMPLE_SUMMARY = { score: 0, verdict: "RED" as const, blocker: 5, warning: 5, info: 1 };
