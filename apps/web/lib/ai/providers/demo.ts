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
      snippet: "<key>NSCameraUsageDescription</key>\n<string>Scan receipts with the camera to add expenses automatically.</string>",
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
      snippet: "<key>NSLocationWhenInUseUsageDescription</key>\n<string>Show stores near you and how far away they are.</string>",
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
      "Rebuild and re-run ShipCheck to confirm the finding is gone.",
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
    code: { language: "ruby", fileHint: "Podfile", snippet: "pod 'SDWebImage', '>= 5.19'" },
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
    caveats: "This is a hint, not a rejection on its own: SDKs can ask for resources in ways ShipCheck can't see.",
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
    caveats: "ShipCheck looks for deletion code and text; if yours is behind a web view, make sure reviewers can find it.",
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
};

const GENERIC: Template = {
  summary: "ShipCheck found an issue that reviewers commonly reject.",
  why: "See the rule's guideline and official link below for the store's exact requirement.",
  steps: ["Open the file named in the evidence.", "Apply the standard fix shown for this rule.", "Re-run ShipCheck to confirm the finding is gone."],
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
    fix: "Open the linked ShipCheck rules below for the standard fix.",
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
  readonly model = "shipcheck-demo-v3";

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
