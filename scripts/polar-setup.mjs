// Sets up Okayed's plans in Polar: 4 subscription products, plan settings and the webhook.
// Usage: POLAR_ACCESS_TOKEN=... node scripts/polar-setup.mjs [sandbox|production] [https://useokayed.vercel.app]
// Safe to run again: it finds what it made before. Writes the settings to apps/web/.env.polar.local (not committed).
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const server = process.argv[2] === "production" ? "production" : "sandbox";
const site = (process.argv[3] ?? "https://useokayed.vercel.app").replace(/\/$/, "");
const token = process.env.POLAR_ACCESS_TOKEN;
if (!token) {
  console.error("Set POLAR_ACCESS_TOKEN first (Polar → Settings → Developers → new token with all scopes).");
  process.exit(1);
}
const base = server === "production" ? "https://api.polar.sh" : "https://sandbox-api.polar.sh";
async function api(method, path, body) {
  const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, "polar-version": "2026-10", "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
const PLANS = [
  ["PRO_MONTH", "Okayed Pro (monthly)", "month", 2900],
  ["PRO_YEAR", "Okayed Pro (yearly)", "year", 28800],
  ["AGENCY_MONTH", "Okayed Agency (monthly)", "month", 14900],
  ["AGENCY_YEAR", "Okayed Agency (yearly)", "year", 178800],
];
const out = { POLAR_SERVER: server, POLAR_ACCESS_TOKEN: token };
const existing = (await api("GET", "/v1/products/?limit=100&is_archived=false")).items;
for (const [key, name, interval, cents] of PLANS) {
  const found = existing.find((p) => p.metadata?.okayed === key);
  const p = found ?? (await api("POST", "/v1/products/", { name, recurring_interval: interval, prices: [{ amount_type: "fixed", price_amount: cents, price_currency: "usd" }], metadata: { okayed: key } }));
  const price = p.prices.find((x) => x.amount_type === "fixed");
  if (p.recurring_interval !== interval || price?.price_amount !== cents) throw new Error(`${name}: the price in Polar is different. Archive that product and run this again.`);
  out[`POLAR_PRODUCT_${key}`] = p.id;
  console.log(`${found ? "found " : "made  "} ${name}  $${cents / 100} / ${interval}`);
}
const org = (await api("GET", "/v1/organizations/?limit=1")).items[0];
await api("PATCH", `/v1/organizations/${org.id}`, { subscription_settings: { ...org.subscription_settings, allow_multiple_subscriptions: true, allow_customer_updates: false }, customer_portal_settings: { ...org.customer_portal_settings, subscription: { ...org.customer_portal_settings?.subscription, update_plan: false } } });
console.log("set    one customer may pay for several organizations; plan changes happen in Okayed");
const url = `${site}/api/webhooks/polar`;
const events = ["subscription.created", "subscription.active", "subscription.updated", "subscription.canceled", "subscription.uncanceled", "subscription.past_due", "subscription.revoked"];
const hooks = (await api("GET", "/v1/webhooks/endpoints?limit=100")).items;
const hook = hooks.find((h) => h.url === url) ?? (await api("POST", "/v1/webhooks/endpoints", { url, format: "raw", events }));
out.POLAR_WEBHOOK_SECRET = hook.secret;
console.log(`ready  webhook ${url}`);

const file = "apps/web/.env.polar.local";
const old = existsSync(file) ? readFileSync(file, "utf8") : "";
for (const k of ["SERVICE_SECRET", "CRON_SECRET"]) out[k] = old.match(new RegExp(`^${k}=(.+)$`, "m"))?.[1] ?? randomBytes(32).toString("hex");
writeFileSync(file, Object.entries(out).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
console.log(`\nSaved the settings to ${file}. Nothing secret was printed.`);
