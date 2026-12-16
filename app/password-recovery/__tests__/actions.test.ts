import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ resetPasswordForEmail: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { resetPasswordForEmail: mock.resetPasswordForEmail } }),
}));

import { requestPasswordRecovery } from "../actions";

describe("requestPasswordRecovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SITE_URL = "https://wims.example.test";
    mock.resetPasswordForEmail.mockResolvedValue({ error: null });
  });

  it("sends to the recovery callback without exposing account existence", async () => {
    expect(await requestPasswordRecovery({ email: "  person@example.com " })).toEqual({ ok: true });
    expect(mock.resetPasswordForEmail).toHaveBeenCalledWith("person@example.com", {
      redirectTo: "https://wims.example.test/auth/callback?next=%2Fpassword-recovery",
    });
  });

  it("returns a generic message for provider failures", async () => {
    mock.resetPasswordForEmail.mockResolvedValue({ error: { status: 500, message: "provider detail" } });
    const result = await requestPasswordRecovery({ email: "person@example.com" });
    expect(result).toEqual({ ok: false, error: "We couldn’t send a recovery link right now. Try again shortly, or ask your administrator for help." });
    expect(JSON.stringify(result)).not.toContain("provider detail");
  });

  it("validates email before contacting Auth", async () => {
    expect(await requestPasswordRecovery({ email: "bad" })).toMatchObject({ ok: false, field: "email" });
    expect(mock.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});
