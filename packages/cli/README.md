# Okayed

**Catch App Store, Mac App Store and Google Play rejections before you submit.**

```bash
npx okayed ./MyApp              # Xcode (iOS / macOS), Android, Flutter, React Native or Expo project
npx okayed build/MyApp.ipa      # or a built .ipa, .apk, .aab, Mac .app / .zip, or .pkg
npx okayed fix ./MyApp --write  # fix what's safe to fix (privacy manifest, Android permissions)
npx okayed init                 # add the GitHub Action to your repo
```

- **Plain rules decide; AI never does.** Every finding names the file and line, says whether it's `certain` or `likely`, and links to Apple's or Google's rule.
- **Reads your real build.** It checks binaries, code signatures, entitlements and privacy manifests for iPhone, Mac and Android, with no Mac needed.
- **Runs on your machine.** Nothing is uploaded unless you pass `--upload`, and then only the results, never your code.
- **Exits 1 on blockers**, so your CI fails before the store does.

Run `npx okayed --rules` for the full rule list, and `npx okayed --help` for options.

> Okayed reduces rejection risk. It can't guarantee approval.
