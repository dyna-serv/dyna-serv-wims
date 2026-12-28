import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { db } from "@/lib/db/client";
import { displayLocationLabel } from "@/lib/location-map/label";
import { items } from "@/lib/db/schema/items";
import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { releaseReceivingPalletDraft, saveReceivingPalletDraft, updateReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { PalletContentsForm } from "./PalletContentsForm";
import { StagedPalletCard } from "./StagedPalletCard";
import { ReceivingPageLayout } from "@/components/receiving/ReceivingPageLayout";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { receivingPalletDraftAllocations } from "@/lib/db/schema/pallet_allocations";
import { wrrItems } from "@/lib/db/schema/wrr";
import { locations } from "@/lib/db/schema/locations";
import { summarizeReceivingCartons, type ReceivingCartonLineProgress } from "@/lib/receiving/pallet-progress";
import { getPalletDraftsNeedingLocations } from "@/lib/db/queries/receiving-pallet-allocation-progress";
import Link from "next/link";

export default async function NewReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string }>; searchParams: Promise<{ error?: string; requestId?: string; released?: string; created?: string; result?: string; pallet?: string; location?: string; cartons?: string; reason?: string; editDraftId?: string; needs_pallets?: string; confirmedDraftId?: string }> }) {
  const { wrrId } = await params;
  const { error, requestId, released, created, result, pallet, location, cartons, reason, editDraftId, needs_pallets: needsPallets, confirmedDraftId } = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  const [storageCapacitySummary] = await db.select({ maxSingleLocationCbm: sql<string | null>`MAX(CASE
    WHEN ${locations.lengthCm} > 0 AND ${locations.widthCm} > 0 AND ${locations.heightCm} > 0
      THEN LEAST(${locations.maxCbmCapacity}, (${locations.lengthCm} * ${locations.widthCm} * ${locations.heightCm}) / 1000000)
    ELSE ${locations.maxCbmCapacity}
  END)` })
    .from(locations)
    .where(and(
      eq(locations.locationType, "storage"),
      eq(locations.isActive, true),
      // 9999.9999 is the legacy “capacity not configured” sentinel, not a
      // physical CBM limit. Keep it out of the fit warning threshold.
      lt(locations.maxCbmCapacity, "9999.9999"),
    ));
  const maxSingleLocationCbm = Number(storageCapacitySummary?.maxSingleLocationCbm ?? 0);
  // The last successful placement confirms the WRR in the same transaction.
  // Keep that success redirect on this page long enough to show the completion
  // receipt instead of bouncing straight to the WRR detail page.
  if (wrr.status !== "receiving_in_progress" && !(wrr.status === "confirmed" && result === "pallet_placed")) redirect(`/receiving/${wrrId}`);
  const editDraft = editDraftId ? (await db.select({ id: receivingPalletDrafts.id, status: receivingPalletDrafts.status }).from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id, editDraftId), eq(receivingPalletDrafts.wrrId, wrrId))).limit(1))[0] : undefined;
  if (editDraftId && (!editDraft || editDraft.status !== "staged")) notFound();
  const editRows = editDraft ? await db.select({ wrrItemId: receivingPalletDraftContents.wrrItemId, itemId: receivingPalletDraftContents.itemId, lotNumber: receivingPalletDraftContents.lotNumber, ipNumber: receivingPalletDraftContents.ipNumber, cartonCount: receivingPalletDraftContents.cartonCount }).from(receivingPalletDraftContents).where(eq(receivingPalletDraftContents.draftId, editDraft.id)) : [];
  const editCartonsByLine = new Map<string, number>();
  for (const row of editRows) if (row.wrrItemId) editCartonsByLine.set(row.wrrItemId, (editCartonsByLine.get(row.wrrItemId) ?? 0) + row.cartonCount);
  const draftAllocationRows = await db.select({
    wrrItemId: receivingPalletDraftContents.wrrItemId,
    status: receivingPalletDrafts.status,
    cartons: sql<number>`COALESCE(SUM(${receivingPalletDraftContents.cartonCount}), 0)`,
  }).from(receivingPalletDraftContents)
    .innerJoin(receivingPalletDrafts, eq(receivingPalletDrafts.id, receivingPalletDraftContents.draftId))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"])))
    .groupBy(receivingPalletDraftContents.wrrItemId, receivingPalletDrafts.status);
  const allocatedByLine = new Map(draftAllocationRows.map((row) => [`${row.status}:${row.wrrItemId}`, Number(row.cartons ?? 0)]));
  const createdPalletRows = await db.select({ id: receivingPalletDrafts.id })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"])));
  const priorIpRow = await db.select({ ipNumber: receivingPalletDraftContents.ipNumber })
    .from(receivingPalletDraftContents)
    .innerJoin(receivingPalletDrafts, eq(receivingPalletDrafts.id, receivingPalletDraftContents.draftId))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"]), isNotNull(receivingPalletDraftContents.ipNumber)))
    .orderBy(desc(receivingPalletDraftContents.createdAt))
    .limit(1);
  const priorLotRows = await db.select({ itemId: receivingPalletDraftContents.itemId, lotNumber: receivingPalletDraftContents.lotNumber })
    .from(receivingPalletDraftContents)
    .innerJoin(receivingPalletDrafts, eq(receivingPalletDrafts.id, receivingPalletDraftContents.draftId))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"])))
    .orderBy(desc(receivingPalletDraftContents.createdAt));
  const priorLotByItemId = new Map<string, string>();
  for (const row of priorLotRows) {
    const lotNumber = row.lotNumber.trim();
    if (lotNumber && !priorLotByItemId.has(row.itemId)) priorLotByItemId.set(row.itemId, lotNumber);
  }
  const committedPalletRows = await db.select({ palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "committed")))
    .orderBy(receivingPalletDrafts.createdAt);
  const stagedDraftRows = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
    .orderBy(receivingPalletDrafts.createdAt);
  const stagedPalletDetailRows = stagedDraftRows.length > 0
    ? await db.select({ draftId: receivingPalletDraftContents.draftId, itemCode: items.code, itemName: items.name, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, ipNumber: receivingPalletDraftContents.ipNumber, spq: receivingPalletDraftContents.spqSnapshot, uom: wrrItems.uom, unitCbm: sql<string | null>`COALESCE(${receivingPalletDraftContents.unitCbmSnapshot}, ${wrrItems.unitCbm}, ${items.volumeCbm})` })
      .from(receivingPalletDraftContents)
      .innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId))
      .leftJoin(wrrItems, eq(wrrItems.id, receivingPalletDraftContents.wrrItemId))
      .where(inArray(receivingPalletDraftContents.draftId, stagedDraftRows.map((row) => row.id)))
    : [];
  const stagedDetailsByDraft = new Map<string, typeof stagedPalletDetailRows>();
  for (const row of stagedPalletDetailRows) stagedDetailsByDraft.set(row.draftId, [...(stagedDetailsByDraft.get(row.draftId) ?? []), row]);
  const draftLocationRows = await db.selectDistinct({ draftId: receivingPalletDraftAllocations.draftId })
    .from(receivingPalletDraftAllocations).innerJoin(receivingPalletDrafts, eq(receivingPalletDrafts.id, receivingPalletDraftAllocations.draftId))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")));
  const draftsWithLocations = new Set(draftLocationRows.map((row) => row.draftId));
  const stagedContentSummary = await db.select({
    draftId: receivingPalletDraftContents.draftId,
    cartons: sql<number>`COALESCE(SUM(${receivingPalletDraftContents.cartonCount}), 0)`,
    lines: sql<number>`COUNT(DISTINCT ${receivingPalletDraftContents.wrrItemId})`,
  }).from(receivingPalletDraftContents)
    .innerJoin(receivingPalletDrafts, eq(receivingPalletDrafts.id, receivingPalletDraftContents.draftId))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
    .groupBy(receivingPalletDraftContents.draftId);
  const stagedSummaryByDraft = new Map(stagedContentSummary.map((row) => [row.draftId, { cartons: Number(row.cartons ?? 0), lines: Number(row.lines ?? 0) }]));
  const lines = [];
  const cartonProgressLines: ReceivingCartonLineProgress[] = [];
  let invalidLineCount = 0;
  let eligibleLineCount = 0;
  for (const line of wrr.items) {
    if (!line.itemId || !line.spq || !Number.isInteger(line.spq) || line.spq < 1) { invalidLineCount += 1; continue; }
    const catalog = await db.select({ code: items.code, name: items.name, lengthCm: items.lengthCm, widthCm: items.widthCm, heightCm: items.heightCm, boxesPerPallet: items.boxesPerPallet, weightKg: items.weightKg }).from(items).where(eq(items.id, line.itemId)).limit(1);
    if (!catalog[0]) { invalidLineCount += 1; continue; }
    const expectedCartons = line.expectedCartonCount ?? (line.expectedQty / line.spq);
    if (!Number.isSafeInteger(expectedCartons) || expectedCartons < 1) { invalidLineCount += 1; continue; }
    eligibleLineCount += 1;
    const committedByDraft = allocatedByLine.get(`committed:${line.id}`) ?? 0;
    const stagedByDraft = allocatedByLine.get(`staged:${line.id}`) ?? 0;
    if (line.committedAt) {
      cartonProgressLines.push({ expected: expectedCartons, committed: Math.max(expectedCartons, committedByDraft), staged: 0, committedAtLine: true });
      continue;
    }
    const lineCommitted = committedByDraft >= expectedCartons;
    cartonProgressLines.push({ expected: expectedCartons, committed: committedByDraft, staged: stagedByDraft, committedAtLine: lineCommitted });
    const allocatedCartons = committedByDraft + stagedByDraft - (editCartonsByLine.get(line.id) ?? 0);
    const remainingCartons = Math.max(0, expectedCartons - allocatedCartons);
    lines.push({ id: line.id, itemId: line.itemId, itemCode: catalog[0].code, itemName: catalog[0].name, lot: priorLotByItemId.get(line.itemId) ?? line.lotNumber ?? "", ipNumber: line.ipNumber ?? null, spq: line.spq, expectedCartons, allocatedCartons, remainingCartons, unitCbm: Number(line.unitCbm ?? 0), uom: line.uom, lengthCm: catalog[0].lengthCm == null ? null : Number(catalog[0].lengthCm), widthCm: catalog[0].widthCm == null ? null : Number(catalog[0].widthCm), heightCm: catalog[0].heightCm == null ? null : Number(catalog[0].heightCm), boxesPerPallet: catalog[0].boxesPerPallet, weightKg: catalog[0].weightKg == null ? null : Number(catalog[0].weightKg) });
  }
  const remainingCartons = lines.reduce((sum, line) => sum + line.remainingCartons, 0);
  const cartonProgress = summarizeReceivingCartons(cartonProgressLines, stagedDraftRows.length, invalidLineCount);
  const stagedCartonsTotal = stagedContentSummary.reduce((sum, row) => sum + Number(row.cartons ?? 0), 0);
  const receivingComplete = eligibleLineCount > 0 && cartonProgress.complete;
  const confirmedDraft = /^[0-9a-f-]{36}$/i.test(confirmedDraftId ?? "") ? (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id, confirmedDraftId!), eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "committed"))).limit(1))[0] : undefined;
  const confirmedRows = confirmedDraft ? await db.select({ itemCode: items.code, itemName: items.name, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftAllocations.cartonCount, locationLabel: locations.label })
    .from(receivingPalletDraftAllocations)
    .innerJoin(receivingPalletDraftContents, eq(receivingPalletDraftContents.id, receivingPalletDraftAllocations.draftContentId))
    .innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId))
    .innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId))
    .where(eq(receivingPalletDraftAllocations.draftId, confirmedDraft.id)) : [];
  const nextStagedNeedsLocation = stagedDraftRows.some((draft) => !draftsWithLocations.has(draft.id));
  const canResumeNextStep = remainingCartons === 0 && stagedDraftRows.length > 0;
  if (receivingComplete && !editDraft) return (
    <ReceivingPageLayout wrrNumber={wrr.wrrNumber}>
      <section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 sm:p-5" role="status">
        <p className="font-label text-sm font-semibold uppercase tracking-wide text-emerald-900">Receiving complete</p>
        <h1 className="mt-1 font-heading font-bold text-emerald-950">All pallets placed</h1>
        <p className="mt-2 max-w-prose font-body text-sm leading-5 text-emerald-950">
          {cartonProgress.expected} {cartonProgress.expected === 1 ? "carton is" : "cartons are"} posted in Inventory.
        </p>
        <div className="mt-3 rounded-lg border border-emerald-200 bg-white/70 p-3">
          <p className="font-label text-xs font-bold uppercase tracking-wide text-emerald-900">Verified pallets · {committedPalletRows.length}</p>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-sm font-semibold text-emerald-950">
            {committedPalletRows.map((row) => <li key={row.palletId}>{row.palletId}</li>)}
          </ul>
        </div>
        {result === "pallet_placed" && (
          <p className="mt-2 font-body text-sm leading-5 text-emerald-950">
            Last placed: {pallet || "Pallet recorded"}{location ? ` · ${location}` : ""}{cartons ? ` · ${cartons} cartons` : ""}
          </p>
        )}
        {confirmedDraft && <div className="mt-3 rounded-lg border border-emerald-200 bg-white/80 p-3">
          <p className="font-label text-sm font-bold text-emerald-900">Confirmed pallet · {confirmedDraft.palletId}</p>
          <ul className="mt-2 divide-y divide-emerald-200 font-body text-sm text-emerald-950">
            {confirmedRows.map((row, index) => <li key={`${row.itemCode}-${row.lotNumber}-${row.locationLabel}-${index}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
              <span className="min-w-0"><strong>{row.itemCode} · {row.itemName}</strong><span className="block">Lot {row.lotNumber} · {displayLocationLabel(row.locationLabel) ?? "Storage location"}</span></span>
              <span className="font-mono font-semibold">{row.cartonCount} cartons</span>
            </li>)}
          </ul>
        </div>}
        <Link href="/receiving" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-primary px-4 font-label text-sm font-bold text-white">
          Continue to Receiving Queue
        </Link>
      </section>
    </ReceivingPageLayout>
  );

  async function save(formData: FormData) {
    "use server";
    let contents;
    try { contents = JSON.parse(String(formData.get("contents") ?? "[]")); } catch { redirect(`/receiving/${wrrId}/receive/pallet/new?error=invalid&requestId=${encodeURIComponent(String(formData.get("clientRequestId") ?? ""))}`); }
    const clientRequestId = String(formData.get("clientRequestId") ?? "");
    const actionResolver = await createPageResolver();
    const measurementValue = (name: string) => {
      const raw = String(formData.get(name) ?? "").trim();
      return raw ? Number(raw) : null;
    };
    const measurement = {
      lengthCm: measurementValue("measuredLengthCm"),
      widthCm: measurementValue("measuredWidthCm"),
      heightCm: measurementValue("measuredHeightCm"),
      weightKg: measurementValue("measuredWeightKg"),
    };
    const editingId = String(formData.get("editDraftId") ?? "");
    const result = editingId
      ? await updateReceivingPalletDraft(actionResolver, { draftId: editingId, contents, measurement })
      : await saveReceivingPalletDraft(actionResolver, { wrrId, clientRequestId, contents, measurement });
    if (result.ok) {
      if (String(formData.get("nextAction") ?? "") === "build_another") redirect(`/receiving/${wrrId}/receive/pallet/new?created=1`);
      if (editingId) redirect(`/receiving/${wrrId}/receive/pallet/${editingId}/place?edit=1`);
      const firstPendingDraftId = (await getPalletDraftsNeedingLocations(wrrId))[0];
      redirect(`/receiving/${wrrId}/receive/pallet/${firstPendingDraftId ?? ("draftId" in result ? result.draftId : editingId)}/place?edit=1`);
    }
    redirect(`/receiving/${wrrId}/receive/pallet/new?error=${result.code}&requestId=${encodeURIComponent(clientRequestId)}${editingId ? `&editDraftId=${encodeURIComponent(editingId)}` : ""}`);
  }

  async function discard(formData: FormData) {
    "use server";
    const draftId = String(formData.get("editDraftId") ?? "");
    const actionResolver = await createPageResolver();
    const result = await releaseReceivingPalletDraft(actionResolver, { draftId });
    if (result.ok) redirect(`/receiving/${wrrId}/receive/pallet/new?released=1`);
    const editDraftQuery = result.code !== "not_found" && result.code !== "invalid_status" && draftId
      ? `&editDraftId=${encodeURIComponent(draftId)}`
      : "";
    const errorCode = result.code === "forbidden" ? "release_forbidden" : result.code;
    redirect(`/receiving/${wrrId}/receive/pallet/new?error=${errorCode}${editDraftQuery}`);
  }

  return (
    <ReceivingPageLayout wrrNumber={wrr.wrrNumber}>
      <ReceivingStepper current={canResumeNextStep ? "location" : "grouping"} completed={canResumeNextStep ? ["grouping"] : []} />
      <section className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="receiving-step-heading">
        <p className="font-label text-body-md font-semibold text-text-grey">{canResumeNextStep ? `${nextStagedNeedsLocation ? "Location assignment" : "Pallet QR"} · Step ${nextStagedNeedsLocation ? "2" : "3"} of 4` : "Pallet grouping · Step 1 of 4"}</p>
        <h1 id="receiving-step-heading" className="mt-1 font-heading text-body-lg font-bold text-on-surface">{canResumeNextStep ? "Continue receiving" : "Build one pallet"}</h1>
        <p className="mt-2 font-body text-body-md text-text-grey">{canResumeNextStep ? "Resume any saved pallet below. Assign a location where needed, print its Pallet ID, then scan and confirm it. Staged cartons are not posted inventory." : "Count the item and lot cartons physically on this pallet. After saving, assign its storage location, print and attach its Pallet ID label, then scan and confirm placement."}</p>
      </section>
      {(stagedDraftRows.length > 0 || cartonProgress.committed > 0 || cartonProgress.unallocated > 0) && <section className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm sm:grid-cols-4" aria-label="Receiving carton totals"><div><span className="block text-slate-600">Expected</span><strong className="font-mono">{cartonProgress.expected}</strong></div><div><span className="block text-slate-600">Committed</span><strong className="font-mono text-emerald-800">{cartonProgress.committed}</strong></div><div><span className="block text-slate-600">Staged · not posted</span><strong className="font-mono text-amber-800">{stagedCartonsTotal}</strong></div><div><span className="block text-slate-600">Unallocated</span><strong className="font-mono">{cartonProgress.unallocated}</strong></div></section>}
      {released === "1" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">The released pallet is no longer counted against the WRR. Its cartons are available for this new pallet.</p>}
      {created === "1" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">Pallet contents saved. Build the next pallet from the remaining cartons below.</p>}
      {needsPallets === "1" && <p role="status" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Finish grouping all remaining cartons into pallets before assigning storage locations.</p>}
      {result === "pallet_placed" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">Pallet {pallet || "contents"} was placed{location ? ` at ${location}` : ""}{cartons ? ` · ${cartons} cartons` : ""}. Continue building the next pallet from the remaining WRR quantity.</p>}
      {result === "split_error" && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-base text-rose-900">The pallet split could not be completed{reason ? ` (${reason})` : ""}. Review the saved pallet contents and retry.</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-base text-rose-900">{error === "over_quantity" ? "That count exceeds the WRR quantity still available. Review the remaining cartons on the WRR, then correct the count." : error === "capacity_exceeded" ? "The carton dimensions or pallet measurements exceed a verified limit. Review the item dimensions, pallet footprint, and stacking height before saving." : error === "network_restricted" ? "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry." : error === "item_not_enrolled" ? "An item is inactive or not enrolled to this Organization. Enroll or select it in Master Data, then refresh the WRR." : error === "lot_mismatch" ? "This lot differs from the lot on the CIPL pre-alert. Review the WRR before saving." : error === "release_forbidden" ? "You do not have permission to discard this staged pallet. Ask a supervisor to verify receiving.confirm." : error === "forbidden" ? "You do not have access to save pallet contents. Return to the Receiving queue or ask a supervisor for access." : error === "invalid_input" ? "Some pallet details need correction. Review the item, lot, and carton fields, then save again." : error === "not_found" || error === "invalid_status" ? "This WRR or pallet changed and is no longer ready to save. Refresh the Receiving queue and reopen the current pallet." : error === "idempotency_conflict" ? "This save request was already used for a different pallet result. Refresh the WRR and review saved pallets before trying again." : error === "release_failed" ? "The staged pallet could not be discarded. It is still saved and not posted. Try again or return to the Receiving queue." : "The pallet contents could not be saved. Refresh the Receiving queue and review saved pallet status before retrying. No inventory was posted."}</p>}
      {stagedDraftRows.length > 0 && <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="resume-receiving-heading">
        <h2 id="resume-receiving-heading" className="text-lg font-bold text-slate-950">Continue saved pallets</h2>
        <p className="mt-1 text-sm text-slate-700">Staged cartons are not posted inventory. Resume any pallet to continue its saved steps.</p>
        <ul className="mt-3 space-y-2">{stagedDraftRows.map((draft) => {
          const assigned = draftsWithLocations.has(draft.id);
          const summary = stagedSummaryByDraft.get(draft.id) ?? { cartons: 0, lines: 0 };
          const progressMessage = assigned ? "Location saved · ready to print Pallet QR · staged, not posted" : "Next: assign a storage location · staged, not posted";
          return <StagedPalletCard key={draft.id} draftId={draft.id} palletId={draft.palletId} lineCount={summary.lines} cartonCount={summary.cartons} statusMessage={remainingCartons > 0 ? "Finish pallet grouping before assigning a location" : progressMessage} details={(stagedDetailsByDraft.get(draft.id) ?? []).map((row) => ({ ...row, quantity: Number(row.quantity), unitCbm: row.unitCbm == null ? null : Number(row.unitCbm) }))} detailsAction={discard} nextHref={remainingCartons === 0 ? assigned ? `/receiving/${wrrId}/receive/pallet/${draft.id}/label` : `/receiving/${wrrId}/receive/pallet/${draft.id}/place?edit=1` : undefined} nextLabel={remainingCartons === 0 ? assigned ? "Print / resume QR" : "Assign location" : undefined} />;
        })}</ul>
      </section>}
      {invalidLineCount > 0 && <p role="alert" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{invalidLineCount} WRR {invalidLineCount === 1 ? "line needs" : "lines need"} valid item and carton-packaging details before pallet grouping can continue. Review the WRR with a supervisor.</p>}
      {(remainingCartons > 0 || editDraft) && <div className="mt-5"><PalletContentsForm lines={lines} save={save} discard={discard} requestId={requestId} totalPalletsCreated={createdPalletRows.length} carryForwardIpNumber={priorIpRow[0]?.ipNumber ?? null} initialContents={editRows.flatMap((row) => row.wrrItemId ? [{ wrrItemId: row.wrrItemId, itemId: row.itemId, lotNumber: row.lotNumber, ipNumber: row.ipNumber ?? "", cartonCount: row.cartonCount }] : [])} editDraftId={editDraft?.id ?? undefined} maxSingleLocationCbm={maxSingleLocationCbm} /></div>}
      {remainingCartons === 0 && stagedDraftRows.length === 0 && !receivingComplete && invalidLineCount === 0 && <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4" role="status"><h2 className="font-semibold">Receiving needs review</h2><p className="mt-1 text-sm">The WRR quantities do not reconcile with saved pallet records. Nothing was marked complete. Refresh the WRR or ask a supervisor to reconcile the saved receiving records.</p></section>}
    </ReceivingPageLayout>
  );
}
