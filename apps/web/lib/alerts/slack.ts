/** Deadline alerts in Slack: plain incoming webhooks, only to hooks.slack.com. */
export type AlertApp = { id: string; name: string; platform: string; deadlines: { date: string; title: string; status: string; detail: string; url?: string }[] };
export type AlertTarget = { orgId: string; org: string; slug: string; ciphertext: string; sent: string[]; apps: AlertApp[] };
export type DueAlert = { key: string; app: AlertApp; days: number; deadline: AlertApp["deadlines"][number] };

const MILESTONES = [90, 30, 14, 7, 1, 0];

export function isSlackWebhook(url: string): boolean {
  return /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/.test(url);
}

/** Requirements an app's last build doesn't meet, once at 90, 30, 14, 7 and 1 days before and on the day. */
export function dueAlerts(t: Pick<AlertTarget, "apps" | "sent">, now: Date): DueAlert[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const sent = new Set(t.sent);
  const out: DueAlert[] = [];
  for (const app of t.apps)
    for (const d of app.deadlines ?? []) {
      if (d.status === "ok" || d.status === "check") continue; // met, or the build doesn't say: no alarm
      const days = Math.round((Date.parse(`${d.date}T00:00:00Z`) - today) / 86_400_000);
      if (!Number.isFinite(days) || days > 90) continue;
      const milestone = days < 0 ? 0 : MILESTONES.filter((m) => days <= m).at(-1)!;
      const key = `${app.id}|${d.date}|${d.title}|${milestone}`.slice(0, 200);
      if (!sent.has(key)) out.push({ key, app, days, deadline: d });
    }
  return out.sort((a, b) => a.days - b.days);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").slice(0, 300);
const when = (d: number) => (d < 0 ? "already passed" : d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`);

export function slackMessage(org: string, slug: string, due: DueAlert[], appUrl: string): { text: string } {
  const lines = due.slice(0, 20).map((a) => `• *${esc(a.app.name)}* (${a.app.platform === "android" ? "Android" : a.app.platform === "macos" ? "macOS" : "iOS"}): ${esc(a.deadline.title)}, ${a.deadline.date} (${when(a.days)}). ${esc(a.deadline.detail)} <${appUrl}/dashboard/${slug}/apps/${a.app.id}|Open>`);
  const more = due.length > 20 ? `\n…and ${due.length - 20} more.` : "";
  return { text: `*Okayed: ${due.length} store deadline${due.length === 1 ? "" : "s"} for ${esc(org)}*\n${lines.join("\n")}${more}` };
}

export async function postSlack(f: typeof fetch, url: string, message: { text: string }): Promise<string | null> {
  if (!isSlackWebhook(url)) return "Not a Slack webhook address.";
  try {
    const r = await f(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(message), redirect: "error", signal: AbortSignal.timeout(10_000) });
    return r.ok ? null : `Slack refused the message (${r.status}). The webhook may have been removed.`;
  } catch {
    return "Slack didn't answer.";
  }
}
