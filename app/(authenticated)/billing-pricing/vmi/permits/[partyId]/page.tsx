import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { listVmiPermits } from "@/lib/actions/vmi-permits";
import { db } from "@/lib/db/client";
import { parties } from "@/lib/db/schema/parties";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { PermitForm } from "./_components/PermitForm";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/DataTable";

interface Props { params: Promise<{ partyId: string }>; }

export default async function VmiPermitsPage({ params }: Props) {
  const { partyId } = await params;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "reporting.financial_read");
  if (permission.kind !== "authorized") return <div className="mx-auto max-w-container px-8 py-12 text-center font-body text-body-md text-text-grey">You do not have permission to view VMI permits.</div>;

  const [party] = await db.select({ id: parties.id, name: parties.name, code: parties.code }).from(parties).where(eq(parties.id, partyId)).limit(1);
  if (!party) notFound();
  const permitResult = await listVmiPermits(resolver, partyId);
  const permits = permitResult.ok ? permitResult.permits : [];
  const permitColumns: ColumnDef<(typeof permits)[number]>[] = [
    { accessorKey: "permitNumber", header: "Permit" },
    { accessorKey: "itemScope", header: "Scope" },
    { id: "validity", header: "Validity", accessorFn: (permit) => `${permit.validFrom} to ${permit.validTo}` },
    { accessorKey: "monthlyFeeUsd", header: "Monthly Fee", meta: { align: "right" }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(2)}` },
    { accessorKey: "isActive", header: "Status", cell: ({ getValue }) => getValue<boolean>() ? <span className="font-semibold text-status-available">Active</span> : <span className="font-semibold text-text-grey">Inactive</span> },
  ];

  return (
    <main className="mx-auto max-w-container space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div>
        <PageBreadcrumb
          backHref="/billing-pricing?section=configuration&subtab=contracts"
          backLabel="Commercial Contracts"
          currentLabel="VMI Permits"
        />
        <p className="mt-4 font-label text-label font-bold uppercase tracking-wider text-text-grey">VMI permits and LOA</p>
        <h1 className="mt-1 font-heading text-headline-lg font-bold text-on-surface">{party.code} · {party.name}</h1>
      </div>
      <section className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
        <h2 className="font-heading text-title-md font-bold text-on-surface">Permit history</h2>
        <div className="mt-3">
          <DataTable
            title="Permit history"
            columns={permitColumns}
            data={permits}
            stickyColumnIds={["permitNumber"]}
            enableGlobalSearch={false}
            emptyMessage="No permits recorded for this Organization."
          />
        </div>
      </section>
      <PermitForm partyId={party.id} />
    </main>
  );
}
