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

import { and, asc, eq, inArray, sql } from "drizzle-orm";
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
import { notifyPendingApproval } from "@/lib/notifications/approval-pending";
import { expireWorkflowAudienceNotice, notifyGlobalCapabilityAudience } from "@/lib/notifications/capability-audience";
import { pallets } from "@/lib/db/schema/pallets";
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
import { palletContents, palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { palletPickAllocations, outboundPalletManifests, outboundPalletManifestLines, outboundPalletManifestSources, outboundPalletObservations, outboundPalletDiscrepancies } from "@/lib/db/schema/pallet-pick-canonical";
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
import { defaultWithdrawalPackPolicy } from "@/lib/withdrawal/spq-policy";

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
  | { ok: true }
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
          customerItemCode: items.customerItemCode,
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
      if (!item) throw new Error("no_available_stock");
      if (stockOrganizationId(item) !== data.partyId) {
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
          customer_item_code: selected.customerItemCode,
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
    try {
      await notifyPendingApproval({
        id: result.value.id,
        requestNumber: result.value.requestNumber,
        requesterUserId: permission.context.userId,
        partyId: data.partyId,
        flowType: data.flowType,
      });
    } catch (notificationError) {
      console.error("[notifications] pending approval fan-out failed", notificationError);
    }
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

    // Serialize retries of a reviewed draft. Its UUID identifies the pick list,
    // and the commitment number binds the actor and exact reviewed payload.
    const requestId = data.generationRequestId;
    const commitmentNumber = requestId
      ? `CMT-${hashSnapshot({ userId, data }).slice(0, 40)}`
      : `CMT-${Date.now()}-${randomUUID().slice(0, 8)}`;
    if (requestId) {
      await db.execute!(sql`SELECT pg_advisory_xact_lock(hashtextextended(${requestId}::text, 0))`);
      const [prior] = await db.select({ number: inventoryCommitments.commitmentNumber })
        .from(inventoryCommitments).where(eq(inventoryCommitments.pickListId, requestId)).limit(1);
      if (prior) {
        if (prior.number !== commitmentNumber) throw new Error("reservation_request_conflict");
        return { ok: true, pickListId: requestId, replayed: true } as const;
      }
    }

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
    const overridePickListId = data.approvalRequestId ? (requestId ?? randomUUID()) : null;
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
      if (!item) throw new Error("no_available_stock");
      if (stockOrganizationId(item) !== data.partyId) {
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
      if (!allocation.ok) throw new Error("insufficient_stock");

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
        ...((requestId || overridePickListId) ? { id: requestId ?? overridePickListId! } : {}),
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
        commitmentNumber,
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
          numberOfBoxes: Math.floor(line.qty / positiveInteger(line.spq)),
          looseUnitQuantity: line.qty % positiveInteger(line.spq),
          packPolicySnapshot: defaultWithdrawalPackPolicy(data.flowType),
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

      const spq = positiveInteger(line.spq);
      const cartonsRequired = line.qty / spq;
      if (!Number.isInteger(cartonsRequired) || cartonsRequired <= 0) throw new Error("invalid_pick_quantity");
      const sources = (await db.select({
        palletUuid: pallets.id, palletId: pallets.palletId, createdAt: pallets.createdAt,
        contentId: palletContents.id, contentCartons: palletContents.cartonCount,
        contentQty: palletContents.remainingQuantity, contentCartonsRemaining: palletContents.remainingCartonCount, spqSnapshot: palletContents.spqSnapshot,
      }).from(palletContents).innerJoin(pallets, eq(pallets.id, palletContents.palletId))
        .where(and(eq(palletContents.itemId, line.itemId), eq(palletContents.lotId, line.lotId),
          eq(pallets.locationId, line.locationId), eq(pallets.status, "active")))
        .orderBy(asc(pallets.createdAt), asc(pallets.palletId)).for("update", { of: palletContents })) as AnyRecord[];
      let cartonsLeft = cartonsRequired;
      for (const source of sources) {
        if (cartonsLeft <= 0) break;
        const activeRows = (await db.select({ cartonsReserved: palletPickAllocations.cartonsReserved, cartonsPicked: palletPickAllocations.cartonsPicked })
          .from(palletPickAllocations).where(and(eq(palletPickAllocations.sourcePalletId, source.palletUuid),
            eq(palletPickAllocations.palletContentId, source.contentId),
            inArray(palletPickAllocations.status, ["reserved", "picked", "short"])))) as AnyRecord[];
        const reservedCartons = activeRows.reduce((sum, row) => sum + Math.max(0, Number(row.cartonsReserved) - Number(row.cartonsPicked)), 0);
        const availableCartons = Math.max(0, Number(source.contentCartonsRemaining) - reservedCartons);
        const assign = Math.min(cartonsLeft, availableCartons);
        if (assign <= 0) continue;
        if (Number(source.spqSnapshot) !== spq) throw new Error("pallet_spq_mismatch");
        await db.insert(palletPickAllocations).values({
          pickListItemId, itemId: line.itemId, lotId: line.lotId, sourceLocationId: line.locationId,
          sourcePalletId: source.palletUuid, palletContentId: source.contentId,
          itemCodeSnapshot: line.itemCode, lotNumberSnapshot: line.lotNumber,
          sourcePalletIdSnapshot: source.palletId, locationLabelSnapshot: line.locationLabel,
          quantityReserved: assign * spq, cartonsReserved: assign, spqSnapshot: spq,
          reservedByUserId: userId,
        });
        cartonsLeft -= assign;
      }
      if (cartonsLeft > 0) throw new Error("pallet_traceability_incomplete");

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
    const palletError = ["pallet_traceability_incomplete", "pallet_traceability_conflict", "pallet_spq_mismatch"]
      .find((code) => message.includes(code));
    const cartonError = ["carton_traceability_incomplete", "carton_traceability_conflict"]
      .find((code) => message.includes(code));
    return {
      ok: false,
      errors: [
        message === "provisional_item_code"
          ? "provisional_item_code"
          : message === "no_available_stock"
            ? "no_available_stock"
          : message === "insufficient_stock"
            ? "insufficient_stock"
          : ["invalid_pick_quantity", "quantity_must_match_spq"].includes(message)
            ? message
          : message === "invalid_end_customer"
            ? "invalid_end_customer"
          : message.includes("stock_expiry_blocked") ? "material_expiry_blocked"
          : message.includes("expiry_generation_acknowledgement_required") || message.includes("expiry_acknowledgement") ? "expiry_acknowledgement_required"
          : ["reservation_request_conflict", "material_expiry_blocked", "expiry_acknowledgement_required", "expiry_date_required", "expiry_date_invalid", "expiry_policy_unavailable"].includes(message)
            ? message : palletError ?? cartonError ?? pricingError ?? approvalError ?? "unable_to_reserve_stock",
      ],
    };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  if ("replayed" in rlsResult.value) return { ok: true, pickListId: rlsResult.value.pickListId };
  if (rlsResult.value.ok) {
    try {
      await notifyGlobalCapabilityAudience({
        capability: { resource: "pick_list", action: "execute" },
        category: "pick_pending",
        title: "Pick work available",
        body: "A pick list is ready. Open Master Inventory to review current work.",
        sourceType: "inventory",
        sourceId: rlsResult.value.pickListId,
        flowType: data.flowType,
        excludeUserId: perm.context.userId,
      });
    } catch (notificationError) {
      console.error("[notifications] pick audience fan-out failed", notificationError);
    }
    // The reservation is already committed at this point. Low-stock
    // notifications are a secondary side effect and must not turn a confirmed
    // Pick List into a reported failure (which would invite a duplicate retry).
    try {
      await emitLowStockAlerts();
    } catch (notificationError) {
      console.error("[notifications] low-stock alert fan-out failed after pick-list generation", notificationError);
    }
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// WRR-style shared-QR dispatch counting
// ---------------------------------------------------------------------------

/** Legacy barcode entry point: physical carton/item/lot scans are retired. */
export async function selectPickUnit(
  resolver: RequestAuthorizationResolver,
  _pickListId: string,
  _rawBarcode: string,
  _rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  _expectedPickListItemId?: string,
): Promise<SelectPickUnitResult> {
  const perm = await requirePermission(resolver, "dispatch.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  return { ok: false, errors: ["pallet_scan_required"] };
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
        .select({ status: pickLists.status, flowType: pickLists.flowType, pausedAt: pickLists.pausedAt })
        .from(pickLists)
        .where(eq(pickLists.id, pickListId))
        .limit(1)
        .for("update")) as AnyRecord[];
      if (headerRows.length === 0) return { ok: false as const, errors: ["not_found"] };
      if (headerRows[0].status !== "allocated") {
        return { ok: false as const, errors: ["invalid_status"] };
      }
      if (headerRows[0].pausedAt) return { ok: false as const, errors: ["pick_list_paused"] };

      const lineRows = (await db
        .select({ id: pickListItems.id, qty: pickListItems.qty })
        .from(pickListItems)
        .where(eq(pickListItems.pickListId, pickListId))) as Array<{ id: string; qty: number }>;
      if (lineRows.length === 0) return { ok: false as const, errors: ["no_pick_lines"] };

      const allocations = (await db.select({ pickListItemId: palletPickAllocations.pickListItemId, status: palletPickAllocations.status, reserved: palletPickAllocations.quantityReserved, picked: palletPickAllocations.quantityPicked })
        .from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .where(eq(pickListItems.pickListId, pickListId))) as Array<{ pickListItemId: string; status: string; reserved: number; picked: number }>;
      if (!allocations.length || allocations.some((allocation) => allocation.status !== "picked" || Number(allocation.picked) !== Number(allocation.reserved))) {
        return { ok: false as const, errors: ["pallet_pick_incomplete"] };
      }
      const pickedByLine = new Map<string, number>();
      for (const allocation of allocations) pickedByLine.set(allocation.pickListItemId, (pickedByLine.get(allocation.pickListItemId) ?? 0) + Number(allocation.picked));
      if (lineRows.some((line) => Number(pickedByLine.get(line.id) ?? 0) !== Number(line.qty))) {
        return { ok: false as const, errors: ["pallet_demand_mismatch"] };
      }

      const updated = (await db
        .update(pickLists)
        .set({ status: "picked", updatedAt: new Date() })
        .where(and(eq(pickLists.id, pickListId), eq(pickLists.status, "allocated")))
        .returning({ id: pickLists.id })) as AnyRecord[];
      if (updated.length !== 1) return { ok: false as const, errors: ["invalid_status"] };
      return { ok: true as const, flowType: headerRows[0].flowType };
    });

    if (rlsResult.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    if (rlsResult.value.ok) {
      try {
        await expireWorkflowAudienceNotice("pick_pending", "inventory", pickListId);
        await notifyGlobalCapabilityAudience({
          capability: { resource: "dispatch", action: "execute" },
          category: "dispatch_pending",
          title: "Dispatch work available",
          body: "A picked list is ready for dispatch. Open Outgoing to review current work.",
          sourceType: "dispatch",
          sourceId: pickListId,
          flowType: rlsResult.value.flowType,
          excludeUserId: perm.context.userId,
        });
      } catch (notificationError) {
        console.error("[notifications] dispatch audience fan-out failed", notificationError);
      }
      return { ok: true };
    }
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
          pausedAt: pickLists.pausedAt,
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

      if (pickList.pausedAt) {
        return { ok: false as const, errors: ["pick_list_paused"] };
      }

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

      const unresolvedDiscrepancies = await db.select({ id: outboundPalletDiscrepancies.id })
        .from(outboundPalletDiscrepancies)
        .innerJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.id, outboundPalletDiscrepancies.manifestLineId))
        .innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
        .where(and(eq(outboundPalletManifests.pickListId, pickListId), sql`${outboundPalletDiscrepancies.status} <> 'resolved'`))
        .limit(1);
      if (unresolvedDiscrepancies.length) {
        return { ok: false as const, errors: ["source_discrepancy_unresolved"] };
      }

      // Step 4a: Load pick_list_items — one row per requested line, iterated
      // below per design.md §7's per-line "for each affected row" framing.
      const committedItems = (await db
        .select({
          id: pickListItems.id,
          itemId: pickListItems.itemId,
          lotId: pickListItems.lotId,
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
      // Pallet-only proof: each reserved source allocation must have a
      // quantity-confirmed pick, and every outbound Pallet ID must be scanned
      // and verified against its frozen manifest before any balance changes.
      const allocations = (await db.select({ id: palletPickAllocations.id, pickListItemId: palletPickAllocations.pickListItemId,
        quantityReserved: palletPickAllocations.quantityReserved, quantityPicked: palletPickAllocations.quantityPicked,
        status: palletPickAllocations.status }).from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .where(eq(pickListItems.pickListId, pickListId)).for("update")) as AnyRecord[];
      if (!allocations.length || allocations.some((row) => row.status !== "picked" || Number(row.quantityPicked) !== Number(row.quantityReserved))) {
        return { ok: false as const, errors: ["pallet_pick_incomplete"] };
      }
      const pickedByLine = new Map<string, number>();
      for (const allocation of allocations) pickedByLine.set(allocation.pickListItemId, (pickedByLine.get(allocation.pickListItemId) ?? 0) + Number(allocation.quantityPicked));
      if (committedItems.some((line) => pickedByLine.get(line.id) !== Number(line.qty))) return { ok: false as const, errors: ["pallet_demand_mismatch"] };
      const manifests = (await db.select({ id: outboundPalletManifests.id, palletId: outboundPalletManifests.palletId, status: outboundPalletManifests.status })
        .from(outboundPalletManifests).where(eq(outboundPalletManifests.pickListId, pickListId)).for("update")) as AnyRecord[];
      if (!manifests.length || manifests.some((manifest) => manifest.status !== "verified")) return { ok: false as const, errors: ["outbound_pallet_unverified"] };
      const manifestRows = (await db.select({ lineId: outboundPalletManifestLines.id, manifestId: outboundPalletManifestLines.manifestId,
        itemId: outboundPalletManifestLines.itemId, lotId: outboundPalletManifestLines.lotId, cartons: outboundPalletManifestLines.cartonsExpected,
        quantity: outboundPalletManifestLines.quantityExpected, spq: outboundPalletManifestLines.spqSnapshot,
        status: outboundPalletManifests.status })
        .from(outboundPalletManifestLines).innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
        .where(eq(outboundPalletManifests.pickListId, pickListId))) as AnyRecord[];
      const manifestSources = (await db.select({ allocationId: outboundPalletManifestSources.palletPickAllocationId,
        quantity: outboundPalletManifestSources.quantity, cartons: outboundPalletManifestSources.cartons,
        lineId: outboundPalletManifestSources.manifestLineId })
        .from(outboundPalletManifestSources).innerJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.id, outboundPalletManifestSources.manifestLineId))
        .innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
        .where(eq(outboundPalletManifests.pickListId, pickListId))) as AnyRecord[];
      const manifestByAllocation = new Map<string, number>();
      for (const row of manifestSources) manifestByAllocation.set(row.allocationId, (manifestByAllocation.get(row.allocationId) ?? 0) + Number(row.quantity));
      if (manifestSources.length !== allocations.length || allocations.some((allocation) => manifestByAllocation.get(allocation.id) !== Number(allocation.quantityPicked))) return { ok: false as const, errors: ["outbound_manifest_mismatch"] };
      const observations = (await db.select({ manifestId: outboundPalletObservations.manifestId, itemId: outboundPalletObservations.itemId,
        lotId: outboundPalletObservations.lotId, cartonsExpected: outboundPalletObservations.cartonsExpected,
        cartonsObserved: outboundPalletObservations.cartonsObserved, quantityExpected: outboundPalletObservations.quantityExpected,
        quantityObserved: outboundPalletObservations.quantityObserved, condition: outboundPalletObservations.condition })
        .from(outboundPalletObservations).innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletObservations.manifestId))
        .where(eq(outboundPalletManifests.pickListId, pickListId))) as AnyRecord[];
      const observationKey = (row: AnyRecord) => `${row.manifestId}:${row.itemId}:${row.lotId}`;
      const observationMap = new Map(observations.map((row) => [observationKey(row), row]));
      const expectedByItemLot = new Map<string, { cartons: number; quantity: number }>();
      for (const line of manifestRows) {
        const key = observationKey(line);
        const expected = expectedByItemLot.get(key) ?? { cartons: 0, quantity: 0 };
        expected.cartons += Number(line.cartons);
        expected.quantity += Number(line.quantity);
        expectedByItemLot.set(key, expected);
      }
      if (!expectedByItemLot.size || [...expectedByItemLot.entries()].some(([key, expected]) => {
        const observed = observationMap.get(key);
        return !observed || observed.condition !== "good" || Number(observed.cartonsObserved) !== expected.cartons || Number(observed.quantityObserved) !== expected.quantity || Number(observed.cartonsExpected) !== expected.cartons || Number(observed.quantityExpected) !== expected.quantity;
      }) || observations.some((observation) => !expectedByItemLot.has(observationKey(observation)))) return { ok: false as const, errors: ["outbound_quantity_attestation_required"] };

      await recordExpiryAcknowledgement(db, "dispatch", pickListId, userId, expiryAcknowledgement, dispatchExpiryLines, dispatchExpiryNow);

      // Database guards require an explicit transaction-local marker before
      // outbound pallets/manifests can be consumed. The marker cannot escape
      // this RLS transaction and accompanies the balance commit below.
      await db.execute!(sql`SELECT set_config('app.pallet_dispatch_commit', 'on', true)`);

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

      for (const allocation of allocations) {
        await db.update(palletPickAllocations).set({ status: "dispatched", updatedAt: new Date() }).where(eq(palletPickAllocations.id, allocation.id));
      }
      for (const manifest of manifests) {
        await db.update(outboundPalletManifests).set({ status: "dispatched", updatedAt: new Date() }).where(eq(outboundPalletManifests.id, manifest.id));
        await db.update(pallets).set({ status: "consumed", updatedAt: new Date() }).where(eq(pallets.id, manifest.palletId));
        await db.insert(palletEvents).values({ palletId: manifest.palletId, eventType: "dispatched", actorUserId: userId, eventData: { action: "outbound_pallet_dispatched", pickListId, manifestId: manifest.id } });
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

      return { ok: true as const };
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
  if (rlsResult.value.ok) {
    try {
      await expireWorkflowAudienceNotice("dispatch_pending", "dispatch", pickListId);
    } catch (notificationError) {
      console.error("[notifications] dispatch notice expiry failed", notificationError);
    }
    await emitLowStockAlerts();
  }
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

