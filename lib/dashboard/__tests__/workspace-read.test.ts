import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DASHBOARD_CONFIGURATION } from "@/lib/dashboard/config";
import { upgradeDashboardWorkspace } from "@/lib/dashboard/workspace";
import { getDashboardConfigurationForSession } from "@/lib/dashboard/queries";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/auth/get-authenticated-session", () => ({ getAuthenticatedSession: vi.fn() }));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));
vi.mock("@/lib/db/rls-transaction", () => ({ withRlsTransaction: mocks.transaction }));

describe("daily productivity R2/R3 — workspace reads", () => {
  const revision = new Date("2026-12-15T00:00:00.000Z");
  const legacy = { ...DEFAULT_DASHBOARD_CONFIGURATION, isCustomized: true, updatedAt: revision };
  beforeEach(() => {
    vi.clearAllMocks();
    const db = { select: () => ({ from: () => ({ where: () => ({ limit: mocks.limit }) }) }) };
    mocks.transaction.mockImplementation(async (_deps, callback) => ({ kind: "ok", value: await callback({ db }, { userId: "owner" }) }));
  });

  it("upgrades a legacy row without a workspace", async () => {
    mocks.limit.mockResolvedValue([{ ...legacy, workspace: null }]);
    const result = await getDashboardConfigurationForSession();
    expect(result.workspace?.layouts.find((layout) => layout.id === result.workspace?.activeLayoutId)?.configuration)
      .toEqual(DEFAULT_DASHBOARD_CONFIGURATION);
    expect(result.updatedAt).toBe(revision.toISOString());
  });

  it("restores the active layout from a validated workspace", async () => {
    const workspace = upgradeDashboardWorkspace(DEFAULT_DASHBOARD_CONFIGURATION);
    workspace.layouts[0]!.configuration = { ...DEFAULT_DASHBOARD_CONFIGURATION, title: "Inventory" };
    mocks.limit.mockResolvedValue([{ ...legacy, workspace }]);
    const result = await getDashboardConfigurationForSession();
    expect(result.configuration.title).toBe("Inventory");
    expect(result.workspace).toEqual(workspace);
  });

  it("falls back to the legacy configuration when saved workspace references are invalid", async () => {
    const workspace = { ...upgradeDashboardWorkspace(DEFAULT_DASHBOARD_CONFIGURATION), activeLayoutId: "missing" };
    mocks.limit.mockResolvedValue([{ ...legacy, workspace }]);
    const result = await getDashboardConfigurationForSession();
    expect(result.configuration).toEqual(DEFAULT_DASHBOARD_CONFIGURATION);
    expect(result.workspace?.activeLayoutId).not.toBe("missing");
  });
});
