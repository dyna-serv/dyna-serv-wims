"use server";
// Withdrawal server actions — commitWithdrawal, dispatchPickList,
// listOutgoingLedger.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R1.3 — pick-list generation SHALL validate item_code_is_provisional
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
//     R10.1 — capability checks from current server session, never client params
//     R10.2 — client-supplied values SHALL NOT establish authorization
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md
//     §6 — Stage 1 commitment transaction
//     §7 — Stage 2 physical execution and dispatch transaction
//     §9 — Outgoing ledger design
//   specs/02-rbac-roles/design.md §3.2 — capability names:
//     withdrawal.request, withdrawal.execute, withdrawal.view
//   specs/00-steering/tech.md — RBAC always from session, never client params.

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { validateWithdrawal } from "@/lib/withdrawal/withdrawal-validator";
import { allocate, checkProvisionalItemCodes } from "@/lib/withdrawal/allocation";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { lots } from "@/lib/db/schema/lots";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import {
  inventoryCommitments,
  inventoryCommitmentLines,
} from "@/lib/db/schema/commitments";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { generatedDocuments } from "@/lib/db/schema/documents";
import { auditLog } from "@/lib/db/schema/audit";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { inventoryUnits, cartonStatusHistory } from "@/lib/db/schema/inventory_units";
import { pallets } from "@/lib/db/schema/pallets";
import { palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { parties, partyRoles, partyFlowRelationships } from "@/lib/db/schema/parties";
import {
  listOutgoingLedger as queryListOutgoingLedger,
  type OutgoingLedgerRow,
} from "@/lib/db/queries/withdrawals";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type {
  RlsTransactionDeps,
  RlsTransactionResult,
} from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { emitLowStockAlerts } from "@/lib/notifications/low-stock";
import { positiveInteger } from "@/lib/inventory/quantities";
import { expiryReleaseReview, recordExpiryAcknowledgement } from "@/lib/inventory/expiry-acknowledgement";
import { evaluateExpiry, manilaBusinessDate, validateExpiryAcknowledgement, type ExpiryAcknowledgementInput } from "@/lib/inventory/expiry-policy";
import { freezeTradingPriceInTransaction } from "@/lib/billing/trading-price-freeze";
import {
  validateOutboundOrganization,
  validateReceivingOrganization,
  validateVmiEndCustomer,
} from "@/lib/organizations/relationship-contract";

const defaultRlsDeps: RlsTransactionDeps = {
  getAuthenticatedSession,
  pool: rlsPool,
};

const FIFO_OVERRIDE_EXPIRY_MS = 24 * 60 * 60 * 1000;

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy. Uses named method properties (not an index signature) so
// that PostgresJsDatabase, which has no index signature, is assignable here.
/* eslint-disable @typescript-eslint/no-explicit-any */
type DbLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
  execute?: (...args: any[]) => any;
};

type AnyRecord = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Resolves the organization that owns/scopes an outbound stock row.
 *
 * VMI rows carry the organization on lots.owner_party_id. Older
 * Trading/Supplies rows use items.default_supplier_party_id instead.
 */
function stockOrganizationId(row: AnyRecord): string | null {
  return row.organizationPartyId ?? row.defaultSupplierPartyId ?? null;
}

function stockOrganizationCondition(partyId: string) {
  return sql`COALESCE(${lots.ownerPartyId}, ${items.defaultSupplierPartyId}) = ${partyId}`;
}

function hashSnapshot(data: unknown): string {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

// Thrown from inside dispatchPickList's withRlsTransaction callback when the
// lot_location_balances CAS-guard update (see that update's own comment,
// below) affects zero rows -- i.e. a concurrent dispatch of a DIFFERENT pick
// list already changed the same balance row between this line's SELECT and
// this UPDATE, so the optimistic-concurrency WHERE clause no longer matches.
//
// Thrown (not returned) so it propagates through withRlsTransaction's
// guaranteed catch/rollback/rethrow (lib/db/rls-transaction.ts) exactly like
// any other mid-loop failure -- the whole transaction rolls back, no partial
// pick_list/commitment/ledger state is left behind. dispatchPickList's own
// try/catch around the withRlsTransaction call (below) is the only place
// that recognizes this specific error type and translates it into a named,
// recoverable { ok: false, errors: ["concurrent_modification"] } result
// distinct from the generic thrown-error case (which continues to reject
// the whole dispatchPickList call, per that path's existing contract).
class ConcurrentModificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConcurrentModificationError";
  }
}

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type CommitWithdrawalResult =
  | { ok: true; pickListId: string }
  | { ok: false; errors: string[] };

export type RequestFifoOverrideResult =
  | { ok: true; requestId: string; requestNumber: string }
  | { ok: false; errors: string[] };

export type DispatchPickListResult =
  | { ok: true; outboundHandlingUnitCode?: string }
  | { ok: false; errors: string[] };

export type OutboundHandlingUnitResult =
  | { ok: true; code: string; alreadyIssued?: boolean }
  | { ok: false; errors: string[] };

export type MarkPickListPickedResult =
  | { ok: true }
  | { ok: false; errors: string[] };

export type UpdateCommittedPickListLine = {
  lineId: string;
  qty: number;
  spq: number;
  numberOfBoxes: number;
};

export type UpdateCommittedPickListResult =
  | { ok: true }
  | { ok: false; errors: string[] };

export type SelectPickUnitResult =
  | { ok: true; selectedCount: number; requiredCount: number }
  | { ok: false; errors: string[] };

export type ListOutgoingLedgerResult =
  | { rows: OutgoingLedgerRow[]; total: number }
  | { ok: false; errors: string[] };

/**
 * Creates a bounded FIFO/FEFO override request for one exact alternate
 * pallet/location. The submitted allocation may also contain the recommended
 * FIFO/FEFO locations; only the quantity that exceeds the current standard
 * plan is covered by the approval.
 * No stock is reserved here. A later Stage 1 command must consume an approved,
 * unexpired decision and revalidate the balance version atomically.
 */
export async function requestFifoOverride(
  resolver: RequestAuthorizationResolver,
  input: unknown,
  reason: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<RequestFifoOverrideResult> {
  const permission = await requirePermission(resolver, "fifo_override.request");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };

  const validation = validateWithdrawal(input);
  if (!validation.ok) return { ok: false, errors: validation.errors };
  const data = validation.data;
  const trimmedReason = reason.trim();

  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const database = tx.db as DbLike;
      const itemIds = new Set(data.lines.map((line) => line.itemId));
      if (itemIds.size !== 1) throw new Error("override_single_pallet_required");
      const itemId = data.lines[0].itemId;
      const requestedQty = data.lines.reduce((sum, line) => sum + line.qty, 0);
      const rows = (await database
        .select({
          balanceId: lotLocationBalances.id,
          allocationVersion: lotLocationBalances.version,
          qtyRemaining: lotLocationBalances.qtyRemaining,
          qtyCommitted: lotLocationBalances.qtyCommitted,
          itemId: items.id,
          itemCode: items.code,
          organizationPartyId: sql<string | null>`COALESCE(${lots.ownerPartyId}, ${items.defaultSupplierPartyId})`,
          defaultSupplierPartyId: items.defaultSupplierPartyId,
          isPerishable: items.isPerishable,
          expiryPolicy: items.expiryPolicy,
          expiryPolicyVersion: items.expiryPolicyVersion,
          spq: items.spq,
          lotId: lots.id,
          lotNumber: lots.lotNumber,
          lotStatus: lots.status,
          lotFlowType: lots.flowType,
          expiryDate: lots.expiryDate,
          receivedAt: lots.createdAt,
          locationId: locations.id,
          locationLabel: locations.label,
        })
        .from(lotLocationBalances)
        .innerJoin(lots, eq(lots.id, lotLocationBalances.lotId))
        .innerJoin(items, eq(items.id, lots.itemId))
        .innerJoin(locations, eq(locations.id, lotLocationBalances.locationId))
        .where(and(
          eq(lots.itemId, itemId),
          eq(lots.status, "available"),
          eq(lots.flowType, data.flowType),
          eq(locations.isActive, true),
          eq(locations.locationType, "storage"),
          stockOrganizationCondition(data.partyId),
          sql`${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted} > 0`,
        ))
        .orderBy(asc(lots.expiryDate), asc(lots.createdAt), asc(lotLocationBalances.id))) as AnyRecord[];

      const item = rows[0];
      if (!item || stockOrganizationId(item) !== data.partyId) {
        throw new Error("unable_to_reserve_stock");
      }
      if (requestedQty <= 0 || requestedQty % positiveInteger(item.spq) !== 0) {
        throw new Error("quantity_must_match_spq");
      }

      const standard = allocate(rows.map((row) => ({
        lotId: row.lotId,
        lotNumber: row.lotNumber,
        locationId: row.locationId,
        locationLabel: row.locationLabel,
        lotStatus: row.lotStatus,
        expiryPolicy: row.expiryPolicy,
        qtyRemaining: row.qtyRemaining,
        qtyCommitted: row.qtyCommitted,
        receivedAt: row.receivedAt,
        expiryDate: row.expiryDate ? new Date(`${row.expiryDate}T00:00:00.000Z`) : null,
      })), requestedQty, item.isPerishable, positiveInteger(item.spq));
      if (!standard.ok) throw new Error("unable_to_reserve_stock");

      const sourceKey = (lotId: string, locationId: string) => `${lotId}\u0000${locationId}`;
      const selectedBySource = new Map<string, number>();
      for (const line of data.lines) {
        const key = sourceKey(line.lotId, line.locationId);
        selectedBySource.set(key, (selectedBySource.get(key) ?? 0) + line.qty);
      }
      const standardBySource = new Map<string, number>();
      for (const line of standard.lines) {
        const key = sourceKey(line.lotId, line.locationId);
        standardBySource.set(key, (standardBySource.get(key) ?? 0) + line.qtyAllocated);
      }
      const alternateSources = [...selectedBySource.entries()]
        .map(([key, qty]) => ({ key, qty: qty - (standardBySource.get(key) ?? 0) }))
        .filter(({ qty }) => qty > 0);
      if (alternateSources.length === 0) {
        throw new Error("override_not_required");
      }
      if (alternateSources.length !== 1) {
        throw new Error("override_single_pallet_required");
      }

      const alternateKey = alternateSources[0].key;
      const alternateQty = alternateSources[0].qty;
      const [alternateLotId, alternateLocationId] = alternateKey.split("\u0000");
      const selected = rows.find((row) =>
        row.lotId === alternateLotId && row.locationId === alternateLocationId,
      );
      if (!selected || stockOrganizationId(selected) !== data.partyId) {
        throw new Error("unable_to_reserve_stock");
      }
      const available = selected.qtyRemaining - selected.qtyCommitted;
      if (alternateQty > available || alternateQty % positiveInteger(selected.spq) !== 0) {
        throw new Error("unable_to_reserve_stock");
      }
      if (alternateQty <= 0) {
        throw new Error("override_not_required");
      }

      const now = new Date();
      const [created] = await database.insert(approvalRequests).values({
        idempotencyKey: data.idempotencyKey ?? randomUUID(),
        approvalType: "fifo_override",
        requestedAction: "override_fifo_allocation",
        targetResourceType: "lot_location_balance",
        targetResourceId: selected.balanceId,
        targetSnapshot: {
          item_id: selected.itemId,
          item_code: selected.itemCode,
          lot_id: selected.lotId,
          lot_number: selected.lotNumber,
          location_id: selected.locationId,
          location_code: selected.locationLabel,
          requested_qty: String(alternateQty),
          available_qty_at_request: String(available),
          flow_type: data.flowType,
          actor_user_id: permission.context.userId,
          reason: trimmedReason,
          allocation_version: selected.allocationVersion,
          requested_at: now.toISOString(),
        },
        partyId: data.partyId,
        requesterUserId: permission.context.userId,
        reason: trimmedReason,
        expiryAt: new Date(now.getTime() + FIFO_OVERRIDE_EXPIRY_MS),
        sourceCommand: "requestFifoOverride",
        sourceReference: selected.balanceId,
      }).returning({ id: approvalRequests.id, requestNumber: approvalRequests.requestNumber });

      return created as { id: string; requestNumber: string };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return { ok: true, requestId: result.value.id, requestNumber: result.value.requestNumber };
  } catch (error) {
    const code = error instanceof Error ? error.message : "override_request_failed";
    return { ok: false, errors: [code] };
  }
}

// ---------------------------------------------------------------------------
// commitWithdrawal — Stage 1
//
// Validates, checks provisional item codes, then inserts the pick_list,
// pick_list_items, inventory_commitments, and inventory_commitment_lines
// records and reserves each allocated lot/location balance in the same RLS
// transaction. Stage 1 never decrements qty_remaining.
//
// Requires withdrawal.request capability.
// Returns { ok: true, pickListId } on success.
// ---------------------------------------------------------------------------

export async function commitWithdrawal(
  resolver: RequestAuthorizationResolver,
  input: unknown,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<CommitWithdrawalResult> {
  // Step 1: Authorization — pick_list.generate is required (design.md §6 step 1).
  // 2026-08-08: was "withdrawal.request", an unseeded, unjustified capability
  // that contradicted 05's explicit no-withdrawal-model rule — see
  // outgoing-ledger/page.tsx's note and revision-log.md.
  const perm = await requirePermission(resolver, "pick_list.generate");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }

  const userId = perm.context.userId;

  // Step 2: Input validation (before any DB write — design.md §6 step 3)
  const validation = validateWithdrawal(input);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }

  const data = validation.data;

  // Step 3: Provisional item code gate (design.md §6 step 4)
  // Must run before any DB write; aborts entire generation if any line is provisional.
  const provisionalLines = data.lines.map((l) => ({
    itemId: l.itemId,
    itemCodeIsProvisional: l.itemCodeIsProvisional === true,
  }));

  const provisionalCheck = checkProvisionalItemCodes(provisionalLines);
  if (!provisionalCheck.ok) {
    return { ok: false, errors: ["provisional_item_code"] };
  }

  let rlsResult;
  try {
    rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // VMI stock ownership is the selected source Organization. The UI no
    // longer accepts a second customer selector for this flow, and the
    // server normalizes direct/tampered payloads to the same organization.
    const customerPartyId = data.flowType === "vmi" ? data.partyId : data.customerPartyId;

    const recipientPartyId = data.flowType === "supplies"
      ? data.partyId
      : data.flowType === "trading"
        ? customerPartyId
        : data.endCustomerPartyId;
    const organizationIds = [...new Set([data.partyId, customerPartyId, recipientPartyId])];
    const organizationRows = (await db
      .select({
        id: parties.id,
        isActive: parties.isActive,
        role: partyRoles.role,
        relationship: partyFlowRelationships.relationship,
        relationshipIsActive: partyFlowRelationships.isActive,
      })
      .from(parties)
      .leftJoin(partyRoles, eq(partyRoles.partyId, parties.id))
      .leftJoin(partyFlowRelationships, eq(partyFlowRelationships.partyId, parties.id))
      .where(inArray(parties.id, organizationIds))) as AnyRecord[];
    const rowsFor = (organizationId: string) => organizationRows.filter((row) => row.id === organizationId) as Array<{
      id: string;
      isActive: boolean;
      role: string;
      relationship: string | null;
      relationshipIsActive: boolean | null;
    }>;

    // `partyId` is the stock source/owner context; the customer/recipient
    // fields are validated independently. This preserves the current schema
    // while preventing a supplier from being used as a customer relationship.
    const sourceValidation = validateReceivingOrganization(rowsFor(data.partyId), data.partyId, data.flowType);
    if (!sourceValidation.ok) throw new Error(sourceValidation.error);
    const customerValidation = validateOutboundOrganization(rowsFor(customerPartyId), customerPartyId, data.flowType);
    if (!customerValidation.ok) throw new Error(customerValidation.error);
    if (data.flowType === "vmi") {
      const endCustomerValidation = validateVmiEndCustomer(rowsFor(data.endCustomerPartyId), data.endCustomerPartyId);
      if (!endCustomerValidation.ok) throw new Error(endCustomerValidation.error);
    }

    // Trading always ships to its direct trading customer. VMI ships to the
    // selected downstream end customer, which was already validated from the
    // same organization snapshot above. The database column is the immutable
    // recipient snapshot for both flows.

    // The browser may suggest a quantity, but it must never choose the lots
    // that will be reserved. Rebuild each item's FIFO/FEFO allocation against
    // the current authoritative balances inside this transaction.
    const verifiedLines: Array<AnyRecord> = [];
    const overridePickListId = data.approvalRequestId ? randomUUID() : null;
    if (data.approvalRequestId && data.lines.length !== 1) {
      throw new Error("approval_mismatch");
    }
    const requestedQtyByItem = new Map<string, number>();
    for (const line of data.lines) {
      requestedQtyByItem.set(
        line.itemId,
        (requestedQtyByItem.get(line.itemId) ?? 0) + line.qty,
      );
    }

    for (const [itemId, requestedQty] of requestedQtyByItem) {
      const rows = (await db
        .select({
          balanceId: lotLocationBalances.id,
          qtyRemaining: lotLocationBalances.qtyRemaining,
          qtyCommitted: lotLocationBalances.qtyCommitted,
          allocationVersion: lotLocationBalances.version,
          itemId: items.id,
          itemCode: items.code,
          itemDescription: items.description,
          // VMI acknowledgement receipts show the current item selling price
          // only as a per-release reference. Trading uses its immutable rate
          // card snapshot below; Supplies intentionally has no price.
          sellingPrice: items.sellingPrice,
          customerItemCode: items.customerItemCode,
          dsgcItemNumber: items.dsgcItemNumber,
          supplierItemCode: items.supplierItemCode,
          organizationPartyId: sql<string | null>`COALESCE(${lots.ownerPartyId}, ${items.defaultSupplierPartyId})`,
          defaultSupplierPartyId: items.defaultSupplierPartyId,
          isPerishable: items.isPerishable,
          expiryPolicy: items.expiryPolicy,
          expiryPolicyVersion: items.expiryPolicyVersion,
          spq: items.spq,
          lotId: lots.id,
          lotNumber: lots.lotNumber,
          lotStatus: lots.status,
          lotFlowType: lots.flowType,
          receivedAt: lots.createdAt,
          expiryDate: lots.expiryDate,
          locationId: locations.id,
          locationLabel: locations.label,
        })
        .from(lotLocationBalances)
        .innerJoin(lots, eq(lots.id, lotLocationBalances.lotId))
        .innerJoin(items, eq(items.id, lots.itemId))
        .innerJoin(locations, eq(locations.id, lotLocationBalances.locationId))
        .where(and(
          eq(lots.itemId, itemId),
          eq(lots.status, "available"),
          eq(lots.flowType, data.flowType),
          eq(locations.isActive, true),
          eq(locations.locationType, "storage"),
          stockOrganizationCondition(data.partyId),
          sql`${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted} > 0`,
        ))
        .orderBy(asc(lots.expiryDate), asc(lots.createdAt), asc(lotLocationBalances.id))) as AnyRecord[];

      const item = rows[0];
      if (!item || stockOrganizationId(item) !== data.partyId) {
        throw new Error("unable_to_reserve_stock");
      }
      const itemCodeIsProvisional =
        (data.flowType === "trading" || data.flowType === "supplies")
          ? !item.dsgcItemNumber?.trim()
          : !item.supplierItemCode?.trim() && !item.itemCode?.trim();
      if (itemCodeIsProvisional) {
        throw new Error("provisional_item_code");
      }
      if (requestedQty % positiveInteger(item.spq) !== 0) {
        throw new Error("quantity_must_match_spq");
      }

      if (data.approvalRequestId) {
        const requestedLine = data.lines[0];
        const selected = rows.find((row) =>
          row.lotId === requestedLine.lotId && row.locationId === requestedLine.locationId,
        );
        if (!selected || !evaluateExpiry({ expiryDate: selected.expiryDate ?? null, expiryPolicy: selected.expiryPolicy, lotStatus: selected.lotStatus, isPerishable: selected.isPerishable }).eligible || requestedQty !== requestedLine.qty ||
            selected.qtyRemaining - selected.qtyCommitted < requestedQty || !db.execute) {
          throw new Error("approval_mismatch");
        }

        await db.execute(sql`
          select public.consume_fifo_override_approval(
            ${data.approvalRequestId}::uuid,
            ${itemId}::uuid,
            ${selected.lotId}::uuid,
            ${selected.locationId}::uuid,
            ${data.partyId}::uuid,
            ${requestedQty}::integer,
            ${data.flowType}::public.flow_type,
            ${overridePickListId}::uuid
          )
        `);
        verifiedLines.push({
          ...selected,
          qty: requestedQty,
          customerItemCode: requestedLine.customerItemCode ?? selected.customerItemCode,
        });
        continue;
      }

      const allocation = allocate(
        rows.map((row) => ({
          lotId: row.lotId,
          lotNumber: row.lotNumber,
          locationId: row.locationId,
          locationLabel: row.locationLabel,
          lotStatus: row.lotStatus,
          expiryPolicy: row.expiryPolicy,
          qtyRemaining: row.qtyRemaining,
          qtyCommitted: row.qtyCommitted,
          receivedAt: row.receivedAt,
          expiryDate: row.expiryDate ? new Date(`${row.expiryDate}T00:00:00.000Z`) : null,
        })),
        requestedQty,
        item.isPerishable,
        positiveInteger(item.spq),
      );
      if (!allocation.ok) {
        throw new Error("unable_to_reserve_stock");
      }

      // A Pick Lists-tab draft names the exact lot/location rows the operator
      // reviewed. It may only commit those sources directly when they are the
      // current FIFO/FEFO allocation; a different source remains an approval
      // path and is never silently substituted or reserved.
      const requestedBySource = new Map<string, number>();
      for (const requestedLine of data.lines.filter((line) => line.itemId === itemId)) {
        const key = `${requestedLine.lotId}:${requestedLine.locationId}`;
        requestedBySource.set(key, (requestedBySource.get(key) ?? 0) + requestedLine.qty);
      }
      const allocatedBySource = new Map<string, number>();
      for (const allocatedLine of allocation.lines) {
        const key = `${allocatedLine.lotId}:${allocatedLine.locationId}`;
        allocatedBySource.set(key, (allocatedBySource.get(key) ?? 0) + allocatedLine.qtyAllocated);
      }
      const sourceSelectionMatchesPlan =
        requestedBySource.size === allocatedBySource.size &&
        [...allocatedBySource.entries()].every(([key, qty]) => requestedBySource.get(key) === qty);
      if (data.enforceSourceSelection && !sourceSelectionMatchesPlan) {
        throw new Error("fifo_override_required");
      }

      for (const allocatedLine of allocation.lines) {
        const source = rows.find(
          (row) =>
            row.lotId === allocatedLine.lotId &&
            row.locationId === allocatedLine.locationId,
        );
        if (!source) throw new Error("unable_to_reserve_stock");
        const requestedLine = data.lines.find((line) =>
          line.itemId === source.itemId &&
          line.lotId === source.lotId &&
          line.locationId === source.locationId,
        );
        verifiedLines.push({
          ...source,
          qty: allocatedLine.qtyAllocated,
          customerItemCode: requestedLine?.customerItemCode ?? source.customerItemCode,
        });
      }
    }

    const expiryNow = new Date();
    const expiryLines = expiryReleaseReview(verifiedLines.map((line) => ({
      itemId: line.itemId, lotId: line.lotId, locationId: line.locationId, qty: line.qty,
      expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy,
      expiryPolicyVersion: line.expiryPolicyVersion, lotStatus: line.lotStatus, isPerishable: line.isPerishable,
    })), expiryNow);
    if (expiryLines.length && !validateExpiryAcknowledgement(data.expiryAcknowledgement, expiryLines, expiryNow)) {
      throw new Error("expiry_acknowledgement_required");
    }

    // Step 4: Insert pick_list record (design.md §6 step 6)
    // TODO: consume pricing snapshot from 13/12 before finalizing pick_list_items.
    const pickListNumber = `PL-${Date.now()}`;

    const [insertedPickList] = await db
      .insert(pickLists)
      .values({
        ...(overridePickListId ? { id: overridePickListId } : {}),
        pickListNumber,
        customerPartyId,
        endCustomerPartyId: recipientPartyId,
        flowType: data.flowType,
        // Commitment reserves the stock but does not certify that warehouse
        // picking is complete. Explicit approval is the only path from
        // allocated into the Dispatch queue.
        status: "allocated",
      })
      .returning();

    const pickListId = (insertedPickList as { id: string }).id;
    await recordExpiryAcknowledgement(db, "generation", pickListId, userId, data.expiryAcknowledgement, expiryLines, expiryNow);

    // Commitment TTL — 24 hours from creation, computed server-side (design.md
    // §6; revision-log.md "Pick-list expiry enforcement: Option C"; Product
    // Owner decision). A client-supplied expiresAt on the input, if present,
    // is never read here — it has no effect on this computed value.
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const [insertedCommitment] = await db
      .insert(inventoryCommitments)
      .values({
        commitmentNumber: `CMT-${Date.now()}`,
        pickListId,
        status: "active",
        expiresAt,
        createdByUserId: userId,
      })
      .returning();
    const commitmentId = (insertedCommitment as { id: string }).id;

    // Insert a pick-list snapshot then reserve precisely the same lot/location
    // row. The conditional update protects the qty_committed <= qty_remaining
    // invariant under concurrent requests.
    for (const line of verifiedLines) {
      const [insertedPickListItem] = await db
        .insert(pickListItems)
        .values({
          pickListId,
          itemId: line.itemId,
          itemCode: line.itemCode,
          customerItemCode: line.customerItemCode,
          itemDescription: line.itemDescription,
          lotId: line.lotId,
          lotNumber: line.lotNumber,
          locationId: line.locationId,
          locationLabel: line.locationLabel,
          qty: line.qty,
          spq: line.spq,
          // Authoritative qty is base-unit pieces. The document also freezes
          // the physical box count required at dispatch.
          numberOfBoxes: line.qty / positiveInteger(line.spq),
          ...(data.flowType === "vmi" ? { unitPrice: line.sellingPrice ?? null } : {}),
        })
        .returning();
      const pickListItemId = (insertedPickListItem as { id: string }).id;

      // Trading documents require an immutable price snapshot before the
      // reservation can become durable. VMI carries only a per-release
      // reference and Supplies carries no price, so neither enters this path.
      if (data.flowType === "trading") {
        const price = await freezeTradingPriceInTransaction(db, {
          partyId: customerPartyId,
          itemId: line.itemId,
          pickListItemId,
          qty: String(line.qty),
          createdByUserId: userId,
        });
        if (!price.ok) throw new Error(price.error);
        await db
          .update(pickListItems)
          .set({ unitPrice: price.sellPrice })
          .where(eq(pickListItems.id, pickListItemId));
      }

      const reserved = await db
        .update(lotLocationBalances)
        .set({
          qtyCommitted: sql`${lotLocationBalances.qtyCommitted} + ${line.qty}`,
          version: sql`${lotLocationBalances.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(lotLocationBalances.id, line.balanceId),
          sql`${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted} >= ${line.qty}`,
        ))
        .returning({ id: lotLocationBalances.id });

      if (reserved.length !== 1) {
        throw new Error("insufficient_stock");
      }

      const requiredCartons = line.qty / positiveInteger(line.spq);
      const availableCartons = (await db
        .select({
          id: inventoryUnits.id,
          unitId: inventoryUnits.unitId,
          cartonId: inventoryUnits.cartonId,
          unitIndex: inventoryUnits.unitIndex,
          locationId: inventoryUnits.locationId,
        })
        .from(inventoryUnits)
        .where(and(
          eq(inventoryUnits.lotId, line.lotId),
          eq(inventoryUnits.locationId, line.locationId),
          eq(inventoryUnits.status, "available"),
          sql`${inventoryUnits.pickListItemId} IS NULL`,
        ))
        .orderBy(asc(inventoryUnits.unitIndex), asc(inventoryUnits.id))
        .limit(requiredCartons)
        .for("update")) as AnyRecord[];

      if (availableCartons.length !== requiredCartons) {
        throw new Error("carton_traceability_incomplete");
      }

      const assignedCartons = (await db
        .update(inventoryUnits)
        .set({ status: "reserved", pickListItemId, updatedAt: new Date() })
        .where(and(
          inArray(inventoryUnits.id, availableCartons.map((carton) => carton.id as string)),
          eq(inventoryUnits.status, "available"),
          sql`${inventoryUnits.pickListItemId} IS NULL`,
        ))
        .returning({ id: inventoryUnits.id })) as AnyRecord[];
      if (assignedCartons.length !== requiredCartons) {
        throw new Error("carton_traceability_conflict");
      }

      await db.insert(cartonStatusHistory).values(availableCartons.map((carton) => ({
        inventoryUnitId: carton.id as string,
        cartonId: carton.cartonId as string,
        previousStatus: "available",
        newStatus: "reserved",
        locationId: carton.locationId as string,
        changedByUserId: userId,
        reason: `Reserved for pick list ${pickListNumber}`,
      })));

      await db
        .insert(inventoryCommitmentLines)
        .values({
          commitmentId,
          pickListItemId,
          lotLocationBalanceId: reserved[0].id,
          qtyCommitted: line.qty,
          qtyExecuted: 0,
          status: "active",
        })
        .returning();
    }

    // Step 8: Document generation trigger — spec 10 (design.md §6 step 7).
    // Intentionally outside the commitment transaction; failure must not roll back
    // the inventory reservation. generate_document_number acquires a row-level
    // lock on document_number_sequences so the sequence is atomic.
    try {
      let documentNumber: string;
      let documentStatus: "pending" | "failed" = "pending";
      try {
        const numRows = (await db.execute!(
          sql`SELECT generate_document_number('pick_list')`,
        )) as Array<{ generate_document_number: string }>;
        documentNumber = numRows[0]?.generate_document_number ?? "";
        if (!documentNumber) throw new Error("missing_document_number");
      } catch {
        // Keep a durable retry target when the sequence or document service is
        // unavailable. This row is never treated as a ready artifact.
        documentNumber = `PL-PENDING-${randomUUID()}`;
        documentStatus = "failed";
      }
      await db
        .insert(generatedDocuments)
        .values({
          documentType: "pick_list",
          documentNumber,
          templateVersion: "1.0",
          sourceType: "inventory_commitment",
          sourceId: commitmentId,
          snapshotHash: hashSnapshot({
            pickListId, commitmentId, lines: data.lines,
            expiryReview: { businessDate: manilaBusinessDate(expiryNow), lines: expiryLines,
              reason: expiryLines.length ? (data.expiryAcknowledgement as ExpiryAcknowledgementInput | undefined)?.reason.trim() ?? null : null },
          }),
          status: documentStatus,
          systemExecutor: "commitWithdrawal",
        });
    } catch {
      // Non-fatal — visual/print generation failing does not undo the stock reservation.
    }

    // Return authoritative pick-list reference (design.md §6 step 7)
    return { ok: true, pickListId } as const;
    });
  } catch (error) {
    console.error("Pick-list reservation failed", error);
    const message = error instanceof Error ? error.message : "";
    const approvalError = [
      "approval_unavailable",
      "approval_mismatch",
      "approval_stale",
      "approval_consumed",
      "approval_forbidden",
    ].find((code) => message.includes(code));
    const pricingError = ["no_rate_configured", "fx_rate_required", "price_invalid"]
      .find((code) => message.includes(code));
    const cartonError = ["carton_traceability_incomplete", "carton_traceability_conflict"]
      .find((code) => message.includes(code));
    return {
      ok: false,
      errors: [
        message === "provisional_item_code"
          ? "provisional_item_code"
          : message === "invalid_end_customer"
            ? "invalid_end_customer"
          : message.includes("stock_expiry_blocked") ? "material_expiry_blocked"
          : message.includes("expiry_generation_acknowledgement_required") || message.includes("expiry_acknowledgement") ? "expiry_acknowledgement_required"
          : ["material_expiry_blocked", "expiry_acknowledgement_required", "expiry_date_required", "expiry_date_invalid", "expiry_policy_unavailable"].includes(message)
            ? message : cartonError ?? pricingError ?? approvalError ?? "unable_to_reserve_stock",
      ],
    };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  if (rlsResult.value.ok) await emitLowStockAlerts();
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// WRR-style shared-QR dispatch counting
// ---------------------------------------------------------------------------

/**
 * Accepts one matching carton/item/lot QR for its committed dispatch line.
 * Stage 1 already reserved the exact digital carton rows, so a physical scan
 * moves those rows from reserved to selected; it never allocates new stock.
 */
export async function selectPickUnit(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rawBarcode: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  expectedPickListItemId?: string,
): Promise<SelectPickUnitResult> {
  const perm = await requirePermission(resolver, "dispatch.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };

  const network = await verifyFloorNetworkAccess();
  if (!network.allowed) return { ok: false, errors: ["network_restricted"] };

  const scannedValue = rawBarcode.trim();
  if (!scannedValue) return { ok: false, errors: ["invalid_qr"] };

  try {
    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const lineRows = (await db
        .select({
          id: pickListItems.id,
          itemCode: pickListItems.itemCode,
          itemBarcode: items.barcode,
          lotId: pickListItems.lotId,
          lotNumber: pickListItems.lotNumber,
          locationId: pickListItems.locationId,
          numberOfBoxes: pickListItems.numberOfBoxes,
          pickListStatus: pickLists.status,
        })
        .from(pickListItems)
        .leftJoin(items, eq(items.id, pickListItems.itemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .where(eq(pickLists.id, pickListId))) as AnyRecord[];

      if (lineRows.length === 0) return { ok: false as const, errors: ["line_not_found"] };
      if (lineRows[0].pickListStatus !== "picked") {
        return { ok: false as const, errors: ["invalid_status"] };
      }

      // Pallet mode uses one physical QR for the source handling unit. Stage 1
      // has already reserved exact digital cartons and attached them to lines;
      // this scan selects only those assigned rows carried by this HU. It may
      // complete several item/lot lines when a pallet is mixed.
      if (/^DSGC-(?:PLT|HU)-/.test(scannedValue)) {
        const [handlingUnit] = (await db
          .select({ id: pallets.id, status: pallets.status })
          .from(pallets)
          .where(eq(pallets.palletId, scannedValue))
          .limit(1)
          .for("update")) as AnyRecord[];
        if (!handlingUnit || handlingUnit.status !== "active") {
          return { ok: false as const, errors: ["wrong_handling_unit_qr"] };
        }
        const lineIds = lineRows.map((line) => String(line.id));
        const reserved = (await db
          .select({ id: inventoryUnits.id, cartonId: inventoryUnits.cartonId, locationId: inventoryUnits.locationId, pickListItemId: inventoryUnits.pickListItemId })
          .from(inventoryUnits)
          .where(and(
            eq(inventoryUnits.currentHandlingUnitRef, String(handlingUnit.id)),
            eq(inventoryUnits.status, "reserved"),
            inArray(inventoryUnits.pickListItemId, lineIds),
          ))
          .orderBy(asc(inventoryUnits.unitIndex), asc(inventoryUnits.id))
          .for("update")) as AnyRecord[];
        if (reserved.length === 0) return { ok: false as const, errors: ["handling_unit_has_no_open_allocation"] };

        for (const line of lineRows) {
          const allocatedHere = reserved.filter((unit) => unit.pickListItemId === line.id).length;
          if (allocatedHere === 0) continue;
          const alreadySelected = (await db
            .select({ id: inventoryUnits.id })
            .from(inventoryUnits)
            .where(and(
              eq(inventoryUnits.pickListItemId, line.id),
              eq(inventoryUnits.status, "selected"),
            ))) as AnyRecord[];
          if (alreadySelected.length + allocatedHere > Number(line.numberOfBoxes)) {
            return { ok: false as const, errors: ["handling_unit_allocation_conflict"] };
          }
        }
        await db.update(inventoryUnits)
          .set({ status: "selected", updatedAt: new Date() })
          .where(and(
            eq(inventoryUnits.currentHandlingUnitRef, String(handlingUnit.id)),
            eq(inventoryUnits.status, "reserved"),
            inArray(inventoryUnits.pickListItemId, lineIds),
          ));
        await db.insert(cartonStatusHistory).values(reserved.map((unit) => ({
          inventoryUnitId: unit.id as string,
          cartonId: unit.cartonId as string,
          previousStatus: "reserved",
          newStatus: "selected",
          locationId: unit.locationId as string,
          changedByUserId: perm.context.userId,
          reason: `Source handling unit ${scannedValue} confirmed for pick list ${pickListId}`,
        })));
        return {
          ok: true as const,
          selectedCount: reserved.length,
          requiredCount: reserved.length,
        };
      }

      // A storage split has no new handling-unit QR. The assigned location's
      // existing identifier is the physical source cue; only exact reserved
      // digital carton rows at that location are confirmed. Their immutable
      // pallet_ref remains untouched.
      const [sourceLocation] = (await db
        .select({ id: locations.id })
        .from(locations)
        .where(and(eq(locations.label, scannedValue), eq(locations.isActive, true)))
        .limit(1)
        .for("update")) as AnyRecord[];
      if (sourceLocation) {
        const lineIds = lineRows.map((line) => String(line.id));
        const reserved = (await db
          .select({ id: inventoryUnits.id, cartonId: inventoryUnits.cartonId, locationId: inventoryUnits.locationId, pickListItemId: inventoryUnits.pickListItemId })
          .from(inventoryUnits)
          .where(and(
            eq(inventoryUnits.locationId, String(sourceLocation.id)),
            eq(inventoryUnits.status, "reserved"),
            isNull(inventoryUnits.currentHandlingUnitRef),
            inArray(inventoryUnits.pickListItemId, lineIds),
          ))
          .orderBy(asc(inventoryUnits.unitIndex), asc(inventoryUnits.id))
          .for("update")) as AnyRecord[];
        if (reserved.length > 0) {
          for (const line of lineRows) {
            const allocatedHere = reserved.filter((unit) => unit.pickListItemId === line.id).length;
            if (allocatedHere === 0) continue;
            const alreadySelected = (await db
              .select({ id: inventoryUnits.id })
              .from(inventoryUnits)
              .where(and(
                eq(inventoryUnits.pickListItemId, line.id),
                eq(inventoryUnits.status, "selected"),
              ))) as AnyRecord[];
            if (alreadySelected.length + allocatedHere > Number(line.numberOfBoxes)) {
              return { ok: false as const, errors: ["location_allocation_conflict"] };
            }
          }
          await db.update(inventoryUnits)
            .set({ status: "selected", updatedAt: new Date() })
            .where(and(
              eq(inventoryUnits.locationId, String(sourceLocation.id)),
              eq(inventoryUnits.status, "reserved"),
              isNull(inventoryUnits.currentHandlingUnitRef),
              inArray(inventoryUnits.pickListItemId, lineIds),
            ));
          await db.insert(cartonStatusHistory).values(reserved.map((unit) => ({
            inventoryUnitId: unit.id as string,
            cartonId: unit.cartonId as string,
            previousStatus: "reserved",
            newStatus: "selected",
            locationId: unit.locationId as string,
            changedByUserId: perm.context.userId,
            reason: `Storage location ${scannedValue} confirmed for pick list ${pickListId}`,
          })));
          return { ok: true as const, selectedCount: reserved.length, requiredCount: reserved.length };
        }
      }

      // Migration-origin carton labels carry the durable inventory-unit ID.
      // Resolve and reserve that exact carton instead of falling back to the
      // shared lot/item QR behavior below.
      let inventoryUnitId: string | null = null;
      let inventoryUnitLineId: string | null = null;
      let preferredInventoryUnitRowId: string | null = null;
      try {
        const parsed = JSON.parse(scannedValue) as { type?: string; unit_id?: string };
        if (parsed.type === "inventory_unit" && typeof parsed.unit_id === "string") inventoryUnitId = parsed.unit_id;
      } catch {
        // Ordinary item/lot QR values are handled by the shared path.
      }
      if (inventoryUnitId) {
        const [unit] = (await db
          .select({ id: inventoryUnits.id, lotId: inventoryUnits.lotId, locationId: inventoryUnits.locationId, status: inventoryUnits.status, pickListItemId: inventoryUnits.pickListItemId })
          .from(inventoryUnits)
          .where(eq(inventoryUnits.unitId, inventoryUnitId))
          .limit(1)) as AnyRecord[];
        if (!unit) return { ok: false as const, errors: ["wrong_item_or_lot_qr"] };
        if (unit.status !== "reserved" || !unit.pickListItemId) return { ok: false as const, errors: ["box_already_selected"] };
        const line = lineRows.find((candidate) => candidate.id === unit.pickListItemId && candidate.lotId === unit.lotId && candidate.locationId === unit.locationId);
        if (!line) return { ok: false as const, errors: ["wrong_item_or_lot_qr"] };
        inventoryUnitLineId = line.id;
        preferredInventoryUnitRowId = unit.id;
      }

      // The scan determines the target line. One matching shared item/lot QR
      // verifies its full committed quantity. When an item appears on multiple
      // lines, scan the lot QR to target a specific lot; otherwise the first
      // incomplete matching line is selected.
      const matchingLines = lineRows.filter((candidate) => {
        if (inventoryUnitLineId) return candidate.id === inventoryUnitLineId;
        return (!expectedPickListItemId || candidate.id === expectedPickListItemId) && [
          candidate.itemBarcode,
          candidate.itemCode,
          candidate.lotId,
          candidate.lotNumber,
        ].some((value) => value === scannedValue);
      });
      if (matchingLines.length === 0) {
        return { ok: false as const, errors: ["wrong_item_or_lot_qr"] };
      }

      let line: AnyRecord | undefined;
      let selectedRows: AnyRecord[] = [];
      for (const candidate of matchingLines) {
        const candidateSelections = (await db
          .select({ id: inventoryUnits.id })
          .from(inventoryUnits)
          .where(and(
            eq(inventoryUnits.pickListItemId, candidate.id),
            eq(inventoryUnits.status, "selected"),
          ))) as AnyRecord[];
        if (candidateSelections.length < Number(candidate.numberOfBoxes)) {
          line = candidate;
          selectedRows = candidateSelections;
          break;
        }
      }
      if (!line) return { ok: false as const, errors: ["line_complete"] };
      const requiredCount = Number(line.numberOfBoxes);

      const neededCount = requiredCount - selectedRows.length;
      if (neededCount <= 0) return { ok: false as const, errors: ["line_complete"] };

      // Stage 1 assigned these exact internal carton rows to the line and
      // reserved them. Dispatch evidence can only select that reservation.
      const reservedUnitRows = (await db
        .select({
          id: inventoryUnits.id,
          cartonId: inventoryUnits.cartonId,
          lotId: inventoryUnits.lotId,
          locationId: inventoryUnits.locationId,
          status: inventoryUnits.status,
          pickListItemId: inventoryUnits.pickListItemId,
          unitIndex: inventoryUnits.unitIndex,
        })
        .from(inventoryUnits)
        .where(and(
          eq(inventoryUnits.pickListItemId, line.id),
          eq(inventoryUnits.status, "reserved"),
        ))
        .orderBy(asc(inventoryUnits.unitIndex), asc(inventoryUnits.id))
        .for("update")) as AnyRecord[];

      // A unique carton QR identifies its committed line too. Include that
      // scanned unit first, then assign the rest of the line's committed units
      // server-side so the user confirms a jackwrapped location line once.
      const unitRows = preferredInventoryUnitRowId
        ? [
            { id: preferredInventoryUnitRowId },
            ...reservedUnitRows.filter((unit) => unit.id !== preferredInventoryUnitRowId),
          ].slice(0, neededCount)
        : reservedUnitRows;

      const stillMissingCount = neededCount - unitRows.length;
      if (stillMissingCount > 0) {
        return { ok: false as const, errors: ["carton_traceability_conflict"] };
      }

      for (const unit of unitRows) {
        await db
          .update(inventoryUnits)
          .set({ status: "selected", pickListItemId: line.id, updatedAt: new Date() })
          .where(and(
            eq(inventoryUnits.id, unit.id),
            eq(inventoryUnits.status, "reserved"),
            eq(inventoryUnits.pickListItemId, line.id),
          ));
      }
      await db.insert(cartonStatusHistory).values(unitRows.map((unit) => ({
        inventoryUnitId: unit.id as string,
        cartonId: unit.cartonId as string,
        previousStatus: "reserved",
        newStatus: "selected",
        locationId: unit.locationId as string,
        changedByUserId: perm.context.userId,
        reason: `Pick list ${pickListId} item/lot scan confirmation`,
      })));

      return {
        ok: true as const,
        selectedCount: requiredCount,
        requiredCount,
      };
    });

    if (rlsResult.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return rlsResult.value;
  } catch (error) {
    console.error("Shared QR dispatch count failed", error);
    return { ok: false, errors: ["unable_to_select_box"] };
  }
}

/** Marks the non-scan physical staging step complete and advances to dispatch. */
export async function completeExactPick(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<MarkPickListPickedResult> {
  const perm = await requirePermission(resolver, "pick_list.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };

  const network = await verifyFloorNetworkAccess();
  if (!network.allowed) return { ok: false, errors: ["network_restricted"] };

  try {
    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const headerRows = (await db
        .select({ status: pickLists.status })
        .from(pickLists)
        .where(eq(pickLists.id, pickListId))
        .limit(1)) as AnyRecord[];
      if (headerRows.length === 0) return { ok: false as const, errors: ["not_found"] };
      if (headerRows[0].status !== "allocated") {
        return { ok: false as const, errors: ["invalid_status"] };
      }

      const lineRows = (await db
        .select({ id: pickListItems.id })
        .from(pickListItems)
        .where(eq(pickListItems.pickListId, pickListId))) as Array<{ id: string }>;
      if (lineRows.length === 0) return { ok: false as const, errors: ["no_pick_lines"] };

      const updated = (await db
        .update(pickLists)
        .set({ status: "picked", updatedAt: new Date() })
        .where(and(eq(pickLists.id, pickListId), eq(pickLists.status, "allocated")))
        .returning({ id: pickLists.id })) as AnyRecord[];
      if (updated.length !== 1) return { ok: false as const, errors: ["invalid_status"] };
      return { ok: true as const };
    });

    if (rlsResult.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return rlsResult.value;
  } catch (error) {
    console.error("Exact pick completion failed", error);
    return { ok: false, errors: ["unable_to_complete_pick"] };
  }
}

// ---------------------------------------------------------------------------
// markPickListPicked — Stage 1 floor completion marker
//
// Compatibility entry point for older callers. Browser-supplied line IDs do
// not establish physical identity; scans are recorded later at dispatch.
// ---------------------------------------------------------------------------

export async function markPickListPicked(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  _confirmedPickListItemIds: string[],
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<MarkPickListPickedResult> {
  return completeExactPick(resolver, pickListId, rlsDeps);
}

/** Issues a tote QR only after all assigned source cartons have been confirmed. */
export async function issueOutboundHandlingUnit(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<OutboundHandlingUnitResult> {
  const perm = await requirePermission(resolver, "dispatch.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, errors: ["network_restricted"] };

  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [pickList] = (await db.select({ id: pickLists.id, status: pickLists.status })
        .from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update")) as AnyRecord[];
      if (!pickList) return { ok: false as const, errors: ["not_found"] };
      if (pickList.status !== "picked") return { ok: false as const, errors: ["invalid_status"] };

      const existing = (await db.select({ palletId: pallets.palletId, eventData: palletEvents.eventData })
        .from(palletEvents).innerJoin(pallets, eq(pallets.id, palletEvents.palletId))
        .where(and(eq(palletEvents.eventType, "outbound_created"), eq(pallets.handlingUnitType, "tote"), sql`${palletEvents.eventData}->>'pickListId' = ${pickListId}`))) as AnyRecord[];
      const prior = existing[0];
      if (prior?.palletId) return { ok: true as const, code: String(prior.palletId), alreadyIssued: true };

      const lines = (await db.select({
        id: pickListItems.id,
        itemId: pickListItems.itemId,
        itemCode: pickListItems.itemCode,
        lotId: pickListItems.lotId,
        lotNumber: lots.lotNumber,
        numberOfBoxes: pickListItems.numberOfBoxes,
      }).from(pickListItems).innerJoin(lots, eq(lots.id, pickListItems.lotId))
        .where(eq(pickListItems.pickListId, pickListId))) as AnyRecord[];
      if (!lines.length) return { ok: false as const, errors: ["no_pick_lines"] };

      const lineIds = lines.map((line) => String(line.id));
      const selected = (await db.select({
        id: inventoryUnits.id,
        pickListItemId: inventoryUnits.pickListItemId,
        palletRef: inventoryUnits.palletRef,
        sourcePalletCode: pallets.palletId,
      }).from(inventoryUnits).leftJoin(pallets, eq(inventoryUnits.palletRef, pallets.id))
        .where(and(inArray(inventoryUnits.pickListItemId, lineIds), eq(inventoryUnits.status, "selected")))
        .for("update", { of: inventoryUnits })) as AnyRecord[];
      if (lines.some((line) => selected.filter((unit) => unit.pickListItemId === line.id).length !== Number(line.numberOfBoxes))) {
        return { ok: false as const, errors: ["scan_evidence_incomplete"] };
      }

      if (!db.execute) return { ok: false as const, errors: ["handling_unit_unavailable"] };
      const idRows = (await db.execute(sql`SELECT public.issue_handling_unit_id() AS handling_unit_id`)) as Array<{ handling_unit_id?: string }>;
      const code = idRows[0]?.handling_unit_id;
      if (!code) return { ok: false as const, errors: ["handling_unit_unavailable"] };
      const totalBoxes = lines.reduce((sum, line) => sum + Number(line.numberOfBoxes), 0);
      const [tote] = (await db.insert(pallets).values({
        palletId: code,
        handlingUnitType: "tote",
        cartonCount: totalBoxes,
        status: "active",
        locationId: null,
      }).returning({ id: pallets.id })) as Array<{ id: string }>;
      if (!tote?.id) return { ok: false as const, errors: ["handling_unit_unavailable"] };
      const sourcePalletIds = [...new Set(selected.map((unit) => unit.palletRef).filter((id): id is string => Boolean(id)))];
      const sourcePallets = [...new Map(selected.filter((unit) => unit.palletRef && unit.sourcePalletCode)
        .map((unit) => [unit.palletRef, { id: unit.palletRef, palletId: unit.sourcePalletCode }])).values()];
      await db.insert(palletEvents).values({
        palletId: tote.id,
        eventType: "outbound_created",
        eventData: {
          pickListId,
          cartonCount: totalBoxes,
          sourcePalletIds,
          sourcePallets,
          manifest: lines.map((line) => ({
            pickListItemId: line.id,
            itemId: line.itemId,
            itemCode: line.itemCode,
            lotId: line.lotId,
            lotNumber: line.lotNumber,
            cartons: Number(line.numberOfBoxes),
          })),
        },
        actorUserId: perm.context.userId,
      });
      return { ok: true as const, code };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Outbound handling unit issuance failed", error);
    return { ok: false, errors: ["handling_unit_unavailable"] };
  }
}

/** Confirms the newly issued tote QR and its pick-list manifest before dispatch. */
export async function verifyOutboundHandlingUnit(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rawCode: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<OutboundHandlingUnitResult> {
  const perm = await requirePermission(resolver, "dispatch.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, errors: ["network_restricted"] };
  const code = rawCode.trim();
  if (!code) return { ok: false, errors: ["invalid_qr"] };

  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [tote] = (await db.select({ id: pallets.id, status: pallets.status, handlingUnitType: pallets.handlingUnitType })
        .from(pallets).where(eq(pallets.palletId, code)).limit(1).for("update")) as AnyRecord[];
      if (!tote || tote.handlingUnitType !== "tote" || tote.status !== "active") {
        return { ok: false as const, errors: ["wrong_handling_unit_qr"] };
      }
      const events = (await db.select({ eventType: palletEvents.eventType, eventData: palletEvents.eventData })
        .from(palletEvents).where(eq(palletEvents.palletId, tote.id))) as AnyRecord[];
      const created = events.find((event) => event.eventType === "outbound_created" && event.eventData?.pickListId === pickListId);
      if (!created) return { ok: false as const, errors: ["wrong_pick_list_handling_unit"] };
      if (events.some((event) => event.eventType === "outbound_verified" && event.eventData?.pickListId === pickListId)) {
        return { ok: true as const, code, alreadyIssued: true };
      }
      const manifest = Array.isArray(created.eventData?.manifest) ? created.eventData.manifest as AnyRecord[] : [];
      const lines = (await db.select({
        id: pickListItems.id,
        itemId: pickListItems.itemId,
        itemCode: pickListItems.itemCode,
        lotId: pickListItems.lotId,
        lotNumber: lots.lotNumber,
        numberOfBoxes: pickListItems.numberOfBoxes,
      }).from(pickListItems).innerJoin(lots, eq(lots.id, pickListItems.lotId))
        .where(eq(pickListItems.pickListId, pickListId))) as AnyRecord[];
      const selected = (await db.select({ pickListItemId: inventoryUnits.pickListItemId })
        .from(inventoryUnits).where(and(
          inArray(inventoryUnits.pickListItemId, lines.map((line) => String(line.id))),
          eq(inventoryUnits.status, "selected"),
        ))) as AnyRecord[];
      const matches = lines.length === manifest.length && lines.every((line) => {
        const entry = manifest.find((candidate) => candidate.pickListItemId === line.id);
        const selectedCount = selected.filter((unit) => unit.pickListItemId === line.id).length;
        return entry?.itemId === line.itemId && entry?.itemCode === line.itemCode
          && entry?.lotId === line.lotId && entry?.lotNumber === line.lotNumber
          && Number(entry?.cartons) === Number(line.numberOfBoxes)
          && selectedCount === Number(line.numberOfBoxes);
      });
      if (!matches) return { ok: false as const, errors: ["handling_unit_manifest_mismatch"] };
      await db.insert(palletEvents).values({
        palletId: tote.id,
        eventType: "outbound_verified",
        eventData: { pickListId, palletId: code, verifiedManifest: manifest },
        actorUserId: perm.context.userId,
      });
      return { ok: true as const, code };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Outbound handling unit verification failed", error);
    return { ok: false, errors: ["handling_unit_manifest_mismatch"] };
  }
}

/**
 * Legacy mutation entry point retained for old form submissions.
 *
 * A committed pick-list snapshot and its reservation are intentionally
 * immutable. Corrections must be submitted as a new draft so the server can
 * recalculate FIFO/FEFO and reserve the replacement atomically. Keeping this
 * guard in the server action prevents stale bookmarks or forged requests from
 * changing reserved stock even though the edit UI is now read-only.
 */
export async function updateCommittedPickListLineItems(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  updates: UpdateCommittedPickListLine[],
  _rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<UpdateCommittedPickListResult> {
  const perm = await requirePermission(resolver, "pick_list.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!pickListId || updates.length === 0) {
    return { ok: false, errors: ["invalid_payload"] };
  }

  return { ok: false, errors: ["pick_list_replacement_required"] };
}

// ---------------------------------------------------------------------------
// dispatchPickList — Stage 2
//
// Verifies commitment, transitions pick_list to dispatched, updates commitment
// to executed, and inserts the immutable inventory_transactions pick row.
//
// Requires dispatch.execute capability.
// Returns { ok: false, errors: ['not_found'] } when the pick list is missing.
// Returns { ok: false, errors: ['already_dispatched'] } for idempotency guard.
// ---------------------------------------------------------------------------

export async function dispatchPickList(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  scannedPickListItemIds: string[],
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  expiryAcknowledgement?: unknown,
  requestedOutboundHandlingUnitCode?: string,
): Promise<DispatchPickListResult> {
  // Step 1: Authorization — dispatch.execute required (design.md §7).
  // 2026-08-08: was "withdrawal.execute" — see commitWithdrawal's note above.
  const perm = await requirePermission(resolver, "dispatch.execute");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }

  const network = await verifyFloorNetworkAccess();
  if (!network.allowed) return { ok: false, errors: ["network_restricted"] };

  const userId = perm.context.userId;

  // The whole withRlsTransaction call is wrapped so this function can
  // recognize the specific ConcurrentModificationError thrown by the
  // lot_location_balances CAS-guard update below (a lost race with a
  // concurrent dispatch of a different pick list) and translate it into a
  // named, recoverable result. withRlsTransaction itself has already rolled
  // the transaction back (its own guaranteed catch/rollback/rethrow) by the
  // time this catch runs — see that error class's own comment. Any other
  // thrown error (e.g. a genuine constraint violation) is not this
  // function's to interpret and is rethrown unchanged, preserving the
  // existing "mid-loop failure rejects the whole dispatchPickList call"
  // contract for every other failure mode.
  let rlsResult: RlsTransactionResult<DispatchPickListResult>;
  try {
    rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;

      // Step 2: Load pick list — verify it exists (design.md §7 dispatch disposition).
      // SELECT ... FOR UPDATE: without this, two genuinely concurrent
      // dispatchPickList calls for the SAME pick list can both read
      // status !== 'dispatched' before either commits, both pass the Step 3
      // idempotency guard below, and both proceed to write a second, duplicate
      // 'pick' inventory_transactions row — the atomic per-line balance guard
      // further down prevents stock from going negative, but does not prevent
      // that duplicate-ledger-row outcome on its own. The row lock serializes
      // this: the second call blocks until the first transaction's writes
      // (through Step 6's status transition to 'dispatched') commit or roll
      // back, then re-reads status = 'dispatched' and correctly hits the
      // idempotency guard instead of racing past it.
      const rows = (await db
        .select({
          id: pickLists.id,
          status: pickLists.status,
          customerPartyId: pickLists.customerPartyId,
          flowType: pickLists.flowType,
        })
        .from(pickLists)
        .where(eq(pickLists.id, pickListId))
        .limit(1)
        .for("update")) as AnyRecord[];

      if (rows.length === 0) {
        return { ok: false as const, errors: ["not_found"] };
      }

      const pickList = rows[0];

      // Step 3: Idempotency guard — duplicate/lost-response protection (R7.6)
      if (pickList.status === "dispatched") {
        return { ok: false as const, errors: ["already_dispatched"] };
      }
      // fix-it-felix (exact-box picking, spec 08 R3.3 2026-08-24): dispatch
      // may only proceed once the pick stage has been explicitly completed
      // (markPickListPicked / completeExactPick transitions status to
      // 'picked'), not merely "not yet dispatched" — this is what guarantees
      // the exact-box-count check below is checking a state that was
      // actually finalized, not a still-in-progress pick.
      if (pickList.status !== "picked") {
        return { ok: false as const, errors: ["pick_not_completed"] };
      }

      // Step 4a: Load pick_list_items — one row per requested line, iterated
      // below per design.md §7's per-line "for each affected row" framing.
      const committedItems = (await db
        .select({
          id: pickListItems.id,
          itemId: pickListItems.itemId,
          itemCode: pickListItems.itemCode,
          lotId: pickListItems.lotId,
          lotNumber: lots.lotNumber,
          locationId: pickListItems.locationId,
          qty: pickListItems.qty,
          numberOfBoxes: pickListItems.numberOfBoxes,
          expiryDate: lots.expiryDate,
          lotStatus: lots.status,
          expiryPolicy: items.expiryPolicy,
          expiryPolicyVersion: items.expiryPolicyVersion,
          isPerishable: items.isPerishable,
        })
        .from(pickListItems)
        .innerJoin(lots, eq(lots.id, pickListItems.lotId))
        .innerJoin(items, eq(items.id, pickListItems.itemId))
        .where(eq(pickListItems.pickListId, pickListId))) as AnyRecord[];

      const dispatchExpiryNow = new Date();
      const dispatchExpiryLines = expiryReleaseReview(committedItems.map((line) => ({
        itemId: line.itemId, lotId: line.lotId, locationId: line.locationId, qty: line.qty,
        expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy,
        expiryPolicyVersion: line.expiryPolicyVersion, lotStatus: line.lotStatus, isPerishable: line.isPerishable,
      })), dispatchExpiryNow);
      if (dispatchExpiryLines.length && !validateExpiryAcknowledgement(expiryAcknowledgement, dispatchExpiryLines, dispatchExpiryNow)) {
        return { ok: false as const, errors: ["expiry_acknowledgement_required"] };
      }

      // Step 4b: Load the parent inventory_commitments header for this pick
      // list (exactly one per pick list — see commitments.ts's unique
      // pick_list_id). expiresAt is loaded here for the reservation-state
      // recheck below.
      const commitmentRows = (await db
        .select({
          id: inventoryCommitments.id,
          status: inventoryCommitments.status,
          expiresAt: inventoryCommitments.expiresAt,
        })
        .from(inventoryCommitments)
        .where(eq(inventoryCommitments.pickListId, pickListId))
        .limit(1)) as AnyRecord[];

      const commitmentId = (commitmentRows[0] as { id?: string } | undefined)
        ?.id;

      // Invariant guard: commitWithdrawal (Stage 1) always creates exactly one
      // inventory_commitments row per pick_list before pick_list_items is
      // considered committable. If execution reaches this point — past the
      // not_found and already_dispatched guards above — a pick list with no
      // matching commitment row is a genuine data-integrity violation, not a
      // recoverable/optional case.
      if (!commitmentId) {
        return { ok: false as const, errors: ["commitment_not_found"] };
      }

      // A commitment is executable only while it is active. The pick-list
      // row lock above serializes this check with another dispatch/release,
      // so a stale page cannot execute a released or already-consumed
      // reservation.
      if (commitmentRows[0].status !== "active") {
        return { ok: false as const, errors: ["invalid_transition"] };
      }

      // Reservation-state recheck (design.md §7) — a commitment past its 24h
      // TTL is rejected here, in real time, rather than being allowed to
      // proceed to the physical dispatch writes below. This is the same
      // `expired` transition the nightly pg_cron sweep (expire_stale_commitments)
      // writes for commitments that are never attempted; this real-time path is
      // the primary enforcer, the sweep is the safety net (revision-log.md
      // "Pick-list expiry enforcement: Option C").
      const commitmentExpiresAt = commitmentRows[0].expiresAt as
        | Date
        | string
        | null;
      if (
        commitmentExpiresAt &&
        new Date(commitmentExpiresAt).getTime() <= Date.now()
      ) {
        // Release every reserved balance back to its pre-reservation state —
        // stock never left the shelf, only the reservation is undone.
        for (const line of committedItems) {
          const commitLineRows = (await db
            .select({
              id: inventoryCommitmentLines.id,
              balanceId: inventoryCommitmentLines.lotLocationBalanceId,
              qtyCommitted: inventoryCommitmentLines.qtyCommitted,
            })
            .from(inventoryCommitmentLines)
            .where(
              and(
                eq(inventoryCommitmentLines.commitmentId, commitmentId),
                eq(inventoryCommitmentLines.pickListItemId, line.id),
              ),
            )
            .limit(1)) as AnyRecord[];
          const commitLine = commitLineRows[0] as AnyRecord | undefined;
          if (!commitLine) continue;

          await db
            .update(lotLocationBalances)
            .set({
              qtyCommitted: sql`${lotLocationBalances.qtyCommitted} - ${commitLine.qtyCommitted}`,
              version: sql`${lotLocationBalances.version} + 1`,
              updatedAt: new Date(),
            })
            .where(and(
              eq(lotLocationBalances.id, commitLine.balanceId),
              sql`${lotLocationBalances.qtyCommitted} >= ${commitLine.qtyCommitted}`,
            ));

          await db
            .update(inventoryCommitmentLines)
            .set({ status: "expired", updatedAt: new Date() })
            .where(eq(inventoryCommitmentLines.id, commitLine.id));
        }

        await db
          .update(inventoryCommitments)
          .set({ status: "expired", releasedAt: new Date(), updatedAt: new Date() })
          .where(eq(inventoryCommitments.id, commitmentId));

        // No dispatch/pick transaction is written — the reservation is gone,
        // not executed.
        return { ok: false as const, errors: ["commitment_expired"] };
      }

      // A location may have been deactivated or reclassified after Stage 1.
      // Recheck every dispatch source before any dispatch writes so only
      // active storage locations can supply pickable stock.
      const sourceLocationIds = [...new Set(committedItems.map((line) => String(line.locationId)))].sort();
      for (const locationId of sourceLocationIds) {
        const locationRows = (await db
          .select({ isActive: locations.isActive, locationType: locations.locationType })
          .from(locations)
          .where(eq(locations.id, locationId))
          .limit(1)) as AnyRecord[];
        if (!locationRows[0]?.isActive || locationRows[0]?.locationType !== "storage") {
          return { ok: false as const, errors: ["location_unavailable"] };
        }
      }

      // Scan-evidence completeness (design.md §7, R7.2) — the caller must
      // have confirmed every committed line was physically scanned before
      // dispatch proceeds; a partial scan set is rejected outright rather
      // than dispatching only the confirmed lines.
      const scanned = new Set(scannedPickListItemIds);
      if (
        committedItems.some((line) => !scanned.has(line.id)) ||
        scanned.size !== committedItems.length
      ) {
        return { ok: false as const, errors: ["scan_evidence_incomplete"] };
      }

      // Exact-box-count completeness (fix-it-felix, spec 08 R3.3 2026-08-24):
      // scan evidence above confirms every LINE was addressed; this confirms
      // the RIGHT NUMBER of specific physical boxes (durable inventory_units
      // rows) was selected for each line during picking — a line with
      // numberOfBoxes = 3 must have exactly 3 'selected' inventory_units rows
      // pointing at its pick_list_item_id, no more, no fewer.
      const selectedUnitRows = (await db
        .select({
          id: inventoryUnits.id,
          cartonId: inventoryUnits.cartonId,
          locationId: inventoryUnits.locationId,
          pickListItemId: inventoryUnits.pickListItemId,
        })
        .from(inventoryUnits)
        .where(and(
          inArray(inventoryUnits.pickListItemId, committedItems.map((line) => line.id)),
          eq(inventoryUnits.status, "selected"),
        ))) as Array<{ id: string; cartonId: string; locationId: string; pickListItemId: string | null }>;
      const selectedCounts = new Map<string, number>();
      for (const row of selectedUnitRows) {
        if (row.pickListItemId) {
          selectedCounts.set(
            row.pickListItemId,
            (selectedCounts.get(row.pickListItemId) ?? 0) + 1,
          );
        }
      }
      if (
        committedItems.some(
          (line) => (selectedCounts.get(line.id) ?? 0) !== line.numberOfBoxes,
        )
      ) {
        return { ok: false as const, errors: ["scan_evidence_incomplete"] };
      }

      // An outbound tote QR must have been issued and scanned before dispatch.
      // Recheck its pick-list manifest in this transaction so a stale or
      // mismatched tote cannot commit the reserved cartons.
      let outboundHandlingUnitId: string | null = null;
      let outboundHandlingUnitCode: string | undefined;
      let outboundSourcePalletIds: string[] = [];
      const issuedOutboundEvents = (await db.select({ eventData: palletEvents.eventData })
        .from(palletEvents).where(and(
          eq(palletEvents.eventType, "outbound_created"),
          sql`${palletEvents.eventData}->>'pickListId' = ${pickListId}`,
        ))) as AnyRecord[];
      if (issuedOutboundEvents.some((event) => event.eventData?.pickListId === pickListId) && !requestedOutboundHandlingUnitCode) {
        return { ok: false as const, errors: ["outbound_handling_unit_not_verified"] };
      }
      if (requestedOutboundHandlingUnitCode) {
        const [outboundUnit] = (await db.select({ id: pallets.id, status: pallets.status, handlingUnitType: pallets.handlingUnitType })
          .from(pallets).where(eq(pallets.palletId, requestedOutboundHandlingUnitCode)).limit(1).for("update")) as AnyRecord[];
        if (!outboundUnit || outboundUnit.status !== "active" || outboundUnit.handlingUnitType !== "tote") {
          return { ok: false as const, errors: ["wrong_handling_unit_qr"] };
        }
        const toteEvents = (await db.select({ eventType: palletEvents.eventType, eventData: palletEvents.eventData })
          .from(palletEvents).where(eq(palletEvents.palletId, outboundUnit.id))) as AnyRecord[];
        const created = toteEvents.find((event) => event.eventType === "outbound_created" && event.eventData?.pickListId === pickListId);
        const verified = toteEvents.find((event) => event.eventType === "outbound_verified" && event.eventData?.pickListId === pickListId);
        if (!created || !verified) return { ok: false as const, errors: ["outbound_handling_unit_not_verified"] };
        const manifest = Array.isArray(created.eventData?.manifest) ? created.eventData.manifest as AnyRecord[] : [];
        const matchesManifest = committedItems.length === manifest.length && committedItems.every((line) => {
          const entry = manifest.find((candidate) => candidate.pickListItemId === line.id);
          return entry?.itemId === line.itemId && entry?.itemCode === line.itemCode
            && entry?.lotId === line.lotId && entry?.lotNumber === line.lotNumber
            && Number(entry?.cartons) === Number(line.numberOfBoxes);
        });
        if (!matchesManifest) return { ok: false as const, errors: ["handling_unit_manifest_mismatch"] };
        outboundHandlingUnitId = String(outboundUnit.id);
        outboundHandlingUnitCode = String(requestedOutboundHandlingUnitCode);
        const selectedUnits = (await db.select({
          id: inventoryUnits.id,
          palletRef: inventoryUnits.palletRef,
          pickListItemId: inventoryUnits.pickListItemId,
          sourcePalletCode: pallets.palletId,
        }).from(inventoryUnits).leftJoin(pallets, eq(inventoryUnits.palletRef, pallets.id)).where(and(
          inArray(inventoryUnits.pickListItemId, committedItems.map((line) => line.id)),
          eq(inventoryUnits.status, "selected"),
        )).for("update", { of: inventoryUnits })) as Array<{ id: string; palletRef: string | null; pickListItemId: string | null; sourcePalletCode: string | null }>;
        const totalBoxes = committedItems.reduce((sum, line) => sum + Number(line.numberOfBoxes), 0);
        if (selectedUnits.length !== totalBoxes) return { ok: false as const, errors: ["scan_evidence_incomplete"] };
        outboundSourcePalletIds = [...new Set(selectedUnits.map((unit) => unit.palletRef).filter((id): id is string => Boolean(id)))];
        const createdSourceIds = Array.isArray(created.eventData?.sourcePalletIds) ? created.eventData.sourcePalletIds as string[] : [];
        if (createdSourceIds.length !== outboundSourcePalletIds.length
          || !createdSourceIds.every((id) => outboundSourcePalletIds.includes(id))) {
          return { ok: false as const, errors: ["handling_unit_manifest_mismatch"] };
        }
      }

      await recordExpiryAcknowledgement(db, "dispatch", pickListId, userId, expiryAcknowledgement, dispatchExpiryLines, dispatchExpiryNow);

      const insertedTransactions: AnyRecord[] = [];

      // Steps 1-3, 5 (design.md §7): for each pick_list_items line, atomically
      // decrement the affected lot_location_balances row, transition its
      // inventory_commitment_line to 'executed', and insert one immutable
      // inventory_transactions 'pick' row carrying that line's own real data
      // (never a placeholder/aggregate row).
      for (let i = 0; i < committedItems.length; i++) {
        const line = committedItems[i];

        // Resolve the affected lot_location_balances row for this line.
        const balanceRows = (await db
          .select({
            id: lotLocationBalances.id,
            qtyRemaining: lotLocationBalances.qtyRemaining,
            qtyCommitted: lotLocationBalances.qtyCommitted,
          })
          .from(lotLocationBalances)
          .where(
            and(
              eq(lotLocationBalances.lotId, line.lotId),
              eq(lotLocationBalances.locationId, line.locationId),
            ),
          )
          .limit(1)) as AnyRecord[];
        const balance = balanceRows[0] as AnyRecord;

        // Resolve the matching inventory_commitment_line for this pick_list_item.
        // commitmentId is guaranteed resolved here — see the invariant guard above.
        const commitLineRows = (await db
          .select({ id: inventoryCommitmentLines.id })
          .from(inventoryCommitmentLines)
          .where(
            and(
              eq(inventoryCommitmentLines.commitmentId, commitmentId),
              eq(inventoryCommitmentLines.pickListItemId, line.id),
            ),
          )
          .limit(1)) as AnyRecord[];
        const commitLine = commitLineRows[0] as AnyRecord;

        // Step 1: decrement qty_remaining by the executed quantity.
        // Step 2: decrement qty_committed by the same quantity (releases the
        // reservation) — both on the same lot_location_balances row, in the
        // same atomic transaction as every other line's work.
        //
        // Optimistic-concurrency guard: the WHERE clause re-asserts the exact
        // qty_remaining/qty_committed values just read, so if another
        // transaction already changed this row in between (a concurrent
        // dispatch of a DIFFERENT pick list drawing the same lot/location —
        // not serialized by the pick_lists row lock above, which only
        // protects against two dispatches of the SAME pick list), Postgres's
        // row-level locking makes this UPDATE block until that transaction
        // commits, then re-evaluate this WHERE clause against the
        // now-committed row — which no longer matches, so this UPDATE safely
        // affects zero rows instead of silently overwriting the other
        // transaction's decrement (a lost update).
        //
        // An UPDATE with no `.returning()` chained resolves (real postgres-js
        // driver) to an array-like carrying the driver's own `.count` of
        // affected rows. Zero rows affected without a thrown error is a lost
        // race, not a genuine success — thrown here so the whole transaction
        // rolls back via withRlsTransaction's guaranteed catch, translated by
        // this function's own try/catch (below) into a named
        // { ok: false, errors: ["concurrent_modification"] } result.
        const balanceUpdateResult = await db
          .update(lotLocationBalances)
          .set({
            qtyRemaining: balance.qtyRemaining - line.qty,
            qtyCommitted: balance.qtyCommitted - line.qty,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(lotLocationBalances.id, balance.id),
              eq(lotLocationBalances.qtyRemaining, balance.qtyRemaining),
              eq(lotLocationBalances.qtyCommitted, balance.qtyCommitted),
            ),
          );

        const balanceUpdateAffectedCount = (
          balanceUpdateResult as { count?: number } | undefined
        )?.count;

        if (balanceUpdateAffectedCount === 0) {
          throw new ConcurrentModificationError(
            `lot_location_balances CAS guard matched zero rows for balance id ` +
              `${balance.id} (lost race with a concurrent dispatch of a ` +
              `different pick list touching the same balance row)`,
          );
        }

        // Step 3: transition the inventory_commitment_line to 'executed' and
        // set qty_executed to the executed quantity.
        await db
          .update(inventoryCommitmentLines)
          .set({
            status: "executed",
            qtyExecuted: line.qty,
            updatedAt: new Date(),
          })
          .where(eq(inventoryCommitmentLines.id, commitLine.id));

        // fix-it-felix (exact-box picking): the specific physical boxes
        // selected for this line during picking are now physically leaving
        // the warehouse — transition their durable inventory_units rows from
        // 'selected' to 'dispatched', closing out the per-box lifecycle this
        // same transaction's exact-box-count check above required.
        await db
          .update(inventoryUnits)
          .set({
            status: "dispatched",
            ...(outboundHandlingUnitId ? { currentHandlingUnitRef: outboundHandlingUnitId } : {}),
            updatedAt: new Date(),
          })
          .where(and(
            eq(inventoryUnits.pickListItemId, line.id),
            eq(inventoryUnits.status, "selected"),
          ));
        const dispatchedLineUnits = selectedUnitRows.filter((unit) => unit.pickListItemId === line.id);
        await db.insert(cartonStatusHistory).values(dispatchedLineUnits.map((unit) => ({
          inventoryUnitId: unit.id,
          cartonId: unit.cartonId,
          previousStatus: "selected",
          newStatus: "dispatched",
          locationId: unit.locationId,
          changedByUserId: userId,
          reason: `Pick list ${pickListId} dispatched`,
        })));

        // Step 5: insert the immutable inventory_transactions pick row for
        // this line. pick_list_id is the symmetric link to the customer party
        // per design.md §7.
        const transactionNumber = `TXN-${Date.now()}-${i}`;
        const [insertedTransaction] = (await db
          .insert(inventoryTransactions)
          .values({
            transactionNumber,
            lotId: line.lotId,
            itemId: line.itemId,
            movementType: "pick",
            fromLocationId: line.locationId,
            qty: line.qty,
            flowType: pickList.flowType,
            pickListId,
            performedByUserId: userId,
          })
          .returning()) as AnyRecord[];

        insertedTransactions.push(insertedTransaction);
      }

      // Retire only handling units whose remaining digital carton rows have
      // all left on this dispatch. A partial pick leaves the physical source
      // pallet active with its unpicked cartons and original QR.
      const dispatchedHandlingUnits = (await db
        .select({ id: inventoryUnits.currentHandlingUnitRef })
        .from(inventoryUnits)
        .where(and(
          inArray(inventoryUnits.pickListItemId, committedItems.map((line) => line.id)),
          eq(inventoryUnits.status, "dispatched"),
          sql`${inventoryUnits.currentHandlingUnitRef} IS NOT NULL`,
        ))) as Array<{ id: string | null }>;
      const handledUnitIds = [...new Set(dispatchedHandlingUnits.map((unit) => unit.id).filter((id): id is string => Boolean(id)))];
      for (const handlingUnitId of handledUnitIds) {
        if (handlingUnitId === outboundHandlingUnitId) continue;
        const remainingUnits = (await db
          .select({ id: inventoryUnits.id })
          .from(inventoryUnits)
          .where(and(
            eq(inventoryUnits.currentHandlingUnitRef, handlingUnitId),
            inArray(inventoryUnits.status, ["available", "reserved", "selected", "quarantined"]),
          ))) as AnyRecord[];
        if (remainingUnits.length > 0) continue;
        const retired = (await db.update(pallets)
          .set({ status: "consumed", updatedAt: new Date() })
          .where(and(eq(pallets.id, handlingUnitId), eq(pallets.status, "active")))
          .returning({ id: pallets.id })) as AnyRecord[];
        if (retired.length) {
          await db.insert(palletEvents).values({
            palletId: handlingUnitId,
            eventType: "released",
            eventData: { status: "consumed", pickListId, reason: "all cartons dispatched" },
            actorUserId: userId,
          });
        }
      }

      if (outboundHandlingUnitId && outboundHandlingUnitCode) {
        for (const sourcePalletId of outboundSourcePalletIds) {
          const remainingOriginalUnits = (await db.select({ id: inventoryUnits.id })
            .from(inventoryUnits)
            .where(and(
              eq(inventoryUnits.palletRef, sourcePalletId),
              inArray(inventoryUnits.status, ["available", "reserved", "selected", "quarantined"]),
            ))) as AnyRecord[];
          if (remainingOriginalUnits.length > 0) continue;
          const retiredSource = (await db.update(pallets)
            .set({ status: "consumed", updatedAt: new Date() })
            .where(and(eq(pallets.id, sourcePalletId), eq(pallets.status, "active")))
            .returning({ id: pallets.id })) as AnyRecord[];
          if (retiredSource.length) {
            await db.insert(palletEvents).values({
              palletId: sourcePalletId,
              eventType: "released",
              eventData: { status: "consumed", pickListId, reason: "all cartons transferred to outbound handling unit and dispatched" },
              actorUserId: userId,
            });
          }
        }
        await db.update(pallets)
          .set({ status: "consumed", updatedAt: new Date() })
          .where(eq(pallets.id, outboundHandlingUnitId));
        await db.insert(palletEvents).values({
          palletId: outboundHandlingUnitId,
          eventType: "outbound_dispatched",
          eventData: { pickListId, palletId: outboundHandlingUnitCode, cartonCount: committedItems.reduce((sum, line) => sum + Number(line.numberOfBoxes), 0) },
          actorUserId: userId,
        });
      }

      // Step 4: transition the inventory_commitments header to 'executed' and
      // stamp completed_at, once every line above has been executed.
      await db
        .update(inventoryCommitments)
        .set({
          status: "executed",
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(inventoryCommitments.id, commitmentId));

      // Step 6: transition the pick_list to 'dispatched' (design.md §7 step 6).
      // This intentionally happens only after every line above has succeeded —
      // a mid-loop failure above must never leave a partially-dispatched
      // pick_list status; the guaranteed rollback in withRlsTransaction is what
      // makes the whole per-line loop atomic.
      await db
        .update(pickLists)
        .set({ status: "dispatched", updatedAt: new Date() })
        .where(eq(pickLists.id, pickListId));

      // Step 7: Document generation trigger — spec 10 (design.md §7 step 7).
      // Intentionally outside the dispatch transaction; failure must not roll back
      // the stock movement. sourceType/sourceId use inventory_transactions.id
      // (the dispatched pick movement), per 10/design.md's resolved source
      // reference contract for the acknowledgement receipt — the last line's
      // transaction stands in for the whole dispatch event; the full set of
      // transaction ids is still captured in the snapshot hash below for audit.
      try {
        if (!commitmentId) throw new Error("missing_dispatch_commitment");
        let documentNumber: string;
        let documentStatus: "pending" | "failed" = "pending";
        try {
          const numRows = (await db.execute!(
            sql`SELECT generate_document_number('acknowledgement_receipt')`,
          )) as Array<{ generate_document_number: string }>;
          documentNumber = numRows[0]?.generate_document_number ?? "";
          if (!documentNumber) throw new Error("missing_document_number");
        } catch {
          // Keep a durable retry target when the document-number sequence is
          // unavailable. This row is never treated as a ready artifact.
          documentNumber = `AR-PENDING-${randomUUID()}`;
          documentStatus = "failed";
        }
        await db
          .insert(generatedDocuments)
          .values({
            documentType: "acknowledgement_receipt",
            documentNumber,
            templateVersion: "1.0",
            sourceType: "inventory_commitment",
            sourceId: commitmentId,
            snapshotHash: hashSnapshot({
              pickListId,
              commitmentId,
              transactionIds: insertedTransactions.map(
                (t) => (t as { id: string }).id,
              ),
              expiryReview: { businessDate: manilaBusinessDate(dispatchExpiryNow), lines: dispatchExpiryLines,
                reason: dispatchExpiryLines.length ? (expiryAcknowledgement as ExpiryAcknowledgementInput).reason.trim() : null },
            }),
            status: documentStatus,
            systemExecutor: "dispatchPickList",
          });
      } catch {
        // Non-fatal — document generation failure does not roll back the stock movement.
      }

      return { ok: true as const, ...(outboundHandlingUnitCode ? { outboundHandlingUnitCode } : {}) };
    });
  } catch (error) {
    if (error instanceof ConcurrentModificationError) {
      return { ok: false, errors: ["concurrent_modification"] };
    }
    console.error("Pick-list dispatch failed", error);
    if (error instanceof Error && error.message.includes("expiry")) {
      if (error.message.includes("review_changed") || error.message.includes("stale")) return { ok: false, errors: ["expiry_review_stale"] };
      if (error.message.includes("acknowledgement")) return { ok: false, errors: ["expiry_acknowledgement_required"] };
      if (error.message.includes("stock_expiry_blocked") || error.message.includes("material_expiry_blocked")) return { ok: false, errors: ["material_expiry_blocked"] };
      if (["expiry_date_required", "expiry_date_invalid", "expiry_policy_unavailable"].includes(error.message)) return { ok: false, errors: [error.message] };
    }
    return { ok: false, errors: ["dispatch_stock_conflict"] };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  if (rlsResult.value.ok) await emitLowStockAlerts();
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// listOutgoingLedger — read-only action wrapper
//
// Requires pick_list.read capability.
// Delegates data fetching to the query layer.
// ---------------------------------------------------------------------------

/** Expiry-only cancellation; database command serializes the complete reservation release. */
export async function releaseExpiryBlockedPickList(
  resolver: RequestAuthorizationResolver, pickListId: string, reason: string, physicallyReturned: boolean,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<DispatchPickListResult> {
  const permission = await requirePermission(resolver, "pick_list.generate");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!reason.trim() || reason.trim().length > 1000) return { ok: false, errors: ["expiry_recovery_reason_required"] };
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      await db.execute!(sql`select public.release_expiry_blocked_pick_list(${pickListId}::uuid, ${reason.trim()}, ${physicallyReturned})`);
      return { ok: true as const };
    });
    return result.kind === "unauthenticated" ? { ok: false, errors: ["forbidden"] } : result.value;
  } catch {
    return { ok: false, errors: ["expiry_recovery_failed"] };
  }
}

export async function listOutgoingLedger(
  resolver: RequestAuthorizationResolver,
  opts: { limit: number; offset: number; deliveryReceiptStatus?: "missing" | "uploaded" },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ListOutgoingLedgerResult> {
  // Authorization — pick_list.read required (R9.1, R10.1).
  // 2026-08-08: was "withdrawal.view" — see commitWithdrawal's note above.
  const perm = await requirePermission(resolver, "pick_list.read");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    // Delegate to query layer
    const { rows, total } = await queryListOutgoingLedger(db, opts);
    return { rows, total };
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  return rlsResult.value;
}

export async function reportLocationShortage(
  resolver: RequestAuthorizationResolver,
  opts: {
    pickListId: string;
    pickListItemId: string;
    actualFoundQty: number;
    notes?: string;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: boolean; error?: string }> {
  const perm = await requirePermission(resolver, "pick_list.execute");
  if (perm.kind !== "authorized") {
    return { ok: false, error: "forbidden" };
  }

  try {
    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      // A fully missing line needs a dedicated release/reallocation command;
      // leaving a zero-quantity commitment line would violate the database's
      // positive-commitment invariant. Keep this command for partial,
      // physically found shortages only.
      if (!Number.isFinite(opts.actualFoundQty) || !Number.isInteger(opts.actualFoundQty) || opts.actualFoundQty < 1) {
        return { ok: false, error: "invalid_shortage_quantity" };
      }
      if (!opts.pickListId || !opts.pickListItemId) {
        return { ok: false, error: "invalid_parent_reference" };
      }

      const [pickList] = await db
        .select({ id: pickLists.id, status: pickLists.status })
        .from(pickLists)
        .where(eq(pickLists.id, opts.pickListId))
        .limit(1);
      if (!pickList) return { ok: false, error: "not_found" };
      if (pickList.status === "dispatched") return { ok: false, error: "invalid_transition" };

      const [item] = await db
        .select()
        .from(pickListItems)
        .where(and(eq(pickListItems.id, opts.pickListItemId), eq(pickListItems.pickListId, opts.pickListId)))
        .limit(1);

      if (!item) {
        return { ok: false, error: "not_found" };
      }
      if (opts.actualFoundQty > Number(item.qty)) {
        return { ok: false, error: "shortage_quantity_exceeds_requested" };
      }

      const selectedUnits = (await db
        .select({ id: inventoryUnits.id })
        .from(inventoryUnits)
        .where(and(
          eq(inventoryUnits.pickListItemId, opts.pickListItemId),
          eq(inventoryUnits.status, "selected"),
        ))) as AnyRecord[];
      if (selectedUnits.length > 0) {
        return { ok: false, error: "shortage_after_selection" };
      }

      const commitmentLines = (await db
        .select({
          id: inventoryCommitmentLines.id,
          commitmentId: inventoryCommitmentLines.commitmentId,
          balanceId: inventoryCommitmentLines.lotLocationBalanceId,
          qtyCommitted: inventoryCommitmentLines.qtyCommitted,
        })
        .from(inventoryCommitmentLines)
        .where(eq(inventoryCommitmentLines.pickListItemId, opts.pickListItemId))
        .limit(1)) as AnyRecord[];
      const commitmentLine = commitmentLines[0];
      if (!commitmentLine) return { ok: false, error: "commitment_not_found" };

      const previousQty = Number(item.qty);
      const committedQty = Number(commitmentLine.qtyCommitted);
      if (committedQty !== previousQty) {
        return { ok: false, error: "stale_record" };
      }
      const releasedQty = previousQty - opts.actualFoundQty;
      if (releasedQty > 0) {
        const released = await db
          .update(lotLocationBalances)
          .set({
            qtyCommitted: sql`${lotLocationBalances.qtyCommitted} - ${releasedQty}`,
            version: sql`${lotLocationBalances.version} + 1`,
            updatedAt: new Date(),
          })
          .where(and(
            eq(lotLocationBalances.id, commitmentLine.balanceId),
            sql`${lotLocationBalances.qtyCommitted} >= ${releasedQty}`,
          ))
          .returning({ id: lotLocationBalances.id });
        if (released.length !== 1) return { ok: false, error: "stale_record" };
      }

      const updatedItem = await db
        .update(pickListItems)
        .set({
          qty: opts.actualFoundQty,
          numberOfBoxes: Math.ceil(opts.actualFoundQty / Math.max(item.spq ?? 1, 1)),
        })
        .where(and(
          eq(pickListItems.id, opts.pickListItemId),
          eq(pickListItems.qty, previousQty),
        ))
        .returning({ id: pickListItems.id });
      if (updatedItem.length !== 1) return { ok: false, error: "stale_record" };

      const updatedCommitment = await db
        .update(inventoryCommitmentLines)
        .set({
          qtyCommitted: opts.actualFoundQty,
          status: opts.actualFoundQty === 0 ? "released" : "active",
          updatedAt: new Date(),
        })
        .where(and(
          eq(inventoryCommitmentLines.id, commitmentLine.id),
          eq(inventoryCommitmentLines.qtyCommitted, committedQty),
        ))
        .returning({ id: inventoryCommitmentLines.id });
      if (updatedCommitment.length !== 1) return { ok: false, error: "stale_record" };

      await db.insert(auditLog).values({
        actorUserId: perm.context.userId,
        actorRole: perm.context.activeRoleKeys[0] ?? "unknown",
        action: "pick_list_shortage_reported",
        auditModule: "floor_stock",
        auditSeverity: "warning",
        entityType: "pick_list_item",
        entityId: opts.pickListItemId,
        beforeData: { qty: previousQty, qtyCommitted: committedQty },
        afterData: {
          qty: opts.actualFoundQty,
          qtyCommitted: opts.actualFoundQty,
          notes: opts.notes?.trim() || null,
        },
        correlationId: randomUUID(),
      });

      return { ok: true };
    });

    if (rlsResult.kind === "unauthenticated") {
      return { ok: false, error: "forbidden" };
    }
    return rlsResult.value;
  } catch (err) {
    console.error("Failed to report location shortage:", err);
    return { ok: false, error: "Failed to report location shortage" };
  }
}

