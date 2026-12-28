import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { displayLocationCoordinates, displayLocationLabel } from "@/lib/location-map/label";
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
import { ReceivingStepBackLink } from "@/components/receiving/ReceivingStepBackLink";
import { ReceivingSubmitButton } from "@/components/receiving/ReceivingSubmitButton";
import { StorageAllocationEditor } from "./StorageAllocationEditor";
import { getPalletDraftsNeedingLocations } from "@/lib/db/queries/receiving-pallet-allocation-progress";
import { assessReceivingLocation } from "@/lib/receiving/location-recommendations";
import { countUngroupedCartons } from "@/lib/receiving/pallet-progress";

const messages: Record<string, string> = {
  forbidden: "You do not have access to confirm this pallet. Return to the Receiving queue or ask a supervisor for access.",
  invalid_input: "The pallet confirmation details are incomplete. Review the current pallet and try again.",
  not_found: "This pallet or WRR is no longer available. Refresh the Receiving queue and open the current pallet.",
  invalid_status: "This pallet changed before confirmation. Refresh the Receiving queue and review its current status.",
  placement_required: "Scan the Pallet ID label for each saved destination before placement. Nothing was posted.",
  pallet_scan_mismatch: "The scanned value did not match this pallet after normalization. The pallet has not been placed; scan its label again or check that the open pallet is the one on the physical load.",
  already_scanned: "Already scanned.",
  different_wrr: "This pallet belongs to a different WRR. No placement was recorded.",
  pallet_not_found: "Pallet not found.",
  incomplete_pallet: "This pallet is not staged for confirmation. Check its current Receiving status before scanning again.",
  pallet_scan_required: "Scan the Pallet ID label once for each destination location before confirming. Nothing was posted.",
  network_restricted: "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry.",
  location_unavailable: "That location is unavailable or cannot receive this pallet. Choose an active Storage location.",
  location_occupied: "That Storage location is occupied or assigned to another single-location pallet. Choose another location.",
  schema_outdated: "Pallet placement needs a database update before it can be saved. Nothing was posted. Ask a supervisor to apply the receiving update, then retry.",
  capacity_exceeded: "The pallet exceeds a verified carton-packing or Storage CBM limit. Review the pallet contents or choose a Storage position with enough CBM.",
  save_failed: "The location assignment could not be saved. Refresh the page and review the pallet's locations before trying again.",
  allocation_mismatch: "Assign every item and lot quantity exactly once across the selected Storage locations.",
  placement_mismatch: "The saved location or carton count changed. Review the placement details and submit again.",
  over_quantity: "This pallet would exceed the WRR cartons still available. Review the remaining carton count and correct the pallet contents.",
  item_not_enrolled: "A pallet item is no longer active or enrolled to this Organization. Ask a supervisor to review Master Data.",
  expiry_blocked: "This item cannot be stored under its expiry policy. Ask a supervisor to review the item before placing it.",
  expiry_acknowledgement_required: "This storage placement needs an expiry review. Check the acknowledgement, enter a reason, then submit again. The review is tied to this pallet and destination.",
  idempotency_conflict: "This placement request was already used for a different result. Refresh the WRR and review the pallet status.",
commit_outcome_unknown: "Placement could not be confirmed. Check the pallet status in the Receiving queue before retrying.",
  commit_failed: "The Pallet ID was verified, but placement did not complete. Nothing was posted. Your scanned Pallet ID is kept. Retry once; if it fails again, ask a supervisor to review the receiving error log.",
};

async function getUngroupedCartonCount(wrrId: string): Promise<number> {
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) return 0;
  const rows = await db.select({
    wrrItemId: receivingPalletDraftContents.wrrItemId,
    cartonCount: receivingPalletDraftContents.cartonCount,
  }).from(receivingPalletDraftContents)
    .innerJoin(receivingPalletDrafts, eq(receivingPalletDrafts.id, receivingPalletDraftContents.draftId))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"])));
  const groupedByLine = new Map<string, number>();
  for (const row of rows) {
    if (row.wrrItemId) groupedByLine.set(row.wrrItemId, (groupedByLine.get(row.wrrItemId) ?? 0) + row.cartonCount);
  }
  return countUngroupedCartons(
    wrr.items.map((line) => ({
      id: line.id,
      expected: line.expectedCartonCount ?? (line.spq ? line.expectedQty / line.spq : 0),
    })),
    groupedByLine,
  );
}

export default async function PlaceReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ error?: string; requestId?: string; reviewKey?:string; reference?:string; scannedPalletId?:string; scanCount?:string; split?:string; edit?:string; batchTotal?:string; confirmedDraftId?:string; scanNotice?:string }> }) {
  const { wrrId, draftId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.confirm")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  const ungroupedCartons = await getUngroupedCartonCount(wrrId);
  if (ungroupedCartons > 0) redirect(`/receiving/${wrrId}/receive/pallet/new?needs_pallets=1`);
  const draft = (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status, estimatedWeightKg: receivingPalletDrafts.estimatedWeightKg, measuredWeightKg: receivingPalletDrafts.measuredWeightKg, measuredLengthCm: receivingPalletDrafts.measuredLengthCm, measuredWidthCm: receivingPalletDrafts.measuredWidthCm })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id,draftId),eq(receivingPalletDrafts.wrrId,wrrId))).limit(1))[0];
  if (!draft || draft.status !== "staged") notFound();
  const stagedDrafts = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, createdAt: receivingPalletDrafts.createdAt })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
    .orderBy(receivingPalletDrafts.createdAt);
  const committedDrafts = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, createdAt: receivingPalletDrafts.createdAt })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "committed")))
    .orderBy(receivingPalletDrafts.createdAt);
  const draftsNeedingLocations = await getPalletDraftsNeedingLocations(wrrId);
  const contents = await db.select({ id: receivingPalletDraftContents.id, wrrItemId: receivingPalletDraftContents.wrrItemId, itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: sql<string>`COALESCE(${receivingPalletDraftContents.unitCbmSnapshot}, ${wrrItems.unitCbm}, ${items.volumeCbm})`, uom: wrrItems.uom, lengthCm: items.lengthCm, widthCm: items.widthCm, heightCm: items.heightCm, boxesPerPallet: items.boxesPerPallet, weightKg: sql<string | null>`COALESCE(${receivingPalletDraftContents.unitWeightKgSnapshot},${items.weightKg})` })
    .from(receivingPalletDraftContents).innerJoin(items,eq(items.id,receivingPalletDraftContents.itemId)).innerJoin(wrrItems,eq(wrrItems.id,receivingPalletDraftContents.wrrItemId)).where(eq(receivingPalletDraftContents.draftId,draftId));
  if (!contents.length) notFound();
  const savedAllocations = await db.select({ draftContentId: receivingPalletDraftAllocations.draftContentId, locationId: receivingPalletDraftAllocations.locationId, locationLabel: locations.label, cartonCount: receivingPalletDraftAllocations.cartonCount })
    .from(receivingPalletDraftAllocations).innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId)).where(eq(receivingPalletDraftAllocations.draftId, draftId));
  const confirmedDraftId = /^[0-9a-f-]{36}$/i.test(query.confirmedDraftId ?? "") ? query.confirmedDraftId! : "";
  const justConfirmed = confirmedDraftId ? (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id, confirmedDraftId), eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "committed"))).limit(1))[0] : undefined;
  const justConfirmedRows = justConfirmed ? await db.select({ itemCode: items.code, itemName: items.name, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftAllocations.cartonCount, locationLabel: locations.label })
    .from(receivingPalletDraftAllocations)
    .innerJoin(receivingPalletDraftContents, eq(receivingPalletDraftContents.id, receivingPalletDraftAllocations.draftContentId))
    .innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId))
    .innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId))
    .where(eq(receivingPalletDraftAllocations.draftId, justConfirmed.id)) : [];
  const requiredLabelScans = Math.max(1, new Set(savedAllocations.map((allocation) => allocation.locationId)).size);
  const requestedScanCount = Number(query.scanCount ?? 0);
  const verifiedLabelScans = Number.isInteger(requestedScanCount) ? Math.max(0, Math.min(requiredLabelScans, requestedScanCount)) : 0;
  const palletIdMatched = normalisePalletId(query.scannedPalletId ?? "") === normalisePalletId(draft.palletId);
  const palletVerified = palletIdMatched && verifiedLabelScans >= requiredLabelScans;
  const editingAllocations = query.edit === "1" || savedAllocations.length === 0 || draftsNeedingLocations.includes(draftId);
  const destinationSelected = !editingAllocations && savedAllocations.length > 0;
  const currentStep: ReceivingStepId = editingAllocations ? "location" : "confirmation";
  const completedSteps: ReceivingStepId[] = ["grouping"];
  if (destinationSelected) completedSteps.push("location", "qr");
  let locationOptions: LocationOption[] = [];
  let locationOptionsUnavailable = false;
  try {
    // Show locations with room for at least one carton. The editor applies
    // the selected carton count to remaining CBM before allowing save.
    const storageRows = await db.select({
      id: locations.id,
      label: locations.label,
      rack: locations.rack,
      position: locations.position,
      level: locations.level,
      isActive: locations.isActive,
      isMerged: sql<boolean>`EXISTS (SELECT 1 FROM public.warehouse_location_merge_members m WHERE m.component_location_id=${locations.id} AND m.ended_at IS NULL)`,
      maxCbmCapacity: locations.maxCbmCapacity,
      maxWeightKg: locations.maxWeightKg,
      maxStackHeightCm: locations.maxStackHeightCm,
      lengthCm: locations.lengthCm,
      widthCm: locations.widthCm,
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
    const requiredCbm = Math.min(...contents.map((content) => Number(content.unitCbm || 0)));
    const requiredCbmVerified = contents.every((content) => Number(content.unitCbm) > 0);
    const storageCandidates = storageRows.map((candidate) => {
      const maximum = Number(candidate.maxCbmCapacity || 0);
      const occupied = Number(candidate.occupiedCbm || 0);
      const assessment = assessReceivingLocation({
        locationLabel: displayLocationLabel(candidate.label) ?? "Storage position", isActive: candidate.isActive, isMerged: candidate.isMerged, maximumCbm: maximum, occupiedCbm: occupied,
        requiredCbm, requiredCbmVerified,
      });
      return { ...candidate, maximum, occupied, ...assessment, unavailable: assessment.disabled };
    }).filter((candidate) => candidate.label)
      .sort((a, b) => a.recommendationRank - b.recommendationRank || b.remainingCbm - a.remainingCbm ||
        a.label!.localeCompare(b.label!, undefined, { numeric: true, sensitivity: "base" }));
    locationOptions = [
      ...storageCandidates.map((candidate) => ({
        id: candidate.id,
        label: displayLocationCoordinates(candidate.rack, candidate.position, candidate.level) ?? displayLocationLabel(candidate.label) ?? candidate.label!,
        searchTerms: [candidate.label!, ...candidate.label!.split(/[\s_-]+/).filter(Boolean)],
        detail: candidate.reason,
        recommendationRank: candidate.recommendationRank,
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
  const allBatchDrafts = [...committedDrafts, ...stagedDrafts]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const batchLocationRows = allBatchDrafts.length > 0
    ? await db.select({
      draftId: receivingPalletDraftAllocations.draftId,
      locationLabel: locations.label,
      rack: locations.rack,
      position: locations.position,
      level: locations.level,
    })
      .from(receivingPalletDraftAllocations)
      .innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId))
      .where(inArray(receivingPalletDraftAllocations.draftId, allBatchDrafts.map((pallet) => pallet.id)))
    : [];
  const batchLocationsByDraft = new Map<string, string[]>();
  for (const row of batchLocationRows) {
    const label = displayLocationCoordinates(row.rack, row.position, row.level)
      ?? displayLocationLabel(row.locationLabel)
      ?? row.locationLabel;
    if (!label) continue;
    const labels = batchLocationsByDraft.get(row.draftId) ?? [];
    if (!labels.includes(label)) labels.push(label);
    batchLocationsByDraft.set(row.draftId, labels);
  }
  const batchTotal = Math.max(allBatchDrafts.length, Number.isInteger(requestedBatchTotal) && requestedBatchTotal > 0 ? requestedBatchTotal : 0, 1);
  const batchOrdinal = Math.max(1, allBatchDrafts.findIndex((pallet) => pallet.id === draftId) + 1);
  async function place(formData: FormData) {
    "use server";
    const actionResolver = await createPageResolver();
    const flowAction = String(formData.get("flowAction") ?? "place");
    const scannedPallet = String(formData.get("scannedPalletId") ?? "").trim();
    const submittedScanCount = Number(formData.get("scanCount") ?? 0);
    const requestKey = String(formData.get("idempotencyKey") ?? "");
    const batchTotalParam = String(formData.get("batchTotal") ?? "");
    async function commitScannedPallet(targetDraftId: string, targetPalletId: string, scanCount: number) {
      const allocations = await db.select({
        draftContentId: receivingPalletDraftAllocations.draftContentId,
        locationId: receivingPalletDraftAllocations.locationId,
        locationLabel: locations.label,
        cartonCount: receivingPalletDraftAllocations.cartonCount,
      }).from(receivingPalletDraftAllocations)
        .innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId))
        .where(eq(receivingPalletDraftAllocations.draftId, targetDraftId));
      if (allocations.length === 0) {
        redirect(`/receiving/${wrrId}/receive/pallet/${targetDraftId}/place?error=incomplete_pallet&requestId=${encodeURIComponent(requestKey)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      }
      const requiredScans = Math.max(1, new Set(allocations.map((allocation) => allocation.locationId)).size);
      if (scanCount < requiredScans) {
        redirect(`/receiving/${wrrId}/receive/pallet/${targetDraftId}/place?requestId=${encodeURIComponent(requestKey)}&scannedPalletId=${encodeURIComponent(targetPalletId)}&scanCount=${scanCount}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      }
      const result = await commitReceivingPalletDraft(actionResolver, {
        draftId: targetDraftId,
        scannedPalletId: targetPalletId,
        idempotencyKey: requestKey,
        placementConfirmed: true,
        verifiedAllocations: allocations.map((allocation) => ({
          draftContentId: allocation.draftContentId,
          locationId: allocation.locationId,
          locationLabel: displayLocationLabel(allocation.locationLabel) ?? "",
          cartonCount: allocation.cartonCount,
        })),
        expiryAcknowledgement: formData.get("expiryAcknowledged") === "on" ? {
          acknowledged: true,
          reason: String(formData.get("expiryReason") ?? ""),
          reviewKey: String(formData.get("expiryReviewKey") ?? ""),
        } : undefined,
      });
      if (result.ok) {
        const nextDraft = (await db.select({ id: receivingPalletDrafts.id })
          .from(receivingPalletDrafts)
          .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged"), ne(receivingPalletDrafts.id, targetDraftId)))
          .orderBy(receivingPalletDrafts.createdAt)
          .limit(1))[0];
        if (nextDraft) redirect(`/receiving/${wrrId}/receive/pallet/${nextDraft.id}/place?batchTotal=${encodeURIComponent(batchTotalParam)}&confirmedDraftId=${encodeURIComponent(targetDraftId)}`);
        redirect(`/receiving/${wrrId}/receive/pallet/new?result=pallet_placed&pallet=${encodeURIComponent(result.palletId)}&location=${encodeURIComponent(result.locationLabel)}&cartons=${result.cartons}&confirmedDraftId=${encodeURIComponent(targetDraftId)}`);
      }
      const reviewKey = result.code === "expiry_acknowledgement_required" ? result.reviewKey : "";
      redirect(`/receiving/${wrrId}/receive/pallet/${targetDraftId}/place?error=${result.code}&requestId=${encodeURIComponent(requestKey)}&scannedPalletId=${encodeURIComponent(targetPalletId)}&scanCount=${requiredScans}&batchTotal=${encodeURIComponent(batchTotalParam)}${reviewKey ? `&reviewKey=${encodeURIComponent(reviewKey)}` : ""}${result.reference ? `&reference=${encodeURIComponent(result.reference)}` : ""}`);
    }
    if (await getUngroupedCartonCount(wrrId) > 0) redirect(`/receiving/${wrrId}/receive/pallet/new?needs_pallets=1`);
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
      if (palletVerified) redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?scannedPalletId=${encodeURIComponent(draft.palletId)}&requestId=${encodeURIComponent(requestKey)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/label?requestId=${encodeURIComponent(requestKey)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    if (flowAction === "verify_qr") {
      if (normalisePalletId(scannedPallet) !== normalisePalletId(draft.palletId)) {
        // Keep the scanned-value canonicalization aligned with the database
        // expression, which strips separators from stored Pallet IDs.
        const scanKey = normalisePalletId(scannedPallet).replace(/[^A-Z0-9]/g, "");
        const scannedDraft = (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status, wrrId: receivingPalletDrafts.wrrId })
          .from(receivingPalletDrafts)
          .where(sql`upper(regexp_replace(${receivingPalletDrafts.palletId}, '[^A-Za-z0-9]', '', 'g')) = ${scanKey}`)
          .limit(1))[0];
        if (scannedDraft?.wrrId === wrrId && scannedDraft.status === "staged") {
          await commitScannedPallet(scannedDraft.id, scannedDraft.palletId, 1);
          return;
        }
        if (scannedDraft?.wrrId === wrrId && scannedDraft.status === "committed") {
          const nextDraft = (await db.select({ id: receivingPalletDrafts.id })
            .from(receivingPalletDrafts)
            .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
            .orderBy(receivingPalletDrafts.createdAt)
            .limit(1))[0];
          if (nextDraft) redirect(`/receiving/${wrrId}/receive/pallet/${nextDraft.id}/place?batchTotal=${encodeURIComponent(batchTotalParam)}&scanNotice=already_verified`);
          redirect(`/receiving/${wrrId}/receive/pallet/new?result=pallet_placed&pallet=${encodeURIComponent(scannedDraft.palletId)}&confirmedDraftId=${encodeURIComponent(scannedDraft.id)}`);
        }
        const reason = scannedDraft?.wrrId === wrrId && scannedDraft.status === "committed" ? "already_scanned"
          : scannedDraft?.wrrId === wrrId ? "incomplete_pallet"
            : scannedDraft ? "different_wrr" : "pallet_not_found";
        redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=${reason}&requestId=${encodeURIComponent(requestKey)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      }
      const savedLocations = await db.select({ locationId: receivingPalletDraftAllocations.locationId })
        .from(receivingPalletDraftAllocations)
        .where(eq(receivingPalletDraftAllocations.draftId, draftId));
      const requiredScans = Math.max(1, new Set(savedLocations.map((row) => row.locationId)).size);
      const priorScans = Number(formData.get("scanCount") ?? 0);
      const scanCount = Number.isInteger(priorScans) ? Math.min(requiredScans, Math.max(0, priorScans) + 1) : 1;
      await commitScannedPallet(draftId, draft.palletId, scanCount);
      return;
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
    const requiredScans = Math.max(1, new Set(currentAllocations.map((allocation) => allocation.locationId)).size);
    if (!Number.isInteger(submittedScanCount) || submittedScanCount < requiredScans) {
      redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=pallet_scan_required&requestId=${encodeURIComponent(requestKey)}&scannedPalletId=${encodeURIComponent(scannedPallet)}&scanCount=${Math.max(0, Number.isInteger(submittedScanCount) ? submittedScanCount : 0)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    const input = {
      draftId,
      scannedPalletId: scannedPallet,
      idempotencyKey: requestKey,
      placementConfirmed: true,
      verifiedAllocations: currentAllocations.map((allocation) => ({
        draftContentId: allocation.draftContentId,
        locationId: allocation.locationId,
        locationLabel: displayLocationLabel(allocation.locationLabel) ?? "",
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
        redirect(`/receiving/${wrrId}/receive/pallet/${nextDraft.id}/place?batchTotal=${total}&confirmedDraftId=${encodeURIComponent(draftId)}`);
      }
      redirect(`/receiving/${wrrId}/receive/pallet/new?result=pallet_placed&pallet=${encodeURIComponent(result.palletId)}&location=${encodeURIComponent(result.locationLabel)}&cartons=${result.cartons}&confirmedDraftId=${encodeURIComponent(draftId)}`);
    }
    const expiryReviewKey = result.code === "expiry_acknowledgement_required" ? result.reviewKey : "";
    redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=${result.code}&requestId=${encodeURIComponent(input.idempotencyKey)}&scannedPalletId=${encodeURIComponent(input.scannedPalletId)}&batchTotal=${encodeURIComponent(batchTotalParam)}${expiryReviewKey ? `&reviewKey=${encodeURIComponent(expiryReviewKey)}` : ""}${result.reference ? `&reference=${encodeURIComponent(result.reference)}` : ""}`);
  }

  const batchSuffix = currentStep === "location" && batchTotal > 1 ? ` · pallet ${batchOrdinal} of ${batchTotal}` : "";
  const stepLabel = currentStep === "location" ? `Location assignment · Step 2 of 4${batchSuffix}` : `Confirmation · Step 4 of 4${batchTotal > 1 ? " · scan any pallet" : ""}`;
  const groupingHref = `/receiving/${wrrId}/receive/pallet/new?editDraftId=${encodeURIComponent(draftId)}`;
  const locationHref = `/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(requestId)}&batchTotal=${batchTotal}&edit=1${palletVerified ? `&scannedPalletId=${encodeURIComponent(draft.palletId)}` : ""}`;
  const labelHref = `/receiving/${wrrId}/receive/pallet/${draftId}/label?requestId=${encodeURIComponent(requestId)}&batchTotal=${batchTotal}`;
  const previousStepHref = currentStep === "confirmation" ? labelHref : groupingHref;
  const committedIds = new Set(committedDrafts.map((pallet) => pallet.id));
  const batchPalletStatuses = allBatchDrafts.map((pallet) => ({
    ...pallet,
    locations: batchLocationsByDraft.get(pallet.id) ?? [],
    status: pallet.id === query.confirmedDraftId && committedIds.has(pallet.id) ? "Verified" as const
      : committedIds.has(pallet.id) ? "Completed" as const
      : pallet.id === draftId && palletVerified ? "Verified" as const : "Pending" as const,
  }));
  const stepLinks = {
    grouping: groupingHref,
    ...(destinationSelected ? { location: locationHref } : {}),
    ...(destinationSelected ? { qr: labelHref } : {}),
  } satisfies Partial<Record<ReceivingStepId, string>>;

  return <ReceivingPageLayout wrrNumber={wrr.wrrNumber}>
    <ReceivingStepper current={currentStep} completed={completedSteps} links={stepLinks} />
    {currentStep === "confirmation" && <ReceivingStepBackLink href={previousStepHref} />}
    {justConfirmed && <section role="status" aria-live="polite" className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950">
      <h2 className="font-heading text-body-lg font-bold">Pallet placed · {justConfirmed.palletId}</h2>
      <ul className="mt-2 divide-y divide-emerald-200">
        {justConfirmedRows.map((row, index) => <li key={`${row.itemCode}-${row.lotNumber}-${row.locationLabel}-${index}`} className="grid gap-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <span className="min-w-0"><span className="block break-words font-body text-body-md font-semibold">{row.itemCode} · {row.itemName}</span><span className="block font-body text-body-md">Lot {row.lotNumber} · {displayLocationLabel(row.locationLabel) ?? "Storage location"}</span></span>
          <span className="font-mono text-body-md font-bold">{row.cartonCount} {row.cartonCount === 1 ? "carton" : "cartons"}</span>
        </li>)}
      </ul>
    </section>}
    <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600">{stepLabel}</p>
    <h1 className="mt-1 font-heading text-body-lg font-bold text-on-surface">{editingAllocations ? "Choose location" : "Confirm placement"}</h1>
    {query.scanNotice === "already_verified" && <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950">That pallet is already verified. Continue scanning the next pending pallet.</p>}
    {!editingAllocations && batchTotal > 1 && <section aria-label="Pallet verification status" className="mt-3 rounded-xl border border-slate-300 bg-white p-3">
      <h2 className="text-sm font-bold sm:text-base">Pallets in this receiving batch</h2>
      <ul tabIndex={0} className="mt-2 max-h-48 space-y-1.5 overflow-y-auto overscroll-contain pr-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" aria-label="Pallet status list">{batchPalletStatuses.map((pallet) => <li key={pallet.id} className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
        <span className="min-w-0">
          <span className="block break-all font-mono text-sm font-semibold leading-tight sm:text-base">{pallet.palletId}</span>
          <span className="mt-0.5 block text-xs text-slate-600">Location: {pallet.locations.length > 0 ? pallet.locations.join(" · ") : "Not assigned"}</span>
          {pallet.id === draftId && <span className="mt-0.5 block text-xs text-slate-600">{contents.length} product/lot {contents.length === 1 ? "line" : "lines"} · {contents.reduce((total, row) => total + row.cartonCount, 0)} cartons</span>}
        </span>
        <span className={`shrink-0 text-xs font-semibold sm:text-sm ${pallet.status === "Completed" || pallet.status === "Verified" ? "text-emerald-700" : "text-amber-800"}`}>{pallet.status}</span>
      </li>)}</ul>
    </section>}
    {editingAllocations && query.scannedPalletId && <p role="status" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-base text-amber-950">This pallet is staged for this WRR but has no complete saved location allocation yet. Finish assigning its locations before scanning it again to confirm.</p>}
    {query.error && <div className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-rose-900"><p role="alert" className="text-base">{messages[query.error] ?? "The pallet could not be placed. Nothing was posted. Review the pallet and retry."}</p>{query.reference && /^[A-Za-z0-9_.:-]{1,100}$/.test(query.reference) && <p className="mt-1 text-xs font-medium">Support code: {query.reference}</p>}</div>}
    {!editingAllocations && ["invalid_status", "not_found"].includes(query.error ?? "") && <Link href="/receiving" className="mt-3 flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-4 text-sm font-bold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Return to Receiving queue</Link>}
    {!editingAllocations && ["capacity_exceeded", "location_occupied", "location_unavailable"].includes(query.error ?? "") && <Link href={locationHref} className="mt-3 flex min-h-12 items-center justify-center rounded-lg border border-primary px-4 text-sm font-bold text-primary hover:bg-blue-50">Change storage location</Link>}
    <form id="location-allocation-form" action={place} className={`mt-4 space-y-3 ${editingAllocations ? "rounded-2xl border border-outline-variant/50 bg-surface-white p-4 sm:p-5" : ""}`}>
      {editingAllocations && <>
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        {locationOptionsUnavailable ? <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">Available locations could not be loaded. Refresh this page to try again; inventory has not been posted.</p> : locationOptions.length === 0 ? <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">No Storage locations are configured. Ask a supervisor to review locations before placing this pallet.</p> : <>{locationOptions.every((option) => option.disabled) && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">No Storage position has enough free CBM for this allocation.</p>}<StorageAllocationEditor contents={contents.map((row) => ({ id: row.id, itemName: row.itemName, lotNumber: row.lotNumber, cartonCount: row.cartonCount, quantity: row.quantity, uom: row.uom, unitCbm: Number(row.unitCbm) || 0 }))} options={locationOptions} initialAllocations={savedAllocations.map((row) => ({ draftContentId: row.draftContentId, locationId: row.locationId, cartonCount: row.cartonCount }))} nextStepLabel={draftsNeedingLocations.some((pendingDraftId) => pendingDraftId !== draftId) ? "Next pallet" : "Proceed to Step 3"} batchPallets={(draftsNeedingLocations.length > 0 ? stagedDrafts : stagedDrafts.filter((staged) => staged.id === draftId)).map((staged) => ({ ...staged, completed: !draftsNeedingLocations.includes(staged.id), locationLabel: (batchLocationsByDraft.get(staged.id) ?? []).join(", ") }))} currentDraftId={draftId} /></>}
      </>}

      {!editingAllocations && <>
        {!palletVerified && <>
          <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-950">Scan the Pallet ID label for each location. {Math.min(verifiedLabelScans + 1, requiredLabelScans)} of {requiredLabelScans} scans required.</p>
          <input type="hidden" name="scanCount" value={verifiedLabelScans} />
        </>}
        <PalletQrScanInput palletId={draft.palletId} isVerified={palletVerified} />
      </>}

      {!editingAllocations && !palletVerified && <>
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        <input type="hidden" name="flowAction" value="verify_qr" />
      </>}

      {palletVerified && !editingAllocations && <>
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">All required Pallet ID labels were scanned. Review the placement issue below, then retry the pallet confirmation.</p>
        <input type="hidden" name="scannedPalletId" value={query.scannedPalletId ?? draft.palletId} />
        <input type="hidden" name="scanCount" value={verifiedLabelScans} />
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        <input type="hidden" name="expiryReviewKey" value={query.reviewKey ?? ""} />
        <div className="space-y-3">
          {query.error === "expiry_acknowledgement_required" && <section className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
            <label className="flex min-h-14 items-start gap-3 text-sm text-amber-950"><input type="checkbox" name="expiryAcknowledged" className="mt-1 h-5 w-5" /><span>I reviewed the expiry warning for this placement.</span></label>
            <label htmlFor="expiry-reason" className="block text-sm font-semibold text-amber-950">Reason</label>
            <textarea id="expiry-reason" name="expiryReason" maxLength={1000} required className="min-h-16 w-full rounded-lg border border-slate-400 bg-white p-2 text-sm" />
          </section>}
          <ReceivingSubmitButton pendingLabel="Placing pallet…" name="flowAction" value="place" className="min-h-14 w-full rounded-lg bg-primary px-4 py-2 text-body-md font-bold text-white hover:bg-primary/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">{query.error === "expiry_acknowledgement_required" ? "Confirm review and place pallet" : query.error ? "Retry placement" : "Confirm location and place pallet"}</ReceivingSubmitButton>
        </div>
      </>}
    </form>
  </ReceivingPageLayout>;
}
