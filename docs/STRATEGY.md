# ShipCheck — Competitor Research & Strategy Changes

_Researched 2026-11-22. Re-check prices and rules each quarter._

## 1. The competitors (what actually exists today)

| Tool | Platforms | How it checks | CI | Price | Weak spot |
|---|---|---|---|---|---|
| **appstore-precheck** (GitHub Action, MIT) | iOS only | Greps source + an LLM "deep review" | Yes, SARIF | Free | iOS only. Source greps cause false alarms. Accuracy measured only on its own fixtures. |
| **App Store Compliance Playbook** (mjmirza) | iOS + Android + cross-platform | Python scripts + docs, 124 patterns | Exit codes, agent hooks | Free under $20M revenue, then royalty | Custom licence, setup friction, keyword-based. A playbook, not a product. |
| **Push My App** | iOS + Android | "Pre-flight scanner" on uploaded binary (black box) | No | Free starter, paid tiers | Listing manager first. Wants your ASC key + Play service account. No published rule list. |
| **AcceptMyApp** | iOS only | LLM + RAG over guidelines, rejection reply drafting | No | €29 one-time / €149 per year | AI decides findings (not deterministic). No CI, no binaries. |
| **AppDrift checker** | iOS + Android | Metadata only (16 checks) | No | Free (paid 30-rule audit) | Shallow: never looks at the build. |
| **LogicLine skill** | iOS only | Bash grep + Claude | No | Free | Needs Claude Code to run. Not a product. |

**What this tells us**
1. The free, open-source iOS scanner space is already crowded. We **cannot** win by charging for a basic iOS CLI.
2. Nobody does all of **deterministic rules + binary parsing + iOS/macOS/Android + CI + a team dashboard**.
3. Nobody compares **the build against what was declared in the store** in a reliable way. Every competitor says this stays "manual".
4. Nobody publishes a **verified accuracy number** based on real store outcomes.
5. AcceptMyApp shows people **will pay** for rejection-reply help (€29–149).

## 2. Changes I made to the spec (and why)

### A. Open-core: CLI + Action are free and open source (MIT)
_Spec said: free tier = 1 app._
Free OSS scanners already exist, so a closed paid CLI loses on day one. Instead the **scanner core, CLI and GitHub Action are free and open source**. That gets us GitHub stars, trust (developers can read every rule), and distribution. We charge for what the free tools can't do:
- the team dashboard and scan history across many apps (agencies)
- build-vs-store-declaration comparison (needs store connections)
- AI explain/fix and Resolution Center reply drafting
- Slack/email deadline alerts, and the "rule affects your app" feed
- the private rules feed built from real rejections (updated weekly, no CLI upgrade needed)

### B. "Remote rules" so the database is the moat
The CLI ships with built-in rules. Logged-in users also get the **latest rule config and deadline numbers fetched from our API** (signed JSON, cached, works offline). Deadline changes reach every customer the same day without an npm release. This also covers the spec's "no hardcoding" rule.

### C. Evidence on every finding
Every finding shows *why* it fired: file + line, or the exact plist key / manifest entry / SDK signature that matched. Plus confidence and the official link. This answers competitors' biggest weakness (false alarms with no explanation).

### D. Apple ITMS error codes as first-class
Apple's automated emails use codes like **ITMS-91053** (missing required-reason API declaration) and **ITMS-91061** (SDK missing privacy manifest). Each rule lists the ITMS code it prevents, so developers can search for the email they received and find our rule.

### E. New rules added to Phase 1 (high value, fully deterministic)
- **AND-16KB-001** — native `.so` libraries not aligned for 16 KB pages. Play blocks updates that don't support 16 KB page sizes from **Feb 1, 2027** (date kept in config). Many apps with native SDKs will be hit, and the check is 100% certain from the ELF header.
- **AND-BILL-001** moved earlier: Play Billing Library **v8+** has been required since **Aug 31, 2026**. Detectable from the manifest meta-data `com.google.android.play.billingclient.version`.

### F. Readiness score
Each scan gets a 0–100 **Ship Score** plus a GREEN / YELLOW / RED verdict. One number fits PR comments, dashboards and agency client reports.

### G. Pricing (adjusted)
| Plan | Price | For |
|---|---|---|
| Open source | $0 | CLI + Action, all built-in rules, local only |
| Pro | $29/mo ($24 yearly) | 5 apps, dashboard, store comparison, 200 AI explanations, remote rules |
| Agency | $149/mo ($124 yearly) | 30 apps, team, Slack alerts, white-label PDF reports for clients |
| Enterprise | custom | unlimited, SSO, self-hosted |
| Rejection Rescue | $19 one-time | Paste a rejection, get a root cause + fix + reply draft (competes with AcceptMyApp's €29) |

White-label client reports are a big reason agencies pay, so I added them to Agency.

## 3. Verified rule facts (sources)

- Apple "commonly used SDKs" list (103 entries, no enforcement date stated) — https://developer.apple.com/support/third-party-SDK-requirements
- Required-reason API categories: FileTimestamp, SystemBootTime, DiskSpace, ActiveKeyboards, UserDefaults — https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api (page is JS-rendered; reason codes taken from Apple's docs, re-check by hand)
- Play target API (Aug 31, 2026): phone/tablet 36, Wear OS + Automotive 35, TV + XR 34; extensions until Nov 1, 2026 — https://developer.android.com/google/play/requirements/target-sdk
- Play Billing Library v8+ required from Aug 31, 2026 — https://developer.android.com/google/play/billing/deprecation-faq
- Foreground service types required from Android 14 (API 34) — https://developer.android.com/develop/background-work/services/fgs/service-types
- 16 KB page size: updates blocked from Feb 1, 2027 — https://developer.android.com/guide/practices/page-sizes
