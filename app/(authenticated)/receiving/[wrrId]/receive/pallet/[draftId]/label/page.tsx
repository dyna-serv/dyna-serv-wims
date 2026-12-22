import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "react-qr-code";
import { and, eq, inArray } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { wrrItems } from "@/lib/db/schema/wrr";
import { PrintPalletLabelButton } from "./PrintPalletLabelButton";
import { LogOut, Pencil, ScanLine } from "lucide-react";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { ReceivingPageLayout } from "@/components/receiving/ReceivingPageLayout";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import { ReceivingStepBackLink } from "@/components/receiving/ReceivingStepBackLink";
import "./PalletLabelPrint.css";

export default async function ReceivingPalletLabelPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ location?: string; requestId?: string; batchTotal?: string }> }) {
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
  const draftIds = draftRows.map((row) => row.id);
  const allRows = await db.select({ draftId: receivingPalletDraftContents.draftId, wrrItemId: receivingPalletDraftContents.wrrItemId, itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: wrrItems.unitCbm, uom: wrrItems.uom })
    .from(receivingPalletDraftContents).innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId)).innerJoin(wrrItems, eq(wrrItems.id, receivingPalletDraftContents.wrrItemId))
    .where(inArray(receivingPalletDraftContents.draftId, draftIds));
  const labelDrafts = draft.status === "staged" ? draftRows.filter((row) => row.status === "staged") : [draft];
  const rows = allRows.filter((row) => row.draftId === draft.id);
  if (!rows.length) notFound();
  const labelGalleryClassName = labelDrafts.length === 1
    ? "mx-auto flex w-full max-w-[22rem] justify-center"
    : labelDrafts.length === 2
      ? "mx-auto grid w-full max-w-[45rem] grid-cols-1 gap-3 sm:grid-cols-2"
      : "mx-auto grid w-full max-w-[68rem] grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3";

  return (
    <ReceivingPageLayout wrrNumber={wrr.wrrNumber} printHidden className="pallet-label-print-root">
      <div className="print-hide"><ReceivingStepper current="qr" completed={["grouping", "location"]} links={{ grouping: `/receiving/${wrrId}/receive/pallet/new`, location: `/receiving/${wrrId}/receive/pallet/${draftId}/place?edit=1` }} /><ReceivingStepBackLink href={draft.status === "staged" ? `/receiving/${wrrId}/receive/pallet/${draftId}/place?edit=1` : `/receiving/${wrrId}/receive`} /></div>
      <p className="mt-3 font-label text-body-md font-semibold text-text-grey print-hide">Pallet QR · Step 3 of 4</p>
      <h1 className="mt-1 font-heading text-body-lg font-bold text-on-surface print-hide">Print and apply the label</h1>
      <p className="mt-3 font-label text-body-md font-semibold text-on-surface print-hide">Pallet labels · {labelDrafts.length}</p>
      <p className="mt-1 font-body text-body-md text-text-grey print-hide">{labelDrafts.length > 1 ? "Print this pallet’s label by itself, or print all staged pallet labels together in one job. Each label uses its own 2 × 2 inch page." : "Print this pallet label on its own 2 × 2 inch page. Reprinting keeps the same Pallet ID."}</p>
      <section className={`mt-2 ${labelGalleryClassName} print:block`}>
        {labelDrafts.map((labelDraft) => {
          const labelRows = allRows.filter((row) => row.draftId === labelDraft.id);
          return <article key={labelDraft.id} data-current-pallet-label={labelDraft.id === draft.id ? "true" : "false"} className="pallet-label-print-card w-full max-w-[22rem] justify-self-center rounded-2xl border-2 border-slate-900 bg-white p-3 text-center print:mt-0 print:max-w-none print:border-0">
            <p className="pallet-label-print-brand text-xs font-bold uppercase tracking-wider">Dyna-Serv pallet</p>
            <div className="pallet-label-print-qr mx-auto my-2 flex w-fit items-center justify-center bg-white p-1"><QRCode value={labelDraft.palletId} size={128} level="M" /></div>
            <p className="pallet-label-print-id break-all font-mono text-base font-bold">{labelDraft.palletId}</p>
            <div className="pallet-label-print-contents mt-2 border-t border-slate-300 pt-2 text-left">
              <p className="pallet-label-print-contents-heading text-xs font-semibold">Contents</p>
              {labelRows.map((row, index) => <div key={`${row.itemCode}-${row.lotNumber}-${index}`} className="pallet-label-print-content-row mt-1 text-xs">
                <p>{row.itemName} · Lot {row.lotNumber}</p>
                <p>{row.cartonCount} cartons · {row.quantity} {row.uom}</p>
              </div>)}
            </div>
          </article>;
        })}
      </section>
      <section aria-label="Pallet label actions" className="mx-auto mt-4 w-full max-w-md print-hide">
        <p className="text-sm text-slate-700">{draft.status === "committed" ? "These pallet labels were placed. Reprinting keeps each identity." : "Print this ID-only label and attach it to the pallet. Scan the label in Step 4 to confirm placement."}</p>
        <div className="mt-3 grid gap-2">
          <PrintPalletLabelButton labelCount={labelDrafts.length} />
        {draft.status === "staged" && <>
          <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(query.requestId ?? "")}&batchTotal=${labelDrafts.length}`} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-primary/90 active:bg-primary/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:px-4 sm:text-base"><ScanLine aria-hidden="true" size={18} />Continue to scan</Link>
          <div className="grid grid-cols-2 gap-2">
            <Link href={`/receiving/${wrrId}/receive/pallet/new?editDraftId=${encodeURIComponent(draftId)}`} className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-white px-2 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:gap-2 sm:px-3 sm:text-base"><Pencil aria-hidden="true" size={18} />Edit pallet</Link>
            <Link href="/receiving" className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-white px-2 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:gap-2 sm:px-3 sm:text-base"><LogOut aria-hidden="true" size={18} />Save &amp; exit</Link>
          </div>
        </>}
        </div>
      </section>
    </ReceivingPageLayout>
  );
}
