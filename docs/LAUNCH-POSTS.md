# Launch posts (drafts)

Post these yourself from your own accounts. Edit freely; keep the numbers true.
Links: npm `okayed` · github.com/useokayed/action · demo PR: github.com/useokayed/okayed-demo/pull/1

## Show HN

**Title:** Show HN: Okayed – catch App Store and Google Play rejections from your build, in CI

**Text:**
I kept losing days to App Store rejections for things a script could have caught: a missing camera permission text,
an undeclared privacy-manifest API, Sparkle left in a Mac App Store build, a Play foreground service without its type.

Okayed reads your project or the built app (.ipa, .apk, .aab, Mac .app/.pkg) and checks it against 43 rules from the
App Review Guidelines and Google Play policy. Plain code decides every pass/fail; each finding shows the file and line,
says "certain" or "likely", and links the exact Apple or Google rule. It parses binaries and code signatures itself,
so it runs on Linux CI with no Mac.

    npx okayed ./MyApp
    npx okayed fix ./MyApp --write   # fixes the privacy manifest / Android permissions it can

There's a GitHub Action that comments on each PR (demo: github.com/useokayed/okayed-demo/pull/1). MIT licensed.
It lowers rejection risk; it can't guarantee approval. I'd love to hear which rejections it missed for you.

## Reddit (r/iOSProgramming, r/androiddev, r/FlutterDev, r/reactnative, r/macapps)

**Title:** I built a free tool that checks your app against App Store / Play rules before you submit

Body: the Show HN text, shortened to the first two paragraphs plus the two commands. Mention the platform the sub
cares about first (Flutter/RN: both stores from one repo; r/macapps: sandbox, Sparkle, notarization checks).
Read each subreddit's self-promotion rules before posting.

## X / Bluesky thread

1. Got rejected by App Review for a missing permission string again? I built Okayed: `npx okayed ./MyApp` finds rejection risks before you submit. iOS, macOS, Android. Free & open source.
2. It reads the real build: binaries, entitlements, code signatures, privacy manifests. No Mac needed, runs on Linux CI.
3. Every finding = file + line + the exact Apple/Google rule, and whether it's certain or likely. AI never decides pass/fail.
4. `npx okayed fix --write` fixes what's safe (privacy manifest, Android FGS permissions) and lists the rest.
5. GitHub Action comments on every PR: useokayed/action@v1. Demo PR → github.com/useokayed/okayed-demo/pull/1

## Product Hunt

**Tagline (60 chars):** Catch App Store & Google Play rejections before you submit
**Description:** Okayed checks your iOS, macOS and Android app against 43 App Review and Play policy rules, from your
project or the built app. Every finding shows the file, the line and the official rule. Free CLI and GitHub Action;
auto-fixes the safe stuff; agencies get client-ready reports.
**First comment:** the story from the Show HN post, plus what's next (dashboard, store-declaration checks, alerts).

## When to post
- Tuesday to Thursday, morning US Eastern time, for HN and Product Hunt.
- Be around for the first few hours to answer questions; fix reported false alarms fast and say so in the thread.
