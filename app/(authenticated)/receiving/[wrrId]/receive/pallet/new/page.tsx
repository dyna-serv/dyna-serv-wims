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

export default async function NewReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string }>; searchParams: Promise<{ error?: string; requestId?: string; released?: string; created?: string }> }) {
  const { wrrId } = await params;
  const { error, requestId, released, created } = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  if (wrr.status !== "receiving_in_progress") redirect(`/receiving/${wrrId}/receive`);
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
  if (!lines.length) redirect(`/receiving/${wrrId}/receive`);

  async function save(formData: FormData) {
    "use server";
    let contents;
    try { contents = JSON.parse(String(formData.get("contents") ?? "[]")); } catch { redirect(`/receiving/${wrrId}/receive/pallet/new?error=invalid&requestId=${encodeURIComponent(String(formData.get("clientRequestId") ?? ""))}`); }
    const clientRequestId = String(formData.get("clientRequestId") ?? "");
    const actionResolver = await createPageResolver();
    const result = await saveReceivingPalletDraft(actionResolver, { wrrId, clientRequestId, contents });
    // Location assignment is Step 2. Keep the newly staged pallet in that
    // step before opening the QR label (Step 3).
    if (result.ok) {
      if (String(formData.get("nextAction") ?? "") === "build_another") redirect(`/receiving/${wrrId}/receive/pallet/new?created=1`);
      redirect(`/receiving/${wrrId}/receive/pallet/${result.draftId}/place`);
    }
    redirect(`/receiving/${wrrId}/receive/pallet/new?error=${result.code}&requestId=${encodeURIComponent(clientRequestId)}`);
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl bg-slate-50 px-4 pb-8 pt-5 text-slate-950 sm:px-6 lg:px-8">
      <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="mb-4" />
      <ReceivingStepper current="grouping" />
      <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600">Pallet grouping · Step 1 of 4</p>
      <h1 className="mt-1 text-2xl font-bold">Build one pallet</h1>
      <p className="mt-2 text-base text-slate-700">Count the item and lot cartons physically on this pallet. You do not need to scan or label individual cartons. After saving, choose the destination, print its one Pallet QR, then scan and confirm placement.</p>
      {released === "1" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">The released pallet is no longer counted against the WRR. Its cartons are available for this new pallet.</p>}
      {created === "1" && <p role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-base text-emerald-900">Pallet contents saved. Build the next pallet from the remaining cartons below.</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-base text-rose-900">{error === "over_quantity" ? "That count exceeds the WRR quantity still available. Review the remaining cartons on the WRR, then correct the count." : error === "network_restricted" ? "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry." : error === "item_not_enrolled" ? "An item is inactive or not enrolled to this Organization. Enroll or select it in Master Data, then refresh the WRR." : error === "lot_mismatch" ? "This lot differs from the lot on the CIPL pre-alert. Review the WRR before saving." : "The pallet contents could not be saved. Refresh the page and try again. No inventory was posted."}</p>}
      <div className="mt-5"><PalletContentsForm lines={lines} save={save} requestId={requestId} totalPalletsCreated={createdPalletRows.length} /></div>
    </main>
  );
}
