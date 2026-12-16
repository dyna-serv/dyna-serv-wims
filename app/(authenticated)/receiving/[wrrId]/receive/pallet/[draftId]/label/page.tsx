import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "react-qr-code";
import { and, eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { releaseReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { wrrItems } from "@/lib/db/schema/wrr";
import { PrintPalletLabelButton } from "./PrintPalletLabelButton";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import { PalletVisualization } from "@/components/receiving/PalletVisualization";
import "./PalletLabelPrint.css";

export default async function ReceivingPalletLabelPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ released?: string; releaseError?: string }> }) {
  const { wrrId, draftId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  const draft = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id, draftId), eq(receivingPalletDrafts.wrrId, wrrId))).limit(1);
  if (!draft[0] || draft[0].status === "cancelled") notFound();
  const rows = await db.select({ itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: wrrItems.unitCbm, uom: wrrItems.uom })
    .from(receivingPalletDraftContents).innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId)).innerJoin(wrrItems, eq(wrrItems.id, receivingPalletDraftContents.wrrItemId))
    .where(eq(receivingPalletDraftContents.draftId, draftId));
  if (!rows.length) notFound();

  async function releaseDraft() {
    "use server";
    const actionResolver = await createPageResolver();
    const result = await releaseReceivingPalletDraft(actionResolver, { draftId });
    if (result.ok) redirect(`/receiving/${wrrId}/receive/pallet/new?released=1`);
    redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/label?releaseError=${result.code}`);
  }

  return (
    <main className="pallet-label-print-root mx-auto min-h-screen max-w-xl bg-slate-50 px-4 py-6 text-slate-950">
      <style>{`@page palletLabel { size: 2in 2in; margin: 0; }`}</style>
      <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="print:hidden mb-4" />
      {query.released === "1" && <p role="status" className="print:hidden mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">The staged pallet was released. Its cartons are available for a new pallet.</p>}
      {query.releaseError && <p role="alert" className="print:hidden mb-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">The staged pallet could not be released. Refresh the page and try again.</p>}
      <div className="print:hidden"><ReceivingStepper current="qr" completed={["grouping"]} /></div>
      <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600 print:hidden">Pallet QR · Step 3 of 4</p>
      <h1 className="mt-1 text-2xl font-bold print:hidden">Print and apply the label</h1>
      <section className="pallet-label-print-card mx-auto mt-6 max-w-sm rounded-xl border-2 border-slate-900 bg-white p-5 text-center print:mt-0 print:max-w-none print:border-0">
        <p className="pallet-label-print-brand text-sm font-bold uppercase tracking-wider">Dyna-Serv pallet</p>
        <div className="pallet-label-print-qr mx-auto my-4 w-52 bg-white p-2"><QRCode value={draft[0].palletId} size={192} level="M" /></div>
        <p className="pallet-label-print-id break-all font-mono text-xl font-bold">{draft[0].palletId}</p>
        <div className="pallet-label-print-contents mt-4 border-t border-slate-300 pt-3 text-left">
          <p className="pallet-label-print-contents-heading text-sm font-semibold">{rows.length === 1 ? "Contents" : "Mixed contents"}</p>
          {rows.map((row, index) => <p key={`${row.itemCode}-${row.lotNumber}-${index}`} className="pallet-label-print-content-row mt-2 text-sm">{row.itemName} · Lot {row.lotNumber} · {row.cartonCount} cartons · {row.quantity} {row.uom}</p>)}
        </div>
      </section>
      <div className="mt-5 print:hidden"><PalletVisualization rows={rows} label="Pallet composition" compact /></div>
      <div className="mx-auto mt-5 max-w-sm space-y-3 print:hidden">
        <p className="text-base text-slate-700">{draft[0].status === "committed" ? "This pallet was placed and its inventory posting is confirmed. Reprinting keeps the same identity." : "This Pallet ID and its contents are saved. Reprinting keeps the same identity. Inventory has not been posted."}</p>
        <PrintPalletLabelButton />
        {draft[0].status === "staged" && <>
          <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/place`} className="flex min-h-14 items-center justify-center rounded-lg bg-primary px-4 text-base font-bold text-white hover:bg-primary/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">Scan destination and confirm placement</Link>
          {(await requirePermission(resolver,"pallets.split")).kind === "authorized" && <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/split`} className="flex min-h-14 items-center justify-center rounded-lg border border-slate-400 px-4 text-base font-bold text-slate-900">Split into two Pallet IDs</Link>}
          <form action={releaseDraft}>
            <button type="submit" className="flex min-h-11 w-full items-center justify-center rounded-lg border border-rose-300 px-4 text-sm font-bold text-rose-800 hover:bg-rose-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-500">Release draft and recount</button>
          </form>
        </>}
      </div>
    </main>
  );
}
