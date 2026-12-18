import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { PageContainer, PageHeader } from "@/components/ui/Page";
import { WorkflowState } from "@/components/ui/WorkflowState";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getDigitalCartonDetail } from "@/lib/db/queries/pallet-monitoring";

export default async function DigitalCartonDetailPage({ params }: { params: Promise<{ cartonId: string }> }) {
  const { cartonId } = await params;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "inventory.read");
  if (permission.kind !== "authorized") notFound();
  const carton = await getDigitalCartonDetail(db, cartonId);
  if (!carton) notFound();

  return <PageContainer>
    <PageBreadcrumb backHref={carton.originalPallet ? `/inventory/pallets/${encodeURIComponent(carton.originalPallet)}` : "/inventory?tab=stock-view"} backLabel={carton.originalPallet ?? "Stock View"} currentLabel={carton.cartonId} />
    <PageHeader title="Digital carton record" description="Internal inventory traceability record · no physical carton label or QR scan" />
    <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6">
      <h2 className="break-all font-mono text-headline-sm font-semibold text-on-surface">{carton.cartonId}</h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="Original pallet" value={carton.originalPallet} href={carton.originalPallet ? `/inventory/pallets/${encodeURIComponent(carton.originalPallet)}` : undefined} />
        <Detail label="Current handling unit" value={carton.currentHandlingUnit} />
        <Detail label="Item" value={carton.itemCode} />
        <Detail label="Lot" value={carton.lotNumber} />
        <Detail label="Current location" value={carton.locationLabel} />
        <Detail label="Current status" value={carton.status} />
      </dl>
    </section>
    <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="carton-history-heading">
      <h2 id="carton-history-heading" className="font-heading text-headline-sm font-bold text-on-surface">Recorded status history</h2>
      {carton.events.length === 0 ? <WorkflowState kind="empty" title="No carton status events recorded" description="Recorded carton status changes will appear here." /> : <ol className="mt-3 divide-y divide-outline-variant/30">{carton.events.map((event, index) => <li key={`${event.at}-${index}`} className="py-3"><p className="font-label text-label font-semibold capitalize text-on-surface">{event.status.replaceAll("_", " ")}</p><p className="mt-1 font-body text-body-sm text-text-grey">{event.at ? new Date(event.at).toLocaleString() : "Time not recorded"}{event.location ? ` · ${event.location}` : ""}{event.actor ? ` · ${event.actor}` : ""}</p>{event.reason && <p className="mt-1 font-body text-body-sm text-text-grey">{event.reason}</p>}</li>)}</ol>}
    </section>
  </PageContainer>;
}

function Detail({ label, value, href }: { label: string; value: string | null; href?: string }) {
  return <div><dt className="font-label text-label text-text-grey">{label}</dt><dd className="mt-1 break-all font-body text-body-md font-semibold text-on-surface">{value ? href ? <Link href={href} className="text-brand-navy underline">{value}</Link> : value : "Not recorded"}</dd></div>;
}
