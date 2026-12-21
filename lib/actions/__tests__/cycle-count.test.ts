/* eslint-disable @typescript-eslint/no-explicit-any -- fluent DB chains intentionally mirror the transaction-bound Drizzle mock surface. */
import { describe, expect, it, vi } from "vitest";
import type { AuthorizationContext, RequestAuthorizationResolver } from "@/lib/rbac/session";
import { cycleCountEvents, cycleCountLines, cycleCountSessions } from "@/lib/db/schema/cycle_count";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { lots } from "@/lib/db/schema/lots";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";
import { postCycleCount, recordCycleCount, rejectCycleCount } from "../cycle-count";

const supervisor: AuthorizationContext = {
  userId: "reviewer-1",
  profileStatus: "active",
  activeRoleKeys: ["supervisor"],
  grants: [
    { resource: "cycle_count", action: "count", scopeKind: "global" },
    { resource: "cycle_count", action: "review", scopeKind: "global" },
    { resource: "cycle_count", action: "post", scopeKind: "global" },
  ],
  partyScopes: [],
};

const resolver: RequestAuthorizationResolver = {
  getContext: vi.fn(async () => ({ kind: "authorized" as const, context: supervisor })),
};

describe("cycle count edge cases", () => {
  it.each([
    [-1, "invalid_count"],
    [1.5, "invalid_count"],
    [2_147_483_648, "count_exceeds_limit"],
    [Number.MAX_SAFE_INTEGER, "count_exceeds_limit"],
  ])("rejects unsafe physical count %s", async (value, reason) => {
    const result = await recordCycleCount(resolver, "session", "line", value);
    expect(result).toEqual({ ok: false, reason });
  });

  it("blocks pallet carton-to-unit conversion above the database integer limit", async () => {
    const rows = [
      { status: "counting" },
      { id: "line", systemQty: 100, lineKind: "pallet", spqSnapshot: 2 },
    ];
    let readIndex = 0;
    const db = {
      select: () => {
        const chain: Record<string, any> = {
          from: () => chain,
          where: () => chain,
          limit: () => chain,
          for: () => chain,
          then: (resolve: (value: unknown) => unknown) => Promise.resolve([rows[readIndex++]]).then(resolve),
        };
        return chain;
      },
      update: vi.fn(),
      insert: vi.fn(),
    };
    const { deps } = mockRlsDeps(db);
    const result = await recordCycleCount(resolver, "session", "line", 2_147_483_647, undefined, false, deps);
    expect(result).toEqual({ ok: false, reason: "count_exceeds_limit" });
  });

  it("requires an explicit confirmation for a zero count", async () => {
    const result = await recordCycleCount(resolver, "session", "line", 0);
    expect(result).toEqual({ ok: false, reason: "zero_confirmation_required" });
  });

  it("records supervisor rejection as a rejection event, not an approval", async () => {
    const session = { status: "submitted" };
    let sessionUpdate: Record<string, unknown> | undefined;
    let event: Record<string, unknown> | undefined;
    const db = {
      select: () => {
        const chain: Record<string, any> = {
          from: () => chain,
          where: () => chain,
          limit: () => chain,
          for: () => chain,
          then: (resolve: (value: unknown) => unknown) => Promise.resolve([session]).then(resolve),
        };
        return chain;
      },
      update: (table: unknown) => ({
        set: (value: Record<string, unknown>) => {
          if (table === cycleCountSessions) sessionUpdate = value;
          return { where: () => Promise.resolve(undefined) };
        },
      }),
      insert: (table: unknown) => ({
        values: (value: Record<string, unknown>) => {
          if (table === cycleCountEvents) event = value;
          return Promise.resolve(undefined);
        },
      }),
    };
    const { deps } = mockRlsDeps(db);
    const result = await rejectCycleCount(resolver, "session", "Recount this line", deps);
    expect(result).toEqual({ ok: true });
    expect(sessionUpdate).toMatchObject({ status: "rejected", rejectionReason: "Recount this line" });
    expect(sessionUpdate).not.toHaveProperty("approvedByUserId");
    expect(event).toMatchObject({ sessionId: "session", eventType: "rejected", actorUserId: supervisor.userId });
  });

  it("rolls back the entire post when a later balance has a stale snapshot", async () => {
    const lines = [
      { id: "line-a", balanceId: "balance-a", balanceVersion: 1, countedQty: 11, variance: 1, lineKind: "loose", lotId: "lot-a", itemId: "item-a", locationId: "location", systemQty: 10 },
      { id: "line-b", balanceId: "balance-b", balanceVersion: 1, countedQty: 9, variance: -1, lineKind: "loose", lotId: "lot-b", itemId: "item-b", locationId: "location", systemQty: 10 },
    ];
    const balanceRows = new Map([
      ["balance-a", { qtyRemaining: 10, qtyCommitted: 0, version: 1 }],
      ["balance-b", { qtyRemaining: 10, qtyCommitted: 0, version: 2 }],
    ]);
    const writes: string[] = [];
    let balanceReads = 0;
    const makeSelect = () => {
      let table: unknown;
      const chain: Record<string, any> = {
        from: (value: unknown) => { table = value; return chain; },
        where: () => chain,
        for: () => chain,
        limit: () => chain,
        then: (resolve: (value: unknown) => unknown) => {
          if (table === cycleCountSessions) return Promise.resolve([{ status: "approved", countNumber: "CC-1" }]).then(resolve);
          if (table === cycleCountLines) return Promise.resolve(lines).then(resolve);
          if (table === lotLocationBalances) {
            balanceReads += 1;
            const id = balanceReads === 1 ? "balance-a" : "balance-b";
            return Promise.resolve([balanceRows.get(id)]).then(resolve);
          }
          if (table === lots) return Promise.resolve([{ flowType: "trading" }]).then(resolve);
          return Promise.resolve([]).then(resolve);
        },
      };
      return chain;
    };
    const db = {
      select: () => makeSelect(),
      update: (table: unknown) => ({
        set: () => ({
          where: () => ({
            returning: async () => {
              if (table === lotLocationBalances) writes.push("balance-update");
              if (table === cycleCountLines) writes.push("line-status-update");
              return [{ id: "balance-a" }];
            },
            then: (resolve: (value: unknown) => unknown) => {
              writes.push("update");
              return Promise.resolve(undefined).then(resolve);
            },
          }),
        }),
      }),
      insert: (table: unknown) => ({
        values: async () => { if (table === inventoryTransactions) writes.push("transaction-insert"); },
      }),
      execute: async () => [],
    };
    const { deps, conn } = mockRlsDeps(db);
    const result = await postCycleCount(resolver, "session", deps);
    expect(result).toEqual({ ok: false, reason: "stale_snapshot" });
    expect(writes).toContain("balance-update");
    expect(writes).toContain("transaction-insert");
    expect(conn.rollback).toHaveBeenCalledOnce();
    expect(conn.commit).not.toHaveBeenCalled();
  });
});
