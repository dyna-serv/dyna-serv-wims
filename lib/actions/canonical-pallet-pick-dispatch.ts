"use server";

import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { palletPickAllocations, outboundPalletManifests, outboundPalletManifestLines, outboundPalletManifestSources, outboundPalletObservations, outboundPalletObservationEvents, outboundPalletDiscrepancies } from "@/lib/db/schema/pallet-pick-canonical";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { validateCreateRequest } from "@/lib/approval/request-validation";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents, palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { locations } from "@/lib/db/schema/locations";
import { palletAllocationMovements, palletLocationAllocations } from "@/lib/db/schema/pallet_allocations";
import { outboundPalletStagingContents } from "@/lib/db/schema/outbound-staged-content";
import { isOutboundSourceCartonCountConserved, remainingPickableCartons } from "@/lib/withdrawal/pallet-pick-conservation";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";
import { currentApprovedPickListReview } from "@/lib/approval/pick-list-review-state";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any; execute: (...args: any[]) => any };
export type CanonicalPalletResult = { ok: true; pickedCartons: number; remainingDemand: number; palletId?: string; observationState?: "matched" | "mismatch"; discrepancyId?: string; approvalRequestId?: string } | { ok: false; code: string; message: string; nextAction: string };

function fail(code: string, message: string, nextAction: string): CanonicalPalletResult { return { ok: false, code, message, nextAction }; }

export async function resetRejectedPickForCorrection(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  deps: RlsTransactionDeps = defaultDeps,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, code: "network_restricted" };
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as Db;
    const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt })
      .from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update");
    if (!list || list.status !== "needs_revision") return { ok: false as const, code: "invalid_transition" };
    if (list.pausedAt) return { ok: false as const, code: "pick_list_paused" };

    const [latestReview] = await db.select({ id: approvalRequests.id, status: approvalRequests.status })
      .from(approvalRequests)
      .where(and(eq(approvalRequests.targetResourceType, "pick_lists"), eq(approvalRequests.targetResourceId, pickListId), eq(approvalRequests.approvalType, "pick_list_dispatch_review")))
      .orderBy(sql`${approvalRequests.createdAt} DESC`, sql`${approvalRequests.id} DESC`).limit(1).for("update");
    if (!latestReview || latestReview.status !== "rejected") return { ok: false as const, code: "rejected_review_required" };

    const [manifest] = await db.select({ id: outboundPalletManifests.id }).from(outboundPalletManifests)
      .where(and(eq(outboundPalletManifests.pickListId, pickListId), ne(outboundPalletManifests.status, "void"))).limit(1).for("update");
    if (manifest) return { ok: false as const, code: "outbound_manifest_exists" };

    const allocations = await db.select({ allocation: palletPickAllocations, content: palletContents, pallet: pallets })
      .from(palletPickAllocations)
      .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
      .innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
      .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
      .where(eq(pickListItems.pickListId, pickListId)).for("update", { of: palletPickAllocations, palletContents });

    const restoreByContent = new Map<string, { content: typeof palletContents.$inferSelect; cartons: number; units: number; palletId: string }>();
    for (const row of allocations) {
      const cartons = Number(row.allocation.cartonsPicked);
      const units = Number(row.allocation.quantityPicked);
      if (cartons < 0 || units < 0 || units !== cartons * Number(row.allocation.spqSnapshot)) {
        return { ok: false as const, code: "picked_quantity_mismatch" };
      }
      if (!cartons) continue;
      const prior = restoreByContent.get(row.content.id);
      restoreByContent.set(row.content.id, {
        content: row.content,
        cartons: (prior?.cartons ?? 0) + cartons,
        units: (prior?.units ?? 0) + units,
        palletId: row.pallet.id,
      });
    }
    for (const { content, cartons, units } of restoreByContent.values()) {
      const remainingCartons = Number(content.remainingCartonCount) + cartons;
      const remainingUnits = Number(content.remainingQuantity) + units;
      if (remainingCartons > Number(content.cartonCount) || remainingUnits > Number(content.quantity)) {
        return { ok: false as const, code: "source_content_changed" };
      }
    }

    await db.execute(sql`SELECT set_config('app.pallet_pick_commit', 'on', true)`);
    for (const [contentId, restored] of restoreByContent) {
      await db.update(palletContents).set({
        remainingCartonCount: Number(restored.content.remainingCartonCount) + restored.cartons,
        remainingQuantity: Number(restored.content.remainingQuantity) + restored.units,
        updatedAt: new Date(),
      }).where(eq(palletContents.id, contentId));
    }
    for (const row of allocations) {
      if (Number(row.allocation.cartonsPicked) > 0) {
        await db.insert(palletEvents).values({ palletId: row.pallet.id, eventType: "picked", actorUserId: permission.context.userId,
          eventData: { action: "dispatch_rejection_reversed_for_correction", pickListId, allocationId: row.allocation.id,
            rejectedReviewId: latestReview.id, restoredCartons: row.allocation.cartonsPicked, restoredUnits: row.allocation.quantityPicked } });
      }
      await db.update(palletPickAllocations).set({ cartonsPicked: 0, quantityPicked: 0, pickedAt: null, pickedByUserId: null,
        status: Number(row.allocation.cartonsReleased ?? 0) > 0 ? "short" : "reserved", updatedAt: new Date() })
        .where(eq(palletPickAllocations.id, row.allocation.id));
    }
    return { ok: true as const };
  });
  if (result.kind === "unauthenticated") return { ok: false, code: "forbidden" };
  revalidatePath(`/pick-lists/${pickListId}`);
  revalidatePath(`/pick-lists/${pickListId}/details`);
  revalidatePath(`/pick-lists/${pickListId}/pick/pallets`);
  revalidatePath("/pick-lists");
  revalidatePath("/outgoing");
  return result.value;
}

export async function openCanonicalOutboundDiscrepancy(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; manifestLineId: string; manifestSourceId: string; operationRequestId: string; condition: "missing" | "damaged" | "wrong_lot" | "extra"; reason: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot open an outbound source discrepancy.", "Ask a supervisor for dispatch access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Discrepancy evidence needs the warehouse network.", "Reconnect and retry the same source-pallet observation.");
  if (!input.reason.trim() || !/^[0-9a-f-]{36}$/i.test(input.operationRequestId ?? "")) return fail("invalid_discrepancy", "A reason and unique request ID are required.", "Explain the observed source-pallet discrepancy and retry the same request.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [prior] = await db.select({ id: outboundPalletDiscrepancies.id, approvalRequestId: outboundPalletDiscrepancies.approvalRequestId })
        .from(outboundPalletDiscrepancies).where(eq(outboundPalletDiscrepancies.operationRequestId, input.operationRequestId)).limit(1);
      if (prior) return { ok: true as const, pickedCartons: 0, remainingDemand: 0, discrepancyId: prior.id, approvalRequestId: prior.approvalRequestId ?? undefined };
      const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, input.pickListId)).limit(1).for("update");
      if (!list || list.status !== "for_dispatch") return fail("pick_list_unavailable", "This pick list is not approved for dispatch.", "Return to the Pick List queue and review its current approval status.");
      if (list.pausedAt) return fail("pick_list_paused", "This pick list is paused. No discrepancy was opened.", "Resume the pick list before continuing dispatch verification.");
      const [line] = await db.select({ line: outboundPalletManifestLines, manifest: outboundPalletManifests })
        .from(outboundPalletManifestLines).innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
        .where(and(eq(outboundPalletManifestLines.id, input.manifestLineId), eq(outboundPalletManifests.pickListId, input.pickListId))).limit(1).for("update");
      if (!line || !["verified", "frozen"].includes(line.manifest.status)) return fail("manifest_unavailable", "The frozen outbound manifest line is unavailable.", "Refresh and scan the outbound Pallet ID before recording its source discrepancy.");
      const [source] = await db.select({ source: outboundPalletManifestSources, allocation: palletPickAllocations, pallet: pallets, content: palletContents, location: locations })
        .from(outboundPalletManifestSources).innerJoin(palletPickAllocations, eq(palletPickAllocations.id, outboundPalletManifestSources.palletPickAllocationId))
        .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId)).innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
        .innerJoin(locations, eq(locations.id, palletPickAllocations.sourceLocationId))
        .where(and(eq(outboundPalletManifestSources.id, input.manifestSourceId), eq(outboundPalletManifestSources.manifestLineId, line.line.id))).limit(1).for("update");
      if (!source || source.allocation.sourcePalletId !== source.pallet.id || source.allocation.palletContentId !== source.content.id || source.allocation.sourceLocationId !== source.location.id) return fail("source_provenance_mismatch", "The manifest source no longer matches its pallet, content, and location.", "Keep dispatch blocked and ask a supervisor to verify the source provenance.");
      const discrepancyId = randomUUID();
      // The case reconciles the full allocation reservation. The frozen
      // manifest source is only the picked subset; the recount also accounts
      // for good cartons that remain at the source pallet.
      await db.insert(outboundPalletDiscrepancies).values({ id: discrepancyId, operationRequestId: input.operationRequestId, manifestLineId: line.line.id, manifestSourceId: source.source.id, allocationId: source.allocation.id, sourcePalletId: source.pallet.id, palletContentId: source.content.id, sourceLocationId: source.allocation.sourceLocationId, sourceContentUpdatedAt: source.content.updatedAt, sourceAllocationUpdatedAt: source.allocation.updatedAt, spqSnapshot: source.allocation.spqSnapshot, expectedCartons: source.allocation.cartonsReserved, expectedQuantity: source.allocation.quantityReserved, condition: input.condition, openedByUserId: permission.context.userId });
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, discrepancyId };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and reload the manifest.") : result.value;
  } catch (error) {
    console.error("Outbound source discrepancy open failed", error);
    return fail("discrepancy_not_opened", "The source discrepancy was not opened.", "Refresh the manifest and retry the same request ID.");
  }
}

export async function recordCanonicalOutboundSourceRecount(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; discrepancyId: string; operationRequestId: string; goodCartons: number; pickedCartons: number; damagedCartons: number; missingCartons: number; reason: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot record a source-pallet recount.", "Ask a supervisor for dispatch access.");
  if (!/^[0-9a-f-]{36}$/i.test(input.operationRequestId ?? "") || !input.reason.trim()) return fail("invalid_recount", "Whole-carton counts, a reason, and a unique request ID are required.", "Recount this exact source pallet and enter good, damaged, and missing cartons.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [prior] = await db.select({ discrepancyId: outboundPalletDiscrepancies.id, goodCartons: outboundPalletDiscrepancies.goodCartons, pickedCartons: outboundPalletDiscrepancies.pickedCartons, damagedCartons: outboundPalletDiscrepancies.damagedCartons, missingCartons: outboundPalletDiscrepancies.missingCartons }).from(outboundPalletDiscrepancies).where(eq(outboundPalletDiscrepancies.recountRequestId, input.operationRequestId)).limit(1);
      if (prior) return prior.discrepancyId === input.discrepancyId && Number(prior.goodCartons) === input.goodCartons && Number(prior.pickedCartons) === input.pickedCartons && Number(prior.damagedCartons) === input.damagedCartons && Number(prior.missingCartons) === input.missingCartons ? { ok: true as const, pickedCartons: input.goodCartons, remainingDemand: 0 } : fail("request_conflict", "This recount request ID was already used for different evidence.", "Refresh the discrepancy and create a new recount request.");
      const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, input.pickListId)).limit(1).for("update");
      if (!list || list.status !== "for_dispatch") return fail("pick_list_unavailable", "This pick list is no longer approved for dispatch.", "Refresh and review the current approval state.");
      if (list.pausedAt) return fail("pick_list_paused", "This pick list is paused. The recount was not recorded.", "Resume the pick list before continuing.");
      const [caseRow] = await db.select().from(outboundPalletDiscrepancies).where(and(eq(outboundPalletDiscrepancies.id, input.discrepancyId), eq(outboundPalletDiscrepancies.status, "open"))).limit(1).for("update");
      if (!caseRow) return fail("discrepancy_unavailable", "This discrepancy is no longer open for recount.", "Refresh the case and follow its current review status.");
      if (!isOutboundSourceCartonCountConserved({ cartonsReserved: caseRow.expectedCartons, goodCartons: input.goodCartons, pickedCartons: input.pickedCartons, damagedCartons: input.damagedCartons, missingCartons: input.missingCartons, spq: caseRow.spqSnapshot })) return fail("carton_count_unconserved", "Good, damaged, and missing cartons must account for the reservation; picked cartons must be included in good.", "Recount the exact source pallet and correct the carton totals before submitting for review.");
      const [source] = await db.select({ allocation: palletPickAllocations, content: palletContents, pallet: pallets })
        .from(palletPickAllocations).innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId)).innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
        .where(eq(palletPickAllocations.id, caseRow.allocationId)).limit(1).for("update");
      if (!source || source.allocation.sourcePalletId !== caseRow.sourcePalletId || source.allocation.palletContentId !== caseRow.palletContentId || source.allocation.sourceLocationId !== caseRow.sourceLocationId || source.content.updatedAt.getTime() !== caseRow.sourceContentUpdatedAt.getTime() || source.allocation.updatedAt.getTime() !== caseRow.sourceAllocationUpdatedAt.getTime()) return fail("stale_source", "The source pallet, content, location, or allocation changed after the discrepancy was opened.", "Keep the case blocked and ask a supervisor to open a fresh source-specific review.");
      const quantity = input.goodCartons * caseRow.spqSnapshot;
      const approvalRequestId = randomUUID();
      const snapshot = { discrepancy_id: caseRow.id, discrepancy_version: caseRow.version + 1, manifest_line_id: caseRow.manifestLineId, manifest_source_id: caseRow.manifestSourceId, allocation_id: caseRow.allocationId, source_pallet_id: caseRow.sourcePalletId, source_pallet_label: source.pallet.palletId, pallet_content_id: caseRow.palletContentId, source_location_id: caseRow.sourceLocationId, source_content_updated_at: source.content.updatedAt.toISOString(), source_allocation_updated_at: source.allocation.updatedAt.toISOString(), spq_snapshot: caseRow.spqSnapshot, expected_cartons: caseRow.expectedCartons, expected_quantity: caseRow.expectedQuantity, recounted_cartons: input.goodCartons, recounted_quantity: quantity, good_cartons: input.goodCartons, picked_cartons: input.pickedCartons, damaged_cartons: input.damagedCartons, missing_cartons: input.missingCartons, condition: input.damagedCartons > 0 ? "damaged" : input.missingCartons > 0 ? "missing" : caseRow.condition, opened_by_user_id: caseRow.openedByUserId, recounted_by_user_id: permission.context.userId };
      const approvalValidation = validateCreateRequest({ type: "outbound_source_discrepancy", idempotency_key: `OUTBOUND-DISCREPANCY-${input.operationRequestId}`, reason: input.reason.trim(), target_snapshot: snapshot });
      if (!approvalValidation.ok) return fail("approval_snapshot_invalid", "The source-pallet recount could not be submitted for independent review.", "Refresh the discrepancy and recount the exact Pallet ID, content, and location.");
      await db.insert(approvalRequests).values({ id: approvalRequestId, idempotencyKey: `OUTBOUND-DISCREPANCY-${input.operationRequestId}`, approvalType: "outbound_source_discrepancy", requestedAction: "resolve_outbound_source_discrepancy", targetResourceType: "outbound_pallet_discrepancies", targetResourceId: caseRow.id, targetSnapshot: snapshot, requesterUserId: permission.context.userId, reason: input.reason.trim(), expiryAt: new Date(Date.now() + 24 * 60 * 60 * 1000), sourceCommand: "recount_outbound_source_discrepancy", sourceReference: caseRow.id });
      await db.update(outboundPalletDiscrepancies).set({ observedCartons: input.goodCartons, observedQuantity: quantity, goodCartons: input.goodCartons, pickedCartons: input.pickedCartons, damagedCartons: input.damagedCartons, missingCartons: input.missingCartons, condition: input.damagedCartons > 0 ? "damaged" : input.missingCartons > 0 ? "missing" : caseRow.condition, recountByUserId: permission.context.userId, recountedAt: new Date(), recountReason: input.reason.trim(), recountRequestId: input.operationRequestId, approvalRequestId, status: "recounted", version: caseRow.version + 1, updatedAt: new Date() }).where(eq(outboundPalletDiscrepancies.id, caseRow.id));
      return { ok: true as const, pickedCartons: input.goodCartons, remainingDemand: 0, discrepancyId: caseRow.id, approvalRequestId };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and reload the discrepancy.") : result.value;
  } catch (error) {
    console.error("Outbound source recount failed", error);
    return fail("recount_not_recorded", "The source-pallet recount was not recorded.", "Refresh the discrepancy and retry the same request ID.");
  }
}

export async function resolveCanonicalOutboundSourceDiscrepancy(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; discrepancyId: string; operationRequestId: string; reason: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot resolve an outbound source discrepancy.", "Ask a supervisor for dispatch access.");
  if (!/^[0-9a-f-]{36}$/i.test(input.operationRequestId ?? "") || !input.reason.trim()) return fail("invalid_resolution", "A unique request ID and resolution reason are required.", "Explain the verified same-source reconciliation and retry.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [replay] = await db.select({ id: outboundPalletDiscrepancies.id, status: outboundPalletDiscrepancies.status }).from(outboundPalletDiscrepancies).where(eq(outboundPalletDiscrepancies.resolutionRequestId, input.operationRequestId)).limit(1);
      if (replay) return replay.id === input.discrepancyId && replay.status === "resolved" ? { ok: true as const, pickedCartons: 0, remainingDemand: 0, discrepancyId: replay.id } : fail("request_conflict", "This resolution request ID was already used.", "Refresh the discrepancy and use a new request ID.");
      const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, input.pickListId)).limit(1).for("update");
      if (!list || list.status !== "for_dispatch") return fail("pick_list_unavailable", "This pick list is no longer approved for dispatch.", "Refresh and review the current approval state.");
      if (list.pausedAt) return fail("pick_list_paused", "This pick list is paused. The discrepancy was not resolved.", "Resume the pick list before continuing.");
      const [caseRow] = await db.select().from(outboundPalletDiscrepancies).where(and(eq(outboundPalletDiscrepancies.id, input.discrepancyId), eq(outboundPalletDiscrepancies.status, "approved"))).limit(1).for("update");
      if (!caseRow) return fail("approval_required", "The discrepancy has no current independent approval.", "Ask an authorized recovery reviewer to approve the exact recount before resolving it.");
      if (caseRow.condition !== "missing" || caseRow.observedCartons !== caseRow.expectedCartons || caseRow.observedQuantity !== caseRow.expectedQuantity) return fail("recovery_path_required", "This count does not prove an unchanged same-source quantity.", "Keep the discrepancy blocked and use the approved damage, alternate, wrong-lot, or provenance recovery path.");
      const [source] = await db.select({ allocation: palletPickAllocations, content: palletContents, pallet: pallets })
        .from(palletPickAllocations).innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId)).innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
        .where(eq(palletPickAllocations.id, caseRow.allocationId)).limit(1).for("update");
      if (!source || source.allocation.sourcePalletId !== caseRow.sourcePalletId || source.allocation.palletContentId !== caseRow.palletContentId || source.allocation.sourceLocationId !== caseRow.sourceLocationId || source.content.updatedAt.getTime() !== caseRow.sourceContentUpdatedAt.getTime() || source.allocation.updatedAt.getTime() !== caseRow.sourceAllocationUpdatedAt.getTime()) return fail("stale_source", "The source pallet or allocation changed after recount or approval.", "Keep this case open and ask a supervisor to review a fresh source-pallet count.");
      if (!caseRow.approvalRequestId) return fail("approval_required", "The exact source recount has no linked approval request.", "Request independent recovery review before resolving the discrepancy.");
      await db.execute(sql`SELECT public.consume_outbound_source_discrepancy_approval(${caseRow.approvalRequestId}, ${caseRow.id}, ${caseRow.version})`);
      await db.execute(sql`SELECT set_config('app.outbound_discrepancy_resolve', 'on', true)`);
      await db.update(outboundPalletDiscrepancies).set({ status: "resolved", resolutionRequestId: input.operationRequestId, resolvedByUserId: permission.context.userId, resolvedAt: new Date(), resolutionReason: input.reason.trim(), version: caseRow.version + 1, updatedAt: new Date() }).where(eq(outboundPalletDiscrepancies.id, caseRow.id));
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, discrepancyId: caseRow.id };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and reload the discrepancy.") : result.value;
  } catch (error) {
    console.error("Outbound source discrepancy resolution failed", error);
    return fail("resolution_not_recorded", "The source discrepancy remains unresolved.", "Refresh and confirm the latest approval, recount, and source allocation.");
  }
}

export async function applyCanonicalOutboundPhysicalDisposition(
  resolver: RequestAuthorizationResolver,
  input: { discrepancyId: string; approvalRequestId: string; expectedVersion: number; operationRequestId: string; inspectionLocationId: string | null; reason: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot apply the approved outbound disposition.", "Ask a supervisor for dispatch access.");
  if (!/^[0-9a-f-]{36}$/i.test(input.operationRequestId ?? "") || !input.reason.trim()) return fail("invalid_resolution", "A unique request ID and reason are required.", "Confirm the approved source-pallet disposition and retry.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      await db.execute(sql`SELECT public.apply_outbound_source_physical_disposition(
        ${input.discrepancyId}::uuid, ${input.approvalRequestId}::uuid, ${input.expectedVersion}::integer,
        ${input.operationRequestId}::uuid, ${input.inspectionLocationId}::uuid, ${input.reason.trim()}
      )`);
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, discrepancyId: input.discrepancyId };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and reload the discrepancy.") : result.value;
  } catch (error) {
    console.error("Outbound physical disposition failed", error);
    return fail("physical_disposition_not_recorded", "The approved source disposition was not applied. Inventory and reservations were rolled back.", "Refresh the discrepancy and ask a supervisor to review the exact source pallet.");
  }
}

export async function recordCanonicalPalletPick(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; allocationId: string; operationRequestId: string; actualCartons: number; outcome: "picked" | "short" | "damaged"; reason?: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot record picks for this list.", "Ask a supervisor for access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Pallet picking is restricted to the warehouse network.", "Reconnect to approved warehouse Wi-Fi and retry.");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.operationRequestId ?? "")) return fail("request_id_required", "A unique pick request ID is required.", "Refresh the pick panel and retry the same submitted request.");
  if (!Number.isInteger(input.actualCartons) || input.actualCartons < 0) return fail("invalid_observation", "A whole-carton quantity is required.", "Enter the quantity physically confirmed at this source pallet.");
  if ((input.outcome !== "picked" || input.actualCartons === 0) && !input.reason?.trim()) return fail("reason_required", "A reason is required for a short or damaged observation.", "Select the observed exception reason and keep this allocation blocked.");

  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ allocation: palletPickAllocations, listStatus: pickLists.status, pausedAt: pickLists.pausedAt,
        pallet: pallets, content: palletContents, locationActive: locations.isActive,
        locationAllocationId: palletLocationAllocations.id,
        legacyDirectLocation: sql<boolean>`(${pallets.locationId} = ${palletPickAllocations.sourceLocationId} AND NOT EXISTS (
          SELECT 1 FROM pallet_location_allocations existing_location
          WHERE existing_location.pallet_uuid = ${pallets.id}
        ))` })
        .from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
        .innerJoin(locations, eq(locations.id, palletPickAllocations.sourceLocationId))
        .innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
        .leftJoin(palletLocationAllocations, and(
          eq(palletLocationAllocations.palletUuid, pallets.id),
          eq(palletLocationAllocations.palletContentId, palletContents.id),
          eq(palletLocationAllocations.locationId, palletPickAllocations.sourceLocationId),
        ))
        .where(and(eq(palletPickAllocations.id, input.allocationId), eq(pickListItems.pickListId, input.pickListId)))
        .limit(1).for("update", { of: [palletPickAllocations, palletContents, pallets] });
      const row = rows[0];
      if (!row) return fail("allocation_not_found", "This source pallet is not assigned to the pick list.", "Refresh the pick list or ask a supervisor to review the source allocation.");
      if (row.listStatus !== "for_picking" && row.listStatus !== "needs_revision") return fail("invalid_transition", "This Pick List is not open for picking.", "Wait for picking approval or review its current approval status.");
      const a = row.allocation;
      if (!(await currentApprovedPickListReview(db, input.pickListId, "pick_list_initial_review"))) {
        return fail("initial_approval_required", "Supervisor approval is required before picking this list.", "Open the Pick List approval checkpoint and wait for an authorized supervisor.");
      }
      if (a.status === "short" && Number(a.cartonsReleased ?? 0) <= 0) {
        return fail("physical_recovery_required", "A short source allocation must be reconciled before picking resumes.", "Ask a supervisor to finish the recount and source disposition first.");
      }
      if (a.status === "short" && Number(a.cartonsReleased ?? 0) > 0) {
        const [outboundRecovery] = await db.select({ id: outboundPalletDiscrepancies.id })
          .from(outboundPalletDiscrepancies)
          .where(and(eq(outboundPalletDiscrepancies.allocationId, a.id), eq(outboundPalletDiscrepancies.sourcePalletId, a.sourcePalletId),
            eq(outboundPalletDiscrepancies.palletContentId, a.palletContentId), eq(outboundPalletDiscrepancies.sourceLocationId, a.sourceLocationId),
            eq(outboundPalletDiscrepancies.status, "approved"), sql`${outboundPalletDiscrepancies.physicalDispositionAppliedAt} IS NOT NULL`))
          .limit(1);
        const [physicalRecovery] = outboundRecovery ? [outboundRecovery] : await db.select({ id: palletAllocationMovements.id })
          .from(palletAllocationMovements)
          .where(and(eq(palletAllocationMovements.palletPickAllocationId, a.id), inArray(palletAllocationMovements.movementType, ["outbound_discrepancy_hold", "inspection_hold", "source_reconciliation"])))
          .limit(1);
        if (!physicalRecovery) return fail("physical_recovery_required", "Released cartons do not have linked physical recovery evidence.", "Keep picking blocked and ask a supervisor to reconcile the exact source pallet.");
      }
      const prior = await db.select({ eventData: palletEvents.eventData }).from(palletEvents)
        .where(and(eq(palletEvents.palletId, row.pallet.id), sql`${palletEvents.eventData}->>'allocationId' = ${a.id}`, sql`${palletEvents.eventData}->>'operationRequestId' = ${input.operationRequestId}`)).limit(1);
      const priorResult = prior[0]?.eventData?.result as CanonicalPalletResult | undefined;
      if (priorResult) return priorResult;
      if (row.pausedAt) return fail("pick_list_paused", "This pick list is paused. No pick quantity was recorded.", "Resume the pick list before continuing.");
      if ((row.listStatus !== "for_picking" && row.listStatus !== "needs_revision") || !["reserved", "short"].includes(String(a.status))) return fail("invalid_transition", "This source allocation is no longer awaiting a pick.", "Refresh to load the current allocation and exception status.");
      const sourceLocationIsCommitted = row.locationAllocationId != null || row.legacyDirectLocation === true;
      if (row.pallet.status !== "active" || !sourceLocationIsCommitted || row.locationActive !== true) return fail("source_unavailable", "The reserved pallet is no longer active at its listed position.", "Stop picking this allocation and ask a supervisor to review the source.");
      const remainingAllocation = remainingPickableCartons(Number(a.cartonsReserved), Number(a.cartonsPicked), Number(a.cartonsReleased ?? 0));
      if (remainingAllocation === null) return fail("allocation_not_conserved", "The source allocation has invalid picked and released carton totals.", "Keep this pick list blocked and ask a supervisor to review its history.");
      if (input.actualCartons > remainingAllocation) return fail("quantity_exceeds_allocation", "The counted quantity exceeds the remaining reservation.", "Enter no more than the remaining assigned cartons.");
      if (input.outcome !== "picked" || input.actualCartons === 0) {
        await db.update(palletPickAllocations).set({ status: "short", pickCondition: input.outcome === "damaged" ? "damaged" : "missing", updatedAt: new Date() }).where(eq(palletPickAllocations.id, a.id));
        const result = fail("pick_exception_recorded", "The observed quantity or condition differs from the reservation. Inventory was not released and dispatch is blocked.", "Keep the source pallet on hold and ask a supervisor to review the recount and eligible alternate.");
        await db.insert(palletEvents).values({ palletId: row.pallet.id, eventType: "picked", actorUserId: permission.context.userId, eventData: { action: "pick_exception", operationRequestId: input.operationRequestId, result, pickListId: input.pickListId, allocationId: a.id, actualCartons: input.actualCartons, allocatedCartons: a.cartonsReserved, alreadyPickedCartons: a.cartonsPicked, outcome: input.outcome, reason: input.reason?.trim() ?? null } });
        return result;
      }

      const sourceRemaining = Number(row.content.remainingCartonCount ?? row.content.cartonCount);
      const quantityRemaining = Number(row.content.remainingQuantity ?? row.content.quantity);
      if (input.actualCartons > sourceRemaining || input.actualCartons * Number(a.spqSnapshot) > quantityRemaining) {
        return fail("source_quantity_unavailable", "The recorded pick exceeds the available source pallet contents.", "Recount the exact source pallet before continuing.");
      }
      const pickedCartons = Number(a.cartonsPicked) + input.actualCartons;
      const pickedQty = Number(a.quantityPicked) + input.actualCartons * Number(a.spqSnapshot);
      const complete = pickedCartons + Number(a.cartonsReleased ?? 0) === Number(a.cartonsReserved);
      const remainingContent = sourceRemaining - input.actualCartons;
      await db.execute(sql`SELECT set_config('app.pallet_pick_commit', 'on', true)`);
      await db.update(palletContents).set({ remainingCartonCount: remainingContent, remainingQuantity: sql`COALESCE(${palletContents.remainingQuantity}, ${palletContents.quantity}) - ${input.actualCartons * Number(a.spqSnapshot)}`, updatedAt: new Date() }).where(eq(palletContents.id, a.palletContentId));
      // Keep pallets.carton_count as the original pallet total. The per-item
      // remaining counts above are the available quantity; pallet inventory
      // derives picked/shipped quantities from allocation and dispatch history.
      // Updating the pallet row here re-runs storage-position capacity checks
      // during a pick, and can reject a valid decrease at an unverified slot.
      await db.update(palletPickAllocations).set({ cartonsPicked: pickedCartons, quantityPicked: pickedQty, status: complete ? (Number(a.cartonsReleased ?? 0) > 0 ? "short" : "picked") : "reserved", pickedByUserId: permission.context.userId, pickedAt: complete && Number(a.cartonsReleased ?? 0) === 0 ? new Date() : null, updatedAt: new Date() }).where(eq(palletPickAllocations.id, a.id));
      const lineRows = await db.select({ qty: palletPickAllocations.quantityPicked }).from(palletPickAllocations).where(eq(palletPickAllocations.pickListItemId, a.pickListItemId));
      const pickedLineQty = lineRows.reduce((sum: number, item: { qty: number }) => sum + Number(item.qty), 0);
      const [line] = await db.select({ qty: pickListItems.qty, spq: pickListItems.spq }).from(pickListItems).where(eq(pickListItems.id, a.pickListItemId)).limit(1);
      const result = { ok: true as const, pickedCartons: input.actualCartons, remainingDemand: Math.ceil(Math.max(0, Number(line?.qty ?? 0) - pickedLineQty) / Math.max(1, Number(line?.spq ?? a.spqSnapshot))) };
      await db.insert(palletEvents).values({ palletId: row.pallet.id, eventType: "picked", actorUserId: permission.context.userId, eventData: { action: "pick_quantity_removed", operationRequestId: input.operationRequestId, result, pickListId: input.pickListId, allocationId: a.id, quantity: input.actualCartons * Number(a.spqSnapshot), cumulativeQuantity: pickedQty, cartons: input.actualCartons, sourceLocationId: a.sourceLocationId } });
      return result;
    });
    return txResult.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and reload the pick list.") : txResult.value;
  } catch (error) {
    console.error("Canonical pallet pick failed", error);
    return fail("pick_not_recorded", "The pallet quantity was not recorded.", "Refresh the pick list and retry the same source allocation.");
  }
}

export async function stageCanonicalOutboundPallets(resolver: RequestAuthorizationResolver, pickListId: string, requestId: string, deps: RlsTransactionDeps = defaultDeps): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot build the outbound manifest.", "Ask a supervisor for access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Outbound pallet creation needs the warehouse network.", "Reconnect and retry using the same request.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update");
      if (list?.pausedAt) return fail("pick_list_paused", "This pick list is paused. Outbound pallets were not created.", "Resume the pick list before continuing.");
      if (list?.status !== "for_dispatch") return fail("invalid_transition", "Supervisor dispatch approval is required before outbound pallet packing.", "Wait for the current dispatch approval before staging outbound pallets.");
      const [unresolved] = await db.select({ id: outboundPalletDiscrepancies.id })
        .from(outboundPalletDiscrepancies)
        .innerJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.id, outboundPalletDiscrepancies.manifestLineId))
        .innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
        .where(and(eq(outboundPalletManifests.pickListId, pickListId), sql`${outboundPalletDiscrepancies.status} <> 'resolved'`, sql`(${outboundPalletDiscrepancies.status} <> 'approved' OR ${outboundPalletDiscrepancies.physicalDispositionAppliedAt} IS NULL)`))
        .limit(1);
      if (unresolved) return fail("source_discrepancy_unresolved", "An outbound source discrepancy is still open. No manifest was created or reused.", "Complete its approved physical, reservation, and alternate recovery before staging replacement pallets.");
      const manifests = await db.select({ id: outboundPalletManifests.id, requestId: outboundPalletManifests.clientRequestId, palletId: pallets.palletId, status: outboundPalletManifests.status })
        .from(outboundPalletManifests).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
        .where(eq(outboundPalletManifests.pickListId, pickListId));
      const existing = manifests.filter((manifest: { status: string }) => manifest.status !== "void");
      const allocations = await db.select({ allocation: palletPickAllocations, lineId: pickListItems.id, lineQty: pickListItems.qty }).from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId)).where(and(eq(pickListItems.pickListId, pickListId), sql`${palletPickAllocations.status} <> 'voided'`)).for("update");
      const readiness = evaluatePalletPickReadiness((allocations as Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string }>)
        .map(({ allocation }) => ({ pickListItemId: allocation.pickListItemId, itemCode: allocation.itemCodeSnapshot, itemName: allocation.itemCodeSnapshot, palletId: allocation.sourcePalletIdSnapshot, status: allocation.status, reservedCartons: allocation.cartonsReserved, pickedCartons: allocation.cartonsPicked, releasedCartons: allocation.cartonsReleased, reservedUnits: allocation.quantityReserved, pickedUnits: allocation.quantityPicked })),
      [...new Map((allocations as Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string; lineQty: number }>).map((row) => [row.lineId, { id: row.lineId, itemCode: row.allocation.itemCodeSnapshot, qty: row.lineQty }])).values()]);
      if (!readiness.ready) return fail("pick_incomplete", "One or more source allocations still have reserved cartons, an unresolved exception, or a demand mismatch.", "Return to Pallet picking and record or resolve each remaining source allocation.");
      const covered = new Map<string, { cartons: number; quantity: number }>();
      if (existing.length) {
        const activeSources = await db.select({ allocationId: outboundPalletManifestSources.palletPickAllocationId, cartons: outboundPalletManifestSources.cartons, quantity: outboundPalletManifestSources.quantity })
          .from(outboundPalletManifestSources)
          .innerJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.id, outboundPalletManifestSources.manifestLineId))
          .where(inArray(outboundPalletManifestLines.manifestId, existing.map((manifest: { id: string }) => manifest.id)));
        for (const source of activeSources as Array<{ allocationId: string; cartons: number; quantity: number }>) {
          if (covered.has(source.allocationId)) return fail("manifest_mismatch", "A source allocation appears in more than one active manifest.", "Ask a supervisor to reconcile the staged pallets.");
          covered.set(source.allocationId, source);
        }
      }
      const activeAllocations = new Map<string, typeof palletPickAllocations.$inferSelect>(allocations.map((row: { allocation: typeof palletPickAllocations.$inferSelect }) => [row.allocation.id, row.allocation]));
      for (const [allocationId, source] of covered) {
        const allocation = activeAllocations.get(allocationId);
        if (!allocation || Number(source.cartons) !== Number(allocation.cartonsPicked) || Number(source.quantity) !== Number(allocation.quantityPicked)) {
          return fail("manifest_mismatch", "An active manifest differs from the picked source allocation.", "Ask a supervisor to reconcile the staged pallets.");
        }
      }
      if (allocations.every((row: { allocation: typeof palletPickAllocations.$inferSelect }) => covered.has(row.allocation.id))) {
        return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(existing[0].palletId) };
      }
      const bySource = new Map<string, Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string }>>();
      for (const row of allocations as Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string }>) {
        if (!covered.has(row.allocation.id)) bySource.set(row.allocation.sourcePalletId, [...(bySource.get(row.allocation.sourcePalletId) ?? []), row]);
      }
      // A retry after a manifest was voided must never reuse its immutable request ID.
      const nextRequestId = manifests.some((manifest: { requestId: string }) => manifest.requestId === requestId) ? randomUUID() : requestId;
      await db.execute(sql`SELECT set_config('app.outbound_staging_pick_list', ${pickListId}, true)`);
      let firstPalletId = "";
      let idx = 0;
      for (const sourceRows of bySource.values()) {
        const issued = await db.execute(sql`SELECT public.issue_pallet_id() AS id`);
        const palletId = String((issued as Array<{ id: string }>)[0]?.id ?? "");
        if (!palletId) throw new Error("pallet_id_unavailable");
        firstPalletId ||= palletId;
        const totalCartons = sourceRows.reduce((sum, row) => sum + row.allocation.cartonsPicked, 0);
        const [pallet] = await db.insert(pallets).values({ palletId, itemId: null, lotNumber: null, lotId: null, wrrItemId: null, cartonCount: totalCartons, locationId: null, status: "active" }).returning({ id: pallets.id });
        const [manifest] = await db.insert(outboundPalletManifests).values({ clientRequestId: idx++ === 0 ? nextRequestId : randomUUID(), pickListId, palletId: pallet.id, createdByUserId: permission.context.userId }).returning({ id: outboundPalletManifests.id });
        const byItemLot = new Map<string, Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string }>>();
        for (const sourceRow of sourceRows) {
          const key = `${sourceRow.allocation.itemId}:${sourceRow.allocation.lotId}`;
          byItemLot.set(key, [...(byItemLot.get(key) ?? []), sourceRow]);
        }
        for (const itemLotRows of byItemLot.values()) {
          const first = itemLotRows[0];
          const firstAllocation = first.allocation;
          if (itemLotRows.some(({ allocation }) => allocation.spqSnapshot !== firstAllocation.spqSnapshot)) throw new Error("item_lot_spq_snapshot_mismatch");
          const cartonsExpected = itemLotRows.reduce((sum, { allocation }) => sum + allocation.cartonsPicked, 0);
          const quantityExpected = itemLotRows.reduce((sum, { allocation }) => sum + allocation.quantityPicked, 0);
          const [line] = await db.insert(outboundPalletManifestLines).values({ manifestId: manifest.id, pickListItemId: first.lineId, itemId: firstAllocation.itemId, lotId: firstAllocation.lotId, itemCodeSnapshot: firstAllocation.itemCodeSnapshot, lotNumberSnapshot: firstAllocation.lotNumberSnapshot, cartonsExpected, quantityExpected, spqSnapshot: firstAllocation.spqSnapshot }).returning({ id: outboundPalletManifestLines.id });
          const manifestSources = await db.insert(outboundPalletManifestSources).values(itemLotRows.map(({ allocation }) => ({ manifestLineId: line.id, palletPickAllocationId: allocation.id, cartons: allocation.cartonsPicked, quantity: allocation.quantityPicked }))).returning({ id: outboundPalletManifestSources.id, allocationId: outboundPalletManifestSources.palletPickAllocationId, cartons: outboundPalletManifestSources.cartons, quantity: outboundPalletManifestSources.quantity });
          const allocationsById = new Map(itemLotRows.map(({ allocation }) => [allocation.id, allocation]));
          for (const source of manifestSources) {
            const allocation = allocationsById.get(source.allocationId);
            if (!allocation) throw new Error("manifest_source_allocation_missing");
            await db.insert(outboundPalletStagingContents).values({
              manifestId: manifest.id,
              manifestLineId: line.id,
              manifestSourceId: source.id,
              allocationId: allocation.id,
              outboundPalletId: pallet.id,
              sourcePalletId: allocation.sourcePalletId,
              sourceContentId: allocation.palletContentId,
              sourceLocationId: allocation.sourceLocationId,
              itemId: allocation.itemId,
              lotId: allocation.lotId,
              spqSnapshot: allocation.spqSnapshot,
              cartonsStaged: Number(source.cartons),
              quantityStaged: Number(source.quantity),
              createdByUserId: permission.context.userId,
            });
          }
        }
        await db.update(outboundPalletManifests).set({ status: "frozen", frozenByUserId: permission.context.userId, frozenAt: new Date(), updatedAt: new Date() }).where(eq(outboundPalletManifests.id, manifest.id));
        await db.insert(palletEvents).values({ palletId: pallet.id, eventType: "outbound_manifest_created", actorUserId: permission.context.userId, eventData: { action: "outbound_manifest_created", pickListId, manifestId: manifest.id, sourcePalletId: sourceRows[0].allocation.sourcePalletId, allocationCount: sourceRows.length, cartons: totalCartons } });
      }
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: firstPalletId };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and retry.") : result.value;
  } catch (error) {
    console.error("Canonical outbound manifest creation failed", error);
    return fail("manifest_not_created", "The outbound manifest was not created.", "Reload the page and retry the same request.");
  }
}

export async function verifyCanonicalOutboundPallet(resolver: RequestAuthorizationResolver, pickListId: string, scannedPalletId: string, deps: RlsTransactionDeps = defaultDeps): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot verify outbound pallets.", "Ask a supervisor for dispatch access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Pallet verification needs the warehouse network.", "Reconnect and scan the Pallet ID again.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ manifest: outboundPalletManifests, pallet: pallets, pausedAt: pickLists.pausedAt }).from(outboundPalletManifests)
        .innerJoin(pickLists, eq(pickLists.id, outboundPalletManifests.pickListId)).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
        .where(and(eq(outboundPalletManifests.pickListId, pickListId), sql`lower(btrim(${pallets.palletId})) = lower(btrim(${scannedPalletId}))`)).limit(1).for("update");
      if (!rows[0]) return fail("unknown_pallet", "This Pallet ID is not on the active outbound manifest.", "Scan a Pallet ID assigned to this pick list.");
      if (rows[0].pausedAt) return fail("pick_list_paused", "This pick list is paused. The outbound Pallet ID was not verified.", "Resume the pick list before dispatch verification.");
      if (rows[0].manifest.status === "verified") return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(rows[0].pallet.palletId) };
      if (rows[0].manifest.status !== "frozen") return fail("invalid_transition", "This outbound Pallet ID is not awaiting verification.", "Refresh the manifest and review its status.");
      const lines = await db.select({ line: outboundPalletManifestLines, allocation: palletPickAllocations }).from(outboundPalletManifestLines)
        .innerJoin(outboundPalletManifestSources, eq(outboundPalletManifestSources.manifestLineId, outboundPalletManifestLines.id))
        .innerJoin(palletPickAllocations, eq(palletPickAllocations.id, outboundPalletManifestSources.palletPickAllocationId))
        .where(eq(outboundPalletManifestLines.manifestId, rows[0].manifest.id));
      const lineTotals = new Map<string, { quantity: number; cartons: number; expectedQuantity: number; expectedCartons: number }>();
      for (const x of lines as Array<{ line: typeof outboundPalletManifestLines.$inferSelect; allocation: typeof palletPickAllocations.$inferSelect }>) {
        const total = lineTotals.get(x.line.id) ?? { quantity: 0, cartons: 0, expectedQuantity: Number(x.line.quantityExpected), expectedCartons: Number(x.line.cartonsExpected) };
        total.quantity += Number(x.allocation.quantityPicked);
        total.cartons += Number(x.allocation.cartonsPicked);
        lineTotals.set(x.line.id, total);
      }
      if (!lines.length || lines.some((x: { allocation: typeof palletPickAllocations.$inferSelect }) => x.allocation.status !== "picked" || x.allocation.quantityPicked !== x.allocation.cartonsPicked * x.allocation.spqSnapshot) || [...lineTotals.values()].some((total) => total.quantity !== total.expectedQuantity || total.cartons !== total.expectedCartons)) return fail("manifest_mismatch", "The frozen manifest does not reconcile to picked source allocations.", "Stop dispatch and ask a supervisor to reconcile the pallet contents.");
      await db.update(outboundPalletManifests).set({ status: "verified", verifiedByUserId: permission.context.userId, verifiedAt: new Date(), updatedAt: new Date() }).where(eq(outboundPalletManifests.id, rows[0].manifest.id));
      await db.insert(palletEvents).values({ palletId: rows[0].pallet.id, eventType: "outbound_manifest_verified", actorUserId: permission.context.userId, eventData: { action: "outbound_manifest_verified", pickListId, manifestId: rows[0].manifest.id } });
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(rows[0].pallet.palletId) };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and retry.") : result.value;
  } catch (error) {
    console.error("Canonical outbound verification failed", error);
    return fail("verification_failed", "The outbound Pallet ID was not verified.", "Refresh the manifest and retry the same scan.");
  }
}

export async function attestCanonicalOutboundLine(resolver: RequestAuthorizationResolver, pickListId: string, manifestLineId: string, observedCartons: number, reason = "", deps: RlsTransactionDeps = defaultDeps): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot record outbound physical counts.", "Ask a supervisor for dispatch access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Outbound counts need the warehouse network.", "Reconnect and enter the confirmed carton count again.");
  if (!Number.isInteger(observedCartons) || observedCartons < 0) return fail("invalid_observation", "Enter a whole-carton count of zero or more.", "Count the physical cartons for this item and lot.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ manifest: outboundPalletManifests, line: outboundPalletManifestLines, pausedAt: pickLists.pausedAt })
        .from(outboundPalletManifestLines).innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
        .innerJoin(pickLists, eq(pickLists.id, outboundPalletManifests.pickListId))
        .where(and(eq(outboundPalletManifestLines.id, manifestLineId), eq(outboundPalletManifests.pickListId, pickListId))).limit(1).for("update");
      if (!rows[0]) return fail("manifest_line_not_found", "This item and lot are not on the outbound manifest.", "Refresh the manifest and retry the count.");
      if (rows[0].pausedAt) return fail("pick_list_paused", "This pick list is paused. The count was not recorded.", "Resume the pick list before continuing dispatch verification.");
      if (rows[0].manifest.status !== "verified") return fail("pallet_scan_required", "Scan this outbound Pallet ID before recording its contents.", "Scan the Pallet ID label, then enter the count.");
      const line = rows[0].line;
      const itemLotLines = await db.select({ cartonsExpected: outboundPalletManifestLines.cartonsExpected, quantityExpected: outboundPalletManifestLines.quantityExpected, spqSnapshot: outboundPalletManifestLines.spqSnapshot })
        .from(outboundPalletManifestLines)
        .where(and(eq(outboundPalletManifestLines.manifestId, line.manifestId), eq(outboundPalletManifestLines.itemId, line.itemId), eq(outboundPalletManifestLines.lotId, line.lotId)));
      const expectedCartons = itemLotLines.reduce((sum: number, item: { cartonsExpected: number }) => sum + Number(item.cartonsExpected), 0);
      const expectedQuantity = itemLotLines.reduce((sum: number, item: { quantityExpected: number }) => sum + Number(item.quantityExpected), 0);
      if (!itemLotLines.length || itemLotLines.some((item: { spqSnapshot: number }) => Number(item.spqSnapshot) !== Number(line.spqSnapshot)) || expectedQuantity !== expectedCartons * Number(line.spqSnapshot)) return fail("manifest_mismatch", "The item and lot rows do not share a consistent frozen carton quantity.", "Ask a supervisor to rebuild the outbound manifest from confirmed picks.");
      const [previous] = await db.select().from(outboundPalletObservations).where(and(eq(outboundPalletObservations.manifestId, line.manifestId), eq(outboundPalletObservations.itemId, line.itemId), eq(outboundPalletObservations.lotId, line.lotId))).limit(1).for("update");
      if (previous && previous.countedByUserId === permission.context.userId && previous.cartonsObserved === observedCartons && previous.quantityObserved === observedCartons * line.spqSnapshot) return { ok: true as const, pickedCartons: observedCartons, remainingDemand: 0, observationState: (observedCartons === expectedCartons ? "matched" : "mismatch") as "matched" | "mismatch" };
      if (previous && !reason.trim()) return fail("recount_reason_required", "A reason is required to change a previously recorded count.", "Explain why the physical recount changed before saving it.");
      const quantity = observedCartons * line.spqSnapshot;
      const condition: "good" | "missing" | "extra" = observedCartons === expectedCartons ? "good" : observedCartons < expectedCartons ? "missing" : "extra";
      const snapshot = { cartonsExpected: expectedCartons, quantityExpected: expectedQuantity, cartonsObserved: observedCartons, quantityObserved: quantity, condition, countedByUserId: permission.context.userId, countedAt: new Date().toISOString() };
      let observationId: string;
      if (previous) {
        observationId = previous.id;
        await db.update(outboundPalletObservations).set({ cartonsExpected: expectedCartons, quantityExpected: expectedQuantity, cartonsObserved: observedCartons, quantityObserved: quantity, condition, countedByUserId: permission.context.userId, countedAt: new Date() }).where(eq(outboundPalletObservations.id, previous.id));
        await db.insert(outboundPalletObservationEvents).values({ observationId, eventType: "recount", previousObservation: { cartonsObserved: previous.cartonsObserved, quantityObserved: previous.quantityObserved, condition: previous.condition, countedByUserId: previous.countedByUserId, countedAt: previous.countedAt?.toISOString() }, currentObservation: snapshot, reason: reason.trim(), actorUserId: permission.context.userId });
      } else {
        const [inserted] = await db.insert(outboundPalletObservations).values({ manifestId: line.manifestId, itemId: line.itemId, lotId: line.lotId, itemCodeSnapshot: line.itemCodeSnapshot, lotNumberSnapshot: line.lotNumberSnapshot, cartonsExpected: expectedCartons, quantityExpected: expectedQuantity, cartonsObserved: observedCartons, quantityObserved: quantity, condition, countedByUserId: permission.context.userId }).returning({ id: outboundPalletObservations.id });
        observationId = inserted.id;
        await db.insert(outboundPalletObservationEvents).values({ observationId, eventType: "initial_count", previousObservation: null, currentObservation: snapshot, reason: reason.trim() || null, actorUserId: permission.context.userId });
      }
      const observationState: "matched" | "mismatch" = observedCartons === expectedCartons ? "matched" : "mismatch";
      return { ok: true as const, pickedCartons: observedCartons, remainingDemand: 0, observationState };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and retry.") : result.value;
  } catch (error) {
    console.error("Outbound item/lot attestation failed", error);
    return fail("attestation_not_recorded", "The physical count was not recorded.", "Keep the pallet in staging and retry the same item and lot count.");
  }
}

export async function createCanonicalOutboundRequestId() { return randomUUID(); }
