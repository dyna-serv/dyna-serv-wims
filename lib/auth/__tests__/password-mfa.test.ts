import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPasswordMfaState } from "../password-mfa";

function client(all: unknown[], currentLevel: string, error: unknown = null) {
  return { auth: { mfa: {
    listFactors: vi.fn().mockResolvedValue({ data: { all }, error }),
    getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({ data: { currentLevel }, error: null }),
  } } } as unknown as SupabaseClient;
}
describe("password MFA", () => {
  it("ignores unverified factors", async () => {
    expect(await getPasswordMfaState(client([{ id: "1", status: "unverified", factor_type: "totp" }], "aal1"))).toEqual({ kind: "ready" });
  });
  it("offers only verified TOTP factors at AAL1", async () => {
    expect(await getPasswordMfaState(client([
      { id: "1", status: "verified", factor_type: "totp", friendly_name: "Phone" },
      { id: "2", status: "unverified", factor_type: "totp" },
    ], "aal1"))).toEqual({ kind: "challenge", factors: [{ id: "1", label: "Phone", type: "totp" }] });
  });
  it("offers verified phone factors", async () => {
    expect(await getPasswordMfaState(client([{ id: "2", status: "verified", factor_type: "phone" }], "aal1")))
      .toEqual({ kind: "challenge", factors: [{ id: "2", label: "Authenticator 1", type: "phone" }] });
  });
  it("blocks unsupported factors and unavailable assurance", async () => {
    expect(await getPasswordMfaState(client([{ id: "1", status: "verified", factor_type: "webauthn" }], "aal1"))).toEqual({ kind: "unsupported" });
    expect(await getPasswordMfaState(client([], "aal1", new Error("offline")))).toEqual({ kind: "unavailable" });
    expect(await getPasswordMfaState(client([], ""))).toEqual({ kind: "unavailable" });
  });
});
