import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "react-qr-code";
import { and, eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { wrrItems } from "@/lib/db/schema/wrr";
import { PrintPalletLabelButton } from "./PrintPalletLabelButton";
import "./PalletLabelPrint.css";

export default async function ReceivingPalletLabelPage({ params }: { params: Promise<{ wrrId: string; draftId: string }> }) {
  const { wrrId, draftId } = await params;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const draft = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id, draftId), eq(receivingPalletDrafts.wrrId, wrrId))).limit(1);
  if (!draft[0] || draft[0].status === "cancelled") notFound();
  const rows = await db.select({ itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, uom: wrrItems.uom })
    .from(receivingPalletDraftContents).innerJoin(items, eq(items.id, receivingPalletDraftContents.itemId)).innerJoin(wrrItems, eq(wrrItems.id, receivingPalletDraftContents.wrrItemId))
    .where(eq(receivingPalletDraftContents.draftId, draftId));
  if (!rows.length) notFound();

  return (
    <main data-surface="floor" className="pallet-label-print-root mx-auto min-h-screen max-w-xl bg-background px-4 py-6 text-on-surface">
      <style>{`@page palletLabel { size: 2in 2in; margin: 0; }`}</style>
      <Link href={`/receiving/${wrrId}/receive`} className="inline-flex min-h-14 items-center text-body-md font-semibold text-primary print:hidden">← WRR overview</Link>
      <p className="mt-3 text-body-md font-semibold uppercase tracking-wide text-on-surface print:hidden">Pallet label · Step 2 of 3</p>
      <h1 className="mt-1 text-2xl font-bold print:hidden">Print and apply the label</h1>
      <section className="pallet-label-print-card mx-auto mt-6 max-w-sm rounded-xl border-2 border-slate-900 bg-white p-5 text-center print:mt-0 print:max-w-none print:border-0">
        <p className="pallet-label-print-brand text-body-md font-bold uppercase tracking-wider">Dyna-Serv pallet</p>
        <div role="img" aria-label={`QR code for pallet ${draft[0].palletId}`} className="pallet-label-print-qr mx-auto my-4 w-52 bg-white p-2"><QRCode value={draft[0].palletId} size={192} level="M" /></div>
        <p className="pallet-label-print-id break-all font-mono text-xl font-bold">{draft[0].palletId}</p>
        <div className="pallet-label-print-contents mt-4 border-t border-slate-300 pt-3 text-left">
          <p className="pallet-label-print-contents-heading text-body-md font-semibold">{rows.length === 1 ? "Contents" : "Mixed contents"}</p>
          {rows.map((row, index) => <p key={`${row.itemCode}-${row.lotNumber}-${index}`} className="pallet-label-print-content-row mt-2 text-body-md">{row.itemName} · Lot {row.lotNumber} · {row.cartonCount} cartons · {row.quantity} {row.uom}</p>)}
        </div>
      </section>
      <div className="mx-auto mt-5 max-w-sm space-y-3 print:hidden">
        <p className="text-body-md text-on-surface">{draft[0].status === "committed" ? "This pallet was placed and its inventory posting is confirmed. Reprinting keeps the same identity." : "This Pallet ID and its contents are saved. Reprinting keeps the same identity. Inventory has not been posted."}</p>
        <PrintPalletLabelButton />
        {draft[0].status === "staged" && <>
          <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/place`} className="flex min-h-16 items-center justify-center rounded-full px-4 text-body-md font-bold text-white bg-primary">Scan destination and confirm placement</Link>
          {(await requirePermission(resolver,"pallets.split")).kind === "authorized" && <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/split`} className="flex min-h-14 items-center justify-center rounded-lg border border-slate-400 px-4 text-body-md font-bold text-on-surface">Split into two Pallet IDs</Link>}
        </>}
        <Link href={`/receiving/${wrrId}/receive`} className="flex min-h-14 items-center justify-center rounded-lg border border-border px-4 text-body-md font-bold text-primary">Return to WRR overview</Link>
      </div>
    </main>
  );
}
