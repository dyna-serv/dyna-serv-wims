// The link between an imported CIPL and the WRR it populates.
//
// `uploadAndParseCiplDocument` stores the file and returns its object path,
// but nothing carried that path into the created WRR: `wrr_documents
// .cipl_file_url` was never written, so the bucket accumulated objects
// belonging to no row and a receiving document had no link back to the file
// its expected lines came from. There was also no `audit_log` entry for an
// import that populates a receiving document.
//
// Traceability:
//   specs/01-core-data-model/design.md §1.2 — audit_log is the immutable,
//     cross-entity accountability record.
//   specs/04-services-and-infrastructure/design.md §10.2 — object path
//     convention `cipl/{wrr_id}/{upload_uuid}/{sanitized-filename}`.
//   specs/07-incoming-receiving/design.md §5.1b — implemented CIPL import
//     contract.
//   specs/00-steering/import-pipeline-audit-2026-12-11.md A8.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthorizationContext, RequestAuthorizationResolver } from "@/lib/rbac/session";
import { createWrr } from "../receiving";
import { db } from "@/lib/db/client";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";

const WRR_ID = "11111111-1111-1111-1111-111111111111";
const UPLOAD_ID = "22222222-2222-2222-2222-222222222222";
const ITEM_ID = "33333333-3333-3333-3333-333333333333";
const CIPL_PATH = `cipl/${WRR_ID}/${UPLOAD_ID}/cipl.xlsx`;

const confirmContext: AuthorizationContext = {
  userId: "user-uuid-staff",
  profileStatus: "active",
  activeRoleKeys: ["warehouse_staff"],
  grants: [{ resource: "receiving", action: "confirm", scopeKind: "global" }],
  partyScopes: [],
};

const resolver = (): RequestAuthorizationResolver => ({
  getContext: vi.fn(async () => ({ kind: "authorized" as const, context: confirmContext })),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

function chainOf(rows: unknown[]) {
  const resolved = Promise.resolve(rows);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chain: Record<string, any> = {};
  for (const method of ["from", "where", "leftJoin", "orderBy", "limit", "offset"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain["then"] = resolved.then.bind(resolved);
  chain["catch"] = resolved.catch.bind(resolved);
  chain["finally"] = resolved.finally.bind(resolved);
  return chain;
}

function makeDb() {
  const inserted: AnyRecord[] = [];
  const dbMock = {
    _inserted: inserted,
    select: vi.fn(() => {
      const chain = chainOf([]);
      chain.from.mockImplementation((table: Record<PropertyKey, unknown>) =>
        table[Symbol.for("drizzle:Name")] === "parties"
          ? chainOf([{
              id: "party-uuid-vendor",
              isActive: true,
              role: "customer",
              relationship: "vmi_customer",
              relationshipIsActive: true,
            }])
          : table[Symbol.for("drizzle:Name")] === "items"
            ? chainOf([{
                id: ITEM_ID,
                defaultSupplierPartyId: "party-uuid-vendor",
                isActive: true,
                isPerishable: false,
                spq: 1,
                uom: "piece",
              }])
          : chain,
      );
      return chain;
    }),
    insert: vi.fn(() => ({
      values: vi.fn((row: AnyRecord) => {
        inserted.push(row);
        const query = {
          onConflictDoNothing: vi.fn(() => query),
          returning: vi.fn().mockResolvedValue([{ id: WRR_ID }]),
        };
        return query;
      }),
    })),
  };
  return dbMock;
}

function input(overrides: AnyRecord = {}) {
  return {
    id: WRR_ID,
    vendorPartyId: "party-uuid-vendor",
    flowType: "vmi",
    commercialInvoiceNo: "INV-2026-77",
    lines: [{
      itemId: ITEM_ID,
      lotNumber: "LOT-001",
      expectedQty: 100,
      unitCbm: 0.5,
      uom: "piece",
      disposition: "store",
      itemCode: "ITEM-101",
    }],
    ...overrides,
  };
}

/** The single `db.insert` the action makes outside its RLS transaction. */
function auditValues() {
  const call = vi.mocked(db.insert).mock.results[0];
  expect(call).toBeDefined();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const values = (call.value as any).values as ReturnType<typeof vi.fn>;
  return values.mock.calls[0][0];
}

describe("A8 — the imported CIPL is linked to the WRR it populates", () => {
  beforeEach(() => vi.clearAllMocks());

  it("persists the uploaded object's path on the WRR header", async () => {
    const mockDb = makeDb();

    const result = await createWrr(resolver(), input({ ciplFileUrl: CIPL_PATH }), mockRlsDeps(mockDb).deps);

    expect(result.ok).toBe(true);
    expect(mockDb._inserted[0]).toMatchObject({ id: WRR_ID, ciplFileUrl: CIPL_PATH });
  });

  it("records the import in the audit log, naming the actor, the object, and the line count", async () => {
    await createWrr(resolver(), input({ ciplFileUrl: CIPL_PATH }), mockRlsDeps(makeDb()).deps);

    expect(auditValues()).toMatchObject({
      actorUserId: "user-uuid-staff",
      actorRole: "warehouse_staff",
      action: "wrr_imported_from_cipl",
      entityType: "wrr_documents",
      entityId: WRR_ID,
      afterData: { ciplFileUrl: CIPL_PATH, lineCount: 1, commercialInvoiceNo: "INV-2026-77" },
    });
  });

  it("writes no audit entry for a WRR that was keyed in rather than imported", async () => {
    const result = await createWrr(resolver(), input(), mockRlsDeps(makeDb()).deps);

    expect(result.ok).toBe(true);
    expect(db.insert).not.toHaveBeenCalled();
  });

  // The path is client-supplied and the WRR detail page later signs it for
  // download, so it is confined to this WRR's own prefix.
  it.each([
    ["another WRR's prefix", `cipl/33333333-3333-3333-3333-333333333333/${UPLOAD_ID}/other.xlsx`],
    ["a traversal segment", `cipl/${WRR_ID}/${UPLOAD_ID}/../../../secrets.xlsx`],
    ["another bucket's object", "private/credentials.json"],
  ])("refuses %s as the CIPL reference", async (_label, ciplFileUrl) => {
    const mockDb = makeDb();

    const result = await createWrr(resolver(), input({ ciplFileUrl }), mockRlsDeps(mockDb).deps);

    expect(result.ok).toBe(false);
    expect(mockDb._inserted).toEqual([]);
    expect(db.insert).not.toHaveBeenCalled();
  });
});
