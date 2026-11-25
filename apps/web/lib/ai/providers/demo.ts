import type { AiProvider, AiRequest, AiResponse } from "../types";
import type { Explanation } from "../explain";
import type { ParsedRejection, ReplyDraft } from "../rejection";

/**
 * Demo provider: answers written ahead of time by Claude Opus 5.5 for each built-in rule,
 * so the dashboard can be tried without an API key or any cost. Answers are labeled "Demo".
 * Rejection parsing in demo mode only extracts codes with simple pattern matching.
 */

type Template = Omit<Explanation, "code"> & { code: Omit<Explanation["code"], "file"> & { fileHint?: string } };

const EXPLAIN: Record<string, Template> = {
  "IOS-PERM-001": {
    summary: "Your code asks iOS for a protected resource, but Info.plist has no purpose string for it, so iOS has nothing to show in the permission prompt.",
    why: "Apple's upload validation rejects builds that use a protected resource without its NS…UsageDescription key (ITMS-90683, Apple 5.1.1). On a device, the app would also crash the moment it asks for access.",
    steps: [
      "Open the target's Info.plist (or the Info tab in Xcode).",
      "Add the usage-description key for the resource named in the finding.",
      "Write one sentence that names the feature and the benefit to the user.",
      "Run the feature on a device and check the text in the permission prompt reads naturally.",
    ],
    code: {
      language: "xml",
      fileHint: "Info.plist",
      snippet: "<key>NSCameraUsageDescription</key>\n<string>Use the camera to [what your users capture] so you can [what it does for them].</string>",
    },
    caveats: "If the call comes from an SDK you don't use for this feature, update or configure the SDK instead of adding a purpose string you can't honestly justify.",
  },
  "IOS-PERM-002": {
    summary: "The purpose string exists, but it doesn't tell people what the feature is or how it helps them.",
    why: "Apple 5.1.1(ii) asks apps to explain clearly why they need the data. Reviewers routinely reject placeholders like \"TODO\" and vague lines like \"This app needs access to your location.\"",
    steps: [
      "Find the key named in the finding in Info.plist.",
      "Replace the text with a sentence that names the feature and the user benefit.",
      "Keep it short enough to read at a glance in the system prompt.",
      "If you localize the app, update InfoPlist.strings for every language too.",
    ],
    code: {
      language: "xml",
      fileHint: "Info.plist",
      snippet: "<key>NSLocationWhenInUseUsageDescription</key>\n<string>Use your location to [what your app shows or does], for example [a concrete result for the user].</string>",
    },
    caveats: "This finding is \"likely\": the rule flags wording, not behaviour. If your text already names a specific feature and benefit, you can keep it.",
  },
  "IOS-PRIV-001": {
    summary: "The app uses APIs that Apple requires you to declare, but it has no privacy manifest (PrivacyInfo.xcprivacy) in the build.",
    why: "Since 2024 App Store Connect rejects uploads that use required-reason APIs without declaring them in an app-level privacy manifest (ITMS-91053, Apple 5.1.1).",
    steps: [
      "In Xcode choose File > New > File… > App Privacy and name it PrivacyInfo.xcprivacy.",
      "Tick your app target so the file ships inside the build.",
      "Declare each required-reason API category the finding lists, with an approved reason code.",
      "Fill in tracking and collected data types to match your App Store privacy label.",
    ],
    code: {
      language: "xml",
      fileHint: "PrivacyInfo.xcprivacy",
      snippet:
        "<key>NSPrivacyAccessedAPITypes</key>\n<array>\n  <dict>\n    <key>NSPrivacyAccessedAPIType</key>\n    <string>NSPrivacyAccessedAPICategoryUserDefaults</string>\n    <key>NSPrivacyAccessedAPITypeReasons</key>\n    <array><string>CA92.1</string></array>\n  </dict>\n</array>",
    },
    caveats: "Pick reason codes that match how your app really uses each API; the sample code is for an app that only reads its own UserDefaults.",
  },
  "IOS-PRIV-002": {
    summary: "The app calls a required-reason API, but its privacy manifest doesn't declare that API category.",
    why: "App Store Connect rejects builds whose required-reason API use isn't declared with an approved reason (ITMS-91053, Apple 5.1.1).",
    steps: [
      "Open PrivacyInfo.xcprivacy for the app target.",
      "Add an NSPrivacyAccessedAPITypes entry for the category named in the finding.",
      "Choose the reason code from Apple's list that matches what your code does at that line.",
      "Rebuild and re-run Okayed to confirm the finding is gone.",
    ],
    code: {
      language: "xml",
      fileHint: "PrivacyInfo.xcprivacy",
      snippet:
        "<dict>\n  <key>NSPrivacyAccessedAPIType</key>\n  <string>NSPrivacyAccessedAPICategorySystemBootTime</string>\n  <key>NSPrivacyAccessedAPITypeReasons</key>\n  <array><string>35F9.1</string></array>\n</dict>",
    },
    caveats: "Reason codes have exact meanings. If the code at the evidence line doesn't match any approved reason, change the code instead of picking a reason that doesn't fit.",
  },
  "IOS-PRIV-003": {
    summary: "A third-party SDK on Apple's list ships without its own privacy manifest.",
    why: "App Store Connect rejects uploads that include a listed SDK without a privacy manifest (ITMS-91061, Apple third-party SDK requirements).",
    steps: [
      "Check the SDK's changelog for the first release that includes PrivacyInfo.xcprivacy.",
      "Update the dependency to that version or later.",
      "Run pod install or resolve Swift packages, then rebuild.",
      "If no version includes a manifest, plan to replace the SDK.",
    ],
    code: { language: "ruby", fileHint: "Podfile", snippet: "pod 'SDWebImage', '>= [a version that includes PrivacyInfo.xcprivacy]'" },
    caveats: "The sample version is for SDWebImage; check the right minimum version for the SDK named in your finding.",
  },
  "IOS-EXP-001": {
    summary: "Info.plist doesn't say whether the app uses non-exempt encryption, so every upload waits on a manual export-compliance question.",
    why: "This won't get the app rejected, but App Store Connect holds each build until someone answers the export compliance prompt.",
    steps: [
      "Decide whether the app uses only HTTPS or Apple's built-in encryption.",
      "If so, add ITSAppUsesNonExemptEncryption set to NO.",
      "If the app ships its own cryptography, set it to YES and upload your export documentation.",
    ],
    code: { language: "xml", fileHint: "Info.plist", snippet: "<key>ITSAppUsesNonExemptEncryption</key>\n<false/>" },
    caveats: "Only set NO if it's true. Custom or non-standard encryption needs YES and documentation.",
  },
  "IOS-META-001": {
    summary: "Your App Store listing text has a problem reviewers flag: another platform's name, placeholder text, a field over the length limit, or a broken URL.",
    why: "Apple 2.3.1, 2.3.7 and 2.3.10 require accurate metadata without references to other mobile platforms, and App Store Connect enforces field limits.",
    steps: [
      "Open the listing file named in the evidence (fastlane/metadata or App Store Connect).",
      "Remove mentions of other platforms, placeholder text and filler.",
      "Trim keywords to 100 characters or fewer, comma-separated, without spaces after commas.",
      "Use a full https:// URL for support and marketing links.",
    ],
    code: { language: "text", fileHint: "keywords.txt", snippet: "receipts,expenses,budget,scanner,tax,invoice" },
    caveats: "",
  },
  "AND-SDK-001": {
    summary: "The app targets an Android API level below what Google Play currently requires for new apps and updates.",
    why: "Google Play blocks uploads whose targetSdk is below the current requirement (Play: Target API level requirements).",
    steps: [
      "Open the app module's build.gradle (or build.gradle.kts).",
      "Raise targetSdk (and compileSdk) to the required level.",
      "Read the behaviour changes for each Android version you skip and test those flows.",
      "Rebuild and upload to an internal testing track first.",
    ],
    code: { language: "gradle", fileHint: "build.gradle", snippet: "android {\n    compileSdk 35\n    defaultConfig {\n        targetSdk 35\n    }\n}" },
    caveats: "Use the exact level from the finding; the sample uses 35.",
  },
  "AND-SDK-002": {
    summary: "Google Play's next target API deadline is coming up within 90 days.",
    why: "After the deadline, Play will block updates that still target the old level (Play: Target API level requirements).",
    steps: ["Schedule the targetSdk upgrade into an upcoming release.", "Review the platform behaviour changes and test affected flows."],
    code: { language: "", snippet: "" },
    caveats: "",
  },
  "AND-FGS-001": {
    summary: "A service calls startForeground() without a declared foreground service type or the matching permission.",
    why: "From Android 14, apps targeting it must declare a type for every foreground service, and Google Play asks you to justify each type (Play: Foreground service requirements (Android 14+)).",
    steps: [
      "In AndroidManifest.xml, add android:foregroundServiceType to the <service> named in the finding.",
      "Declare FOREGROUND_SERVICE and the matching FOREGROUND_SERVICE_<TYPE> permission.",
      "Pass the same type when you call startForeground().",
      "Complete the foreground service declaration in Play Console > App content.",
    ],
    code: {
      language: "xml",
      fileHint: "AndroidManifest.xml",
      snippet:
        "<uses-permission android:name=\"android.permission.FOREGROUND_SERVICE\" />\n<uses-permission android:name=\"android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK\" />\n\n<service\n    android:name=\".PlaybackService\"\n    android:foregroundServiceType=\"mediaPlayback\"\n    android:exported=\"false\" />",
    },
    caveats: "Pick the type that matches what the service really does; the sample is for media playback.",
  },
  "AND-PERM-001": {
    summary: "The app declares a sensitive permission that Google Play only allows with a declaration form in Play Console.",
    why: "Play reviews sensitive permissions against its policy (Play: Permissions and APIs that access sensitive information); without a matching declaration the release is rejected.",
    steps: [
      "Check whether the permission is needed for a core feature.",
      "If it comes from a library you don't need it for, remove it from the merged manifest.",
      "If you do need it, complete the declaration in Play Console > App content before submitting.",
    ],
    code: {
      language: "xml",
      fileHint: "AndroidManifest.xml",
      snippet: "<uses-permission\n    android:name=\"android.permission.READ_CONTACTS\"\n    tools:node=\"remove\" />",
    },
    caveats: "tools:node=\"remove\" needs xmlns:tools on the <manifest> element. Only remove the permission if no feature you ship relies on it.",
  },
  "AND-BILL-001": {
    summary: "The app ships a Google Play Billing Library version that Play no longer accepts.",
    why: "Google Play requires a minimum Billing Library major version for new releases (Play: Billing Library deprecation).",
    steps: [
      "Upgrade com.android.billingclient:billing (or billing-ktx) to the required major version.",
      "Migrate any APIs the new version removed, following Google's migration guide.",
      "If you use RevenueCat or another wrapper, upgrade that SDK instead.",
      "Test a purchase with a licence tester account.",
    ],
    code: { language: "gradle", fileHint: "build.gradle", snippet: "implementation \"com.android.billingclient:billing-ktx:8.0.0\"" },
    caveats: "Check the exact required major version in the finding.",
  },
  "AND-16KB-001": {
    summary: "Some 64-bit native libraries in the app aren't aligned for 16 KB memory pages.",
    why: "Google Play requires 16 KB page size support for apps with native code (Play: 16 KB page size compatibility); on 16 KB devices misaligned libraries fail to load.",
    steps: [
      "Rebuild your own native code with NDK r28 or newer, or add -Wl,-z,max-page-size=16384.",
      "Upgrade SDKs that ship the .so files named in the evidence.",
      "Use Android Gradle Plugin 8.5.1 or newer so uncompressed libraries are aligned in the APK.",
      "Verify with zipalign -c -P 16 -v 4 app.apk.",
    ],
    code: { language: "text", fileHint: "CMakeLists.txt", snippet: "target_link_options(native-lib PRIVATE \"-Wl,-z,max-page-size=16384\")" },
    caveats: "If the library comes from a third-party SDK, you can only fix it by upgrading that SDK.",
  },
  "IOS-PERM-003": {
    summary: "Info.plist has a purpose string for a resource that nothing in the app seems to use.",
    why: "Apple asks apps to request only the data they need (Apple 5.1.1(iii)). Reviewers sometimes ask why a permission is there when no feature uses it.",
    steps: [
      "Search the project for the feature that would use this resource.",
      "If none does, delete the key from Info.plist (for Expo, set the plugin option to false).",
      "If an SDK or plugin does use it, keep the key and make its text describe that feature.",
    ],
    code: { language: "json", fileHint: "app.json", snippet: "[\"expo-camera\", { \"microphonePermission\": false }]" },
    caveats: "This is a hint, not a rejection on its own: SDKs can ask for resources in ways Okayed can't see.",
  },
  "IOS-PRIV-004": {
    summary: "An ads or attribution SDK that can track people is linked, but App Tracking Transparency isn't set up.",
    why: "Apple requires the App Tracking Transparency prompt before tracking (Apple 5.1.2(i)), and counts an SDK that combines your users' data with other companies' data as tracking.",
    steps: [
      "Decide whether the app tracks (personalised ads, ad measurement, data brokers).",
      "If it does: add NSUserTrackingUsageDescription and call requestTrackingAuthorization before the SDK starts.",
      "Set NSPrivacyTracking to true and list NSPrivacyTrackingDomains in PrivacyInfo.xcprivacy.",
      "If it doesn't: turn off tracking features in the SDK (e.g. non-personalised ads only).",
    ],
    code: { language: "swift", fileHint: "AppDelegate.swift", snippet: "ATTrackingManager.requestTrackingAuthorization { status in\n    // start the ads SDK with the user's choice\n}" },
    caveats: "Ask after the app has shown some value, not on first launch.",
  },
  "IOS-ACCT-001": {
    summary: "People can create an account in the app, but there's no way to delete it from inside the app.",
    why: "Apple 5.1.1(v): apps that support account creation must let people start account deletion in the app. Deactivating isn't enough.",
    steps: [
      "Add a \"Delete account\" button in Settings or Profile.",
      "Confirm once, then delete the account and its personal data on your server (or link straight to the web page that finishes it).",
      "If people sign in with Apple, revoke their tokens with the Sign in with Apple REST API.",
      "Tell subscribers that billing continues through Apple until they cancel.",
    ],
    code: { language: "swift", fileHint: "SettingsView.swift", snippet: "Button(\"Delete account\", role: .destructive) {\n    Task { try await api.deleteAccount() }\n}" },
    caveats: "Okayed looks for deletion code and text; if yours is behind a web view, make sure reviewers can find it.",
  },
  "IOS-LOGIN-001": {
    summary: "The app offers Google, Facebook or another social login, but no privacy-focused alternative like Sign in with Apple.",
    why: "Apple 4.8: if a third-party login sets up the user's main account, an equivalent option must limit data to name and email, allow a private email, and not track for ads without consent.",
    steps: [
      "Add the Sign in with Apple capability to the app target.",
      "Show the Sign in with Apple button next to the other login buttons, at the same size.",
      "Create or link the account from the Apple ID credential on your server.",
    ],
    code: { language: "swift", fileHint: "SignInView.swift", snippet: "SignInWithAppleButton(.signIn) { request in\n    request.requestedScopes = [.fullName, .email]\n} onCompletion: { result in\n    // send the identity token to your server\n}" },
    caveats: "Not needed if the app only uses your own accounts, is an education/enterprise app using existing org accounts, uses a government ID, or is a client for that service.",
  },
  "IOS-AI-001": {
    summary: "The app sends data to a third-party AI service, but no screen asks people for permission first.",
    why: "Apple 5.1.2(i): you must clearly say when personal data is shared with third parties, including third-party AI, and get explicit permission before doing so.",
    steps: [
      "Before the first AI request, show a short screen naming the provider and what is sent.",
      "Ask people to agree, save the answer, and let them change it in Settings.",
      "Add the provider to your privacy policy and App Store privacy label.",
    ],
    code: { language: "swift", fileHint: "AIConsentView.swift", snippet: "Text(\"Your messages are sent to OpenAI to write a reply.\")\nButton(\"I agree\") { aiConsent = true }" },
    caveats: "Calling the AI provider from your own server also keeps the API key out of the app.",
  },
  "AND-PERM-002": {
    summary: "The manifest declares a permission that no code or dependency in the app seems to use.",
    why: "Google Play only allows sensitive permissions that current features need (Play: Permissions and APIs that access sensitive information).",
    steps: [
      "Search the code for the feature that would use the permission.",
      "If none does, remove the uses-permission line (or use tools:node=\"remove\" if a library adds it).",
      "For Expo, remove it from android.permissions or add it to android.blockedPermissions.",
    ],
    code: { language: "xml", fileHint: "AndroidManifest.xml", snippet: "<uses-permission\n    android:name=\"android.permission.READ_CONTACTS\"\n    tools:node=\"remove\" />" },
    caveats: "Check that an SDK you ship doesn't rely on it before removing it.",
  },
  "AND-AI-001": {
    summary: "The app uses generative AI, but people can't report offensive AI output from inside the app.",
    why: "Google Play's AI-Generated Content policy requires in-app reporting or flagging of offensive AI content without leaving the app.",
    steps: [
      "Add a Report or flag button on each AI response or generated image.",
      "Send the report (content id + reason) to your server without leaving the app.",
      "Use reports to tune your prompts and content filters.",
    ],
    code: { language: "kotlin", fileHint: "ChatScreen.kt", snippet: "IconButton(onClick = { viewModel.report(message.id) }) {\n    Icon(Icons.Outlined.Flag, contentDescription = \"Report this response\")\n}" },
    caveats: "Apps that only summarize non-AI content, or use AI to improve an existing feature, are out of scope for now.",
  },
  "MAC-SBX-001": {
    summary: "Part of the Mac app runs without App Sandbox, which the Mac App Store requires for every executable.",
    why: "Guideline 2.4.5(i) says Mac App Store apps must be sandboxed. App Store Connect checks every executable in the bundle, including helpers and XPC services (ITMS-90296).",
    steps: [
      "In Xcode, select the app target > Signing & Capabilities > + Capability > App Sandbox.",
      "Repeat for every helper, login item and XPC service target.",
      "For a command-line helper, give it com.apple.security.app-sandbox and com.apple.security.inherit only.",
      "Tick only the access each target needs (network, files the user picks, camera…), then re-archive.",
    ],
    code: { language: "xml", fileHint: "Helper.entitlements", snippet: "<key>com.apple.security.app-sandbox</key>\n<true/>\n<key>com.apple.security.inherit</key>\n<true/>" },
    caveats: "Third-party helpers (like Sparkle's updater) are often not sandboxed; they usually shouldn't ship in a Mac App Store build at all.",
  },
  "MAC-SBX-002": {
    summary: "The app relies on temporary-exception entitlements that App Review looks at closely.",
    why: "Apple asks for usage information on each temporary exception: why the app needs it and what it enables. Exceptions that a standard entitlement could replace get questioned.",
    steps: [
      "List each com.apple.security.temporary-exception.* key in your entitlements file.",
      "Replace what you can: user-selected files and security-scoped bookmarks instead of file paths, scripting-targets instead of apple-events.",
      "For the rest, write one or two sentences per key for App Store Connect's sandbox information.",
    ],
    code: { language: "xml", fileHint: "App.entitlements", snippet: "<key>com.apple.security.files.user-selected.read-write</key>\n<true/>\n<key>com.apple.security.files.bookmarks.app-scope</key>\n<true/>" },
    caveats: "Exceptions needed by an auto-updater (Sparkle's mach-lookup keys) go away once the updater is removed from the store build.",
  },
  "MAC-SBX-003": {
    summary: "The app's sandbox entitlements don't match what its code does.",
    why: "Inside the sandbox, anything not entitled is blocked silently, and entitlements nothing uses get questioned under 2.4.5(i).",
    steps: [
      "Open the target's Signing & Capabilities > App Sandbox section.",
      "Tick each kind of access the code really uses (Outgoing Connections, Camera, Audio Input, User Selected File…).",
      "Untick anything the app doesn't use, then test the feature in a Release build.",
    ],
    code: { language: "xml", fileHint: "App.entitlements", snippet: "<key>com.apple.security.device.camera</key>\n<true/>\n<key>com.apple.security.network.client</key>\n<true/>" },
    caveats: "A feature used only by an SDK may not show up in your own code; keep its entitlement if that SDK needs it.",
  },
  "MAC-SELF-001": {
    summary: "The app tries to install things outside its own bundle or to run with root privileges.",
    why: "Guideline 2.4.5 requires a self-contained single bundle: no third-party installers, kernel extensions, code in shared locations, or root escalation.",
    steps: [
      "Remove bundled .pkg installers, .kext files, privileged helpers and launch daemons from the Mac App Store build.",
      "Replace SMJobBless or AuthorizationExecuteWithPrivileges with work the sandboxed app can do itself.",
      "Keep data in the app's container or in folders the user picks.",
    ],
    code: { language: "swift", fileHint: "Storage.swift", snippet: "let dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)" },
    caveats: "Some features (system-wide daemons, drivers) can only ship outside the Mac App Store; scan that build with the outside-the-store option.",
  },
  "MAC-CODE-001": {
    summary: "The app appears to run shell commands or load code at runtime.",
    why: "Guideline 2.5.2 forbids downloading, installing or running code that adds or changes features after review.",
    steps: [
      "Check what the flagged call runs: if it's a downloaded script or plug-in, remove it.",
      "Move bundled scripts into a signed, sandboxed helper inside the app, or use the matching Apple API instead of a shell.",
      "Explain any remaining use in the review notes.",
    ],
    code: { language: "swift", fileHint: "Archive.swift", snippet: "// Instead of running /usr/bin/zip in a shell:\ntry FileManager.default.zipItem(at: source, to: destination) // or Apple's Compression framework" },
    caveats: "Running a helper you ship inside the bundle is fine; the finding is a prompt to check.",
  },
  "MAC-UPD-001": {
    summary: "The app ships its own updater, which the Mac App Store doesn't allow.",
    why: "Guideline 2.4.5(vii): Mac App Store apps must get updates through the Mac App Store; other update mechanisms are not allowed.",
    steps: [
      "Create a separate build configuration (e.g. 'Release-AppStore') or target for the store.",
      "Link Sparkle only in the direct-download configuration and guard its code with a compile flag.",
      "Remove SUFeedURL / SUPublicEDKey from the store build's Info.plist.",
    ],
    code: { language: "swift", fileHint: "AppDelegate.swift", snippet: "#if !APPSTORE\nimport Sparkle\nlet updater = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)\n#endif" },
    caveats: "Keep Sparkle in the version you sell outside the store; scan that build with the outside-the-store option.",
  },
  "MAC-SIGN-001": {
    summary: "Some code in the app isn't signed, or is signed by a different team.",
    why: "App Store Connect and the notary service reject unsigned code, and macOS refuses to load another team's code into a hardened or sandboxed app.",
    steps: [
      "Archive in Xcode and export with Distribute App so everything is signed with your team.",
      "For prebuilt frameworks, turn on Code Sign On Copy in the Embed Frameworks build phase.",
      "Check the result with: codesign --verify --deep --strict --verbose=2 MyApp.app",
    ],
    code: { language: "bash", fileHint: "Terminal", snippet: "codesign --verify --deep --strict --verbose=2 MyApp.app\ncodesign -dvv MyApp.app/Contents/Frameworks/Vendor.framework" },
    caveats: "A development build scanned by mistake looks ad-hoc signed; scan the exported build.",
  },
  "SCAN-001": {
    summary: "Okayed couldn't read part of the project, so this result is incomplete.",
    why: "Rules that need the missing part couldn't run. A high score here doesn't mean the app was fully checked.",
    steps: [
      "Scan the folder that contains the .xcodeproj or the Gradle settings file.",
      "Or scan the built app (.ipa, .apk, .aab, .app or .pkg): it always contains the final values.",
    ],
    code: { language: "bash", fileHint: "Terminal", snippet: "npx okayed ./build/App.ipa" },
    caveats: "If the project builds fine but Okayed still can't read it, please report it.",
  },
  "SEC-001": {
    summary: "The app contains a key that looks private.",
    why: "Anyone can unzip an app and read its text, so a private key inside it is public. Apple 1.6 and Google Play's User Data policy expect apps to protect user data.",
    steps: ["Revoke the key now and create a new one.", "Keep the new key on your server.", "Have the app call your server, which calls the provider with the key."],
    code: { language: "swift", fileHint: "ApiClient.swift", snippet: "// No key in the app: your server adds it.\nvar request = URLRequest(url: URL(string: \"https://api.[your domain]/chat\")!)\nrequest.setValue(\"Bearer \\(session.token)\", forHTTPHeaderField: \"Authorization\")" },
    caveats: "Publishable keys (Stripe pk_, Firebase, Supabase anon) are meant to be in apps and aren't reported.",
  },
  "IOS-PLIST-001": {
    summary: "An Info.plist value fails the automatic checks App Store Connect runs on every upload.",
    why: "These checks are done by machine, so the build is refused before a person sees it.",
    steps: ["Use one to three numbers for the version, such as 1.4.2.", "Support all four orientations on iPad, or turn on Requires full screen.", "Set a launch screen, and keep the app icon in an asset catalog."],
    code: { language: "xml", fileHint: "Info.plist", snippet: "<key>UILaunchScreen</key>\n<dict/>" },
    caveats: "The finding's message says which of these applies.",
  },
  "IOS-ICON-001": {
    summary: "The App Store icon is missing, the wrong size, or see-through.",
    why: "App Store Connect requires an opaque 1024×1024 icon and refuses builds without one.",
    steps: ["Export the icon at 1024×1024 pixels on a solid background.", "Save it as PNG without alpha.", "Drop it in the App Store slot of AppIcon in Assets.xcassets."],
    code: { language: "bash", fileHint: "Terminal", snippet: "sips -g hasAlpha -g pixelWidth -g pixelHeight icon.png" },
    caveats: "Dark and tinted icon variants may be transparent; only the main icon is checked.",
  },
  "IOS-WEB-001": {
    summary: "Something in the app still uses UIWebView.",
    why: "Apple removed support for UIWebView and App Store Connect refuses new builds that reference it.",
    steps: ["Find the code or SDK named in the evidence.", "Update the SDK, or move the code to WKWebView.", "Archive again and rescan the .ipa."],
    code: { language: "swift", fileHint: "WebViewController.swift", snippet: "import WebKit\nlet webView = WKWebView(frame: view.bounds)\nwebView.load(URLRequest(url: url))" },
    caveats: "A reference alone is enough for a refusal, even if the code never runs.",
  },
  "IOS-BUILD-001": {
    summary: "This file was not exported for the App Store.",
    why: "App Store Connect only takes builds signed for distribution and without simulator code.",
    steps: ["In Xcode choose Product > Archive.", "Choose Distribute App > App Store Connect.", "Use the .xcframework version of SDKs that contain simulator code."],
    code: { language: "bash", fileHint: "Terminal", snippet: "lipo -info MyApp.app/Frameworks/Vendor.framework/Vendor" },
    caveats: "Scanning a test build is fine; the other findings still apply.",
  },
  "AND-MAN-001": {
    summary: "A manifest setting stops the app from installing or from being uploaded.",
    why: "From Android 12, components with an intent filter must say whether other apps can start them. Play Console refuses debuggable builds.",
    steps: ["Add android:exported to each component named in the finding.", "Remove android:debuggable from the manifest.", "Upload the release build."],
    code: { language: "xml", fileHint: "AndroidManifest.xml", snippet: "<activity android:name=\".MainActivity\" android:exported=\"true\">" },
    caveats: "Use exported=\"true\" only for components other apps must start, such as the launcher activity.",
  },
  "AND-64BIT-001": {
    summary: "Some native code only exists in a 32-bit version.",
    why: "Google Play requires a 64-bit version of every 32-bit architecture an app ships.",
    steps: ["Add arm64-v8a (and x86_64 if you ship x86) to abiFilters.", "Update SDKs that only ship 32-bit libraries.", "Build the bundle again and rescan it."],
    code: { language: "kotlin", fileHint: "app/build.gradle.kts", snippet: "android {\n    defaultConfig {\n        ndk { abiFilters += listOf(\"armeabi-v7a\", \"arm64-v8a\") }\n    }\n}" },
    caveats: "If you upload one APK per architecture, scan the .aab or the 64-bit APK instead.",
  },
  "MAC-LOGIN-001": {
    summary: "The app can start at login without using SMAppService or without asking the user.",
    why: "Guideline 2.4.5(iii): Mac App Store apps may not auto-launch or run code at login without consent.",
    steps: [
      "Add a 'Launch at login' toggle in Settings, off by default.",
      "Call SMAppService.mainApp.register() only when the user turns it on.",
      "Remove LaunchAgents plists, LSSharedFileList and AppleScript login-item code.",
    ],
    code: { language: "swift", fileHint: "SettingsView.swift", snippet: "Toggle(\"Launch at login\", isOn: $launchAtLogin)\n    .onChange(of: launchAtLogin) { _, on in\n        try? on ? SMAppService.mainApp.register() : SMAppService.mainApp.unregister()\n    }" },
    caveats: "If the toggle lives only in a web page or onboarding screen Okayed can't read, mention it in review notes.",
  },
  "MAC-META-001": {
    summary: "The Mac listing mentions other platforms, or a screenshot isn't a size the Mac App Store accepts.",
    why: "Guideline 2.3.10 asks listings to leave out other platforms; App Store Connect only accepts 16:10 Mac screenshots (1280×800, 1440×900, 2560×1600, 2880×1800).",
    steps: [
      "Remove mentions of Windows, Linux or other non-Apple platforms from the description and keywords.",
      "Export screenshots at one of the accepted sizes, showing the app in use.",
    ],
    code: { language: "bash", fileHint: "Terminal", snippet: "sips -z 1600 2560 Screenshot.png --out Mac-01.png" },
    caveats: "Mentioning iPhone or iPad versions of your app is fine.",
  },
  "MAC-DIST-001": {
    summary: "Hardened Runtime is off, so this build can't be notarized for download outside the store.",
    why: "Apple's notary service requires Hardened Runtime on every executable; without notarization Gatekeeper blocks the app.",
    steps: [
      "Add the Hardened Runtime capability to the app and every helper target (ENABLE_HARDENED_RUNTIME = YES).",
      "Under Resource Access, tick what the app uses (Camera, Audio Input, Location, Apple Events…).",
      "Archive, export with Developer ID, and notarize.",
    ],
    code: { language: "bash", fileHint: "Terminal", snippet: "codesign --force --options runtime --timestamp --sign \"Developer ID Application: Your Name (TEAMID)\" MyApp.app" },
    caveats: "Some plug-in hosts need runtime exceptions (allow-jit, disable-library-validation); add only the ones you need.",
  },
  "MAC-DIST-002": {
    summary: "The build isn't signed with Developer ID and a secure timestamp, so notarization will fail.",
    why: "Apps distributed outside the Mac App Store must be signed with a Developer ID certificate and include a secure timestamp from Apple.",
    steps: [
      "In Xcode Organizer, choose Distribute App > Direct Distribution.",
      "When signing by hand, use your Developer ID Application certificate with --timestamp.",
      "Sign installer packages with your Developer ID Installer certificate (productsign).",
    ],
    code: { language: "bash", fileHint: "Terminal", snippet: "productsign --sign \"Developer ID Installer: Your Name (TEAMID)\" MyApp-unsigned.pkg MyApp.pkg" },
    caveats: "Apple Distribution certificates are for the App Store only.",
  },
  "MAC-DIST-003": {
    summary: "Something else in the build will stop notarization, or the ticket isn't stapled.",
    why: "The notary service rejects debug builds (get-task-allow), binaries built with SDKs older than macOS 10.9, and binary-plist entitlements.",
    steps: [
      "Archive and export from Xcode instead of copying a Debug build.",
      "Notarize: xcrun notarytool submit MyApp.zip --keychain-profile notary --wait",
      "Staple the ticket: xcrun stapler staple MyApp.app",
    ],
    code: { language: "bash", fileHint: "Terminal", snippet: "xcrun notarytool submit MyApp.zip --keychain-profile notary --wait\nxcrun stapler staple MyApp.app" },
    caveats: "An unstapled ticket still works online; stapling helps users who are offline.",
  },
  "IOS-SDK-001": {
    summary: "This build was made with an Xcode/SDK that App Store Connect no longer accepts.",
    why: "Since April 28, 2026, uploads must be built with Xcode 26 or later and the iOS 26 SDK. Older builds fail with ITMS-90725.",
    steps: [
      "Install Xcode 26 (or later) and select it: sudo xcode-select -s /Applications/Xcode.app.",
      "In CI, pin a runner image that ships Xcode 26 (e.g. macos-15 with xcode-version 26).",
      "Archive again; your deployment target (lowest supported iOS) doesn't need to change.",
    ],
    code: { language: "yaml", fileHint: ".github/workflows/release.yml", snippet: "- uses: maxim-lobanov/setup-xcode@v1\n  with:\n    xcode-version: '26'" },
    caveats: "Third-party prebuilt frameworks don't need rebuilding unless their vendor says so.",
  },
  "IOS-DEMO-001": {
    summary: "Reviewers can't get past the sign-in screen, because no demo account was provided.",
    why: "Guideline 2.1: apps with account-based features must give App Review an active demo account or a full demo mode, with the backend running.",
    steps: [
      "Create a review account with realistic sample data.",
      "Add it in App Store Connect > App Review Information > Sign-in required (or fastlane review_information).",
      "Keep the account active and the server up until review is done.",
    ],
    code: { language: "text", fileHint: "fastlane/metadata/review_information/demo_user.txt", snippet: "review@yourapp.com" },
    caveats: "If the app can't offer a demo account for legal reasons, ask Apple about a built-in demo mode first.",
  },
  "IOS-PRIV-006": {
    summary: "The privacy policy link is missing from the App Store listing or from inside the app.",
    why: "Guideline 5.1.1(i): every app needs a privacy policy link in App Store Connect and an easy-to-find link inside the app.",
    steps: [
      "Publish a privacy policy page that says what data you collect, why, and who you share it with.",
      "Add its URL in App Store Connect (or fastlane privacy_url.txt).",
      "Link to it from Settings or the sign-up screen.",
    ],
    code: { language: "swift", fileHint: "SettingsView.swift", snippet: "Link(\"Privacy Policy\", destination: URL(string: \"https://yourapp.com/privacy\")!)" },
    caveats: "If the link only loads from your server at runtime, Okayed can't see it; this finding is then safe to ignore.",
  },
  "IOS-IAP-001": {
    summary: "People can buy subscriptions or unlocks, but there's no way to restore them on a new device.",
    why: "Guideline 3.1.1 asks for a restore mechanism for restorable in-app purchases; a missing \"Restore Purchases\" button is a frequent rejection.",
    steps: [
      "Add a \"Restore Purchases\" button to the paywall and Settings.",
      "Call AppStore.sync() (StoreKit 2) or your SDK's restore method.",
      "Refresh the user's entitlements after it finishes.",
    ],
    code: { language: "swift", fileHint: "PaywallView.swift", snippet: "Button(\"Restore Purchases\") {\n    Task { try? await AppStore.sync() }\n}" },
    caveats: "Not needed if you only sell consumables (coins, credits).",
  },
  "IOS-BG-001": {
    summary: "Info.plist asks for a background mode the app doesn't seem to use.",
    why: "Guideline 2.5.4: background services may only be used for their intended purpose. Unused modes are a common rejection.",
    steps: [
      "Open the target > Signing & Capabilities > Background Modes.",
      "Untick modes no feature needs.",
      "For the ones you keep, describe the feature in review notes.",
    ],
    code: { language: "xml", fileHint: "Info.plist", snippet: "<key>UIBackgroundModes</key>\n<array>\n    <string>audio</string>\n</array>" },
    caveats: "A plugin or SDK can be the one using the mode; keep it if so, and say which feature needs it.",
  },
  "IOS-UGC-001": {
    summary: "People can post or chat, but the app is missing reporting or blocking tools.",
    why: "Guideline 1.2: apps with user-generated content must filter objectionable material, let people report content, block abusive users, and publish contact details.",
    steps: [
      "Add \"Report\" to the menu of every post, comment, message and profile.",
      "Add \"Block user\" so blocked people's content is hidden.",
      "Review reports quickly and publish a contact address.",
    ],
    code: { language: "swift", fileHint: "PostMenu.swift", snippet: "Menu {\n    Button(\"Report post\", role: .destructive) { report(post) }\n    Button(\"Block user\") { block(post.author) }\n} label: { Image(systemName: \"ellipsis\") }" },
    caveats: "If your report and block actions use other wording, Okayed may miss them; check the app yourself.",
  },
  "AND-UGC-001": {
    summary: "People can post or chat, but the app is missing reporting or blocking tools.",
    why: "Google Play's User Generated Content policy requires terms of use, in-app reporting of objectionable content, and a way to block users.",
    steps: [
      "Add an in-app \"Report\" action on posts, comments and profiles.",
      "Add \"Block user\".",
      "Publish terms of use and moderate reported content.",
    ],
    code: { language: "kotlin", fileHint: "PostMenu.kt", snippet: "DropdownMenuItem(text = { Text(\"Report post\") }, onClick = { viewModel.report(post.id) })\nDropdownMenuItem(text = { Text(\"Block user\") }, onClick = { viewModel.block(post.authorId) })" },
    caveats: "Wording varies; check the app if your actions are named differently.",
  },
  "AND-ACCT-001": {
    summary: "People can create an account, but there's no way to delete it inside the app.",
    why: "Google Play's User Data policy requires an in-app account deletion path and a web link where people can request deletion.",
    steps: [
      "Add \"Delete account\" in Settings that deletes the account and its data.",
      "Publish a web page for deletion requests.",
      "Enter that link in Play Console > App content > Data safety.",
    ],
    code: { language: "kotlin", fileHint: "SettingsScreen.kt", snippet: "TextButton(onClick = { viewModel.deleteAccount() }) {\n    Text(\"Delete account\", color = MaterialTheme.colorScheme.error)\n}" },
    caveats: "Temporarily disabling an account doesn't count as deletion.",
  },
};

const GENERIC: Template = {
  summary: "Okayed found an issue that reviewers commonly reject.",
  why: "See the rule's guideline and official link below for the store's exact requirement.",
  steps: ["Open the file named in the evidence.", "Apply the standard fix shown for this rule.", "Re-run Okayed to confirm the finding is gone."],
  code: { language: "", snippet: "" },
  caveats: "",
};

function firstEvidenceFile(prompt: string): string {
  const m = prompt.match(/<evidence>\n- ([^\s:—(]+)/);
  return m?.[1] ?? "";
}

function demoRejection(prompt: string): ParsedRejection {
  const email = prompt.match(/<email>\n([\s\S]*?)\n<\/email>/)?.[1] ?? "";
  const guidelines = [...new Set([...email.matchAll(/Guideline\s+(\d+(?:\.\d+)+)/gi)].map((m) => m[1]!))];
  const storeCodes = [...new Set(email.match(/\bITMS-\d{5}\b/g) ?? [])];
  const platform = /google play|play console|android/i.test(email)
    ? "android"
    : storeCodes.length || /app store|app review|info\.plist|\bios\b|iphone|ipad/i.test(email)
      ? "ios"
      : "unknown";
  return {
    platform,
    guidelines,
    storeCodes,
    summary: `Demo mode found ${guidelines.length ? `guideline ${guidelines.join(", ")}` : "no guideline number"}${storeCodes.length ? ` and ${storeCodes.join(", ")}` : ""}. Add an AI key for a full plain-English breakdown.`,
    rootCause: "Demo mode only extracts the codes. With an AI provider configured, this explains what the reviewer objected to.",
    trigger: "Not analysed in demo mode.",
    fix: "Open the linked Okayed rules below for the standard fix.",
  };
}

/** Demo summary of a public story: only the codes are extracted, nothing is copied. */
function demoStory(prompt: string): ParsedRejection {
  const story = prompt.match(/<story>\n([\s\S]*?)\n<\/story>/)?.[1] ?? "";
  const parsed = demoRejection(`<email>\n${story}\n</email>`);
  return {
    ...parsed,
    summary: `Demo mode: a public story ${parsed.guidelines.length ? `citing guideline ${parsed.guidelines.join(", ")}` : "with no guideline number"}${parsed.storeCodes.length ? ` and ${parsed.storeCodes.join(", ")}` : ""}. Add an AI key for a real paraphrased summary, or write one before approving.`,
    rootCause: "Not analysed in demo mode. Read the linked story and describe what the reviewer objected to.",
    trigger: "Not analysed in demo mode.",
    fix: "Not analysed in demo mode.",
  };
}

function demoReply(prompt: string): ReplyDraft {
  const guidelines = prompt.match(/guidelines: (.*)/)?.[1]?.replace("(none)", "").trim();
  const notes = prompt.match(/<developer_notes>\n([\s\S]*?)\n<\/developer_notes>/)?.[1]?.trim();
  const changed = notes && notes !== "(none)" ? notes : "[describe the change you made]";
  return {
    reply: `Hello,\n\nThank you for reviewing our app${guidelines ? ` and for the note about Guideline ${guidelines}` : ""}.\n\nWe have addressed the issue in a new build: ${changed}\n\nYou can verify the change by [describe where the reviewer can see it, e.g. the screen or permission prompt]. The updated build is [build number] and has been submitted for review.\n\nPlease let us know if anything else needs attention.`,
    checklist: [
      "The new build with the fix is uploaded and selected for review.",
      "Every [placeholder] in the reply is replaced with real details.",
      "The change is visible where you tell the reviewer to look.",
    ],
  };
}

export class DemoProvider implements AiProvider {
  readonly name = "demo";
  readonly model = "okayed-demo-v3";

  async generate(req: AiRequest): Promise<AiResponse> {
    let value: unknown;
    if (req.kind === "explain") {
      const t = EXPLAIN[req.demoKey ?? ""] ?? GENERIC;
      // Use the evidence file only when it's the file this snippet belongs in (e.g. Info.plist, not Scanner.swift).
      const evidenceFile = firstEvidenceFile(req.prompt);
      const hint = t.code.fileHint ?? "";
      const file = evidenceFile && (!hint || evidenceFile.split("/").pop() === hint) ? evidenceFile : hint;
      value = { ...t, code: { language: t.code.language, file: t.code.snippet ? file : "", snippet: t.code.snippet } };
    } else if (req.kind === "parse") {
      value = demoRejection(req.prompt);
    } else if (req.kind === "import") {
      value = demoStory(req.prompt);
    } else {
      value = demoReply(req.prompt);
    }
    return { text: JSON.stringify(value), provider: this.name, model: this.model, inputTokens: 0, outputTokens: 0 };
  }
}
