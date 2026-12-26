import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "react-qr-code";
import { and, eq, inArray } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { receivingPalletDraftAllocations } from "@/lib/db/schema/pallet_allocations";
import { locations } from "@/lib/db/schema/locations";
import { wrrItems } from "@/lib/db/schema/wrr";
import { PrintPalletLabelButton, PrintSinglePalletLabelButton } from "./PrintPalletLabelButton";
import { LogOut, Pencil, ScanLine } from "lucide-react";
import { displayLocationLabel } from "@/lib/location-map/label";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { ReceivingPageLayout } from "@/components/receiving/ReceivingPageLayout";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import { ReceivingStepBackLink } from "@/components/receiving/ReceivingStepBackLink";
import "./PalletLabelPrint.css";

type LocationLabel = {
  key: string;
  draftId: string;
  palletId: string;
  locationLabel: string;
  cartonCount: number;
  rows: Array<{ itemCode: string; itemName: string; lotNumber: string; cartonCount: number; quantity: number; uom: string }>;
};

export default async function ReceivingPalletLabelPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ location?: string; requestId?: string; batchTotal?: string }> }) {
  const { wrrId, draftId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  const draftRows = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.wrrId, wrrId), inArray(receivingPalletDrafts.status, ["staged", "committed"])))
    .orderBy(receivingPalletDrafts.createdAt);
  const draft = draftRows.find((row) => row.id === draftId);
  if (!draft) notFound();
  const labelDrafts = draft.status === "staged" ? draftRows.filter((row) => row.status === "staged") : [draft];
  const draftIds = labelDrafts.map((row) => row.id);
  const allocations = await db.select({
    draftId: receivingPalletDraftAllocations.draftId,
    locationId: receivingPalletDraftAllocations.locationId,
    locationLabel: locations.label,
    cartonCount: receivingPalletDraftAllocations.cartonCount,
    quantity: receivingPalletDraftAllocations.quantity,
    itemCode: items.code,
    itemName: items.name,
    lotNumber: receivingPalletDraftContents.lotNumber,
    uom: wrrItems.uom,
  }).from(receivingPalletDraftAllocations)
    .innerJoin(locations, eq(locations.id, receivingPalletDraftAllocations.locationId))
    .innerJoin(receivingPalletDraftContents, eq(receivingPalletDraftContents.id, receivingPalletDraftAllocations.draftContentId))
    .innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId))
    .innerJoin(wrrItems, eq(wrrItems.id, receivingPalletDraftContents.wrrItemId))
    .where(inArray(receivingPalletDraftAllocations.draftId, draftIds));

  const palletIdByDraft = new Map(labelDrafts.map((row) => [row.id, row.palletId]));
  const labelMap = new Map<string, LocationLabel>();
  for (const allocation of allocations) {
    const key = `${allocation.draftId}:${allocation.locationId}`;
    let label = labelMap.get(key);
    if (!label) {
      label = {
        key,
        draftId: allocation.draftId,
        palletId: palletIdByDraft.get(allocation.draftId) ?? "",
        locationLabel: displayLocationLabel(allocation.locationLabel) ?? "Storage location",
        cartonCount: 0,
        rows: [],
      };
      labelMap.set(key, label);
    }
    label.cartonCount += allocation.cartonCount;
    label.rows.push({
      itemCode: allocation.itemCode,
      itemName: allocation.itemName,
      lotNumber: allocation.lotNumber,
      cartonCount: allocation.cartonCount,
      quantity: allocation.quantity,
      uom: allocation.uom,
    });
  }
  const draftOrder = new Map(labelDrafts.map((row, index) => [row.id, index]));
  const labels = [...labelMap.values()].sort((a, b) => (draftOrder.get(a.draftId) ?? 0) - (draftOrder.get(b.draftId) ?? 0) || a.locationLabel.localeCompare(b.locationLabel, undefined, { numeric: true }));
  if (!labels.length || labels.some((label) => !label.palletId)) notFound();
  const labelGalleryClassName = labels.length === 1
    ? "mx-auto flex w-full max-w-[22rem] justify-center"
    : labels.length === 2
      ? "mx-auto grid w-full max-w-[45rem] grid-cols-1 gap-3 sm:grid-cols-2"
      : "mx-auto grid w-full max-w-[68rem] grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3";

  return (
    <ReceivingPageLayout wrrNumber={wrr.wrrNumber} printHidden className="pallet-label-print-root">
      <div className="print-hide"><ReceivingStepper current="qr" completed={["grouping", "location"]} links={{ grouping: `/receiving/${wrrId}/receive/pallet/new`, location: `/receiving/${wrrId}/receive/pallet/${draftId}/place?edit=1` }} /><ReceivingStepBackLink href={draft.status === "staged" ? `/receiving/${wrrId}/receive/pallet/${draftId}/place?edit=1` : `/receiving/${wrrId}/receive`} /></div>
      <p className="mt-3 font-label text-body-md font-semibold text-text-grey print-hide">Pallet QR · Step 3 of 4</p>
      <h1 className="mt-1 font-heading text-body-lg font-bold text-on-surface print-hide">Print and apply the labels</h1>
      <p className="mt-2 font-label text-body-md font-semibold text-on-surface print-hide">Pallet labels · {labels.length}</p>
      <p className="mt-1 font-body text-body-sm text-text-grey print-hide">Each location gets its own label. Labels for one pallet share the same Pallet ID and QR.</p>
      <section aria-label="Location-specific pallet labels" className={`mt-3 ${labelGalleryClassName} print:block`}>
        {labels.map((label) => <article key={label.key} data-pallet-label-key={label.key} className="pallet-label-print-card w-full max-w-[22rem] justify-self-center rounded-2xl border-2 border-slate-900 bg-white p-3 text-center print:mt-0 print:max-w-none print:border-0">
          <p className="pallet-label-print-brand text-xs font-bold uppercase tracking-wider">Dyna-Serv pallet</p>
          <div className="pallet-label-print-qr mx-auto my-2 flex w-fit items-center justify-center bg-white p-1"><QRCode value={label.palletId} size={128} level="M" /></div>
          <p className="pallet-label-print-id break-all font-mono text-base font-bold">{label.palletId}</p>
          <p className="pallet-label-print-location mt-1 font-sans text-sm font-bold">{label.locationLabel}</p>
          <p className="pallet-label-print-cartons font-mono text-sm font-bold">{label.cartonCount} {label.cartonCount === 1 ? "carton" : "cartons"} here</p>
          <div className="pallet-label-print-contents mt-2 border-t border-slate-300 pt-2 text-left">
            <p className="pallet-label-print-contents-heading text-xs font-semibold">Contents</p>
            {label.rows.map((row, index) => <div key={`${row.itemCode}-${row.lotNumber}-${index}`} className="pallet-label-print-content-row mt-1 text-xs">
              <p>{row.itemName} · Lot {row.lotNumber}</p>
              <p>{row.cartonCount} cartons · {row.quantity.toLocaleString()} {row.uom}</p>
            </div>)}
          </div>
          <div className="print-hide mt-3"><PrintSinglePalletLabelButton labelKey={label.key} locationLabel={label.locationLabel} /></div>
        </article>)}
      </section>
      <section aria-label="Pallet label actions" className="mx-auto mt-4 w-full max-w-md print-hide">
        <div className="grid gap-2">
          <PrintPalletLabelButton labelCount={labels.length} />
          {draft.status === "staged" && <>
            <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/place?requestId=${encodeURIComponent(query.requestId ?? "")}&batchTotal=${labelDrafts.length}`} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-primary/90 active:bg-primary/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:px-4"><ScanLine aria-hidden="true" size={18} />Continue to scan</Link>
            <p className="text-center text-sm text-text-grey">The shared QR opens the pallet’s complete location and carton breakdown for confirmation.</p>
            <div className="grid grid-cols-2 gap-2">
              <Link href={`/receiving/${wrrId}/receive/pallet/new?editDraftId=${encodeURIComponent(draftId)}`} className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-white px-2 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:gap-2 sm:px-3"><Pencil aria-hidden="true" size={18} />Edit pallet</Link>
              <Link href="/receiving" className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-white px-2 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:gap-2 sm:px-3"><LogOut aria-hidden="true" size={18} />Save &amp; exit</Link>
            </div>
          </>}
        </div>
      </section>
    </ReceivingPageLayout>
  );
}
