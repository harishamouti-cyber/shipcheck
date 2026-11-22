/**
 * Known SDKs: how to detect them and what they collect.
 * `collects` uses Apple privacy-label data type names; Phase 6 maps them to Play Data safety types.
 * VERIFY each SDK's own privacy docs before relying on `collects` for a blocker rule.
 */
export type SdkSignature = {
  id: string;
  name: string;
  category: "analytics" | "crash" | "ads" | "attribution" | "messaging" | "payments" | "auth" | "ai" | "ui" | "networking" | "storage" | "other";
  tracking: boolean;
  ios?: { pods?: string[]; spm?: string[]; frameworks?: string[] };
  android?: { gradle?: string[] }; // "group:artifact" prefixes
  npm?: string[];
  pub?: string[];
  collects: string[];
  /** Play Data safety response IDs (PSL_…) the vendor documents as collected by default. Falls back to mapping `collects`. */
  playCollects?: string[];
  /**
   * Set when `collects` / `playCollects` were checked against the vendor's own disclosure page
   * (date checked). Only verified lists can raise a blocker in IOS-PRIV-005 / AND-DS-001.
   */
  verified?: { apple?: string; play?: string };
  playDocs?: string;
  /** Protected iOS resources this SDK requests by itself (ids from ios-resources.ts). */
  impliesResources?: string[];
  privacyDocs?: string;
};

export const SDK_SIGNATURES: SdkSignature[] = [
  {
    id: "firebase-analytics", name: "Firebase Analytics", category: "analytics", tracking: false,
    ios: { pods: ["FirebaseAnalytics", "Firebase/Analytics"], frameworks: ["FirebaseAnalytics"] },
    android: { gradle: ["com.google.firebase:firebase-analytics"] },
    npm: ["@react-native-firebase/analytics"], pub: ["firebase_analytics"],
    // Google Analytics for Firebase ships no privacy manifest; defaults per https://support.google.com/analytics/answer/10285841
    collects: ["DeviceID", "CoarseLocation", "PurchaseHistory", "ProductInteraction"],
    playCollects: ["PSL_DEVICE_ID", "PSL_APPROX_LOCATION", "PSL_PURCHASE_HISTORY", "PSL_USER_INTERACTION"],
    verified: { apple: "2026-11-23", play: "2026-11-23" },
    privacyDocs: "https://support.google.com/analytics/answer/10285841",
    playDocs: "https://support.google.com/analytics/answer/11582702",
  },
  {
    id: "firebase-crashlytics", name: "Firebase Crashlytics", category: "crash", tracking: false,
    ios: { pods: ["FirebaseCrashlytics", "Firebase/Crashlytics"], frameworks: ["FirebaseCrashlytics"] },
    android: { gradle: ["com.google.firebase:firebase-crashlytics"] },
    npm: ["@react-native-firebase/crashlytics"], pub: ["firebase_crashlytics"],
    collects: ["CrashData", "OtherDiagnosticData"],
    playCollects: ["PSL_CRASH_LOGS", "PSL_PERFORMANCE_DIAGNOSTICS", "PSL_DEVICE_ID"],
    verified: { apple: "2026-11-23", play: "2026-11-23" },
    privacyDocs: "https://firebase.google.com/docs/ios/app-store-data-collection",
    playDocs: "https://firebase.google.com/docs/android/play-data-disclosure",
  },
  {
    id: "firebase-messaging", name: "Firebase Cloud Messaging", category: "messaging", tracking: false,
    ios: { pods: ["FirebaseMessaging", "Firebase/Messaging"], frameworks: ["FirebaseMessaging"] },
    android: { gradle: ["com.google.firebase:firebase-messaging"] },
    npm: ["@react-native-firebase/messaging"], pub: ["firebase_messaging"],
    collects: ["DeviceID", "OtherDiagnosticData", "OtherDataTypes"],
    playCollects: ["PSL_DEVICE_ID"],
    verified: { apple: "2026-11-23", play: "2026-11-23" },
    privacyDocs: "https://firebase.google.com/docs/ios/app-store-data-collection",
    playDocs: "https://firebase.google.com/docs/android/play-data-disclosure",
  },
  {
    id: "google-mobile-ads", name: "Google Mobile Ads (AdMob)", category: "ads", tracking: true,
    ios: { pods: ["Google-Mobile-Ads-SDK"], spm: ["swift-package-manager-google-mobile-ads"], frameworks: ["GoogleMobileAds"] },
    android: { gradle: ["com.google.android.gms:play-services-ads"] },
    npm: ["react-native-google-mobile-ads"], pub: ["google_mobile_ads"],
    collects: ["DeviceID", "AdvertisingData", "ProductInteraction", "CoarseLocation", "CrashData", "PerformanceData"],
    playCollects: ["PSL_APPROX_LOCATION", "PSL_USER_INTERACTION", "PSL_PERFORMANCE_DIAGNOSTICS", "PSL_DEVICE_ID"],
    verified: { apple: "2026-11-23", play: "2026-11-23" },
    privacyDocs: "https://developers.google.com/admob/ios/privacy/data-disclosure",
    playDocs: "https://developers.google.com/admob/android/privacy/play-data-disclosure",
  },
  {
    id: "facebook-sdk", name: "Meta (Facebook) SDK", category: "attribution", tracking: true,
    ios: { pods: ["FBSDKCoreKit", "FBSDKLoginKit", "FBSDKShareKit", "FacebookSDK"], spm: ["facebook-ios-sdk"], frameworks: ["FBSDKCoreKit", "FBAEMKit"] },
    android: { gradle: ["com.facebook.android:facebook-android-sdk", "com.facebook.android:facebook-core", "com.facebook.android:facebook-login"] },
    npm: ["react-native-fbsdk-next"], pub: ["flutter_facebook_auth", "facebook_app_events"],
    collects: ["DeviceID", "AdvertisingData", "ProductInteraction", "OtherUsageData"],
  },
  {
    id: "appsflyer", name: "AppsFlyer", category: "attribution", tracking: true,
    ios: { pods: ["AppsFlyerFramework"], spm: ["appsflyerframework", "appsflyer-apple-sdk-spm"], frameworks: ["AppsFlyerLib"] },
    android: { gradle: ["com.appsflyer:af-android-sdk"] },
    npm: ["react-native-appsflyer"], pub: ["appsflyer_sdk"],
    collects: ["DeviceID", "AdvertisingData", "ProductInteraction", "CoarseLocation"],
  },
  {
    id: "adjust", name: "Adjust", category: "attribution", tracking: true,
    ios: { pods: ["Adjust"], spm: ["ios_sdk"], frameworks: ["AdjustSdk", "Adjust"] },
    android: { gradle: ["com.adjust.sdk:adjust-android"] },
    npm: ["react-native-adjust"], pub: ["adjust_sdk"],
    collects: ["DeviceID", "AdvertisingData", "ProductInteraction"],
  },
  {
    id: "branch", name: "Branch", category: "attribution", tracking: true,
    ios: { pods: ["Branch", "BranchSDK"], spm: ["ios-branch-sdk-spm", "ios-branch-deep-linking-attribution"], frameworks: ["BranchSDK", "Branch"] },
    android: { gradle: ["io.branch.sdk.android:library"] },
    npm: ["react-native-branch"], pub: ["flutter_branch_sdk"],
    collects: ["DeviceID", "ProductInteraction", "AdvertisingData"],
  },
  {
    id: "mixpanel", name: "Mixpanel", category: "analytics", tracking: false,
    ios: { pods: ["Mixpanel", "Mixpanel-swift"], spm: ["mixpanel-swift", "mixpanel-iphone"], frameworks: ["Mixpanel"] },
    android: { gradle: ["com.mixpanel.android:mixpanel-android"] },
    npm: ["mixpanel-react-native"], pub: ["mixpanel_flutter"],
    collects: ["DeviceID", "ProductInteraction", "OtherUsageData"],
  },
  {
    id: "amplitude", name: "Amplitude", category: "analytics", tracking: false,
    ios: { pods: ["Amplitude", "AmplitudeSwift"], spm: ["amplitude-ios", "amplitude-swift"], frameworks: ["Amplitude", "AmplitudeSwift"] },
    android: { gradle: ["com.amplitude:android-sdk", "com.amplitude:analytics-android"] },
    npm: ["@amplitude/analytics-react-native"], pub: ["amplitude_flutter"],
    collects: ["DeviceID", "ProductInteraction", "CoarseLocation"],
  },
  {
    id: "segment", name: "Segment", category: "analytics", tracking: false,
    ios: { pods: ["Analytics", "Segment"], spm: ["analytics-swift", "analytics-ios"], frameworks: ["Segment"] },
    android: { gradle: ["com.segment.analytics.android:analytics", "com.segment.analytics.kotlin:android"] },
    npm: ["@segment/analytics-react-native"], pub: ["analytics"],
    collects: ["DeviceID", "ProductInteraction"],
  },
  {
    id: "sentry", name: "Sentry", category: "crash", tracking: false,
    ios: { pods: ["Sentry"], spm: ["sentry-cocoa"], frameworks: ["Sentry"] },
    android: { gradle: ["io.sentry:sentry-android"] },
    npm: ["@sentry/react-native"], pub: ["sentry_flutter"],
    collects: ["CrashData", "PerformanceData", "OtherDiagnosticData"],
  },
  {
    id: "onesignal", name: "OneSignal", category: "messaging", tracking: false,
    ios: { pods: ["OneSignal", "OneSignalXCFramework"], spm: ["onesignal-xcframework", "onesignal-ios-sdk"], frameworks: ["OneSignal", "OneSignalCore"] },
    android: { gradle: ["com.onesignal:OneSignal"] },
    npm: ["react-native-onesignal", "onesignal-expo-plugin"], pub: ["onesignal_flutter"],
    collects: ["DeviceID", "ProductInteraction", "CoarseLocation"],
  },
  {
    id: "revenuecat", name: "RevenueCat", category: "payments", tracking: false,
    ios: { pods: ["RevenueCat"], spm: ["purchases-ios", "purchases-ios-spm"], frameworks: ["RevenueCat"] },
    android: { gradle: ["com.revenuecat.purchases:purchases"] },
    npm: ["react-native-purchases"], pub: ["purchases_flutter"],
    collects: ["PurchaseHistory", "UserID"],
  },
  {
    id: "stripe", name: "Stripe", category: "payments", tracking: false,
    ios: { pods: ["Stripe", "StripePaymentSheet"], spm: ["stripe-ios", "stripe-ios-spm"], frameworks: ["Stripe", "StripeCore"] },
    android: { gradle: ["com.stripe:stripe-android"] },
    npm: ["@stripe/stripe-react-native"], pub: ["flutter_stripe"],
    collects: ["PaymentInfo", "EmailAddress", "PhysicalAddress"],
  },
  {
    id: "google-play-billing", name: "Google Play Billing Library", category: "payments", tracking: false,
    android: { gradle: ["com.android.billingclient:billing"] },
    collects: ["PurchaseHistory"],
  },
  {
    id: "openai", name: "OpenAI client", category: "ai", tracking: false,
    ios: { spm: ["openai", "swiftopenai", "macpaw-openai"], pods: ["OpenAISwift"] },
    android: { gradle: ["com.aallam.openai:openai-client", "com.openai:openai-java"] },
    npm: ["openai"], pub: ["dart_openai", "openai_dart"],
    collects: ["OtherUserContent"],
  },
  {
    id: "anthropic", name: "Anthropic client", category: "ai", tracking: false,
    ios: { spm: ["swiftanthropic", "anthropic-swift-sdk"] },
    android: { gradle: ["com.anthropic:anthropic-java"] },
    npm: ["@anthropic-ai/sdk"], pub: ["anthropic_sdk_dart"],
    collects: ["OtherUserContent"],
  },
  {
    id: "gemini", name: "Google Gemini / Firebase AI", category: "ai", tracking: false,
    ios: { pods: ["FirebaseAI", "FirebaseVertexAI"], spm: ["generative-ai-swift"] },
    android: { gradle: ["com.google.ai.client.generativeai:generativeai", "com.google.firebase:firebase-ai", "com.google.firebase:firebase-vertexai"] },
    npm: ["@google/generative-ai", "@google/genai", "@react-native-firebase/ai"], pub: ["google_generative_ai", "firebase_ai", "firebase_vertexai"],
    collects: ["OtherUserContent"],
  },
  // Flutter / React Native plugins that request protected resources on their own.
  { id: "flutter-image-picker", name: "image_picker (Flutter)", category: "ui", tracking: false, pub: ["image_picker"], collects: [], impliesResources: ["photos", "camera"] },
  { id: "flutter-camera", name: "camera (Flutter)", category: "ui", tracking: false, pub: ["camera"], collects: [], impliesResources: ["camera", "microphone"] },
  { id: "flutter-geolocator", name: "geolocator (Flutter)", category: "other", tracking: false, pub: ["geolocator", "location"], collects: ["PreciseLocation"], impliesResources: ["location"] },
  { id: "rn-vision-camera", name: "react-native-vision-camera", category: "ui", tracking: false, npm: ["react-native-vision-camera"], collects: [], impliesResources: ["camera"] },
  { id: "expo-camera", name: "expo-camera", category: "ui", tracking: false, npm: ["expo-camera"], collects: [], impliesResources: ["camera"] },
  { id: "expo-location", name: "expo-location", category: "other", tracking: false, npm: ["expo-location", "react-native-geolocation-service", "@react-native-community/geolocation"], collects: ["PreciseLocation"], impliesResources: ["location"] },
  { id: "expo-contacts", name: "expo-contacts", category: "other", tracking: false, npm: ["expo-contacts", "react-native-contacts"], collects: ["Contacts"], impliesResources: ["contacts"] },
];

export function findSignatureByPod(name: string) {
  const root = name.split("/")[0]!;
  return SDK_SIGNATURES.find((s) => s.ios?.pods?.some((p) => p === name || p === root));
}
export function findSignatureBySpm(identity: string) {
  const id = identity.toLowerCase();
  return SDK_SIGNATURES.find((s) => s.ios?.spm?.some((p) => p.toLowerCase() === id));
}
export function findSignatureByFramework(name: string) {
  return SDK_SIGNATURES.find((s) => s.ios?.frameworks?.includes(name));
}
export function findSignatureByGradle(coord: string) {
  return SDK_SIGNATURES.find((s) => s.android?.gradle?.some((g) => coord === g || coord.startsWith(g + ":") || coord.startsWith(g + "-")));
}
export function findSignatureByNpm(pkg: string) {
  return SDK_SIGNATURES.find((s) => s.npm?.includes(pkg));
}
export function findSignatureByPub(pkg: string) {
  return SDK_SIGNATURES.find((s) => s.pub?.includes(pkg));
}
