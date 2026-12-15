import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { PageContainer, PageHeader } from "@/components/ui/Page";
import { WorkflowState } from "@/components/ui/WorkflowState";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getCartonMonitoringDetail } from "@/lib/db/queries/pallet-monitoring";

type PageProps = { params: Promise<{ cartonId: string }> };

export default async function CartonDetailPage({ params }: PageProps) {
  const { cartonId } = await params;
  const permission = await requirePermission(await createPageResolver(), "inventory.read");
  if (permission.kind !== "authorized") notFound();
  const carton = await getCartonMonitoringDetail(db, decodeURIComponent(cartonId));
  if (!carton) notFound();

  return (
    <PageContainer>
      <PageBreadcrumb
        backHref={carton.originalPalletId ? `/inventory/pallets/${encodeURIComponent(carton.originalPalletId)}` : "/inventory?tab=pallet-monitoring"}
        backLabel={carton.originalPalletId ?? "Pallet Monitoring"}
        currentLabel={carton.cartonId}
      />
      <PageHeader title={carton.cartonId} description="Digital carton record · physical carton QR is optional" />

      <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="carton-detail-heading">
        <h2 id="carton-detail-heading" className="font-heading text-headline-sm font-bold text-on-surface">Current record</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Item" value={`${carton.itemCode} · ${carton.itemName}`} />
          <Detail label="Lot" value={carton.lotNumber} />
          <Detail label="Expiry" value={carton.expiryDate ?? "Not recorded"} />
          <Detail label="Lifecycle status" value={carton.status} />
          <Detail label="Current location" value={carton.locationLabel ?? "Unlabeled location"} href={`/master-data/locations/${carton.locationId}`} />
          <Detail label="Original receiving pallet" value={carton.originalPalletId ?? "No verified pallet link"} href={carton.originalPalletId ? `/inventory/pallets/${encodeURIComponent(carton.originalPalletId)}` : undefined} />
          <Detail label="Current handling unit" value={carton.currentHandlingUnitCode ?? "Unassigned legacy carton"} href={carton.currentHandlingUnitCode ? `/inventory/pallets/${encodeURIComponent(carton.currentHandlingUnitCode)}` : undefined} />
          <Detail label="Pick list" value={carton.pickListNumber ?? "Not assigned"} href={carton.pickListId ? `/pick-lists/${encodeURIComponent(carton.pickListId)}/dispatch` : undefined} />
        </dl>
        <p className="mt-5 rounded-lg bg-surface-light-grey p-3 font-body text-body-sm text-text-grey">This record is a system carton identity. It does not prove the carton was individually labeled or scanned.</p>
      </section>

      <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="carton-history-heading">
        <h2 id="carton-history-heading" className="font-heading text-headline-sm font-bold text-on-surface">Carton lifecycle history</h2>
        {carton.history.length === 0 ? (
          <WorkflowState kind="empty" title="No carton status changes recorded" description="Receiving and operational status changes will appear here when recorded." />
        ) : (
          <ol className="mt-4 divide-y divide-outline-variant/30">
            {carton.history.map((event, index) => (
              <li key={`${event.createdAt.toISOString()}-${index}`} className="py-3 first:pt-0">
                <p className="font-label text-label font-semibold capitalize text-on-surface">{event.previousStatus ? `${event.previousStatus} → ` : ""}{event.newStatus}</p>
                <p className="mt-1 font-body text-body-sm text-text-grey">{event.createdAt.toLocaleString()}{event.reason ? ` · ${event.reason}` : ""}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </PageContainer>
  );
}

function Detail({ label, value, href }: { label: string; value: string; href?: string }) {
  return <div><dt className="font-label text-label text-text-grey">{label}</dt><dd className="mt-1 break-words font-body text-body-md font-semibold text-on-surface">{href ? <Link href={href} className="text-brand-navy underline">{value}</Link> : value}</dd></div>;
}
