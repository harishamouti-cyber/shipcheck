import { timingSafeEqual } from "node:crypto";
import { runAlerts } from "@/lib/alerts/run";
import { billingDeps, serviceRpc, serviceSecret } from "@/lib/billing/server";
import { syncOrg } from "@/lib/billing/service";
import { appUrl } from "@/lib/env";
import { credentialsKey, hasCredentialsKey } from "@/lib/store/crypto";

export const maxDuration = 60;

/** Once a day (vercel.json): Slack deadline alerts, and re-check subscriptions whose renewal notice never came. */
export async function GET(request: Request) {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ""}`);
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  if ((process.env.CRON_SECRET ?? "").length < 16 || got.length !== want.length || !timingSafeEqual(got, want)) return new Response("Not allowed", { status: 401 });
  const secret = serviceSecret();
  if (!secret) return new Response("not set up", { status: 503 });
  const rpc = serviceRpc();

  let alerts: { sent: number; failed: number } | string = "skipped";
  if (hasCredentialsKey())
    try {
      alerts = await runAlerts({ rpc, secret, key: credentialsKey(), fetch, appUrl: appUrl(), now: new Date() });
    } catch (e) {
      console.error("alerts", (e as Error).message);
      alerts = "failed";
    }

  let checked = 0;
  const billing = billingDeps();
  if (billing) {
    const { data } = await rpc("subscriptions_to_check", { p_secret: secret });
    for (const s of (data ?? []) as { org_id: string; payer: string }[])
      try {
        await syncOrg(billing, fetch, s.org_id, s.payer);
        checked++;
      } catch (e) {
        console.error("sync", (e as Error).message);
      }
  }
  return Response.json({ alerts, subscriptionsChecked: checked });
}
