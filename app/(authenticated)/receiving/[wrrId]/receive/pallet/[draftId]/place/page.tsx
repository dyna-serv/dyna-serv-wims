import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { lots } from "@/lib/db/schema/lots";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { pallets } from "@/lib/db/schema/pallets";
import { wrrItems } from "@/lib/db/schema/wrr";
import { commitReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { type LocationOption } from "../../../_components/LocationCombobox";
import { RefreshingDestinationPicker } from "./RefreshingDestinationPicker";
import { PalletQrScanInput } from "./PalletQrScanInput";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { ReceivingStepper, type ReceivingStepId } from "@/components/receiving/ReceivingStepper";

const messages: Record<string, string> = {
  network_restricted: "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry.",
  location_unavailable: "That location is unavailable or cannot receive a pallet. Scan an active Storage or Inspection location.",
  location_occupied: "That Storage location already has a pallet. Scan another active location.",
  capacity_exceeded: "That location does not have enough remaining capacity for this pallet. Scan another suitable active location.",
  over_quantity: "This pallet would exceed the WRR cartons still available. Review the remaining carton count and correct the pallet contents.",
  item_not_enrolled: "A pallet item is no longer active or enrolled to this Organization. Ask a supervisor to review Master Data.",
  expiry_blocked: "This item cannot be stored under its expiry policy. Scan an Inspection location or ask a supervisor to review the item.",
  expiry_acknowledgement_required: "This storage placement needs an expiry review. Check the acknowledgement, enter a reason, then submit again. The review is tied to this pallet and destination.",
  pallet_scan_required: "Scan this pallet QR before confirming placement.",
  pallet_scan_mismatch: "That QR belongs to a different pallet. Scan the Pallet ID shown on this page.",
  idempotency_conflict: "This placement request was already used for a different result. Refresh the WRR and review the pallet status.",
  commit_failed: "The Pallet ID was verified, but placement did not complete. Nothing was posted. Your scanned Pallet ID is kept so you can retry; if it fails again, ask a supervisor to check the receiving error log.",
};

export default async function PlaceReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ error?: string; requestId?: string; reviewKey?:string; location?:string; scannedPalletId?:string; split?:string; batchTotal?:string }> }) {
  const { wrrId, draftId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.confirm")).kind !== "authorized") notFound();
  const canSplit = (await requirePermission(resolver, "pallets.split")).kind === "authorized";
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  const draft = (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id,draftId),eq(receivingPalletDrafts.wrrId,wrrId))).limit(1))[0];
  if (!draft || draft.status !== "staged") notFound();
  const stagedDrafts = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
    .orderBy(receivingPalletDrafts.createdAt);
  const contents = await db.select({ itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: wrrItems.unitCbm, uom: wrrItems.uom })
    .from(receivingPalletDraftContents).innerJoin(items,eq(items.id,receivingPalletDraftContents.itemId)).innerJoin(wrrItems,eq(wrrItems.id,receivingPalletDraftContents.wrrItemId)).where(eq(receivingPalletDraftContents.draftId,draftId));
  if (!contents.length) notFound();
  const palletVerified = query.scannedPalletId === draft.palletId;
  const destinationSelected = Boolean(query.location?.trim());
  const currentStep: ReceivingStepId = !destinationSelected ? "location" : !palletVerified ? "qr" : "confirmation";
  const completedSteps: ReceivingStepId[] = ["grouping"];
  if (destinationSelected) completedSteps.push("location");
  if (palletVerified) completedSteps.push("qr");
  const requiredPalletCbm = contents.reduce((total, row) => total + row.cartonCount * Number(row.unitCbm || 0), 0);
  let locationOptions: LocationOption[] = [];
  let locationOptionsUnavailable = false;
  try {
    // Match the commit action's per-carton CBM calculation and one-pallet per
    // Storage position rule so suggestions are filtered using the same source.
    const storageRows = await db.select({
      id: locations.id,
      label: locations.label,
      maxCbmCapacity: locations.maxCbmCapacity,
      occupiedCbm: sql<string>`COALESCE(SUM(CASE
        WHEN ${palletContents.id} IS NOT NULL THEN ${palletContents.cartonCount} * COALESCE(${wrrItems.unitCbm}, 0)
        ELSE ${pallets.cartonCount} * COALESCE(${wrrItems.unitCbm}, ${items.volumeCbm}, 0)
      END), 0)::numeric`,
      hasActivePallet: sql<boolean>`COALESCE(BOOL_OR(${pallets.id} IS NOT NULL), FALSE)`,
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
        };
      })
      .filter((candidate) => candidate.label && !candidate.hasActivePallet && candidate.remaining >= requiredPalletCbm)
      .sort((a, b) => a.remaining - b.remaining);
    const inspectionCandidates = await db.select({ id: locations.id, label: locations.label })
      .from(locations)
      .where(and(eq(locations.locationType, "inspection"), eq(locations.isActive, true)));
    locationOptions = [
      ...storageCandidates.map((candidate) => ({
        id: candidate.label!,
        label: candidate.label!,
        detail: `Storage · this pallet needs ${requiredPalletCbm.toFixed(2)} CBM`,
        capacity: {
          occupied: candidate.occupied,
          maximum: candidate.maximum,
          remaining: candidate.remaining,
        },
      })),
      ...inspectionCandidates
        .filter((candidate): candidate is { id: string; label: string } => Boolean(candidate.label))
        .map((candidate) => ({
          id: candidate.label,
          label: candidate.label,
          detail: "Inspection location",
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
    const selectedLocation = String(formData.get("locationLabel") ?? "").trim();
    const scannedPallet = String(formData.get("scannedPalletId") ?? "").trim();
    const requestKey = String(formData.get("idempotencyKey") ?? "");
    const batchTotalParam = String(formData.get("batchTotal") ?? "");
    if (flowAction === "save_location") {
      const eligible = locationOptions.some((option) => option.label.toLowerCase() === selectedLocation.toLowerCase());
      if (!eligible) redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=location_unavailable&requestId=${encodeURIComponent(requestKey)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(requestKey)}&location=${encodeURIComponent(selectedLocation)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    if (flowAction === "verify_qr") {
      if (scannedPallet !== draft.palletId) redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=pallet_scan_mismatch&requestId=${encodeURIComponent(requestKey)}&location=${encodeURIComponent(selectedLocation)}&scannedPalletId=${encodeURIComponent(scannedPallet)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
      redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(requestKey)}&location=${encodeURIComponent(selectedLocation)}&scannedPalletId=${encodeURIComponent(scannedPallet)}&batchTotal=${encodeURIComponent(batchTotalParam)}`);
    }
    const input = {
      draftId,
      scannedPalletId: scannedPallet,
      locationLabel: selectedLocation,
      idempotencyKey: requestKey,
      presenceAttested: formData.get("presenceAttested") === "on",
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
      redirect(`/receiving/${wrrId}/receive?result=pallet_placed&pallet=${encodeURIComponent(result.palletId)}&location=${encodeURIComponent(result.locationLabel)}&cartons=${result.cartons}`);
    }
    redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=${result.code}&requestId=${encodeURIComponent(input.idempotencyKey)}&location=${encodeURIComponent(input.locationLabel)}&scannedPalletId=${encodeURIComponent(input.scannedPalletId)}&batchTotal=${encodeURIComponent(batchTotalParam)}${result.reviewKey?`&reviewKey=${encodeURIComponent(result.reviewKey)}`:""}`);
  }

  const batchSuffix = batchTotal > 1 ? ` · pallet ${batchOrdinal} of ${batchTotal}` : "";
  const stepLabel = !destinationSelected ? `Location assignment · Step 2 of 4${batchSuffix}` : !palletVerified ? `Pallet QR · Step 3 of 4${batchSuffix}` : `Storage confirmation · Step 4 of 4${batchSuffix}`;
  const groupingHref = `/receiving/${wrrId}/receive/pallet/new`;
  const locationHref = `/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(requestId)}&batchTotal=${batchTotal}`;
  const qrHref = `/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(requestId)}&location=${encodeURIComponent(query.location ?? "")}&batchTotal=${batchTotal}`;
  const previousStepHref = !destinationSelected ? groupingHref : palletVerified ? qrHref : locationHref;
  const previousStepLabel = !destinationSelected ? "Back to pallet grouping" : palletVerified ? "Back to QR verification" : "Back to location selection";
  const stepLinks = {
    grouping: groupingHref,
    ...(destinationSelected ? { location: locationHref } : {}),
    ...(palletVerified ? { qr: qrHref } : {}),
  } satisfies Partial<Record<ReceivingStepId, string>>;

  return <main className="mx-auto min-h-screen max-w-2xl bg-slate-50 px-4 pt-4 pb-6 text-slate-950">
    <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="mb-4" />
    <ReceivingStepper current={currentStep} completed={completedSteps} links={stepLinks} />
    <Link href={previousStepHref} className="mt-3 inline-flex min-h-10 items-center rounded-full border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5">← {previousStepLabel}</Link>
    <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600">{stepLabel}</p>
    <h1 className="mt-1 text-2xl font-bold">{!destinationSelected ? "Choose the pallet location" : !palletVerified ? "Verify the pallet QR" : "Confirm pallet placement"}</h1>
    <p className="mt-2 text-sm text-slate-700">{!destinationSelected ? "Choose the Storage or Inspection location for this pallet. The location is checked again before inventory is posted." : !palletVerified ? "The location is saved. Scan the QR printed for this pallet to continue." : "Review the location and confirm that this labeled pallet and its cartons are physically present."}</p>
    {batchTotal > 1 && <p role="status" className="mt-3 rounded-lg border border-brand-navy/20 bg-brand-navy/5 p-3 text-sm font-semibold text-brand-navy">This receiving batch has {batchTotal} pallets. Scan and confirm pallet {batchOrdinal} of {batchTotal}; every pallet QR must be verified.</p>}
    {query.split === "1" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">The pallet was split into two Pallet IDs. Choose a location for each pallet below before continuing to QR verification.</p>}
    <section className="mt-4 rounded-xl border border-slate-300 bg-white p-3">
      <p className="font-mono text-lg font-bold">{draft.palletId}</p>
      <ul className="mt-2 divide-y divide-slate-200">{contents.map((row,index)=><li key={`${row.itemCode}-${row.lotNumber}-${index}`} className="py-2 text-sm"><span className="font-semibold">{row.itemName}</span><span className="block text-slate-700">Lot {row.lotNumber} · {row.cartonCount} cartons · {row.quantity} {row.uom}</span></li>)}</ul>
    </section>
    {stagedDrafts.length > 1 && <section aria-label="Pallets awaiting locations" className="mt-4 rounded-xl border border-slate-300 bg-white p-3">
      <h2 className="text-base font-bold">Pallets in this receiving batch</h2>
      <p className="mt-1 text-sm text-slate-700">Choose a location for each pallet before scanning its QR.</p>
      <ul className="mt-2 space-y-2">{stagedDrafts.map((staged) => <li key={staged.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2"><span className="font-mono text-sm font-bold">{staged.palletId}</span>{staged.id === draftId ? <span className="text-sm font-semibold text-emerald-700">Current pallet</span> : <Link href={`/receiving/${wrrId}/receive/pallet/${staged.id}/place?batchTotal=${batchTotal}`} className="text-sm font-bold text-brand-navy hover:underline">Choose location →</Link>}</li>)}</ul>
    </section>}
    {query.error && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-base text-rose-900">{messages[query.error] ?? "The pallet could not be placed. Nothing was posted. Review the pallet and retry."}</p>}
    <form action={place} className="mt-4 space-y-3">
      {!destinationSelected && <section aria-label="Location assignment" className="space-y-3 rounded-xl border border-slate-300 bg-white p-3">
        <h2 className="text-base font-bold">2. Choose pallet location</h2>
        <label htmlFor="location-label" className="block text-sm font-semibold">Storage or Inspection location</label>
        {locationOptionsUnavailable ? <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">Available locations could not be loaded. Refresh this page to try again; inventory has not been posted.</p> : locationOptions.length === 0 ? <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">No eligible Storage or Inspection location is available. Ask a supervisor to review locations before placing this pallet.</p> : <RefreshingDestinationPicker id="location-label" name="locationLabel" options={locationOptions} defaultValue="" placeholder="Scan or search location" />}
        <p id="location-help" className="text-sm text-slate-700">Suggestions are capacity-checked for this pallet. Availability is checked again when you confirm.</p>
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        <button type="submit" name="flowAction" value="save_location" disabled={locationOptionsUnavailable || locationOptions.length === 0} className="min-h-12 w-full rounded-lg bg-brand-navy px-4 py-2 text-base font-bold text-white hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50">Continue to pallet QR</button>
        {canSplit && <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/split`} className="flex min-h-11 items-center justify-center rounded-lg border border-brand-navy px-4 py-2 text-sm font-bold text-brand-navy hover:bg-brand-navy/5">Split cartons into two pallets</Link>}
      </section>}

      {destinationSelected && <section aria-label="Pallet destination" className="space-y-2 rounded-xl border border-slate-300 bg-white p-3">
        <div className="flex items-center justify-between gap-3"><h2 className="text-base font-bold">2. Pallet location</h2><span className="font-mono text-sm text-emerald-700">{query.location}</span></div>
        <label htmlFor="location-label" className="block text-sm font-semibold">Change location if needed</label>
        <RefreshingDestinationPicker id="location-label" name="locationLabel" options={locationOptions} defaultValue={query.location ?? ""} placeholder="Scan or search location" />
      </section>}

      {destinationSelected && <PalletQrScanInput palletId={draft.palletId} initialValue={query.scannedPalletId ?? ""} batchOrdinal={batchOrdinal} batchTotal={batchTotal} />}

      {destinationSelected && !palletVerified && <>
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        <button type="submit" name="flowAction" value="verify_qr" className="min-h-12 w-full rounded-lg bg-brand-navy px-4 py-2 text-base font-bold text-white hover:bg-brand-navy/90">Continue to confirmation</button>
      </>}

      {palletVerified && <section aria-label="Placement confirmation" className="space-y-3 rounded-xl border border-slate-300 bg-white p-3">
        <h2 className="text-base font-bold">{batchTotal > 1 ? `4. Confirm pallet ${batchOrdinal} of ${batchTotal}` : "4. Confirm placement"}</h2>
        <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="presenceAttested" required className="mt-1 h-5 w-5" /><span>I confirm this labeled pallet and every listed carton are physically present at the selected location.</span></label>
        <details className="rounded-lg border border-slate-300 bg-white p-3">
          <summary className="min-h-9 cursor-pointer text-sm font-semibold">Expiry acknowledgement (if requested)</summary>
          {query.error === "expiry_acknowledgement_required" && <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{messages.expiry_acknowledgement_required}</p>}
          <label className="mt-2 flex gap-3 text-sm"><input type="checkbox" name="expiryAcknowledged" className="mt-1 h-5 w-5" />I reviewed the expiry warning for this placement.</label>
          <label htmlFor="expiry-reason" className="mt-2 block text-sm font-semibold">Reason</label>
          <textarea id="expiry-reason" name="expiryReason" maxLength={1000} className="mt-1 min-h-16 w-full rounded-lg border border-slate-400 p-2 text-sm" />
        </details>
        <input type="hidden" name="expiryReviewKey" value={query.reviewKey ?? ""} />
        <input type="hidden" name="idempotencyKey" value={requestId} />
        <input type="hidden" name="batchTotal" value={batchTotal} />
        <button type="submit" name="flowAction" value="place" disabled={locationOptionsUnavailable || locationOptions.length === 0} className="min-h-12 w-full rounded-lg bg-brand-navy px-4 py-2 text-base font-bold text-white hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50">{batchTotal > 1 && batchOrdinal < batchTotal ? "Confirm pallet and continue to next QR" : "Confirm placement and post inventory"}</button>
      </section>}
    </form>
  </main>;
}
