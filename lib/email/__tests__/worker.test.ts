import { describe, expect, it, vi } from "vitest";
import { runEmailWorker, type EmailWorkerDeps } from "../worker";

describe("email delivery worker", () => {
  it("sends a claimed delivery with a stable provider idempotency key and finishes its lease", async () => {
    const deps: EmailWorkerDeps = {
      claim: vi.fn(async () => [{ id: "job-1", attempt_count: 1, max_attempts: 8, payload: { delivery_id: "delivery-1" } }]),
      load: vi.fn(async () => ({ id: "delivery-1", idempotency_key: "stable-key", payload_path: "uuid/payload.json", payload: { partyId: "party-1", recipientEmail: "a@example.com", recipientName: null, partyName: "Org", subject: "Hello", message: "Body", templateKey: "contact", templateVersion: "1", templateCategory: "general", attachments: [] } })),
      send: vi.fn(async () => ({ id: "provider-1" })),
      finish: vi.fn(async () => true),
      cleanup: vi.fn(async () => undefined),
      now: () => 1000,
      random: () => 0,
    };
    const result = await runEmailWorker(deps, "worker-1");
    expect(result).toEqual({ claimed: 1, sent: 1, retried: 0, failed: 0 });
    expect(deps.send).toHaveBeenCalledWith(expect.objectContaining({ idempotency_key: "stable-key" }));
    expect(deps.finish).toHaveBeenCalledWith(expect.objectContaining({ outcome: "sent", providerEmailId: "provider-1" }));
    expect(deps.cleanup).toHaveBeenCalledWith("uuid/payload.json", []);
  });

  it("schedules transient provider failures with bounded exponential backoff", async () => {
    const deps: EmailWorkerDeps = {
      claim: vi.fn(async () => [{ id: "job-1", attempt_count: 2, max_attempts: 8, payload: { delivery_id: "delivery-1" } }]),
      load: vi.fn(async () => ({ id: "delivery-1", idempotency_key: "stable-key", payload_path: "uuid/payload.json", payload: { partyId: "party-1", recipientEmail: "a@example.com", recipientName: null, partyName: "Org", subject: "Hello", message: "Body", templateKey: "contact", templateVersion: "1", templateCategory: "general", attachments: [] } })),
      send: vi.fn(async () => { throw Object.assign(new Error("provider temporarily unavailable"), { status: 503 }); }),
      finish: vi.fn(async () => true), cleanup: vi.fn(async () => undefined), now: () => 1_000_000, random: () => 0,
    };
    const result = await runEmailWorker(deps, "worker-1");
    expect(result.retried).toBe(1);
    expect(deps.finish).toHaveBeenCalledWith(expect.objectContaining({ outcome: "retry", retryAt: new Date(1_060_000).toISOString() }));
    expect(deps.cleanup).not.toHaveBeenCalled();
  });
});
  it("does not turn an accepted provider send into a retry when terminal storage cleanup fails", async () => {
    const deps: EmailWorkerDeps = {
      claim: vi.fn(async () => [{ id: "job-1", attempt_count: 1, max_attempts: 8, payload: { delivery_id: "delivery-1" } }]),
      load: vi.fn(async () => ({ id: "delivery-1", idempotency_key: "stable-key", payload_path: "uuid/payload.json", payload: { partyId: "party-1", recipientEmail: "a@example.com", recipientName: null, partyName: "Org", subject: "Hello", message: "Body", templateKey: "contact", templateVersion: "1", templateCategory: "general", attachments: [] } })),
      send: vi.fn(async () => ({ id: "provider-1" })), finish: vi.fn(async () => true),
      cleanup: vi.fn(async () => { throw new Error("storage unavailable"); }), now: () => 1000, random: () => 0,
    };
    const result = await runEmailWorker(deps, "worker-1");
    expect(result).toMatchObject({ sent: 1, retried: 0, failed: 0 });
    expect(deps.finish).toHaveBeenCalledTimes(1);
  });

  it("does not retry permanent provider client errors", async () => {
    const deps: EmailWorkerDeps = {
      claim: vi.fn(async () => [{ id: "job-1", attempt_count: 1, max_attempts: 8, payload: { delivery_id: "delivery-1" } }]),
      load: vi.fn(async () => ({ id: "delivery-1", idempotency_key: "stable-key", payload_path: "uuid/payload.json", payload: { partyId: "party-1", recipientEmail: "a@example.com", recipientName: null, partyName: "Org", subject: "Hello", message: "Body", templateKey: "contact", templateVersion: "1", templateCategory: "general", attachments: [] } })),
      send: vi.fn(async () => { throw Object.assign(new Error("invalid recipient"), { status: 422 }); }),
      finish: vi.fn(async () => true), cleanup: vi.fn(async () => undefined), now: () => 1000, random: () => 0,
    };
    const result = await runEmailWorker(deps, "worker-1");
    expect(result).toMatchObject({ failed: 1, retried: 0 });
    expect(deps.finish).toHaveBeenCalledWith(expect.objectContaining({ outcome: "failed" }));
  });
