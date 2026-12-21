"use server";

import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction, type RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { palletPickAllocations, pickListLifecycleEvents } from "@/lib/db/schema/pallet-pick-canonical";
import { outboundPalletDiscrepancies } from "@/lib/db/schema/pallet-pick-canonical";
import { palletAllocationMovements } from "@/lib/db/schema/pallet_allocations";
import { inspectionCases, inspectionDispositions } from "@/lib/db/schema/transfers";
import { palletLocationAllocations } from "@/lib/db/schema/pallet_allocations";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { locations } from "@/lib/db/schema/locations";
import { lots } from "@/lib/db/schema/lots";
import { items } from "@/lib/db/schema/items";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { inventoryCommitments, inventoryCommitmentLines } from "@/lib/db/schema/commitments";
import { cycleCountLines, cycleCountSessions } from "@/lib/db/schema/cycle_count";
import { canReserveRecoveryCartons, splitDemandForRecovery } from "@/lib/withdrawal/short-pick-recovery";
import { evaluateExpiry } from "@/lib/inventory/expiry-policy";
import { hasTerminalDamagedPickDisposition } from "@/lib/withdrawal/damaged-pick-disposition";
import { defaultWithdrawalPackPolicy } from "@/lib/withdrawal/spq-policy";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any; execute: (...args: any[]) => any };
type Row = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

async function damagedDispositionIsComplete(db: Db, allocation: Row): Promise<boolean> {
  if (Number(allocation.cartonsDamaged ?? 0) === 0 && Number(allocation.quantityDamaged ?? 0) === 0) return true;
  if (!allocation.inspectionCaseId) return false;
  const [caseRow] = await db.select({ id: inspectionCases.id, status: inspectionCases.status,
    contextType: inspectionCases.contextType, allocationId: inspectionCases.palletPickAllocationId,
    heldCartons: inspectionCases.heldCartonCount, heldQuantity: inspectionCases.heldQuantity,
  }).from(inspectionCases).where(eq(inspectionCases.id, allocation.inspectionCaseId)).limit(1) as Row[];
  const dispositionRows = caseRow
    ? await db.select({ type: inspectionDispositions.dispositionType,
        quantity: inspectionDispositions.quantityAffected })
      .from(inspectionDispositions).where(eq(inspectionDispositions.inspectionCaseId, String(caseRow.id))) as Row[]
    : [];
  return hasTerminalDamagedPickDisposition({
    cartonsDamaged: Number(allocation.cartonsDamaged ?? 0),
    quantityDamaged: Number(allocation.quantityDamaged ?? 0),
    inspectionCaseId: allocation.inspectionCaseId == null ? null : String(allocation.inspectionCaseId),
    caseStatus: caseRow?.status == null ? null : String(caseRow.status),
    caseContext: caseRow?.contextType == null ? null : String(caseRow.contextType),
    caseAllocationId: caseRow?.allocationId == null ? null : String(caseRow.allocationId),
    caseHeldCartons: caseRow?.heldCartons == null ? null : Number(caseRow.heldCartons),
    caseHeldQuantity: caseRow?.heldQuantity == null ? null : Number(caseRow.heldQuantity),
    dispositions: dispositionRows.map((row) => ({ type: String(row.type), quantity: Number(row.quantity) })),
  }, String(allocation.id ?? allocation.allocationId));
}

async function hasApprovedOutboundDisposition(db: Db, allocationId: string): Promise<boolean> {
  const [row] = await db.select({ id: outboundPalletDiscrepancies.id })
    .from(outboundPalletDiscrepancies)
    .where(and(eq(outboundPalletDiscrepancies.allocationId, allocationId),
      eq(outboundPalletDiscrepancies.status, "approved"),
      isNotNull(outboundPalletDiscrepancies.physicalDispositionAppliedAt)))
    .limit(1) as Row[];
  return Boolean(row);
}

export type ShortRecoveryResult = { ok: true; requestId: string; requestNumber: string } | { ok: false; errors: string[] };
export type ApplyShortRecoveryResult = { ok: true; replacementPickListItemId: string; alreadyApplied?: boolean } | { ok: false; errors: string[] };

/** Start a targeted, immutable source-pallet recount for a short allocation. */
export async function createPickSourceRecount(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  allocationId: string,
  idempotencyKey: string,
  deps: RlsTransactionDeps = defaultDeps,
): Promise<{ ok: true; sessionId: string } | { ok: false; reason: string }> {
  const permission = await requirePermission(resolver, "cycle_count.create");
  if (permission.kind !== "authorized") return { ok: false, reason: "forbidden" };
  if (!/^[0-9a-f-]{36}$/i.test(pickListId) || !/^[0-9a-f-]{36}$/i.test(allocationId)
      || !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) return { ok: false, reason: "invalid_input" };
  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [prior] = await db.select({ id: cycleCountSessions.id }).from(cycleCountSessions)
        .where(eq(cycleCountSessions.idempotencyKey, idempotencyKey)).limit(1) as Row[];
      if (prior) return { ok: true as const, sessionId: String(prior.id) };
      const [source] = await db.select({ allocationId: palletPickAllocations.id, pickListId: pickLists.id,
        status: palletPickAllocations.status, itemId: palletPickAllocations.itemId, lotId: palletPickAllocations.lotId,
        locationId: palletPickAllocations.sourceLocationId, balanceId: lotLocationBalances.id,
        systemQty: lotLocationBalances.qtyRemaining, balanceVersion: lotLocationBalances.version,
        palletId: palletPickAllocations.sourcePalletId,
      }).from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .innerJoin(lotLocationBalances, and(eq(lotLocationBalances.lotId, palletPickAllocations.lotId), eq(lotLocationBalances.locationId, palletPickAllocations.sourceLocationId)))
        .where(and(eq(pickLists.id, pickListId), isNull(pickListItems.supersededAt), eq(palletPickAllocations.id, allocationId)))
        .limit(1).for("update", { of: palletPickAllocations }) as Row[];
      if (!source) return { ok: false as const, reason: "allocation_not_found" };
      if (source.status !== "short") return { ok: false as const, reason: "short_pick_required" };
      const session = (await db.insert(cycleCountSessions).values({
        countNumber: `PK-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`,
        locationId: source.locationId, createdByUserId: permission.context.userId,
        pickListId, pickAllocationId: allocationId, idempotencyKey,
      }).returning({ id: cycleCountSessions.id }))[0];
      if (!session) return { ok: false as const, reason: "unable_to_create_recount" };
      await db.insert(cycleCountLines).values({ sessionId: session.id, balanceId: source.balanceId,
        itemId: source.itemId, lotId: source.lotId, locationId: source.locationId,
        sourcePalletId: source.palletId, lineKind: "legacy", systemQty: Number(source.systemQty), balanceVersion: Number(source.balanceVersion) });
      return { ok: true as const, sessionId: String(session.id) };
    });
    return txResult.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : txResult.value;
  } catch (error) {
    console.error("Pick source recount creation failed", error);
    return { ok: false, reason: "unable_to_create_recount" };
  }
}

/**
 * Freeze an exact proposed alternate for a short source stop. This command
 * intentionally makes no stock change; the approval queue is the authorization
 * boundary. The later application step must create a separate pick-list item
 * and commitment line for the alternate lot so dispatch consumes the correct
 * item/lot/location and pallet provenance.
 */
export async function requestShortPickAlternate(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; allocationId: string; alternatePalletLocationAllocationId: string; reason: string; idempotencyKey: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<ShortRecoveryResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  const reason = input.reason.trim();
  if (!input.pickListId || !input.allocationId || !input.alternatePalletLocationAllocationId
      || !/^[0-9a-f-]{36}$/i.test(input.idempotencyKey)) return { ok: false, errors: ["invalid_input"] };
  if (reason.length < 10 || reason.length > 500) return { ok: false, errors: ["invalid_reason"] };
  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [source] = await db.select({ id: palletPickAllocations.id, pickListItemId: palletPickAllocations.pickListItemId,
        sourcePalletId: palletPickAllocations.sourcePalletId, sourceLocationId: palletPickAllocations.sourceLocationId,
        palletContentId: palletPickAllocations.palletContentId, itemId: palletPickAllocations.itemId, lotId: palletPickAllocations.lotId,
        spq: palletPickAllocations.spqSnapshot, cartonsReserved: palletPickAllocations.cartonsReserved,
        cartonsPicked: palletPickAllocations.cartonsPicked, cartonsReleased: palletPickAllocations.cartonsReleased,
        cartonsDamaged: palletPickAllocations.cartonsDamaged, quantityDamaged: palletPickAllocations.quantityDamaged,
        inspectionCaseId: palletPickAllocations.inspectionCaseId,
        pickCondition: palletPickAllocations.pickCondition,
        recoveryRequestId: palletPickAllocations.recoveryApprovalRequestId, status: palletPickAllocations.status,
        listStatus: pickLists.status, pausedAt: pickLists.pausedAt, customerPartyId: pickLists.customerPartyId,
        flowType: pickLists.flowType, deletedAt: pickLists.deletedAt,
      }).from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .where(and(eq(pickLists.id, input.pickListId), isNull(pickListItems.supersededAt), eq(palletPickAllocations.id, input.allocationId)))
        .limit(1).for("update", { of: palletPickAllocations }) as Row[];
      if (!source) return { ok: false as const, errors: ["allocation_not_found"] };
      if (!await damagedDispositionIsComplete(db, source)) return { ok: false as const, errors: ["damaged_pick_requires_disposition"] };
      const [existingRequest] = await db.select({ id: approvalRequests.id, requestNumber: approvalRequests.requestNumber,
        sourceReference: approvalRequests.sourceReference }).from(approvalRequests)
        .where(eq(approvalRequests.idempotencyKey, input.idempotencyKey)).limit(1) as Row[];
      if (existingRequest) {
        if (String(existingRequest.sourceReference) !== input.allocationId) return { ok: false as const, errors: ["idempotency_key_conflict"] };
        return { ok: true as const, requestId: String(existingRequest.id), requestNumber: String(existingRequest.requestNumber) };
      }
      const postDispatchRecovery = source.listStatus === "picked" && await hasApprovedOutboundDisposition(db, input.allocationId);
      if (source.deletedAt || (source.listStatus !== "allocated" && !postDispatchRecovery) || source.pausedAt) return { ok: false as const, errors: [source.pausedAt ? "pick_list_paused" : "invalid_status"] };
      if (source.status !== "short") return { ok: false as const, errors: ["short_pick_required"] };
      if (source.recoveryRequestId) {
        const [previous] = await db.select({ id: approvalRequests.id, requestNumber: approvalRequests.requestNumber,
          idempotencyKey: approvalRequests.idempotencyKey,
          status: approvalRequests.status, sourceReference: approvalRequests.sourceReference, expiryAt: approvalRequests.expiryAt })
          .from(approvalRequests).where(eq(approvalRequests.id, source.recoveryRequestId)).limit(1) as Row[];
        if (previous?.sourceReference === input.allocationId && previous?.idempotencyKey === input.idempotencyKey) {
          return { ok: true as const, requestId: String(previous.id), requestNumber: String(previous.requestNumber) };
        }
        if (previous && ["pending", "approved"].includes(String(previous.status))
          && new Date(previous.expiryAt).getTime() > Date.now()) {
          return { ok: false as const, errors: ["recovery_request_already_open"] };
        }
      }
      const missingCartons = postDispatchRecovery
        ? Number(source.cartonsReleased)
        : Number(source.cartonsReserved) - Number(source.cartonsPicked);
      if (missingCartons <= 0 || Number(source.cartonsReleased) !== missingCartons
          || Number(source.cartonsPicked) + missingCartons !== Number(source.cartonsReserved)) {
        return { ok: false as const, errors: ["short_pick_quantity_unresolved"] };
      }

      const [alternate] = await db.select({ locationAllocationId: palletLocationAllocations.id,
        palletId: palletLocationAllocations.palletUuid, palletCode: pallets.palletId,
        contentId: palletLocationAllocations.palletContentId, itemId: palletLocationAllocations.itemId,
        lotId: palletLocationAllocations.lotId, lotNumber: palletLocationAllocations.lotNumber,
        locationId: palletLocationAllocations.locationId, locationLabel: locations.label,
        spq: palletLocationAllocations.spqSnapshot, cartons: palletLocationAllocations.cartonCount,
        quantity: palletLocationAllocations.quantity, balanceId: lotLocationBalances.id,
        balanceVersion: lotLocationBalances.version, availableUnits: sql<number>`${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted}`,
        availableCartons: sql<number>`GREATEST(0, ${palletLocationAllocations.cartonCount}
          - COALESCE((SELECT SUM(m.cartons_removed) FROM public.pallet_allocation_movements m
            WHERE m.pallet_content_id = ${palletLocationAllocations.palletContentId}
              AND m.location_id = ${palletLocationAllocations.locationId}), 0)
          - COALESCE((SELECT SUM(m.carton_count) FROM public.inbound_pallet_disposition_movements m
            WHERE m.source_pallet_content_id = ${palletLocationAllocations.palletContentId}
              AND m.source_location_id = ${palletLocationAllocations.locationId}), 0)
          + COALESCE((SELECT SUM(c.cartons_delta) FROM public.pallet_count_adjustments c
            WHERE c.pallet_location_allocation_id = ${palletLocationAllocations.id}), 0)
          - COALESCE((SELECT SUM(GREATEST(0, pa.cartons_reserved - pa.cartons_released))
            FROM public.pallet_pick_allocations pa
            WHERE pa.pallet_content_id = ${palletLocationAllocations.palletContentId}
              AND pa.source_location_id = ${palletLocationAllocations.locationId}
              AND pa.status IN ('reserved','picked','short')), 0))`,
        itemCode: items.code, lotStatus: lots.status,
        expiryDate: lots.expiryDate, expiryPolicy: items.expiryPolicy, isPerishable: items.isPerishable,
      }).from(palletLocationAllocations).innerJoin(pallets, eq(pallets.id, palletLocationAllocations.palletUuid))
        .innerJoin(palletContents, eq(palletContents.id, palletLocationAllocations.palletContentId))
        .innerJoin(items, eq(items.id, palletLocationAllocations.itemId)).innerJoin(lots, eq(lots.id, palletLocationAllocations.lotId))
        .innerJoin(locations, eq(locations.id, palletLocationAllocations.locationId))
        .innerJoin(lotLocationBalances, and(eq(lotLocationBalances.lotId, palletLocationAllocations.lotId), eq(lotLocationBalances.locationId, palletLocationAllocations.locationId)))
        .where(and(eq(palletLocationAllocations.id, input.alternatePalletLocationAllocationId), eq(palletContents.itemId, source.itemId),
          eq(lots.itemId, source.itemId), eq(lots.flowType, source.flowType), eq(lots.status, "available"),
          eq(pallets.status, "active"), eq(locations.isActive, true), eq(locations.locationType, "storage"),
          sql`COALESCE(${lots.ownerPartyId}, ${items.defaultSupplierPartyId}) = ${source.customerPartyId}`))
        .limit(1) as Row[];
      if (!alternate || String(alternate.palletId) === String(source.sourcePalletId)
          && String(alternate.locationId) === String(source.sourceLocationId)
          && String(alternate.lotId) === String(source.lotId)) return { ok: false as const, errors: ["alternate_source_invalid"] };
      if (!evaluateExpiry({ lotStatus: String(alternate.lotStatus), expiryDate: alternate.expiryDate == null ? null : String(alternate.expiryDate),
        expiryPolicy: alternate.expiryPolicy as never, isPerishable: alternate.isPerishable === true }).eligible) {
        return { ok: false as const, errors: ["alternate_source_expiry_blocked"] };
      }
      if (Number(alternate.spq) !== Number(source.spq)
          || !canReserveRecoveryCartons(Number(alternate.availableCartons), missingCartons)
          || Number(alternate.availableUnits) < missingCartons * Number(source.spq)) return { ok: false as const, errors: ["alternate_source_unavailable"] };

      const now = new Date();
      const [created] = await db.insert(approvalRequests).values({ idempotencyKey: input.idempotencyKey,
        approvalType: "fifo_override", requestedAction: "short_pick_alternate",
        targetResourceType: "lot_location_balance", targetResourceId: alternate.balanceId,
        targetSnapshot: { item_id: source.itemId, item_code: alternate.itemCode, lot_id: alternate.lotId,
          lot_number: alternate.lotNumber, location_id: alternate.locationId, location_code: alternate.locationLabel,
          requested_qty: String(missingCartons * Number(source.spq)), requested_cartons: missingCartons,
          available_qty_at_request: String(alternate.availableUnits), allocation_version: alternate.balanceVersion,
          flow_type: source.flowType, actor_user_id: permission.context.userId, reason, requested_at: now.toISOString(),
          recovery_type: "short_pick_alternate", pick_list_id: input.pickListId, original_allocation_id: input.allocationId,
          pick_list_item_id: source.pickListItemId, pallet_location_allocation_id: alternate.locationAllocationId,
          pallet_content_id: alternate.contentId, source_pallet_id: alternate.palletId, source_pallet_code: alternate.palletCode,
          source_location_id: alternate.locationId, source_location_label: alternate.locationLabel,
        }, partyId: source.customerPartyId, requesterUserId: permission.context.userId, reason,
        expiryAt: new Date(now.getTime() + 24 * 60 * 60 * 1000), sourceCommand: "requestShortPickAlternate",
        sourceReference: input.allocationId,
      }).returning({ id: approvalRequests.id, requestNumber: approvalRequests.requestNumber });
      await db.update(palletPickAllocations).set({ recoveryApprovalRequestId: created.id, updatedAt: now })
        .where(eq(palletPickAllocations.id, input.allocationId));
      await db.insert(pickListLifecycleEvents).values({ pickListId: input.pickListId, eventType: "alternate_pick_requested",
        reason, phase: "source_pallet_pick", progress: { originalAllocationId: input.allocationId,
          approvalRequestId: created.id, requestedCartons: missingCartons, requestedUnits: missingCartons * Number(source.spq),
          alternatePalletId: alternate.palletCode, alternateLotId: alternate.lotId, alternateLocationId: alternate.locationId },
        actorUserId: permission.context.userId });
      return { ok: true as const, requestId: String(created.id), requestNumber: String(created.requestNumber) };
    });
    if (txResult.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return txResult.value;
  } catch (error) {
    console.error("Short-pick alternate request failed", error);
    return { ok: false, errors: ["unable_to_request_alternate_pick"] };
  }
}

/** Apply one approved alternate, split its demand/source line, and reserve it atomically. */
export async function applyApprovedShortPickAlternate(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; allocationId: string; approvalRequestId: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<ApplyShortRecoveryResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!input.pickListId || !input.allocationId || !input.approvalRequestId) return { ok: false, errors: ["invalid_input"] };
  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [source] = await db.select({ allocationId: palletPickAllocations.id,
        recoveryRequestId: palletPickAllocations.recoveryApprovalRequestId,
        sourceStatus: palletPickAllocations.status, sourceItemId: palletPickAllocations.itemId,
        pickCondition: palletPickAllocations.pickCondition,
        cartonsDamaged: palletPickAllocations.cartonsDamaged, quantityDamaged: palletPickAllocations.quantityDamaged,
        inspectionCaseId: palletPickAllocations.inspectionCaseId,
        sourceLotId: palletPickAllocations.lotId, sourceLocationId: palletPickAllocations.sourceLocationId,
        sourcePalletId: palletPickAllocations.sourcePalletId, sourceContentId: palletPickAllocations.palletContentId,
        sourceSpq: palletPickAllocations.spqSnapshot, sourceCartonsPicked: palletPickAllocations.cartonsPicked,
        sourceCartonsReserved: palletPickAllocations.cartonsReserved,
        pickListItemId: pickListItems.id, pickListId: pickLists.id, listStatus: pickLists.status,
        pausedAt: pickLists.pausedAt, deletedAt: pickLists.deletedAt, customerPartyId: pickLists.customerPartyId,
        sourceCartonsReleased: palletPickAllocations.cartonsReleased,
        flowType: pickLists.flowType,
        itemCode: pickListItems.itemCode, customerItemCode: pickListItems.customerItemCode,
        description: pickListItems.itemDescription, originalLotId: pickListItems.lotId,
        originalLotNumber: pickListItems.lotNumber, originalLocationId: pickListItems.locationId,
        originalLocationLabel: pickListItems.locationLabel, originalQty: pickListItems.qty,
        originalSpq: pickListItems.spq, originalBoxes: pickListItems.numberOfBoxes, unitPrice: pickListItems.unitPrice,
      }).from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .where(and(eq(pickLists.id, input.pickListId), isNull(pickListItems.supersededAt), eq(palletPickAllocations.id, input.allocationId)))
        .limit(1).for("update", { of: palletPickAllocations }) as Row[];
      if (!source) return { ok: false as const, errors: ["allocation_not_found"] };
      if (String(source.recoveryRequestId) === input.approvalRequestId) {
        const [replacement] = await db.select({ id: palletPickAllocations.id, pickListItemId: palletPickAllocations.pickListItemId })
          .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
          .where(and(eq(pickListItems.pickListId, input.pickListId), isNull(pickListItems.supersededAt),
            ne(palletPickAllocations.id, input.allocationId),
            eq(palletPickAllocations.recoveryApprovalRequestId, input.approvalRequestId)))
          .limit(1) as Row[];
        if (replacement) return { ok: true as const, replacementPickListItemId: String(replacement.pickListItemId), alreadyApplied: true };
      }
      const postDispatchRecovery = source.listStatus === "picked" && await hasApprovedOutboundDisposition(db, input.allocationId);
      if (source.deletedAt || (source.listStatus !== "allocated" && !postDispatchRecovery) || source.pausedAt) return { ok: false as const, errors: [source.pausedAt ? "pick_list_paused" : "invalid_status"] };
      if (source.sourceStatus !== "short" || String(source.recoveryRequestId) !== input.approvalRequestId) return { ok: false as const, errors: ["recovery_request_mismatch"] };
      if (!await damagedDispositionIsComplete(db, source)) return { ok: false as const, errors: ["damaged_pick_requires_disposition"] };

      const [request] = await db.select({ id: approvalRequests.id, status: approvalRequests.status,
        approvalType: approvalRequests.approvalType, requestedAction: approvalRequests.requestedAction,
        targetResourceId: approvalRequests.targetResourceId, targetSnapshot: approvalRequests.targetSnapshot,
        partyId: approvalRequests.partyId, expiryAt: approvalRequests.expiryAt,
      }).from(approvalRequests).where(eq(approvalRequests.id, input.approvalRequestId)).limit(1).for("update") as Row[];
      if (!request || request.status !== "approved" || request.approvalType !== "fifo_override"
          || request.requestedAction !== "short_pick_alternate" || new Date(request.expiryAt).getTime() <= Date.now()
          || String(request.partyId) !== String(source.customerPartyId)) return { ok: false as const, errors: ["approval_unavailable"] };
      const snapshot = request.targetSnapshot as Record<string, unknown>;
      const missingCartons = postDispatchRecovery
        ? Number(source.sourceCartonsReleased)
        : Number(source.sourceCartonsReserved) - Number(source.sourceCartonsPicked);
      const split = splitDemandForRecovery(Number(source.originalQty), Number(source.originalBoxes), Number(source.originalSpq), missingCartons);
      if (Number(source.sourceCartonsPicked) + missingCartons !== Number(source.sourceCartonsReserved)
          || split?.originalCartons !== Number(source.sourceCartonsPicked)) {
        return { ok: false as const, errors: ["short_pick_quantity_unresolved"] };
      }
      if (!split || String(snapshot.recovery_type) !== "short_pick_alternate"
          || String(snapshot.pick_list_id) !== input.pickListId
          || String(snapshot.original_allocation_id) !== input.allocationId
          || String(snapshot.pick_list_item_id) !== String(source.pickListItemId)
          || Number(snapshot.requested_cartons) !== missingCartons
          || Number(snapshot.requested_qty) !== split.alternateUnits) return { ok: false as const, errors: ["approval_mismatch"] };

      const locationAllocationId = String(snapshot.pallet_location_allocation_id ?? "");
      const palletContentId = String(snapshot.pallet_content_id ?? "");
      const alternateLotId = String(snapshot.lot_id ?? "");
      const alternateLocationId = String(snapshot.location_id ?? "");
      const alternatePalletId = String(snapshot.source_pallet_id ?? "");
      const [alternate] = await db.select({ locationAllocationId: palletLocationAllocations.id,
        palletId: palletLocationAllocations.palletUuid, palletCode: pallets.palletId,
        contentId: palletLocationAllocations.palletContentId, itemId: palletLocationAllocations.itemId,
        lotId: palletLocationAllocations.lotId, lotNumber: palletLocationAllocations.lotNumber,
        locationId: palletLocationAllocations.locationId, locationLabel: locations.label,
        spq: palletLocationAllocations.spqSnapshot, itemCode: items.code,
        lotStatus: lots.status, balanceId: lotLocationBalances.id, balanceVersion: lotLocationBalances.version,
        expiryDate: lots.expiryDate, expiryPolicy: items.expiryPolicy, isPerishable: items.isPerishable,
        remaining: lotLocationBalances.qtyRemaining, committed: lotLocationBalances.qtyCommitted,
        availableCartons: sql<number>`GREATEST(0, ${palletLocationAllocations.cartonCount}
          - COALESCE((SELECT SUM(m.cartons_removed) FROM public.pallet_allocation_movements m
            WHERE m.pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.location_id = ${palletLocationAllocations.locationId}), 0)
          - COALESCE((SELECT SUM(m.carton_count) FROM public.inbound_pallet_disposition_movements m
            WHERE m.source_pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.source_location_id = ${palletLocationAllocations.locationId}), 0)
          + COALESCE((SELECT SUM(c.cartons_delta) FROM public.pallet_count_adjustments c
            WHERE c.pallet_location_allocation_id = ${palletLocationAllocations.id}), 0)
          - COALESCE((SELECT SUM(GREATEST(0, pa.cartons_reserved - pa.cartons_released)) FROM public.pallet_pick_allocations pa
            WHERE pa.pallet_content_id = ${palletLocationAllocations.palletContentId} AND pa.source_location_id = ${palletLocationAllocations.locationId}
              AND pa.status IN ('reserved','picked','short')), 0))`,
      }).from(palletLocationAllocations).innerJoin(pallets, eq(pallets.id, palletLocationAllocations.palletUuid))
        .innerJoin(palletContents, eq(palletContents.id, palletLocationAllocations.palletContentId))
        .innerJoin(items, eq(items.id, palletLocationAllocations.itemId)).innerJoin(lots, eq(lots.id, palletLocationAllocations.lotId))
        .innerJoin(locations, eq(locations.id, palletLocationAllocations.locationId))
        .innerJoin(lotLocationBalances, and(eq(lotLocationBalances.lotId, palletLocationAllocations.lotId), eq(lotLocationBalances.locationId, palletLocationAllocations.locationId)))
        .where(and(eq(palletLocationAllocations.id, locationAllocationId), eq(palletLocationAllocations.palletContentId, palletContentId),
          eq(palletLocationAllocations.palletUuid, alternatePalletId), eq(palletLocationAllocations.lotId, alternateLotId),
          eq(palletLocationAllocations.locationId, alternateLocationId), eq(palletContents.itemId, source.sourceItemId),
          eq(lots.itemId, source.sourceItemId), eq(lots.flowType, source.flowType), eq(lots.status, "available"),
          eq(pallets.status, "active"), eq(locations.isActive, true), eq(locations.locationType, "storage"),
          sql`COALESCE(${lots.ownerPartyId}, ${items.defaultSupplierPartyId}) = ${source.customerPartyId}`))
        .limit(1).for("update", { of: palletLocationAllocations }) as Row[];
      if (!alternate || String(alternate.balanceId) !== String(request.targetResourceId)
          || Number(alternate.spq) !== Number(source.sourceSpq)
          || Number(alternate.balanceVersion) !== Number(snapshot.allocation_version)
          || Number(alternate.availableCartons) < missingCartons
          || Number(alternate.remaining) - Number(alternate.committed) < split.alternateUnits) return { ok: false as const, errors: ["approval_stale"] };
      if (!evaluateExpiry({ lotStatus: String(alternate.lotStatus), expiryDate: alternate.expiryDate == null ? null : String(alternate.expiryDate),
        expiryPolicy: alternate.expiryPolicy as never, isPerishable: alternate.isPerishable === true }).eligible) {
        return { ok: false as const, errors: ["alternate_source_expiry_blocked"] };
      }

      const [commitment] = await db.select({ id: inventoryCommitments.id, status: inventoryCommitments.status })
        .from(inventoryCommitments).where(eq(inventoryCommitments.pickListId, input.pickListId)).limit(1).for("update") as Row[];
      if (!commitment || commitment.status !== "active") return { ok: false as const, errors: ["commitment_not_active"] };
      const [existingLine] = await db.select({ id: inventoryCommitmentLines.id, status: inventoryCommitmentLines.status,
        qtyCommitted: inventoryCommitmentLines.qtyCommitted })
        .from(inventoryCommitmentLines).where(and(eq(inventoryCommitmentLines.commitmentId, commitment.id),
          eq(inventoryCommitmentLines.pickListItemId, source.pickListItemId))).limit(1).for("update") as Row[];
      const [outboundDisposition] = await db.select({ id: palletAllocationMovements.id })
        .from(palletAllocationMovements).where(and(eq(palletAllocationMovements.palletPickAllocationId, input.allocationId),
          eq(palletAllocationMovements.movementType, "outbound_discrepancy_hold"))).limit(1) as Row[];
      const outboundCommitmentNeedsRebase = Boolean(outboundDisposition && existingLine
        && Number(existingLine.qtyCommitted) === Number(source.originalQty));
      await db.insert(pickListLifecycleEvents).values({ pickListId: input.pickListId, eventType: "alternate_pick_approved",
        reason: "Supervisor-approved alternate source applied.", phase: "source_pallet_pick",
        progress: { originalPickListItemId: source.pickListItemId, originalUnits: split.originalUnits,
          originalBoxes: split.originalCartons,
          approvalRequestId: input.approvalRequestId, alternateUnits: split.alternateUnits }, actorUserId: permission.context.userId });
      if (split.originalUnits > 0) {
        if (!existingLine || existingLine.status !== "active") return { ok: false as const, errors: ["commitment_mismatch"] };
        if (Number(existingLine.qtyCommitted) !== split.originalUnits && !outboundCommitmentNeedsRebase) return { ok: false as const, errors: ["commitment_mismatch"] };
        await db.execute(sql`SELECT set_config('app.pick_list_line_quantity_command', ${JSON.stringify({
          command: "alternate_recovery", actorUserId: permission.context.userId, pickListId: input.pickListId,
          lineId: source.pickListItemId, previousQty: Number(source.originalQty), actualFoundQty: split.originalUnits,
          previousBoxes: Number(source.originalBoxes), actualBoxes: split.originalCartons,
        })}, true)`);
        await db.update(pickListItems).set({ qty: split.originalUnits, numberOfBoxes: split.originalCartons })
          .where(eq(pickListItems.id, source.pickListItemId));
        if (outboundCommitmentNeedsRebase) {
          const released = await db.update(inventoryCommitmentLines).set({ qtyCommitted: split.originalUnits })
            .where(and(eq(inventoryCommitmentLines.id, existingLine.id), eq(inventoryCommitmentLines.qtyCommitted, Number(source.originalQty))))
            .returning({ id: inventoryCommitmentLines.id });
          const sourceBalance = await db.update(lotLocationBalances).set({
            qtyCommitted: sql`${lotLocationBalances.qtyCommitted} - ${split.alternateUnits}`,
            version: sql`${lotLocationBalances.version} + 1`, updatedAt: new Date(),
          }).where(and(eq(lotLocationBalances.lotId, source.sourceLotId), eq(lotLocationBalances.locationId, source.sourceLocationId),
            sql`${lotLocationBalances.qtyCommitted} >= ${split.alternateUnits}`)).returning({ id: lotLocationBalances.id });
          if (!released.length || !sourceBalance.length) throw new Error("commitment_mismatch");
        }
        // The damaged/short quantity has its own immutable inspection movement
        // and child pallet. Rebase the original allocation to the physically
        // retained good cartons so it can be manifested after this approved
        // recovery, without keeping the damaged quantity reserved.
        await db.update(palletPickAllocations).set({
          cartonsReserved: split.originalCartons, quantityReserved: split.originalUnits,
          cartonsReleased: 0, quantityReleased: 0, cartonsDamaged: 0, quantityDamaged: 0,
          inspectionCaseId: null, damagedChildPalletId: null, pickCondition: "good", status: "picked",
          updatedAt: new Date(),
        }).where(eq(palletPickAllocations.id, input.allocationId));
      } else {
        if (existingLine?.status === "active") {
          if (!outboundCommitmentNeedsRebase) return { ok: false as const, errors: ["commitment_mismatch"] };
        }
        await db.execute(sql`SELECT set_config('app.pick_list_line_quantity_command', ${JSON.stringify({
          command: "alternate_recovery", actorUserId: permission.context.userId, pickListId: input.pickListId,
          lineId: source.pickListItemId, previousQty: Number(source.originalQty), actualFoundQty: 0,
          previousBoxes: Number(source.originalBoxes), actualBoxes: 0,
        })}, true)`);
        await db.update(pickListItems).set({ qty: 0, numberOfBoxes: 0 }).where(eq(pickListItems.id, source.pickListItemId));
        if (outboundCommitmentNeedsRebase && existingLine) {
          const released = await db.update(inventoryCommitmentLines).set({ qtyCommitted: 0, status: "released" })
            .where(and(eq(inventoryCommitmentLines.id, existingLine.id), eq(inventoryCommitmentLines.qtyCommitted, Number(source.originalQty))))
            .returning({ id: inventoryCommitmentLines.id });
          const sourceBalance = await db.update(lotLocationBalances).set({
            qtyCommitted: sql`${lotLocationBalances.qtyCommitted} - ${Number(source.originalQty)}`,
            version: sql`${lotLocationBalances.version} + 1`, updatedAt: new Date(),
          }).where(and(eq(lotLocationBalances.lotId, source.sourceLotId), eq(lotLocationBalances.locationId, source.sourceLocationId),
            sql`${lotLocationBalances.qtyCommitted} >= ${Number(source.originalQty)}`)).returning({ id: lotLocationBalances.id });
          if (!released.length || !sourceBalance.length) throw new Error("commitment_mismatch");
        }
        await db.update(palletPickAllocations).set({ status: "voided", updatedAt: new Date() })
          .where(eq(palletPickAllocations.id, input.allocationId));
      }
      await db.update(palletPickAllocations).set({ recoveryAppliedAt: new Date(), updatedAt: new Date() })
        .where(eq(palletPickAllocations.id, input.allocationId));

      // Claim the approval while its snapshot version is still current. The
      // SQL function locks and checks that exact balance version; the CAS
      // increment below then reserves the cartons in this same transaction.
      await db.execute(sql`SELECT public.consume_short_pick_recovery_approval(
        ${input.approvalRequestId}::uuid, ${permission.context.userId}::uuid,
        ${input.pickListId}::uuid, ${input.allocationId}::uuid, ${source.sourceItemId}::uuid,
        ${alternate.lotId}::uuid, ${alternate.locationId}::uuid, ${source.customerPartyId}::uuid,
        ${source.flowType}::public.flow_type, ${split.alternateUnits}::integer,
        ${alternate.balanceId}::uuid, ${Number(snapshot.allocation_version)}::integer
      )`);

      const newLine = (await db.insert(pickListItems).values({ pickListId: input.pickListId,
        itemId: source.sourceItemId, itemCode: source.itemCode, customerItemCode: source.customerItemCode,
        itemDescription: source.description, lotId: alternate.lotId, lotNumber: alternate.lotNumber,
        locationId: alternate.locationId, locationLabel: alternate.locationLabel,
        qty: split.alternateUnits, spq: Number(alternate.spq), numberOfBoxes: split.alternateCartons,
        looseUnitQuantity: 0, packPolicySnapshot: defaultWithdrawalPackPolicy(String(source.flowType) as "vmi" | "trading" | "supplies"),
        unitPrice: source.unitPrice,
      }).returning({ id: pickListItems.id }))[0];
      const [balance] = await db.update(lotLocationBalances).set({
        qtyCommitted: sql`${lotLocationBalances.qtyCommitted} + ${split.alternateUnits}`,
        version: sql`${lotLocationBalances.version} + 1`, updatedAt: new Date(),
      }).where(and(eq(lotLocationBalances.id, alternate.balanceId), eq(lotLocationBalances.version, Number(snapshot.allocation_version)),
        sql`${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted} >= ${split.alternateUnits}`))
        .returning({ id: lotLocationBalances.id });
      // A normal callback return commits withRlsTransaction. Throw here so a
      // CAS miss rolls back the earlier pick-line edits and approval claim.
      if (!balance) throw new Error("approval_stale");
      await db.insert(inventoryCommitmentLines).values({ commitmentId: commitment.id, pickListItemId: newLine.id,
        lotLocationBalanceId: alternate.balanceId, qtyCommitted: split.alternateUnits, status: "active" });
      await db.insert(palletPickAllocations).values({ pickListItemId: newLine.id,
        sourcePalletId: alternate.palletId, palletContentId: alternate.contentId, sourceLocationId: alternate.locationId,
        itemId: source.sourceItemId, lotId: alternate.lotId, itemCodeSnapshot: source.itemCode,
        lotNumberSnapshot: alternate.lotNumber, sourcePalletIdSnapshot: alternate.palletCode,
        locationLabelSnapshot: alternate.locationLabel, spqSnapshot: Number(alternate.spq),
        cartonsReserved: split.alternateCartons, quantityReserved: split.alternateUnits,
        recoveryApprovalRequestId: input.approvalRequestId, reservedByUserId: permission.context.userId,
      });
      return { ok: true as const, replacementPickListItemId: String(newLine.id) };
    });
    if (txResult.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return txResult.value;
  } catch (error) {
    console.error("Applying approved short-pick alternate failed", error);
    return { ok: false, errors: [error instanceof Error ? error.message : "unable_to_apply_alternate_pick"] };
  }
}
