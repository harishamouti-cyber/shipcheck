import { decryptSecret } from "../store/crypto";
import type { ServiceRpc } from "../billing/service";
import { dueAlerts, postSlack, slackMessage, type AlertTarget } from "./slack";

/** The daily job. One organization's failure never stops the others, and nothing is marked sent unless Slack took it. */
export async function runAlerts(d: { rpc: ServiceRpc; secret: string; key: Buffer; fetch: typeof fetch; appUrl: string; now: Date }): Promise<{ sent: number; failed: number }> {
  const { data, error } = await d.rpc("alert_targets", { p_secret: d.secret });
  if (error) throw new Error(`alert_targets: ${error.message}`);
  let sent = 0;
  let failed = 0;
  for (const t of data as AlertTarget[]) {
    const due = dueAlerts(t, d.now);
    if (!due.length) continue;
    let problem: string | null;
    try {
      problem = await postSlack(d.fetch, decryptSecret(t.ciphertext, t.orgId, d.key), slackMessage(t.org, t.slug, due, d.appUrl));
    } catch {
      problem = "The saved webhook could not be read. Save it again.";
    }
    await d.rpc("record_alert", { p_secret: d.secret, p_org: t.orgId, p_keys: due.map((a) => a.key), p_error: problem });
    if (problem) failed++;
    else sent++;
  }
  return { sent, failed };
}
