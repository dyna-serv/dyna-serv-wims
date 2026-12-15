import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DASHBOARD_CONFIGURATION } from "@/lib/dashboard/config";
import { upgradeDashboardWorkspace } from "@/lib/dashboard/workspace";
import { saveDashboardWorkspace } from "@/lib/actions/dashboard";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(), transaction: vi.fn(), limit: vi.fn(),
  set: vi.fn(), updateWhere: vi.fn(), returning: vi.fn(), values: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/page-resolver", () => ({ createPageResolver: vi.fn(async () => ({})) }));
vi.mock("@/lib/rbac/guard", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/auth/get-authenticated-session", () => ({ getAuthenticatedSession: vi.fn() }));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));
vi.mock("@/lib/db/rls-transaction", () => ({ withRlsTransaction: mocks.transaction }));

describe("daily productivity R2/R3/R7 — workspace saves", () => {
  const revision = "2026-12-15T00:00:00.000Z";
  const workspace = upgradeDashboardWorkspace(DEFAULT_DASHBOARD_CONFIGURATION);
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue({ kind: "authorized" });
    mocks.limit.mockResolvedValue([{ id: "row-1", updatedAt: new Date(revision) }]);
    mocks.returning.mockResolvedValue([{ updatedAt: new Date(revision) }]);
    mocks.updateWhere.mockReturnValue({ returning: mocks.returning });
    mocks.set.mockReturnValue({ where: mocks.updateWhere });
    const db = {
      select: () => ({ from: () => ({ where: () => ({ limit: mocks.limit }) }) }),
      update: () => ({ set: mocks.set }),
      insert: () => ({ values: mocks.values }),
    };
    mocks.transaction.mockImplementation(async (_deps, callback) => ({ kind: "ok", value: await callback({ db }, { userId: "owner" }) }));
  });

  it("rejects a stale save without overwriting the current workspace", async () => {
    expect(await saveDashboardWorkspace(workspace, "2026-12-14T00:00:00.000Z"))
      .toMatchObject({ ok: false, error: "conflict" });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.values).not.toHaveBeenCalled();
  });

  it("rejects a missing customization grant before opening a transaction", async () => {
    mocks.requirePermission.mockResolvedValue({ kind: "forbidden" });
    expect(await saveDashboardWorkspace(workspace, revision)).toMatchObject({ ok: false, error: "forbidden" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("mirrors the active layout into legacy columns on a successful save", async () => {
    expect(await saveDashboardWorkspace(workspace, revision)).toMatchObject({ ok: true });
    expect(mocks.set).toHaveBeenCalledWith(expect.objectContaining({
      workspace,
      title: DEFAULT_DASHBOARD_CONFIGURATION.title,
      widgets: DEFAULT_DASHBOARD_CONFIGURATION.widgets,
      schemaVersion: DEFAULT_DASHBOARD_CONFIGURATION.schemaVersion,
    }));
  });
});
