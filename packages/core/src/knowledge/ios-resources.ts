/**
 * Protected resources on iOS and the Info.plist purpose strings they need.
 * Missing purpose strings are caught by Apple's upload validation (ITMS-90683)
 * and crash the app at runtime when access is requested.
 *
 * `patterns` match app source (Swift / Obj-C). They target the *authorization
 * request* or the class that triggers the system prompt, not general framework use,
 * so that we only fire when the app really asks for access.
 *
 * `binarySymbols` are strings that appear in a compiled Mach-O binary that uses the API.
 */
export type ProtectedResource = {
  id: string;
  label: string;
  /** Any one of these keys satisfies the requirement. */
  keys: string[];
  patterns: RegExp[];
  binarySymbols: string[];
  /** Only applies to iOS 14+/17+ style split keys etc. Free text shown in fix. */
  note?: string;
  /** Platforms where this resource and key exist. Default: both iOS and macOS. */
  platforms?: ("ios" | "macos")[];
  /** macOS uses a different key (e.g. NSLocationUsageDescription for location). */
  macKeys?: string[];
  /** Missing key is a warning, not a blocker (the call fails quietly instead of crashing). */
  missingIsWarning?: boolean;
};

export const IOS_PROTECTED_RESOURCES: ProtectedResource[] = [
  {
    id: "camera",
    label: "Camera",
    keys: ["NSCameraUsageDescription"],
    patterns: [
      /\bAVCaptureDevice\s*\.\s*requestAccess\s*\(\s*for:\s*\.video/,
      /\bAVCaptureDevice\s+requestAccessForMediaType:\s*AVMediaTypeVideo/,
      /\bAVCaptureDeviceInput\b/,
      /sourceType\s*=\s*\.camera\b/,
      /\bUIImagePickerControllerSourceTypeCamera\b/,
      /\bDataScannerViewController\b/,
    ],
    binarySymbols: ["AVCaptureDeviceInput", "DataScannerViewController"],
  },
  {
    id: "microphone",
    label: "Microphone",
    keys: ["NSMicrophoneUsageDescription"],
    patterns: [
      /\bAVAudioRecorder\b/,
      /\brequestRecordPermission\b/,
      /\bAVAudioApplication\s*\.\s*requestRecordPermission\b/,
      /\bAVCaptureDevice\s*\.\s*requestAccess\s*\(\s*for:\s*\.audio/,
      /\binputNode\b.*\binstallTap\b/,
    ],
    binarySymbols: ["AVAudioRecorder", "requestRecordPermission"],
  },
  {
    id: "photos",
    label: "Photo library (read)",
    keys: ["NSPhotoLibraryUsageDescription"],
    patterns: [
      /\bPHPhotoLibrary\s*\.\s*requestAuthorization\b(?!\s*\(\s*for:\s*\.addOnly)/,
      /\bPHPhotoLibrary\s+requestAuthorization/,
      /\bPHAsset\s*\.\s*fetchAssets\b/,
      /\bPHAsset\s+fetchAssetsWith/,
    ],
    binarySymbols: ["fetchAssetsWithOptions:", "fetchAssetsWithMediaType:options:"],
    note: "PHPickerViewController / PhotosPicker need no permission. Prefer them if you only let users pick photos.",
  },
  {
    id: "photos-add",
    label: "Photo library (add only)",
    keys: ["NSPhotoLibraryAddUsageDescription", "NSPhotoLibraryUsageDescription"],
    patterns: [/\bPHPhotoLibrary\s*\.\s*requestAuthorization\s*\(\s*for:\s*\.addOnly/, /\bPHAccessLevelAddOnly\b/, /\bUIImageWriteToSavedPhotosAlbum\b/, /\bUISaveVideoAtPathToSavedPhotosAlbum\b/, /\bPHAssetChangeRequest\b/],
    binarySymbols: ["UIImageWriteToSavedPhotosAlbum", "PHAssetChangeRequest"],
    macKeys: ["NSPhotoLibraryAddUsageDescription", "NSPhotoLibraryUsageDescription"],
  },
  {
    id: "location",
    label: "Location (when in use)",
    keys: ["NSLocationWhenInUseUsageDescription"],
    patterns: [/\brequestWhenInUseAuthorization\b/, /\bCLLocationButton\b/],
    binarySymbols: ["requestWhenInUseAuthorization"],
    macKeys: ["NSLocationUsageDescription"],
  },
  {
    id: "location-always",
    label: "Location (always)",
    keys: ["NSLocationAlwaysAndWhenInUseUsageDescription"],
    patterns: [/\brequestAlwaysAuthorization\b/],
    binarySymbols: ["requestAlwaysAuthorization"],
    note: "Apps that request Always authorization must also include NSLocationWhenInUseUsageDescription.",
    macKeys: ["NSLocationUsageDescription"],
  },
  {
    id: "contacts",
    label: "Contacts",
    keys: ["NSContactsUsageDescription"],
    patterns: [/\bCNContactStore\s*\(\s*\)/, /\[\s*CNContactStore\s+alloc\s*\]/, /\bCNContactStore\s*\.\s*requestAccess/, /\brequestAccess\s*\(\s*for:\s*\.contacts/],
    binarySymbols: ["CNContactStore"],
    note: "CNContactPickerViewController needs no permission.",
  },
  {
    id: "calendars",
    label: "Calendars",
    keys: ["NSCalendarsFullAccessUsageDescription", "NSCalendarsWriteOnlyAccessUsageDescription", "NSCalendarsUsageDescription"],
    patterns: [/\brequestFullAccessToEvents\b/, /\brequestWriteOnlyAccessToEvents\b/, /\brequestAccess\s*\(\s*to:\s*\.event\b/, /requestAccessToEntityType:\s*EKEntityTypeEvent/],
    binarySymbols: ["requestFullAccessToEventsWithCompletion:", "requestWriteOnlyAccessToEventsWithCompletion:"],
  },
  {
    id: "reminders",
    label: "Reminders",
    keys: ["NSRemindersFullAccessUsageDescription", "NSRemindersUsageDescription"],
    patterns: [/\brequestFullAccessToReminders\b/, /\brequestAccess\s*\(\s*to:\s*\.reminder\b/, /requestAccessToEntityType:\s*EKEntityTypeReminder/],
    binarySymbols: ["requestFullAccessToRemindersWithCompletion:"],
  },
  {
    id: "bluetooth",
    label: "Bluetooth",
    keys: ["NSBluetoothAlwaysUsageDescription"],
    patterns: [/\bCBCentralManager\s*\(/, /\bCBPeripheralManager\s*\(/, /\[\s*CBCentralManager\s+alloc\s*\]/, /\[\s*CBPeripheralManager\s+alloc\s*\]/],
    binarySymbols: ["CBCentralManager", "CBPeripheralManager"],
  },
  {
    id: "motion",
    label: "Motion & fitness",
    keys: ["NSMotionUsageDescription"],
    patterns: [/\bCMMotionActivityManager\b/, /\bCMPedometer\b/],
    binarySymbols: ["CMMotionActivityManager", "CMPedometer"],
    platforms: ["ios"],
  },
  {
    id: "health",
    label: "HealthKit",
    keys: ["NSHealthShareUsageDescription", "NSHealthUpdateUsageDescription"],
    patterns: [/\brequestAuthorization\s*\(\s*toShare:/, /requestAuthorizationToShareTypes:/],
    binarySymbols: ["requestAuthorizationToShareTypes:readTypes:completion:"],
    note: "Reading health data needs NSHealthShareUsageDescription; writing needs NSHealthUpdateUsageDescription.",
    platforms: ["ios"],
  },
  {
    id: "speech",
    label: "Speech recognition",
    keys: ["NSSpeechRecognitionUsageDescription"],
    patterns: [/\bSFSpeechRecognizer\s*\.\s*requestAuthorization\b/, /\[\s*SFSpeechRecognizer\s+requestAuthorization/],
    binarySymbols: ["SFSpeechRecognizer"],
  },
  {
    id: "faceid",
    label: "Face ID",
    keys: ["NSFaceIDUsageDescription"],
    patterns: [/\.deviceOwnerAuthenticationWithBiometrics\b/, /\bLAPolicyDeviceOwnerAuthenticationWithBiometrics\b/],
    binarySymbols: ["evaluatePolicy:localizedReason:reply:"],
    platforms: ["ios"],
  },
  {
    id: "tracking",
    label: "App Tracking Transparency",
    keys: ["NSUserTrackingUsageDescription"],
    patterns: [/\bATTrackingManager\s*\.\s*requestTrackingAuthorization\b/, /\[\s*ATTrackingManager\s+requestTrackingAuthorization/],
    binarySymbols: ["requestTrackingAuthorizationWithCompletionHandler:"],
  },
  {
    id: "homekit",
    label: "HomeKit",
    keys: ["NSHomeKitUsageDescription"],
    patterns: [/\bHMHomeManager\s*\(/, /\[\s*HMHomeManager\s+alloc\s*\]/],
    binarySymbols: ["HMHomeManager"],
    platforms: ["ios"],
  },
  {
    id: "media-library",
    label: "Apple Music / media library",
    keys: ["NSAppleMusicUsageDescription"],
    patterns: [/\bMPMediaLibrary\s*\.\s*requestAuthorization\b/, /\bMPMediaQuery\b/],
    binarySymbols: ["MPMediaQuery"],
    platforms: ["ios"],
  },
  {
    id: "nfc",
    label: "NFC",
    keys: ["NFCReaderUsageDescription"],
    patterns: [/\bNFCNDEFReaderSession\b/, /\bNFCTagReaderSession\b/],
    binarySymbols: ["NFCNDEFReaderSession", "NFCTagReaderSession"],
    platforms: ["ios"],
  },
];

IOS_PROTECTED_RESOURCES.push({
  id: "apple-events",
  label: "Apple events (controlling other apps)",
  keys: ["NSAppleEventsUsageDescription"],
  patterns: [/\bNSAppleScript\s*\(/, /\[\s*NSAppleScript\s+alloc\s*\]/, /\bSBApplication\s*\(/, /\bAESendMessage\s*\(/],
  binarySymbols: ["NSAppleScript", "SBApplication", "_AESendMessage"],
  platforms: ["macos"],
  missingIsWarning: true,
  note: "Without it, macOS 10.14+ refuses the Apple events and the automation silently fails.",
});

/** The resources that exist on a platform, with that platform's purpose-string keys. */
export function protectedResourcesFor(platform: string): ProtectedResource[] {
  const p = platform === "macos" ? "macos" : "ios";
  return IOS_PROTECTED_RESOURCES.filter((r) => !r.platforms || r.platforms.includes(p)).map((r) => (p === "macos" && r.macKeys ? { ...r, keys: r.macKeys } : r));
}

export const ALL_USAGE_KEYS = new Set(IOS_PROTECTED_RESOURCES.flatMap((r) => r.keys).concat(["NSLocationAlwaysUsageDescription"]));

/**
 * Where else a resource can be requested from: Dart / JS plugin calls (Flutter, React Native, Expo)
 * and dependency names that suggest a library asks for it. Used by IOS-PERM-003 so a purpose
 * string isn't called unused when a plugin or SDK is the one asking.
 */
export const IOS_RESOURCE_HINTS: Record<string, { crossPatterns: RegExp[]; depHint: RegExp }> = {
  camera: { crossPatterns: [/\bCameraController\s*\(/, /\bImageSource\.camera\b/, /\bavailableCameras\s*\(/, /\bMobileScanner\b/, /\brequestCameraPermission\w*\s*\(/, /\blaunchCamera(?:Async)?\s*\(/, /<Camera(?:View)?\b/, /\bPermission\.camera\b/, /\bPERMISSIONS\.IOS\.CAMERA\b/, /\buseCameraPermission\b/], depHint: /camera|scanner|barcode|qr|vision|mlkit|zxing|image_?picker|image-?picker|document-?scanner|avfoundation/i },
  microphone: { crossPatterns: [/\bAudioRecorder\s*\(/, /\bFlutterSoundRecorder\b/, /\bSpeechToText\s*\(/, /\bAudio\.Recording\b/, /\brequestRecordingPermissionsAsync\b/, /\bVoice\.start\s*\(/, /\bPermission\.microphone\b/, /\bPERMISSIONS\.IOS\.MICROPHONE\b/, /\brecordAsync\s*\(/], depHint: /audio|record|voice|speech|microphone|\bmic\b|webrtc|agora|twilio|zoom|livekit|sound|video|call/i },
  photos: { crossPatterns: [/\bPhotoManager\b/, /\bMediaLibrary\s*\.\s*\w+/, /\bCameraRoll\b/, /\bPermission\.photos\b/, /\bPERMISSIONS\.IOS\.PHOTO_LIBRARY\b/, /\bImageSource\.gallery\b/, /\blaunchImageLibrary(?:Async)?\s*\(/], depHint: /photo|image|gallery|media|picker|camera-?roll/i },
  "photos-add": { crossPatterns: [/\bGallerySaver\b/, /\bImageGallerySaver\b/, /\bsaveToLibraryAsync\b/, /\bCameraRoll\s*\.\s*save\b/, /\bPermission\.photosAddOnly\b/, /\bPERMISSIONS\.IOS\.PHOTO_LIBRARY_ADD_ONLY\b/], depHint: /photo|image|gallery|media|saver|camera-?roll/i },
  location: { crossPatterns: [/\bGeolocator\s*\.\s*\w+/, /\bgetCurrentPositionAsync\b/, /\bwatchPositionAsync\b/, /\brequestForegroundPermissionsAsync\b/, /\bGeolocation\s*\.\s*(?:getCurrentPosition|watchPosition|requestAuthorization)\b/, /\bnavigator\.geolocation\b/, /\bPermission\.location\w*\b/, /\bPERMISSIONS\.IOS\.LOCATION\w*\b/, /\bLocation\s*\(\s*\)\s*\.\s*\w+/], depHint: /locat|geo|maps?\b|map[-_]|gps|places?\b|mapbox|tracking/i },
  "location-always": { crossPatterns: [/\brequestBackgroundPermissionsAsync\b/, /\bPermission\.locationAlways\b/, /\bPERMISSIONS\.IOS\.LOCATION_ALWAYS\b/, /\bstartLocationUpdatesAsync\b/, /\bLocationPermission\.always\b/], depHint: /locat|geo|gps|background-?geo|tracking/i },
  contacts: { crossPatterns: [/\bFlutterContacts\b/, /\bContactsService\b/, /\bContacts\s*\.\s*(?:getAll|getContactsAsync|requestPermissionsAsync|addContact)\b/, /\bPermission\.contacts\b/, /\bPERMISSIONS\.IOS\.CONTACTS\b/], depHint: /contact|address-?book|phone-?book/i },
  calendars: { crossPatterns: [/\bDeviceCalendarPlugin\b/, /\bCalendar\s*\.\s*(?:getCalendarsAsync|createEventAsync|requestCalendarPermissionsAsync)\b/, /\bRNCalendarEvents\b/, /\bPermission\.calendar\w*\b/, /\bPERMISSIONS\.IOS\.CALENDARS\w*\b/], depHint: /calendar|events?-?kit/i },
  reminders: { crossPatterns: [/\brequestRemindersPermissionsAsync\b/, /\bPermission\.reminders\b/, /\bPERMISSIONS\.IOS\.REMINDERS\b/], depHint: /remind|calendar/i },
  bluetooth: { crossPatterns: [/\bFlutterBluePlus\b/, /\bFlutterBlue\b/, /\bBleManager\b/, /\bFlutterReactiveBle\b/, /\bPermission\.bluetooth\w*\b/, /\bPERMISSIONS\.IOS\.BLUETOOTH\b/], depHint: /bluetooth|\bble\b|(?:^|[^a-z])ble[-_]|beacon|peripheral|nearby/i },
  motion: { crossPatterns: [/\bPedometer\b/, /\bPermission\.sensors\b/, /\bPERMISSIONS\.IOS\.MOTION\b/, /\bDeviceMotion\b/], depHint: /pedometer|motion|activity-?recognition|step-?count|fitness|health|sensor/i },
  health: { crossPatterns: [/\bHealth\s*\(\s*\)/, /\bHealthFactory\b/, /\bAppleHealthKit\b/, /\binitHealthKit\b/], depHint: /health|fitness/i },
  speech: { crossPatterns: [/\bSpeechToText\s*\(/, /\bVoice\.start\s*\(/, /\bPermission\.speech\b/, /\bPERMISSIONS\.IOS\.SPEECH_RECOGNITION\b/, /\bExpoSpeechRecognition\w*\b/], depHint: /speech|voice|dictation/i },
  faceid: { crossPatterns: [/\bLocalAuthentication\s*\(\s*\)/, /\bauthenticateAsync\b/, /\bReactNativeBiometrics\b/, /\bTouchID\b/, /\bPERMISSIONS\.IOS\.FACE_ID\b/, /\bbiometric\w*/i], depHint: /biometric|local.?auth|face.?id|touch.?id|keychain|passcode|secure-?store/i },
  tracking: { crossPatterns: [/\bAppTrackingTransparency\s*\.\s*requestTrackingAuthorization\b/, /\brequestTrackingPermissionsAsync\b/, /\brequestTrackingPermission\b/, /\bPermission\.appTrackingTransparency\b/, /\bPERMISSIONS\.IOS\.APP_TRACKING_TRANSPARENCY\b/], depHint: /tracking|transparency|\batt\b|idfa|ads|admob|adjust|appsflyer|branch|facebook|fbsdk|singular|kochava|applovin|ironsource|unity-?ads|tiktok/i },
  homekit: { crossPatterns: [], depHint: /homekit|home-?kit/i },
  "media-library": { crossPatterns: [/\bOnAudioQuery\b/, /\bPermission\.mediaLibrary\b/, /\bPERMISSIONS\.IOS\.MEDIA_LIBRARY\b/], depHint: /music|media|audio|player|song|itunes/i },
  "apple-events": { crossPatterns: [], depHint: /applescript|scripting-?bridge|automation/i },
  nfc: { crossPatterns: [/\bNfcManager\b/, /\bFlutterNfcKit\b/], depHint: /nfc/i },
};
