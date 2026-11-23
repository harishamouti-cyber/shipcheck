# Launch plan

_Written 2026-11-23. Costs are list prices found that day; check them before paying._

## 0. The name: Okayed (chosen 2026-11-24)

The product was first called ShipCheck. That name is taken: npm `shipcheck` is a competing App Store
scanner, `@shipcheck/core` and getshipcheck.com are another "ShipCheck", and every ShipCheck domain is
registered. So the product is now **Okayed**.

| Where | Name | Status (checked 2026-11-24) |
|---|---|---|
| Install command | `npx okayed` (npm package `okayed`) | free |
| Website | **okayed.dev** (or useokayed.com) | free, to buy |
| GitHub organization | **useokayed** (`okayed` is a taken user name) | free |
| GitHub Action | `useokayed/action@v1` | ready once the org exists |

Before buying the domain, run a quick trademark search (USPTO / EUIPO) for "Okayed" in software.

## 1. The free setup

Everything except the domain can run free. A domain costs about $10–15 a year and is worth it: email providers need one to send sign-up emails.

| Piece | Free option | Limits to know |
|---|---|---|
| Website + dashboard | **Vercel Hobby** | Free plan is for non-commercial use: fine while the product is free, move to Pro ($20/mo) when paid plans start. Requests are capped at 4.5 MB, which is why builds will be scanned in the browser (next row). |
| Build uploads | **Scan in the browser** (built ✓) | The scanner is pure TypeScript, so it can run on the user's computer. No upload limit and no server cost, and the build never leaves the user's machine. Only the results are saved. |
| Database + login | **Supabase Free** (the existing project) | Pauses after 7 days with no activity; 500 MB database; no daily backups. Upgrade to Pro ($25/mo) when you have paying users. |
| Sign-up emails | **Resend Free** | 3,000 emails/month, 100/day. Needs your domain. |
| AI "Explain & fix" | runcrate free tier (OpenAI-compatible), or the built-in demo answers | Already supported. |
| CLI | **npm** | Free. |
| GitHub Action | **GitHub Marketplace** | Free; needs a public repository for the Action. |
| Payments | Stripe (later, Phase 7) | No monthly fee; 2.9% + 30¢ per charge. |

**Cost at launch: the domain only (about $10–15/year).** Paid upgrades come only once you have paying users.

## 2. Steps, in order

| # | Step | Who |
|---|---|---|
| 1 | Pick the name: **Okayed** ✓ | Done |
| 2 | Rename the code, website and docs to it. | Done |
| 3 | Buy the domain. | You |
| 4 | Create the npm account and the GitHub organization (both free, both with 2-factor login). | You |
| 5 | Get the CLI ready to publish (package details, README for npm). Put the GitHub Action in its own public repository, ready for the Marketplace. The scanner, CLI and Action are open source (MIT), as the strategy says; the dashboard stays private. | Me |
| 6 | Publish to npm and the Marketplace (one command each once you're signed in; I can walk you through it). | You, with me |
| 7 | In-browser scanning is built. Deploy to Vercel. Connect Resend to Supabase. Set the live settings from `docs/PRE-LAUNCH.md`. | You make the (free) accounts; I set them up |
| 8 | Clean the test data (`docs/PRE-LAUNCH.md` step 1). Do a full test in the browser on the live address. | Me |
| 9 | Launch week (see below). | You post; I draft |
| 10 | After the first users: Phase 7 (paid plans and alerts). | Later |

## 3. Launch week

Developers find tools like this through:
- Hacker News: "Show HN: open-source scanner that catches App Store / Play rejections from your build".
- Reddit: r/iOSProgramming, r/androiddev, r/FlutterDev, r/reactnative, r/macapps.
- Product Hunt.
- Indie Hackers.
- X/Twitter and Bluesky iOS developer circles.
- The GitHub Marketplace listing.

What to show:
1. One command finds the real problems in a real open-source app. Use a public one, with its maintainers' OK, or our sample apps.
2. `fix --write` fixes the privacy manifest.
3. The PR comment.
4. The client report for agencies.

Lead with what nobody else does:
- It reads the real build, for iPhone, Mac and Android.
- Every finding is right or labelled "likely", and links to Apple's or Google's rule.
- It fixes what's safe to fix.

I'll draft each post and the Product Hunt copy once the name is set.
