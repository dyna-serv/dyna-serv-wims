"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction, type RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { inventoryCommitments, inventoryCommitmentLines } from "@/lib/db/schema/commitments";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { inspectionCases, inspectionDispositions } from "@/lib/db/schema/transfers";
import { outboundPalletManifests, palletPickAllocations, pickListLifecycleEvents } from "@/lib/db/schema/pallet-pick-canonical";
import { pickCancellationReconciliations, pickCancellationReconciliationLines } from "@/lib/db/schema/pick_cancellation_reconciliations";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any };
type Row = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export type ReconciliationResult = { ok: true; reconciliationId: string } | { ok: false; errors: string[] };
function fail(error: string): { ok: false; errors: string[] } { return { ok: false, errors: [error] }; }

/** Start an audited recount for every physically picked source pallet. */
export async function requestPickCancellationReconciliation(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  reason: string,
  idempotencyKey = randomUUID(),
  deps: RlsTransactionDeps = defaultDeps,
): Promise<ReconciliationResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden");
  if (!pickListId || !reason.trim() || reason.trim().length > 1000 || !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) return fail("invalid_input");
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as Db;
    const [list] = await db.select({ id: pickLists.id, deletedAt: pickLists.deletedAt, status: pickLists.status })
      .from(pickLists).where(eq(pickLists.id, pickListId)).for("update");
    if (!list) return fail("not_found");
    if (list.deletedAt) return fail("pick_list_cancelled");
    if (!["allocated", "picked"].includes(String(list.status))) return fail("invalid_status");
    const [prior] = await db.select({ id: pickCancellationReconciliations.id })
      .from(pickCancellationReconciliations).where(eq(pickCancellationReconciliations.idempotencyKey, idempotencyKey)).limit(1);
    if (prior) return { ok: true as const, reconciliationId: String(prior.id) };
    const [manifest] = await db.select({ id: outboundPalletManifests.id }).from(outboundPalletManifests)
      .where(eq(outboundPalletManifests.pickListId, pickListId)).limit(1);
    if (manifest) return fail("outbound_manifest_exists");
    const allocations = await db.select({ id: palletPickAllocations.id, itemId: palletPickAllocations.itemId,
      lotId: palletPickAllocations.lotId, palletId: palletPickAllocations.sourcePalletId,
      palletSnapshot: palletPickAllocations.sourcePalletIdSnapshot, locationId: palletPickAllocations.sourceLocationId,
      locationSnapshot: palletPickAllocations.locationLabelSnapshot, cartonsPicked: palletPickAllocations.cartonsPicked,
      spqSnapshot: palletPickAllocations.spqSnapshot,
      damagedCartons: palletPickAllocations.cartonsDamaged, inspectionCaseId: palletPickAllocations.inspectionCaseId,
      status: palletPickAllocations.status, condition: palletPickAllocations.pickCondition,
      recoveryAppliedAt: palletPickAllocations.recoveryAppliedAt })
      .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
      .where(and(eq(pickListItems.pickListId, pickListId), isNull(pickListItems.supersededAt))).for("update", { of: palletPickAllocations });
    const picked = (allocations as Row[]).filter((a) => Number(a.cartonsPicked) > 0);
    if (!allocations.length) return fail("no_allocations");
    for (const a of allocations as Row[]) if (Number(a.damagedCartons) > 0) {
      const [caseRow] = await db.select({ status: inspectionCases.status, context: inspectionCases.contextType,
        allocationId: inspectionCases.palletPickAllocationId, heldCartons: inspectionCases.heldCartonCount,
        heldQuantity: inspectionCases.heldQuantity }).from(inspectionCases)
        .where(eq(inspectionCases.id, String(a.inspectionCaseId))).limit(1);
      if (!caseRow || !["passed", "failed"].includes(String(caseRow.status)) || caseRow.context !== "outbound"
          || caseRow.allocationId !== a.id || Number(caseRow.heldCartons) !== Number(a.damagedCartons)
          || Number(caseRow.heldQuantity) !== Number(a.damagedCartons) * Number(a.spqSnapshot)) return fail("damaged_stock_disposition_pending");
      const dispositions = await db.select({ quantity: inspectionDispositions.quantityAffected }).from(inspectionDispositions)
        .where(eq(inspectionDispositions.inspectionCaseId, String(a.inspectionCaseId)));
      if (dispositions.reduce((sum: number, row: Row) => sum + Number(row.quantity), 0) !== Number(a.damagedCartons) * Number(a.spqSnapshot)) return fail("damaged_stock_disposition_pending");
    }
    if ((allocations as Row[]).some((a) => a.condition === "missing" && !a.recoveryAppliedAt)) return fail("missing_source_reconciliation_pending");
    if (!picked.length) {
      const allRows = allocations as Row[];
      const pickStarted = allRows.some((a) => ["short", "picked"].includes(String(a.status)) || a.condition !== "good");
      if (!pickStarted || allRows.some((a) => a.status === "short" && !a.recoveryAppliedAt)) return fail("no_physical_pick_exception_pending");
    }
    const [created] = await db.insert(pickCancellationReconciliations).values({ pickListId, idempotencyKey,
      reason: reason.trim(), requestedByUserId: permission.context.userId }).returning({ id: pickCancellationReconciliations.id });
    if (!created?.id) return fail("reconciliation_unavailable");
    if (picked.length) await db.insert(pickCancellationReconciliationLines).values(picked.map((a) => ({ reconciliationId: String(created.id),
      allocationId: String(a.id), itemId: String(a.itemId), lotId: String(a.lotId), sourcePalletId: String(a.palletId),
      sourcePalletIdSnapshot: String(a.palletSnapshot), sourceLocationId: String(a.locationId),
      sourceLocationLabelSnapshot: String(a.locationSnapshot), cartonsExpectedReturned: Number(a.cartonsPicked) })));
    await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "pick_cancellation_requested",
      reason: reason.trim(), phase: "post_pick_reconciliation", progress: { sourceRows: picked.length }, actorUserId: permission.context.userId });
    return { ok: true as const, reconciliationId: String(created.id) };
  });
  return result.kind === "unauthenticated" ? fail("forbidden") : result.value;
}

/** Record the physical return count for one source row. */
export async function recordPickCancellationCount(resolver: RequestAuthorizationResolver,
  reconciliationId: string, lineId: string, cartonsReturned: number, deps: RlsTransactionDeps = defaultDeps): Promise<ReconciliationResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden");
  if (!Number.isSafeInteger(cartonsReturned) || cartonsReturned < 0) return fail("invalid_count");
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as Db;
    const [rec] = await db.select({ id: pickCancellationReconciliations.id, status: pickCancellationReconciliations.status,
      requester: pickCancellationReconciliations.requestedByUserId }).from(pickCancellationReconciliations)
      .where(eq(pickCancellationReconciliations.id, reconciliationId)).for("update");
    if (!rec) return fail("not_found");
    if (rec.requester !== permission.context.userId || rec.status !== "counting") return fail("invalid_transition");
    const [line] = await db.select({ id: pickCancellationReconciliationLines.id, expected: pickCancellationReconciliationLines.cartonsExpectedReturned })
      .from(pickCancellationReconciliationLines).where(and(eq(pickCancellationReconciliationLines.id, lineId), eq(pickCancellationReconciliationLines.reconciliationId, reconciliationId))).for("update");
    if (!line || cartonsReturned !== Number(line.expected)) return fail("recount_must_match_picked_quantity");
    await db.update(pickCancellationReconciliationLines).set({ cartonsReturned, countedByUserId: permission.context.userId, countedAt: new Date() })
      .where(eq(pickCancellationReconciliationLines.id, lineId));
    return { ok: true as const, reconciliationId };
  });
  return result.kind === "unauthenticated" ? fail("forbidden") : result.value;
}

export async function submitPickCancellationReconciliation(resolver: RequestAuthorizationResolver, reconciliationId: string,
  deps: RlsTransactionDeps = defaultDeps): Promise<ReconciliationResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden");
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as Db;
    const [rec] = await db.select({ id: pickCancellationReconciliations.id, status: pickCancellationReconciliations.status,
      requester: pickCancellationReconciliations.requestedByUserId }).from(pickCancellationReconciliations)
      .where(eq(pickCancellationReconciliations.id, reconciliationId)).for("update");
    if (!rec) return fail("not_found");
    if (rec.requester !== permission.context.userId || rec.status !== "counting") return fail("invalid_transition");
    const lines = await db.select({ expected: pickCancellationReconciliationLines.cartonsExpectedReturned,
      returned: pickCancellationReconciliationLines.cartonsReturned, counter: pickCancellationReconciliationLines.countedByUserId })
      .from(pickCancellationReconciliationLines).where(eq(pickCancellationReconciliationLines.reconciliationId, reconciliationId));
    if (lines.some((line: Row) => Number(line.expected) !== Number(line.returned) || line.counter !== permission.context.userId)) return fail("recount_incomplete");
    await db.update(pickCancellationReconciliations).set({ status: "submitted", submittedAt: new Date(), updatedAt: new Date() })
      .where(eq(pickCancellationReconciliations.id, reconciliationId));
    return { ok: true as const, reconciliationId };
  });
  return result.kind === "unauthenticated" ? fail("forbidden") : result.value;
}

export async function reviewPickCancellationReconciliation(resolver: RequestAuthorizationResolver, reconciliationId: string,
  decision: "approved" | "rejected", reason: string, deps: RlsTransactionDeps = defaultDeps): Promise<ReconciliationResult> {
  const permission = await requirePermission(resolver, "cycle_count.review");
  if (permission.kind !== "authorized") return fail("forbidden");
  if (!reason.trim() || reason.trim().length > 1000) return fail("review_reason_required");
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as Db;
    const [rec] = await db.select({ id: pickCancellationReconciliations.id, status: pickCancellationReconciliations.status,
      requester: pickCancellationReconciliations.requestedByUserId }).from(pickCancellationReconciliations)
      .where(eq(pickCancellationReconciliations.id, reconciliationId)).for("update");
    if (!rec) return fail("not_found");
    if (rec.status !== "submitted") return fail("invalid_transition");
    if (rec.requester === permission.context.userId) return fail("independent_review_required");
    await db.update(pickCancellationReconciliations).set({ status: decision, reviewedByUserId: permission.context.userId,
      reviewedAt: new Date(), reviewReason: reason.trim(), updatedAt: new Date() }).where(eq(pickCancellationReconciliations.id, reconciliationId));
    return { ok: true as const, reconciliationId };
  });
  return result.kind === "unauthenticated" ? fail("forbidden") : result.value;
}

export async function postPickCancellationReconciliation(resolver: RequestAuthorizationResolver, reconciliationId: string,
  deps: RlsTransactionDeps = defaultDeps): Promise<ReconciliationResult> {
  const permission = await requirePermission(resolver, "cycle_count.review");
  if (permission.kind !== "authorized") return fail("forbidden");
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as Db;
    const [rec] = await db.select({ id: pickCancellationReconciliations.id, pickListId: pickCancellationReconciliations.pickListId,
      status: pickCancellationReconciliations.status, reviewer: pickCancellationReconciliations.reviewedByUserId })
      .from(pickCancellationReconciliations).where(eq(pickCancellationReconciliations.id, reconciliationId)).for("update");
    if (!rec) return fail("not_found");
    if (rec.status === "posted") return { ok: true as const, reconciliationId };
    if (rec.status !== "approved" || rec.reviewer !== permission.context.userId) return fail("approved_reviewer_required");
    const [list] = await db.select({ id: pickLists.id, deletedAt: pickLists.deletedAt, commitmentId: inventoryCommitments.id,
      status: inventoryCommitments.status }).from(pickLists).innerJoin(inventoryCommitments, eq(inventoryCommitments.pickListId, pickLists.id))
      .where(eq(pickLists.id, String(rec.pickListId))).for("update", { of: pickLists });
    if (!list || list.deletedAt) return fail("pick_list_unavailable");
    const [manifest] = await db.select({ id: outboundPalletManifests.id }).from(outboundPalletManifests)
      .where(eq(outboundPalletManifests.pickListId, String(rec.pickListId))).limit(1);
    if (manifest) return fail("outbound_manifest_exists");
    const lines = await db.select({ allocationId: pickCancellationReconciliationLines.allocationId,
      expected: pickCancellationReconciliationLines.cartonsExpectedReturned, returned: pickCancellationReconciliationLines.cartonsReturned })
      .from(pickCancellationReconciliationLines).where(eq(pickCancellationReconciliationLines.reconciliationId, reconciliationId));
    if (lines.some((line: Row) => Number(line.expected) !== Number(line.returned))) return fail("recount_incomplete");
    const countAllocIds = lines.map((line: Row) => String(line.allocationId));
    const allocations = await db.select({ id: palletPickAllocations.id, picked: palletPickAllocations.cartonsPicked,
      status: palletPickAllocations.status, inspectionCaseId: palletPickAllocations.inspectionCaseId,
      damaged: palletPickAllocations.cartonsDamaged, condition: palletPickAllocations.pickCondition,
      spqSnapshot: palletPickAllocations.spqSnapshot,
      recoveryAppliedAt: palletPickAllocations.recoveryAppliedAt }).from(palletPickAllocations)
      .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
      .where(and(eq(pickListItems.pickListId, String(rec.pickListId)), isNull(pickListItems.supersededAt))).for("update", { of: palletPickAllocations });
    if (!allocations.length || (allocations as Row[]).some((a) => !["reserved", "picked", "short"].includes(String(a.status)))) return fail("allocation_changed");
    const allocationIds = (allocations as Row[]).map((a) => String(a.id));
    if (countAllocIds.some((id: string) => !allocationIds.includes(id))) return fail("allocation_changed");
    if ((allocations as Row[]).some((a) => Number(a.picked) > 0 && !countAllocIds.includes(String(a.id)))) return fail("recount_incomplete");
    if ((allocations as Row[]).some((a) => a.condition === "missing" && !a.recoveryAppliedAt)) return fail("missing_source_reconciliation_pending");
    for (const a of allocations as Row[]) if (Number(a.damaged) > 0) {
      const [caseRow] = await db.select({ status: inspectionCases.status, context: inspectionCases.contextType,
        allocationId: inspectionCases.palletPickAllocationId, heldCartons: inspectionCases.heldCartonCount,
        heldQuantity: inspectionCases.heldQuantity }).from(inspectionCases).where(eq(inspectionCases.id, String(a.inspectionCaseId))).limit(1);
      if (!caseRow || !["passed", "failed"].includes(String(caseRow.status)) || caseRow.context !== "outbound"
          || caseRow.allocationId !== a.id || Number(caseRow.heldCartons) !== Number(a.damaged)
          || Number(caseRow.heldQuantity) !== Number(a.damaged) * Number(a.spqSnapshot)) return fail("damaged_stock_disposition_pending");
      const dispositions = await db.select({ quantity: inspectionDispositions.quantityAffected }).from(inspectionDispositions)
        .where(eq(inspectionDispositions.inspectionCaseId, String(a.inspectionCaseId)));
      if (dispositions.reduce((sum: number, row: Row) => sum + Number(row.quantity), 0) !== Number(a.damaged) * Number(a.spqSnapshot)) return fail("damaged_stock_disposition_pending");
    }
    const commitments = await db.select({ id: inventoryCommitmentLines.id, balanceId: inventoryCommitmentLines.lotLocationBalanceId,
      qty: inventoryCommitmentLines.qtyCommitted }).from(inventoryCommitmentLines)
      .where(and(eq(inventoryCommitmentLines.commitmentId, String(list.commitmentId)), eq(inventoryCommitmentLines.status, "active")))
      .for("update", { of: inventoryCommitmentLines });
    for (const line of commitments as Row[]) {
      const [balance] = await db.select({ id: lotLocationBalances.id, committed: lotLocationBalances.qtyCommitted, version: lotLocationBalances.version })
        .from(lotLocationBalances).where(eq(lotLocationBalances.id, String(line.balanceId))).for("update");
      if (!balance || Number(balance.committed) < Number(line.qty)) return fail("reservation_changed");
      await db.update(lotLocationBalances).set({ qtyCommitted: Number(balance.committed) - Number(line.qty), version: Number(balance.version) + 1, updatedAt: new Date() })
        .where(eq(lotLocationBalances.id, String(balance.id)));
      await db.update(inventoryCommitmentLines).set({ status: "released", updatedAt: new Date() }).where(eq(inventoryCommitmentLines.id, String(line.id)));
    }
    if (allocationIds.length) await db.update(palletPickAllocations).set({ status: "voided", updatedAt: new Date() }).where(inArray(palletPickAllocations.id, allocationIds));
    await db.update(inventoryCommitments).set({ status: "released", releasedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(inventoryCommitments.id, String(list.commitmentId)), eq(inventoryCommitments.status, "active")));
    await db.update(pickLists).set({ deletedAt: new Date(), updatedAt: new Date(), pausedAt: null, pausedByUserId: null,
      pauseReason: null, pausedPhase: null, pauseProgress: null }).where(and(eq(pickLists.id, String(rec.pickListId)), isNull(pickLists.deletedAt)));
    await db.update(pickCancellationReconciliations).set({ status: "posted", postedAt: new Date(), updatedAt: new Date() })
      .where(eq(pickCancellationReconciliations.id, reconciliationId));
    await db.insert(pickListLifecycleEvents).values({ pickListId: String(rec.pickListId), eventType: "pick_cancellation_posted",
      phase: "post_pick_reconciliation", reason: "Supervisor approved exact physical return recount.",
      progress: { allocationsReconciled: allocationIds.length, physicalReturnCounts: countAllocIds.length, commitmentsReleased: commitments.length }, actorUserId: permission.context.userId });
    return { ok: true as const, reconciliationId };
  });
  return result.kind === "unauthenticated" ? fail("forbidden") : result.value;
}
