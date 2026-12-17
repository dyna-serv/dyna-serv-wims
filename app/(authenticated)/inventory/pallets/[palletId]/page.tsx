import Link from "next/link";
import QRCode from "react-qr-code";
import { notFound } from "next/navigation";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { PageContainer, PageHeader } from "@/components/ui/Page";
import { WorkflowState } from "@/components/ui/WorkflowState";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getPalletMonitoringDetail, listPalletBoxGroups, listPalletEvents } from "@/lib/db/queries/pallet-monitoring";

type PageProps = { params: Promise<{ palletId: string }> };

export default async function PalletDetailPage({ params }: PageProps) {
  const { palletId } = await params;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "inventory.read");
  if (permission.kind !== "authorized") notFound();

  const [pallet, groups, events] = await Promise.all([
    getPalletMonitoringDetail(db, palletId),
    listPalletBoxGroups(db, palletId),
    listPalletEvents(db, palletId),
  ]);
  if (!pallet) notFound();

  return (
    <PageContainer>
      <PageBreadcrumb backHref="/inventory?tab=pallet-monitoring" backLabel="Pallet Monitoring" currentLabel={pallet.palletId} />
      <PageHeader title={pallet.palletId} description={`${pallet.handlingUnitType === "pallet" ? "Receiving pallet" : "Outbound tote"} · ${pallet.status}`} />

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="pallet-summary-title">
          <h2 id="pallet-summary-title" className="font-heading text-headline-sm font-bold text-on-surface">Overview</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SummaryItem label="Organization" value={pallet.organizationName ?? "Not recorded"} />
            <SummaryItem label="Receiving reference" value={pallet.wrrNumber ?? "Not recorded"} />
            <SummaryItem label="Created" value={pallet.receivedAt.toLocaleString()} />
            <SummaryItem label="On hand" value={`${pallet.onHandCartons} cartons`} />
            <SummaryItem label="Available" value={`${pallet.availableCartons} cartons`} />
            <SummaryItem label="Reserved" value={`${pallet.reservedCartons} cartons`} />
          </dl>
        </section>

        <section className="rounded-xl border border-outline-variant/40 bg-surface-white p-4 text-center" aria-label="Handling unit QR code">
          <p className="font-label text-label font-semibold text-on-surface">{pallet.handlingUnitType === "pallet" ? "Pallet QR" : "Handling unit QR"}</p>
          <div className="mx-auto mt-3 w-fit rounded border border-outline-variant/30 bg-white p-3">
            <QRCode value={pallet.palletId} size={144} aria-label={`QR code for ${pallet.palletId}`} />
          </div>
          <p className="mt-2 break-all font-mono text-body-sm font-semibold text-on-surface">{pallet.palletId}</p>
          <p className="mt-1 font-body text-body-xs text-text-grey">{pallet.handlingUnitType === "pallet" ? "This Pallet ID remains the traceability reference when its contents are split across locations." : "This Pallet ID identifies the outbound handling unit and its frozen manifest."}</p>
        </section>
      </div>

      <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="pallet-contents-title">
        <h2 id="pallet-contents-title" className="font-heading text-headline-sm font-bold text-on-surface">Recorded contents</h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">Contents are grouped by item and lot; quantities reconcile to Master Inventory.</p>
        {pallet.contents.length === 0 ? (
          <p className="mt-4 font-body text-body-sm text-text-grey">No current contents are assigned to this handling unit.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-lg border border-outline-variant/40">
            <table className="w-full min-w-[640px] text-left">
              <thead className="bg-surface-light-grey"><tr className="font-label text-label font-semibold text-on-surface"><th className="px-4 py-3">Item</th><th className="px-4 py-3">Lot</th><th className="px-4 py-3">Expiry</th><th className="px-4 py-3">{pallet.handlingUnitType === "tote" ? "Cartons in tote" : "Cartons remaining"}</th></tr></thead>
              <tbody className="divide-y divide-outline-variant/30">{pallet.contents.map((content) => <tr key={`${content.itemId}-${content.lotId}`} className="font-body text-body-sm text-on-surface"><td className="px-4 py-3"><span className="font-semibold">{content.itemCode}</span> · {content.itemName}</td><td className="px-4 py-3">{content.lotNumber}</td><td className="px-4 py-3">{content.expiryDate ?? "Not recorded"}</td><td className="px-4 py-3">{content.cartons}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>

      {pallet.handlingUnitType === "pallet" && (
        <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="pallet-distribution-title">
          <h2 id="pallet-distribution-title" className="font-heading text-headline-sm font-bold text-on-surface">Current location distribution</h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">Each row shows the remaining carton quantity by location, item, and lot. Individual cartons do not receive IDs.</p>
          {groups.length === 0 ? <p className="mt-4 font-body text-body-sm text-text-grey">There are no remaining contents linked to this pallet.</p> : (
            <div className="mt-4 space-y-3">
              {groups.map((group) => (
                <article key={`${group.handlingUnitId}-${group.locationId}-${group.itemCode}-${group.lotNumber}`} className="rounded-lg border border-outline-variant/40 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-label text-label font-semibold text-on-surface"><Link href={`/master-data/locations/${group.locationId}`} className="text-brand-navy underline">{group.locationLabel ?? "Unlabeled location"}</Link> · {group.itemCode} · Lot {group.lotNumber}</p>
                      <p className="mt-1 font-body text-body-sm text-text-grey">{group.handlingUnitCode ? `Current handling unit: ${group.handlingUnitCode}` : "No separate physical handling unit; tracked by location and original pallet"}</p>
                    </div>
                    <p className="font-mono text-body-sm font-semibold text-on-surface">{group.onHand} on hand · {group.available} available · {group.reserved} reserved</p>
                  </div>
                  <div className="mt-3 border-t border-outline-variant/30 pt-3" aria-label={`${group.cartonCount} cartons represented at this location`}>
                    <p className="font-label text-label font-semibold text-on-surface">Carton quantity view · {group.cartonCount} cartons</p>
                    <div className="mt-2 flex flex-wrap gap-2" aria-hidden="true">{Array.from({ length: Math.min(group.cartonCount, 36) }, (_, index) => <span key={index} className="grid size-8 place-items-center rounded border border-brand-navy/50 bg-surface-light-grey"><span className="size-4 rounded-sm border border-brand-navy/70" /></span>)}</div>
                    {group.cartonCount > 36 && <p className="mt-2 font-body text-body-sm text-text-grey">Plus {group.cartonCount - 36} cartons</p>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="pallet-history-title">
        <h2 id="pallet-history-title" className="font-heading text-headline-sm font-bold text-on-surface">Movement history</h2>
        {events.length === 0 ? <WorkflowState kind="empty" title="No pallet events recorded" description="Receiving or movement events will appear here when recorded." /> : (
          <ol className="mt-4 divide-y divide-outline-variant/30">{events.map((event, index) => {
            const sourcePallets = Array.isArray(event.eventData.sourcePallets)
              ? event.eventData.sourcePallets as Array<{ id: string; palletId: string }>
              : [];
            return <li key={`${event.eventType}-${event.createdAt.toISOString()}-${index}`} className="py-3 first:pt-0">
              <p className="font-label text-label font-semibold capitalize text-on-surface">{event.eventType.replaceAll("_", " ")}</p>
              <p className="mt-1 font-body text-body-sm text-text-grey">{event.createdAt.toLocaleString()} · {event.actorName}</p>
              {sourcePallets.length > 0 && <p className="mt-1 font-body text-body-sm text-text-grey">Original pallets: {sourcePallets.map((source, sourceIndex) => <span key={source.id}>{sourceIndex > 0 ? ", " : ""}<Link className="text-brand-navy underline" href={`/inventory/pallets/${encodeURIComponent(source.palletId)}`}>{source.palletId}</Link></span>)}</p>}
            </li>;
          })}</ol>
        )}
      </section>
    </PageContainer>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return <div><dt className="font-label text-label text-text-grey">{label}</dt><dd className="mt-1 break-words font-body text-body-md font-semibold text-on-surface">{value}</dd></div>;
}
