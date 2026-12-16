import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(), limit: vi.fn(), values: vi.fn(), listFactors: vi.fn(), getAal: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser, updateUser: mocks.updateUser, signOut: mocks.signOut, mfa: { listFactors: mocks.listFactors, getAuthenticatorAssuranceLevel: mocks.getAal } } }),
}));
vi.mock("@/lib/db/client", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: mocks.limit }) }) }),
    insert: () => ({ values: mocks.values }),
  },
}));
import { changeAccountPassword } from "../change-account-password";
const input = { newPassword: "Example123!", confirmPassword: "Example123!" };
describe("changeAccountPassword", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listFactors.mockResolvedValue({ data: { all: [] }, error: null });
    mocks.getAal.mockResolvedValue({ data: { currentLevel: "aal1" }, error: null });
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    mocks.limit.mockResolvedValue([]);
    mocks.updateUser.mockResolvedValue({ error: null });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.values.mockResolvedValue(undefined);
  });
  it("requires a verified user", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await changeAccountPassword(input)).toMatchObject({ ok: false });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it("fails closed when policy cannot be read", async () => {
    mocks.limit.mockRejectedValue(new Error("unavailable"));
    expect(await changeAccountPassword(input)).toMatchObject({ ok: false });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it("enforces configured password rules", async () => {
    expect(await changeAccountPassword({ newPassword: "Example12", confirmPassword: "Example12" })).toMatchObject({ ok: false });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it("revokes other sessions after a successful password update", async () => {
    expect(await changeAccountPassword(input)).toEqual({ ok: true, sessionRevoked: true });
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "others" });
  });
  it("reports a session revocation failure after a successful password change", async () => {
    mocks.signOut.mockResolvedValue({ error: new Error("unavailable") });
    expect(await changeAccountPassword(input)).toEqual({ ok: true, sessionRevoked: false });
  });
  it("does not revoke sessions after an auth rejection", async () => {
    mocks.updateUser.mockResolvedValue({ error: { message: "Rejected" } });
    expect(await changeAccountPassword(input)).toEqual({ ok: false, error: "Rejected" });
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it("requires AAL2 for enrolled verified factors", async () => {
    mocks.listFactors.mockResolvedValue({ data: { all: [{ id: "factor", factor_type: "totp", status: "verified" }] }, error: null });
    expect(await changeAccountPassword(input)).toMatchObject({ ok: false });
    expect(mocks.updateUser).not.toHaveBeenCalled();
    mocks.getAal.mockResolvedValue({ data: { currentLevel: "aal2" }, error: null });
    expect(await changeAccountPassword(input)).toMatchObject({ ok: true });
  });
  it("fails closed if MFA enrollment cannot be checked", async () => {
    mocks.listFactors.mockResolvedValue({ data: null, error: new Error("unavailable") });
    expect(await changeAccountPassword(input)).toMatchObject({ ok: false });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});
