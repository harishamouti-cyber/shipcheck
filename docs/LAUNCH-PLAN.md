# Launch plan

_Written 2026-11-23. Costs are list prices found that day; check them before paying._

## 0. The name (decide first)

"ShipCheck" is already in use by others:
- npm `shipcheck`: a competing App Store rejection scanner for React Native apps.
- npm `@shipcheck/core` and getshipcheck.com: a security scanner also called ShipCheck.
- The GitHub user `shipcheck`.
- shipcheck.io, .ai, .dev and .app are all registered.

Launching under that name means confused customers, a fight over search results, and a real
trademark risk. Pick the final name **before** anything goes public. Renaming the code takes about an hour.

| Option | npm | GitHub | Domains free | Notes |
|---|---|---|---|---|
| **StoreProof** (recommended) | free | free | storeproof.dev, .app, .io, getstoreproof.com | Fits the "proof" design and the Ship Score. The name is used by two unrelated small products (a receipt tracker and a Shopify price checker), not in developer tools. |
| ShipCheck (keep) | taken by a competitor | taken | none | Would need another npm name (e.g. `@yourorg/shipcheck`) and a domain like getshipcheck.app. |
| Your own idea | | | | I'll check it the same way. |

Before you commit to a name, run a quick trademark search (USPTO / EUIPO) or ask a lawyer.

## 1. What launch needs (and what it costs)

| Piece | Recommended | Cost | Why |
|---|---|---|---|
| Domain | <name>.dev | ≈ $12–15 / year | Home of the website and dashboard. |
| Database + login | Supabase **Pro** (the existing `shipcheck-app` project) | ≈ $25 / month | Free projects pause when idle and have no backups. |
| Dashboard hosting | **Railway** (one always-on server) | ≈ $5 / month plus usage | Build uploads go up to 500 MB. Vercel caps uploads at 4.5 MB, so it would need a different upload design first. |
| Sign-up emails | **Resend** connected to Supabase | free up to 3,000 / month (100 / day) | Supabase's built-in mailer only sends to your own team. |
| AI for "Explain & fix" | OpenAI-compatible provider (runcrate free tier) or Claude | free to start | Already supported. Pass/fail never uses AI. |
| npm account | for `npx <name>` | free | How developers install the CLI. |
| GitHub organization | for the public Action repo | free | Needed for the GitHub Marketplace listing. |
| Payments (Phase 7) | Stripe | 2.9% + 30¢ per charge | On hold. Launch free first, add paid plans once people use it. |

**Monthly total at launch: about $30, plus the domain.**

## 2. Steps, in order

| # | Step | Who |
|---|---|---|
| 1 | Pick the name (section 0). | You |
| 2 | Rename the code, website and docs to it. | Me |
| 3 | Buy the domain. | You |
| 4 | Create the npm account and the GitHub organization (both free, both with 2-factor login). | You |
| 5 | Get the CLI ready to publish (package details, README for npm). Put the GitHub Action in its own public repository, ready for the Marketplace. The scanner, CLI and Action are open source (MIT), as the strategy says; the dashboard stays private. | Me |
| 6 | Publish to npm and the Marketplace (one command each once you're signed in; I can walk you through it). | You, with me |
| 7 | Add hosting config for Railway. Upgrade Supabase to Pro. Connect Resend. Set the live settings from `docs/PRE-LAUNCH.md`. | You make the accounts and pay; I set them up |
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
