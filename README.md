# ShipCheck

**Catch App Store and Google Play rejections before you submit.**
iOS, macOS and Android, all in one tool, running in your CI on every pull request.

```bash
npx shipcheck ./MyApp            # Xcode, Android, Flutter or React Native project
npx shipcheck build/MyApp.ipa    # or a built .ipa / .apk / .aab
```

- **Code rules decide, not AI.** Every pass/fail comes from a plain, readable rule. No guessing.
- **Shows its evidence.** Each finding lists the file and line, how sure we are (`certain` / `likely`), and the official Apple or Google link.
- **Stays on your machine.** The CLI scans locally and uploads nothing unless you pass `--upload` (results only, never code).
- **Exit code 1 on blockers**, so CI fails before the store does.

## GitHub Action

```yaml
# .github/workflows/shipcheck.yml
on: [pull_request]
permissions: { contents: read, pull-requests: write, security-events: write }
jobs:
  shipcheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: shipcheck/action@v1
```

One self-updating PR comment per app, inline annotations, code-scanning alerts, and a failed check on blockers.
See [packages/action](packages/action/README.md).

## What it checks today

| Rule | What | Severity |
|---|---|---|
| IOS-PERM-001 | Code asks for camera/location/contacts/… but the Info.plist purpose string is missing (ITMS-90683) | blocker |
| IOS-PERM-002 | Purpose string empty, placeholder, or vague | warning |
| IOS-PRIV-001 | No app privacy manifest (PrivacyInfo.xcprivacy), or it isn't in the build | blocker |
| IOS-PRIV-002 | Required-reason API used (UserDefaults, file timestamps, boot time, disk space, keyboards) but not declared (ITMS-91053) | blocker |
| IOS-PRIV-003 | SDK on Apple's list ships no privacy manifest (ITMS-91061) | blocker |
| IOS-PRIV-005 | Data the build collects (privacy manifests, known SDKs) is missing from the App Store privacy label | blocker |
| IOS-EXP-001 | `ITSAppUsesNonExemptEncryption` missing | info |
| IOS-META-001 | Listing mentions Android, placeholder text, over-length fields, bad URLs | warning |
| AND-SDK-001 | targetSdk below Play's requirement for the form factor | blocker |
| AND-FGS-001 | Foreground service missing its type or FOREGROUND_SERVICE_* permission | blocker |
| AND-PERM-001 | Sensitive permission needs a Play Console declaration | warning |
| AND-BILL-001 | Play Billing Library older than the required version | blocker |
| AND-16KB-001 | 64-bit native libraries not 16 KB page aligned | warning → blocker on 2027-02-01 |
| AND-DS-001 | Data the build collects (known SDKs, permissions) is missing from the Play Data safety form | blocker |

IOS-PRIV-005 and AND-DS-001 compare the build with what you declared to the store. Neither store has an
API that can read these declarations, so keep a copy next to your project (or add it in the dashboard):

- `.shipcheck/app-privacy.json`: your App Store privacy label, e.g. `{ "collectsData": true, "dataTypes": ["Device ID", "Crash Data"] }`
  (names as shown in App Store Connect), or the JSON fastlane's `download_app_privacy_details_from_app_store` writes.
- `.shipcheck/data-safety.csv`: Play Console → App content → Data safety → Export to CSV, unchanged.

A type listed in an SDK's own privacy manifest is a certain blocker; one we know from the SDK vendor's docs is
a likely blocker; one implied only by a permission is a warning (on-device use doesn't count as collection).

Run `npx shipcheck --rules` for the full list. Deadlines and API levels live in
`packages/core/src/config/policy.json`, not in rule code.

## Options

```
-f, --format    text | json | markdown | sarif
-o, --output    write report to a file
    --sarif     also write SARIF (GitHub code scanning)
-p, --platform  ios | android
    --fail-on   blocker | warning | never
    --disable   IOS-EXP-001,AND-PERM-001
    --upload    send results (never code) to your dashboard; needs SHIPCHECK_TOKEN and SHIPCHECK_API_URL
```

## Develop

```bash
pnpm install
pnpm build
pnpm test
node packages/cli/dist/index.js fixtures/ios-fail
```

Dashboard (`apps/web`, Next.js + Supabase): copy `apps/web/.env.example` to `apps/web/.env.local`, apply `supabase/migrations/`, then
`pnpm --filter @shipcheck/web dev` and open http://localhost:3010. Database tests (RLS, upload API) run in-process with PGlite; no Docker needed.

Structure: `apps/web` (dashboard + upload API), `packages/core` (parsers + rules, no network), `packages/cli`, `packages/action` (GitHub Action; commit `dist/` after building), `fixtures/` (pass/fail sample apps),
`rules-db/` (rule seed for the database), `docs/STRATEGY.md` (competitors and product decisions).

> ShipCheck reduces rejection risk. It can't guarantee approval.
