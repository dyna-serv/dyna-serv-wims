import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { and, eq, inArray, sql } from "drizzle-orm";
import { saveReceivingPalletDraft, updateReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { PalletContentsForm } from "./PalletContentsForm";
import { ReceivingPageLayout } from "@/components/receiving/ReceivingPageLayout";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { receivingPalletDraftAllocations } from "@/lib/db/schema/pallet_allocations";
import { summarizeReceivingCartons, type ReceivingCartonLineProgress } from "@/lib/receiving/pallet-progress";
import { approvalRequests } from "@/lib/db/schema/approvals";
import Link from "next/link";

export default async function NewReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string }>; searchParams: Promise<{ error?: string; requestId?: string; released?: string; created?: string; result?: string; pallet?: string; location?: string; cartons?: string; reason?: string; editDraftId?: string }> }) {
  const { wrrId } = await params;
  const { error, requestId, released, created, result, pallet, location, cartons, reason, editDraftId } = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  if (wrr.status !== "receiving_in_progress") redirect(`/receiving/${wrrId}`);
  const editDraft = editDraftId ? (await db.select({ id: receivingPalletDrafts.id, status: receivingPalletDrafts.status }).from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id, editDraftId), eq(receivingPalletDrafts.wrrId, wrrId))).limit(1))[0] : undefined;
  if (editDraftId && (!editDraft || editDraft.status !== "staged")) notFound();
  const editRows = editDraft ? await db.select({ wrrItemId: receivingPalletDraftContents.wrrItemId, itemId: receivingPalletDraftContents.itemId, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount }).from(receivingPalletDraftContents).where(eq(receivingPalletDraftContents.draftId, editDraft.id)) : [];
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
  const stagedDraftRows = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
    .orderBy(receivingPalletDrafts.createdAt);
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
  const fitApprovalRows = stagedDraftRows.length > 0
    ? await db.select({ draftId: approvalRequests.targetResourceId, status: approvalRequests.status })
      .from(approvalRequests)
      .where(and(
        eq(approvalRequests.approvalType, "receiving_physical_fit"),
        inArray(approvalRequests.targetResourceId, stagedDraftRows.map((draft) => draft.id)),
        sql`${approvalRequests.expiryAt}>now()`,
        sql`${approvalRequests.targetSnapshot}=public.receiving_fit_snapshot(${approvalRequests.targetResourceId})`,
      ))
      .orderBy(sql`${approvalRequests.createdAt} DESC`)
    : [];
  const fitStatusByDraft = new Map<string, string>();
  for (const approval of fitApprovalRows) {
    if (!fitStatusByDraft.has(approval.draftId)) fitStatusByDraft.set(approval.draftId, approval.status);
  }
  const lines = [];
  const cartonProgressLines: ReceivingCartonLineProgress[] = [];
  let invalidLineCount = 0;
  let eligibleLineCount = 0;
  for (const line of wrr.items) {
    if (!line.itemId || !line.spq || !Number.isInteger(line.spq) || line.spq < 1) { invalidLineCount += 1; continue; }
    const catalog = await db.select({ code: items.code, name: items.name }).from(items).where(eq(items.id, line.itemId)).limit(1);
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
    lines.push({ id: line.id, itemId: line.itemId, itemCode: catalog[0].code, itemName: catalog[0].name, lot: line.lotNumber ?? "", spq: line.spq, expectedCartons, allocatedCartons, remainingCartons, unitCbm: Number(line.unitCbm ?? 0), uom: line.uom });
  }
  const remainingCartons = lines.reduce((sum, line) => sum + line.remainingCartons, 0);
  const cartonProgress = summarizeReceivingCartons(cartonProgressLines, stagedDraftRows.length, invalidLineCount);
  const stagedCartonsTotal = stagedContentSummary.reduce((sum, row) => sum + Number(row.cartons ?? 0), 0);
  const receivingComplete = eligibleLineCount > 0 && cartonProgress.complete;
  const nextStagedNeedsLocation = stagedDraftRows.some((draft) => !draftsWithLocations.has(draft.id));
  const canResumeNextStep = remainingCartons === 0 && stagedDraftRows.length > 0;
  if (receivingComplete && !editDraft) return <ReceivingPageLayout wrrNumber={wrr.wrrNumber}><section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5 sm:p-6" role="status"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">Receiving complete</p><h1 className="mt-1 text-2xl font-bold text-emerald-950 sm:text-3xl">All expected pallet contents are placed</h1><p className="mt-3 text-sm text-emerald-950">All {cartonProgress.expected} cartons were committed to inventory. Staged cartons are never counted as posted inventory.</p>{result === "pallet_placed" && <p className="mt-3 text-sm">Last placed: {pallet || "Pallet recorded"}{location ? ` · ${location}` : ""}{cartons ? ` · ${cartons} cartons` : ""}</p>}<Link href="/receiving" className="mt-5 inline-flex min-h-12 items-center rounded-lg bg-primary px-5 text-sm font-bold text-white">Return to Receiving</Link></section></ReceivingPageLayout>;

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
      if (editingId) redirect(`/receiving/${wrrId}/receive/pallet/${editingId}/place?edit=1`);
      if (String(formData.get("nextAction") ?? "") === "build_another") redirect(`/receiving/${wrrId}/receive/pallet/new?created=1`);
      redirect(`/receiving/${wrrId}/receive/pallet/${"draftId" in result ? result.draftId : editingId}/place?edit=1`);
    }
    redirect(`/receiving/${wrrId}/receive/pallet/new?error=${result.code}&requestId=${encodeURIComponent(clientRequestId)}${editingId ? `&editDraftId=${encodeURIComponent(editingId)}` : ""}`);
  }

  return (
    <ReceivingPageLayout wrrNumber={wrr.wrrNumber}>
      <ReceivingStepper current={canResumeNextStep ? "location" : "grouping"} completed={canResumeNextStep ? ["grouping"] : []} />
      <section className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="receiving-step-heading">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{canResumeNextStep ? `${nextStagedNeedsLocation ? "Location assignment" : "Pallet QR"} · Step ${nextStagedNeedsLocation ? "2" : "3"} of 4` : "Pallet grouping · Step 1 of 4"}</p>
        <h1 id="receiving-step-heading" className="mt-1 text-2xl font-bold sm:text-3xl">{canResumeNextStep ? "Continue receiving" : "Build one pallet"}</h1>
        <p className="mt-2 text-sm text-slate-700">{canResumeNextStep ? "Resume any saved pallet below. Assign a location where needed, print its Pallet ID, then scan and confirm it. Staged cartons are not posted inventory." : "Count the item and lot cartons physically on this pallet. After saving, assign its storage location, print and attach its Pallet ID label, then scan and confirm placement."}</p>
      </section>
      {(stagedDraftRows.length > 0 || cartonProgress.committed > 0 || cartonProgress.unallocated > 0) && <section className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm sm:grid-cols-4" aria-label="Receiving carton totals"><div><span className="block text-slate-600">Expected</span><strong className="font-mono">{cartonProgress.expected}</strong></div><div><span className="block text-slate-600">Committed</span><strong className="font-mono text-emerald-800">{cartonProgress.committed}</strong></div><div><span className="block text-slate-600">Staged · not posted</span><strong className="font-mono text-amber-800">{stagedCartonsTotal}</strong></div><div><span className="block text-slate-600">Unallocated</span><strong className="font-mono">{cartonProgress.unallocated}</strong></div></section>}
      {released === "1" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">The released pallet is no longer counted against the WRR. Its cartons are available for this new pallet.</p>}
      {created === "1" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">Pallet contents saved. Build the next pallet from the remaining cartons below.</p>}
      {result === "pallet_placed" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">Pallet {pallet || "contents"} was placed{location ? ` at ${location}` : ""}{cartons ? ` · ${cartons} cartons` : ""}. Continue building the next pallet from the remaining WRR quantity.</p>}
      {result === "split_error" && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-base text-rose-900">The pallet split could not be completed{reason ? ` (${reason})` : ""}. Review the saved pallet contents and retry.</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-base text-rose-900">{error === "over_quantity" ? "That count exceeds the WRR quantity still available. Review the remaining cartons on the WRR, then correct the count." : error === "network_restricted" ? "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry." : error === "item_not_enrolled" ? "An item is inactive or not enrolled to this Organization. Enroll or select it in Master Data, then refresh the WRR." : error === "lot_mismatch" ? "This lot differs from the lot on the CIPL pre-alert. Review the WRR before saving." : "The pallet contents could not be saved. Refresh the page and try again. No inventory was posted."}</p>}
      {stagedDraftRows.length > 0 && <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="resume-receiving-heading">
        <h2 id="resume-receiving-heading" className="text-lg font-bold text-slate-950">Continue saved pallets</h2>
        <p className="mt-1 text-sm text-slate-700">Staged cartons are not posted inventory. Resume any pallet to continue its saved steps.</p>
        <ul className="mt-3 space-y-2">{stagedDraftRows.map((draft) => {
          const assigned = draftsWithLocations.has(draft.id);
          const summary = stagedSummaryByDraft.get(draft.id) ?? { cartons: 0, lines: 0 };
          const fitStatus = fitStatusByDraft.get(draft.id);
          const progressMessage = fitStatus === "pending"
            ? "Awaiting supervisor verification · staged, not posted"
            : fitStatus === "approved"
              ? "Supervisor approved · placement still needs confirmation"
              : fitStatus === "rejected"
                ? "Supervisor rejected · change the location and retry"
                : assigned ? "Location saved · ready to print Pallet QR · staged, not posted" : "Next: assign a storage location · staged, not posted";
          const progressClass = fitStatus === "rejected" ? "text-rose-800" : fitStatus === "approved" ? "text-emerald-800" : "text-amber-800";
          return <li key={draft.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><div className="min-w-0"><p className="break-all font-mono text-sm font-bold">{draft.palletId}</p><p className="mt-1 text-xs text-slate-700">{summary.lines} product/lot {summary.lines === 1 ? "line" : "lines"} · {summary.cartons} cartons</p><p className={`text-xs font-semibold ${progressClass}`}>{progressMessage}</p></div><Link href={assigned ? `/receiving/${wrrId}/receive/pallet/${draft.id}/${fitStatus ? "place" : "label"}${fitStatus === "rejected" ? "?edit=1" : ""}` : `/receiving/${wrrId}/receive/pallet/${draft.id}/place?edit=1`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-brand-navy px-4 text-sm font-bold text-brand-navy">{!assigned ? "Assign location" : fitStatus === "pending" ? "Review status" : fitStatus === "rejected" ? "Change location" : fitStatus === "approved" ? "Retry placement" : "Print / resume QR"}</Link></li>;
        })}</ul>
      </section>}
      {invalidLineCount > 0 && <p role="alert" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{invalidLineCount} WRR {invalidLineCount === 1 ? "line needs" : "lines need"} valid item and carton-packaging details before pallet grouping can continue. Review the WRR with a supervisor.</p>}
      {(remainingCartons > 0 || editDraft) && <div className="mt-5"><PalletContentsForm lines={lines} save={save} requestId={requestId} totalPalletsCreated={createdPalletRows.length} initialContents={editRows.flatMap((row) => row.wrrItemId ? [{ wrrItemId: row.wrrItemId, itemId: row.itemId, lotNumber: row.lotNumber, cartonCount: row.cartonCount }] : [])} editDraftId={editDraft?.id ?? undefined} /></div>}
      {remainingCartons === 0 && stagedDraftRows.length === 0 && !receivingComplete && invalidLineCount === 0 && <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4" role="status"><h2 className="font-semibold">Receiving needs review</h2><p className="mt-1 text-sm">The WRR quantities do not reconcile with saved pallet records. Nothing was marked complete. Refresh the WRR or ask a supervisor to reconcile the saved receiving records.</p></section>}
    </ReceivingPageLayout>
  );
}
