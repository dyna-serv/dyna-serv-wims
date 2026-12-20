import { Resend } from "resend";
import { createServiceRoleClient } from "@/lib/supabase/server";

const statusForEvent: Record<string, string> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.suppressed": "suppressed",
  "email.failed": "failed",
};

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "Webhook unavailable" }, { status: 503 });
  const raw = await request.text();
  let event: { type?: string; created_at?: string; data?: { email_id?: string } };
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    event = resend.webhooks.verify({
      payload: raw,
      headers: {
        id: request.headers.get("svix-id") ?? "",
        timestamp: request.headers.get("svix-timestamp") ?? "",
        signature: request.headers.get("svix-signature") ?? "",
      },
      webhookSecret: secret,
    }) as typeof event;
  } catch {
    return Response.json({ error: "Invalid webhook signature" }, { status: 400 });
  }

  const eventId = request.headers.get("svix-id");
  if (!eventId || !event.type) return Response.json({ error: "Invalid webhook event" }, { status: 400 });
  const admin = createServiceRoleClient();
  const { data: applied, error } = await admin.rpc("apply_email_webhook_event", {
    p_provider_event_id: eventId,
    p_event_type: event.type,
    p_provider_email_id: event.data?.email_id ?? null,
    p_event_at: event.created_at ?? new Date().toISOString(),
    p_delivery_status: statusForEvent[event.type] ?? null,
  });
  if (error) {
    console.error("[resend webhook] event processing failed", error.code ?? "unknown");
    return Response.json({ error: "Webhook processing failed" }, { status: 503 });
  }
  return Response.json({ received: true, applied: applied === true });
}
