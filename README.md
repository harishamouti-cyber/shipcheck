# Okayed

**Catch App Store and Google Play rejections before you submit.**
iOS, macOS and Android, all in one tool, running in your CI on every pull request.

[npm: `okayed`](https://www.npmjs.com/package/okayed) · [GitHub Action: `useokayed/action`](https://github.com/useokayed/action) · [See it on a real pull request](https://github.com/useokayed/okayed-demo/pull/1)

```bash
npx okayed ./MyApp            # Xcode (iOS or macOS), Android, Flutter, React Native or Expo project
npx okayed build/MyApp.ipa    # or a built .ipa / .apk / .aab
npx okayed MyMacApp.app       # a built Mac app, a .zip of one, or a .pkg installer
```

- **Code rules decide, not AI.** Every pass/fail comes from a plain, readable rule. No guessing.
- **Shows its evidence.** Each finding lists the file and line, how sure we are (`certain` / `likely`), and the official Apple or Google link.
- **Stays on your machine.** The CLI scans locally and uploads nothing unless you pass `--upload` (results only, never code).
- **Exit code 1 on blockers**, so CI fails before the store does.

## Set up in one command

```bash
npx okayed init    # adds .github/workflows/okayed.yml for the apps it finds (iOS, macOS, Android)
```

## Fix it for me

```bash
npx okayed fix ./MyApp            # see what can be fixed
npx okayed fix ./MyApp --write    # apply it
```

Okayed makes the mechanical fixes itself:
- It creates or updates the app's privacy manifest with the required-reason APIs your code uses, and adds the file to the Xcode target.
- It adds missing Android foreground-service permissions.

Anything that's a statement to Apple or Google stays with you, listed with the exact file, line and fix: purpose-string wording, export compliance, and the data you collect.

## Beyond finding problems

```bash
npx okayed privacy ./MyApp       # drafts your App Privacy label / Play Data safety answers from the build, with the reason for each
npx okayed notes ./MyApp         # drafts App Review notes: demo account, background modes, entitlements, AI, account deletion
npx okayed deadlines ./MyApp     # Apple and Google requirement dates that affect this app
npx okayed baseline ./MyApp --reason "fixing in 3.2"   # accept known findings; CI then fails only on new ones
```

Drafts are starting points: lines the build can't prove are marked TODO or "check". Accepted findings stay visible (blockers expire after 180 days).

## GitHub Action

```yaml
# .github/workflows/okayed.yml
on: [pull_request]
permissions: { contents: read, pull-requests: write, security-events: write }
jobs:
  okayed:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: useokayed/action@v1
```

One self-updating PR comment per app, inline annotations, code-scanning alerts, and a failed check on blockers.
See [packages/action](packages/action/README.md).

### For AI coding tools (Claude Code, Cursor, Windsurf…)

Okayed is also an MCP server, so your AI assistant can check the app, look up a rule and apply the safe fixes.
It runs on your machine and uploads nothing.

```bash
claude mcp add okayed -- npx -y okayed mcp
```

Other tools: add `{ "mcpServers": { "okayed": { "command": "npx", "args": ["-y", "okayed", "mcp"] } } }` to their MCP settings.
`npx okayed rules ITMS-90717` looks a rule up by ID, store error code, guideline or words.

## What it checks today

### iPhone, iPad and Mac (shared Apple rules)

| Rule | What | Severity |
|---|---|---|
| SCAN-001 | Some checks couldn't run, so the result is incomplete (all platforms) | warning |
| SEC-001 | Secret key inside the app (Stripe, OpenAI, AWS, Supabase service_role…; all platforms) | warning |
| IOS-PERM-001 | Protected resource used without a purpose string (ITMS-90683) | blocker |
| IOS-PERM-002 | Purpose string is empty, a placeholder, or too vague | warning |
| IOS-PERM-003 | Purpose string for a resource the app doesn't seem to use | info |
| IOS-PRIV-001 | App has no privacy manifest (PrivacyInfo.xcprivacy) (ITMS-91053) | blocker |
| IOS-PRIV-002 | Required-reason API used but not declared in the privacy manifest (ITMS-91053) | blocker |
| IOS-PRIV-003 | Commonly used SDK ships without a privacy manifest (ITMS-91061) | blocker |
| IOS-PRIV-004 | Tracking SDK without App Tracking Transparency set up | warning |
| IOS-PRIV-005 | Data the build collects is missing from the App Store privacy label | blocker |
| IOS-ACCT-001 | Account creation without in-app account deletion | warning |
| IOS-LOGIN-001 | Social login without an equivalent privacy-focused login | warning |
| IOS-AI-001 | Data sent to a third-party AI without a consent screen | warning |
| IOS-EXP-001 | Export compliance key missing (ITSAppUsesNonExemptEncryption) | info |
| IOS-META-001 | App Store listing text problems | warning |
| IOS-SDK-001 | Built with an SDK older than App Store Connect accepts (ITMS-90725) (iPhone/iPad only) | blocker |
| IOS-DEMO-001 | App has a sign-in, but no demo account for App Review | warning |
| IOS-PRIV-006 | Privacy policy link missing from the listing or the app | warning |
| IOS-IAP-001 | In-app purchases without a way to restore them | warning |
| IOS-BG-001 | Background mode declared but not used (iPhone/iPad only) | warning |
| IOS-UGC-001 | User-generated content without report and block tools | warning |
| IOS-PLIST-001 | Info.plist value App Store Connect rejects: version, launch screen, iPad orientations, icon (ITMS-90060/90474/90475/90713) (iPhone/iPad only) | blocker |
| IOS-ICON-001 | App Store icon missing, wrong size or transparent (ITMS-90704/90717) (iPhone/iPad only) | blocker |
| IOS-WEB-001 | Uses UIWebView (ITMS-90809) (iPhone/iPad only) | blocker |
| IOS-BUILD-001 | Simulator code, or a development / ad hoc build (ITMS-90087) (iPhone/iPad only) | blocker |

On macOS these use the Mac purpose-string keys (e.g. `NSLocationUsageDescription`), and the required-reason API
rules stand down: Apple asks for those declarations on iOS, iPadOS, tvOS, visionOS and watchOS only.

### Mac App Store

| Rule | What | Severity |
|---|---|---|
| MAC-SBX-001 | App Sandbox is not enabled (ITMS-90296) | blocker |
| MAC-SBX-002 | Uses App Sandbox temporary-exception entitlements | warning |
| MAC-SBX-003 | Sandbox entitlements don't match what the app uses | warning |
| MAC-SELF-001 | Bundles an installer or kext, or installs outside its container | blocker |
| MAC-CODE-001 | Runs or loads code that isn't part of the app | warning |
| MAC-UPD-001 | Includes its own auto-updater | blocker |
| MAC-SIGN-001 | Code isn't signed, or is signed by different teams | blocker |
| MAC-LOGIN-001 | Starts at login without the approved API or the user's consent | warning |
| MAC-META-001 | Mac listing mentions other platforms, or screenshots aren't a Mac size | warning |

### Mac apps sold outside the store (Developer ID)

| Rule | What | Severity |
|---|---|---|
| MAC-DIST-001 | Hardened Runtime is off (outside the store) | blocker |
| MAC-DIST-002 | Not signed with Developer ID and a secure timestamp (outside the store) | blocker |
| MAC-DIST-003 | Other notarization problems (debug entitlement, old SDK, no stapled ticket) | blocker |

Okayed picks the Mac rule set from, in order: `--distribution app-store|direct` (or `--outside-store`),
`.okayed/config.json` (`{ "distribution": "direct" }`), the app's signing certificate (Developer ID means direct), else the Mac App Store.
Code signatures, entitlements, Hardened Runtime and timestamps are read straight from the binaries, so no Mac is needed:
it runs the same on Linux CI. Electron apps' own JavaScript (`app.asar`) is searched too, and iPad apps with Mac Catalyst get a macOS report as well.

### Android

| Rule | What | Severity |
|---|---|---|
| AND-SDK-001 | targetSdkVersion below Google Play's requirement (Play Console: target API level) | blocker |
| AND-SDK-002 | Next target API deadline is within 90 days | info |
| AND-FGS-001 | Foreground service type or permission missing | blocker |
| AND-PERM-001 | Sensitive permission needs a Play Console declaration | warning |
| AND-PERM-002 | Permission declared but not used | info |
| AND-BILL-001 | Google Play Billing Library is too old (Play Console: Billing Library version) | blocker |
| AND-16KB-001 | Native libraries not aligned for 16 KB memory pages (Play Console: 16 KB page size) | blocker |
| AND-DS-001 | Data the build collects is missing from the Google Play Data safety form | blocker |
| AND-AI-001 | Generative AI without an in-app way to report content | warning |
| AND-ACCT-001 | Account creation without in-app account deletion | warning |
| AND-UGC-001 | User-generated content without report and block tools | warning |
| AND-MAN-001 | Missing android:exported, or a debuggable build | blocker |
| AND-64BIT-001 | 32-bit native code without its 64-bit version | blocker |

IOS-PRIV-005 and AND-DS-001 compare the build with what you declared to the store. Neither store has an
API that can read these declarations, so keep a copy next to your project (or add it in the dashboard):

- `.okayed/app-privacy.json`: your App Store privacy label, e.g. `{ "collectsData": true, "dataTypes": ["Device ID", "Crash Data"] }`
  (names as shown in App Store Connect), or the JSON fastlane's `download_app_privacy_details_from_app_store` writes.
- `.okayed/data-safety.csv`: Play Console → App content → Data safety → Export to CSV, unchanged.

A type listed in an SDK's own privacy manifest is a certain blocker; one we know from the SDK vendor's docs is
a likely blocker; one implied only by a permission is a warning (on-device use doesn't count as collection).

Run `npx okayed --rules` for the full list. Deadlines and API levels live in
`packages/core/src/config/policy.json`, not in rule code.

## Options

```
-f, --format    text | json | markdown | sarif | junit
-o, --output    write report to a file
    --sarif     also write SARIF (GitHub code scanning)
-p, --platform  ios | macos | android
    --distribution  app-store | direct   (macOS; --outside-store is the same as direct)
    --fail-on   blocker | warning | never
    --disable   IOS-EXP-001,AND-PERM-001
    --upload    send results (never code) to your dashboard; needs OKAYED_TOKEN and OKAYED_API_URL
```

## Develop

```bash
pnpm install
pnpm build
pnpm test
node packages/cli/dist/index.js fixtures/ios-fail
```

Dashboard (`apps/web`, Next.js + Supabase): copy `apps/web/.env.example` to `apps/web/.env.local`, apply `supabase/migrations/`, then
`pnpm --filter @okayed/web dev` and open http://localhost:3010. Database tests (RLS, upload API) run in-process with PGlite; no Docker needed.

Structure: `apps/web` (dashboard + upload API), `packages/core` (parsers + rules, no network), `packages/cli`, `packages/action` (GitHub Action; commit `dist/` after building), `fixtures/` (pass/fail sample apps),
`rules-db/` (rule seed for the database), `docs/STRATEGY.md` (competitors and product decisions), `docs/PRE-LAUNCH.md` (what to do before going live).

> Okayed reduces rejection risk. It can't guarantee approval.
