# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Two audiences with equal weight:
- **Agencies and mobile teams** that ship many apps (often for clients) to the App Store and Google Play. They lose days to rejections and want one place to see every app's readiness, scan history, and team access.
- **Solo iOS/Android developers** who want to get one app approved without surprises. They start with the free, open-source CLI and GitHub Action.

## Product Purpose
Okayed checks iOS, macOS and Android apps against App Store and Google Play rules before submission, so teams don't lose days to a rejection. It runs in CI on every pull request, from the CLI, or on an uploaded .ipa/.apk. Success: a developer sees exactly what would get them rejected, why, where, and how to fix it, before Apple or Google does.

## Positioning
- Deterministic code rules decide pass/fail, never AI. Every finding carries evidence (file and line, or the exact plist key / manifest entry / SDK), a confidence level (certain / likely), the guideline, Apple ITMS / Play error codes, and the official source link.
- iOS, macOS and Android in one tool, running in CI rather than as a tool you must remember to open.
- Open core: scanner, CLI and GitHub Action are free and MIT. Paid: team dashboard, store-declaration comparison, AI explanations, alerts, white-label PDF reports.

## Operating Context
Developers run `npx okayed` locally, or the GitHub Action posts one self-updating PR comment per app. Results can be uploaded (opt-in, results only, never source code) to the dashboard with an organization API token. Browser uploads of .ipa/.apk are scanned on the server and the binary is deleted immediately after.

## Capabilities and Constraints
- Ship Score 0–100 and a GREEN / YELLOW / RED verdict per scan; severities blocker / warning / info.
- Organizations with owner / admin / member roles; apps; scan history; API tokens.
- Store deadlines and API levels live in config, not code.
- Pricing (docs/STRATEGY.md §G): Open source $0; Pro $29/mo ($24 yearly); Agency $149/mo ($124 yearly); Enterprise custom; Rejection Rescue $19 one-time. Plans and limits are enforced in the database; payments run through Polar once its keys are set.
- Not yet built: SSO, self-hosted runner, Rejection Rescue checkout.

## Brand Commitments
- Name: Okayed. Plain-English voice, no hype, no false certainty.
- Required disclaimer: "Okayed reduces rejection risk. It can't guarantee approval."

## Evidence on Hand
- Real rules (README table, `packages/core/src/rules/`), real findings from `fixtures/` sample apps, real ITMS codes (ITMS-90683, ITMS-91053, ITMS-91061).
- No customers, testimonials, logos, accuracy numbers or press yet. Never fabricate them; sample output is labeled as sample data.

## Product Principles
1. Prove, don't claim: show the evidence behind every verdict.
2. Never overstate certainty: confidence and source link on every finding.
3. Results, not code: nothing leaves the developer's machine unless they opt in.
4. One tool for every store the team ships to.
