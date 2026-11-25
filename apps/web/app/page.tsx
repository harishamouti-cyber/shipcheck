import Link from "next/link";
import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import { BUILTIN_RULES } from "@okayed/core";
import { Button } from "@/components/ui/button";
import { CopyCommand } from "@/components/copy-command";
import { ControlStrip, LogoMark, SeverityMark, Wordmark } from "@/components/proof/marks";
import { ProofSheet } from "@/components/landing/proof-sheet";
import { publicAccuracyLine } from "@/lib/learning/public";

// The accuracy line is refreshed at most once an hour.
export const revalidate = 3600;

const RULES = BUILTIN_RULES.map((r) => ({
  id: r.id,
  platform: r.platform === "android" ? "Android" : r.platform === "all" ? "All" : "Apple",
  severity: r.severity,
  title: r.title,
  codes: r.storeCodes ?? [],
}));

const PLANS = [
  {
    name: "Free",
    price: "$0",
    cadence: "forever",
    for: "CLI + GitHub Action, every built-in rule, runs locally.",
    features: ["All built-in rules", "PR comments and annotations", "SARIF for code scanning", "MIT licensed"],
    cta: { label: "npx okayed", href: "#run" },
  },
  {
    name: "Pro",
    price: "$29",
    cadence: "per month · $24 billed yearly",
    for: "Solo developers and small teams.",
    features: ["5 apps in the dashboard", "Scan history and uploads", "Store declaration comparison", "200 AI explanations / month", "Remote rule updates (coming soon)"],
    cta: { label: "Start with Pro", href: "/signup" },
  },
  {
    name: "Agency",
    price: "$149",
    cadence: "per month · $124 billed yearly",
    for: "Agencies shipping client apps.",
    features: ["30 apps", "Team members and roles", "Reports for clients", "Slack deadline alerts (coming soon)"],
    cta: { label: "Start with Agency", href: "/signup" },
    featured: true,
  },
  {
    name: "Enterprise",
    price: "Custom",
    cadence: "",
    for: "Large portfolios and regulated teams.",
    features: ["Unlimited apps", "SSO (planned)", "Self-hosted runner (planned)"],
    cta: null,
  },
];

const ACTION_YAML = `- uses: useokayed/action@v1
  with:
    upload: true
    api-token: \${{ secrets.OKAYED_TOKEN }}
    api-url: https://your-dashboard`;

export default async function Landing() {
  const accuracy = await publicAccuracyLine();
  return (
    <div className="overflow-x-clip">
      {/* ------------------------------------------------ first viewport: the press field */}
      <section className="relative bg-cyan text-ink">
        <header className="relative z-20 mx-auto flex max-w-[1320px] items-center gap-6 px-4 py-5 sm:px-8">
          <Link href="/" aria-label="Okayed home">
            <Wordmark />
          </Link>
          <nav className="ml-auto hidden items-center gap-7 text-[15px] font-medium text-cyan-ink md:flex">
            <a href="#rules" className="hover:text-ink">Rules</a>
            <a href="#run" className="hover:text-ink">GitHub Action</a>
            <a href="#pricing" className="hover:text-ink">Pricing</a>
            <Link href="/login" className="hover:text-ink">Sign in</Link>
          </nav>
          <Button asChild size="md" className="ml-auto md:ml-0">
            <Link href="/signup">Start free</Link>
          </Button>
        </header>

        <div className="relative z-10 mx-auto grid max-w-[1320px] items-start gap-14 px-4 pb-20 pt-8 sm:px-8 lg:grid-cols-12 lg:gap-10 lg:pb-28 lg:pt-14">
          <div className="min-w-0 lg:col-span-5 lg:pt-6">
            <ControlStrip className="mb-8" />
            <h1 className="font-display text-[clamp(3rem,7vw,5.6rem)] font-extrabold leading-[0.9] tracking-[-0.035em]">
              Pull a proof before you ship.
            </h1>
            <p className="mt-7 max-w-[34rem] text-[19px] leading-[1.5] text-cyan-ink">
              Okayed reads your Xcode, Gradle, Flutter or Expo project, .ipa, .apk or .aab the way App Review will, and marks every rejection risk
              at the exact file and line. Plain code rules decide, not AI.
            </p>
            <div id="run" className="mt-9 flex max-w-[34rem] scroll-mt-24 flex-col gap-3 sm:flex-row">
              <CopyCommand command="npx okayed ./MyApp" className="flex-1" />
              <Button asChild variant="sheet" size="lg" className="h-[52px]">
                <Link href="/signup">
                  Open the dashboard <ArrowRight />
                </Link>
              </Button>
            </div>
            <p className="mt-5 text-[14px] text-cyan-ink">Free · iOS, macOS and Android · runs on every pull request</p>
          </div>

          <div className="min-w-0 lg:col-span-7 lg:pl-6 lg:pt-2">
            <ProofSheet />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ anatomy of a finding */}
      <section className="border-b border-rule bg-paper">
        <div className="mx-auto max-w-[1320px] px-4 py-24 sm:px-8 lg:py-32">
          <div className="grid gap-12 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 className="font-display text-[clamp(2.2rem,4vw,3.4rem)] font-extrabold leading-[0.95] tracking-[-0.03em]">
                Every mark comes with its evidence.
              </h2>
              <p className="mt-6 max-w-[30rem] text-[17px] leading-[1.6] text-ink-2">
                Okayed shows why each finding fired, how sure it is, and where Apple or Google wrote the rule,
                so you can fix it in minutes or decide it doesn&apos;t apply.
              </p>
            </div>
            <dl className="grid gap-px overflow-hidden rounded-[4px] border border-rule bg-rule sm:grid-cols-2 lg:col-span-8">
              {[
                ["Evidence", "Demo/Scanner.swift:9", "The file and line, or the exact plist key, manifest entry or SDK version that matched."],
                ["Confidence", "certain · likely", "Certain when the build proves it. Likely when a rule infers it. Never false certainty."],
                ["Store code", "ITMS-90683", "The code from Apple's rejection email or Play Console, so you can search the error you got."],
                ["Source", "developer.apple.com", "A link to the official guideline on every finding. The rule's last-verified date is tracked."],
                ["Fix", "Add NSCameraUsageDescription", "A concrete change, written for the person who has to make it."],
                ["Verdict", "Ship Score 0–100", "One number and GREEN / YELLOW / RED for PR comments, dashboards and client reports."],
              ].map(([term, sample, body]) => (
                <div key={term} className="bg-sheet p-6">
                  <dt className="font-mono text-[11px] font-semibold tracking-[0.1em] text-ink-3 uppercase">{term}</dt>
                  <dd>
                    <p className="mt-3 font-mono text-[15px] text-ink">{sample}</p>
                    <p className="mt-2 text-[15px] leading-[1.55] text-ink-2">{body}</p>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ the rule sheet */}
      <section id="rules" className="scroll-mt-10 bg-sheet">
        <div className="mx-auto max-w-[1320px] px-4 py-24 sm:px-8 lg:py-32">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <h2 className="max-w-[36rem] font-display text-[clamp(2.2rem,4vw,3.4rem)] font-extrabold leading-[0.95] tracking-[-0.03em]">
              The rules that reject the most builds.
            </h2>
            <p className="max-w-[28rem] text-[17px] leading-[1.6] text-ink-2">
              Plain code, each rule linked to the official page it comes from. Deadlines and API levels live in config, so policy changes are quick to ship.
            </p>
          </div>
          <div className="relative mt-12 overflow-x-auto rounded-[4px] border border-ink">
            <table className="w-full min-w-[720px] border-collapse text-left text-[15px]">
              <thead>
                <tr className="border-b border-ink bg-paper font-mono text-[11px] tracking-[0.1em] text-ink-2 uppercase">
                  <th className="w-12 py-3 pl-4 font-semibold" scope="col"><span className="sr-only">Severity</span></th>
                  <th className="py-3 pr-4 font-semibold" scope="col">Rule</th>
                  <th className="py-3 pr-4 font-semibold" scope="col">What it catches</th>
                  <th className="py-3 pr-4 font-semibold" scope="col">Store</th>
                  <th className="py-3 pr-4 font-semibold" scope="col">Codes</th>
                </tr>
              </thead>
              <tbody>
                {RULES.map((r) => (
                  <tr key={r.id} className="border-b border-rule last:border-0 hover:bg-paper">
                    <td className="py-3 pl-4"><SeverityMark severity={r.severity} /></td>
                    <td className="py-3 pr-4 font-mono text-[13px] font-semibold whitespace-nowrap">{r.id}</td>
                    <td className="py-3 pr-4 text-ink">{r.title}</td>
                    <td className="py-3 pr-4 text-ink-2">{r.platform}</td>
                    <td className="py-3 pr-4 font-mono text-[12.5px] text-ink-2">{r.codes.join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {accuracy && (
            <p className="mt-6 inline-flex items-center gap-2 rounded-[4px] border border-ink bg-paper px-3 py-2 text-[15px]">
              <LogoMark className="size-4" />
              <span className="font-bold">{accuracy}</span>
              <span className="text-ink-2">reported by Okayed users.</span>
            </p>
          )}
          <p className="mt-4 flex items-center gap-5 font-mono text-[12px] text-ink-2">
            <span className="flex items-center gap-1.5"><SeverityMark severity="blocker" className="size-3.5" /> blocker</span>
            <span className="flex items-center gap-1.5"><SeverityMark severity="warning" className="size-3.5" /> warning</span>
            <span className="flex items-center gap-1.5"><SeverityMark severity="info" className="size-3.5" /> info</span>
          </p>
        </div>
      </section>

      {/* ------------------------------------------------ where it runs */}
      <section className="bg-ink text-white">
        <div className="mx-auto max-w-[1320px] px-4 py-24 sm:px-8 lg:py-32">
          <h2 className="max-w-[44rem] font-display text-[clamp(2.2rem,4vw,3.4rem)] font-extrabold leading-[0.95] tracking-[-0.03em]">
            On your machine, in every pull request, and across every app you ship.
          </h2>
          <div className="mt-14 grid gap-px overflow-hidden rounded-[4px] border border-white/15 bg-white/15 lg:grid-cols-3">
            <div className="bg-ink p-7">
              <h3 className="text-[19px] font-bold">Command line</h3>
              <p className="mt-2 text-[15px] leading-[1.55] text-white/70">Scans locally. Exit code 1 on blockers, so CI fails before the store does.</p>
              <CopyCommand command="npx okayed build/MyApp.ipa" className="mt-6 border border-white/15" />
            </div>
            <div className="bg-ink p-7">
              <h3 className="text-[19px] font-bold">GitHub Action</h3>
              <p className="mt-2 text-[15px] leading-[1.55] text-white/70">One self-updating comment per app, inline annotations, and code-scanning alerts.</p>
              <pre className="relative mt-6 overflow-x-auto rounded-[8px] border border-white/15 p-4 font-mono text-[12.5px] leading-[1.7] text-white/85">{ACTION_YAML}</pre>
            </div>
            <div className="bg-ink p-7">
              <h3 className="text-[19px] font-bold">Team dashboard</h3>
              <p className="mt-2 text-[15px] leading-[1.55] text-white/70">Scan history for every app and client, or drop in an .ipa, .apk or .aab to scan it here.</p>
              <ul className="mt-6 space-y-2.5 text-[15px]">
                {["Organizations with owner, admin and member roles", "API tokens for CI uploads", "Builds scanned in your browser, never uploaded"].map((t) => (
                  <li key={t} className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-cyan" />{t}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="mt-10 max-w-[44rem] text-[17px] leading-[1.6] text-white/75">
            <span className="font-bold text-white">Results, never your code.</span> The CLI and Action upload nothing unless you turn uploads
            on, and then only the findings. Builds you drop into the dashboard are checked inside your browser and never leave your computer.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------ rate card */}
      <section id="pricing" className="scroll-mt-10 bg-paper">
        <div className="mx-auto max-w-[1320px] px-4 py-24 sm:px-8 lg:py-32">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <h2 className="font-display text-[clamp(2.2rem,4vw,3.4rem)] font-extrabold leading-[0.95] tracking-[-0.03em]">Rate card</h2>
            <p className="max-w-[30rem] text-[17px] leading-[1.6] text-ink-2">
              The scanner stays free and MIT licensed. You pay for the team dashboard, store comparison and reports.
            </p>
          </div>
          <div className="mt-12 grid overflow-hidden rounded-[4px] border border-ink bg-sheet md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((p, i) => (
              <div
                key={p.name}
                className={`relative flex flex-col p-7 ${i > 0 ? "border-t border-ink md:border-t-0" : ""} ${i % 2 === 1 ? "md:border-l" : ""} ${
                  i >= 2 ? "md:border-t xl:border-t-0" : ""
                } ${i > 0 ? "xl:border-l" : ""} border-ink ${p.featured ? "bg-cyan/10" : ""}`}
              >
                <h3 className="font-mono text-[12px] font-semibold tracking-[0.1em] uppercase">{p.name}</h3>
                <p className="mt-5 font-display text-[52px] leading-none font-extrabold tracking-[-0.03em] tabular">{p.price}</p>
                <p className="mt-2 h-5 text-[13.5px] text-ink-2">{p.cadence}</p>
                <p className="mt-5 text-[15px] font-medium text-ink">{p.for}</p>
                <ul className="mt-5 flex-1 space-y-2.5 text-[15px] text-ink-2">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-ink" />{f}</li>
                  ))}
                </ul>
                {p.cta && (
                  <Button asChild variant={p.featured ? "ink" : "outline"} className="mt-8">
                    <Link href={p.cta.href}>{p.cta.label}</Link>
                  </Button>
                )}
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-col gap-4 rounded-[4px] border border-rule bg-sheet p-6 sm:flex-row sm:items-center">
            <div className="flex-1">
              <h3 className="text-[17px] font-bold">
                Rejection Rescue <span className="ml-2 font-display text-[22px] font-extrabold">$19</span>{" "}
                <span className="text-[14px] font-normal text-ink-2">one time</span>
              </h3>
              <p className="mt-1 text-[15px] text-ink-2">Paste a rejection email. Get the root cause, the fix, and a reply draft for App Review.</p>
            </div>
            <span className="self-start rounded-[4px] bg-paper-2 px-2.5 py-1 font-mono text-[11px] font-semibold tracking-[0.08em] text-ink-2 sm:self-center">COMING SOON</span>
          </div>
          <p className="mt-4 text-[13.5px] text-ink-2">
            Paid plans aren&apos;t billed yet, so nothing is charged. Items marked coming soon or planned aren&apos;t built yet.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------ close */}
      <footer className="bg-cyan">
        <div className="mx-auto max-w-[1320px] px-4 py-20 sm:px-8">
          <div className="flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between">
            <h2 className="max-w-[40rem] font-display text-[clamp(2.4rem,5vw,4.2rem)] font-extrabold leading-[0.92] tracking-[-0.035em]">
              Find it before App Review does.
            </h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <CopyCommand command="npx okayed" />
              <Button asChild variant="sheet" size="lg" className="h-[52px]">
                <Link href="/signup">Start free <ArrowUpRight /></Link>
              </Button>
            </div>
          </div>
          <div className="mt-16 flex flex-col gap-4 border-t border-ink/25 pt-6 text-[14px] text-cyan-ink sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-center gap-2"><LogoMark className="size-4 text-ink" /> Okayed reduces rejection risk. It can&apos;t guarantee approval.</span>
            <span>MIT-licensed scanner · Not affiliated with Apple or Google</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
