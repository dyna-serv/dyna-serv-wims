import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { createRequestAuthorizationResolver } from "@/lib/rbac/session";
import { getDashboardActivityCalendar } from "@/lib/dashboard/activity-calendar";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), transaction: vi.fn() }));

vi.mock("@/lib/auth/get-authenticated-session", () => ({
  getAuthenticatedSession: vi.fn(async () => ({ userId: "calendar-owner" })),
}));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));
vi.mock("@/lib/db/rls-transaction", () => ({
  withRlsTransaction: mocks.transaction,
}));

function resolver(capabilities: string[] = ["reporting.read"], authenticated = true) {
  return createRequestAuthorizationResolver({
    getAuthenticatedSession: async () => authenticated ? { userId: "calendar-owner" } : null,
    loadAuthorizationRecord: async () => ({
      profileStatus: "active",
      activeRoleKeys: ["test"],
      partyScopes: [],
      grants: capabilities.map((key) => {
        const [resource, action] = key.split(".");
        return { resource: resource!, action: action!, scopeKind: "global" as const };
      }),
    }),
  });
}

describe("dashboard historical Activity Calendar source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.execute.mockResolvedValue([{ activity_date: "2026-12-16", category: "receiving", count: 2 }, { activity_date: "2026-12-16", category: "pick", count: 1 }]);
    mocks.transaction.mockImplementation(async (_options, callback) => ({
      kind: "ok",
      value: await callback({ db: { execute: mocks.execute } }, { userId: "calendar-owner" }),
    }));
  });

  it("groups only committed inventory movement by Manila business date within the selected month", async () => {
    const now = new Date("2026-12-16T01:00:00.000Z");
    const result = await getDashboardActivityCalendar(resolver(), { year: 2026, month: 12 }, now);

    expect(result).toEqual({
      state: "ready",
      data: [{ date: "2026-12-16", count: 3, categories: [{ category: "receiving", count: 2 }, { category: "pick", count: 1 }] }],
      selectedDate: null,
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const query = mocks.execute.mock.calls[0]![0];
    const compiled = new PgDialect().sqlToQuery(query);
    expect(compiled.params).toContain("2026-11-30T16:00:00.000Z");
    expect(compiled.params).toContain("2026-12-16T01:00:00.000Z");
    expect(compiled.sql).toContain('"inventory_transactions"');
    expect(compiled.sql).toContain('"created_at"');
    expect(compiled.sql).toContain("Asia/Manila");
    expect(compiled.sql).toContain('"movement_type"');
    expect(compiled.sql).toContain("group by");
    expect(compiled.sql).not.toContain("wrr_documents");
    expect(compiled.sql).not.toContain("pick_lists");
    expect(compiled.sql).not.toMatch(/cost|margin|revenue|price|valuation/i);
  });

  it("does not run a source query without the activity capability", async () => {
    const result = await getDashboardActivityCalendar(resolver([]), { year: 2026, month: 12 }, new Date("2026-12-16T01:00:00.000Z"));

    expect(result).toEqual({ state: "forbidden", data: null, selectedDate: null });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("distinguishes an unauthenticated caller from a permitted empty month", async () => {
    const unauthenticated = await getDashboardActivityCalendar(
      resolver(["reporting.read"], false), { year: 2026, month: 12 }, new Date("2026-12-16T01:00:00.000Z"),
    );
    expect(unauthenticated).toEqual({ state: "unauthenticated", data: null, selectedDate: null });
    expect(mocks.transaction).not.toHaveBeenCalled();

    mocks.execute.mockResolvedValueOnce([]);
    const empty = await getDashboardActivityCalendar(
      resolver(), { year: 2026, month: 12 }, new Date("2026-12-16T01:00:00.000Z"),
    );
    expect(empty).toEqual({ state: "empty", data: [], selectedDate: null });
  });

  it("distinguishes a failed activity source from an empty month", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("database unavailable"));

    const result = await getDashboardActivityCalendar(
      resolver(), { year: 2026, month: 12 }, new Date("2026-12-16T01:00:00.000Z"),
    );

    expect(result).toEqual({ state: "unavailable", data: null, selectedDate: null });
  });

  it("does not query a future month", async () => {
    const result = await getDashboardActivityCalendar(
      resolver(), { year: 2027, month: 1 }, new Date("2026-12-16T01:00:00.000Z"),
    );

    expect(result).toEqual({ state: "unavailable", data: null, selectedDate: null });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("returns the selected day's permitted movement category counts without transaction detail", async () => {
    mocks.execute.mockResolvedValueOnce([{ activity_date: "2026-12-16", category: "transfer", count: 1 }]);
    const result = await getDashboardActivityCalendar(
      resolver(), { year: 2026, month: 12 }, new Date("2026-12-16T10:00:00.000Z"), "2026-12-16",
    );
    expect(result).toEqual({
      state: "ready", selectedDate: "2026-12-16",
      data: [{ date: "2026-12-16", count: 1, categories: [{ category: "transfer", count: 1 }] }],
    });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const compiled = new PgDialect().sqlToQuery(mocks.execute.mock.calls[0]![0]);
    expect(compiled.sql).toContain('"inventory_transactions"');
    expect(compiled.sql).toContain('"movement_type"');
    expect(compiled.sql).toContain("Asia/Manila");
    expect(compiled.sql).not.toMatch(/cost|margin|revenue|price|valuation/i);
  });

  it("does not load events for an invalid or future selected day", async () => {
    const result = await getDashboardActivityCalendar(
      resolver(), { year: 2026, month: 12 }, new Date("2026-12-16T10:00:00.000Z"), "2026-12-17",
    );
    expect(result.selectedDate).toBeNull();
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
});
