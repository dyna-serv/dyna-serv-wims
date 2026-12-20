import { beforeEach, describe, expect, it, vi } from "vitest";
const worker = vi.hoisted(() => vi.fn());
vi.mock("@/lib/email/worker", () => ({ runEmailWorker: worker }));
import { POST } from "./route";

describe("internal email worker endpoint", () => {
  beforeEach(() => { vi.clearAllMocks(); process.env.EMAIL_DELIVERY_WORKER_SHARED_SECRET = "worker-secret"; });
  it("rejects unauthorized triggers without running jobs", async () => {
    const response = await POST(new Request("https://app.example/api/internal/email-worker", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(worker).not.toHaveBeenCalled();
  });
  it("runs a bounded batch for an authorized trigger", async () => {
    worker.mockResolvedValueOnce({ claimed: 1, sent: 1, retried: 0, failed: 0 });
    const response = await POST(new Request("https://app.example/api/internal/email-worker", { method: "POST", headers: { "x-email-delivery-worker-secret": "worker-secret" } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ claimed: 1, sent: 1, retried: 0, failed: 0 });
    expect(worker).toHaveBeenCalledTimes(1);
  });
});
