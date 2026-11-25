import { handlePolarWebhook } from "@/lib/billing/service";
import { billingDeps } from "@/lib/billing/server";

/** Polar tells us about new, renewed, changed and ended subscriptions. Signed; nothing else can change a plan. */
export async function POST(request: Request) {
  const d = billingDeps();
  const webhookSecret = process.env.POLAR_WEBHOOK_SECRET;
  if (!d || !webhookSecret) return new Response("not set up", { status: 503 });
  try {
    return await handlePolarWebhook(request, { ...d, webhookSecret });
  } catch (e) {
    console.error("polar webhook", (e as Error).message);
    return new Response("try again", { status: 500 });
  }
}
