/**
 * Apple "required reason" API categories. If app code calls one of these APIs, the
 * app's PrivacyInfo.xcprivacy must declare the category with an approved reason,
 * otherwise App Store Connect sends ITMS-91053 and the build is rejected.
 * Source: https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api
 */
export type RequiredReasonCategory = {
  key: string;
  label: string;
  patterns: RegExp[];
  binarySymbols: string[];
  /** Reason codes Apple accepts for apps (not SDK-only codes). */
  reasons: { code: string; summary: string }[];
};

export const REQUIRED_REASON_CATEGORIES: RequiredReasonCategory[] = [
  {
    key: "NSPrivacyAccessedAPICategoryFileTimestamp",
    label: "File timestamp APIs",
    patterns: [
      /\bNSFile(Creation|Modification)Date\b/,
      /\bFileAttributeKey\s*\.\s*(creationDate|modificationDate)\b/,
      /\[\s*\.(creationDate|modificationDate)\s*\]/,
      /\b(contentModificationDateKey|creationDateKey|contentModificationDate|fileModificationDate)\b/,
      /\bNSURL(ContentModificationDate|CreationDate)Key\b/,
      /\b(getattrlist|fgetattrlist|getattrlistbulk|getattrlistat|fstatat|lstat|fstat)\s*\(/,
      /(?<![\w.])stat\s*\(/,
    ],
    binarySymbols: ["NSFileModificationDate", "NSFileCreationDate", "NSURLContentModificationDateKey", "NSURLCreationDateKey", "_getattrlist", "_stat\0", "_fstat\0", "_lstat\0"],
    reasons: [
      { code: "DDA9.1", summary: "Display timestamps to the user" },
      { code: "C617.1", summary: "Access timestamps of files inside the app container, app group, or CloudKit container" },
      { code: "3B52.1", summary: "Access timestamps of files the user granted access to (e.g. document picker)" },
      { code: "0A2A.1", summary: "Third-party SDK wrapper functions (SDKs only)" },
    ],
  },
  {
    key: "NSPrivacyAccessedAPICategorySystemBootTime",
    label: "System boot time APIs",
    patterns: [/\bsystemUptime\b/, /\bmach_absolute_time\s*\(/],
    binarySymbols: ["systemUptime", "_mach_absolute_time"],
    reasons: [
      { code: "35F9.1", summary: "Measure time between events inside the app" },
      { code: "8FFB.1", summary: "Calculate absolute timestamps for events (e.g. UIKit/AVFoundation events)" },
      { code: "3D61.1", summary: "Include boot time in optional bug reports the user chooses to submit" },
    ],
  },
  {
    key: "NSPrivacyAccessedAPICategoryDiskSpace",
    label: "Disk space APIs",
    patterns: [
      /\bvolume(Available|Total)Capacity(ForImportantUsage|ForOpportunisticUsage)?Key\b/,
      /\bNSURLVolume(Available|Total)Capacity\w*Key\b/,
      /\bNSFileSystem(Free)?Size\b/,
      /\bFileAttributeKey\s*\.\s*(systemFreeSize|systemSize)\b/,
      /\b(statfs|statvfs|fstatfs|fstatvfs)\s*\(/,
    ],
    binarySymbols: ["NSURLVolumeAvailableCapacityKey", "NSURLVolumeAvailableCapacityForImportantUsageKey", "NSURLVolumeTotalCapacityKey", "NSFileSystemFreeSize", "NSFileSystemSize", "_statfs", "_statvfs"],
    reasons: [
      { code: "85F4.1", summary: "Display disk space to the user" },
      { code: "E174.1", summary: "Check there is enough space before writing files" },
      { code: "7D9E.1", summary: "Include disk space in optional bug reports" },
      { code: "B728.1", summary: "Health research apps: detect low disk space affecting data collection" },
    ],
  },
  {
    key: "NSPrivacyAccessedAPICategoryActiveKeyboards",
    label: "Active keyboard APIs",
    patterns: [/\bactiveInputModes\b/],
    binarySymbols: ["activeInputModes"],
    reasons: [
      { code: "3EC4.1", summary: "Custom keyboard apps determining active keyboards" },
      { code: "54BD.1", summary: "Customize the UI based on the active keyboard" },
    ],
  },
  {
    key: "NSPrivacyAccessedAPICategoryUserDefaults",
    label: "UserDefaults",
    patterns: [/\bUserDefaults\b/, /\bNSUserDefaults\b/, /@AppStorage\b/],
    binarySymbols: ["NSUserDefaults"],
    reasons: [
      { code: "CA92.1", summary: "Read/write data only accessible to the app itself" },
      { code: "1C8F.1", summary: "Read/write data shared within an App Group" },
      { code: "C56D.1", summary: "Third-party SDK wrapper functions (SDKs only)" },
      { code: "AC6B.1", summary: "Read com.apple.configuration.managed / feedback keys (MDM)" },
    ],
  },
];
