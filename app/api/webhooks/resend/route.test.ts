import { beforeEach, describe, expect, it, vi } from "vitest";
const verify = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
vi.mock("resend", () => ({ Resend: class { webhooks = { verify }; } }));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: () => ({ rpc }) }));
import { POST } from "./route";

describe("Resend webhook endpoint", () => {
  beforeEach(() => { vi.clearAllMocks(); process.env.RESEND_WEBHOOK_SECRET = "webhook-secret"; rpc.mockResolvedValue({ data: true, error: null }); });
  it("verifies the raw body before applying an event", async () => {
    verify.mockReturnValueOnce({ id: "evt-1", type: "email.delivered", created_at: "2026-12-18T00:00:00Z", data: { email_id: "provider-1" } });
    const response = await POST(new Request("https://app.example/api/webhooks/resend", { method: "POST", body: "{\"event\":true}", headers: { "svix-id": "evt-1", "svix-timestamp": "123", "svix-signature": "signed" } }));
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({ payload: "{\"event\":true}", webhookSecret: "webhook-secret" }));
    expect(rpc).toHaveBeenCalledWith("apply_email_webhook_event", expect.objectContaining({ p_provider_event_id: "evt-1", p_event_type: "email.delivered", p_delivery_status: "delivered" }));
    expect(response.status).toBe(200);
  });
  it("rejects invalid signatures without updating delivery state", async () => {
    verify.mockImplementationOnce(() => { throw new Error("invalid signature"); });
    const response = await POST(new Request("https://app.example/api/webhooks/resend", { method: "POST", body: "bad", headers: { "svix-id": "evt-2", "svix-timestamp": "123", "svix-signature": "bad" } }));
    expect(response.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
