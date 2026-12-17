import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "react-qr-code";
import { and, eq, inArray } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { receivingPalletDraftAllocations } from "@/lib/db/schema/pallet_allocations";
import { releaseReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { wrrItems } from "@/lib/db/schema/wrr";
import { locations } from "@/lib/db/schema/locations";
import { PrintPalletLabelButton } from "./PrintPalletLabelButton";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import "./PalletLabelPrint.css";
import { getPalletDraftsNeedingLocations } from "@/lib/db/queries/receiving-pallet-allocation-progress";

export default async function ReceivingPalletLabelPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ released?: string; releaseError?: string; location?: string; requestId?: string; batchTotal?: string }> }) {
  const { wrrId, draftId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  const draftRows = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"])));
  const draft = draftRows.find((row) => row.id === draftId);
  if (!draft) notFound();
  if (draft.status === "staged") {
    const nextDraftId = (await getPalletDraftsNeedingLocations(wrrId))[0];
    if (nextDraftId) redirect(`/receiving/${wrrId}/receive/pallet/${nextDraftId}/place?edit=1&batchTotal=${encodeURIComponent(query.batchTotal ?? "")}`);
  }
  // Staged pallets must receive a destination before their Step 3 label is
  // opened. This keeps the visible sequence aligned with the actual workflow.
  const savedAllocations = await db.select({ locationLabel: locations.label }).from(receivingPalletDraftAllocations).innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId)).where(eq(receivingPalletDraftAllocations.draftId, draftId));
  const locationSelected = Boolean(query.location?.trim()) || savedAllocations.length > 0;
  if (draft.status === "staged" && !query.location?.trim() && savedAllocations.length === 0) redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place`);
  const draftIds = draftRows.map((row) => row.id);
  const allRows = await db.select({ draftId: receivingPalletDraftContents.draftId, wrrItemId: receivingPalletDraftContents.wrrItemId, itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: wrrItems.unitCbm, uom: wrrItems.uom })
    .from(receivingPalletDraftContents).innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId)).innerJoin(wrrItems, eq(wrrItems.id, receivingPalletDraftContents.wrrItemId))
    .where(inArray(receivingPalletDraftContents.draftId, draftIds));
  const labelDrafts = draft.status === "staged" ? draftRows.filter((row) => row.status === "staged") : [draft];
  const rows = allRows.filter((row) => row.draftId === draft.id);
  if (!rows.length) notFound();

  async function releaseDraft() {
    "use server";
    const actionResolver = await createPageResolver();
    const result = await releaseReceivingPalletDraft(actionResolver, { draftId });
    if (result.ok) redirect(`/receiving/${wrrId}/receive/pallet/new?released=1`);
    redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/label?releaseError=${result.code}`);
  }

  return (
    <main className="pallet-label-print-root mx-auto min-h-screen max-w-2xl bg-slate-50 px-4 py-4 text-slate-950">
      <style>{`@page palletLabel { size: 2in 2in; margin: 0; }`}</style>
      <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="print:hidden mb-4" />
      {draft.status === "staged" && (query.location || savedAllocations.length > 0) ? <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(query.requestId ?? "")}&batchTotal=${encodeURIComponent(query.batchTotal ?? "")}&edit=1`} className="print:hidden inline-flex min-h-10 items-center rounded-full border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5">Back to location allocations</Link> : <Link href={`/receiving/${wrrId}/receive`} className="print:hidden inline-flex min-h-10 items-center rounded-full border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5">Back to receiving overview</Link>}
      {query.released === "1" && <p role="status" className="print:hidden mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">The staged pallet was released. Its cartons are available for a new pallet.</p>}
      {query.releaseError && <p role="alert" className="print:hidden mb-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">The staged pallet could not be released. Refresh the page and try again.</p>}
      <div className="print:hidden"><ReceivingStepper current="qr" completed={locationSelected ? ["grouping", "location"] : ["grouping"]} links={{ grouping: `/receiving/${wrrId}/receive/pallet/new`, location: `/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(query.requestId ?? "")}&edit=1` }} /></div>
      <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600 print:hidden">Pallet QR · Step 3 of 4</p>
      <h1 className="mt-1 text-2xl font-bold print:hidden">Print and apply the label</h1>
      <p className="mt-4 text-sm font-semibold text-slate-600 print:hidden">Pallet labels · {labelDrafts.length}</p>
      <p className="mt-1 text-sm text-slate-700 print:hidden">One QR label is shown for each pallet. Print them together or reprint the batch as needed.</p>
      <section className="mt-2 grid gap-3 sm:grid-cols-2 print:block">
        {labelDrafts.map((labelDraft) => {
          const labelRows = allRows.filter((row) => row.draftId === labelDraft.id);
          return <article key={labelDraft.id} className="pallet-label-print-card rounded-xl border-2 border-slate-900 bg-white p-4 text-center print:mt-0 print:max-w-none print:border-0">
            <p className="pallet-label-print-brand text-sm font-bold uppercase tracking-wider">Dyna-Serv pallet</p>
            <div className="pallet-label-print-qr mx-auto my-3 flex w-fit items-center justify-center bg-white p-2"><QRCode value={labelDraft.palletId} size={176} level="M" /></div>
            <p className="pallet-label-print-id break-all font-mono text-lg font-bold">{labelDraft.palletId}</p>
            <div className="pallet-label-print-contents mt-3 border-t border-slate-300 pt-2 text-left">
              <p className="pallet-label-print-contents-heading text-sm font-semibold">Contents</p>
              {labelRows.map((row, index) => <div key={`${row.itemCode}-${row.lotNumber}-${index}`} className="pallet-label-print-content-row mt-1 text-sm">
                <p>{row.itemName} · Lot {row.lotNumber}</p>
                <p>{row.cartonCount} cartons · {row.quantity} {row.uom}</p>
              </div>)}
            </div>
          </article>;
        })}
      </section>
      <div className="mx-auto mt-5 max-w-sm space-y-3 print:hidden">
        <p className="text-sm text-slate-700">{draft.status === "committed" ? "These pallet labels were placed. Reprinting keeps each identity." : "These pallet IDs and contents are saved. Print each label before placement."}</p>
        <PrintPalletLabelButton labelCount={labelDrafts.length} />
        {draft.status === "staged" && <>
          <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(query.requestId ?? "")}&location=${encodeURIComponent(query.location ?? (savedAllocations.length === 1 ? savedAllocations[0]?.locationLabel ?? "" : "Multiple storage locations"))}&batchTotal=${labelDrafts.length}`} className="flex min-h-14 items-center justify-center rounded-lg bg-primary px-4 text-base font-bold text-white hover:bg-primary/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">Continue to Step 4 · Confirmation</Link>
          <form action={releaseDraft}>
            <button type="submit" className="flex min-h-11 w-full items-center justify-center rounded-lg border border-rose-300 px-4 text-sm font-bold text-rose-800 hover:bg-rose-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-500">Release draft and recount</button>
          </form>
        </>}
      </div>
    </main>
  );
}
