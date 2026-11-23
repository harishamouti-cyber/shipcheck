/**
 * Text patterns for behaviour that the account, login and AI rules look for. They run over app
 * code in any of the supported languages (Swift, Obj-C, Kotlin, Java, Dart, JS/TS), UI string
 * files, and the readable text inside built binaries (DEX string pool, JS bundle, Dart AOT
 * snapshot). Everything here is a heuristic, so rules built on it report confidence "likely".
 */

export type SignalPattern = { id: string; name: string; re: RegExp };

/** Code or UI that creates an account. */
export const ACCOUNT_CREATION: SignalPattern[] = [
  { id: "firebase-auth", name: "Firebase Auth sign-up", re: /\bcreateUser(?:WithEmail(?:AndPassword)?|\s*\(\s*withEmail)\b/ },
  { id: "supabase-auth", name: "Supabase sign-up", re: /\bauth\s*\.\s*signUp\s*\(/ },
  { id: "amplify-auth", name: "Amplify sign-up", re: /\b(?:Amplify\s*\.\s*)?Auth\s*\.\s*signUp\s*\(/ },
  { id: "signup-endpoint", name: "sign-up API call", re: /(?:^|["'`])[^"'`\s]*\/(?:api\/)?(?:auth\/)?(?:sign-?up|register|accounts?\/create)(?:$|["'`?])/im },
  { id: "signup-ui", name: "\"Create account\" / \"Sign up\" UI", re: /(?:^|["'>`])\s*(?:Create (?:an |your |new )?account|Sign up(?: (?:with|for) [\w ]{1,20})?|Register (?:now|an account|for an account))\s*[.!]?\s*(?:$|["'<`])/im },
];

/** Code or UI that deletes the account (not just signing out). */
export const ACCOUNT_DELETION: SignalPattern[] = [
  { id: "delete-user-call", name: "deletes the signed-in user", re: /\b(?:currentUser|user|auth\.currentUser)\s*[?!]?\s*\.\s*delete\s*\(/ },
  { id: "delete-account-fn", name: "account deletion function", re: /\b(?:delete|remove|close)_?(?:My)?(?:User)?Account\w*\s*\(|\bdeleteUser\s*\(/i },
  { id: "delete-account-endpoint", name: "account deletion API call", re: /(?:^|["'`])[^"'`\s]*\/(?:account|accounts|users?|me)\/(?:delete|remove|close)\b|(?:^|["'`])[^"'`\s]*\/delete-?account/im },
  { id: "delete-account-ui", name: "\"Delete account\" UI", re: /\b(?:Delete|Remove|Close|Erase) (?:my |your |the )?account\b/i },
  { id: "siwa-revoke", name: "Sign in with Apple token revocation", re: /appleid\.apple\.com\/auth\/revoke|\brevokeToken\b|\brevokeAccessToken\b/ },
];

/** Third-party / social login services named in guideline 4.8. Matched on code; deps are in THIRD_PARTY_LOGIN_DEPS. */
export const THIRD_PARTY_LOGIN: SignalPattern[] = [
  { id: "google", name: "Google Sign-In", re: /\bGIDSignIn\b|\bGoogleSignIn\s*\(|\bGoogleAuthProvider\b|\bGoogleSignin\s*\.\s*signIn\b|\bGoogleSignInClient\b/ },
  { id: "facebook", name: "Facebook Login", re: /\bFBSDKLoginManager\b|\bFBLoginButton\b|\bFacebookAuthProvider\b|\bLoginManager\s*\.\s*(?:logInWithPermissions|getInstance\s*\(\s*\)\s*\.\s*logIn)|\bFacebookAuth\s*\.\s*instance\s*\.\s*login\b/ },
  { id: "x", name: "Log in with X / Twitter", re: /\bTwitterAuthProvider\b|\bTWTRTwitter\b/ },
  { id: "linkedin", name: "Sign In with LinkedIn", re: /linkedin\.com\/oauth\/v2\/authorization/ },
  { id: "amazon", name: "Login with Amazon", re: /\bAMZNAuthorizeRequest\b|\bAMZNAuthorizationManager\b/ },
  { id: "wechat", name: "WeChat Login", re: /\bSendAuthReq\b|\bSendAuth\.Req\b/ },
];

/** Dependency names (pod / SPM / npm / pub / gradle) that add a social login. */
export const THIRD_PARTY_LOGIN_DEPS: { id: string; name: string; deps: RegExp }[] = [
  { id: "google", name: "Google Sign-In", deps: /^(GoogleSignIn|googlesignin-ios|GoogleSignInSwiftSupport|@react-native-google-signin\/google-signin|react-native-google-signin|google_sign_in|com\.google\.android\.gms:play-services-auth)$/ },
  { id: "facebook", name: "Facebook Login", deps: /^(FBSDKLoginKit|FacebookLogin|flutter_facebook_auth|flutter_login_facebook|com\.facebook\.android:facebook-login)$/ },
  { id: "amazon", name: "Login with Amazon", deps: /^(LoginWithAmazon)$/ },
  { id: "wechat", name: "WeChat Login", deps: /^(WechatOpenSDK|fluwx|react-native-wechat-lib)$/ },
];

/** Sign in with Apple: the login option Apple accepts as having 4.8's privacy features. */
export const PRIVACY_LOGIN: SignalPattern[] = [
  { id: "siwa", name: "Sign in with Apple", re: /\bASAuthorizationAppleIDProvider\b|\bSignInWithAppleButton\b|\bAppleAuthProvider\b|providerID:\s*"apple\.com"|\bOAuthProvider\s*\(\s*["']apple\.com["']|\bAppleAuthentication\s*\.\s*signInAsync\b|\bappleAuth\s*\.\s*performRequest\b|\bSignInWithApple\s*\.\s*getAppleIDCredential\b/ },
];
export const PRIVACY_LOGIN_DEPS = /^(sign_in_with_apple|the_apple_sign_in|expo-apple-authentication|@invertase\/react-native-apple-authentication|react-native-apple-authentication)$/;

/** Hosted AI APIs called directly from the app. On-device models (Core ML, Foundation Models, ML Kit) are not third-party AI. */
export const AI_ENDPOINTS: SignalPattern[] = [
  { id: "openai", name: "OpenAI API", re: /\bapi\.openai\.com\b|\.openai\.azure\.com\b/ },
  { id: "anthropic", name: "Anthropic API", re: /\bapi\.anthropic\.com\b/ },
  { id: "gemini", name: "Google Gemini API", re: /\bgenerativelanguage\.googleapis\.com\b|\baiplatform\.googleapis\.com\b/ },
  { id: "mistral", name: "Mistral API", re: /\bapi\.mistral\.ai\b/ },
  { id: "groq", name: "Groq API", re: /\bapi\.groq\.com\b/ },
  { id: "deepseek", name: "DeepSeek API", re: /\bapi\.deepseek\.com\b/ },
  { id: "xai", name: "xAI API", re: /\bapi\.x\.ai\b/ },
  { id: "openrouter", name: "OpenRouter API", re: /\bopenrouter\.ai\/api\b/ },
  { id: "perplexity", name: "Perplexity API", re: /\bapi\.perplexity\.ai\b/ },
  { id: "cohere", name: "Cohere API", re: /\bapi\.cohere\.(?:ai|com)\b/ },
  { id: "together", name: "Together AI API", re: /\bapi\.together\.(?:xyz|ai)\b/ },
];

const AI_WORD = String.raw`(?:\bAI\b|\bA\.I\.|OpenAI|ChatGPT|\bGPT\b|Anthropic|\bClaude\b|Gemini|artificial intelligence|language model|\bLLM\b|third[- ]party (?:AI|service|provider))`;
const CONSENT_WORD = String.raw`(?:consent|agree|opt[- ]?in|permission|allow|share[sd]?|sent to|send(?:s|ing)? (?:your|the|this)|processed by|shared with)`;

/** UI text that tells users their data goes to an AI provider and asks first. */
export const AI_CONSENT: SignalPattern[] = [
  { id: "ai-consent", name: "AI data-sharing consent text", re: new RegExp(`${CONSENT_WORD}[^\\n"]{0,120}${AI_WORD}|${AI_WORD}[^\\n"]{0,120}${CONSENT_WORD}`, "i") },
];

/** UI for reporting or flagging generated content, Play's AI-Generated Content policy. */
export const AI_REPORTING: SignalPattern[] = [
  { id: "report-content", name: "report / flag content UI", re: /\b(?:report|flag)(?:ing|ed)?\s+(?:this\s+|a\s+|an\s+)?(?:content|response|message|answer|output|image|reply|result|generation|chat|conversation|problem with (?:this|the) (?:response|answer|image))\b/i },
  { id: "report-offensive", name: "report offensive content UI", re: /\b(?:report|flag)\b[^\n"]{0,40}\b(?:inappropriate|offensive|harmful|abusive)\b|\b(?:inappropriate|offensive|harmful)\s+(?:content|response|output)\b/i },
  { id: "report-fn", name: "content reporting function", re: /\b(?:report|flag)(?:Content|Response|Message|Output|Generation|Image|Answer)\s*\(/ },
];

// ---------------------------------------------------------------- Phase 10 signals (checked 2026-11-23)

/** Sign-in screens: a password field, or a sign-in call. Apple 2.1 asks for a demo account when an app has a login. */
export const SIGN_IN: SignalPattern[] = [
  { id: "password-field", name: "password field", re: /\bSecureField\s*\(|\bisSecureTextEntry\s*=\s*(?:true|YES)\b|\.textContentType\s*\(\s*\.password\b|\bobscureText\s*:\s*true\b|\bsecureTextEntry(?:=\{true\}|\b(?!\s*=\s*\{?false))|android:inputType="textPassword"|\bPasswordVisualTransformation\s*\(/ },
  { id: "sign-in-call", name: "sign-in call", re: /\bsignIn(?:WithEmail)?(?:AndPassword)?\s*\(\s*(?:withEmail|email)|\bauth\s*\.\s*signInWithPassword\s*\(|\bsignInWithEmailAndPassword\s*\(|\bAuth\s*\.\s*signIn\s*\(/ },
];

/** In-app purchases (StoreKit, RevenueCat, Flutter / RN IAP plugins). */
export const PURCHASES: SignalPattern[] = [
  { id: "storekit2", name: "StoreKit purchase", re: /\bProduct\s*\.\s*products\s*\(\s*for:|\bproduct\s*\.\s*purchase\s*\(|\bSubscriptionStoreView\b|\bProductView\s*\(\s*id:/ },
  { id: "storekit1", name: "StoreKit 1 purchase", re: /\bSKPaymentQueue\b|\bSKProductsRequest\b/ },
  { id: "revenuecat", name: "RevenueCat purchase", re: /\bPurchases\s*\.\s*(?:shared|sharedInstance)\s*\.\s*purchase|\bPurchases\s*\.\s*purchase(?:Package|StoreProduct)?\s*\(/ },
  { id: "flutter-iap", name: "in_app_purchase plugin", re: /\bInAppPurchase\s*\.\s*instance\s*\.\s*buy(?:NonConsumable|Consumable)\b/ },
  { id: "rn-iap", name: "react-native-iap", re: /\brequest(?:Purchase|Subscription)\s*\(\s*\{/ },
];
export const PURCHASE_DEPS = /^(RevenueCat|purchases-ios|purchases_flutter|react-native-purchases|react-native-iap|in_app_purchase|expo-in-app-purchases|flutter_inapp_purchase)$/i;
/** Subscriptions: what makes a missing Restore button a real rejection risk. */
export const SUBSCRIPTION: SignalPattern[] = [
  { id: "subscription", name: "subscription", re: /\bSubscriptionStoreView\b|\.autoRenewable\b|\bsubscriptionGroupID\b|\brequestSubscription\s*\(|(?:^|["'>`])\s*(?:Subscribe(?: now)?|Start (?:your )?(?:free )?trial|Free trial|per (?:month|year)|\/ ?(?:month|year|mo|yr))\s*[.!]?\s*(?:$|["'<`])/im },
];
/** A way to restore earlier purchases (3.1.1 "restore mechanism"). Paywall SDKs that include one count. */
export const RESTORE: SignalPattern[] = [
  { id: "restore-call", name: "restore purchases call", re: /\brestoreCompletedTransactions\b|\bAppStore\s*\.\s*sync\s*\(|\brestorePurchases\s*\(|\brestorePurchases\b|\bgetAvailablePurchases\s*\(|\.storeButton\s*\(\s*\.visible\s*,\s*for:\s*[^)]*\.restorePurchases/ },
  { id: "restore-ui", name: "\"Restore Purchases\" UI", re: /\bRestore (?:Purchases?|Subscription|my purchases)\b/i },
];
export const RESTORE_DEPS = /^(RevenueCatUI|purchases_ui_flutter|react-native-purchases-ui|superwall|SuperwallKit|superwallkit_flutter|@superwall\/react-native-superwall|adapty-ui|AdaptyUI)$/i;

/** User-generated content: posting, commenting, chatting between users (Apple 1.2, Play UGC policy). */
export const UGC: SignalPattern[] = [
  { id: "ugc-ui", name: "posting / commenting UI", re: /(?:^|["'>`])\s*(?:Write|Add|Post|Leave) a (?:comment|reply|post|review)|(?:Create|New|Share) (?:a )?post|Post (?:a )?comment\b/im },
  { id: "ugc-call", name: "create post / comment call", re: /\b(?:create|add|submit|publish)(?:Post|Comment|Reply)\s*\(/ },
];
export const UGC_DEPS = /^(StreamChat|StreamChatUI|StreamChatSwiftUI|stream_chat_flutter|stream_chat|stream-chat-react-native|stream-chat-expo|io\.getstream:stream-chat-android[\w-]*|SendbirdChatSDK|SendBirdSDK|sendbird_chat_sdk|@sendbird\/chat|com\.sendbird\.sdk:[\w-]+|CometChatSDK|cometchat_sdk|@cometchat\/chat-sdk-react-native|ExyteChat|MessageKit|flutter_chat_ui|react-native-gifted-chat)$/i;
export const UGC_REPORT: SignalPattern[] = [
  ...AI_REPORTING,
  { id: "report-ugc", name: "report post / user UI", re: /\bReport (?:post|comment|user|message|abuse|profile|this (?:post|comment|user|message|profile))\b/i },
  { id: "report-key", name: "report action (localization key)", re: /["'][\w-]*(?:\.[\w-]+)*\.(?:report|flag)(?:\.[\w-]+)*["']/ },
];
export const UGC_BLOCK: SignalPattern[] = [
  { id: "block-ui", name: "block user UI", re: /\bBlock (?:user|this user|account|this account|profile)\b|\bUnblock\b/i },
  { id: "block-call", name: "block user call", re: /\bblock(?:User|Member|Account)\s*\(|\bbanUser\s*\(/ },
  { id: "block-key", name: "block action (localization key)", re: /["'][\w-]*(?:\.[\w-]+)*\.(?:block|unblock)(?:\.[\w-]+)*["']/ },
];

/** A privacy policy link inside the app (5.1.1(i): "within the app in an easily accessible manner"). */
export const PRIVACY_LINK: SignalPattern[] = [
  { id: "privacy-link", name: "privacy policy link", re: /\bPrivacy Policy\b|https?:\/\/[^\s"'<>]*privacy[^\s"'<>]*/i },
];

/** What each background mode is for, and code or dependency names that show the app really does it. */
export const BACKGROUND_MODES: Record<string, { label: string; code: RegExp; deps: RegExp }> = {
  audio: { label: "play audio in the background", code: /\.playback\b|AVAudioSessionCategoryPlayback|\bAVPlayer\b|\bAVQueuePlayer\b|\bAVAudioPlayer\b|\bAVAudioEngine\b|\.playAndRecord\b|\bAudioPlayer\s*\(|\bTrackPlayer\b|\bjust_audio\b|\baudio_service\b/, deps: /audio|player|music|sound|podcast|radio|tts|voice|webrtc|agora|twilio|livekit|zoom|video|call/i },
  location: { label: "track location in the background", code: /\ballowsBackgroundLocationUpdates\b|\bstartMonitoringSignificantLocationChanges\b|\bstartUpdatingLocation\b|\bCLBackgroundActivitySession\b|\bCLMonitor\b|\bstartMonitoring\s*\(\s*for:|\bstartLocationUpdatesAsync\b|\bBackgroundGeolocation\b|\bGeolocator\b/, deps: /locat|geo|gps|tracking|fence/i },
  voip: { label: "receive VoIP calls", code: /\bPKPushRegistry\b|\bCXProvider\b|\bpushRegistry\s*\(/, deps: /voip|callkit|call|twilio|agora|vonage|sinch|webrtc|livekit|stream-?video|zego/i },
  "bluetooth-central": { label: "talk to Bluetooth accessories in the background", code: /\bCBCentralManager\b|\bFlutterBluePlus\b|\bBleManager\b/, deps: /bluetooth|\bble\b|ble[-_]|beacon/i },
  "bluetooth-peripheral": { label: "act as a Bluetooth accessory in the background", code: /\bCBPeripheralManager\b/, deps: /bluetooth|peripheral|ble/i },
  fetch: { label: "refresh content in the background", code: /\bsetMinimumBackgroundFetchInterval\b|\bBGAppRefreshTask\b|\bperformFetchWithCompletionHandler\b|\.appRefresh\b|\bBackgroundFetch\b|\bregisterTaskAsync\b/, deps: /background[-_]?fetch|workmanager|background[-_]?task/i },
  processing: { label: "run long background tasks", code: /\bBGProcessingTask(?:Request)?\b|\bBGTaskScheduler\b|\bregisterTaskAsync\b/, deps: /background|workmanager/i },
};
