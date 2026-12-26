import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "react-qr-code";
import { db } from "@/lib/db/client";
import { requirePermission } from "@/lib/rbac/guard";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getPalletInventoryDetail } from "@/lib/db/queries/pallet-inventory";
import { PalletCompositionIllustration } from "@/components/inventory/PalletCompositionIllustration";
import { PageContainer, PageHeader } from "@/components/ui/Page";

export default async function PalletInventoryDetailPage({ params }: { params: Promise<{ palletId: string }> }) {
  const { palletId } = await params;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "inventory.read");
  if (permission.kind !== "authorized") notFound();
  const pallet = await getPalletInventoryDetail(db, palletId);
  if (!pallet) notFound();
  const totals = pallet.contents.reduce((sum, content) => ({
    total: sum.total + content.totalCartons,
    available: sum.available + content.availableCartons,
    picked: sum.picked + content.pickedCartons,
    shipped: sum.shipped + content.shippedCartons,
  }), { total: 0, available: 0, picked: 0, shipped: 0 });

  return <PageContainer className="space-y-5">
    <Link href="/inventory?tab=pallets" className="inline-flex min-h-10 items-center font-label text-label-sm font-semibold text-brand-navy focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">← Back to Pallets</Link>
    <PageHeader title={pallet.palletId} description="Pallet record · contents and location update as warehouse transactions are confirmed." />
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <section className="space-y-5 rounded-2xl border border-outline-variant/50 bg-surface-white p-5 shadow-elevation-1 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><span className={`inline-flex rounded-full px-3 py-1 font-label text-label-xs font-semibold ${pallet.status === "active" ? "bg-status-available/10 text-status-available" : "bg-surface-light-grey text-text-grey"}`}>{pallet.status}</span><p className="mt-3 font-body text-body-sm text-text-grey">{pallet.locationLabel ?? "Placement pending"}{pallet.locationZone ? ` · ${pallet.locationZone}` : ""}</p></div><p className="font-body text-body-sm text-text-grey">{pallet.cartonCount} cartons · {pallet.contents.reduce((n, c) => n + c.quantity, 0).toLocaleString()} units</p></div>
        <dl className="grid grid-cols-2 gap-2 rounded-lg border border-outline-variant/40 p-3 text-body-sm sm:grid-cols-4">{([ ["Total", totals.total], ["Available", totals.available], ["Picked", totals.picked], ["Shipped", totals.shipped] ] as const).map(([label, value]) => <div key={label}><dt className="text-text-grey">{label}</dt><dd className="font-mono font-semibold tabular-nums">{value.toLocaleString()}</dd></div>)}</dl>
        <p className="text-body-xs text-text-grey">Available excludes cartons reserved for an approved Pick List.</p>
        <PalletCompositionIllustration contents={pallet.contents.map((c) => ({ itemCode: c.itemCode, itemName: c.itemName, lotNumber: c.lotNumber, cartonCount: c.cartonCount }))} />
        <div><h2 className="font-heading text-title-lg font-semibold text-on-surface">Item and lot manifest</h2><div className="mt-3 divide-y divide-outline-variant/40">{pallet.contents.map((c) => <article key={`${c.itemId}-${c.lotId}`} className="flex flex-wrap items-start justify-between gap-3 py-4"><div><h3 className="font-label text-label font-semibold text-on-surface">{c.itemCode} · {c.itemName}</h3><p className="mt-1 font-body text-body-sm text-text-grey">Lot {c.lotNumber}{c.wrrNumber ? ` · ${c.wrrNumber}` : ""}</p></div><p className="font-mono text-body-sm text-on-surface">{c.totalCartons} total · {c.availableCartons} available · {c.pickedCartons} picked · {c.shippedCartons} shipped</p></article>)}</div></div>
      </section>
      <aside className="space-y-5">
        <section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-5 shadow-elevation-1"><h2 className="font-heading text-title-md font-semibold text-on-surface">Pallet QR</h2><div className="mt-4 flex justify-center rounded-xl bg-surface-white p-4"><QRCode value={pallet.palletId} size={180} aria-label={`QR code for pallet ${pallet.palletId}`} /></div><p className="mt-3 break-all text-center font-mono text-body-sm font-semibold text-on-surface">{pallet.palletId}</p><p className="mt-2 text-center font-body text-body-xs text-text-grey">This QR contains only the pallet ID. Scanning opens the live manifest.</p></section>
        <section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-5 shadow-elevation-1"><h2 className="font-heading text-title-md font-semibold text-on-surface">Traceability</h2><dl className="mt-3 space-y-3 font-body text-body-sm"><div><dt className="text-text-grey">Parent pallet</dt><dd className="mt-1 font-semibold text-on-surface">{pallet.parentPalletId ?? "Original pallet"}</dd></div><div><dt className="text-text-grey">Pallet record created</dt><dd className="mt-1 text-on-surface">{new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(pallet.createdAt)}</dd></div></dl></section>
      </aside>
    </div>
    <section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-5 shadow-elevation-1 sm:p-6"><h2 className="font-heading text-title-lg font-semibold text-on-surface">Pallet history</h2>{pallet.events.length ? <ol className="mt-4 divide-y divide-outline-variant/40">{pallet.events.map((event, index) => <li key={`${event.createdAt.toISOString()}-${index}`} className="flex flex-wrap items-baseline justify-between gap-2 py-3"><div><p className="font-label text-label-sm font-semibold capitalize text-on-surface">{event.eventType.replaceAll("_", " ")}</p><p className="mt-1 font-body text-body-xs text-text-grey">Recorded by {event.actorName ?? "Warehouse user"}</p></div><time className="font-body text-body-xs text-text-grey">{new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(event.createdAt)}</time></li>)}</ol> : <p className="mt-3 font-body text-body-sm text-text-grey">No pallet events recorded yet.</p>}</section>
  </PageContainer>;
}
