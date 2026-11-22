/**
 * App Store "App Privacy" data types, as listed in App Store Connect and in privacy manifests.
 * `key` is the NSPrivacyCollectedDataType constant without its "NSPrivacyCollectedDataType" prefix,
 * which is also the vocabulary used by sdk-signatures.ts `collects`.
 * Sources:
 *   https://developer.apple.com/app-store/app-privacy-details/
 *   https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacycollecteddatatypes/nsprivacycollecteddatatype
 */
export type AppleDataType = { key: string; label: string; category: string };

export const APPLE_DATA_TYPES: AppleDataType[] = [
  { key: "Name", label: "Name", category: "Contact Info" },
  { key: "EmailAddress", label: "Email Address", category: "Contact Info" },
  { key: "PhoneNumber", label: "Phone Number", category: "Contact Info" },
  { key: "PhysicalAddress", label: "Physical Address", category: "Contact Info" },
  { key: "OtherUserContactInfo", label: "Other User Contact Info", category: "Contact Info" },
  { key: "Health", label: "Health", category: "Health & Fitness" },
  { key: "Fitness", label: "Fitness", category: "Health & Fitness" },
  { key: "PaymentInfo", label: "Payment Info", category: "Financial Info" },
  { key: "CreditInfo", label: "Credit Info", category: "Financial Info" },
  { key: "OtherFinancialInfo", label: "Other Financial Info", category: "Financial Info" },
  { key: "PreciseLocation", label: "Precise Location", category: "Location" },
  { key: "CoarseLocation", label: "Coarse Location", category: "Location" },
  { key: "SensitiveInfo", label: "Sensitive Info", category: "Sensitive Info" },
  { key: "Contacts", label: "Contacts", category: "Contacts" },
  { key: "EmailsOrTextMessages", label: "Emails or Text Messages", category: "User Content" },
  { key: "PhotosOrVideos", label: "Photos or Videos", category: "User Content" },
  { key: "AudioData", label: "Audio Data", category: "User Content" },
  { key: "GameplayContent", label: "Gameplay Content", category: "User Content" },
  { key: "CustomerSupport", label: "Customer Support", category: "User Content" },
  { key: "OtherUserContent", label: "Other User Content", category: "User Content" },
  { key: "BrowsingHistory", label: "Browsing History", category: "Browsing History" },
  { key: "SearchHistory", label: "Search History", category: "Search History" },
  { key: "UserID", label: "User ID", category: "Identifiers" },
  { key: "DeviceID", label: "Device ID", category: "Identifiers" },
  { key: "PurchaseHistory", label: "Purchase History", category: "Purchases" },
  { key: "ProductInteraction", label: "Product Interaction", category: "Usage Data" },
  { key: "AdvertisingData", label: "Advertising Data", category: "Usage Data" },
  { key: "OtherUsageData", label: "Other Usage Data", category: "Usage Data" },
  { key: "CrashData", label: "Crash Data", category: "Diagnostics" },
  { key: "PerformanceData", label: "Performance Data", category: "Diagnostics" },
  { key: "OtherDiagnosticData", label: "Other Diagnostic Data", category: "Diagnostics" },
  { key: "EnvironmentScanning", label: "Environment Scanning", category: "Surroundings" },
  { key: "Hands", label: "Hands", category: "Body" },
  { key: "Head", label: "Head", category: "Body" },
  { key: "OtherDataTypes", label: "Other Data Types", category: "Other Data" },
];

const BY_KEY = new Map(APPLE_DATA_TYPES.map((t) => [t.key.toLowerCase(), t]));
const BY_LABEL = new Map(APPLE_DATA_TYPES.map((t) => [t.label.toLowerCase(), t]));

/** Accepts "DeviceID", "NSPrivacyCollectedDataTypeDeviceID" or "Device ID". */
export function appleDataType(raw: unknown): AppleDataType | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().replace(/^NSPrivacyCollectedDataType/, "").toLowerCase();
  return BY_KEY.get(s) ?? BY_LABEL.get(s) ?? BY_KEY.get(s.replace(/[\s_-]+/g, ""));
}

export function appleLabel(key: string): string {
  return BY_KEY.get(key.toLowerCase())?.label ?? key;
}
