import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  profile: { id: "11111111-1111-4111-8111-111111111111", status: "invited", password_changed_at: null as string | null },
  activated: { id: "11111111-1111-4111-8111-111111111111", status: "invited" } as {id: string; status: "invited" | "active"} | null,
  invitedAt: "2026-12-01T00:00:00.000Z" as string | undefined,
  auditError: null as null | { code: string },
  update: vi.fn(), eq: vi.fn(),
}));
vi.mock("@/app/(authenticated)/settings/security/actions", () => ({
  getEffectiveSecuritySettings: async () => ({ authRules: { passwordMinLength: 8, requireSpecialChars: false } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: {
    getUser: async () => ({ data: { user: { id: mock.profile.id, invited_at: mock.invitedAt } }, error: null }),
    updateUser: async () => ({ error: null }),
  } }),
  createServiceRoleClient: () => ({ from: () => {
    let updating = false;
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => { mock.eq(...args); return query; },
      is: () => query,
      lte: () => query,
      or: () => query,
      in: () => query,
      maybeSingle: async () => ({ data: updating ? mock.activated : mock.profile, error: null }),
      update: (payload: unknown) => { updating = true; mock.update(payload); return query; },
      insert: async () => ({ error: mock.auditError }),
    };
    return query;
  } }),
}));
import { completeInvitationAcceptance } from "../actions";
const input = { displayName: "Invited person", newPassword: "Testpass123!", confirmPassword: "Testpass123!" };

beforeEach(() => { vi.clearAllMocks(); mock.profile.status = "invited"; mock.profile.password_changed_at = null; mock.activated = { id: mock.profile.id, status: "invited" }; mock.invitedAt = "2026-12-01T00:00:00.000Z"; mock.auditError = null; });

describe("invitation lifecycle race protection", () => {
  it("accepts an invited Auth session only when setup is still incomplete", async () => {
    expect(await completeInvitationAcceptance(input)).toEqual({ ok: true, status: "invited", auditRecorded: true });
    expect(mock.eq).toHaveBeenCalledWith("status", "invited");
  });
  it("cannot complete when the profile was concurrently cancelled or suspended", async () => {
    mock.activated = null;
    expect((await completeInvitationAcceptance(input)).ok).toBe(false);
    expect(mock.eq).toHaveBeenCalledWith("status", "invited");
  });
  it("rejects inactive accounts without attempting setup", async () => {
    mock.profile.status = "inactive";
    expect((await completeInvitationAcceptance(input)).ok).toBe(false);
    expect(mock.update).not.toHaveBeenCalled();
  });
  it("rejects a replay after initial password setup was recorded", async () => {
    mock.profile.password_changed_at = "2026-12-15T00:00:00.000Z";
    expect((await completeInvitationAcceptance(input)).ok).toBe(false);
    expect(mock.update).not.toHaveBeenCalled();
  });
  it("rejects non-invitation Auth sessions", async () => {
    mock.invitedAt = undefined;
    expect((await completeInvitationAcceptance(input)).ok).toBe(false);
    expect(mock.update).not.toHaveBeenCalled();
  });
  it("preserves an administrator-activated profile", async () => {
    mock.profile.status = "active";
    mock.activated = { id: mock.profile.id, status: "active" };
    expect(await completeInvitationAcceptance(input)).toEqual({ ok: true, status: "active", auditRecorded: true });
    expect(mock.eq).toHaveBeenCalledWith("status", "active");
  });
  it("reports saved profile setup as partial when audit recording fails", async () => {
    mock.auditError = { code: "AUDIT_UNAVAILABLE" };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await completeInvitationAcceptance(input)).toEqual({ ok: true, status: "invited", auditRecorded: false });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
