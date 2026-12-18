import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { approvalRequests } from "@/lib/db/schema/approvals";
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
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { ReceivingStepper, type ReceivingStepId } from "@/components/receiving/ReceivingStepper";
import { StorageAllocationEditor } from "./StorageAllocationEditor";
import { getPalletDraftsNeedingLocations } from "@/lib/db/queries/receiving-pallet-allocation-progress";

const messages: Record<string, string> = {
  pallet_scan_mismatch: "The scanned value did not match this pallet after normalization. The pallet has not been placed; scan its label again or check that the open pallet is the one on the physical load.",
  pallet_scan_required: "Scan this pallet's QR label before confirming placement. Nothing was posted.",
  network_restricted: "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry.",
  location_unavailable: "That location is unavailable or cannot receive this pallet. Choose an active Storage location.",
  location_unverified: "Physical fit is not verified. The selected locations and cartons are saved. Request a supervisor's physical check before posting this pallet.",
  fit_approval_failed: "The physical-fit decision could not be saved. Nothing was posted. Check the request status and try again.",
  location_occupied: "That Storage location is occupied or assigned to another single-location pallet. Choose another location.",
  schema_outdated: "Pallet placement needs a database update before it can be saved. Nothing was posted. Ask a supervisor to apply the receiving update, then retry.",
  capacity_exceeded: "This Storage position's capacity or physical fit limits do not allow this pallet. Choose another suitable position or ask a supervisor to review its configuration.",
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
  const draft = (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status })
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
  const contents = await db.select({ id: receivingPalletDraftContents.id, wrrItemId: receivingPalletDraftContents.wrrItemId, itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: sql<string>`COALESCE(${receivingPalletDraftContents.unitCbmSnapshot}, ${wrrItems.unitCbm}, ${items.volumeCbm})`, uom: wrrItems.uom })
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
  const fitApproval = (await db.select({ id: approvalRequests.id, status: approvalRequests.status, requesterUserId: approvalRequests.requesterUserId })
    .from(approvalRequests)
    .where(and(eq(approvalRequests.targetResourceId, draftId), eq(approvalRequests.approvalType, "receiving_physical_fit"),
      sql`${approvalRequests.expiryAt}>now()`,
      sql`${approvalRequests.targetSnapshot}=public.receiving_fit_snapshot(${draftId}::uuid)`))
    .orderBy(sql`${approvalRequests.createdAt} DESC`).limit(1))[0];
  const fitReviewer = await requirePermission(resolver, "receiving_physical_fit.approve");
  const canApproveFit = fitReviewer.kind === "authorized" && fitReviewer.context.userId !== fitApproval?.requesterUserId;
  const editingAllocations = query.edit === "1" || savedAllocations.length === 0 || draftsNeedingLocations.includes(draftId);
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
      maxCbmCapacity: locations.maxCbmCapacity,
      lengthCm: locations.lengthCm,
      widthCm: locations.widthCm,
      heightCm: locations.heightCm,
      maxWeightKg: locations.maxWeightKg,
      maxPalletCount: locations.maxPalletCount,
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
      .where(and(eq(locations.locationType, "storage"), eq(locations.isActive, true)))
      .groupBy(locations.id, locations.label, locations.maxCbmCapacity);
    const storageCandidates = storageRows
      .map((candidate) => {
        const maximum = Number(candidate.maxCbmCapacity || 0);
        const occupied = Number(candidate.occupiedCbm || 0);
        return {
          ...candidate,
          maximum,
          occupied,
          remaining: Math.max(0, maximum - occupied),
          locationOccupied: Number(candidate.activePalletCount) + Number(candidate.stagedSinglePalletCount) >= candidate.maxPalletCount,
          reservedByStagedPallet: Number(candidate.stagedSinglePalletCount) > 0,
          capacityUnverified: !candidate.lengthCm || !candidate.widthCm || !candidate.heightCm || !candidate.maxWeightKg,
          isFull: Math.max(0, maximum - occupied) <= 0,
        };
      })
      .filter((candidate) => candidate.label)
      .sort((a, b) => Number(a.isFull) - Number(b.isFull) || a.remaining - b.remaining);
    locationOptions = [
      ...storageCandidates.map((candidate) => ({
        id: candidate.label!,
        label: candidate.label!,
        detail: candidate.locationOccupied
          ? "Storage · pallet slots are full"
          : candidate.isFull ? "Storage · at capacity" : `Storage · ${candidate.remaining.toFixed(2)} CBM remaining`,
        disabled: candidate.locationOccupied || candidate.isFull,
        capacity: {
          occupied: candidate.occupied,
          maximum: candidate.maximum,
          remaining: candidate.remaining,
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
      const result = await saveReceivingPalletDraftAllocations(actionResolver, { draftId, allocations: allocations as Array<{ draftContentId: string; locationLabel: string; cartonCount: number }> });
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
  const stepLabel = currentStep === "location" ? `Location assignment · Step 2 of 4${batchSuffix}` : `Storage confirmation · Step 4 of 4${batchSuffix}`;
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
    ...(destinationSelected ? { location: locationHref } : {}),
    ...(destinationSelected ? { qr: labelHref } : {}),
  } satisfies Partial<Record<ReceivingStepId, string>>;

  return <main className="mx-auto min-h-screen max-w-2xl bg-slate-50 px-4 pt-4 pb-6 text-slate-950">
    <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="mb-4" />
    <ReceivingStepper current={currentStep} completed={completedSteps} links={stepLinks} />
    {!editingAllocations && <Link href={previousStepHref} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5">{previousStepLabel}</Link>}
    {editingAllocations && <Link href={previousStepHref} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5">{previousStepLabel}</Link>}
    <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600">{stepLabel}</p>
    <h1 className="mt-1 text-2xl font-bold">{editingAllocations ? "Choose location" : "Confirm placement"}</h1>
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
    {!editingAllocations && fitApproval && <p role="status" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">Physical fit {fitApproval.status === "approved" ? "Approved" : fitApproval.status === "rejected" ? "Rejected" : "Pending Approval"}. {fitApproval.status === "approved" ? "Retry placement to recheck capacity and post this pallet." : fitApproval.status === "rejected" ? "The pallet remains staged. Change its location, then request another physical check." : "The pallet and selected locations remain saved while a supervisor checks the fit."}</p>}
    {!editingAllocations && query.error === "location_unverified" && !fitApproval && <form action={place} className="mt-3"><input type="hidden" name="flowAction" value="request_fit_approval"/><input type="hidden" name="scannedPalletId" value={query.scannedPalletId ?? ""}/><button className="min-h-12 rounded-lg bg-primary px-4 font-bold text-white">Request physical-fit approval</button></form>}
    {!editingAllocations && fitApproval?.status === "pending" && canApproveFit && <form action={place} className="mt-3 grid gap-2 rounded-xl border border-slate-300 bg-white p-3"><input type="hidden" name="fitRequestId" value={fitApproval.id}/><input type="hidden" name="scannedPalletId" value={query.scannedPalletId ?? ""}/><label className="text-sm font-semibold">Physical check and decision reason<input name="fitReason" required minLength={10} className="mt-1 min-h-11 w-full rounded-lg border border-slate-400 px-3"/></label><div className="flex gap-2"><button name="flowAction" value="approve_fit" className="min-h-11 rounded-lg bg-emerald-700 px-4 font-bold text-white">Approve fit</button><button name="flowAction" value="reject_fit" className="min-h-11 rounded-lg border border-rose-700 px-4 font-bold text-rose-800">Reject fit</button></div></form>}
    <form id="location-allocation-form" action={place} className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      {editingAllocations && <>
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        {locationOptionsUnavailable ? <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">Available locations could not be loaded. Refresh this page to try again; inventory has not been posted.</p> : locationOptions.length === 0 ? <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">No Storage locations are configured. Ask a supervisor to review locations before placing this pallet.</p> : <>{locationOptions.every((option) => option.disabled) && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">No Storage position has enough free CBM and pallet slots for this allocation.</p>}<StorageAllocationEditor contents={contents.map((row) => ({ id: row.id, itemName: row.itemName, lotNumber: row.lotNumber, cartonCount: row.cartonCount, quantity: row.quantity, uom: row.uom, unitCbm: Number(row.unitCbm) || 0 }))} options={locationOptions} initialAllocations={savedAllocations.map((row) => ({ draftContentId: row.draftContentId, locationLabel: row.locationLabel ?? "", cartonCount: row.cartonCount }))} nextStepLabel={draftsNeedingLocations.some((pendingDraftId) => pendingDraftId !== draftId) ? "Proceed to Step 2" : "Proceed to Step 3"} batchPallets={(draftsNeedingLocations.length > 0 ? stagedDrafts : stagedDrafts.filter((staged) => staged.id === draftId)).map((staged) => ({ ...staged, completed: !draftsNeedingLocations.includes(staged.id) }))} currentDraftId={draftId} /></>}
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
  </main>;
}
