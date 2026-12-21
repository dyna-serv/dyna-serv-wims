import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolver: vi.fn(), permission: vi.fn() }));
vi.mock("@/lib/auth/page-resolver", () => ({ createPageResolver: mocks.resolver }));
vi.mock("@/lib/rbac/guard", () => ({ requirePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { resolveReceivingDiscrepancy } from "../receiving-discrepancies";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";

function makeDb({ auditFails = false }: { auditFails?: boolean } = {}) {
  const updates: unknown[] = [];
  const auditValues: unknown[] = [];
  const db = {
    update: vi.fn(() => ({
      set: vi.fn((values: unknown) => {
        updates.push(values);
        return { where: vi.fn(() => ({ returning: vi.fn().mockResolvedValue([{ id: "osd-1", wrrId: "wrr-1" }]) })) };
      }),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((values: unknown) => {
        auditValues.push(values);
        if (auditFails) throw new Error("audit unavailable");
        return Promise.resolve();
      }),
    })),
  };
  return { db, updates, auditValues };
}

describe("resolveReceivingDiscrepancy", () => {
  beforeEach(() => {
    mocks.resolver.mockResolvedValue({});
    mocks.permission.mockResolvedValue({ kind: "authorized", context: { userId: "supervisor-1", activeRoleKeys: ["supervisor"] } });
  });

  it("requires an accountable resolution note", async () => {
    const fixture = makeDb();
    const result = await resolveReceivingDiscrepancy("osd-1", "variance_accepted", "   ", mockRlsDeps(fixture.db).deps);
    expect(result).toEqual({ ok: false, error: "Add a resolution note before closing this discrepancy." });
    expect(fixture.updates).toHaveLength(0);
  });

  it("records the resolution and audit entry in one transaction", async () => {
    const fixture = makeDb();
    const transaction = mockRlsDeps(fixture.db);
    const result = await resolveReceivingDiscrepancy("osd-1", "variance_accepted", "Count accepted by supervisor", transaction.deps);
    expect(result).toEqual({ ok: true });
    expect(fixture.updates).toContainEqual(expect.objectContaining({ status: "resolved", resolutionNotes: "Count accepted by supervisor", resolvedByUserId: "supervisor-1" }));
    expect(fixture.auditValues).toHaveLength(1);
    expect(transaction.conn.commit).toHaveBeenCalledOnce();
  });

  it("rolls back resolution when its audit event cannot be written", async () => {
    const fixture = makeDb({ auditFails: true });
    const transaction = mockRlsDeps(fixture.db);
    const result = await resolveReceivingDiscrepancy("osd-1", "variance_accepted", "Count accepted by supervisor", transaction.deps);
    expect(result).toEqual({ ok: false, error: "The discrepancy was not resolved. Refresh the record and try again." });
    expect(transaction.conn.rollback).toHaveBeenCalledOnce();
  });
});
