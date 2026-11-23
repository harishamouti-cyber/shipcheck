/**
 * Runtime ("dangerous") Android permissions and the code that uses them. AND-PERM-002 uses this to
 * spot permissions an app declares but never uses. A permission counts as used when:
 *   - Kotlin/Java code calls one of `patterns`, or
 *   - Dart / JS code calls one of `crossPatterns` (Flutter / React Native plugin APIs), or
 *   - a dependency's name matches `depHint` (that library may need it), or
 *   - code requests the permission by name (Manifest.permission.X, "android.permission.X", Permission.x).
 */
export type AndroidPermissionUse = {
  permissions: string[];
  label: string;
  patterns: RegExp[];
  crossPatterns: RegExp[];
  depHint: RegExp;
};

const P = (n: string) => `android.permission.${n}`;

export const ANDROID_PERMISSION_USES: AndroidPermissionUse[] = [
  {
    permissions: [P("CAMERA")],
    label: "camera",
    patterns: [/\bCameraManager\b/, /\bCamera2\w*/, /\bandroidx\.camera\b/, /\bProcessCameraProvider\b/, /\bCameraX\b/, /\bandroid\.hardware\.Camera\b/, /\bCamera\.open\s*\(/, /\bMediaStore\.ACTION_(?:IMAGE|VIDEO)_CAPTURE\b/, /\bBarcodeScanning\b/, /\bCameraView\b/],
    crossPatterns: [/\bCameraController\s*\(/, /\bImageSource\.camera\b/, /\bavailableCameras\s*\(/, /\bMobileScanner\b/, /\buseCameraPermission\b/, /\brequestCameraPermission\w*\s*\(/, /\blaunchCamera(?:Async)?\s*\(/, /<Camera(?:View)?\b/, /\bPermission\.camera\b/],
    depHint: /camera|scanner|barcode|qr|vision|mlkit|zxing|image_?picker|image-?picker|document-?scanner/i,
  },
  {
    permissions: [P("RECORD_AUDIO")],
    label: "microphone",
    patterns: [/\bAudioRecord\b/, /\bMediaRecorder\b/, /\bSpeechRecognizer\b/, /\bRecognizerIntent\b/, /\bsetAudioSource\b/],
    crossPatterns: [/\bAudioRecorder\s*\(/, /\bFlutterSoundRecorder\b/, /\bspeech_to_text\b/, /\bSpeechToText\s*\(/, /\bAudio\.Recording\b/, /\brequestRecordingPermissionsAsync\b/, /\bVoice\.start\s*\(/, /\bPermission\.microphone\b/, /\brecordAsync\s*\(/],
    depHint: /audio|record|voice|speech|microphone|\bmic\b|webrtc|agora|twilio|zoom|livekit|sound|video|call/i,
  },
  {
    permissions: [P("ACCESS_FINE_LOCATION"), P("ACCESS_COARSE_LOCATION"), P("ACCESS_BACKGROUND_LOCATION")],
    label: "location",
    patterns: [/\bLocationManager\b/, /\bFusedLocationProviderClient\b/, /\bLocationServices\b/, /\brequestLocationUpdates\b/, /\bgetLastKnownLocation\b/, /\bGeofencingClient\b/, /\bisMyLocationEnabled\b/, /\bLocationRequest\b/],
    crossPatterns: [/\bGeolocator\s*\.\s*\w+/, /\bLocation\s*\(\s*\)\s*\.\s*\w+/, /\bgetCurrentPositionAsync\b/, /\bwatchPositionAsync\b/, /\brequestForegroundPermissionsAsync\b/, /\bGeolocation\s*\.\s*(?:getCurrentPosition|watchPosition)\b/, /\bnavigator\.geolocation\b/, /\bPermission\.location\w*\b/],
    depHint: /locat|geo|maps?\b|map[-_]|gps|places?\b|mapbox|here-?sdk|tracking/i,
  },
  {
    permissions: [P("READ_CONTACTS"), P("WRITE_CONTACTS")],
    label: "contacts",
    patterns: [/\bContactsContract\b/],
    crossPatterns: [/\bFlutterContacts\b/, /\bContactsService\b/, /\bContacts\s*\.\s*(?:getAll|getContactsAsync|requestPermissionsAsync|addContact)\b/, /\bPermission\.contacts\b/],
    depHint: /contact|address-?book|phone-?book/i,
  },
  {
    permissions: [P("READ_CALENDAR"), P("WRITE_CALENDAR")],
    label: "calendar",
    patterns: [/\bCalendarContract\b/],
    crossPatterns: [/\bDeviceCalendarPlugin\b/, /\bCalendar\s*\.\s*(?:getCalendarsAsync|createEventAsync|requestCalendarPermissionsAsync)\b/, /\bRNCalendarEvents\b/, /\bPermission\.calendar\w*\b/],
    depHint: /calendar|events?-?kit/i,
  },
  {
    permissions: [P("BLUETOOTH_SCAN"), P("BLUETOOTH_CONNECT"), P("BLUETOOTH_ADVERTISE"), P("BLUETOOTH"), P("BLUETOOTH_ADMIN")],
    label: "Bluetooth",
    patterns: [/\bBluetoothAdapter\b/, /\bBluetoothManager\b/, /\bBluetoothLeScanner\b/, /\bBluetoothGatt\b/, /\bBluetoothDevice\b/, /\bCompanionDeviceManager\b/],
    crossPatterns: [/\bFlutterBluePlus\b/, /\bFlutterBlue\b/, /\bBleManager\b/, /\bFlutterReactiveBle\b/, /\bPermission\.bluetooth\w*\b/],
    depHint: /bluetooth|\bble\b|(?:^|[^a-z])ble[-_]|beacon|peripheral|nearby/i,
  },
  {
    permissions: [P("BODY_SENSORS"), P("BODY_SENSORS_BACKGROUND")],
    label: "body sensors",
    patterns: [/\bTYPE_HEART_RATE\b/, /\bHealthServices\b/, /\bandroidx\.health\b/],
    crossPatterns: [/\bPermission\.sensors\w*\b/, /\bHealth\s*\(\s*\)/, /\bHealthFactory\b/],
    depHint: /health|heart|sensor|fitness|wear/i,
  },
  {
    permissions: [P("ACTIVITY_RECOGNITION")],
    label: "physical activity",
    patterns: [/\bActivityRecognition\b/, /\bTYPE_STEP_COUNTER\b/, /\bTYPE_STEP_DETECTOR\b/, /\bandroidx\.health\b/],
    crossPatterns: [/\bPedometer\b/, /\bPermission\.activityRecognition\b/, /\bActivityRecognition\b/],
    depHint: /pedometer|activity-?recognition|step-?count|fitness|health|motion/i,
  },
  {
    permissions: [P("READ_PHONE_STATE"), P("READ_PHONE_NUMBERS"), P("CALL_PHONE"), P("ANSWER_PHONE_CALLS")],
    label: "phone",
    patterns: [/\bTelephonyManager\b/, /\bACTION_CALL\b/, /\bTelecomManager\b/, /\bSubscriptionManager\b/, /\bPhoneStateListener\b/, /\bTelephonyCallback\b/],
    crossPatterns: [/\bPermission\.phone\b/, /\bFlutterPhoneDirectCaller\b/, /\bRNCallKeep\b/],
    depHint: /phone|telephony|\bsim\b|voip|callkeep|call-?log/i,
  },
  {
    permissions: [P("SEND_SMS"), P("READ_SMS"), P("RECEIVE_SMS")],
    label: "SMS",
    patterns: [/\bSmsManager\b/, /\bTelephony\.Sms\b/, /\bSMS_RECEIVED\b/, /\bSmsRetriever\b/],
    crossPatterns: [/\bPermission\.sms\b/, /\bTelephony\.instance\b/],
    depHint: /sms|otp|telephony/i,
  },
  {
    permissions: [P("READ_CALL_LOG"), P("WRITE_CALL_LOG")],
    label: "call log",
    patterns: [/\bCallLog\b/],
    crossPatterns: [/\bCallLog\s*\.\s*(?:get|query)\b/],
    depHint: /call-?log/i,
  },
  {
    permissions: [P("READ_MEDIA_IMAGES"), P("READ_MEDIA_VIDEO"), P("READ_MEDIA_VISUAL_USER_SELECTED"), P("READ_EXTERNAL_STORAGE")],
    label: "photos and videos",
    patterns: [/\bMediaStore\.(?:Images|Video|Files)\b/, /\bACTION_PICK\b/, /\bACTION_GET_CONTENT\b/, /\bEXTERNAL_CONTENT_URI\b/, /\bEnvironment\.getExternalStorage\w*\b/],
    crossPatterns: [/\bPhotoManager\b/, /\bImageSource\.gallery\b/, /\bpickImage\s*\(/, /\bpickMultiImage\s*\(/, /\blaunchImageLibrary(?:Async)?\s*\(/, /\bMediaLibrary\s*\.\s*\w+/, /\bCameraRoll\b/, /\bFilePicker\b/, /\bPermission\.(?:photos|storage|videos)\b/],
    depHint: /photo|image|gallery|media|picker|file|storage|video|camera-?roll/i,
  },
  {
    permissions: [P("READ_MEDIA_AUDIO")],
    label: "audio files",
    patterns: [/\bMediaStore\.Audio\b/],
    crossPatterns: [/\bOnAudioQuery\b/, /\bPermission\.audio\b/, /\bMediaLibrary\s*\.\s*getAssetsAsync\b/],
    depHint: /audio|music|media|player|song/i,
  },
  {
    permissions: [P("NEARBY_WIFI_DEVICES")],
    label: "nearby Wi-Fi devices",
    patterns: [/\bWifiManager\b/, /\bWifiP2pManager\b/, /\bWifiAwareManager\b/],
    crossPatterns: [/\bPermission\.nearbyWifiDevices\b/, /\bWiFiForIoTPlugin\b/, /\bNetworkInfo\s*\(\s*\)\s*\.\s*getWifi\w*/],
    depHint: /wifi|wi-fi|network_info|nearby|p2p|iot/i,
  },
  {
    permissions: [P("POST_NOTIFICATIONS")],
    label: "notifications",
    patterns: [/\bNotificationManager\w*\b/, /\bNotificationCompat\b/, /\bFirebaseMessagingService\b/],
    crossPatterns: [/\bFlutterLocalNotificationsPlugin\b/, /\bFirebaseMessaging\b/, /\bNotifications\s*\.\s*\w+/, /\bnotifee\b/, /\bPushNotification\w*\b/, /\bPermission\.notification\b/, /\bmessaging\s*\(\s*\)\s*\.\s*requestPermission\b/],
    depHint: /notif|messaging|push|onesignal|fcm|firebase-messaging|firebase_messaging|braze|airship|clevertap|alarm|reminder/i,
  },
];

export const ANDROID_PERMISSION_USE_BY_NAME = new Map<string, AndroidPermissionUse>(
  ANDROID_PERMISSION_USES.flatMap((u) => u.permissions.map((p) => [p, u] as const)),
);

/** Code that asks for the permission by name counts as using it. */
export function requestsByName(text: string, permission: string): RegExpMatchArray | null {
  const short = permission.replace("android.permission.", "");
  return text.match(new RegExp(`Manifest\\.permission\\.${short}\\b|["']android\\.permission\\.${short}["']|PermissionsAndroid\\.PERMISSIONS\\.${short}\\b|PERMISSIONS\\.ANDROID\\.${short}\\b`));
}
