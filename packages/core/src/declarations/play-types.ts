/**
 * Google Play Data safety data types. `key` is the machine-readable response ID used in the
 * Play Console CSV export (question PSL_DATA_TYPES_<CATEGORY>).
 * Sources (verified 2026-11-23):
 *   https://support.google.com/googleplay/android-developer/answer/10787469 (CSV format + official sample)
 *   https://developers.google.com/android-publisher/api-ref/rest/v3/applications/dataSafety (write-only: no read API)
 */
export type PlayDataType = { key: string; label: string; category: string; question: string };

const T = (question: string, category: string, rows: [string, string][]): PlayDataType[] =>
  rows.map(([key, label]) => ({ key, label, category, question }));

export const PLAY_DATA_TYPES: PlayDataType[] = [
  ...T("PSL_DATA_TYPES_PERSONAL", "Personal info", [
    ["PSL_NAME", "Name"],
    ["PSL_EMAIL", "Email address"],
    ["PSL_USER_ACCOUNT", "User IDs"],
    ["PSL_ADDRESS", "Address"],
    ["PSL_PHONE", "Phone number"],
    ["PSL_RACE_ETHNICITY", "Race and ethnicity"],
    ["PSL_POLITICAL_RELIGIOUS", "Political or religious beliefs"],
    ["PSL_SEXUAL_ORIENTATION_GENDER_IDENTITY", "Sexual orientation"],
    ["PSL_OTHER_PERSONAL", "Other info"],
  ]),
  ...T("PSL_DATA_TYPES_FINANCIAL", "Financial info", [
    ["PSL_CREDIT_DEBIT_BANK_ACCOUNT_NUMBER", "User payment info"],
    ["PSL_PURCHASE_HISTORY", "Purchase history"],
    ["PSL_CREDIT_SCORE", "Credit score"],
    ["PSL_OTHER", "Other financial info"],
  ]),
  ...T("PSL_DATA_TYPES_HEALTH_AND_FITNESS", "Health and fitness", [
    ["PSL_HEALTH", "Health info"],
    ["PSL_FITNESS", "Fitness info"],
  ]),
  ...T("PSL_DATA_TYPES_EMAIL_AND_TEXT", "Messages", [
    ["PSL_EMAILS", "Emails"],
    ["PSL_SMS_CALL_LOG", "SMS or MMS"],
    ["PSL_OTHER_MESSAGES", "Other in-app messages"],
  ]),
  ...T("PSL_DATA_TYPES_PHOTOS_AND_VIDEOS", "Photos and videos", [
    ["PSL_PHOTOS", "Photos"],
    ["PSL_VIDEOS", "Videos"],
  ]),
  ...T("PSL_DATA_TYPES_AUDIO", "Audio files", [
    ["PSL_AUDIO", "Voice or sound recordings"],
    ["PSL_MUSIC", "Music files"],
    ["PSL_OTHER_AUDIO", "Other audio files"],
  ]),
  ...T("PSL_DATA_TYPES_FILES_AND_DOCS", "Files and docs", [["PSL_FILES_AND_DOCS", "Files and docs"]]),
  ...T("PSL_DATA_TYPES_CALENDAR", "Calendar", [["PSL_CALENDAR", "Calendar events"]]),
  ...T("PSL_DATA_TYPES_CONTACTS", "Contacts", [["PSL_CONTACTS", "Contacts"]]),
  ...T("PSL_DATA_TYPES_APP_ACTIVITY", "App activity", [
    ["PSL_USER_INTERACTION", "App interactions"],
    ["PSL_IN_APP_SEARCH_HISTORY", "In-app search history"],
    ["PSL_APPS_ON_DEVICE", "Installed apps"],
    ["PSL_USER_GENERATED_CONTENT", "Other user-generated content"],
    ["PSL_OTHER_APP_ACTIVITY", "Other actions"],
  ]),
  ...T("PSL_DATA_TYPES_SEARCH_AND_BROWSING", "Web browsing", [["PSL_WEB_BROWSING_HISTORY", "Web browsing history"]]),
  ...T("PSL_DATA_TYPES_APP_PERFORMANCE", "App info and performance", [
    ["PSL_CRASH_LOGS", "Crash logs"],
    ["PSL_PERFORMANCE_DIAGNOSTICS", "Diagnostics"],
    ["PSL_OTHER_PERFORMANCE", "Other app performance data"],
  ]),
  ...T("PSL_DATA_TYPES_IDENTIFIERS", "Device or other IDs", [["PSL_DEVICE_ID", "Device or other IDs"]]),
  ...T("PSL_DATA_TYPES_LOCATION", "Location", [
    ["PSL_APPROX_LOCATION", "Approximate location"],
    ["PSL_PRECISE_LOCATION", "Precise location"],
  ]),
];

const BY_KEY = new Map(PLAY_DATA_TYPES.map((t) => [t.key, t]));
export const playDataType = (key: string) => BY_KEY.get(key);
export const playLabel = (key: string) => {
  const t = BY_KEY.get(key);
  return t ? (t.category === t.label ? t.label : `${t.category}: ${t.label}`) : key;
};

/** Apple privacy-label type → closest Play Data safety type (used for SDKs whose Play data we haven't verified). */
const APPLE_TO_PLAY: Record<string, string> = {
  Name: "PSL_NAME",
  EmailAddress: "PSL_EMAIL",
  PhoneNumber: "PSL_PHONE",
  PhysicalAddress: "PSL_ADDRESS",
  OtherUserContactInfo: "PSL_OTHER_PERSONAL",
  Health: "PSL_HEALTH",
  Fitness: "PSL_FITNESS",
  PaymentInfo: "PSL_CREDIT_DEBIT_BANK_ACCOUNT_NUMBER",
  CreditInfo: "PSL_CREDIT_SCORE",
  OtherFinancialInfo: "PSL_OTHER",
  PreciseLocation: "PSL_PRECISE_LOCATION",
  CoarseLocation: "PSL_APPROX_LOCATION",
  Contacts: "PSL_CONTACTS",
  EmailsOrTextMessages: "PSL_OTHER_MESSAGES",
  PhotosOrVideos: "PSL_PHOTOS",
  AudioData: "PSL_AUDIO",
  GameplayContent: "PSL_USER_GENERATED_CONTENT",
  CustomerSupport: "PSL_USER_GENERATED_CONTENT",
  OtherUserContent: "PSL_USER_GENERATED_CONTENT",
  BrowsingHistory: "PSL_WEB_BROWSING_HISTORY",
  SearchHistory: "PSL_IN_APP_SEARCH_HISTORY",
  UserID: "PSL_USER_ACCOUNT",
  DeviceID: "PSL_DEVICE_ID",
  PurchaseHistory: "PSL_PURCHASE_HISTORY",
  ProductInteraction: "PSL_USER_INTERACTION",
  AdvertisingData: "PSL_USER_INTERACTION",
  OtherUsageData: "PSL_OTHER_APP_ACTIVITY",
  CrashData: "PSL_CRASH_LOGS",
  PerformanceData: "PSL_PERFORMANCE_DIAGNOSTICS",
  OtherDiagnosticData: "PSL_OTHER_PERFORMANCE",
};
export function playTypesForApple(appleKey: string): string[] {
  const k = APPLE_TO_PLAY[appleKey];
  return k ? [k] : [];
}

/**
 * Types close enough that declaring either one covers a vague source
 * (e.g. an SDK documented as handling "photos or videos").
 */
export const PLAY_EQUIVALENT: string[][] = [
  ["PSL_PHOTOS", "PSL_VIDEOS"],
  ["PSL_EMAILS", "PSL_SMS_CALL_LOG", "PSL_OTHER_MESSAGES"],
];

/** Permissions that let the app read a Data safety data type. Only "collected" if it leaves the device. */
export const PLAY_PERMISSION_TYPES: Record<string, string[]> = {
  "android.permission.ACCESS_FINE_LOCATION": ["PSL_PRECISE_LOCATION"],
  "android.permission.ACCESS_COARSE_LOCATION": ["PSL_APPROX_LOCATION"],
  "android.permission.ACCESS_BACKGROUND_LOCATION": ["PSL_PRECISE_LOCATION"],
  "android.permission.READ_CONTACTS": ["PSL_CONTACTS"],
  "android.permission.READ_CALENDAR": ["PSL_CALENDAR"],
  "android.permission.READ_SMS": ["PSL_SMS_CALL_LOG"],
  "android.permission.RECEIVE_SMS": ["PSL_SMS_CALL_LOG"],
  "android.permission.READ_CALL_LOG": ["PSL_SMS_CALL_LOG"],
  "android.permission.RECORD_AUDIO": ["PSL_AUDIO"],
  "android.permission.READ_MEDIA_IMAGES": ["PSL_PHOTOS"],
  "android.permission.READ_MEDIA_VIDEO": ["PSL_VIDEOS"],
  "android.permission.READ_MEDIA_AUDIO": ["PSL_MUSIC"],
  "android.permission.BODY_SENSORS": ["PSL_HEALTH"],
  "android.permission.ACTIVITY_RECOGNITION": ["PSL_FITNESS"],
  "android.permission.QUERY_ALL_PACKAGES": ["PSL_APPS_ON_DEVICE"],
};
