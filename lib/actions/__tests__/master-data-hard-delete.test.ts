import { describe, expect, it, vi } from "vitest";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { hardDeleteMasterRecord } from "../master-data-hard-delete";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";

const permitted: RequestAuthorizationResolver = {
  getContext: vi.fn(async () => ({ kind: "authorized" as const, context: {
    userId: "11111111-1111-1111-1111-111111111111", profileStatus: "active" as const,
    activeRoleKeys: ["administrator"], grants: [{ resource: "items", action: "manage", scopeKind: "global" as const }], partyScopes: [],
  } })),
};
const denied: RequestAuthorizationResolver = {
  getContext: vi.fn(async () => ({ kind: "forbidden" as const, reason: "missing_profile" as const })),
};
const itemId = "22222222-2222-2222-2222-222222222222";

function dbWith(insert = vi.fn(() => ({ values: vi.fn(async () => undefined) }))) {
  return { execute: vi.fn(), insert, _insert: insert };
}

describe("hardDeleteMasterRecord", () => {
  it("requires the existing manage capability before opening a transaction", async () => {
    const db = dbWith();
    const { deps } = mockRlsDeps(db);
    const result = await hardDeleteMasterRecord(denied, "material", itemId, "Duplicate unused import", deps);
    expect(result.ok).toBe(false);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it("blocks a material with any foreign-key reference and reports its category", async () => {
    const db = dbWith();
    db.execute
      .mockResolvedValueOnce([{ id: itemId }])
      .mockResolvedValueOnce([{ child_schema: "public", child_table: "lots", child_columns: ["item_id"], parent_columns: ["id"] }])
      .mockResolvedValueOnce([{ found: true }]);
    const { deps } = mockRlsDeps(db);
    const result = await hardDeleteMasterRecord(permitted, "material", itemId, "Duplicate unused import", deps);
    expect(result).toEqual({ ok: false, error: "Material cannot be deleted because it has linked records.", blockers: ["lots"] });
    expect(db._insert).not.toHaveBeenCalled();
  });

  it("audits and removes an eligible unused material in the same transaction", async () => {
    const insert = vi.fn(() => ({ values: vi.fn(async () => undefined) }));
    const db = dbWith(insert);
    db.execute
      .mockResolvedValueOnce([{ id: itemId }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: itemId }]);
    const { deps, conn } = mockRlsDeps(db);
    const result = await hardDeleteMasterRecord(permitted, "material", itemId, "Duplicate unused import", deps);
    expect(result).toEqual({ ok: true });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(db.execute).toHaveBeenCalledTimes(4);
    expect(conn.commit).toHaveBeenCalledOnce();
  });
});
