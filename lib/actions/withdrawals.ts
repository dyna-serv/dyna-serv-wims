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
import { pallets } from "@/lib/db/schema/pallets";
import { palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { palletLocationAllocations } from "@/lib/db/schema/pallet_allocations";
import {
  outboundPalletManifests,
  outboundPalletManifestLines,
  outboundPalletManifestSources,
  outboundPalletObservations,
  outboundPalletObservationEvents,
  palletAllocationMovements,
  palletPickAllocations,
  pickListLifecycleEvents,
} from "@/lib/db/schema/pallet-pick-dispatch";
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
  delete: (...args: any[]) => any;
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

export type PalletPickMutationResult = { ok: true; completed: boolean; short: boolean } | { ok: false; errors: string[] };
export type OutboundManifestResult = { ok: true; manifestId: string; palletId: string; alreadyCreated?: boolean } | { ok: false; errors: string[] };

export type SelectPickUnitResult =
  | { ok: true; selectedCount: number; requiredCount: number }
  | { ok: false; errors: string[] };

/** Record a whole-carton quantity for one reserved source stop. QR scans are dispatch-only. */
export async function recordPalletPick(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  input: { allocationId: string; atListedLocationConfirmed: boolean; cartonsPicked: number; condition: "good" | "damaged" | "missing"; notes?: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<PalletPickMutationResult> {
  const perm = await requirePermission(resolver, "pick_list.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, errors: ["network_restricted"] };
  if (!input.allocationId || input.atListedLocationConfirmed !== true
      || !Number.isSafeInteger(input.cartonsPicked) || input.cartonsPicked < 0
      || (input.condition === "good" && input.cartonsPicked === 0)
      || !["good", "damaged", "missing"].includes(input.condition)
      || String(input.notes ?? "").length > 500) {
    return { ok: false, errors: ["invalid_input"] };
  }
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [allocation] = (await db.select({
        id: palletPickAllocations.id,
        pickListItemId: palletPickAllocations.pickListItemId,
        sourcePalletId: palletPickAllocations.sourcePalletId,
        palletCode: pallets.palletId,
        locationLabel: palletPickAllocations.locationLabelSnapshot,
        cartonsReserved: palletPickAllocations.cartonsReserved,
        spq: palletPickAllocations.spqSnapshot,
        status: palletPickAllocations.status,
        pickListId: pickListItems.pickListId,
        pickListStatus: pickLists.status,
        approvedAt: pickLists.approvedAt,
        pausedAt: pickLists.pausedAt,
        deletedAt: pickLists.deletedAt,
      }).from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
        .where(and(eq(palletPickAllocations.id, input.allocationId), eq(pickLists.id, pickListId)))
        .limit(1).for("update", { of: palletPickAllocations, noWait: true })) as AnyRecord[];
      if (!allocation) return { ok: false as const, errors: ["not_found"] };
      if (allocation.deletedAt) return { ok: false as const, errors: ["pick_list_cancelled"] };
      if (allocation.pickListStatus !== "allocated" || allocation.pausedAt) return { ok: false as const, errors: [allocation.pausedAt ? "pick_list_paused" : "invalid_status"] };
      if (!allocation.approvedAt) return { ok: false as const, errors: ["approval_required"] };
      if (allocation.status !== "reserved") {
        if (allocation.status === "picked" && input.cartonsPicked === Number(allocation.cartonsReserved)) {
          return { ok: true as const, completed: false, short: false };
        }
        return { ok: false as const, errors: ["allocation_already_recorded"] };
      }
      if (input.cartonsPicked > Number(allocation.cartonsReserved)) return { ok: false as const, errors: ["picked_quantity_exceeds_allocation"] };
      const completeStop = input.condition === "good" && input.cartonsPicked === Number(allocation.cartonsReserved);
      const short = !completeStop;
      await db.update(palletPickAllocations).set({
        cartonsPicked: input.cartonsPicked,
        quantityPicked: input.cartonsPicked * Number(allocation.spq),
        status: completeStop ? "picked" : "short",
        pickedByUserId: perm.context.userId,
        pickedAt: new Date(),
        updatedAt: new Date(),
      }).where(and(eq(palletPickAllocations.id, input.allocationId), eq(palletPickAllocations.status, "reserved")));
      await db.insert(pickListLifecycleEvents).values({
        pickListId,
        eventType: completeStop ? "pick_confirmed" : "pick_short",
        reason: input.notes?.trim() || (input.condition === "good" ? null : input.condition),
        phase: "source_pallet_pick",
        progress: { allocationId: input.allocationId, palletId: allocation.palletCode, location: allocation.locationLabel, locationConfirmed: true,
          cartonsExpected: Number(allocation.cartonsReserved), cartonsPicked: input.cartonsPicked,
          quantityExpected: Number(allocation.cartonsReserved) * Number(allocation.spq), quantityPicked: input.cartonsPicked * Number(allocation.spq), condition: input.condition },
        actorUserId: perm.context.userId,
      });

      const lines = (await db.select({ id: pickListItems.id, cartons: pickListItems.numberOfBoxes })
        .from(pickListItems).where(eq(pickListItems.pickListId, pickListId))) as AnyRecord[];
      const allAllocations = (await db.select({
        pickListItemId: palletPickAllocations.pickListItemId,
        cartonsPicked: palletPickAllocations.cartonsPicked,
        status: palletPickAllocations.status,
      }).from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .where(eq(pickListItems.pickListId, pickListId))) as AnyRecord[];
      const completed = lines.length > 0 && lines.every((line) => {
        const rows = allAllocations.filter((row) => row.pickListItemId === line.id);
        return rows.length > 0 && rows.every((row) => row.status === "picked")
          && rows.reduce((sum, row) => sum + Number(row.cartonsPicked), 0) === Number(line.cartons);
      });
      if (completed) {
        await db.update(pickLists).set({ status: "picked", updatedAt: new Date() })
          .where(and(eq(pickLists.id, pickListId), eq(pickLists.status, "allocated"), isNull(pickLists.pausedAt)));
      }
      return { ok: true as const, completed, short };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Pallet pick confirmation failed", error);
    return { ok: false, errors: ["unable_to_record_pallet_pick"] };
  }
}

/** Pause an approved pick or pre-commit dispatch while retaining its reservation. */
export async function pausePickList(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  input: { reason: string; phase: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const perm = await requirePermission(resolver, "pick_list.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!input.reason.trim() || input.reason.length > 500 || !["source_pallet_pick", "outbound_manifest", "dispatch_verification"].includes(input.phase)) return { ok: false, errors: ["invalid_input"] };
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [list] = (await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt, deletedAt: pickLists.deletedAt }).from(pickLists)
        .where(eq(pickLists.id, pickListId)).limit(1).for("update")) as AnyRecord[];
      if (!list) return { ok: false as const, errors: ["not_found"] };
      if (list.deletedAt) return { ok: false as const, errors: ["pick_list_cancelled"] };
      if (!["allocated", "picked"].includes(String(list.status))) return { ok: false as const, errors: ["invalid_status"] };
      if ((list.status === "allocated" && input.phase !== "source_pallet_pick")
        || (list.status === "picked" && input.phase === "source_pallet_pick")) return { ok: false as const, errors: ["invalid_phase"] };
      if (list.pausedAt) return { ok: true as const };
      const allocationRows = (await db.select({ id: palletPickAllocations.id, status: palletPickAllocations.status,
        cartonsReserved: palletPickAllocations.cartonsReserved, cartonsPicked: palletPickAllocations.cartonsPicked })
        .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .where(eq(pickListItems.pickListId, pickListId))) as AnyRecord[];
      const manifestRows = (await db.select({ id: outboundPalletManifests.id, status: outboundPalletManifests.status })
        .from(outboundPalletManifests).where(eq(outboundPalletManifests.pickListId, pickListId))) as AnyRecord[];
      const progress = { allocationCount: allocationRows.length,
        pickedAllocationCount: allocationRows.filter((row) => row.status === "picked").length,
        cartonsReserved: allocationRows.reduce((sum, row) => sum + Number(row.cartonsReserved ?? 0), 0),
        cartonsPicked: allocationRows.reduce((sum, row) => sum + Number(row.cartonsPicked ?? 0), 0),
        manifestCount: manifestRows.length,
        verifiedManifestCount: manifestRows.filter((row) => row.status === "verified").length,
        dispatchedManifestCount: manifestRows.filter((row) => row.status === "dispatched").length };
      const updated = await db.update(pickLists).set({ pausedAt: new Date(), pausedByUserId: perm.context.userId,
        pauseReason: input.reason.trim(), pausedPhase: input.phase, pauseProgress: progress, updatedAt: new Date() })
        .where(and(eq(pickLists.id, pickListId), isNull(pickLists.pausedAt))).returning({ id: pickLists.id });
      if (!updated.length) return { ok: false as const, errors: ["concurrent_modification"] };
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "paused", reason: input.reason.trim(), phase: input.phase, progress, actorUserId: perm.context.userId });
      return { ok: true as const };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Pick list pause failed", error);
    return { ok: false, errors: ["unable_to_pause_pick_list"] };
  }
}

/** Resume only after the active reservation and source pallets still match. */
export async function resumePickList(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const perm = await requirePermission(resolver, "pick_list.execute");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [list] = (await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt, deletedAt: pickLists.deletedAt,
        commitmentId: inventoryCommitments.id, expiresAt: inventoryCommitments.expiresAt, commitmentStatus: inventoryCommitments.status })
        .from(pickLists).leftJoin(inventoryCommitments, eq(inventoryCommitments.pickListId, pickLists.id))
        .where(eq(pickLists.id, pickListId)).limit(1).for("update", { of: pickLists })) as AnyRecord[];
      if (!list) return { ok: false as const, errors: ["not_found"] };
      if (list.deletedAt) return { ok: false as const, errors: ["pick_list_cancelled"] };
      if (!list.pausedAt || !["allocated", "picked"].includes(String(list.status))) return { ok: false as const, errors: ["invalid_status"] };
      if (list.commitmentStatus !== "active" || !list.expiresAt || new Date(list.expiresAt).getTime() <= Date.now()) return { ok: false as const, errors: ["commitment_expired"] };
      const activeAllocations = (await db.select({ id: palletPickAllocations.id, allocationStatus: palletPickAllocations.status,
        cartonsReserved: palletPickAllocations.cartonsReserved, quantityReserved: palletPickAllocations.quantityReserved,
        allocatedItemId: palletPickAllocations.itemId, allocatedLotId: palletPickAllocations.lotId,
        palletId: pallets.id, palletStatus: pallets.status, palletCode: pallets.palletId,
        locationId: palletLocationAllocations.locationId, mappedQuantity: palletLocationAllocations.quantity,
        locationActive: locations.isActive, locationType: locations.locationType,
        contentId: palletContents.id, contentItemId: palletContents.itemId, contentLotId: palletContents.lotId,
        lotStatus: lots.status, expiryDate: lots.expiryDate, isPerishable: items.isPerishable,
        expiryPolicy: items.expiryPolicy, expiryPolicyVersion: items.expiryPolicyVersion,
      }).from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
        .innerJoin(palletLocationAllocations, and(eq(palletLocationAllocations.palletUuid, palletPickAllocations.sourcePalletId), eq(palletLocationAllocations.palletContentId, palletPickAllocations.palletContentId), eq(palletLocationAllocations.locationId, palletPickAllocations.sourceLocationId)))
        .innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
        .innerJoin(locations, eq(locations.id, palletPickAllocations.sourceLocationId))
        .innerJoin(lots, eq(lots.id, palletPickAllocations.lotId))
        .innerJoin(items, eq(items.id, palletPickAllocations.itemId))
        .where(and(eq(palletPickAllocations.pickListItemId, pickListItems.id), eq(pickListItems.pickListId, pickListId), inArray(palletPickAllocations.status, ["reserved", "short"])))) as AnyRecord[];
      if (activeAllocations.some((allocation) => allocation.palletStatus !== "active"
        || allocation.locationActive !== true || allocation.locationType !== "storage"
        || allocation.contentItemId !== allocation.allocatedItemId || allocation.contentLotId !== allocation.allocatedLotId
        || Number(allocation.mappedQuantity) < Number(allocation.quantityReserved)
        || allocation.lotStatus !== "available")) {
        return { ok: false as const, errors: ["source_pallet_unavailable"] };
      }
      if (activeAllocations.some((allocation) => allocation.allocationStatus === "short")) {
        return { ok: false as const, errors: ["pick_exception_requires_supervisor_review"] };
      }
      if (activeAllocations.some((allocation) => !evaluateExpiry({
        expiryDate: allocation.expiryDate == null ? null : String(allocation.expiryDate),
        expiryPolicy: allocation.expiryPolicy as never,
        isPerishable: allocation.isPerishable === true,
      }).eligible)) return { ok: false as const, errors: ["source_lot_expiry_blocked"] };

      const commitmentLines = (await db.select({ balanceId: inventoryCommitmentLines.lotLocationBalanceId,
        quantity: inventoryCommitmentLines.qtyCommitted, qtyRemaining: lotLocationBalances.qtyRemaining,
        qtyCommitted: lotLocationBalances.qtyCommitted,
      }).from(inventoryCommitmentLines)
        .innerJoin(lotLocationBalances, eq(lotLocationBalances.id, inventoryCommitmentLines.lotLocationBalanceId))
        .where(and(eq(inventoryCommitmentLines.commitmentId, String(list.commitmentId)), eq(inventoryCommitmentLines.status, "active")))) as AnyRecord[];
      if (!commitmentLines.length || commitmentLines.some((line) => Number(line.qtyCommitted) < Number(line.quantity)
        || Number(line.qtyRemaining) < Number(line.quantity))) return { ok: false as const, errors: ["reservation_changed"] };

      const manifests = (await db.select({ status: outboundPalletManifests.status }).from(outboundPalletManifests)
        .where(eq(outboundPalletManifests.pickListId, pickListId))) as AnyRecord[];
      if (manifests.some((manifest) => !["frozen", "verified"].includes(String(manifest.status)))) {
        return { ok: false as const, errors: ["outbound_manifest_requires_review"] };
      }
      const updated = await db.update(pickLists).set({ pausedAt: null, pausedByUserId: null, pauseReason: null, pausedPhase: null, pauseProgress: null, updatedAt: new Date() })
        .where(and(eq(pickLists.id, pickListId), sql`${pickLists.pausedAt} IS NOT NULL`)).returning({ id: pickLists.id });
      if (!updated.length) return { ok: false as const, errors: ["concurrent_modification"] };
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "resumed", phase: "revalidated", progress: { sourceAllocationsChecked: activeAllocations.length }, actorUserId: perm.context.userId });
      return { ok: true as const };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Pick list resume failed", error);
    return { ok: false, errors: ["unable_to_resume_pick_list"] };
  }
}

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
      const sourceRows = (await db
        .select({
          allocationId: palletLocationAllocations.id,
          palletId: palletLocationAllocations.palletUuid,
          palletCode: pallets.palletId,
          contentId: palletLocationAllocations.palletContentId,
          contentQuantity: palletLocationAllocations.quantity,
          remainingQuantity: sql<number>`GREATEST(0, ${palletLocationAllocations.quantity} - COALESCE((SELECT SUM(m.quantity_removed) FROM public.pallet_allocation_movements m WHERE m.pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.location_id = ${palletLocationAllocations.locationId}), 0))`,
          contentCartons: palletLocationAllocations.cartonCount,
          spq: palletLocationAllocations.spqSnapshot,
          locationId: palletLocationAllocations.locationId,
          locationLabel: locations.label,
          createdAt: pallets.createdAt,
        })
        .from(palletLocationAllocations)
        .innerJoin(pallets, eq(pallets.id, palletLocationAllocations.palletUuid))
        .innerJoin(palletContents, eq(palletContents.id, palletLocationAllocations.palletContentId))
        .innerJoin(locations, eq(locations.id, palletLocationAllocations.locationId))
        .where(and(
          eq(pallets.status, "active"),
          eq(pallets.handlingUnitType, "pallet"),
          eq(palletContents.itemId, line.itemId),
          eq(palletContents.lotId, line.lotId),
          eq(palletLocationAllocations.locationId, line.locationId),
          eq(palletLocationAllocations.spqSnapshot, positiveInteger(line.spq)),
          eq(locations.isActive, true),
          eq(locations.locationType, "storage"),
        ))
        .orderBy(asc(pallets.createdAt), asc(pallets.palletId))
        .for("update", { of: palletLocationAllocations })) as AnyRecord[];

      let cartonsLeft = requiredCartons;
      for (const source of sourceRows) {
        if (cartonsLeft === 0) break;
        const held = (await db
          .select({ quantity: sql<number>`COALESCE(SUM(${palletPickAllocations.quantityReserved}), 0)` })
          .from(palletPickAllocations)
          .where(and(
            eq(palletPickAllocations.palletContentId, String(source.contentId)),
            eq(palletPickAllocations.sourceLocationId, String(source.locationId)),
            inArray(palletPickAllocations.status, ["reserved", "picked", "short"]),
          ))) as Array<{ quantity: number | string }>;
        const heldQuantity = Number(held[0]?.quantity ?? 0);
        const availableQuantity = Math.max(0, Math.min(Number(source.contentQuantity), Number(source.remainingQuantity)) - heldQuantity);
        const availableCartons = Math.floor(availableQuantity / positiveInteger(line.spq));
        const cartonsReserved = Math.min(cartonsLeft, availableCartons);
        if (cartonsReserved <= 0) continue;
        await db.insert(palletPickAllocations).values({
          pickListItemId,
          sourcePalletId: String(source.palletId),
          palletContentId: String(source.contentId),
          sourceLocationId: String(source.locationId),
          itemId: line.itemId,
          lotId: line.lotId,
          itemCodeSnapshot: line.itemCode,
          lotNumberSnapshot: line.lotNumber,
          sourcePalletIdSnapshot: String(source.palletCode),
          locationLabelSnapshot: String(source.locationLabel),
          spqSnapshot: positiveInteger(line.spq),
          cartonsReserved,
          quantityReserved: cartonsReserved * positiveInteger(line.spq),
          reservedByUserId: userId,
        });
        cartonsLeft -= cartonsReserved;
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
    const palletError = ["pallet_traceability_incomplete"]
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
            ? message : palletError ?? pricingError ?? approvalError ?? "unable_to_reserve_stock",
      ],
    };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  if (rlsResult.value.ok) await emitLowStockAlerts();
  return rlsResult.value;
}

// Legacy offline scan adapter. Physical carton/item/lot scan mutation is retired;
// floor pick evidence is now recorded by recordPalletPick and pallet ID scans.
export async function selectPickUnit(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rawBarcode: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  expectedPickListItemId?: string,
): Promise<SelectPickUnitResult> {
  void resolver;
  void pickListId;
  void rawBarcode;
  void rlsDeps;
  void expectedPickListItemId;
  return { ok: false, errors: ["carton_scan_retired_use_pallet_verification"] };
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
        .select({ status: pickLists.status, approvedAt: pickLists.approvedAt, pausedAt: pickLists.pausedAt })
        .from(pickLists)
        .where(eq(pickLists.id, pickListId))
        .limit(1).for("update")) as AnyRecord[];
      if (headerRows.length === 0) return { ok: false as const, errors: ["not_found"] };
      if (headerRows[0].status !== "allocated" || headerRows[0].pausedAt) {
        return { ok: false as const, errors: ["invalid_status"] };
      }

      const lineRows = (await db
        .select({ id: pickListItems.id })
        .from(pickListItems)
        .where(eq(pickListItems.pickListId, pickListId))) as Array<{ id: string }>;
      if (lineRows.length === 0) return { ok: false as const, errors: ["no_pick_lines"] };

      if (headerRows[0].approvedAt) return { ok: true as const };
      const updated = (await db
        .update(pickLists)
        .set({ approvedAt: new Date(), approvedByUserId: perm.context.userId, updatedAt: new Date() })
        .where(and(eq(pickLists.id, pickListId), eq(pickLists.status, "allocated"), isNull(pickLists.pausedAt)))
        .returning({ id: pickLists.id })) as AnyRecord[];
      if (updated.length !== 1) return { ok: false as const, errors: ["invalid_status"] };
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "approved", phase: "review_approval", progress: { lines: lineRows.length }, actorUserId: perm.context.userId });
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

/** Retired compatibility adapter. Outbound identity now uses createOutboundPalletManifest. */
export async function issueOutboundHandlingUnit(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<OutboundHandlingUnitResult> {
  void resolver; void pickListId; void rlsDeps;
  return { ok: false, errors: ["outbound_manifest_required"] };
}

/** Retired compatibility adapter. Use observeOutboundPallet with its Pallet ID. */
export async function verifyOutboundHandlingUnit(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  rawCode: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<OutboundHandlingUnitResult> {
  void resolver; void pickListId; void rawCode; void rlsDeps;
  return { ok: false, errors: ["outbound_manifest_required"] };
}
/** Freeze selected completed source allocations into one ID-only outbound Pallet manifest. */
export async function createOutboundPalletManifest(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  input: { clientRequestId: string; allocationPicks: Array<{ allocationId: string; cartons: number }> },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<OutboundManifestResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, errors: ["network_restricted"] };
  const picks = input.allocationPicks.map((pick) => ({ allocationId: String(pick.allocationId).trim(), cartons: Number(pick.cartons) }));
  const ids = [...new Set(picks.map((pick) => pick.allocationId).filter(Boolean))];
  if (!/^[0-9a-f-]{36}$/i.test(input.clientRequestId) || ids.length === 0 || ids.length !== picks.length
      || picks.some((pick) => !Number.isSafeInteger(pick.cartons) || pick.cartons <= 0)) return { ok: false, errors: ["invalid_input"] };
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [existing] = (await db.select({ id: outboundPalletManifests.id, palletCode: pallets.palletId })
        .from(outboundPalletManifests).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
        .where(and(eq(outboundPalletManifests.pickListId, pickListId), eq(outboundPalletManifests.clientRequestId, input.clientRequestId))).limit(1)) as AnyRecord[];
      if (existing) return { ok: true as const, manifestId: String(existing.id), palletId: String(existing.palletCode), alreadyCreated: true };
      const [pickList] = (await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt, deletedAt: pickLists.deletedAt })
        .from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update")) as AnyRecord[];
      if (!pickList) return { ok: false as const, errors: ["not_found"] };
      if (pickList.deletedAt) return { ok: false as const, errors: ["pick_list_cancelled"] };
      if (pickList.status !== "picked" || pickList.pausedAt) return { ok: false as const, errors: [pickList.pausedAt ? "pick_list_paused" : "pick_not_completed"] };
      const rows = (await db.select({ id: palletPickAllocations.id, pickListItemId: palletPickAllocations.pickListItemId,
        palletId: palletPickAllocations.sourcePalletId, palletCode: palletPickAllocations.sourcePalletIdSnapshot,
        locationLabel: palletPickAllocations.locationLabelSnapshot, itemId: palletPickAllocations.itemId,
        itemCode: palletPickAllocations.itemCodeSnapshot, lotId: palletPickAllocations.lotId,
        lotNumber: palletPickAllocations.lotNumberSnapshot, spq: palletPickAllocations.spqSnapshot,
        cartonsReserved: palletPickAllocations.cartonsReserved, cartonsPicked: palletPickAllocations.cartonsPicked,
        quantityReserved: palletPickAllocations.quantityReserved, quantityPicked: palletPickAllocations.quantityPicked,
        status: palletPickAllocations.status,
      }).from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .where(and(eq(pickListItems.pickListId, pickListId), inArray(palletPickAllocations.id, ids)))
        .for("update", { of: palletPickAllocations })) as AnyRecord[];
      if (rows.length !== ids.length) return { ok: false as const, errors: ["allocation_not_found"] };
      if (rows.some((row) => row.status !== "picked" || Number(row.cartonsPicked) !== Number(row.cartonsReserved) || Number(row.quantityPicked) !== Number(row.quantityReserved))) {
        return { ok: false as const, errors: ["source_pick_incomplete"] };
      }
      const assigned = (await db.select({ allocationId: outboundPalletManifestSources.palletPickAllocationId,
        cartons: outboundPalletManifestSources.cartons })
        .from(outboundPalletManifestSources).where(inArray(outboundPalletManifestSources.palletPickAllocationId, ids))) as AnyRecord[];
      for (const row of rows) {
        const requested = picks.find((pick) => pick.allocationId === String(row.id));
        const alreadyAssigned = assigned.filter((source) => source.allocationId === row.id)
          .reduce((sum, source) => sum + Number(source.cartons), 0);
        if (!requested || requested.cartons + alreadyAssigned > Number(row.cartonsPicked)) {
          return { ok: false as const, errors: ["allocation_quantity_exceeded"] };
        }
      }

      const groups = new Map<string, AnyRecord[]>();
      for (const row of rows) {
        const group = groups.get(String(row.pickListItemId)) ?? [];
        group.push(row);
        groups.set(String(row.pickListItemId), group);
      }
      const totalCartons = rows.reduce((sum, row) => sum + picks.find((pick) => pick.allocationId === String(row.id))!.cartons, 0);
      if (!db.execute) return { ok: false as const, errors: ["pallet_id_unavailable"] };
      const issuedRows = await db.execute(sql`SELECT public.issue_pallet_id() AS pallet_id`) as Array<{ pallet_id?: string }>;
      const palletId = issuedRows[0]?.pallet_id;
      if (!palletId) return { ok: false as const, errors: ["pallet_id_unavailable"] };
      const [pallet] = (await db.insert(pallets).values({
        palletId,
        handlingUnitType: "pallet",
        cartonCount: totalCartons,
        status: "active",
        locationId: null,
      }).returning({ id: pallets.id })) as Array<{ id: string }>;
      if (!pallet?.id) return { ok: false as const, errors: ["pallet_id_unavailable"] };
      const [manifest] = (await db.insert(outboundPalletManifests).values({
        clientRequestId: input.clientRequestId,
        pickListId,
        palletId: pallet.id,
        status: "draft",
        createdByUserId: permission.context.userId,
        frozenByUserId: permission.context.userId,
        frozenAt: new Date(),
      }).returning({ id: outboundPalletManifests.id })) as Array<{ id: string }>;
      if (!manifest?.id) return { ok: false as const, errors: ["manifest_unavailable"] };

      const eventManifest: Array<Record<string, unknown>> = [];
      for (const [pickListItemId, group] of groups) {
        const first = group[0];
        const cartons = group.reduce((sum, row) => sum + picks.find((pick) => pick.allocationId === String(row.id))!.cartons, 0);
        const quantity = cartons * Number(first.spq);
        const [line] = (await db.insert(outboundPalletManifestLines).values({
          manifestId: manifest.id,
          pickListItemId,
          itemId: String(first.itemId),
          lotId: String(first.lotId),
          itemCodeSnapshot: String(first.itemCode),
          lotNumberSnapshot: String(first.lotNumber),
          cartonsExpected: cartons,
          quantityExpected: quantity,
          spqSnapshot: Number(first.spq),
        }).returning({ id: outboundPalletManifestLines.id })) as Array<{ id: string }>;
        if (!line?.id) return { ok: false as const, errors: ["manifest_unavailable"] };
        for (const source of group) {
          const sourceCartons = picks.find((pick) => pick.allocationId === String(source.id))!.cartons;
          await db.insert(outboundPalletManifestSources).values({
            manifestLineId: line.id,
            palletPickAllocationId: String(source.id),
            cartons: sourceCartons,
            quantity: sourceCartons * Number(source.spq),
          });
        }
        eventManifest.push({ pickListItemId, itemId: first.itemId, itemCode: first.itemCode, lotId: first.lotId,
          lotNumber: first.lotNumber, cartons, quantity,
          sources: group.map((source) => ({ palletId: source.palletCode, location: source.locationLabel,
            cartons: picks.find((pick) => pick.allocationId === String(source.id))!.cartons,
            quantity: picks.find((pick) => pick.allocationId === String(source.id))!.cartons * Number(source.spq) })) });
      }
      await db.update(outboundPalletManifests).set({ status: "frozen", updatedAt: new Date() })
        .where(and(eq(outboundPalletManifests.id, String(manifest.id)), eq(outboundPalletManifests.status, "draft")));
      await db.insert(palletEvents).values({
        palletId: pallet.id,
        eventType: "outbound_created",
        eventData: { pickListId, manifestId: manifest.id, palletId, cartonCount: totalCartons, manifest: eventManifest },
        actorUserId: permission.context.userId,
      });
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "manifest_created", phase: "outbound_manifest",
        progress: { manifestId: manifest.id, palletId, cartonCount: totalCartons,
          allocations: picks.map((pick) => ({ allocationId: pick.allocationId, cartons: pick.cartons })) }, actorUserId: permission.context.userId });
      return { ok: true as const, manifestId: manifest.id, palletId };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Outbound pallet manifest creation failed", error);
    return { ok: false, errors: ["manifest_unavailable"] };
  }
}

/** Record physical item/lot counts after scanning the outbound Pallet ID. */
export async function observeOutboundPallet(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  input: { palletId: string; observations: Array<{ itemId: string; lotId: string; cartonsObserved: number; quantityObserved: number; condition: "good" | "damaged" | "missing" | "extra" }>; recountReason?: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: true; matched: boolean } | { ok: false; errors: string[] }> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, errors: ["network_restricted"] };
  if (!input.palletId.trim() || !Array.isArray(input.observations) || input.observations.length === 0) return { ok: false, errors: ["invalid_input"] };
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [manifest] = (await db.select({ id: outboundPalletManifests.id, status: outboundPalletManifests.status,
        palletUuid: outboundPalletManifests.palletId, palletCode: pallets.palletId, pausedAt: pickLists.pausedAt,
      }).from(outboundPalletManifests).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
        .innerJoin(pickLists, eq(pickLists.id, outboundPalletManifests.pickListId))
        .where(and(eq(outboundPalletManifests.pickListId, pickListId), eq(pallets.palletId, input.palletId.trim())))
        .limit(1).for("update", { of: outboundPalletManifests })) as AnyRecord[];
      if (!manifest) return { ok: false as const, errors: ["wrong_outbound_pallet"] };
      if (manifest.pausedAt) return { ok: false as const, errors: ["pick_list_paused"] };
      if (!["frozen", "verified"].includes(String(manifest.status))) return { ok: false as const, errors: ["manifest_not_frozen"] };
      const expectedRows = (await db.select({ itemId: outboundPalletManifestLines.itemId, lotId: outboundPalletManifestLines.lotId,
        itemCode: outboundPalletManifestLines.itemCodeSnapshot, lotNumber: outboundPalletManifestLines.lotNumberSnapshot,
        spq: outboundPalletManifestLines.spqSnapshot,
        cartons: sql<number>`SUM(${outboundPalletManifestLines.cartonsExpected})`, quantity: sql<number>`SUM(${outboundPalletManifestLines.quantityExpected})`,
      }).from(outboundPalletManifestLines).where(eq(outboundPalletManifestLines.manifestId, String(manifest.id)))
        .groupBy(outboundPalletManifestLines.itemId, outboundPalletManifestLines.lotId, outboundPalletManifestLines.itemCodeSnapshot,
          outboundPalletManifestLines.lotNumberSnapshot, outboundPalletManifestLines.spqSnapshot)) as AnyRecord[];
      if (!expectedRows.length) return { ok: false as const, errors: ["empty_manifest"] };
      const expectedKeys = new Set(expectedRows.map((row) => `${row.itemId}|${row.lotId}`));
      const seen = new Set<string>();
      let matched = true;
      for (const observation of input.observations) {
        const key = `${observation.itemId}|${observation.lotId}`;
        if (seen.has(key) || !Number.isSafeInteger(observation.cartonsObserved) || observation.cartonsObserved < 0
            || !Number.isSafeInteger(observation.quantityObserved) || observation.quantityObserved < 0
            || !["good", "damaged", "missing", "extra"].includes(observation.condition)) {
          return { ok: false as const, errors: ["invalid_observation"] };
        }
        seen.add(key);
        const expected = expectedRows.find((row) => `${row.itemId}|${row.lotId}` === key);
        if (!expected && (observation.cartonsObserved === 0 && observation.quantityObserved === 0)) continue;
        const expectedCartons = Number(expected?.cartons ?? 0);
        const expectedQuantity = Number(expected?.quantity ?? 0);
        let itemCode = String(expected?.itemCode ?? "");
        let lotNumber = String(expected?.lotNumber ?? "");
        let spq = Number(expected?.spq ?? 0);
        if (!expected) {
          const [registeredPair] = (await db.select({ itemCode: items.code, lotNumber: lots.lotNumber, lotItemId: lots.itemId, spq: items.spq })
            .from(lots).innerJoin(items, eq(items.id, lots.itemId))
            .where(and(eq(lots.id, observation.lotId), eq(items.id, observation.itemId))).limit(1)) as AnyRecord[];
          if (!registeredPair || registeredPair.lotItemId !== observation.itemId) {
            return { ok: false as const, errors: ["unexpected_item_lot_not_found"] };
          }
          itemCode = String(registeredPair.itemCode);
          lotNumber = String(registeredPair.lotNumber);
          spq = Number(registeredPair.spq);
        }
        if (!Number.isSafeInteger(spq) || spq < 1 || observation.quantityObserved !== observation.cartonsObserved * spq) {
          return { ok: false as const, errors: ["observed_quantity_must_match_cartons"] };
        }
        if (!expected || expectedCartons !== observation.cartonsObserved || expectedQuantity !== observation.quantityObserved || observation.condition !== "good") matched = false;
        const [prior] = (await db.select({ id: outboundPalletObservations.id, cartonsObserved: outboundPalletObservations.cartonsObserved,
          quantityObserved: outboundPalletObservations.quantityObserved, condition: outboundPalletObservations.condition,
          itemCode: outboundPalletObservations.itemCodeSnapshot, lotNumber: outboundPalletObservations.lotNumberSnapshot,
          cartonsExpected: outboundPalletObservations.cartonsExpected, quantityExpected: outboundPalletObservations.quantityExpected,
        }).from(outboundPalletObservations).where(and(eq(outboundPalletObservations.manifestId, String(manifest.id)),
          eq(outboundPalletObservations.itemId, observation.itemId), eq(outboundPalletObservations.lotId, observation.lotId))).limit(1)) as AnyRecord[];
        const current = { itemId: observation.itemId, lotId: observation.lotId, itemCode, lotNumber,
          cartonsExpected: expectedCartons, quantityExpected: expectedQuantity,
          cartonsObserved: observation.cartonsObserved, quantityObserved: observation.quantityObserved, condition: observation.condition };
        if (prior) {
          if (!input.recountReason?.trim()) return { ok: false as const, errors: ["recount_reason_required"] };
          await db.insert(outboundPalletObservationEvents).values({ observationId: String(prior.id), eventType: "recount",
            previousObservation: prior, currentObservation: current, reason: input.recountReason.trim(), actorUserId: permission.context.userId });
          await db.update(outboundPalletObservations).set({ cartonsExpected: expectedCartons, quantityExpected: expectedQuantity,
            cartonsObserved: observation.cartonsObserved, quantityObserved: observation.quantityObserved, condition: observation.condition,
            countedByUserId: permission.context.userId, countedAt: new Date() })
            .where(eq(outboundPalletObservations.id, String(prior.id)));
        } else {
          const [created] = (await db.insert(outboundPalletObservations).values({ manifestId: String(manifest.id),
            itemId: observation.itemId, lotId: observation.lotId, itemCodeSnapshot: itemCode, lotNumberSnapshot: lotNumber,
            cartonsExpected: expectedCartons, quantityExpected: expectedQuantity, cartonsObserved: observation.cartonsObserved,
            quantityObserved: observation.quantityObserved, condition: observation.condition, countedByUserId: permission.context.userId,
          }).returning({ id: outboundPalletObservations.id })) as Array<{ id: string }>;
          await db.insert(outboundPalletObservationEvents).values({ observationId: created.id, eventType: "initial_count",
            currentObservation: current, actorUserId: permission.context.userId });
        }
      }
      if ([...expectedKeys].some((key) => !seen.has(key))) matched = false;
      const persisted = (await db.select({ itemId: outboundPalletObservations.itemId, lotId: outboundPalletObservations.lotId,
        cartonsExpected: outboundPalletObservations.cartonsExpected, quantityExpected: outboundPalletObservations.quantityExpected,
        cartonsObserved: outboundPalletObservations.cartonsObserved, quantityObserved: outboundPalletObservations.quantityObserved,
        condition: outboundPalletObservations.condition,
      }).from(outboundPalletObservations).where(eq(outboundPalletObservations.manifestId, String(manifest.id)))) as AnyRecord[];
      matched = matched && expectedRows.every((expected) => {
        const actual = persisted.find((row) => row.itemId === expected.itemId && row.lotId === expected.lotId);
        return actual && Number(actual.cartonsObserved) === Number(expected.cartons)
          && Number(actual.quantityObserved) === Number(expected.quantity) && actual.condition === "good";
      }) && persisted.every((row) => expectedKeys.has(`${row.itemId}|${row.lotId}`));
      if (matched) {
        await db.update(outboundPalletManifests).set({ status: "verified", verifiedByUserId: permission.context.userId, verifiedAt: new Date(), updatedAt: new Date() })
          .where(eq(outboundPalletManifests.id, String(manifest.id)));
        await db.insert(palletEvents).values({ palletId: String(manifest.palletUuid), eventType: "outbound_verified",
          eventData: { pickListId, manifestId: manifest.id, palletId: input.palletId.trim(), observationCount: persisted.length }, actorUserId: permission.context.userId });
        await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "manifest_verified", phase: "dispatch_verification",
          progress: { manifestId: manifest.id, palletId: input.palletId.trim(), observationCount: persisted.length }, actorUserId: permission.context.userId });
      } else if (manifest.status === "verified") {
        await db.update(outboundPalletManifests).set({ status: "frozen", verifiedByUserId: null, verifiedAt: null, updatedAt: new Date() })
          .where(eq(outboundPalletManifests.id, String(manifest.id)));
      }
      return { ok: true as const, matched };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Outbound pallet observation failed", error);
    return { ok: false, errors: ["unable_to_record_manifest_observation"] };
  }
}

/** Record every label print request/reprint before opening the print dialog. */
export async function recordOutboundPalletLabelPrint(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  palletId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  const code = palletId.trim();
  if (!pickListId || !code) return { ok: false, errors: ["invalid_input"] };
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [manifest] = (await db.select({ manifestId: outboundPalletManifests.id, palletUuid: pallets.id,
        palletCode: pallets.palletId, status: outboundPalletManifests.status })
        .from(outboundPalletManifests).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
        .where(and(eq(outboundPalletManifests.pickListId, pickListId), eq(pallets.palletId, code)))
        .limit(1).for("update", { of: outboundPalletManifests })) as AnyRecord[];
      if (!manifest) return { ok: false as const, errors: ["outbound_pallet_not_found"] };
      const previousPrints = (await db.select({ id: palletEvents.id }).from(palletEvents)
        .where(and(eq(palletEvents.palletId, String(manifest.palletUuid)), eq(palletEvents.eventType, "outbound_label_print_requested")))) as AnyRecord[];
      await db.insert(palletEvents).values({ palletId: String(manifest.palletUuid), eventType: "outbound_label_print_requested",
        eventData: { pickListId, manifestId: manifest.manifestId, palletId: manifest.palletCode,
          format: "2x2_inch", reprint: previousPrints.length > 0, manifestStatus: manifest.status }, actorUserId: permission.context.userId });
      return { ok: true as const };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Outbound pallet label print audit failed", error);
    return { ok: false, errors: ["unable_to_record_label_print"] };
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

/** Cancel an allocated list before any physical pick; release reservations atomically. */
export async function cancelPickList(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  reason: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  const trimmedReason = reason.trim();
  if (!pickListId || !trimmedReason || trimmedReason.length > 1000) return { ok: false, errors: ["cancellation_reason_required"] };
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [list] = (await db.select({ status: pickLists.status, deletedAt: pickLists.deletedAt,
        commitmentId: inventoryCommitments.id, commitmentStatus: inventoryCommitments.status,
      }).from(pickLists).leftJoin(inventoryCommitments, eq(inventoryCommitments.pickListId, pickLists.id))
        .where(eq(pickLists.id, pickListId)).limit(1).for("update", { of: pickLists })) as AnyRecord[];
      if (!list) return { ok: false as const, errors: ["not_found"] };
      if (list.deletedAt) return { ok: true as const };
      if (list.status !== "allocated") return { ok: false as const, errors: ["physical_pick_requires_supervisor_disposition"] };
      if (list.commitmentStatus !== "active" || !list.commitmentId) return { ok: false as const, errors: ["commitment_not_active"] };
      const allocations = (await db.select({ id: palletPickAllocations.id, status: palletPickAllocations.status })
        .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .where(eq(pickListItems.pickListId, pickListId)).for("update", { of: palletPickAllocations })) as AnyRecord[];
      if (allocations.some((allocation) => allocation.status !== "reserved")) return { ok: false as const, errors: ["physical_pick_requires_supervisor_disposition"] };
      const commitmentLines = (await db.select({ id: inventoryCommitmentLines.id, balanceId: inventoryCommitmentLines.lotLocationBalanceId,
        quantity: inventoryCommitmentLines.qtyCommitted, status: inventoryCommitmentLines.status,
      }).from(inventoryCommitmentLines).where(and(eq(inventoryCommitmentLines.commitmentId, String(list.commitmentId)), eq(inventoryCommitmentLines.status, "active")))
        .for("update", { of: inventoryCommitmentLines })) as AnyRecord[];
      for (const line of commitmentLines) {
        const [balance] = (await db.select({ id: lotLocationBalances.id, committed: lotLocationBalances.qtyCommitted, version: lotLocationBalances.version })
          .from(lotLocationBalances).where(eq(lotLocationBalances.id, String(line.balanceId))).limit(1).for("update")) as AnyRecord[];
        if (!balance || Number(balance.committed) < Number(line.quantity)) throw new ConcurrentModificationError("reservation_balance_changed");
        const released = (await db.update(lotLocationBalances).set({ qtyCommitted: Number(balance.committed) - Number(line.quantity),
          version: Number(balance.version) + 1, updatedAt: new Date() })
          .where(and(eq(lotLocationBalances.id, String(balance.id)), eq(lotLocationBalances.version, Number(balance.version))))
          .returning({ id: lotLocationBalances.id })) as AnyRecord[];
        if (released.length !== 1) throw new ConcurrentModificationError("reservation_balance_changed");
        await db.update(inventoryCommitmentLines).set({ status: "released", updatedAt: new Date() })
          .where(eq(inventoryCommitmentLines.id, String(line.id)));
      }
      if (allocations.length) await db.update(palletPickAllocations).set({ status: "voided", updatedAt: new Date() })
        .where(inArray(palletPickAllocations.id, allocations.map((allocation) => String(allocation.id))));
      await db.update(inventoryCommitments).set({ status: "released", releasedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(inventoryCommitments.id, String(list.commitmentId)), eq(inventoryCommitments.status, "active")));
      await db.update(pickLists).set({ deletedAt: new Date(), updatedAt: new Date(), pausedAt: null, pausedByUserId: null,
        pauseReason: null, pausedPhase: null, pauseProgress: null }).where(and(eq(pickLists.id, pickListId), isNull(pickLists.deletedAt)));
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "cancelled", reason: trimmedReason,
        phase: "reservation_release", progress: { releasedCommitmentLines: commitmentLines.length, voidedPalletAllocations: allocations.length },
        actorUserId: permission.context.userId });
      return { ok: true as const };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return result.value;
  } catch (error) {
    console.error("Pick-list cancellation failed", error);
    return { ok: false, errors: ["unable_to_cancel_pick_list"] };
  }
}

/** Atomic pallet-only dispatch path. Carton scan fields are intentionally ignored. */
async function dispatchPalletOnly(
  userId: string,
  pickListId: string,
  expiryAcknowledgement: unknown,
  rlsDeps: RlsTransactionDeps,
): Promise<DispatchPickListResult> {
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [pickList] = (await db.select({ status: pickLists.status, customerPartyId: pickLists.customerPartyId,
        flowType: pickLists.flowType, pausedAt: pickLists.pausedAt, deletedAt: pickLists.deletedAt })
        .from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update")) as AnyRecord[];
      if (!pickList) return { ok: false as const, errors: ["not_found"] };
      if (pickList.deletedAt) return { ok: false as const, errors: ["pick_list_cancelled"] };
      if (pickList.status === "dispatched") return { ok: false as const, errors: ["already_dispatched"] };
      if (pickList.status !== "picked" || pickList.pausedAt) return { ok: false as const, errors: [pickList.pausedAt ? "pick_list_paused" : "pick_not_completed"] };
      const [commitment] = (await db.select({ id: inventoryCommitments.id, status: inventoryCommitments.status,
        expiresAt: inventoryCommitments.expiresAt }).from(inventoryCommitments)
        .where(eq(inventoryCommitments.pickListId, pickListId)).limit(1).for("update")) as AnyRecord[];
      if (!commitment) return { ok: false as const, errors: ["commitment_not_found"] };
      if (commitment.status !== "active") return { ok: false as const, errors: ["invalid_transition"] };
      if (!commitment.expiresAt || new Date(commitment.expiresAt).getTime() <= Date.now()) return { ok: false as const, errors: ["commitment_expired"] };

      const lines = (await db.select({ id: pickListItems.id, itemId: pickListItems.itemId, itemCode: pickListItems.itemCode,
        lotId: pickListItems.lotId, lotNumber: pickListItems.lotNumber, locationId: pickListItems.locationId,
        qty: pickListItems.qty, boxes: pickListItems.numberOfBoxes, spq: pickListItems.spq,
        expiryDate: lots.expiryDate, lotStatus: lots.status, expiryPolicy: items.expiryPolicy,
        expiryPolicyVersion: items.expiryPolicyVersion, isPerishable: items.isPerishable,
      }).from(pickListItems).innerJoin(lots, eq(lots.id, pickListItems.lotId)).innerJoin(items, eq(items.id, pickListItems.itemId))
        .where(eq(pickListItems.pickListId, pickListId))) as AnyRecord[];
      if (!lines.length) return { ok: false as const, errors: ["no_pick_lines"] };

      const now = new Date();
      const expiryLines = expiryReleaseReview(lines.map((line) => ({ itemId: line.itemId, lotId: line.lotId,
        locationId: line.locationId, qty: line.qty, expiryDate: line.expiryDate ?? null,
        expiryPolicy: line.expiryPolicy, expiryPolicyVersion: line.expiryPolicyVersion,
        lotStatus: line.lotStatus, isPerishable: line.isPerishable })), now);
      if (expiryLines.length && !validateExpiryAcknowledgement(expiryAcknowledgement, expiryLines, now)) {
        return { ok: false as const, errors: ["expiry_acknowledgement_required"] };
      }

      const allocations = (await db.select({ id: palletPickAllocations.id, pickListItemId: palletPickAllocations.pickListItemId,
        sourcePalletId: palletPickAllocations.sourcePalletId, palletContentId: palletPickAllocations.palletContentId,
        palletLocationAllocationId: palletLocationAllocations.id,
        locationId: palletPickAllocations.sourceLocationId, itemId: palletPickAllocations.itemId, lotId: palletPickAllocations.lotId,
        cartonsReserved: palletPickAllocations.cartonsReserved, cartonsPicked: palletPickAllocations.cartonsPicked,
        quantityReserved: palletPickAllocations.quantityReserved, quantityPicked: palletPickAllocations.quantityPicked,
        allocationStatus: palletPickAllocations.status, palletStatus: pallets.status,
        contentItemId: palletContents.itemId, contentLotId: palletContents.lotId,
        mappedQuantity: sql<number>`GREATEST(0, ${palletLocationAllocations.quantity} - COALESCE((SELECT SUM(m.quantity_removed) FROM public.pallet_allocation_movements m WHERE m.pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.location_id = ${palletLocationAllocations.locationId}), 0))`,
        locationActive: locations.isActive, locationType: locations.locationType,
      }).from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
        .innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
        .innerJoin(palletLocationAllocations, and(eq(palletLocationAllocations.palletUuid, palletPickAllocations.sourcePalletId),
          eq(palletLocationAllocations.palletContentId, palletPickAllocations.palletContentId),
          eq(palletLocationAllocations.locationId, palletPickAllocations.sourceLocationId)))
        .innerJoin(locations, eq(locations.id, palletPickAllocations.sourceLocationId))
        .where(eq(pickListItems.pickListId, pickListId)).for("update", { of: palletPickAllocations, noWait: true })) as AnyRecord[];
      if (!allocations.length) return { ok: false as const, errors: ["pallet_allocation_missing"] };
      const insertedTransactions: Array<{ id: string }> = [];
      for (const line of lines) {
        const rows = allocations.filter((row) => row.pickListItemId === line.id);
        if (!rows.length || rows.some((row) => row.allocationStatus !== "picked"
            || Number(row.quantityPicked) !== Number(row.quantityReserved)
            || Number(row.cartonsPicked) !== Number(row.cartonsReserved)
            || row.palletStatus !== "active" || row.contentItemId !== line.itemId || row.contentLotId !== line.lotId
            || !row.locationActive || row.locationType !== "storage"
            || Number(row.mappedQuantity) < Number(row.quantityReserved))) {
          return { ok: false as const, errors: ["pallet_pick_incomplete"] };
        }
        if (rows.reduce((sum, row) => sum + Number(row.quantityReserved), 0) !== Number(line.qty)
            || rows.reduce((sum, row) => sum + Number(row.cartonsReserved), 0) !== Number(line.boxes)) {
          return { ok: false as const, errors: ["pallet_pick_quantity_mismatch"] };
        }
      }

      const manifests = (await db.select({ id: outboundPalletManifests.id, palletId: outboundPalletManifests.palletId,
        status: outboundPalletManifests.status, palletCode: pallets.palletId })
        .from(outboundPalletManifests).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
        .where(eq(outboundPalletManifests.pickListId, pickListId)).for("update", { of: outboundPalletManifests })) as AnyRecord[];
      if (!manifests.length || manifests.some((manifest) => manifest.status !== "verified")) {
        return { ok: false as const, errors: ["outbound_manifest_unverified"] };
      }
      const manifestIds = manifests.map((manifest) => String(manifest.id));
      const manifestLinks = (await db.select({ allocationId: outboundPalletManifestSources.palletPickAllocationId,
        quantity: outboundPalletManifestSources.quantity, cartons: outboundPalletManifestSources.cartons,
        manifestId: outboundPalletManifestLines.manifestId,
      }).from(outboundPalletManifestSources).innerJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.id, outboundPalletManifestSources.manifestLineId))
        .where(inArray(outboundPalletManifestLines.manifestId, manifestIds))) as AnyRecord[];
      const manifestTotals = new Map<string, { cartons: number; quantity: number }>();
      for (const link of manifestLinks) {
        const total = manifestTotals.get(String(link.allocationId)) ?? { cartons: 0, quantity: 0 };
        total.cartons += Number(link.cartons);
        total.quantity += Number(link.quantity);
        manifestTotals.set(String(link.allocationId), total);
      }
      if (manifestTotals.size !== allocations.length || allocations.some((source) => {
        const total = manifestTotals.get(String(source.id));
        return !total || total.cartons !== Number(source.cartonsReserved)
          || total.quantity !== Number(source.quantityReserved);
      })) return { ok: false as const, errors: ["outbound_manifest_mismatch"] };

      // Validate every pallet's complete physical count before writing any
      // stock movement. A blocked discrepancy must never commit partial stock.
      for (const manifest of manifests) {
        const expectedRows = (await db.select({ itemId: outboundPalletManifestLines.itemId, lotId: outboundPalletManifestLines.lotId,
          cartons: sql<number>`SUM(${outboundPalletManifestLines.cartonsExpected})`, quantity: sql<number>`SUM(${outboundPalletManifestLines.quantityExpected})`,
        }).from(outboundPalletManifestLines).where(eq(outboundPalletManifestLines.manifestId, String(manifest.id)))
          .groupBy(outboundPalletManifestLines.itemId, outboundPalletManifestLines.lotId)) as AnyRecord[];
        const observations = (await db.select({ itemId: outboundPalletObservations.itemId, lotId: outboundPalletObservations.lotId,
          expectedCartons: outboundPalletObservations.cartonsExpected, expectedQuantity: outboundPalletObservations.quantityExpected,
          observedCartons: outboundPalletObservations.cartonsObserved, observedQuantity: outboundPalletObservations.quantityObserved,
          condition: outboundPalletObservations.condition,
        }).from(outboundPalletObservations).where(eq(outboundPalletObservations.manifestId, String(manifest.id)))) as AnyRecord[];
        if (observations.length !== expectedRows.length || expectedRows.some((expected) => {
          const observed = observations.find((row) => row.itemId === expected.itemId && row.lotId === expected.lotId);
          return !observed || Number(observed.expectedCartons) !== Number(expected.cartons)
            || Number(observed.expectedQuantity) !== Number(expected.quantity)
            || Number(observed.observedCartons) !== Number(expected.cartons)
            || Number(observed.observedQuantity) !== Number(expected.quantity) || observed.condition !== "good";
        })) return { ok: false as const, errors: ["outbound_discrepancy_open"] };
      }

      // Consume source quantities through the append-only movement ledger.
      // Placement and pallet-content rows remain immutable audit snapshots.
      for (const allocation of allocations) {
        const [source] = (await db.select({ quantity: palletLocationAllocations.quantity, cartons: palletLocationAllocations.cartonCount,
          contentQuantity: palletContents.quantity, contentCartons: palletContents.cartonCount,
          remainingQuantity: sql<number>`GREATEST(0, ${palletLocationAllocations.quantity} - COALESCE((SELECT SUM(m.quantity_removed) FROM public.pallet_allocation_movements m WHERE m.pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.location_id = ${palletLocationAllocations.locationId}), 0))`,
          remainingCartons: sql<number>`GREATEST(0, ${palletLocationAllocations.cartonCount} - COALESCE((SELECT SUM(m.cartons_removed) FROM public.pallet_allocation_movements m WHERE m.pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.location_id = ${palletLocationAllocations.locationId}), 0))`,
        }).from(palletLocationAllocations).innerJoin(palletContents, eq(palletContents.id, palletLocationAllocations.palletContentId))
          .where(and(eq(palletLocationAllocations.id, String(allocation.palletLocationAllocationId)),
            eq(palletLocationAllocations.palletUuid, String(allocation.sourcePalletId)),
            eq(palletLocationAllocations.locationId, String(allocation.locationId)),
            eq(palletLocationAllocations.palletContentId, String(allocation.palletContentId))))
          .limit(1).for("update", { of: palletLocationAllocations })) as AnyRecord[];
        if (!source || Number(source.remainingQuantity) < Number(allocation.quantityReserved)
            || Number(source.remainingCartons) < Number(allocation.cartonsReserved)
            || Number(source.contentQuantity) < Number(allocation.quantityReserved)
            || Number(source.contentCartons) < Number(allocation.cartonsReserved)) {
          throw new ConcurrentModificationError("pallet_source_quantity_changed");
        }
        await db.insert(palletAllocationMovements).values({
          palletPickAllocationId: String(allocation.id),
          palletContentId: String(allocation.palletContentId),
          palletId: String(allocation.sourcePalletId),
          pickListId,
          locationId: String(allocation.locationId),
          movementType: "dispatch",
          cartonsRemoved: Number(allocation.cartonsReserved),
          quantityRemoved: Number(allocation.quantityReserved),
          spqSnapshot: Number(allocation.quantityReserved) / Number(allocation.cartonsReserved),
          actorUserId: userId,
        });
        await db.update(palletPickAllocations).set({ status: "dispatched", updatedAt: new Date() })
          .where(and(eq(palletPickAllocations.id, String(allocation.id)), eq(palletPickAllocations.status, "picked")));
        await db.insert(palletEvents).values({ palletId: String(allocation.sourcePalletId), eventType: "source_pick_consumed",
          eventData: { pickListId, allocationId: allocation.id, itemId: allocation.itemId, lotId: allocation.lotId,
            locationId: allocation.locationId, cartons: allocation.cartonsReserved, quantity: allocation.quantityReserved }, actorUserId: userId });
      }
      const sourcePalletIds = [...new Set(allocations.map((allocation) => String(allocation.sourcePalletId)))];
      for (const palletId of sourcePalletIds) {
        const remainingRows = await db.execute!(sql`
          SELECT EXISTS (
            SELECT 1 FROM public.pallet_location_allocations pla
            WHERE pla.pallet_uuid = ${palletId}::uuid
              AND pla.carton_count > COALESCE((
                SELECT sum(m.cartons_removed) FROM public.pallet_allocation_movements m
                WHERE m.pallet_content_id = pla.pallet_content_id AND m.location_id = pla.location_id
              ), 0)
          ) AS has_remaining_stock
        `) as Array<{ has_remaining_stock?: boolean }>;
        if (remainingRows[0]?.has_remaining_stock === false) {
          await db.update(pallets).set({ status: "consumed", updatedAt: new Date() })
            .where(and(eq(pallets.id, palletId), eq(pallets.status, "active")));
        }
      }
      await recordExpiryAcknowledgement(db, "dispatch", pickListId, userId, expiryAcknowledgement, expiryLines, now);
      for (const line of lines) {
        const [balance] = (await db.select({ id: lotLocationBalances.id, remaining: lotLocationBalances.qtyRemaining,
          committed: lotLocationBalances.qtyCommitted, version: lotLocationBalances.version })
          .from(lotLocationBalances).where(and(eq(lotLocationBalances.lotId, line.lotId), eq(lotLocationBalances.locationId, line.locationId)))
          .limit(1).for("update")) as AnyRecord[];
        if (!balance || Number(balance.remaining) < Number(line.qty) || Number(balance.committed) < Number(line.qty)) {
          throw new ConcurrentModificationError("dispatch_stock_conflict");
        }
        const changed = (await db.update(lotLocationBalances).set({
          qtyRemaining: Number(balance.remaining) - Number(line.qty),
          qtyCommitted: Number(balance.committed) - Number(line.qty),
          version: Number(balance.version) + 1,
          updatedAt: new Date(),
        }).where(and(eq(lotLocationBalances.id, String(balance.id)), eq(lotLocationBalances.version, Number(balance.version))))
          .returning({ id: lotLocationBalances.id })) as AnyRecord[];
        if (changed.length !== 1) throw new ConcurrentModificationError("dispatch_stock_conflict");
        const [commitLine] = (await db.select({ id: inventoryCommitmentLines.id, qtyCommitted: inventoryCommitmentLines.qtyCommitted })
          .from(inventoryCommitmentLines).where(and(eq(inventoryCommitmentLines.commitmentId, String(commitment.id)),
            eq(inventoryCommitmentLines.pickListItemId, String(line.id)), eq(inventoryCommitmentLines.status, "active"))).limit(1)) as AnyRecord[];
        if (!commitLine || Number(commitLine.qtyCommitted) !== Number(line.qty)) throw new Error("commitment_mismatch");
        await db.update(inventoryCommitmentLines).set({ qtyExecuted: Number(line.qty), status: "executed", updatedAt: new Date() })
          .where(eq(inventoryCommitmentLines.id, String(commitLine.id)));
        const [transaction] = (await db.insert(inventoryTransactions).values({
          transactionNumber: `PICK-${String(pickListId).replaceAll("-", "").slice(0, 12)}-${randomUUID().slice(0, 8)}`,
          lotId: String(line.lotId), itemId: String(line.itemId), movementType: "pick",
          fromLocationId: String(line.locationId), qty: Number(line.qty), flowType: pickList.flowType,
          pickListId, performedByUserId: userId,
        }).returning({ id: inventoryTransactions.id })) as AnyRecord[];
        if (transaction?.id) insertedTransactions.push({ id: String(transaction.id) });
      }
      for (const manifest of manifests) {
        await db.update(outboundPalletManifests).set({ status: "dispatched", updatedAt: new Date() })
          .where(eq(outboundPalletManifests.id, String(manifest.id)));
        await db.update(pallets).set({ status: "released", updatedAt: new Date() })
          .where(and(eq(pallets.id, String(manifest.palletId)), eq(pallets.status, "active")));
        await db.insert(palletEvents).values({ palletId: String(manifest.palletId), eventType: "outbound_dispatched",
          eventData: { pickListId, manifestId: manifest.id, palletId: manifest.palletCode }, actorUserId: userId });
      }
      await db.update(inventoryCommitments).set({ status: "executed", completedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(inventoryCommitments.id, String(commitment.id)), eq(inventoryCommitments.status, "active")));
      const [updated] = (await db.update(pickLists).set({ status: "dispatched", updatedAt: new Date() })
        .where(and(eq(pickLists.id, pickListId), eq(pickLists.status, "picked"), isNull(pickLists.pausedAt)))
        .returning({ id: pickLists.id })) as AnyRecord[];
      if (!updated) throw new ConcurrentModificationError("pick_list_status_changed");
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "manifest_verified", phase: "atomic_dispatch",
        progress: { lineCount: lines.length, allocationCount: allocations.length, manifestCount: manifests.length }, actorUserId: userId });
      try {
        let documentNumber: string;
        let documentStatus: "pending" | "failed" = "pending";
        try {
          const numbers = await db.execute!(sql`SELECT generate_document_number('acknowledgement_receipt')`) as Array<{ generate_document_number?: string }>;
          documentNumber = numbers[0]?.generate_document_number ?? "";
          if (!documentNumber) throw new Error("missing_document_number");
        } catch {
          documentNumber = `AR-PENDING-${randomUUID()}`;
          documentStatus = "failed";
        }
        await db.insert(generatedDocuments).values({ documentType: "acknowledgement_receipt", documentNumber,
          templateVersion: "1.0", sourceType: "inventory_commitment", sourceId: String(commitment.id),
          snapshotHash: hashSnapshot({ pickListId, commitmentId: commitment.id,
            transactionIds: insertedTransactions.map((transaction) => transaction.id),
            manifestIds: manifests.map((manifest) => manifest.id),
            expiryReview: { businessDate: manilaBusinessDate(now), lines: expiryLines,
              reason: expiryLines.length ? (expiryAcknowledgement as ExpiryAcknowledgementInput).reason.trim() : null },
          }), status: documentStatus, systemExecutor: "dispatchPickList" });
      } catch {
        // Dispatch remains committed; document retry/repair owns the artifact.
      }
      return { ok: true as const };
    });
    if (result.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    if (result.value.ok) await emitLowStockAlerts();
    return result.value;
  } catch (error) {
    if (error instanceof ConcurrentModificationError) return { ok: false, errors: ["concurrent_modification"] };
    console.error("Pallet-only dispatch transaction failed", error);
    return { ok: false, errors: ["dispatch_stock_conflict"] };
  }
}

// Atomic pallet-only dispatch. The legacy scan arguments remain optional for
// stale callers but cannot affect the frozen pallet manifest or inventory commit.
export async function dispatchPickList(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  scannedPickListItemIds: string[] = [],
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  expiryAcknowledgement?: unknown,
  requestedOutboundHandlingUnitCode?: string,
): Promise<DispatchPickListResult> {
  void scannedPickListItemIds;
  void requestedOutboundHandlingUnitCode;
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, errors: ["network_restricted"] };
  return dispatchPalletOnly(permission.context.userId, pickListId, expiryAcknowledgement, rlsDeps);
}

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

