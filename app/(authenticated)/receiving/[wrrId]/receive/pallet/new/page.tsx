import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { and, eq, inArray, sql } from "drizzle-orm";
import { saveReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { PalletContentsForm } from "./PalletContentsForm";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { receivingPalletDraftAllocations } from "@/lib/db/schema/pallet_allocations";
import Link from "next/link";

export default async function NewReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string }>; searchParams: Promise<{ error?: string; requestId?: string; released?: string; created?: string; result?: string; pallet?: string; location?: string; cartons?: string; reason?: string }> }) {
  const { wrrId } = await params;
  const { error, requestId, released, created, result, pallet, location, cartons, reason } = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  if (wrr.status !== "receiving_in_progress") redirect(`/receiving/${wrrId}`);
  const draftAllocationRows = await db.select({
    wrrItemId: receivingPalletDraftContents.wrrItemId,
    cartons: sql<number>`COALESCE(SUM(${receivingPalletDraftContents.cartonCount}), 0)`,
  }).from(receivingPalletDraftContents)
    .innerJoin(receivingPalletDrafts, eq(receivingPalletDrafts.id, receivingPalletDraftContents.draftId))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"])))
    .groupBy(receivingPalletDraftContents.wrrItemId);
  const allocatedByLine = new Map(draftAllocationRows.map((row) => [row.wrrItemId, Number(row.cartons ?? 0)]));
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
  const lines = [];
  for (const line of wrr.items) {
    if (!line.itemId || !line.spq || !Number.isInteger(line.spq) || line.spq < 1 || line.committedAt) continue;
    const catalog = await db.select({ code: items.code, name: items.name }).from(items).where(eq(items.id, line.itemId)).limit(1);
    if (!catalog[0]) continue;
    const expectedCartons = line.expectedCartonCount ?? (line.expectedQty / line.spq);
    const allocatedCartons = Math.max(Number(line.scannedQty ?? 0), allocatedByLine.get(line.id) ?? 0);
    const remainingCartons = Math.max(0, expectedCartons - allocatedCartons);
    if (!Number.isSafeInteger(expectedCartons) || expectedCartons < 1) continue;
    lines.push({ id: line.id, itemId: line.itemId, itemCode: catalog[0].code, itemName: catalog[0].name, lot: line.lotNumber ?? "", spq: line.spq, expectedCartons, allocatedCartons, remainingCartons, unitCbm: Number(line.unitCbm ?? 0), uom: line.uom });
  }
  const remainingCartons = lines.reduce((sum, line) => sum + line.remainingCartons, 0);
  const canResumeNextStep = remainingCartons === 0 && stagedDraftRows.length > 0;
  if (!lines.length && stagedDraftRows.length === 0) return <main className="mx-auto min-h-screen w-full max-w-2xl px-4 py-8 text-slate-950"><PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="mb-4"/><section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-6" role="status"><p className="text-sm font-semibold uppercase tracking-wide text-emerald-900">Receiving complete</p><h1 className="mt-1 text-2xl font-bold text-emerald-950">All expected pallet contents are assigned</h1><p className="mt-3 text-base text-emerald-950">Every carton accounted for on this WRR is now placed under its Pallet ID and storage location. Inventory is visible by item, lot, and location.</p>{result === "pallet_placed" && <p className="mt-3 text-base">Last placed: {pallet || "Pallet recorded"}{location ? ` · ${location}` : ""}{cartons ? ` · ${cartons} cartons` : ""}</p>}{result === "split_error" && <p role="alert" className="mt-3 text-base">The pallet split could not be completed. Review the saved pallet and ask a supervisor to reconcile its remaining contents before continuing.</p>}<Link href="/receiving" className="mt-5 inline-flex min-h-14 items-center rounded-lg bg-slate-900 px-5 text-base font-bold text-white">Return to Receiving</Link></section></main>;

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
    const result = await saveReceivingPalletDraft(actionResolver, { wrrId, clientRequestId, contents, measurement: {
      lengthCm: measurementValue("measuredLengthCm"),
      widthCm: measurementValue("measuredWidthCm"),
      heightCm: measurementValue("measuredHeightCm"),
      weightKg: measurementValue("measuredWeightKg"),
    } });
    if (result.ok) {
      if (String(formData.get("nextAction") ?? "") === "build_another") redirect(`/receiving/${wrrId}/receive/pallet/new?created=1`);
      redirect(`/receiving/${wrrId}/receive/pallet/${result.draftId}/place?edit=1`);
    }
    redirect(`/receiving/${wrrId}/receive/pallet/new?error=${result.code}&requestId=${encodeURIComponent(clientRequestId)}`);
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl bg-slate-50 px-4 pb-8 pt-4 text-slate-950">
      <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="mb-4" />
      <ReceivingStepper current={canResumeNextStep ? "location" : "grouping"} completed={canResumeNextStep ? ["grouping"] : []} />
      <section className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="receiving-step-heading">
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-600">{canResumeNextStep ? "Location assignment · Step 2 of 4" : "Pallet grouping · Step 1 of 4"}</p>
        <h1 id="receiving-step-heading" className="mt-1 text-xl font-bold">{canResumeNextStep ? "Continue receiving" : "Build one pallet"}</h1>
        <p className="mt-2 text-base text-slate-700">{canResumeNextStep ? "Resume the saved pallets to assign storage locations, print each Pallet ID, then scan and confirm placement." : "Count the item and lot cartons physically on this pallet. After saving, assign its storage location, print and attach its Pallet ID label, then scan and confirm placement."}</p>
      </section>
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
          return <li key={draft.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><div><p className="font-mono text-sm font-bold">{draft.palletId}</p><p className="text-xs text-slate-600">{assigned ? "Location saved · awaiting QR and confirmation" : "Awaiting location assignment"} · not posted</p></div><Link href={assigned ? `/receiving/${wrrId}/receive/pallet/${draft.id}/label` : `/receiving/${wrrId}/receive/pallet/${draft.id}/place?edit=1`} className="inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 text-sm font-bold text-brand-navy">Resume pallet</Link></li>;
        })}</ul>
      </section>}
      {remainingCartons > 0 && <div className="mt-5"><PalletContentsForm lines={lines} save={save} requestId={requestId} totalPalletsCreated={createdPalletRows.length} /></div>}
    </main>
  );
}
