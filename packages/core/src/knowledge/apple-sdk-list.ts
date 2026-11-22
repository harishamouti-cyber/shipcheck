/**
 * Apple's "SDKs that require a privacy manifest and signature".
 * Any version, and any SDK that repackages one of these, is covered.
 * Source: https://developer.apple.com/support/third-party-SDK-requirements
 * Last verified: 2026-11-22 (103 entries)
 */
export const APPLE_LISTED_SDKS: readonly string[] = [
  "Abseil", "AFNetworking", "Alamofire", "AppAuth", "BoringSSL", "openssl_grpc", "Capacitor", "Charts",
  "connectivity_plus", "Cordova", "device_info_plus", "DKImagePickerController", "DKPhotoGallery",
  "FBAEMKit", "FBLPromises", "FBSDKCoreKit", "FBSDKCoreKit_Basics", "FBSDKLoginKit", "FBSDKShareKit",
  "file_picker", "FirebaseABTesting", "FirebaseAuth", "FirebaseCore", "FirebaseCoreDiagnostics",
  "FirebaseCoreExtension", "FirebaseCoreInternal", "FirebaseCrashlytics", "FirebaseDynamicLinks",
  "FirebaseFirestore", "FirebaseInstallations", "FirebaseMessaging", "FirebaseRemoteConfig", "Flutter",
  "flutter_inappwebview", "flutter_local_notifications", "fluttertoast", "FMDB", "geolocator_apple",
  "GoogleDataTransport", "GoogleSignIn", "GoogleToolboxForMac", "GoogleUtilities", "grpcpp", "GTMAppAuth",
  "GTMSessionFetcher", "hermes", "image_picker_ios", "IQKeyboardManager", "IQKeyboardManagerSwift",
  "Kingfisher", "leveldb", "Lottie", "MBProgressHUD", "nanopb", "OneSignal", "OneSignalCore",
  "OneSignalExtension", "OneSignalOutcomes", "OpenSSL", "OrderedSet", "package_info", "package_info_plus",
  "path_provider", "path_provider_ios", "Promises", "Protobuf", "Reachability", "RealmSwift", "RxCocoa",
  "RxRelay", "RxSwift", "SDWebImage", "share_plus", "shared_preferences_ios", "SnapKit", "sqflite",
  "Starscream", "SVProgressHUD", "SwiftyGif", "SwiftyJSON", "Toast", "UnityFramework", "url_launcher",
  "url_launcher_ios", "video_player_avfoundation", "wakelock", "webview_flutter_wkwebview",
];

const LOWER = new Map(APPLE_LISTED_SDKS.map((n) => [n.toLowerCase(), n]));

/** Aliases: dependency names that are (or contain) a listed SDK. */
const ALIASES: Record<string, string[]> = {
  "firebase-ios-sdk": ["FirebaseCore", "FirebaseCoreInternal", "FirebaseInstallations"],
  "facebook-ios-sdk": ["FBSDKCoreKit", "FBSDKCoreKit_Basics", "FBAEMKit"],
  "lottie-ios": ["Lottie"],
  "lottie-spm": ["Lottie"],
  "googlesignin-ios": ["GoogleSignIn"],
  "promises": ["Promises", "FBLPromises"],
  "swift-protobuf": ["Protobuf"],
  "grpc-binary": ["grpcpp"],
  "abseil-cpp-binary": ["Abseil"],
  "realm-swift": ["RealmSwift"],
  "onesignal-ios-sdk": ["OneSignal"],
  "onesignal-xcframework": ["OneSignal"],
  "iqkeyboardmanager": ["IQKeyboardManagerSwift"],
  "gtm-session-fetcher": ["GTMSessionFetcher"],
  "gtmappauth": ["GTMAppAuth"],
  "google-utilities": ["GoogleUtilities"],
  "googledatatransport": ["GoogleDataTransport"],
  "leveldb": ["leveldb"],
  "nanopb": ["nanopb"],
  "reachability.swift": ["Reachability"],
  "dgcharts": ["Charts"],
  "react-native": ["hermes"],
};

/**
 * Return the Apple-listed SDK names a dependency name maps to.
 * Pod subspecs like "Firebase/Core" or "GoogleUtilities/Environment" map to their root.
 */
export function appleListedNamesFor(depName: string): string[] {
  const root = depName.split("/")[0]!.trim();
  const lower = root.toLowerCase();
  const hit = LOWER.get(lower);
  if (hit) return [hit];
  return ALIASES[lower] ?? [];
}
