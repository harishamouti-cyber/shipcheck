/**
 * What each plan includes, for the pricing page and the billing page. The database (plan_limits, ai_plan_limits)
 * enforces it; a test checks that both say the same.
 */
export type PlanId = "free" | "pro" | "agency" | "enterprise";
export type PaidPlan = "pro" | "agency";
export type Interval = "month" | "year";
export type PlanLimits = { apps: number | null; members: number | null; ai: number | null; storeComparison: boolean; clientReports: boolean; slackAlerts: boolean };
export type Plan = { id: PlanId; name: string; monthly: number | null; yearly: number | null; for: string; limits: PlanLimits; features: string[] };

export const PLANS: Plan[] = [
  {
    id: "free", name: "Free", monthly: 0, yearly: 0,
    for: "CLI + GitHub Action, every built-in rule, runs locally.",
    limits: { apps: 1, members: 1, ai: 10, storeComparison: false, clientReports: false, slackAlerts: false },
    features: ["All built-in rules, unlimited local scans", "PR comments and code scanning", "1 app in the dashboard", "10 AI requests / month", "MIT licensed scanner"],
  },
  {
    id: "pro", name: "Pro", monthly: 29, yearly: 24,
    for: "Solo developers and small teams.",
    limits: { apps: 5, members: 3, ai: 200, storeComparison: true, clientReports: false, slackAlerts: false },
    features: ["5 apps in the dashboard", "3 team members with roles", "Store declaration comparison", "200 AI requests / month"],
  },
  {
    id: "agency", name: "Agency", monthly: 149, yearly: 124,
    for: "Agencies shipping client apps.",
    limits: { apps: 30, members: null, ai: 1000, storeComparison: true, clientReports: true, slackAlerts: true },
    features: ["30 apps", "Unlimited team members with roles", "Client reports with your logo and color", "Slack deadline alerts", "1,000 AI requests / month"],
  },
  {
    id: "enterprise", name: "Enterprise", monthly: null, yearly: null,
    for: "Large portfolios and regulated teams.",
    limits: { apps: null, members: null, ai: null, storeComparison: true, clientReports: true, slackAlerts: true },
    features: ["Unlimited apps", "Everything in Agency", "SSO (planned)", "Self-hosted runner (planned)"],
  },
];
export const plan = (id: string): Plan => PLANS.find((p) => p.id === id) ?? PLANS[0]!;
export const RANK: Record<PlanId, number> = { free: 0, pro: 1, agency: 2, enterprise: 3 };

/** The database refused something the plan doesn't include. Its message is written for people. */
export const PLAN_LIMIT_CODE = "OKLIM";
export const planLimitMessage = (e: { code?: string; message: string } | null | undefined): string | null => (e?.code === PLAN_LIMIT_CODE ? e.message : null);
