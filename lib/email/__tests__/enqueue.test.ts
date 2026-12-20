import { describe, expect, it, vi } from "vitest";
import { enqueueEmailDelivery, type EmailDeliveryEnvelope } from "../enqueue";

const envelope: EmailDeliveryEnvelope = {
  partyId: "party-1",
  partyName: "Northwind Warehouse",
  recipientEmail: "ops@northwind.example",
  recipientName: "Morgan Lee",
  cc: ["manager@example.com"],
  subject: "Inventory update",
  message: "The updated report is attached.",
  templateKey: "custom_message",
  templateVersion: "1.0.0",
  templateCategory: "general",
  attachments: [{ path: "staging/20261219/user-1/upload-1/report.pdf", filename: "report.pdf", contentType: "application/pdf", size: 1024 }],
};

describe("Spec 04 email delivery enqueue", () => {
  it("stores the protected envelope and atomically enqueues only its opaque delivery reference", async () => {
    const deps = {
      createId: vi.fn(() => "11111111-1111-4111-8111-111111111111"),
      hashRecipient: vi.fn(async () => "a".repeat(64)),
      uploadPayload: vi.fn(async () => undefined),
      enqueueRecord: vi.fn(async () => ({ deliveryId: "delivery-1" })),
      removePayload: vi.fn(async () => undefined),
    };

    const result = await enqueueEmailDelivery(envelope, {
      idempotencyKey: "email:party:party-1:request-1",
      correlationId: "22222222-2222-4222-8222-222222222222",
    }, deps);

    expect(result).toEqual({ ok: true, deliveryId: "delivery-1", status: "queued" });
    expect(deps.uploadPayload).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111/payload.json",
      expect.objectContaining({ ...envelope, recipientEmail: "ops@northwind.example" }),
    );
    expect(deps.enqueueRecord).toHaveBeenCalledWith(expect.objectContaining({
      partyId: "party-1",
      recipientHash: "a".repeat(64),
      payloadPath: "11111111-1111-4111-8111-111111111111/payload.json",
      idempotencyKey: "email:party:party-1:request-1",
      correlationId: "22222222-2222-4222-8222-222222222222",
    }));
  });

  it("removes the staged envelope if atomic database enqueue fails", async () => {
    const deps = {
      createId: vi.fn(() => "11111111-1111-4111-8111-111111111111"),
      hashRecipient: vi.fn(async () => "a".repeat(64)),
      uploadPayload: vi.fn(async () => undefined),
      enqueueRecord: vi.fn(async () => { throw new Error("database unavailable"); }),
      removePayload: vi.fn(async () => undefined),
    };

    const result = await enqueueEmailDelivery(envelope, {
      idempotencyKey: "email:party:party-1:request-1",
      correlationId: "22222222-2222-4222-8222-222222222222",
    }, deps);

    expect(result.ok).toBe(false);
    expect(deps.removePayload).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111/payload.json");
  });
});
