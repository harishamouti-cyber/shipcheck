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
  },
  {
    id: "location",
    label: "Location (when in use)",
    keys: ["NSLocationWhenInUseUsageDescription"],
    patterns: [/\brequestWhenInUseAuthorization\b/, /\bCLLocationButton\b/],
    binarySymbols: ["requestWhenInUseAuthorization"],
  },
  {
    id: "location-always",
    label: "Location (always)",
    keys: ["NSLocationAlwaysAndWhenInUseUsageDescription"],
    patterns: [/\brequestAlwaysAuthorization\b/],
    binarySymbols: ["requestAlwaysAuthorization"],
    note: "Apps that request Always authorization must also include NSLocationWhenInUseUsageDescription.",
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
  },
  {
    id: "health",
    label: "HealthKit",
    keys: ["NSHealthShareUsageDescription", "NSHealthUpdateUsageDescription"],
    patterns: [/\brequestAuthorization\s*\(\s*toShare:/, /requestAuthorizationToShareTypes:/],
    binarySymbols: ["requestAuthorizationToShareTypes:readTypes:completion:"],
    note: "Reading health data needs NSHealthShareUsageDescription; writing needs NSHealthUpdateUsageDescription.",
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
  },
  {
    id: "media-library",
    label: "Apple Music / media library",
    keys: ["NSAppleMusicUsageDescription"],
    patterns: [/\bMPMediaLibrary\s*\.\s*requestAuthorization\b/, /\bMPMediaQuery\b/],
    binarySymbols: ["MPMediaQuery"],
  },
  {
    id: "nfc",
    label: "NFC",
    keys: ["NFCReaderUsageDescription"],
    patterns: [/\bNFCNDEFReaderSession\b/, /\bNFCTagReaderSession\b/],
    binarySymbols: ["NFCNDEFReaderSession", "NFCTagReaderSession"],
  },
];

export const ALL_USAGE_KEYS = new Set(IOS_PROTECTED_RESOURCES.flatMap((r) => r.keys).concat(["NSLocationAlwaysUsageDescription"]));
