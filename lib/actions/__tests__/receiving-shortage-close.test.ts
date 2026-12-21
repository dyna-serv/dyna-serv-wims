import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn() }));
vi.mock("@/lib/rbac/guard", () => ({ requirePermission: mocks.permission }));

import { closeWrrWithShortage } from "../receiving";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";

const resolver = {} as never;

function makeDb(openRows: unknown[]) {
  const updates: unknown[] = [];
  const tables: Array<Record<PropertyKey, unknown>> = [];
  const db = {
    select: vi.fn(() => {
      const chain: Record<string, unknown> = {};
      chain.from = vi.fn((table: Record<PropertyKey, unknown>) => { tables.push(table); return chain; });
      chain.where = vi.fn(() => chain);
      chain.limit = vi.fn(() => chain);
      chain.for = vi.fn(() => {
        const tableName = tables.shift()?.[Symbol.for("drizzle:Name")];
        return Promise.resolve(tableName === "receiving_discrepancies" ? openRows : [{ id: "wrr-1", status: "receiving_in_progress" }]);
      });
      return chain;
    }),
    update: vi.fn(() => ({ set: vi.fn((value: unknown) => { updates.push(value); return { where: vi.fn(async () => undefined) }; }) })),
  };
  return { db, updates };
}

describe("closeWrrWithShortage discrepancy guard", () => {
  beforeEach(() => {
    mocks.permission.mockResolvedValue({ kind: "authorized", context: { userId: "supervisor-1" } });
  });

  it("keeps the WRR open while any receiving discrepancy is unresolved", async () => {
    const fixture = makeDb([{ id: "discrepancy-1" }]);
    const result = await closeWrrWithShortage(resolver, "wrr-1", "shortage accepted", mockRlsDeps(fixture.db).deps);
    expect(result).toEqual({ ok: false, error: "Resolve every receiving discrepancy before closing this WRR." });
    expect(fixture.updates).toHaveLength(0);
  });

  it("confirms a shortage only after all discrepancy records are resolved", async () => {
    const fixture = makeDb([]);
    const result = await closeWrrWithShortage(resolver, "wrr-1", "shortage accepted", mockRlsDeps(fixture.db).deps);
    expect(result).toEqual({ ok: true });
    expect(fixture.updates).toContainEqual(expect.objectContaining({ status: "confirmed" }));
  });
});
