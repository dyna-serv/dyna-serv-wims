// RED-step unit tests for lib/actions/withdrawals.ts (does not exist yet).
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R1.3 — pick-list generation SHALL validate item_code_is_provisional for
//             every requested line and SHALL refuse with a recoverable
//             validation error naming the blocking item(s)
//     R5.1 — commitment SHALL be an explicit, authorized online server command
//     R5.2 — command SHALL atomically revalidate selected quantities, stock,
//             lot eligibility/order, existing commitments, and party/flow scope
//     R5.3 — on success system SHALL reserve selected quantities and generate
//             the operational pick_list
//     R7.5 — final dispatch confirmation SHALL atomically verify commitment
//             and scans, decrement authoritative inventory, release committed
//             quantity, transition pick list, and insert immutable transaction
//     R7.6 — duplicate/lost-response SHALL return original outcome, never
//             decrement inventory twice
//     R9.1 — Outgoing Ledger SHALL be a filtered view of authoritative
//             inventory_transactions, primarily movement_type = 'pick'
//     R10.1 — pick-list generation, commitment, dispatch, ledger reads, and
//             document access SHALL use current server capability checks
//     R10.2 — client-supplied values SHALL NOT establish authorization
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md
//     §6 — Stage 1 commitment transaction
//     §7 — Stage 2 physical execution and dispatch transaction
//     §9 — Outgoing ledger design
//   specs/02-rbac-roles/design.md §3.2 — capability names:
//     withdrawal.request, withdrawal.execute, withdrawal.view
//
// Acceptance criteria covered (requirements.md §5):
//   "Stage 1 commitment reserves stock without decrementing inventory and
//    creates exactly one operational pick_list."
//   "Stage 2 confirmation decrements qty_remaining, releases qty_committed,
//    writes exactly one immutable pick transaction."
//   "Pick-list generation is refused, with no partial pick list created, for
//    any requested line whose item_code_is_provisional is true."
//   "Duplicate/lost-response/concurrent operations do not double-reserve or
//    double-decrement."
//
// ---------------------------------------------------------------------------
// Expected module contract for lib/actions/withdrawals.ts (for backend-builder):
//
//   import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
//
//   type DbLike = {
//     select: (...args: any[]) => any;
//     insert: (...args: any[]) => any;
//     update: (...args: any[]) => any;
//   };
//
//   export type CommitWithdrawalResult =
//     | { ok: true; pickListId: string }
//     | { ok: false; errors: string[] };
//
//   export type DispatchPickListResult =
//     | { ok: true }
//     | { ok: false; errors: string[] };
//
//   export type ListOutgoingLedgerResult =
//     | { rows: OutgoingLedgerRow[]; total: number }
//     | { ok: false; errors: string[] };
//
//   // Stage 1: validate, allocate, reserve, and create pick_list.
//   // Requires withdrawal.request capability.
//   export async function commitWithdrawal(
//     resolver: RequestAuthorizationResolver,
//     db: DbLike,
//     input: unknown,
//   ): Promise<CommitWithdrawalResult>;
//
//   // Stage 2: verify scans, decrement inventory, release reservation,
//   //          write pick transaction, transition pick list.
//   // Requires withdrawal.execute capability.
//   export async function dispatchPickList(
//     resolver: RequestAuthorizationResolver,
//     db: DbLike,
//     pickListId: string,
//   ): Promise<DispatchPickListResult>;
//
//   // Read-only outgoing ledger query.
//   // Requires withdrawal.view capability.
//   export async function listOutgoingLedger(
//     resolver: RequestAuthorizationResolver,
//     db: DbLike,
//     opts: { limit: number; offset: number },
//   ): Promise<ListOutgoingLedgerResult>;
//
// ---------------------------------------------------------------------------

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
// These tests cover reservation and dispatch inventory effects. Approval
// snapshot behavior has its own adapter contract; provide an approved review
// at this boundary so the inventory tests continue exercising Stage 2.
vi.mock("@/lib/approval/pick-list-review-state", () => ({
  currentApprovedPickListReview: vi.fn(async () => ({ id: "approved-pick-list-review" })),
}));

// Expiry fixtures here are 2026 dates. Pin the wall clock before them so the
// expiry gate (block_release) reads them as in-date, as the fixtures intend.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-15T00:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});
import type {
  AuthorizationContext,
  AuthorizationResolution,
  RequestAuthorizationResolver,
} from "@/lib/rbac/session";
import {
  commitWithdrawal,
  markPickListPicked,
  requestFifoOverride,
  dispatchPickList,
  selectPickUnit,
  listOutgoingLedger,
  updateCommittedPickListLineItems,
} from "../withdrawals";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import {
  inventoryCommitments,
  inventoryCommitmentLines,
} from "@/lib/db/schema/commitments";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { inventoryUnits } from "@/lib/db/schema/inventory_units";
import { locations } from "@/lib/db/schema/locations";
import { pallets } from "@/lib/db/schema/pallets";
import { palletPickAllocations, outboundPalletDiscrepancies } from "@/lib/db/schema/pallet-pick-canonical";

// ---------------------------------------------------------------------------
// Resolver mock helpers
// ---------------------------------------------------------------------------

function makeResolver(
  resolution: AuthorizationResolution,
): RequestAuthorizationResolver {
  return {
    getContext: vi.fn(async () => resolution),
  };
}

// Supervisor — has pick_list.generate, dispatch.execute, pick_list.read.
// 2026-08-08: fixture corrected from the invented "withdrawal" resource
// (never seeded, contradicted 05's explicit no-withdrawal-model rule) to
// the already-approved 05/02 capability vocabulary the app code now
// actually checks — see revision-log.md.
const supervisorContext: AuthorizationContext = {
  userId: "user-uuid-supervisor",
  profileStatus: "active",
  activeRoleKeys: ["supervisor"],
  grants: [
    { resource: "pick_list", action: "generate", scopeKind: "global" },
    { resource: "dispatch", action: "execute", scopeKind: "global" },
    { resource: "pick_list", action: "read", scopeKind: "global" },
    { resource: "fifo_override", action: "request", scopeKind: "global" },
  ],
  partyScopes: [],
};

// Warehouse staff — has dispatch.execute and pick_list.read; NOT pick_list.generate
const warehouseStaffContext: AuthorizationContext = {
  userId: "user-uuid-staff",
  profileStatus: "active",
  activeRoleKeys: ["warehouse_staff"],
  grants: [
    { resource: "dispatch", action: "execute", scopeKind: "global" },
    { resource: "pick_list", action: "read", scopeKind: "global" },
  ],
  partyScopes: [],
};

// No relevant capabilities at all
const unauthorizedContext: AuthorizationContext = {
  userId: "user-uuid-unauthorized",
  profileStatus: "active",
  activeRoleKeys: ["warehouse_staff"],
  grants: [],
  partyScopes: [],
};

const supervisorResolver = () =>
  makeResolver({ kind: "authorized", context: supervisorContext });

const warehouseStaffResolver = () =>
  makeResolver({ kind: "authorized", context: warehouseStaffContext });

const unauthorizedResolver = () =>
  makeResolver({ kind: "authorized", context: unauthorizedContext });

const pickerResolver = () =>
  makeResolver({
    kind: "authorized",
    context: {
      ...warehouseStaffContext,
      grants: [
        ...warehouseStaffContext.grants,
        { resource: "pick_list", action: "execute", scopeKind: "global" },
      ],
    },
  });

describe("committed pick-list corrections", () => {
  it("rejects malformed revision data before touching reservations", async () => {
    const result = await updateCommittedPickListLineItems(pickerResolver(), "pick-list-1", [
      { itemId: "invalid-item-id", customerItemCode: "PART-1", qty: 0 },
    ], { clientRequestId: "invalid-request", reason: "correction" });

    expect(result).toEqual({ ok: false, errors: ["invalid_payload"] });
  });
});

// ---------------------------------------------------------------------------
// DB mock helpers
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

// `forCalls` is an optional shared out-param: every `.for(strength)` call on
// a chain built by this function pushes `strength` onto it. Kept optional
// (defaulting to a throwaway array) so every pre-existing call site that
// doesn't care about row-lock assertions is unaffected. `.for()` returns the
// same chain (like every other method here) so it composes at any position
// in the real Drizzle chain, e.g. `.from(...).where(...).limit(1).for('update')`.
function makeSelectChain(rows: unknown[], forCalls: string[] = []) {
  const resolved = Promise.resolve(rows);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chain: Record<string, any> = {};
  for (const method of ["from", "where", "leftJoin", "orderBy", "limit", "offset", "innerJoin"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain["for"] = vi.fn((strength: string) => {
    forCalls.push(strength);
    return chain;
  });
  chain["then"] = resolved.then.bind(resolved);
  chain["catch"] = resolved.catch.bind(resolved);
  chain["finally"] = resolved.finally.bind(resolved);
  return chain;
}

// Available inventory_units rows for one commit line, one row per carton.
function cartonRows(count: number, locationId = "loc-uuid-1", prefix = "carton"): AnyRecord[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-id-${i + 1}`,
    unitId: `${prefix}-unit-${i + 1}`,
    cartonId: `${prefix.toUpperCase()}-${i + 1}`,
    unitIndex: i + 1,
    locationId,
  }));
}

function makeWithdrawalDb(
  pickListRows: AnyRecord[] = [],
  selectRows: unknown[][] = [],
  cartonQueue: AnyRecord[][] = [],
  sourceLocationRows: AnyRecord[] = [],
  sourcePalletRows?: AnyRecord[],
) {
  // Each inventory_units select (one per commit line) consumes the next entry in
  // cartonQueue. The following carton update returns those same rows, as the
  // real UPDATE ... RETURNING would for rows it locked and changed.
  let lastCartonSelect: AnyRecord[] = [];
  const cartonMode = cartonQueue.length > 0;
  const inserted: unknown[] = [];
  const updated: unknown[] = [];
  // Shared across every `db.select()` call this db instance produces, so a
  // test can assert `.for('update')` was requested at all without caring
  // which individual chain instance it was called on.
  const forCalls: string[] = [];
  const organizationRows = [
    { id: "party-uuid-customer", isActive: true, role: "customer", relationship: "vmi_customer", relationshipIsActive: true },
    { id: "party-uuid-customer", isActive: true, role: "customer", relationship: "trading_customer", relationshipIsActive: true },
    { id: "party-uuid-customer", isActive: true, role: "supplier", relationship: "trading_supplier", relationshipIsActive: true },
    { id: "party-uuid-customer", isActive: true, role: "end_customer", relationship: null, relationshipIsActive: true },
    { id: "party-uuid-owner", isActive: true, role: "customer", relationship: "vmi_customer", relationshipIsActive: true },
    { id: "party-uuid-owner", isActive: true, role: "customer", relationship: "trading_customer", relationshipIsActive: true },
    { id: "party-uuid-owner", isActive: true, role: "supplier", relationship: "trading_supplier", relationshipIsActive: true },
    { id: "party-uuid-owner", isActive: true, role: "end_customer", relationship: null, relationshipIsActive: true },
  ];

  return {
    _inserted: inserted,
    _updated: updated,
    _forCalls: forCalls,
    execute: vi.fn().mockResolvedValue([]),

    select: vi.fn().mockImplementation((selection?: Record<string, unknown>) => {
      const chain = makeSelectChain([], forCalls);
      chain.from.mockImplementation((table: Record<PropertyKey, unknown>) => {
        const tableName = table[Symbol.for("drizzle:Name")];
        if (tableName === "parties") {
          return makeSelectChain(organizationRows, forCalls);
        }
        if (tableName === "trading_policies") {
          return makeSelectChain([{
            id: "trading-policy-uuid-1",
            partyId: "party-uuid-customer",
            itemId: "item-uuid-1",
            buyCost: "10.0000",
            buyCurrency: "PHP",
            marginType: "percentage",
            marginValue: "10.0000",
            sellPrice: "11.0000",
            sellPriceIsOverride: false,
            sellCurrency: "PHP",
            fxSource: null,
            isActive: true,
            effectiveFrom: new Date("2020-01-01T00:00:00.000Z"),
            effectiveTo: null,
          }], forCalls);
        }
        if (tableName === "forex_rates") {
          return makeSelectChain([], forCalls);
        }
        if (tableName === "pallet_contents") {
          return makeSelectChain(sourcePalletRows ?? [{
            palletUuid: "source-pallet-uuid-1", palletId: "PAL-0001", createdAt: new Date("2026-08-01T00:00:00Z"),
            contentId: "pallet-content-uuid-1", contentCartons: 20, contentQty: 100,
            contentCartonsRemaining: 20, spqSnapshot: 5,
          }], forCalls);
        }
        if (tableName === "pallet_pick_allocations") {
          const itemId = "pick-list-item-uuid-1";
          const isPicked = pickListRows.some((row) => row.status === "for_dispatch" || row.status === "picked");
          return makeSelectChain(isPicked ? [{ pickListItemId: itemId, itemCode: "ITEM-01", palletId: "PAL-0001", quantityReserved: 10, quantityPicked: 10, reservedCartons: 1, pickedCartons: 1, releasedCartons: 0, status: "picked" }] : [], forCalls);
        }
        if (tableName === "outbound_pallet_discrepancies") {
          return makeSelectChain([], forCalls);
        }
        if (tableName === "locations") {
          if (selection && Object.keys(selection).length === 1 && "id" in selection) {
            return makeSelectChain(sourceLocationRows, forCalls);
          }
          return makeSelectChain([{ isActive: true, locationType: "storage" }], forCalls);
        }
        if (cartonMode && tableName === "inventory_units") {
          lastCartonSelect = cartonQueue.shift() ?? [];
          return makeSelectChain(lastCartonSelect, forCalls);
        }
        return makeSelectChain(selectRows.shift() ?? pickListRows, forCalls);
      });
      return chain;
    }),

    insert: vi.fn().mockImplementation(() => ({
      values: vi.fn().mockImplementation((row: unknown) => {
        inserted.push(row);
        return {
          returning: vi.fn().mockResolvedValue([{ id: "new-uuid-generated", requestNumber: "AR-000001" }]),
        };
      }),
    })),

    update: vi.fn().mockImplementation((table: Record<PropertyKey, unknown>) => ({
      set: vi.fn().mockImplementation((vals: unknown) => {
        updated.push(vals);
        const isCartonUpdate = cartonMode && table?.[Symbol.for("drizzle:Name")] === "inventory_units";
        return {
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue(
              isCartonUpdate ? lastCartonSelect.map((carton) => ({ id: carton.id })) : [{ id: "balance-uuid-1" }],
            ),
          }),
        };
      }),
    })),
  };
}

// ---------------------------------------------------------------------------
// Fixture builders
// ---------------------------------------------------------------------------

function validCommitInput() {
  return {
    partyId: "party-uuid-customer",
    flowType: "trading",
    lines: [
      {
        itemId: "item-uuid-1",
        lotId: "lot-uuid-1",
        locationId: "loc-uuid-1",
        qty: 10,
        itemCodeIsProvisional: false,
      },
    ],
    idempotencyKey: "idem-key-abc-123",
  };
}

function pickListRow(overrides: Partial<AnyRecord> = {}): AnyRecord {
  return {
    id: "pick-list-uuid-existing",
    status: "allocated",
    customerPartyId: "party-uuid-customer",
    flowType: "trading",
    createdAt: new Date("2026-08-08T10:00:00Z"),
    createdBy: "user-uuid-supervisor",
    ...overrides,
  };
}

function allocationRow(overrides: Partial<AnyRecord> = {}): AnyRecord {
  return {
    balanceId: "balance-uuid-1",
    qtyRemaining: 25,
    qtyCommitted: 0,
    itemId: "item-uuid-1",
    itemCode: "ITEM-001",
    itemDescription: "Test item",
    itemMasterCustomerItemCode: null,
    wrrCustomerItemCode: null,
    dsgcItemNumber: "DSGC-001",
    supplierItemCode: "SUP-001",
    defaultSupplierPartyId: "party-uuid-customer",
    isPerishable: false,
    spq: 5,
    lotId: "lot-uuid-1",
    lotNumber: "LOT-001",
    lotStatus: "available",
    expiryPolicy: "block_release",
    expiryPolicyVersion: 1,
    lotFlowType: "trading",
    locationId: "loc-uuid-1",
    locationLabel: "A01-1",
    expiryDate: null,
    receivedAt: new Date("2026-08-01T00:00:00Z"),
    ...overrides,
  };
}

function commitmentLineRow(overrides: Partial<AnyRecord> = {}): AnyRecord {
  return {
    commitmentId: "commitment-uuid-1",
    commitmentStatus: "active",
    commitmentLineId: "commitment-line-uuid-1",
    commitmentLineStatus: "active",
    qtyCommitted: 10,
    balanceId: "balance-uuid-1",
    pickListItemId: "pick-list-item-uuid-1",
    itemId: "item-uuid-1",
    lotId: "lot-uuid-1",
    locationId: "loc-uuid-1",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// commitWithdrawal — Authorization
// (R5.1, R10.1, R10.2, design.md §6 step 1)
// ---------------------------------------------------------------------------

describe("commitWithdrawal — unauthorized (R5.1, R10.1, R10.2, design.md §6)", () => {
  it("(AC: withdrawal.request required) returns { ok: false, errors: ['forbidden'] } when resolver lacks withdrawal.request capability", async () => {
    const db = makeWithdrawalDb([], [[allocationRow()]]);

    const result = await commitWithdrawal(
      unauthorizedResolver(),
      validCommitInput(),
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Array.isArray(result.errors)).toBe(true);
      expect(result.errors).toContain("forbidden");
    }
    // No DB write must occur when forbidden
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("(AC: warehouse_staff lacks withdrawal.request) returns { ok: false, errors: ['forbidden'] } for a warehouse_staff user", async () => {
    const db = makeWithdrawalDb();

    const result = await commitWithdrawal(
      warehouseStaffResolver(),
      validCommitInput(),
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain("forbidden");
    }
    expect(db.insert).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// commitWithdrawal — Validation error
// (R1.2, design.md §6 step 3)
// ---------------------------------------------------------------------------

describe("commitWithdrawal — validation errors on input (R1.2, design.md §6)", () => {
  it("(AC: invalid input returns validation errors) returns { ok: false, errors } when input fails validation", async () => {
    const db = makeWithdrawalDb();

    const result = await commitWithdrawal(
      supervisorResolver(),
      {
        // partyId missing, flowType invalid
        flowType: "invalid_type",
        lines: [],
      },
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Array.isArray(result.errors)).toBe(true);
      expect(result.errors.length).toBeGreaterThan(0);
    }
    expect(db.insert).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// commitWithdrawal — Provisional item code gate
// (R1.3, design.md §6 step 4)
// ---------------------------------------------------------------------------

describe("commitWithdrawal — provisional item code blocks generation (R1.3, design.md §6 step 4)", () => {
  it("(AC: provisional code returns provisional_item_code error) returns { ok: false, errors: ['provisional_item_code'] } and creates NO pick list", async () => {
    const db = makeWithdrawalDb();

    const result = await commitWithdrawal(
      supervisorResolver(),
      {
        partyId: "party-uuid-customer",
        flowType: "trading",
        lines: [
          {
            itemId: "item-no-dsgc-number",
            lotId: "lot-uuid-1",
            locationId: "loc-uuid-1",
            qty: 5,
            itemCodeIsProvisional: true,
          },
        ],
      },
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain("provisional_item_code");
    }
    // No pick_list or commitment records may be inserted
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("(AC: single provisional line blocks entire multi-line generation) returns error and creates NO pick list even if other lines are valid", async () => {
    const db = makeWithdrawalDb();

    const result = await commitWithdrawal(
      supervisorResolver(),
      {
        partyId: "party-uuid-customer",
        flowType: "trading",
        lines: [
          {
            itemId: "item-valid",
            lotId: "lot-uuid-1",
            locationId: "loc-uuid-1",
            qty: 10,
            itemCodeIsProvisional: false,
          },
          {
            itemId: "item-provisional",
            lotId: "lot-uuid-2",
            locationId: "loc-uuid-2",
            qty: 5,
            itemCodeIsProvisional: true,
          },
        ],
      },
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain("provisional_item_code");
    }
    expect(db.insert).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// commitWithdrawal — Success
// (R5.1, R5.3, design.md §6)
// ---------------------------------------------------------------------------

describe("commitWithdrawal — success (R5.1, R5.3, design.md §6)", () => {
  it("persists an explicitly blank Pick List Item Code even when the catalog and WRR have values", async () => {
    const db = makeWithdrawalDb([], [[allocationRow({ itemCode: "INTERNAL-CATALOG-CODE", itemMasterCustomerItemCode: "CATALOG-PN", wrrCustomerItemCode: "WRR-CODE" })]], [cartonRows(2)]);
    const input = {
      ...validCommitInput(),
      lines: validCommitInput().lines.map((line) => ({ ...line, itemCode: "" })),
    };

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    expect(result.ok).toBe(true);
    expect(db._inserted).toContainEqual(expect.objectContaining({ itemCode: "" }));
  });

  it("stores WRR Item Code separately from the catalog Customer PN", async () => {
    const db = makeWithdrawalDb([], [[allocationRow({ itemMasterCustomerItemCode: "CATALOG-PN", wrrCustomerItemCode: "WRR-CUSTOMER-CODE" })]], [cartonRows(2)]);

    const result = await commitWithdrawal(
      supervisorResolver(),
      validCommitInput(),
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(true);
    expect(db._inserted).toContainEqual(expect.objectContaining({
      itemCode: "WRR-CUSTOMER-CODE",
      customerItemCode: "CATALOG-PN",
    }));
  });

  it("(AC: returns pickListId on success) returns { ok: true, pickListId: string } when authorized with valid non-provisional input", async () => {
    const db = makeWithdrawalDb([], [[allocationRow()]], [cartonRows(2)]);

    const result = await commitWithdrawal(
      supervisorResolver(),
      validCommitInput(),
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(typeof result.pickListId).toBe("string");
      expect(result.pickListId.length).toBeGreaterThan(0);
    }
    expect(db.insert).toHaveBeenCalled();
    expect(db._inserted).toContainEqual(expect.objectContaining({
      status: "allocated",
      endCustomerPartyId: "party-uuid-customer",
    }));
  });

  it("rebuilds FIFO allocation server-side instead of trusting the requested lot", async () => {
    const oldest = allocationRow({ lotId: "lot-oldest", lotNumber: "LOT-OLD", receivedAt: new Date("2026-01-01T00:00:00Z") });
    const newer = allocationRow({
      balanceId: "balance-uuid-2",
      lotId: "lot-newer",
      lotNumber: "LOT-NEW",
      receivedAt: new Date("2026-02-01T00:00:00Z"),
    });
    const db = makeWithdrawalDb([], [[oldest, newer]], [cartonRows(2, "loc-uuid-1", "oldest")]);
    const input = validCommitInput();
    input.lines[0].lotId = "lot-newer"; // browser tries to skip FIFO

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    expect(result.ok).toBe(true);
    expect(db._inserted).toContainEqual(expect.objectContaining({
      lotId: "lot-oldest",
      lotNumber: "LOT-OLD",
    }));
  });

  it("rejects a client-supplied organization that differs from the enrolled item organization", async () => {
    const db = makeWithdrawalDb([], [[allocationRow()]]);
    const input = validCommitInput();
    input.partyId = "other-party";

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    expect(result).toEqual({ ok: false, errors: ["unable_to_reserve_stock"] });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("accepts the lot owner organization for migrated VMI stock", async () => {
    const db = makeWithdrawalDb([], [[allocationRow({
      defaultSupplierPartyId: null,
      organizationPartyId: "party-uuid-owner",
      lotFlowType: "vmi",
    })]], [cartonRows(2)]);
    const input = validCommitInput();
    input.partyId = "party-uuid-owner";
    input.flowType = "vmi";

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    expect(result.ok).toBe(true);
    expect(db.insert).toHaveBeenCalled();
  });

  it("reserves a split pallet source from the exact selected location", async () => {
    const selectedLocation = "loc-uuid-2";
    const db = makeWithdrawalDb(
      [],
      [[allocationRow({ locationId: selectedLocation, locationLabel: "A05-2", qtyRemaining: 200 })]],
      [cartonRows(2, selectedLocation)],
      [],
      [{
        palletUuid: "split-pallet-uuid-1",
        palletId: "DSGC-PLT-20261228-000051",
        createdAt: new Date("2026-12-28T00:00:00Z"),
        contentId: "split-pallet-content-uuid-1",
        contentCartons: 20,
        contentQty: 100,
        contentCartonsRemaining: 20,
        spqSnapshot: 5,
      }],
    );
    const input = validCommitInput();
    input.lines[0].locationId = selectedLocation;

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    expect(result.ok).toBe(true);
    expect(db._inserted).toContainEqual(expect.objectContaining({
      sourceLocationId: selectedLocation,
      sourcePalletId: "split-pallet-uuid-1",
      palletContentId: "split-pallet-content-uuid-1",
      cartonsReserved: 2,
      quantityReserved: 10,
    }));
  });

  it("uses the exact alternate pallet only when an approval reference is supplied", async () => {
    const oldest = allocationRow({ lotId: "lot-oldest", lotNumber: "LOT-OLD", receivedAt: new Date("2026-01-01T00:00:00Z") });
    const newer = allocationRow({ balanceId: "balance-uuid-2", lotId: "lot-newer", lotNumber: "LOT-NEW", locationId: "loc-uuid-2", receivedAt: new Date("2026-02-01T00:00:00Z") });
    const db = makeWithdrawalDb([], [[oldest, newer]], [cartonRows(2, "loc-uuid-1", "oldest")]);
    const input = validCommitInput();
    input.lines[0].lotId = "lot-newer";
    input.lines[0].locationId = "loc-uuid-2";
    const approvedInput = { ...input, approvalRequestId: "approval-request-uuid" };

    const result = await commitWithdrawal(supervisorResolver(), approvedInput, mockRlsDeps(db).deps);

    expect(result.ok).toBe(true);
    expect(db.execute).toHaveBeenCalled();
    expect(db._inserted).toContainEqual(expect.objectContaining({ lotId: "lot-newer", locationId: "loc-uuid-2" }));
  });
});

describe("requestFifoOverride — exact alternate pallet approval", () => {
  it("creates a pending request for an out-of-sequence pallet", async () => {
    const oldest = allocationRow({ lotId: "lot-oldest", lotNumber: "LOT-OLD", receivedAt: new Date("2026-01-01T00:00:00Z"), allocationVersion: 4 });
    const newer = allocationRow({ balanceId: "balance-uuid-2", lotId: "lot-newer", lotNumber: "LOT-NEW", locationId: "loc-uuid-2", locationLabel: "B02-1", receivedAt: new Date("2026-02-01T00:00:00Z"), allocationVersion: 7 });
    const db = makeWithdrawalDb([], [[oldest, newer]]);
    const input = validCommitInput();
    input.lines[0].lotId = "lot-newer";
    input.lines[0].locationId = "loc-uuid-2";

    const before = Date.now();
    const result = await requestFifoOverride(supervisorResolver(), input, "Aisle A is temporarily inaccessible.", mockRlsDeps(db).deps);
    const after = Date.now();

    expect(result).toEqual({ ok: true, requestId: "new-uuid-generated", requestNumber: "AR-000001" });
    expect(db._inserted).toContainEqual(expect.objectContaining({
      approvalType: "fifo_override",
      targetResourceId: "balance-uuid-2",
    }));
    const requestSnapshot = (db._inserted as Array<{ approvalType?: string; targetSnapshot?: Record<string, unknown> }>).find(
      (row) => row.approvalType === "fifo_override",
    )?.targetSnapshot;
    expect(requestSnapshot?.pick_list_request).toEqual(expect.objectContaining({
      partyId: input.partyId,
      flowType: input.flowType,
      generationRequestId: expect.any(String),
      lines: input.lines,
    }));
    expect(requestSnapshot?.recommended_sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ lot_number: "LOT-OLD", location_code: "A01-1" }),
    ]));
    const inserted = (db._inserted as Array<{ approvalType?: string; expiryAt?: Date }>).find(
      (row) => row.approvalType === "fifo_override",
    );
    expect(inserted?.expiryAt).toBeInstanceOf(Date);
    expect(inserted!.expiryAt!.getTime()).toBeGreaterThanOrEqual(before + 24 * 60 * 60 * 1000);
    expect(inserted!.expiryAt!.getTime()).toBeLessThanOrEqual(after + 24 * 60 * 60 * 1000);
  });

  it("accepts the FIFO portion plus one alternate location and targets only the alternate quantity", async () => {
    const oldest = allocationRow({ allocationVersion: 4 });
    const newer = allocationRow({
      balanceId: "balance-uuid-2",
      lotId: "lot-newer",
      lotNumber: "LOT-NEW",
      locationId: "loc-uuid-2",
      locationLabel: "B02-1",
      receivedAt: new Date("2026-08-02T00:00:00Z"),
      allocationVersion: 7,
    });
    const db = makeWithdrawalDb([], [[oldest, newer]]);
    const input = validCommitInput();
    input.lines = [
      { ...input.lines[0], qty: 5 },
      { ...input.lines[0], lotId: "lot-newer", locationId: "loc-uuid-2", qty: 5 },
    ];

    const result = await requestFifoOverride(supervisorResolver(), input, "Aisle A is temporarily inaccessible.", mockRlsDeps(db).deps);

    expect(result).toEqual({ ok: true, requestId: "new-uuid-generated", requestNumber: "AR-000001" });
    expect(db._inserted).toContainEqual(expect.objectContaining({
      targetResourceId: "balance-uuid-2",
      targetSnapshot: expect.objectContaining({ requested_qty: "5" }),
    }));
  });

  it("rejects an override request when the selected pallet is already the FIFO recommendation", async () => {
    const db = makeWithdrawalDb([], [[allocationRow()]]);
    const result = await requestFifoOverride(supervisorResolver(), validCommitInput(), "Use the normally assigned source pallet.", mockRlsDeps(db).deps);

    expect(result).toEqual({ ok: false, errors: ["override_not_required"] });
    expect(db.insert).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// commitWithdrawal — Commitment expiry: 24-hour TTL set at creation
// (Implemented: commitWithdrawal sets expiresAt to now + 24h on the
// inventory_commitments insert. Schema support: lib/db/schema/commitments.ts's
// inventoryCommitments.expiresAt column and lib/db/schema/enums.ts's
// commitmentStatusEnum 'expired' value.)
//
// Traceability:
//   specs/00-steering/revision-log.md — "Spec 08 — Pick-list expiry
//     enforcement: Option C (staleness check at Stage 2 + nightly CRON
//     sweep)": "Stage 2 dispatch rejects and marks `expired` in real time
//     when `expires_at` is in the past. A nightly pg_cron job sweeps for any
//     commitments past `expires_at` that were never attempted..."
//   Product Owner decision (2026-08-21 amendment referenced in this task):
//     TTL duration is 24 hours from commitment creation.
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §6 —
//     Stage 1 commitment transaction (this is where the reservation/
//     commitment header row, and therefore its expiry, is created).
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/tasks.md
//     Task 1 (line ~46, resolved): "Expiry enforcement mechanism..." —
//     records the mechanism decision this test protects.
//     Task 4 (checked 2026-08-22): "Implement safe cancellation/release/expiry before
//     dispatch with concurrency protection" — the implementation item this
//     test is RED against.
//
// Mechanism note (proposal, not gospel — flagged for backend-builder): these
// tests accept `expiresAt` as either a JS `Date` (matching this file's
// existing `updatedAt: new Date()` pattern elsewhere in withdrawals.ts) or an
// ISO date string. If the builder instead uses a raw
// `sql\`now() + interval '24 hours'\`` fragment, the "computed, ~24h out"
// assertions below will need adjusting to decode that fragment — this is a
// deliberate design choice left open per the parent task's instructions.
// ---------------------------------------------------------------------------

function resolveExpiresAtMs(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") return new Date(value).getTime();
  throw new Error(
    `commitWithdrawal wrote a non-Date/non-string expiresAt (${JSON.stringify(value)}) — ` +
      "if this is a raw SQL fragment (e.g. sql`now() + interval '24 hours'`), this test's " +
      "decoding needs to change to match; see the mechanism note above this test block.",
  );
}

describe("commitWithdrawal — sets a 24-hour expiresAt at creation (TTL PO decision; revision-log.md 'Pick-list expiry enforcement: Option C'; design.md §6; tasks.md Task 1 line ~46 / Task 4)", () => {
  it("(AC: inventory_commitments row includes a computed expiresAt ~24h after creation) inserts inventory_commitments with expiresAt set to approximately now + 24 hours", async () => {
    const db = makeWithdrawalDb([], [[allocationRow()]], [cartonRows(2)]);
    const before = Date.now();

    const result = await commitWithdrawal(supervisorResolver(), validCommitInput(), mockRlsDeps(db).deps);

    const after = Date.now();
    expect(result.ok).toBe(true);

    const commitmentInsert = (db._inserted as AnyRecord[]).find(
      (row) => "commitmentNumber" in row,
    );
    expect(commitmentInsert).toBeDefined();
    expect(commitmentInsert?.expiresAt).toBeDefined();

    const expiresAtMs = resolveExpiresAtMs(commitmentInsert?.expiresAt);
    const toleranceMs = 5_000;
    expect(expiresAtMs).toBeGreaterThanOrEqual(before + 24 * 60 * 60 * 1000 - toleranceMs);
    expect(expiresAtMs).toBeLessThanOrEqual(after + 24 * 60 * 60 * 1000 + toleranceMs);
  });

  it("(AC: expiresAt is computed server-side, not client-suppliable) ignores a client-supplied far-future expiresAt on the input and still computes ~24h from now", async () => {
    const db = makeWithdrawalDb([], [[allocationRow()]], [cartonRows(2)]);
    const input = validCommitInput() as AnyRecord;
    // A client attempting to extend its own reservation lifetime.
    input.expiresAt = "2099-01-01T00:00:00.000Z";

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);
    expect(result.ok).toBe(true);

    const commitmentInsert = (db._inserted as AnyRecord[]).find(
      (row) => "commitmentNumber" in row,
    );
    const expiresAtMs = resolveExpiresAtMs(commitmentInsert?.expiresAt);

    expect(expiresAtMs).not.toBe(new Date("2099-01-01T00:00:00.000Z").getTime());
    // Must still land within a 24h(+tolerance) window of "now", proving the
    // server recomputed it rather than trusting the client-supplied value.
    expect(expiresAtMs).toBeLessThan(Date.now() + 25 * 60 * 60 * 1000);
  });
});

// ---------------------------------------------------------------------------
// commitWithdrawal — regression guard: allocation SELECT must project the
// fields allocate() reads (lib/actions/withdrawals.ts commitWithdrawal).
//
// The commit SELECT projects `receivedAt: lots.createdAt` and
// `expiryDate: lots.expiryDate` alongside the lot/item/location fields, and
// orders by the same two columns. An earlier version omitted those aliases,
// which left allocate()'s FIFO/FEFO comparators with undefined dates. That
// projection bug is fixed; the tests below keep it from coming back.
//
// allocationRow()'s fixture hands receivedAt/expiryDate straight into the
// mocked db.select() return value, so it bypasses column projection and
// cannot catch a missing alias. makeSelectFidelityDb instead mimics projection:
// a row's receivedAt/expiryDate are populated ONLY when the `.select({...})`
// config passed to db.select() names a key whose Drizzle Column#name is
// 'created_at' / 'expiry_date'. If the SELECT drops those aliases, the FIFO
// and FEFO tests below fail.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md
//     §5 — Allocation and FIFO/FEFO design, rules 2-4: "lots.status =
//          'available' as the sole eligibility gate"; "FEFO by expiry for
//          perishable items and FIFO by approved received/created ordering
//          for non-perishable items"
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R2.1 — Allocation considers only lots with status = 'available'.
//     R2.2 — FEFO applies to perishable items, FIFO to non-perishable items.
// ---------------------------------------------------------------------------

function fidelityLotRow(
  overrides: Partial<AnyRecord> & {
    realReceivedAt?: Date;
    realExpiryDate?: string | null;
  } = {},
): AnyRecord {
  const { realReceivedAt, realExpiryDate, ...rest } = overrides;
  return {
    balanceId: "balance-uuid-1",
    qtyRemaining: 25,
    qtyCommitted: 0,
    itemId: "item-uuid-1",
    itemCode: "ITEM-001",
    itemDescription: "Test item",
    customerItemCode: null,
    dsgcItemNumber: "DSGC-001",
    supplierItemCode: "SUP-001",
    defaultSupplierPartyId: "party-uuid-customer",
    isPerishable: false,
    spq: 5,
    lotId: "lot-uuid-1",
    lotNumber: "LOT-001",
    lotStatus: "available",
    expiryPolicy: "block_release",
    expiryPolicyVersion: 1,
    lotFlowType: "trading",
    locationId: "loc-uuid-1",
    locationLabel: "A01-1",
    // No receivedAt/expiryDate keys here: the mock supplies them only through
    // projection. __realReceivedAt/__realExpiryDate are the values a real
    // Postgres row carries for lots.created_at/lots.expiry_date; makeSelectFidelityDb
    // surfaces them only if the projection passed to db.select() asks for
    // those underlying columns.
    __realReceivedAt: realReceivedAt ?? new Date("2026-08-01T00:00:00Z"),
    __realExpiryDate: realExpiryDate === undefined ? null : realExpiryDate,
    ...rest,
  };
}

function makeSelectFidelityDb(rows: AnyRecord[], cartonQueue: AnyRecord[][] = []) {
  const inserted: unknown[] = [];
  let lastCartons: AnyRecord[] = [];
  const cartonMode = cartonQueue.length > 0;
  const updated: unknown[] = [];
  const organizationRows = [
    { id: "party-uuid-customer", isActive: true, role: "customer", relationship: "vmi_customer", relationshipIsActive: true },
    { id: "party-uuid-customer", isActive: true, role: "customer", relationship: "trading_customer", relationshipIsActive: true },
    { id: "party-uuid-customer", isActive: true, role: "supplier", relationship: "trading_supplier", relationshipIsActive: true },
    { id: "party-uuid-customer", isActive: true, role: "end_customer", relationship: null, relationshipIsActive: true },
  ];

  return {
    _inserted: inserted,
    _updated: updated,

    select: vi.fn().mockImplementation((projection?: Record<string, { name?: string }>) => {
      const proj = projection ?? {};
      const receivedAtKey = Object.keys(proj).find(
        (k) => proj[k]?.name === "created_at",
      );
      const expiryDateKey = Object.keys(proj).find(
        (k) => proj[k]?.name === "expiry_date",
      );

      const projectedRows = rows.map((row) => {
        const { __realReceivedAt, __realExpiryDate, ...visible } = row;
        if (receivedAtKey) visible[receivedAtKey] = __realReceivedAt;
        if (expiryDateKey) visible[expiryDateKey] = __realExpiryDate;
        return visible;
      });

      let resultRows = projectedRows;
      const tradingPolicyRows = [{
        id: "trading-policy-uuid-1",
        partyId: "party-uuid-customer",
        itemId: "item-uuid-1",
        buyCost: "10.0000",
        buyCurrency: "PHP",
        marginType: "percentage",
        marginValue: "10.0000",
        sellPrice: "11.0000",
        sellPriceIsOverride: false,
        sellCurrency: "PHP",
        fxSource: null,
        isActive: true,
        effectiveFrom: new Date("2020-01-01T00:00:00.000Z"),
        effectiveTo: null,
      }];
      const chain: AnyRecord = {};
      for (const method of ["from", "where", "innerJoin", "leftJoin", "orderBy", "limit", "offset", "for"]) {
        chain[method] = vi.fn(() => chain);
      }
      chain.from.mockImplementation((table: Record<PropertyKey, unknown>) => {
        const tableName = table[Symbol.for("drizzle:Name")];
        if (tableName === "parties") resultRows = organizationRows;
        if (tableName === "trading_policies") resultRows = tradingPolicyRows;
        if (tableName === "forex_rates") resultRows = [];
        if (cartonMode && tableName === "inventory_units") {
          lastCartons = cartonQueue.shift() ?? [];
          resultRows = lastCartons;
        }
        return chain;
      });
      chain["then"] = (onFulfilled: (value: unknown[]) => unknown, onRejected?: (reason: unknown) => unknown) =>
        Promise.resolve(resultRows).then(onFulfilled, onRejected);
      chain["catch"] = (onRejected: (reason: unknown) => unknown) => Promise.resolve(resultRows).catch(onRejected);
      chain["finally"] = (onFinally: () => void) => Promise.resolve(resultRows).finally(onFinally);
      return chain;
    }),

    insert: vi.fn().mockImplementation(() => ({
      values: vi.fn().mockImplementation((row: unknown) => {
        inserted.push(row);
        return {
          returning: vi.fn().mockResolvedValue([{ id: "new-uuid-generated" }]),
        };
      }),
    })),

    update: vi.fn().mockImplementation((table: Record<PropertyKey, unknown>) => ({
      set: vi.fn().mockImplementation((vals: unknown) => {
        updated.push(vals);
        const isCartonUpdate = cartonMode && table?.[Symbol.for("drizzle:Name")] === "inventory_units";
        return {
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue(
              isCartonUpdate ? lastCartons.map((carton) => ({ id: carton.id })) : [{ id: "balance-uuid-1" }],
            ),
          }),
        };
      }),
    })),
  };
}

describe("commitWithdrawal — FIFO across 2+ non-perishable lots (Bug 1, design.md §5 rules 2-4, R2.1-R2.2)", () => {
  it("(AC: succeeds instead of unable_to_reserve_stock) reserves stock spanning two non-perishable lots instead of throwing inside allocate()'s FIFO sort comparator", async () => {
    const oldest = fidelityLotRow({
      balanceId: "balance-oldest",
      lotId: "lot-oldest",
      lotNumber: "LOT-OLD",
      qtyRemaining: 15,
      isPerishable: false,
      realReceivedAt: new Date("2026-01-01T00:00:00Z"),
    });
    const newer = fidelityLotRow({
      balanceId: "balance-newer",
      lotId: "lot-newer",
      lotNumber: "LOT-NEW",
      qtyRemaining: 15,
      isPerishable: false,
      realReceivedAt: new Date("2026-02-01T00:00:00Z"),
    });
    // Allocation: 15 from oldest (spq 5 → 3 cartons) then 5 from newer (1 carton).
    const db = makeSelectFidelityDb([oldest, newer], [
      cartonRows(3, "loc-uuid-1", "oldest"),
      cartonRows(1, "loc-uuid-1", "newer"),
    ]);
    const input = validCommitInput();
    input.lines[0].qty = 20; // spans both lots (15 + 5); genuinely available

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    // Regression guard: if the commit SELECT stops projecting lots.created_at
    // as receivedAt, allocate()'s FIFO comparator reads undefined and the
    // commit falls through to { ok: false, errors: ["unable_to_reserve_stock"] }
    // even though 30 units are available for this 20-unit request.
    expect(result.ok).toBe(true);
  });

  it("(AC: allocates oldest-received lot first, not input order) allocates from the oldest-received lot first even when rows arrive in the WRONG (non-FIFO) order", async () => {
    const oldest = fidelityLotRow({
      balanceId: "balance-oldest",
      lotId: "lot-oldest",
      lotNumber: "LOT-OLD",
      qtyRemaining: 5,
      isPerishable: false,
      spq: 1,
      realReceivedAt: new Date("2026-01-01T00:00:00Z"),
    });
    const newer = fidelityLotRow({
      balanceId: "balance-newer",
      lotId: "lot-newer",
      lotNumber: "LOT-NEW",
      qtyRemaining: 15,
      isPerishable: false,
      spq: 1,
      realReceivedAt: new Date("2026-02-01T00:00:00Z"),
    });
    // Deliberately returned newest-first — a correct implementation must
    // sort by the real receivedAt value itself, not rely on rows already
    // arriving pre-sorted.
    // Allocation: 5 from oldest then 7 from newer (spq 1 → one carton per unit).
    const db = makeSelectFidelityDb([newer, oldest], [
      cartonRows(5, "loc-uuid-1", "oldest"),
      cartonRows(7, "loc-uuid-1", "newer"),
    ]);
    const input = validCommitInput();
    input.lines[0].qty = 12; // exhausts the oldest lot (5) then takes 7 from newer

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    expect(result.ok).toBe(true);
    const pickListItemInserts = (db._inserted as AnyRecord[]).filter(
      (row) => "lotNumber" in row && "qty" in row,
    );
    expect(pickListItemInserts).toContainEqual(
      expect.objectContaining({ lotId: "lot-oldest", qty: 5 }),
    );
    expect(pickListItemInserts).toContainEqual(
      expect.objectContaining({ lotId: "lot-newer", qty: 7 }),
    );
  });
});

describe("commitWithdrawal — FEFO across 2+ perishable lots (Bug 1, design.md §5 rules 2-4, R2.1-R2.2)", () => {
  it("(AC: allocates earliest-expiry lot first, not input order) allocates from the earliest-expiring lot first, given rows returned in the WRONG (non-FEFO) order", async () => {
    const earlyExpiry = fidelityLotRow({
      balanceId: "balance-early",
      lotId: "lot-early",
      lotNumber: "LOT-EARLY",
      qtyRemaining: 5,
      isPerishable: true,
      spq: 1,
      realExpiryDate: "2026-09-01",
    });
    const lateExpiry = fidelityLotRow({
      balanceId: "balance-late",
      lotId: "lot-late",
      lotNumber: "LOT-LATE",
      qtyRemaining: 15,
      isPerishable: true,
      spq: 1,
      realExpiryDate: "2027-01-01",
    });
    // Deliberately returned with the LATER-expiring lot first — design.md §5
    // rule 2 requires FEFO ("by expiry") for perishable items; this must not
    // depend on rows already arriving pre-sorted by expiry.
    // Allocation: 5 from earliest-expiry then 7 from later (spq 1).
    const db = makeSelectFidelityDb([lateExpiry, earlyExpiry], [
      cartonRows(5, "loc-uuid-1", "early"),
      cartonRows(7, "loc-uuid-1", "late"),
    ]);
    const input = validCommitInput();
    input.lines[0].qty = 12; // exhausts the earlier-expiring lot (5) then takes 7 from later

    const result = await commitWithdrawal(supervisorResolver(), input, mockRlsDeps(db).deps);

    // Regression guard: if the commit SELECT stops projecting lots.expiry_date
    // as expiryDate, every row maps to null, allocate()'s FEFO comparator
    // returns NaN, and the stable sort keeps the deliberately wrong input order.
    // With lot-late listed first and enough qty (15 >= 12) to satisfy the whole
    // request alone, that regression allocates all 12 units from lot-late and
    // never touches lot-early.
    expect(result.ok).toBe(true);
    const pickListItemInserts = (db._inserted as AnyRecord[]).filter(
      (row) => "lotNumber" in row && "qty" in row,
    );
    expect(pickListItemInserts).toContainEqual(
      expect.objectContaining({ lotId: "lot-early", qty: 5 }),
    );
    expect(pickListItemInserts).toContainEqual(
      expect.objectContaining({ lotId: "lot-late", qty: 7 }),
    );
  });
});

// ---------------------------------------------------------------------------
// dispatchPickList — Authorization
// (R7.5, R10.1, R10.2, design.md §7)
// ---------------------------------------------------------------------------

describe("dispatchPickList — unauthorized (R7.5, R10.1, R10.2, design.md §7)", () => {
  it("(AC: withdrawal.execute required) returns { ok: false, errors: ['forbidden'] } when resolver lacks withdrawal.execute capability", async () => {
    const db = makeWithdrawalDb([pickListRow()]);

    const result = await dispatchPickList(
      unauthorizedResolver(),
      "pick-list-uuid-existing",
      [],
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Array.isArray(result.errors)).toBe(true);
      expect(result.errors).toContain("forbidden");
    }
    // No DB mutation must occur when forbidden
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });
});

describe("markPickListPicked — physical pick completion", () => {
  it("validates a first-approved Pick List without routing it to dispatch", async () => {
    const db = makeWithdrawalDb([], [
      [{ status: "for_picking" }],
      [{ id: "line-1" }],
    ]);

    const result = await markPickListPicked(
      pickerResolver(),
      "pick-list-1",
      [],
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true });
    expect(db._updated).not.toContainEqual(expect.objectContaining({ status: "picked" }));
    expect(db.insert).not.toHaveBeenCalled();
  });
});

describe("selectPickUnit — WRR-style shared QR dispatch counting", () => {
  const sharedItemQr = "ITEM-1";

  it("selects only the reserved cartons carried by one mixed source pallet QR", async () => {
    const db = makeWithdrawalDb([], [
      [
        { id: "line-a", itemCode: "ITEM-A", itemBarcode: "ITEM-A", lotId: "lot-a", lotNumber: "LOT-A", locationId: "loc-a", numberOfBoxes: 2, pickListStatus: "picked" },
        { id: "line-b", itemCode: "ITEM-B", itemBarcode: "ITEM-B", lotId: "lot-b", lotNumber: "LOT-B", locationId: "loc-a", numberOfBoxes: 1, pickListStatus: "picked" },
      ],
      [{ id: "pallet-row", status: "active" }],
      [
        { id: "unit-a1", cartonId: "CTN-A1", locationId: "loc-a", pickListItemId: "line-a" },
        { id: "unit-a2", cartonId: "CTN-A2", locationId: "loc-a", pickListItemId: "line-a" },
        { id: "unit-b1", cartonId: "CTN-B1", locationId: "loc-a", pickListItemId: "line-b" },
      ],
      [],
      [],
    ]);

    const result = await selectPickUnit(
      warehouseStaffResolver(),
      "pick-list-1",
      "DSGC-PLT-20261215-000001",
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true, selectedCount: 3, requiredCount: 3 });
    expect(db._updated).toContainEqual({ status: "selected", updatedAt: expect.any(Date) });
    expect(db._inserted).toContainEqual(expect.arrayContaining([
      expect.objectContaining({ cartonId: "CTN-A1", previousStatus: "reserved", newStatus: "selected" }),
      expect.objectContaining({ cartonId: "CTN-B1", previousStatus: "reserved", newStatus: "selected" }),
    ]));
  });

  it("rejects a QR that does not match any Pick List item or lot", async () => {
    const db = makeWithdrawalDb([], [
      [{ id: "line-1", itemCode: "ITEM-1", itemBarcode: "ITEM-1", lotId: "lot-1", lotNumber: "LOT-1", locationId: "loc-a", numberOfBoxes: 1, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" }],
    ]);

    const result = await selectPickUnit(
      pickerResolver(),
      "pick-list-1",
      "WRONG-ITEM",
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: false, errors: ["wrong_item_or_lot_qr"] });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("counts a repeated matching QR against its matching line", async () => {
    const db = makeWithdrawalDb([], [
      [{ id: "line-1", itemCode: "ITEM-1", itemBarcode: "ITEM-1", lotId: "lot-1", lotNumber: "LOT-1", locationId: "loc-a", numberOfBoxes: 2, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" }],
      [{ id: "already-selected" }],
      [{ id: "unit-row-1", cartonId: "CTN-1", lotId: "lot-1", locationId: "loc-a", status: "reserved", pickListItemId: "line-1", unitIndex: 1 }],
    ]);

    const result = await selectPickUnit(
      pickerResolver(),
      "pick-list-1",
      sharedItemQr,
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true, selectedCount: 2, requiredCount: 2 });
    expect(db._updated).toContainEqual(expect.objectContaining({
      status: "selected",
      pickListItemId: "line-1",
    }));
  });

  it("chooses the matching Pick List line instead of a client-selected active line", async () => {
    const db = makeWithdrawalDb([], [
      [
        { id: "line-1", itemCode: "ITEM-1", itemBarcode: "ITEM-1", lotId: "lot-1", lotNumber: "LOT-1", locationId: "loc-a", numberOfBoxes: 1, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" },
        { id: "line-2", itemCode: "ITEM-2", itemBarcode: "ITEM-2", lotId: "lot-2", lotNumber: "LOT-2", locationId: "loc-b", numberOfBoxes: 1, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" },
      ],
      [],
      [{ id: "unit-row-2", cartonId: "CTN-2", lotId: "lot-2", locationId: "loc-b", status: "reserved", pickListItemId: "line-2", unitIndex: 2 }],
    ]);

    const result = await selectPickUnit(
      pickerResolver(),
      "pick-list-1",
      "ITEM-2",
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true, selectedCount: 1, requiredCount: 1 });
    expect(db._updated).toContainEqual(expect.objectContaining({
      status: "selected",
      pickListItemId: "line-2",
    }));
  });

  it("rejects a committed line if its reserved carton identities are missing", async () => {
    const db = makeWithdrawalDb([], [
      [{ id: "line-1", itemCode: "ITEM-1", itemBarcode: "ITEM-1", lotId: "lot-1", lotNumber: "LOT-1", locationId: "loc-a", numberOfBoxes: 2, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" }],
      [{ id: "already-selected" }],
      [],
      [{ wrrItemId: "wrr-item-1", unitIndex: 1 }],
    ]);

    const result = await selectPickUnit(
      pickerResolver(),
      "pick-list-1",
      sharedItemQr,
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: false, errors: ["carton_traceability_conflict"] });
  });

  it("does not invent carton identities during dispatch when reserved rows are missing", async () => {
    const db = makeWithdrawalDb([], [
      [{ id: "line-1", itemCode: "ITEM-1", itemBarcode: "ITEM-1", lotId: "lot-1", lotNumber: "LOT-1", locationId: "loc-a", numberOfBoxes: 2, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" }],
      [],
      [],
      [{ wrrItemId: null, migrationBatchId: "migration-1", unitIndex: null }],
    ]);

    const result = await selectPickUnit(
      pickerResolver(),
      "pick-list-1",
      sharedItemQr,
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: false, errors: ["carton_traceability_conflict"] });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("verifies all remaining boxes for a wrapped pallet line in a single scan", async () => {
    const db = makeWithdrawalDb([], [
      [{ id: "line-1", itemCode: "ITEM-1", itemBarcode: "ITEM-1", lotId: "lot-1", lotNumber: "LOT-1", locationId: "loc-a", numberOfBoxes: 5, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" }],
      [], // no selections yet
      [
        { id: "unit-1", cartonId: "CTN-1", lotId: "lot-1", locationId: "loc-a", status: "reserved", pickListItemId: "line-1", unitIndex: 1 },
        { id: "unit-2", cartonId: "CTN-2", lotId: "lot-1", locationId: "loc-a", status: "reserved", pickListItemId: "line-1", unitIndex: 2 },
        { id: "unit-3", cartonId: "CTN-3", lotId: "lot-1", locationId: "loc-a", status: "reserved", pickListItemId: "line-1", unitIndex: 3 },
        { id: "unit-4", cartonId: "CTN-4", lotId: "lot-1", locationId: "loc-a", status: "reserved", pickListItemId: "line-1", unitIndex: 4 },
        { id: "unit-5", cartonId: "CTN-5", lotId: "lot-1", locationId: "loc-a", status: "reserved", pickListItemId: "line-1", unitIndex: 5 },
      ],
    ]);

    const result = await selectPickUnit(
      pickerResolver(),
      "pick-list-1",
      sharedItemQr,
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true, selectedCount: 5, requiredCount: 5 });
    expect(db.update).toHaveBeenCalled();
  });

  it("confirms reserved cartons at a split storage location without a carton QR", async () => {
    const db = makeWithdrawalDb([], [
      [{ id: "line-a", itemCode: "ITEM-1", itemBarcode: "ITEM-1", lotId: "lot-1", lotNumber: "LOT-1", locationId: "loc-a", numberOfBoxes: 2, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false, pickListStatus: "picked" }],
      [
        { id: "unit-a1", cartonId: "CTN-A1", locationId: "loc-a", pickListItemId: "line-a", unitIndex: 1 },
        { id: "unit-a2", cartonId: "CTN-A2", locationId: "loc-a", pickListItemId: "line-a", unitIndex: 2 },
      ],
      [],
    ], [], [{ id: "loc-a" }]);

    const result = await selectPickUnit(
      pickerResolver(),
      "pick-list-1",
      "A01-1",
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true, selectedCount: 2, requiredCount: 2 });
    expect(db._updated).toContainEqual(expect.objectContaining({ status: "selected" }));
    expect(db._inserted).toContainEqual(expect.arrayContaining([
      expect.objectContaining({ cartonId: "CTN-A1", previousStatus: "reserved", newStatus: "selected" }),
      expect.objectContaining({ cartonId: "CTN-A2", previousStatus: "reserved", newStatus: "selected" }),
    ]));
  });
});

// ---------------------------------------------------------------------------
// dispatchPickList — Pick list not found
// (R7.5, design.md §7)
// ---------------------------------------------------------------------------

describe("dispatchPickList — pick list not found (R7.5, design.md §7)", () => {
  it("(AC: unknown pick list returns not_found) returns { ok: false, errors: ['not_found'] } when pickListId does not exist", async () => {
    const db = makeWithdrawalDb([]); // empty — no pick lists

    const result = await dispatchPickList(
      supervisorResolver(),
      "non-existent-pick-list-uuid",
      [],
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Array.isArray(result.errors)).toBe(true);
      expect(result.errors).toContain("not_found");
    }
  });

  it("(AC: warehouse_staff cannot dispatch unknown pick list) returns not_found for warehouse_staff with valid execute permission but missing pick list", async () => {
    const db = makeWithdrawalDb([]);

    const result = await dispatchPickList(
      warehouseStaffResolver(),
      "ghost-pick-list-uuid",
      [],
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain("not_found");
    }
  });
});

// ---------------------------------------------------------------------------
// dispatchPickList — Already dispatched (idempotency guard)
// (R7.6, design.md §7 "duplicate/lost-response")
// ---------------------------------------------------------------------------

describe("dispatchPickList — already dispatched (R7.6, design.md §7)", () => {
  it("(AC: already dispatched returns already_dispatched) returns { ok: false, errors: ['already_dispatched'] } for a pick list with status dispatched", async () => {
    const alreadyDispatched = pickListRow({ status: "dispatched" });
    const db = makeWithdrawalDb([alreadyDispatched]);

    const result = await dispatchPickList(
      supervisorResolver(),
      "pick-list-uuid-existing",
      [],
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain("already_dispatched");
    }
    // No second decrement or second transaction insert must occur
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// dispatchPickList — Row lock on the initial pick_lists lookup
// (R3.3, design.md §7 "the dispatch command rechecks ... pick-list status
//  and commitment ownership" / "one atomic transaction")
//
// TOCTOU guard (offline-sync-reviewer, 2026-08-20): the initial `pick_lists`
// SELECT that backs the already_dispatched idempotency guard must be a locking
// read. Without one, two concurrent dispatchPickList calls for the same
// pickListId can both read status !== 'dispatched' under READ COMMITTED, both
// pass the guard, and both run the full per-line loop, producing duplicate
// inventory_transactions rows and duplicate commitment-line executions.
// R3.3's "atomically decrements... releases... writes an immutable pick
// transaction" and design.md §7's "the dispatch command rechecks... pick-list
// status" cannot hold under true concurrency without a row lock on that
// initial read; `SELECT ... FOR UPDATE` (Drizzle's `.for('update')`) is the
// standard mechanism, per the real API in
// node_modules/drizzle-orm/pg-core/query-builders/select.d.ts.
//
// This is a unit-test-tier assertion that the row lock is actually
// requested with the correct strength on the correct (pick_lists) query —
// not a true concurrent-transaction simulation, which this mock-based file
// cannot genuinely provide; real concurrent-transaction behavior is
// db-migration-verifier's real-Postgres-tier responsibility, per
// specs/00-steering/testing.md's two-stage DB testing strategy.
// ---------------------------------------------------------------------------

describe("dispatchPickList — row lock on initial pick_lists lookup (R3.3, design.md §7)", () => {
  it(
    "(AC: initial pick_lists lookup is taken under SELECT ... FOR UPDATE so a " +
      "concurrent dispatch of the same pick list cannot pass the already_dispatched " +
      "guard before the first call commits) calls .for('update') on the initial " +
      "pick_lists select",
    async () => {
      const db = makeFullDispatchDb();

      const result = await dispatchPickList(
        supervisorResolver(),
        dispatchPickListRow.id,
        ["pli-uuid-1", "pli-uuid-2"],
        mockRlsDeps(db).deps,
      );

      expect(result.ok).toBe(true);

      const pickListsForCalls = db._forCalls.filter(
        (c) => c.table === pickLists,
      );
      expect(pickListsForCalls.length).toBeGreaterThan(0);
      expect(pickListsForCalls[0].strength).toBe("update");
    },
  );
});

// ---------------------------------------------------------------------------
// dispatchPickList — Success
// (R7.5, design.md §7)
// ---------------------------------------------------------------------------

describe("dispatchPickList — success (R7.5, design.md §7)", () => {
  it("dispatches verified picks without requiring a second pick-list-item scan", async () => {
    const picked = pickListRow({ status: "for_dispatch" });
    const db = makeWithdrawalDb([picked], [
      [picked],
      [{ id: "pick-list-item-uuid-1", qty: 10, numberOfBoxes: 1, expiryDate: null, lotStatus: "available", expiryPolicy: "block_release", expiryPolicyVersion: 1, isPerishable: false }],
      [{ id: "commitment-uuid-1", status: "active", expiresAt: null }],
    ]);

    const result = await dispatchPickList(
      supervisorResolver(),
      "pick-list-uuid-existing",
      [],
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true });
    expect(db.update).toHaveBeenCalled();
    expect(db.insert).toHaveBeenCalled();
  });

  // dispatchPickList's happy-path select sequence, per its current merged
  // implementation: (1) pick_lists (FOR UPDATE), (2) pick_list_items
  // (includes numberOfBoxes, used by the exact-box-count check below),
  // (3) inventory_commitments header (expiresAt — null here, non-expired
  // path), (4) inventory_units rows already 'selected' for this line (the
  // fix-it-felix exact-box-count check — count must equal numberOfBoxes),
  // then per-line: (5) lot_location_balances, (6) inventory_commitment_lines.
  // Status must be 'for_dispatch' — the warehouse has completed picking and
  // a supervisor approved the actual-pick snapshot before final verification.
  function fullDispatchSelectSequence(picked: AnyRecord) {
    return [
      [picked],
      [{
        id: "pick-list-item-uuid-1",
        itemId: "item-uuid-1",
        lotId: "lot-uuid-1",
        locationId: "loc-uuid-1",
        qty: 10,
        numberOfBoxes: 1,
        // Expiry gate fields the implementation selects (lots.expiry_date,
        // lots.status, items.expiry_policy*, items.is_perishable). In-date stock.
        expiryDate: null,
        lotStatus: "available",
        expiryPolicy: "block_release",
        expiryPolicyVersion: 1,
        isPerishable: false,
      }],
      [{ id: "commitment-uuid-1", status: "active", expiresAt: null }],
      [{ pickListItemId: "pick-list-item-uuid-1" }],
      [{ id: "balance-uuid-1", qtyRemaining: 50, qtyCommitted: 10 }],
      [{ id: "commitment-line-uuid-1" }],
    ];
  }

  it("(AC: supervisor dispatches picked list) returns { ok: true } after exact picking", async () => {
    const picked = pickListRow({ status: "for_dispatch" });
    const db = makeWithdrawalDb([picked], fullDispatchSelectSequence(picked));

    const result = await dispatchPickList(
      supervisorResolver(),
      "pick-list-uuid-existing",
      ["pick-list-item-uuid-1"],
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(true);
  });

  it("(AC: warehouse_staff dispatches picked list) returns { ok: true } for warehouse_staff with execute capability", async () => {
    const picked = pickListRow({ status: "for_dispatch" });
    const db = makeWithdrawalDb([picked], fullDispatchSelectSequence(picked));

    const result = await dispatchPickList(
      warehouseStaffResolver(),
      "pick-list-uuid-existing",
      ["pick-list-item-uuid-1"],
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// dispatchPickList — Commitment expiry enforcement: Stage 2 real-time
// rejection. dispatchPickList reads the commitment's expires_at and rejects
// an expired commitment with commitment_expired before any dispatch write.
//
// Traceability:
//   specs/00-steering/revision-log.md — "Spec 08 — Pick-list expiry
//     enforcement: Option C": "Stage 2 dispatch rejects and marks `expired`
//     in real time when `expires_at` is in the past... Both paths write the
//     same `expired` transition; the CRON is the safety net, not the primary
//     enforcer."
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §7 —
//     Stage 2 physical execution and dispatch transaction: "The final
//     dispatch command rechecks: current actor/capability/scope; pick-list
//     status and commitment ownership; ... current lot status, selected
//     lot/location balance, and reservation state..." — an expired
//     reservation is exactly the "reservation state" recheck this test
//     protects; the check runs before any of §7's numbered dispatch-write
//     steps (decrement/release/insert transaction/status transitions).
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/tasks.md
//     Task 4 (checked 2026-08-22): "Implement safe cancellation/release/expiry before
//     dispatch with concurrency protection."
//
// Error-string proposal (flagged, not gospel): "commitment_expired" — chosen
// to match this file's existing single-word/short-phrase snake_case error
// vocabulary ("not_found", "already_dispatched", "scan_evidence_incomplete",
// "invalid_commitment", "dispatch_stock_conflict") and to read as a distinct
// class from the generic "dispatch_stock_conflict" catch-all, per the parent
// task's explicit instruction that expiry SHALL return "a distinct error...
// rather than the generic dispatch-failure path."
// ---------------------------------------------------------------------------

describe("dispatchPickList — commitment expiry enforcement (24-hour TTL PO decision; revision-log.md 'Pick-list expiry enforcement: Option C'; design.md §7; tasks.md Task 4)", () => {
  // dispatchPickList's query shape is (1) pick_lists, (2) pick_list_items,
  // (3) inventory_commitments header (+ expiresAt) -- then, ONLY when
  // expired, one more per-item inventory_commitment_lines lookup (for the
  // release write) before returning; when NOT expired, execution instead
  // falls through into the per-line loop's own
  // lot_location_balances/inventory_commitment_lines lookups. Each test
  // below supplies exactly the select-result sequence its own path consumes.
  const pliRow = {
    id: "pick-list-item-uuid-1",
    itemId: "item-uuid-1",
    lotId: "lot-uuid-1",
    locationId: "loc-uuid-1",
    qty: 10,
    numberOfBoxes: 1,
    expiryDate: null,
    lotStatus: "available",
    expiryPolicy: "block_release",
    expiryPolicyVersion: 1,
    isPerishable: false,
  };

  it("(AC: expired commitment rejected in real time, no dispatch write) returns { ok: false, errors: ['commitment_expired'] } and inserts NO inventory_transactions 'pick' row when the commitment's expires_at is in the past", async () => {
    const allocated = pickListRow({ status: "for_dispatch" });
    const commitmentHeader = {
      id: "commitment-uuid-1",
      status: "active",
      expiresAt: new Date(Date.now() - 60 * 60 * 1000), // 1 hour in the past
    };
    const releaseCommitLine = {
      id: "commitment-line-uuid-1",
      balanceId: "balance-uuid-1",
      qtyCommitted: 10,
    };
    const db = makeWithdrawalDb(
      [allocated],
      [[allocated], [pliRow], [commitmentHeader], [releaseCommitLine]],
    );

    const result = await dispatchPickList(
      supervisorResolver(),
      "pick-list-uuid-existing",
      ["pick-list-item-uuid-1"],
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: false, errors: ["commitment_expired"] });

    // No dispatch-movement transaction may be written for a rejected dispatch.
    const dispatchTxnInserts = (db._inserted as AnyRecord[]).filter(
      (row) => "movementType" in row && row.movementType === "pick",
    );
    expect(dispatchTxnInserts).toHaveLength(0);
  });

  it("(AC: expiry side effects ARE written in the same rejection path) transitions the expired commitment to status 'expired' and releases its qty_committed, in the same transaction that rejects the dispatch", async () => {
    const allocated = pickListRow({ status: "for_dispatch" });
    const commitmentHeader = {
      id: "commitment-uuid-1",
      status: "active",
      expiresAt: new Date(Date.now() - 60 * 60 * 1000),
    };
    const releaseCommitLine = {
      id: "commitment-line-uuid-1",
      balanceId: "balance-uuid-1",
      qtyCommitted: 10,
    };
    const db = makeWithdrawalDb(
      [allocated],
      [[allocated], [pliRow], [commitmentHeader], [releaseCommitLine]],
    );

    await dispatchPickList(
      supervisorResolver(),
      "pick-list-uuid-existing",
      ["pick-list-item-uuid-1"],
      mockRlsDeps(db).deps,
    );

    // The commitment (header and/or line) must transition to 'expired' —
    // the same transition value the nightly CRON sweep also writes
    // (revision-log.md: "Both paths write the same `expired` transition").
    const expiredStatusUpdates = (db._updated as AnyRecord[]).filter(
      (row) => "status" in row && row.status === "expired",
    );
    expect(expiredStatusUpdates.length).toBeGreaterThan(0);

    // qty_committed must be released back on the relevant lot_location_balances
    // row(s) — the update payload carries a qtyCommitted decrement, reusing
    // the same release mechanism the normal dispatch path already writes.
    const qtyCommittedReleaseUpdates = (db._updated as AnyRecord[]).filter(
      (row) => "qtyCommitted" in row,
    );
    expect(qtyCommittedReleaseUpdates.length).toBeGreaterThan(0);
  });

  it("(AC: non-expired commitment still dispatches normally — regression guard) returns { ok: true } when the commitment's expires_at is still in the future", async () => {
    const allocated = pickListRow({ status: "for_dispatch" });
    const commitmentHeader = {
      id: "commitment-uuid-1",
      status: "active",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour in the future
    };
    const balanceRow = {
      id: "balance-uuid-1",
      qtyRemaining: 50,
      qtyCommitted: 10,
    };
    const commitLine = { id: "commitment-line-uuid-1" };
    const db = makeWithdrawalDb(
      [allocated],
      [
        [allocated],
        [pliRow],
        [commitmentHeader],
        [{ pickListItemId: "pick-list-item-uuid-1" }],
        [balanceRow],
        [commitLine],
      ],
    );

    const result = await dispatchPickList(
      supervisorResolver(),
      "pick-list-uuid-existing",
      ["pick-list-item-uuid-1"],
      mockRlsDeps(db).deps,
    );

    expect(result.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// listOutgoingLedger — Authorization
// (R9.1, R10.1, design.md §9)
// ---------------------------------------------------------------------------

describe("listOutgoingLedger — unauthorized (R9.1, R10.1, design.md §9)", () => {
  it("(AC: withdrawal.view required) returns { ok: false, errors: ['forbidden'] } when resolver lacks withdrawal.view capability", async () => {
    const db = makeWithdrawalDb();

    const result = await listOutgoingLedger(
      unauthorizedResolver(),
      { limit: 10, offset: 0 },
      mockRlsDeps(db).deps,
    );

    expect(result).toHaveProperty("ok", false);
    if ("ok" in result && !result.ok) {
      expect(result.errors).toContain("forbidden");
    }
  });
});

// ---------------------------------------------------------------------------
// listOutgoingLedger — Success shape
// (R9.1, R9.2, design.md §9)
// ---------------------------------------------------------------------------

describe("listOutgoingLedger — success shape (R9.1, R9.2, design.md §9)", () => {
  it("(AC: returns rows and total) returns { rows: [], total: 0 } shape when authorized with no ledger data", async () => {
    const db = makeWithdrawalDb([]);

    const result = await listOutgoingLedger(
      supervisorResolver(),
      { limit: 10, offset: 0 },
      mockRlsDeps(db).deps,
    );

    expect(result).toHaveProperty("rows");
    expect(result).toHaveProperty("total");
    if ("rows" in result) {
      expect(Array.isArray(result.rows)).toBe(true);
      expect(typeof result.total).toBe("number");
    }
  });

  it("(AC: warehouse_staff with withdrawal.view can read ledger) returns ledger shape for warehouse_staff with withdrawal.view grant", async () => {
    const db = makeWithdrawalDb([]);

    const result = await listOutgoingLedger(
      warehouseStaffResolver(),
      { limit: 20, offset: 0 },
      mockRlsDeps(db).deps,
    );

    expect(result).toHaveProperty("rows");
    expect(result).toHaveProperty("total");
  });
});

// ---------------------------------------------------------------------------
// dispatchPickList — Stage 2 full transaction contract
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R3.3 — "Final dispatch confirmation atomically decrements
//             qty_remaining, releases qty_committed, writes an immutable
//             pick transaction, and makes the priced Delivery Receipt /
//             Acknowledgement Receipt available for print/download."
//     Acceptance criteria (§5) — "Stage 1 commitment increments
//             qty_committed; Stage 2 dispatch decrements qty_remaining and
//             generates Delivery Receipt / Acknowledgement Receipt."
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md
//     §7 — the 7-step Stage 2 dispatch transaction contract this block
//          tests step-by-step (decrement qty_remaining, decrement
//          qty_committed, execute commitment lines, execute commitment
//          header, insert immutable inventory_transactions row(s),
//          transition pick_list to dispatched, emit doc-gen event).
//
// SPEC-DRIFT FLAG (found while writing this block, not silently
// worked around): requirements.md was restructured on 2026-08-14 ("Aligned
// with Unified UI/UX & Visual Design System") down to R1-R4. The older
// R5.1-R10.2 numbering this file's own header comment (top of file),
// design.md's dependency header, and lib/actions/withdrawals.ts's file
// header still cite (R5.1, R7.5, R7.6, R9.1, R10.1, R10.2) no longer exists
// as standalone requirements.md clauses -- there is, in particular, no
// current requirements.md clause that separately names dispatch idempotency
// (old "R7.6") or "one inventory_transactions row per pick_list_items line"
// granularity. Both remain governed by the still-Approved design.md §7 (the
// literal 7-step contract this block tests against) and by requirements.md
// R3.3's compressed restatement -- "writes an immutable pick transaction"
// is read here as per-line (not per-pick-list) because design.md §7 steps
// 1-2 are explicitly framed "for each affected row," and because
// pick_list_items is itself a one-row-per-requested-line table whose
// Stage 1 sibling (commitWithdrawal's pick_list_items insert loop) already
// establishes the one-row-per-line pattern for this exact document. This is
// flagged here for spec hygiene -- the revision log has no entry recording
// this renumbering -- not treated as a blocker, since the Product Owner has
// explicitly approved this fix and design.md §7 is unambiguous.
//
// This block supersedes the "dispatchPickList — success" describe block
// above for TRANSACTION-CORRECTNESS purposes. Those two tests only assert
// `{ ok: true }` against a `makeWithdrawalDb` mock that returns the SAME
// `pickListRows` fixture for every `select()` call regardless of which
// table is queried (it has no `qty`/`lotId`/`itemId`/`locationId` fields at
// all). Under the CURRENT placeholder implementation this is harmless
// because dispatchPickList never reads pick_list_items. Once the fix lands
// and dispatchPickList actually loads pick_list_items/lot_location_balances/
// inventory_commitment_lines, those two tests would keep returning
// `{ ok: true }` (nothing in a fully-mocked db throws on `undefined` field
// values) WITHOUT ever proving real per-line data was written -- i.e. they
// would keep "passing for the wrong reason." They are left in place
// because they still legitimately cover a distinct concern (authorization
// success for supervisor vs. warehouse_staff), but they must not be read as
// covering the transaction contract itself; this block is what covers that.
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TableRef = any;

/**
 * A `db.select()` mock whose `.from(table)` resolution is table-scoped and
 * call-ordered: each table has its own queue of fixture-row arrays, and each
 * successive `.from(<that table>)` call across the whole test consumes the
 * next entry in that table's queue (repeating the last entry once exhausted).
 * This lets a single mock db stand in for dispatchPickList's expected
 * per-line read loop (one lot_location_balances row read + one
 * inventory_commitment_lines row read per pick_list_items line, in the same
 * order pick_list_items was returned) without needing to parse Drizzle
 * `where()` condition objects.
 *
 * `forCalls` (optional out-param, mirrors `makeSelectChain`'s): every
 * `.for(strength)` call on any chain this function produces pushes
 * `{ table, strength }`, `table` being whichever table `.from()` was most
 * recently called with on that same chain — so a test can assert row-lock
 * strength was requested for one specific table (e.g. `pick_lists`, not
 * just "some select somewhere").
 */
function makeQueuedSelect(
  queues: Map<TableRef, unknown[][]>,
  forCalls: Array<{ table: TableRef; strength: string }> = [],
  whereCalls: Array<{ table: TableRef | undefined; condition: unknown }> = [],
) {
  const callCounts = new Map<TableRef, number>();
  return vi.fn().mockImplementation(() => {
    let rows: unknown[] = [];
    let currentTable: TableRef | undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chain: Record<string, any> = {};
    chain.from = vi.fn((table: TableRef) => {
      currentTable = table;
      const queue = queues.get(table) ?? [];
      const idx = callCounts.get(table) ?? 0;
      rows = (queue[idx] ?? queue[queue.length - 1] ?? []) as unknown[];
      callCounts.set(table, idx + 1);
      return chain;
    });
    chain.where = vi.fn((condition: unknown) => {
      whereCalls.push({ table: currentTable, condition });
      return chain;
    });
    for (const method of ["leftJoin", "innerJoin", "orderBy", "offset"]) {
      chain[method] = vi.fn(() => chain);
    }
    chain.limit = vi.fn((n: number) => {
      rows = rows.slice(0, n);
      return chain;
    });
    chain.for = vi.fn((strength: string) => {
      forCalls.push({ table: currentTable, strength });
      return chain;
    });
    const resolved = () => Promise.resolve(rows);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    chain.then = (...args: any[]) => resolved().then(...args);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    chain.catch = (...args: any[]) => resolved().catch(...args);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    chain.finally = (...args: any[]) => resolved().finally(...args);
    return chain;
  });
}

interface CapturedWrite {
  table: TableRef;
  values: AnyRecord;
}

function makeCapturingInsert() {
  const calls: CapturedWrite[] = [];
  const fn = vi.fn().mockImplementation((table: TableRef) => ({
    values: vi.fn().mockImplementation((row: AnyRecord) => {
      calls.push({ table, values: row });
      return {
        returning: vi.fn().mockResolvedValue([{ id: `inserted-${calls.length}` }]),
      };
    }),
  }));
  return { fn, calls };
}

function makeCapturingUpdate(opts: {
  throwOnCall?: (table: TableRef, callNumberForTable: number) => boolean;
  errorForCall?: (table: TableRef, callNumberForTable: number) => unknown;
  // Optional row-count override for a given (table, per-table call number).
  // When this returns a defined number, `.where(...)` resolves to a
  // postgres-js-shaped affected-row-count result instead of the default
  // `undefined` -- mirroring the real `postgres`/`postgres-js` driver's own
  // behavior for an UPDATE with no `.returning()` chained: the resolved
  // value is a `RowList` (array-like) carrying the driver's own `.count`
  // metadata, not a plain array of rows (`.returning()` is what produces
  // that shape instead -- see node_modules/drizzle-orm/postgres-js's
  // PostgresJsPreparedQuery.execute(), which returns `client.unsafe(...)`
  // directly, unmapped, whenever no `fields`/`customResultMapper` is
  // present, i.e. exactly the `.set().where()` shape with no `.returning()`
  // this codebase's update call sites use). dispatchPickList's
  // lot_location_balances CAS-guard update reads the affected-row count and
  // returns concurrent_modification on zero rows, so this option is what
  // lets the test simulate a lost race.
  //
  // Returning `undefined` from this callback (including when the option
  // itself is omitted entirely) preserves the exact prior behavior for
  // every existing test: `.where(...)` resolves to plain `undefined`.
  rowCountForCall?: (
    table: TableRef,
    callNumberForTable: number,
  ) => number | undefined;
} = {}) {
  const calls: CapturedWrite[] = [];
  const perTableCount = new Map<TableRef, number>();
  const fn = vi.fn().mockImplementation((table: TableRef) => ({
    set: vi.fn().mockImplementation((vals: AnyRecord) => {
      const n = (perTableCount.get(table) ?? 0) + 1;
      perTableCount.set(table, n);
      calls.push({ table, values: vals });
      if (opts.throwOnCall?.(table, n)) {
        return {
          where: vi.fn().mockImplementation(() => {
            throw opts.errorForCall?.(table, n) ?? new Error("simulated_constraint_violation");
          }),
        };
      }
      const rowCount = opts.rowCountForCall?.(table, n);
      const whereResult = Promise.resolve(rowCount === undefined ? undefined : Object.assign([], { count: rowCount }));
      Object.assign(whereResult, {
        returning: vi.fn().mockResolvedValue([{ id: `updated-${table}-${n}` }]),
      });
      const where = vi.fn().mockReturnValue(whereResult);
      if (rowCount !== undefined) {
        return {
          where,
        };
      }
      return { where };
    }),
  }));
  return { fn, calls };
}

// Two-line dispatch fixture shared by the tests below.
// Line A: item-uuid-1 / lot-uuid-1 / loc-uuid-1, qty 10.
// Line B: item-uuid-2 / lot-uuid-2 / loc-uuid-2, qty 4.
const dispatchPickListRow = pickListRow({ status: "for_dispatch" });

const lineA = {
  id: "pli-uuid-1",
  pickListId: dispatchPickListRow.id,
  itemId: "item-uuid-1",
  itemCode: "ITEM-A",
  lotId: "lot-uuid-1",
  lotNumber: "LOT-A",
  locationId: "loc-uuid-1",
  qty: 10,
  numberOfBoxes: 1,
  expiryDate: null,
  lotStatus: "available",
  expiryPolicy: "block_release",
  expiryPolicyVersion: 1,
  isPerishable: false,
};
const lineB = {
  id: "pli-uuid-2",
  pickListId: dispatchPickListRow.id,
  itemId: "item-uuid-2",
  itemCode: "ITEM-B",
  lotId: "lot-uuid-2",
  lotNumber: "LOT-B",
  locationId: "loc-uuid-2",
  qty: 4,
  numberOfBoxes: 1,
  expiryDate: null,
  lotStatus: "available",
  expiryPolicy: "block_release",
  expiryPolicyVersion: 1,
  isPerishable: false,
};

const balanceA = {
  id: "bal-uuid-1",
  lotId: "lot-uuid-1",
  locationId: "loc-uuid-1",
  qtyReceived: 100,
  qtyRemaining: 50,
  qtyCommitted: 10,
  version: 1,
};
const balanceB = {
  id: "bal-uuid-2",
  lotId: "lot-uuid-2",
  locationId: "loc-uuid-2",
  qtyReceived: 40,
  qtyRemaining: 20,
  qtyCommitted: 4,
  version: 1,
};

const commitmentHeader = {
  id: "cmt-uuid-1",
  commitmentNumber: "CMT-1",
  pickListId: dispatchPickListRow.id,
  status: "active",
};

const commitLineA = {
  id: "cl-uuid-1",
  commitmentId: "cmt-uuid-1",
  pickListItemId: "pli-uuid-1",
  lotLocationBalanceId: "bal-uuid-1",
  qtyCommitted: 10,
  qtyExecuted: 0,
  status: "active",
};
const commitLineB = {
  id: "cl-uuid-2",
  commitmentId: "cmt-uuid-1",
  pickListItemId: "pli-uuid-2",
  lotLocationBalanceId: "bal-uuid-2",
  qtyCommitted: 4,
  qtyExecuted: 0,
  status: "active",
};

function makeFullDispatchDb(
  updateOpts: {
    throwOnCall?: (table: TableRef, callNumberForTable: number) => boolean;
    errorForCall?: (table: TableRef, callNumberForTable: number) => unknown;
    rowCountForCall?: (
      table: TableRef,
      callNumberForTable: number,
    ) => number | undefined;
  } = {},
  includeOutboundHandlingUnit = false,
) {
  const queues = new Map<TableRef, unknown[][]>();
  queues.set(pickLists, [[dispatchPickListRow]]);
  queues.set(pickListItems, [[lineA, lineB]]);
  queues.set(inventoryCommitments, [[commitmentHeader]]);
  // Exact-box-count check (fix-it-felix): one 'selected' inventory_units row
  // per line, matching each line's numberOfBoxes: 1.
  queues.set(inventoryUnits, [
    [
      { id: "carton-1", cartonId: "CARTON-1", locationId: "loc-uuid-1", pickListItemId: "pli-uuid-1" },
      { id: "carton-2", cartonId: "CARTON-2", locationId: "loc-uuid-2", pickListItemId: "pli-uuid-2" },
    ],
    [
      { id: "carton-1", palletRef: "original-pallet-1", pickListItemId: "pli-uuid-1" },
      { id: "carton-2", palletRef: "original-pallet-2", pickListItemId: "pli-uuid-2" },
    ],
    includeOutboundHandlingUnit ? [
      { currentHandlingUnitRef: "inserted-1" },
      { currentHandlingUnitRef: "inserted-1" },
    ] : [],
    [],
  ]);
  // Consumed once per line, in pick_list_items order (lineA then lineB).
  queues.set(lotLocationBalances, [[balanceA], [balanceB]]);
  queues.set(inventoryCommitmentLines, [[commitLineA], [commitLineB]]);
  queues.set(locations, [[{ isActive: true, locationType: "storage" }]]);
  queues.set(outboundPalletDiscrepancies, [[]]);
  queues.set(palletPickAllocations, [[
    { id: "allocation-1", pickListItemId: "pli-uuid-1", itemCode: "ITEM-A", palletId: "PAL-0001", quantityReserved: 10, quantityPicked: 10, reservedCartons: 1, pickedCartons: 1, releasedCartons: 0, status: "picked" },
    { id: "allocation-2", pickListItemId: "pli-uuid-2", itemCode: "ITEM-B", palletId: "PAL-0002", quantityReserved: 4, quantityPicked: 4, reservedCartons: 1, pickedCartons: 1, releasedCartons: 0, status: "picked" },
  ]]);

  const forCalls: Array<{ table: TableRef; strength: string }> = [];
  const whereCalls: Array<{ table: TableRef | undefined; condition: unknown }> = [];
  const select = makeQueuedSelect(queues, forCalls, whereCalls);
  const insertCap = makeCapturingInsert();
  const updateCap = makeCapturingUpdate(updateOpts);
  const execute = vi.fn().mockResolvedValue([{ handling_unit_id: "DSGC-HU-20261215-000001" }]);

  return {
    select,
    insert: insertCap.fn,
    update: updateCap.fn,
    execute,
    _insertCalls: insertCap.calls,
    _updateCalls: updateCap.calls,
    _execute: execute,
    _forCalls: forCalls,
    _whereCalls: whereCalls,
  };
}

describe("dispatchPickList — Stage 2 full transaction contract (R3.3, design.md §7)", () => {
  it("excludes terminal Pick Lists from the competing active-reservation check", async () => {
    const db = makeFullDispatchDb();
    await dispatchPickList(
      supervisorResolver(),
      dispatchPickListRow.id,
      ["pli-uuid-1", "pli-uuid-2"],
      mockRlsDeps(db).deps,
    );

    const competingReservationFilter = db._whereCalls.filter(
      (call) => call.table === inventoryCommitmentLines,
    )[1];
    expect(competingReservationFilter).toBeDefined();
    const query = new PgDialect().sqlToQuery(competingReservationFilter.condition as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(query.sql).toContain('"pick_lists"."status" not in');
    expect(query.params).toEqual(expect.arrayContaining(["dispatched", "cancelled", "rejected"]));
  });

  it("requires the exact current picked allocation set for physical confirmation", async () => {
    const db = makeFullDispatchDb();
    const result = await dispatchPickList(
      supervisorResolver(),
      dispatchPickListRow.id,
      ["pli-uuid-1", "pli-uuid-2"],
      mockRlsDeps(db).deps,
      undefined,
      { allocationIds: ["allocation-1", "stale-allocation"] },
    );

    expect(result).toEqual({ ok: false, errors: ["physical_check_incomplete"] });
    expect(db._insertCalls.some((call) => call.table === inventoryTransactions)).toBe(false);
  });

  it("accepts all checked allocation IDs and preserves the atomic dispatch transaction", async () => {
    const db = makeFullDispatchDb();
    const result = await dispatchPickList(
      supervisorResolver(),
      dispatchPickListRow.id,
      ["pli-uuid-1", "pli-uuid-2"],
      mockRlsDeps(db).deps,
      undefined,
      { allocationIds: ["allocation-1", "allocation-2"] },
    );

    expect(result).toEqual({ ok: true });
    expect(db._insertCalls.filter((call) => call.table === inventoryTransactions)).toHaveLength(2);
  });

  it("keeps source-pallet dispatch on its original handling unit when no outbound tote QR is requested", async () => {
    const db = makeFullDispatchDb();

    const result = await dispatchPickList(
      supervisorResolver(),
      dispatchPickListRow.id,
      ["pli-uuid-1", "pli-uuid-2"],
      mockRlsDeps(db).deps,
    );

    expect(result).toEqual({ ok: true });
    expect(db._insertCalls.some((call) => call.table === pallets && call.values.handlingUnitType === "tote")).toBe(false);
    expect(db._updateCalls.filter((call) => call.table === inventoryUnits).every((call) => call.values.status === "dispatched")).toBe(true);
  });

  it(
    "(AC: one inventory_transactions row per pick_list_items line, with real per-line " +
      "lotId/itemId/qty/fromLocationId/pick_list_id, never a single aggregate row and " +
      "never placeholder values) inserts exactly 2 inventory_transactions rows for a " +
      "2-line pick list, each carrying that line's own real data",
    async () => {
      const db = makeFullDispatchDb();

      const result = await dispatchPickList(
        supervisorResolver(),
        dispatchPickListRow.id,
        ["pli-uuid-1", "pli-uuid-2"],
        mockRlsDeps(db).deps,
      );

      expect(result.ok).toBe(true);

      const txnInserts = db._insertCalls.filter(
        (c) => c.table === inventoryTransactions,
      );
      expect(txnInserts).toHaveLength(2);

      const forLineA = txnInserts.find((c) => c.values.itemId === lineA.itemId);
      const forLineB = txnInserts.find((c) => c.values.itemId === lineB.itemId);
      expect(forLineA).toBeDefined();
      expect(forLineB).toBeDefined();

      // Real per-line data -- never the customer party UUID / qty 0
      // placeholders the current implementation hardcodes.
      expect(forLineA!.values).toMatchObject({
        lotId: lineA.lotId,
        itemId: lineA.itemId,
        qty: lineA.qty,
        fromLocationId: lineA.locationId,
        movementType: "pick",
        flowType: dispatchPickListRow.flowType,
        pickListId: dispatchPickListRow.id,
        performedByUserId: supervisorContext.userId,
      });
      expect(forLineB!.values).toMatchObject({
        lotId: lineB.lotId,
        itemId: lineB.itemId,
        qty: lineB.qty,
        fromLocationId: lineB.locationId,
        movementType: "pick",
        flowType: dispatchPickListRow.flowType,
        pickListId: dispatchPickListRow.id,
        performedByUserId: supervisorContext.userId,
      });

      // Never the placeholder values the current implementation writes.
      expect(forLineA!.values.lotId).not.toBe(dispatchPickListRow.customerPartyId);
      expect(forLineA!.values.itemId).not.toBe(dispatchPickListRow.customerPartyId);
      expect(forLineA!.values.qty).not.toBe(0);
      expect(forLineB!.values.lotId).not.toBe(dispatchPickListRow.customerPartyId);
      expect(forLineB!.values.itemId).not.toBe(dispatchPickListRow.customerPartyId);
      expect(forLineB!.values.qty).not.toBe(0);
    },
  );

  it(
    "(AC: qty_remaining AND qty_committed both decrement by the executed quantity, " +
      "per affected lot/location pair — design.md §7 steps 1-2) updates each " +
      "lot_location_balances row's qtyRemaining and qtyCommitted down by that line's qty",
    async () => {
      const db = makeFullDispatchDb();

      const result = await dispatchPickList(
        supervisorResolver(),
        dispatchPickListRow.id,
        ["pli-uuid-1", "pli-uuid-2"],
        mockRlsDeps(db).deps,
      );

      expect(result.ok).toBe(true);

      const balanceUpdates = db._updateCalls.filter(
        (c) => c.table === lotLocationBalances,
      );
      expect(balanceUpdates).toHaveLength(2);

      const forBalanceA = balanceUpdates.find(
        (c) => c.values.qtyRemaining === balanceA.qtyRemaining - lineA.qty,
      );
      const forBalanceB = balanceUpdates.find(
        (c) => c.values.qtyRemaining === balanceB.qtyRemaining - lineB.qty,
      );
      expect(forBalanceA).toBeDefined();
      expect(forBalanceB).toBeDefined();
      expect(forBalanceA!.values.qtyCommitted).toBe(
        balanceA.qtyCommitted - lineA.qty,
      );
      expect(forBalanceB!.values.qtyCommitted).toBe(
        balanceB.qtyCommitted - lineB.qty,
      );
    },
  );

  it(
    "(AC: each inventory_commitment_line transitions to executed with qty_executed set, " +
      "and the parent inventory_commitments header transitions to executed with " +
      "completed_at stamped — design.md §7 steps 3-4) updates both commitment lines " +
      "and the commitment header",
    async () => {
      const db = makeFullDispatchDb();

      const result = await dispatchPickList(
        supervisorResolver(),
        dispatchPickListRow.id,
        ["pli-uuid-1", "pli-uuid-2"],
        mockRlsDeps(db).deps,
      );

      expect(result.ok).toBe(true);

      const lineUpdates = db._updateCalls.filter(
        (c) => c.table === inventoryCommitmentLines,
      );
      expect(lineUpdates).toHaveLength(2);
      const executedForA = lineUpdates.find(
        (c) => c.values.qtyExecuted === lineA.qty,
      );
      const executedForB = lineUpdates.find(
        (c) => c.values.qtyExecuted === lineB.qty,
      );
      expect(executedForA).toBeDefined();
      expect(executedForA!.values.status).toBe("executed");
      expect(executedForB).toBeDefined();
      expect(executedForB!.values.status).toBe("executed");

      const headerUpdates = db._updateCalls.filter(
        (c) => c.table === inventoryCommitments,
      );
      expect(headerUpdates).toHaveLength(1);
      expect(headerUpdates[0].values.status).toBe("executed");
      expect(headerUpdates[0].values.completedAt).toBeTruthy();
    },
  );

  it(
    "(AC: pick_list_id set on every inserted transaction row — design.md §7 note) " +
      "carries the dispatched pick_lists.id on both inserted inventory_transactions rows",
    async () => {
      const db = makeFullDispatchDb();

      await dispatchPickList(
        supervisorResolver(),
        dispatchPickListRow.id,
        ["pli-uuid-1", "pli-uuid-2"],
        mockRlsDeps(db).deps,
      );

      const txnInserts = db._insertCalls.filter(
        (c) => c.table === inventoryTransactions,
      );
      expect(txnInserts).toHaveLength(2);
      for (const insert of txnInserts) {
        expect(insert.values.pickListId).toBe(dispatchPickListRow.id);
      }
    },
  );

  it(
    "(AC: atomicity — a mid-loop failure leaves no partial dispatch state) rolls back " +
      "the transaction and returns a graceful recoverable error when the second line's " +
      "balance decrement throws, never reaching the pick_list status transition",
    async () => {
      const db = makeFullDispatchDb({
        throwOnCall: (table, n) => table === lotLocationBalances && n === 2,
      });
      const { deps, conn } = mockRlsDeps(db);

      // dispatchPickList never lets a Server Action reject uncaught -- a
      // generic thrown error (anything other than the specific
      // ConcurrentModificationError) is caught and converted to a graceful
      // { ok: false, errors: [...] } result, matching the catch-and-convert
      // pattern this codebase consistently uses elsewhere (commitWithdrawal
      // in this same file, items.ts, receiving.ts) rather than surfacing a
      // raw Next.js error page. The transaction itself still rolls back --
      // that happens inside withRlsTransaction's own guaranteed catch,
      // before this function's outer catch ever runs; see the commit/
      // rollback assertions below.
      const result = await dispatchPickList(
        supervisorResolver(),
        dispatchPickListRow.id,
        ["pli-uuid-1", "pli-uuid-2"],
        deps,
      );
      expect(result).toEqual({ ok: false, errors: ["dispatch_database_error"] });

      expect(conn.commit).not.toHaveBeenCalled();
      expect(conn.rollback).toHaveBeenCalledTimes(1);

      // The pick_list status transition (design.md §7 step 6) happens after
      // the per-line balance/commitment work; a mid-loop throw must mean it
      // never ran, i.e. no partial "dispatched" state was written.
      const pickListStatusUpdates = db._updateCalls.filter(
        (c) => c.table === pickLists,
      );
      expect(pickListStatusUpdates).toHaveLength(0);
    },
  );

  it("classifies a missing database column as a schema error instead of a stock conflict", async () => {
    const db = makeFullDispatchDb({
      throwOnCall: (table, n) => table === lotLocationBalances && n === 2,
      errorForCall: () => Object.assign(new Error('column "transfer_line_id" does not exist'), { code: "42703" }),
    });
    const { deps, conn } = mockRlsDeps(db);

    const result = await dispatchPickList(
      supervisorResolver(),
      dispatchPickListRow.id,
      ["pli-uuid-1", "pli-uuid-2"],
      deps,
    );

    expect(result).toEqual({ ok: false, errors: ["dispatch_schema_error"] });
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// dispatchPickList — lost-race (zero-row) CAS miss on lot_location_balances
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R3.3 — "Final dispatch confirmation atomically decrements
//             qty_remaining, releases qty_committed, writes an immutable
//             pick transaction..." -- "atomically" is not satisfied if a
//             losing writer under the optimistic-concurrency guard can
//             silently proceed as though its own decrement had applied.
//     Acceptance criteria (§5) -- "Stage 2 dispatch decrements
//             qty_remaining" -- a decrement that was actually lost to a
//             concurrent writer, and not surfaced, is not a decrement this
//             criterion can be read as satisfied by.
//   specs/00-steering/revision-log.md's 2026-08-20 "Stage 2 dispatch fix
//     complete, four findings resolved" entry, finding #2's own documented
//     residual gap: "the balance update still has no `.returning()`/
//     row-count check, so a lost race on a *different* pick list touching
//     the same `lot_location_balances` row can't be detected... left as an
//     accepted, documented follow-up, not blocking." This test covers that
//     follow-up (the CAS zero-row check is now implemented).
//   lib/actions/withdrawals.ts's own inline comment directly above the
//     `lotLocationBalances` CAS-guard `.update()` call: "A losing writer's
//     UPDATE affects zero rows and the caller has no way to notice and
//     retry or surface an error... Adding a row-count check here... is the
//     remaining follow-up, not closed by this fix."
//
// This is a unit-test-tier simulation (per specs/00-steering/testing.md's
// two-stage DB testing strategy): the mock's `.where(...)` is configured to
// resolve to a zero-`count` result for line B's balance UPDATE, standing in
// for Postgres's real behavior when a concurrent transaction on a
// DIFFERENT pick list has already changed that same `lot_location_balances`
// row's `qty_remaining`/`qty_committed` between this line's SELECT and this
// UPDATE, so the CAS guard's WHERE clause no longer matches. Real
// concurrent-transaction verification against actual Postgres is
// db-migration-verifier's tier, not this file's.
// ---------------------------------------------------------------------------

describe(
  "dispatchPickList — CAS zero-row miss on lot_location_balances is detected, " +
    "not silently treated as success (R3.3, design.md §7 steps 1-2; " +
    "revision-log.md 2026-08-20 finding #2's documented residual gap)",
  () => {
    it(
      "(AC: a lost optimistic-concurrency race on lot_location_balances must not " +
        "silently succeed) returns a distinct concurrent-modification error -- never " +
        "{ ok: true }, and never the generic thrown-constraint-violation error used " +
        "for other per-line failures -- and rolls back the whole transaction with no " +
        "partial pick_list/commitment/ledger writes, when the second line's " +
        "CAS-guarded balance UPDATE affects zero rows",
      async () => {
        const db = makeFullDispatchDb({
          // Line B's lot_location_balances UPDATE (the 2nd call against that
          // table) "loses the race": another transaction already changed
          // bal-uuid-2 between this line's SELECT and this UPDATE, so the
          // CAS guard's WHERE clause matches zero rows.
          rowCountForCall: (table, n) =>
            table === lotLocationBalances && n === 2 ? 0 : undefined,
        });
        const { deps, conn } = mockRlsDeps(db);

        const result = await dispatchPickList(
          supervisorResolver(),
          dispatchPickListRow.id,
          ["pli-uuid-1", "pli-uuid-2"],
          deps,
        );

        // Must be a distinct, recoverable error result, not a silent
        // { ok: true }. The CAS guard reads the affected-row count and returns
        // concurrent_modification when it is zero.
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(Array.isArray(result.errors)).toBe(true);
          expect(result.errors).toContain("concurrent_modification");
          // Distinct from the generic per-line failure error this same
          // file's atomicity test above exercises (a thrown constraint
          // violation) -- a lost CAS race is an expected, named condition,
          // not an unnamed generic failure.
          expect(result.errors).not.toContain(
            "simulated_constraint_violation",
          );
        }

        // The whole transaction must roll back -- nothing partially
        // committed for this pick list.
        expect(conn.commit).not.toHaveBeenCalled();
        expect(conn.rollback).toHaveBeenCalledTimes(1);

        // No partial dispatch state: the pick_list status transition
        // (design.md §7 step 6) happens only after every line succeeds.
        const pickListStatusUpdates = db._updateCalls.filter(
          (c) => c.table === pickLists,
        );
        expect(pickListStatusUpdates).toHaveLength(0);

        // Line B's own commitment-line transition and ledger insert must
        // never have run either -- the lost race on line B's balance must
        // stop the per-line loop at line B, not merely at the very end.
        const lineBCommitmentUpdate = db._updateCalls.find(
          (c) =>
            c.table === inventoryCommitmentLines &&
            c.values.qtyExecuted === lineB.qty,
        );
        expect(lineBCommitmentUpdate).toBeUndefined();

        const lineBTxnInsert = db._insertCalls.find(
          (c) =>
            c.table === inventoryTransactions &&
            c.values.itemId === lineB.itemId,
        );
        expect(lineBTxnInsert).toBeUndefined();

        // The commitment header must not have transitioned to 'executed'
        // either -- that only happens once every line has succeeded.
        const headerUpdates = db._updateCalls.filter(
          (c) => c.table === inventoryCommitments,
        );
        expect(headerUpdates).toHaveLength(0);
      },
    );
  },
);
