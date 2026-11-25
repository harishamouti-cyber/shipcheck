# Before going live

Everything below is a one-time step for the real launch. Nothing here has been run yet.

## 1. Remove the test data

All demo apps, scans, declarations and "what did the store decide?" results were made in the QA
organization **Northwind Studio** (`northwind-studio`), by the QA account `qa-owner@shipcheck.test`.
Deleting that organization removes all of it in one go: apps, scans, findings, store declarations,
store connections and scan outcomes are deleted with it (`on delete cascade`).

What's in it today:

| From | Test data |
|---|---|
| Phase 3 | Broken Demo, Broken Android Demo (CLI uploads) |
| Phase 5 | 2 scan outcomes. The landing page hides its accuracy line until 20 results exist, so these don't show. |
| Phase 6 | Receipts Demo (Phase 6), Run Tracker (Phase 6), one store declaration each |
| Phase 8 | com.example.storybook (2 Flutter .aab uploads) |
| Phase 9 | org.p0deje.Maccy (4 Mac uploads), dev.zed.Zed (1 browser scan) |

Phase 5 also added two rows outside the org: one approved public rejection story (from
microsoftconnect/ms-intune-app-sdk-ios#713) and a rule spec `IOS-ENT-001`. Keep them if you want the
rules desk to start with an example. Otherwise remove them too.

Run in the Supabase SQL editor of the production project (`shipcheck-app`; Supabase project names can stay as they are):

```sql
begin;
-- Everything in the QA organization (cascades to apps, scans, findings, declarations, outcomes, AI usage).
delete from public.organizations where slug = 'northwind-studio';
-- Optional: the Phase 5 examples outside the org.
-- delete from public.rejections where source = 'public' and source_url like 'https://github.com/microsoftconnect/ms-intune-app-sdk-ios/issues/713%';
-- delete from public.rule_specs where proposed_rule_id = 'IOS-ENT-001';
commit;
```

Then decide on the QA account itself. It is staff (`private.platform_admins`). Remove that row, and
delete the user in Supabase → Authentication, if no one should keep using it.

## 2. Settings for the live dashboard

| Setting | What to set |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The production Supabase project |
| `NEXT_PUBLIC_APP_URL` | The public https address of the dashboard |
| `STORE_CREDENTIALS_KEY` | `openssl rand -base64 32`, stored once and never changed. Changing it makes saved App Store Connect keys unreadable, and users then have to reconnect. |
| `AI_PROVIDER` + keys | `openai-compatible` (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`) or `anthropic` (`ANTHROPIC_API_KEY`). Without one, the AI buttons say AI isn't set up. Pass/fail never depends on AI. |

## 3. Things that need your decision (they cost money or create accounts)

- **Sign-up emails.** Supabase's built-in mailer only sends to the project team. Real users need an SMTP
  provider (e.g. Resend or Postmark) under Supabase → Authentication → SMTP.
- **Hosting** for `apps/web` (e.g. Vercel's free plan). Builds dropped into the dashboard are scanned in the
  browser and only the results (a few KB) are sent, so the 4.5 MB request limit doesn't matter.
- **The paused, unused Supabase project `shipcheck`** (`wpqmmbxjpornrulhfnwt`). It is safe to delete once you agree.
- **Payments (Polar)**: plans, limits, checkout, webhooks, Slack alerts and report branding are built. To switch payments on:
  1. Create a free account at sandbox.polar.sh (test money) and later at polar.sh (real money; identity and payout details, Pakistan is on
     Polar's payout list). Polar charges 5% + 50¢ per sale on its free plan, +1.5% for non-US cards.
  2. Settings → Developers → new access token, then `POLAR_ACCESS_TOKEN=... node scripts/polar-setup.mjs sandbox` (or `production`).
  3. Add everything in `apps/web/.env.polar.local` to Vercel → Settings → Environment Variables, and redeploy.
  4. Buy Pro with card 4242 4242 4242 4242 in the sandbox, then cancel it, before switching to production.
- The Agency plan promises 1,000 AI requests a month: move to a paid AI plan before selling it (runcrate's free allowance is limited).

## 4. Publish the CLI and the Action

- npm: publish `packages/cli` as `okayed` (the scanner is bundled into it), so `npx okayed` works for everyone.
- GitHub Action: publish `packages/action` (with its committed `dist/`) to a public `useokayed/action`
  repository (GitHub organization `useokayed`) and tag `v1`. The docs already use `useokayed/action@v1`.

> Okayed reduces rejection risk. It can't guarantee approval.
