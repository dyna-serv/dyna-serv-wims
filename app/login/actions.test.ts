import { beforeEach, describe, expect, it, vi } from "vitest";

const { signInWithPassword } = vi.hoisted(() => ({ signInWithPassword: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signInWithPassword } }),
}));

import { signInAction } from "./actions";

describe("sign-in feedback", () => {
  beforeEach(() => vi.resetAllMocks());

  it("keeps provider errors out of credential feedback", async () => {
    signInWithPassword.mockResolvedValue({ error: { message: "Account detail", status: 400 } });
    expect(await signInAction({ email: "user@example.com", password: "password" })).toEqual({
      ok: false,
      error: "Unable to sign in. Check your email and password, then try again.",
    });
  });

  it("provides a recovery action when attempts are limited", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 429 } });
    expect(await signInAction({ email: "user@example.com", password: "password" })).toEqual({
      ok: false,
      error: "Too many sign-in attempts. Wait a few minutes, then try again.",
    });
  });
});
