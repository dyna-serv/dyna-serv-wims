import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDashboardProductivity } from "@/lib/dashboard/productivity";
import { createRequestAuthorizationResolver } from "@/lib/rbac/session";

const mocks = vi.hoisted(() => ({ execute: vi.fn(async () => []) }));
vi.mock("@/lib/auth/get-authenticated-session", () => ({ getAuthenticatedSession: async () => ({ userId: "user-1" }) }));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));
vi.mock("@/lib/db/rls-transaction", () => ({
  withRlsTransaction: async (_options: unknown, callback: (tx: unknown, session: unknown) => Promise<unknown>) => ({
    kind: "ok", value: await callback({ db: { execute: mocks.execute } }, { userId: "user-1" }),
  }),
}));

function resolver(capabilities = ["reporting.read", "inventory.read", "items.read", "locations.read"]) {
  return createRequestAuthorizationResolver({
    getAuthenticatedSession: async () => ({ userId: "user-1" }),
    loadAuthorizationRecord: async () => ({
      profileStatus: "active", activeRoleKeys: ["test"], partyScopes: [],
      grants: capabilities.map((key) => {
        const [resource, action] = key.split(".");
        return { resource: resource!, action: action!, scopeKind: "global" as const };
      }),
    }),
  });
}

describe("productivity requested sources", () => {
  beforeAll(async () => {
    // Resolve the mocks before concurrent source jobs import them.
    await import("@/lib/db/rls-transaction");
    await import("@/lib/db/rls-pool");
  });
  beforeEach(() => { mocks.execute.mockClear(); });

  it("does not query unrequested sources", async () => {
    const data = await getDashboardProductivity(resolver(), "today", new Date("2026-12-15T04:00:00Z"), undefined, []);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(data.warehouse.occupancy.state).toBe("unavailable");
  });

  it("queries only the requested authorized warehouse widget", async () => {
    const data = await getDashboardProductivity(resolver(), "today", new Date("2026-12-15T04:00:00Z"), undefined, ["location-occupancy"]);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(data.warehouse.occupancy).toEqual({ state: "empty", data: [] });
    expect(data.warehouse.aging.state).toBe("unavailable");
  });

  it("loads alert discrepancies without loading the work queue", async () => {
    const data = await getDashboardProductivity(resolver(["receiving.view", "pick_list.read"]),
      "today", new Date("2026-12-15T04:00:00Z"), undefined, ["actionable-alerts"]);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(data.queue.discrepancies.state).toBe("empty");
    expect(data.alerts.overdueApprovals.state).toBe("forbidden");
    expect(data.queue.approvals.state).toBe("unavailable");
    expect(data.queue.picks.state).toBe("unavailable");
  });
});
