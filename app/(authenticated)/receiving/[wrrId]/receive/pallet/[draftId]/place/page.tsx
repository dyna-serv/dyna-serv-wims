import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { approvalDecisions, approvalRequests } from "@/lib/db/schema/approvals";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { and, eq, ne, sql } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { receivingPalletDraftAllocations } from "@/lib/db/schema/pallet_allocations";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { lots } from "@/lib/db/schema/lots";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { pallets } from "@/lib/db/schema/pallets";
import { wrrItems } from "@/lib/db/schema/wrr";
import { commitReceivingPalletDraft, saveReceivingPalletDraftAllocations } from "@/lib/actions/receiving-pallet-drafts";
import { type LocationOption } from "../../../_components/LocationCombobox";
import { normalisePalletId } from "@/lib/receiving/loop-rules";
import { PalletQrScanInput } from "./PalletQrScanInput";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { ReceivingPageLayout } from "@/components/receiving/ReceivingPageLayout";
import { ReceivingStepper, type ReceivingStepId } from "@/components/receiving/ReceivingStepper";
import { StorageAllocationEditor } from "./StorageAllocationEditor";
import { getPalletDraftsNeedingLocations } from "@/lib/db/queries/receiving-pallet-allocation-progress";
import { assessReceivingLocation } from "@/lib/receiving/location-recommendations";

const messages: Record<string, string> = {
  pallet_scan_mismatch: "The scanned value did not match this pallet after normalization. The pallet has not been placed; scan its label again or check that the open pallet is the one on the physical load.",
  pallet_scan_required: "Scan this pallet's QR label before confirming placement. Nothing was posted.",
  network_restricted: "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry.",
  location_unavailable: "That location is unavailable or cannot receive this pallet. Choose an active Storage location.",
  pallet_count_exceeded: "That Storage position has reached its configured pallet limit. Choose another location or ask a supervisor to review its capacity.",
  location_unverified: "Physical fit is not verified. The selected locations and cartons are saved. Request a supervisor's physical check before posting this pallet.",
  approval_pending: "A supervisor is reviewing this exact pallet placement. Its location and carton allocations are locked until the review is complete.",
  fit_approval_failed: "The physical-fit decision could not be saved. Nothing was posted. Check the request status and try again.",
  location_occupied: "That Storage location is occupied or assigned to another single-location pallet. Choose another location.",
  schema_outdated: "Pallet placement needs a database update before it can be saved. Nothing was posted. Ask a supervisor to apply the receiving update, then retry.",
  capacity_exceeded: "This Storage position's capacity or physical fit limits do not allow this pallet. Choose another suitable position or ask a supervisor to review its configuration.",
  save_failed: "The location assignment could not be saved. Refresh the page and review the pallet's locations before trying again.",
  allocation_mismatch: "Assign every item and lot quantity exactly once across the selected Storage locations.",
  placement_mismatch: "The saved location or carton count changed. Review the placement details and submit again.",
  over_quantity: "This pallet would exceed the WRR cartons still available. Review the remaining carton count and correct the pallet contents.",
  item_not_enrolled: "A pallet item is no longer active or enrolled to this Organization. Ask a supervisor to review Master Data.",
  expiry_blocked: "This item cannot be stored under its expiry policy. Ask a supervisor to review the item before placing it.",
  expiry_acknowledgement_required: "This storage placement needs an expiry review. Check the acknowledgement, enter a reason, then submit again. The review is tied to this pallet and destination.",
  idempotency_conflict: "This placement request was already used for a different result. Refresh the WRR and review the pallet status.",
  commit_failed: "The Pallet ID was verified, but placement did not complete. Nothing was posted. Your scanned Pallet ID is kept so you can retry; if it fails again, ask a supervisor to check the receiving error log.",
};

export default async function PlaceReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ error?: string; requestId?: string; reviewKey?:string; scannedPalletId?:string; split?:string; edit?:string; batchTotal?:string }> }) {
  const { wrrId, draftId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.confirm")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  const draft = (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status,
    measuredLengthCm: receivingPalletDrafts.measuredLengthCm, measuredWidthCm: receivingPalletDrafts.measuredWidthCm,
    measuredHeightCm: receivingPalletDrafts.measuredHeightCm, measuredWeightKg: receivingPalletDrafts.measuredWeightKg,
    estimatedWeightKg: receivingPalletDrafts.estimatedWeightKg })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id,draftId),eq(receivingPalletDrafts.wrrId,wrrId))).limit(1))[0];
  if (!draft || draft.status !== "staged") notFound();
  const stagedDrafts = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
    .orderBy(receivingPalletDrafts.createdAt);
  const committedDrafts = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "committed")))
    .orderBy(receivingPalletDrafts.createdAt);
  const draftsNeedingLocations = await getPalletDraftsNeedingLocations(wrrId);
  const contents = await db.select({ id: receivingPalletDraftContents.id, wrrItemId: receivingPalletDraftContents.wrrItemId, itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: sql<string>`COALESCE(${receivingPalletDraftContents.unitCbmSnapshot}, ${wrrItems.unitCbm}, ${items.volumeCbm})`, unitWeightKg: sql<string>`COALESCE(${receivingPalletDraftContents.unitWeightKgSnapshot}, ${items.weightKg})`, uom: wrrItems.uom })
    .from(receivingPalletDraftContents).innerJoin(items,eq(items.id,receivingPalletDraftContents.itemId)).innerJoin(wrrItems,eq(wrrItems.id,receivingPalletDraftContents.wrrItemId)).where(eq(receivingPalletDraftContents.draftId,draftId));
  if (!contents.length) notFound();
  const savedAllocations = await db.select({ draftContentId: receivingPalletDraftAllocations.draftContentId, locationId: receivingPalletDraftAllocations.locationId, locationLabel: locations.label, cartonCount: receivingPalletDraftAllocations.cartonCount })
    .from(receivingPalletDraftAllocations).innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId)).where(eq(receivingPalletDraftAllocations.draftId, draftId));
  const placementLines = savedAllocations.map((allocation) => {
    const content = contents.find((row) => row.id === allocation.draftContentId);
    return {
      itemName: content?.itemName ?? "Item",
      lotNumber: content?.lotNumber ?? "Unknown lot",
      locationLabel: allocation.locationLabel ?? "Storage location",
      cartonCount: allocation.cartonCount,
    };
  });
  const palletVerified = normalisePalletId(query.scannedPalletId ?? "") === normalisePalletId(draft.palletId);
  const fitApproval = (await db.select({ id: approvalRequests.id, status: approvalRequests.status, requesterUserId: approvalRequests.requesterUserId, decisionReason: approvalDecisions.reason })
    .from(approvalRequests).leftJoin(approvalDecisions, eq(approvalDecisions.requestId, approvalRequests.id))
    .where(and(eq(approvalRequests.targetResourceId, draftId), eq(approvalRequests.approvalType, "receiving_physical_fit"),
      sql`${approvalRequests.expiryAt}>now()`,
      sql`${approvalRequests.targetSnapshot}=public.receiving_fit_snapshot(${draftId}::uuid)`))
    .orderBy(sql`${approvalRequests.createdAt} DESC`).limit(1))[0];
  const fitReviewer = await requirePermission(resolver, "receiving_physical_fit.approve");
  const canOpenFitApproval = fitReviewer.kind === "authorized" && fitReviewer.context.userId !== fitApproval?.requesterUserId;
  const editingAllocations = fitApproval?.status !== "pending" && (query.edit === "1" || savedAllocations.length === 0 || draftsNeedingLocations.includes(draftId));
  const destinationSelected = !editingAllocations && savedAllocations.length > 0;
  const currentStep: ReceivingStepId = editingAllocations ? "location" : "confirmation";
  const completedSteps: ReceivingStepId[] = ["grouping"];
  if (destinationSelected) completedSteps.push("location", "qr");
  let locationOptions: LocationOption[] = [];
  let locationOptionsUnavailable = false;
  try {
    // Match the commit action's per-carton CBM calculation and one-pallet per
    // Storage position rule so suggestions are filtered using the same source.
    const storageRows = await db.select({
      id: locations.id,
      label: locations.label,
      isActive: locations.isActive,
      isMerged: sql<boolean>`EXISTS (SELECT 1 FROM public.warehouse_location_merge_members m WHERE m.component_location_id=${locations.id} AND m.ended_at IS NULL)`,
      maxCbmCapacity: locations.maxCbmCapacity,
      lengthCm: locations.lengthCm,
      widthCm: locations.widthCm,
      heightCm: locations.heightCm,
      maxWeightKg: locations.maxWeightKg,
      maxPalletCount: locations.maxPalletCount,
      maxStackHeightCm: locations.maxStackHeightCm,
      stackingAllowed: locations.stackingAllowed,
      activePalletCount: sql<number>`(
        SELECT COUNT(DISTINCT occupied.pallet_uuid)::int FROM (
          SELECT p.id AS pallet_uuid FROM public.pallets p
          WHERE p.location_id = ${locations.id} AND p.status = 'active'
          UNION
          SELECT a.pallet_uuid FROM public.pallet_location_allocations a
          INNER JOIN public.pallets p ON p.id = a.pallet_uuid
          WHERE a.location_id = ${locations.id} AND p.status = 'active'
        ) occupied
      )`,
      stagedSinglePalletCount: sql<number>`COALESCE((
        SELECT COUNT(*)::int
        FROM (
          SELECT da.draft_id
          FROM public.receiving_pallet_draft_allocations da
          INNER JOIN public.receiving_pallet_drafts dd ON dd.id = da.draft_id
          WHERE da.location_id = ${locations.id}
            AND dd.status = 'staged'
            AND dd.id <> ${draftId}
          GROUP BY da.draft_id
        ) single_location_drafts
      ), 0)`,
      occupiedWeightKg: sql<string>`COALESCE((SELECT SUM(a.carton_count * a.unit_weight_kg)
        FROM public.pallet_location_allocations a JOIN public.pallets p ON p.id=a.pallet_uuid
        WHERE a.location_id=${locations.id} AND p.status='active'),0)
        + COALESCE((SELECT SUM(COALESCE(p.weight_kg,0)) FROM public.pallets p
          WHERE p.location_id=${locations.id} AND p.status='active'
            AND NOT EXISTS (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id)),0)
        + COALESCE((SELECT SUM(COALESCE(d.measured_weight_kg,d.estimated_weight_kg,0))
          FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
          WHERE a.location_id=${locations.id} AND d.status='staged' AND d.id<>${draftId}),0)`,
      occupiedWeightVerified: sql<boolean>`(SELECT CASE WHEN COUNT(*)=0 THEN true
        ELSE bool_and(weights.weight_kg IS NOT NULL AND weights.weight_kg>0) END FROM (
          SELECT p.id, CASE WHEN EXISTS(SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=${locations.id}) THEN
            (SELECT CASE WHEN COUNT(*)=COUNT(a.unit_weight_kg) THEN SUM(a.carton_count*a.unit_weight_kg) ELSE NULL END
              FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=${locations.id})
            ELSE p.weight_kg END AS weight_kg
          FROM public.pallets p WHERE p.status='active' AND (p.location_id=${locations.id} OR EXISTS(
            SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=${locations.id}))
          UNION ALL
          SELECT DISTINCT d.id,COALESCE(d.measured_weight_kg,d.estimated_weight_kg)
          FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
          WHERE a.location_id=${locations.id} AND d.status='staged' AND d.id<>${draftId}
        ) weights)`,
      occupiedStackHeightCm: sql<string>`(SELECT CASE WHEN COUNT(*)=0 THEN 0
        WHEN bool_and(stack.height_cm IS NOT NULL AND stack.height_cm>0) THEN SUM(stack.height_cm)
        ELSE NULL END FROM (
          SELECT DISTINCT p.id,p.height_cm FROM public.pallets p WHERE p.status='active' AND
            (p.location_id=${locations.id} OR EXISTS(SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=${locations.id}))
          UNION ALL
          SELECT DISTINCT d.id,d.measured_height_cm FROM public.receiving_pallet_drafts d
            JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
            WHERE a.location_id=${locations.id} AND d.status='staged' AND d.id<>${draftId}
        ) stack)`,
      occupiedCbm: sql<string>`COALESCE(SUM(CASE
        WHEN ${palletContents.id} IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid = ${pallets.id}
        ) THEN ${palletContents.cartonCount} * COALESCE(${wrrItems.unitCbm}, 0)
        WHEN ${palletContents.id} IS NULL AND ${pallets.id} IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid = ${pallets.id}
        ) THEN ${pallets.cartonCount} * COALESCE(${wrrItems.unitCbm}, ${items.volumeCbm}, 0)
        ELSE 0
      END), 0)
      + COALESCE((SELECT SUM(a.carton_count * a.unit_cbm)
        FROM public.pallet_location_allocations a
        INNER JOIN public.pallets allocated_pallet ON allocated_pallet.id = a.pallet_uuid
        WHERE a.location_id = ${locations.id} AND allocated_pallet.status = 'active'), 0)::numeric
      + COALESCE((SELECT SUM(da.carton_count * da.unit_cbm)
        FROM public.receiving_pallet_draft_allocations da
        INNER JOIN public.receiving_pallet_drafts dd ON dd.id = da.draft_id
        WHERE da.location_id = ${locations.id}
          AND dd.status = 'staged'
          AND dd.id <> ${draftId}), 0)::numeric`,
    })
      .from(locations)
      .leftJoin(pallets, and(eq(pallets.locationId, locations.id), eq(pallets.status, "active")))
      .leftJoin(palletContents, eq(palletContents.palletId, pallets.id))
      .leftJoin(wrrItems, eq(wrrItems.id, sql`COALESCE(${palletContents.wrrItemId}, ${pallets.wrrItemId})`))
      .leftJoin(lots, eq(lots.id, sql`COALESCE(${palletContents.lotId}, ${pallets.lotId})`))
      .leftJoin(items, eq(items.id, sql`COALESCE(${palletContents.itemId}, ${pallets.itemId})`))
      .where(eq(locations.locationType, "storage"))
      .groupBy(locations.id, locations.label, locations.maxCbmCapacity);
    const requiredCbm = contents.reduce((sum, content) => sum + Number(content.unitCbm || 0) * content.cartonCount, 0);
    const requiredCbmVerified = contents.every((content) => Number(content.unitCbm) > 0);
    const requiredWeightKg = Number(draft.measuredWeightKg ?? draft.estimatedWeightKg ??
      contents.reduce((sum, content) => sum + Number(content.unitWeightKg || 0) * content.cartonCount, 0));
    const requiredWeightVerified = Number(draft.measuredWeightKg ?? draft.estimatedWeightKg) > 0 || contents.every((content) => Number(content.unitWeightKg) > 0);
    const measured = [draft.measuredLengthCm, draft.measuredWidthCm, draft.measuredHeightCm].every((value) => Number(value) > 0)
      ? { length: Number(draft.measuredLengthCm), width: Number(draft.measuredWidthCm), height: Number(draft.measuredHeightCm) }
      : null;
    const storageCandidates = storageRows.map((candidate) => {
      const maximum = Number(candidate.maxCbmCapacity || 0);
      const occupied = Number(candidate.occupiedCbm || 0);
      const assessment = assessReceivingLocation({
        locationLabel: candidate.label ?? "Storage position", isActive: candidate.isActive, isMerged: candidate.isMerged, maximumCbm: maximum, occupiedCbm: occupied,
        maxWeightKg: candidate.maxWeightKg === null ? null : Number(candidate.maxWeightKg), occupiedWeightKg: Number(candidate.occupiedWeightKg || 0),
        maxPalletCount: candidate.maxPalletCount, activePalletCount: Number(candidate.activePalletCount),
        stagedPalletCount: Number(candidate.stagedSinglePalletCount), maxStackHeightCm: candidate.maxStackHeightCm === null ? null : Number(candidate.maxStackHeightCm),
        occupiedStackHeightCm: candidate.occupiedStackHeightCm === null ? null : Number(candidate.occupiedStackHeightCm),
        occupiedWeightVerified: candidate.occupiedWeightVerified,
        stackingAllowed: candidate.stackingAllowed, lengthCm: candidate.lengthCm === null ? null : Number(candidate.lengthCm),
        widthCm: candidate.widthCm === null ? null : Number(candidate.widthCm), heightCm: candidate.heightCm === null ? null : Number(candidate.heightCm),
        requiredCbm, requiredCbmVerified, requiredWeightKg, requiredWeightVerified,
        measuredPallet: measured ? { lengthCm: measured.length, widthCm: measured.width, heightCm: measured.height } : null,
      });
      return { ...candidate, maximum, occupied, ...assessment, unavailable: assessment.disabled };
    }).filter((candidate) => candidate.label)
      .sort((a, b) => a.recommendationRank - b.recommendationRank || b.remainingCbm - a.remainingCbm ||
        a.label!.localeCompare(b.label!, undefined, { numeric: true, sensitivity: "base" }));
    locationOptions = [
      ...storageCandidates.map((candidate) => ({
        id: candidate.id,
        label: candidate.label!,
        searchTerms: candidate.label!.split(/[\s_-]+/).filter(Boolean),
        detail: candidate.reason,
        recommendationRank: candidate.recommendationRank,
        physicalFitUnverified: candidate.physicalFitUnverified,
        disabled: candidate.unavailable,
        capacity: {
          occupied: candidate.occupied,
          maximum: candidate.maximum,
          remaining: candidate.remainingCbm,
        },
      })),
    ];
  } catch {
    locationOptionsUnavailable = true;
  }
  const requestId = query.requestId && /^[0-9a-f-]{36}$/i.test(query.requestId) ? query.requestId : randomUUID();
  const requestedBatchTotal = Number(query.batchTotal);
  const batchTotal = Math.max(stagedDrafts.length, Number.isInteger(requestedBatchTotal) && requestedBatchTotal > 0 ? requestedBatchTotal : 0, 1);
  const batchOrdinal = Math.min(batchTotal, Math.max(1, batchTotal - stagedDrafts.length + 1));
  async function place(formData: FormData) {
    "use server";
    const actionResolver = await createPageResolver();
    const flowAction = String(formData.get("flowAction") ?? "place");
    const scannedPallet = String(formData.get("scannedPalletId") ?? "").trim();
    const requestKey = String(formData.get("idempotencyKey") ?? "");
    const batchTotalParam = String(formData.get("batchTotal") ?? "");
    if (flowAction === "request_fit_approval" || flowAction === "approve_fit" || flowAction === "reject_fit") {
      try {
        const rpc = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
          if (flowAction === "request_fit_approval") return tx.execute({ sql: "SELECT public.request_receiving_fit_approval($1::uuid)", params: [draftId] });
          return tx.execute({ sql: "SELECT public.decide_receiving_fit_approval($1::uuid,$2::boolean,$3::text)", params: [String(formData.get("fitRequestId") ?? ""), flowAction === "approve_fit", String(formData.get("fitReason") ?? "")] });
        });
        if (rpc.kind === "unauthenticated") redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=forbidden`);
      } catch (error) {
        console.error("Receiving physical-fit approval action failed", error);
        redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=fit_approval_failed&scannedPalletId=${encodeURIComponent(scannedPallet)}`);
      }
      redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?scannedPalletId=${encodeURIComponent(scannedPallet)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    if (flowAction === "save_location") {
      const targetDraftId = String(formData.get("targetDraftId") ?? "");
      let allocations: unknown[] = [];
      try { allocations = JSON.parse(String(formData.get("allocations") ?? "[]")) as unknown[]; } catch { allocations = []; }
      const result = await saveReceivingPalletDraftAllocations(actionResolver, { draftId, allocations: allocations as Array<{ draftContentId: string; locationId: string; cartonCount: number }> });
      if (!result.ok) redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?edit=1&error=${result.code}&requestId=${encodeURIComponent(requestKey)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      if (targetDraftId && stagedDrafts.some((staged) => staged.id === targetDraftId)) {
        redirect(`/receiving/${wrrId}/receive/pallet/${targetDraftId}/place?edit=1&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      }
      // Finish location assignment for every pallet before opening the label
      // batch. Pallet QR verification remains part of Step 4 confirmation.
      const nextDraftId = (await getPalletDraftsNeedingLocations(wrrId)).find((pendingDraftId) => pendingDraftId !== draftId);
      if (nextDraftId) redirect(`/receiving/${wrrId}/receive/pallet/${nextDraftId}/place?edit=1&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/label?requestId=${encodeURIComponent(requestKey)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    if (flowAction === "verify_qr") {
      if (normalisePalletId(scannedPallet) !== normalisePalletId(draft.palletId)) redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=pallet_scan_mismatch&requestId=${encodeURIComponent(requestKey)}&scannedPalletId=${encodeURIComponent(scannedPallet)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    if (normalisePalletId(scannedPallet) !== normalisePalletId(draft.palletId)) {
      redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=pallet_scan_mismatch&requestId=${encodeURIComponent(requestKey)}&scannedPalletId=${encodeURIComponent(scannedPallet)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    const currentAllocations = await db.select({
      draftContentId: receivingPalletDraftAllocations.draftContentId,
      locationId: receivingPalletDraftAllocations.locationId,
      locationLabel: locations.label,
      cartonCount: receivingPalletDraftAllocations.cartonCount,
    }).from(receivingPalletDraftAllocations)
      .innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId))
      .where(eq(receivingPalletDraftAllocations.draftId, draftId));
    const input = {
      draftId,
      scannedPalletId: scannedPallet,
      idempotencyKey: requestKey,
      placementConfirmed: true,
      verifiedAllocations: currentAllocations.map((allocation) => ({
        draftContentId: allocation.draftContentId,
        locationId: allocation.locationId,
        locationLabel: allocation.locationLabel ?? "",
        cartonCount: allocation.cartonCount,
      })),
      expiryAcknowledgement: formData.get("expiryAcknowledged") === "on" ? {
        acknowledged: true,
        reason: String(formData.get("expiryReason") ?? ""),
        reviewKey: String(formData.get("expiryReviewKey") ?? ""),
      } : undefined,
    };
    const result = await commitReceivingPalletDraft(actionResolver,input);
    if (result.ok) {
      const nextDraft = (await db.select({ id: receivingPalletDrafts.id })
        .from(receivingPalletDrafts)
        .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged"), ne(receivingPalletDrafts.id, draftId)))
        .orderBy(receivingPalletDrafts.createdAt)
        .limit(1))[0];
      if (nextDraft) {
        const requestedTotal = Number(formData.get("batchTotal"));
        const total = Number.isInteger(requestedTotal) && requestedTotal > 0 ? requestedTotal : stagedDrafts.length;
        redirect(`/receiving/${wrrId}/receive/pallet/${nextDraft.id}/place?batchTotal=${total}`);
      }
      redirect(`/receiving/${wrrId}/receive/pallet/new?result=pallet_placed&pallet=${encodeURIComponent(result.palletId)}&location=${encodeURIComponent(result.locationLabel)}&cartons=${result.cartons}`);
    }
    redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=${result.code}&requestId=${encodeURIComponent(input.idempotencyKey)}&scannedPalletId=${encodeURIComponent(input.scannedPalletId)}&batchTotal=${encodeURIComponent(batchTotalParam)}${result.reviewKey?`&reviewKey=${encodeURIComponent(result.reviewKey)}`:""}`);
  }

  const batchSuffix = batchTotal > 1 ? ` · pallet ${batchOrdinal} of ${batchTotal}` : "";
  const stepLabel = currentStep === "location" ? `Location assignment · Step 2 of 4${batchSuffix}` : `Confirmation · Step 4 of 4${batchSuffix}`;
  const groupingHref = `/receiving/${wrrId}/receive/pallet/new`;
  const locationHref = `/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(requestId)}&batchTotal=${batchTotal}&edit=1`;
  const labelHref = `/receiving/${wrrId}/receive/pallet/${draftId}/label?requestId=${encodeURIComponent(requestId)}&batchTotal=${batchTotal}`;
  const previousStepHref = currentStep === "confirmation" ? locationHref : groupingHref;
  const previousStepLabel = currentStep === "confirmation" ? "Edit storage locations" : "Back to pallet grouping";
  const completedInThisBatch = Math.min(committedDrafts.length, Math.max(0, batchTotal - stagedDrafts.length));
  const batchPalletStatuses = [
    ...(completedInThisBatch > 0 ? committedDrafts.slice(-completedInThisBatch) : []).map((pallet) => ({ ...pallet, status: "Completed" as const })),
    ...stagedDrafts.map((pallet) => ({
      ...pallet,
      status: pallet.id === draftId && palletVerified ? "Verified" as const : "Pending" as const,
    })),
  ];
  const stepLinks = {
    grouping: groupingHref,
    ...(destinationSelected && fitApproval?.status !== "pending" ? { location: locationHref } : {}),
    ...(destinationSelected ? { qr: labelHref } : {}),
  } satisfies Partial<Record<ReceivingStepId, string>>;

  return <ReceivingPageLayout wrrNumber={wrr.wrrNumber}>
    <ReceivingStepper current={currentStep} completed={completedSteps} links={stepLinks} />
    <Link href={`/receiving/${wrrId}/receive/pallet/new?editDraftId=${encodeURIComponent(draftId)}`} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-brand-navy bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-navy/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary">Back to Pallet Contents</Link>
    {fitApproval?.status !== "pending" && <Link href={previousStepHref} className="mt-3 inline-flex min-h-12 items-center rounded-lg border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary">{previousStepLabel}</Link>}
    <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600">{stepLabel}</p>
    <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{editingAllocations ? "Choose location" : "Confirm placement"}</h1>
    {!editingAllocations && batchTotal > 1 && <section aria-label="Pallet verification status" className="mt-3 rounded-xl border border-slate-300 bg-white p-3">
      <h2 className="text-base font-bold">Pallets in this receiving batch</h2>
      <ul className="mt-2 space-y-2">{batchPalletStatuses.map((pallet) => <li key={pallet.id} className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
        <span className="min-w-0">
          <span className="block break-all font-mono text-lg font-bold leading-tight sm:text-xl">{pallet.palletId}</span>
          {pallet.id === draftId && <span className="mt-0.5 block text-xs text-slate-600">{contents.length} product/lot {contents.length === 1 ? "line" : "lines"} · {contents.reduce((total, row) => total + row.cartonCount, 0)} cartons</span>}
        </span>
        <span className={`shrink-0 text-sm font-semibold ${pallet.status === "Completed" || pallet.status === "Verified" ? "text-emerald-700" : "text-amber-800"}`}>{pallet.status}</span>
      </li>)}</ul>
    </section>}
    {query.error && <div className="mt-4 space-y-2"><p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-base text-rose-900">{messages[query.error] ?? "The pallet could not be placed. Nothing was posted. Review the pallet and retry."}</p>{["location_occupied", "location_unverified", "capacity_exceeded"].includes(query.error) && !editingAllocations && <Link href={locationHref} className="inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 text-sm font-bold text-brand-navy hover:bg-brand-navy/5">Change storage location</Link>}</div>}
    {!editingAllocations && fitApproval && <section role="status" className={`mt-3 rounded-lg border p-3 text-sm ${fitApproval.status === "rejected" ? "border-rose-300 bg-rose-50 text-rose-950" : fitApproval.status === "approved" ? "border-emerald-300 bg-emerald-50 text-emerald-950" : "border-amber-300 bg-amber-50 text-amber-950"}`}><p className="font-semibold">{fitApproval.status === "approved" ? "Physical fit approved" : fitApproval.status === "rejected" ? "Physical fit rejected" : "Awaiting supervisor verification"}</p><p className="mt-1">{fitApproval.status === "approved" ? "Retry placement. Capacity and authorization will be checked again before inventory is posted." : fitApproval.status === "rejected" ? `The pallet remains staged. Change its storage location and retry.${fitApproval.decisionReason ? ` Supervisor note: ${fitApproval.decisionReason}` : ""}` : "Your pallet, location, carton allocations, and QR scan are saved while a supervisor reviews this request."}</p>{fitApproval.status === "pending" && canOpenFitApproval && <Link href={`/approvals/${fitApproval.id}`} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-brand-navy bg-white px-4 text-sm font-bold text-brand-navy">Open supervisor review</Link>}</section>}
    {!editingAllocations && query.error === "location_unverified" && !fitApproval && <form action={place} className="mt-3"><input type="hidden" name="flowAction" value="request_fit_approval"/><input type="hidden" name="scannedPalletId" value={query.scannedPalletId ?? ""}/><button className="min-h-12 rounded-lg bg-primary px-4 font-bold text-white">Request physical-fit approval</button></form>}
    <form id="location-allocation-form" action={place} className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      {editingAllocations && <>
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        {locationOptionsUnavailable ? <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">Available locations could not be loaded. Refresh this page to try again; inventory has not been posted.</p> : locationOptions.length === 0 ? <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">No Storage locations are configured. Ask a supervisor to review locations before placing this pallet.</p> : <>{locationOptions.every((option) => option.disabled) && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">No Storage position has enough free CBM and pallet slots for this allocation.</p>}<StorageAllocationEditor contents={contents.map((row) => ({ id: row.id, itemName: row.itemName, lotNumber: row.lotNumber, cartonCount: row.cartonCount, quantity: row.quantity, uom: row.uom, unitCbm: Number(row.unitCbm) || 0 }))} options={locationOptions} initialAllocations={savedAllocations.map((row) => ({ draftContentId: row.draftContentId, locationId: row.locationId, cartonCount: row.cartonCount }))} nextStepLabel={draftsNeedingLocations.some((pendingDraftId) => pendingDraftId !== draftId) ? "Proceed to Step 2" : "Proceed to Step 3"} batchPallets={(draftsNeedingLocations.length > 0 ? stagedDrafts : stagedDrafts.filter((staged) => staged.id === draftId)).map((staged) => ({ ...staged, completed: !draftsNeedingLocations.includes(staged.id) }))} currentDraftId={draftId} /></>}
      </>}

      {!editingAllocations && <>
        <PalletQrScanInput palletId={draft.palletId} initialValue={query.scannedPalletId ?? ""} batchOrdinal={batchOrdinal} batchTotal={batchTotal} placementLines={placementLines} />
      </>}

      {!editingAllocations && !palletVerified && <>
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        <input type="hidden" name="flowAction" value="verify_qr" />
      </>}

      {palletVerified && !editingAllocations && query.error && <div className="space-y-3">
        {query.error === "expiry_acknowledgement_required" && <section className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <label className="flex min-h-11 items-start gap-3 text-sm text-amber-950"><input type="checkbox" name="expiryAcknowledged" className="mt-1 h-5 w-5" /><span>I reviewed the expiry warning for this placement.</span></label>
          <label htmlFor="expiry-reason" className="block text-sm font-semibold text-amber-950">Reason</label>
          <textarea id="expiry-reason" name="expiryReason" maxLength={1000} required className="min-h-16 w-full rounded-lg border border-slate-400 bg-white p-2 text-sm" />
        </section>}
        <input type="hidden" name="expiryReviewKey" value={query.reviewKey ?? ""} />
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        <button type="submit" name="flowAction" value="place" className="min-h-12 w-full rounded-lg bg-primary px-4 py-2 text-base font-bold text-white hover:bg-primary/90">{query.error === "expiry_acknowledgement_required" ? "Confirm review and place pallet" : "Retry placement"}</button>
      </div>}
    </form>
  </ReceivingPageLayout>;
}
