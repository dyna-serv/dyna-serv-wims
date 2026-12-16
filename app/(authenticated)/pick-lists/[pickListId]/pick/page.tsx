import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, FileText, ShieldCheck, Truck } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import type { ColumnDef } from "@tanstack/react-table";
import { PageContainer } from "@/components/ui/Page";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { parties } from "@/lib/db/schema/parties";
import { getPickList, getPickListItems, getPickUnitSelections } from "@/lib/db/queries/withdrawals";
import { approvePickList, deletePickList } from "../../_actions";

const itemColumns: ColumnDef<import("@/lib/db/queries/withdrawals").PickListItemRow>[] = [
  { accessorKey: "itemCode", header: "Item code", cell: ({ getValue }) => <span className="font-mono font-bold">{String(getValue())}</span> },
  { accessorKey: "itemDescription", header: "Description", cell: ({ getValue }) => <span className="block max-w-[18rem] truncate">{String(getValue() ?? "—")}</span> },
  { accessorKey: "lotNumber", header: "Lot" },
  { accessorKey: "manufactureDate", header: "Mfg. date", cell: ({ getValue }) => String(getValue() ?? "—") },
  { accessorKey: "expiryDate", header: "Expiry date", cell: ({ getValue }) => String(getValue() ?? "—") },
  { accessorKey: "locationLabel", header: "Location", cell: ({ getValue }) => <span className="font-mono font-bold text-brand-navy">{String(getValue())}</span> },
  { accessorKey: "numberOfBoxes", header: "Boxes", meta: { align: "right" } },
  { accessorKey: "qty", header: "Units", meta: { align: "right" } },
];

type PageProps = {
  params: Promise<{ pickListId: string }>;
  searchParams: Promise<{ result?: string }>;
};

/**
 * Pre-dispatch review for an allocated pick list.
 *
 * Allocated work belongs to To Pick. Approval is the only transition into
 * the picked state, which is what makes the list appear in Dispatch.
 */
export default async function PickListApprovalPage({ params, searchParams }: PageProps) {
  const { pickListId } = await params;
  const { result } = await searchParams;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") notFound();

  const pickList = await getPickList(db, pickListId);
  if (!pickList) notFound();
  if (pickList.status === "picked") redirect(`/pick-lists/${pickListId}/dispatch`);
  if (pickList.status === "dispatched") redirect("/outgoing");
  if (pickList.status !== "allocated") notFound();

  const [items, partyRows, reservedUnits] = await Promise.all([
    getPickListItems(db, pickListId),
    db
      .select({ name: parties.name })
      .from(parties)
      .where(eq(parties.id, pickList.endCustomerPartyId))
      .limit(1),
    getPickUnitSelections(db, pickListId),
  ]);
  const partyName = partyRows[0]?.name ?? "Unknown recipient";
  const totalBoxes = items.reduce((sum, item) => sum + item.numberOfBoxes, 0);
  const totalUnits = items.reduce((sum, item) => sum + item.qty, 0);
  const sourceGroups = new Map<string, { code: string; type: string; location: string; lineId: string; cartons: number }>();
  for (const unit of reservedUnits.filter((entry) => entry.status === "reserved")) {
    if (!unit.pickListItemId) continue;
    const code = unit.handlingUnitCode ?? unit.locationLabel ?? "Unlabeled location";
    const key = `${unit.pickListItemId}:${unit.handlingUnitCode ? `hu:${unit.handlingUnitCode}` : `location:${unit.locationId}`}`;
    const group = sourceGroups.get(key);
    if (group) group.cartons += 1;
    else sourceGroups.set(key, {
      code,
      type: unit.handlingUnitCode ? (unit.handlingUnitType ?? "pallet") : "Location · no separate QR",
      location: unit.locationLabel ?? "Unlabeled location",
      lineId: unit.pickListItemId,
      cartons: 1,
    });
  }

  return (
    <PageContainer surface="floor" className="pb-10">
      <header className="mt-2 flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant/30 pb-5">
        <div>
          <p className="font-label text-label font-bold uppercase tracking-[0.12em] text-text-secondary">To Pick Queue</p>
          <h1 className="mt-1 font-heading text-headline-lg font-bold tracking-tight text-heading">Review Pick List</h1>
          <p className="mt-1 font-mono text-mono-md text-text-grey">{pickList.pickListNumber}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/pick-lists" aria-label="Back to Pick Lists" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
            <ArrowLeft size={18} aria-hidden="true" />
            Back to Pick Lists
          </Link>
          <Link href={`/pick-lists/${pickListId}/print`} target="_blank" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
            <FileText size={16} aria-hidden="true" />
            Review PDF
          </Link>
          <Link href="/inventory?tab=pick-lists" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-brand-navy/25 bg-brand-navy/5 px-4 font-label text-body-md font-bold text-brand-navy hover:bg-brand-navy/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
            Create replacement draft
          </Link>
        </div>
      </header>

      {result === "edit_blocked" && (
        <div role="status" className="mt-5 rounded-xl border border-status-available/40 bg-status-available/10 px-4 py-3 font-body text-body-md text-on-surface">
          Committed pick lists are read-only. Create a replacement draft to recalculate the allocation safely.
        </div>
      )}

      <section className="mt-6 rounded-2xl border border-status-pending/40 bg-status-pending/10 p-5 shadow-elevation-1" aria-labelledby="approval-heading">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-7 w-7 shrink-0 text-brand-navy" aria-hidden="true" />
          <div>
            <h2 id="approval-heading" className="font-heading text-headline-md font-bold text-on-surface">Pick List Approval Gate</h2>
            <p className="mt-2 max-w-3xl font-body text-body-md text-text-grey">
              Review the committed lines and the physical picking instructions. Approving this list moves it from To Pick to Dispatch; scanning is not available until that transition is complete.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-outline-variant/30 bg-surface-white px-4 py-3">
            <p className="font-label text-label-xs font-bold uppercase tracking-wide text-text-grey">Recipient</p>
            <p className="mt-1 truncate font-body text-body-md font-semibold text-on-surface" title={partyName}>{partyName}</p>
          </div>
          <div className="rounded-xl border border-outline-variant/30 bg-surface-white px-4 py-3">
            <p className="font-label text-label-xs font-bold uppercase tracking-wide text-text-grey">Committed lines</p>
            <p className="mt-1 font-mono text-mono-md font-bold text-brand-navy">{items.length}</p>
          </div>
          <div className="rounded-xl border border-outline-variant/30 bg-surface-white px-4 py-3">
            <p className="font-label text-label-xs font-bold uppercase tracking-wide text-text-grey">Boxes / units</p>
            <p className="mt-1 font-mono text-mono-md font-bold text-brand-navy">{totalBoxes} / {totalUnits}</p>
          </div>
        </div>

        {items.length === 0 ? (
          <div
            role="status"
            className="mt-5 rounded-2xl border border-dashed border-outline-variant/50 bg-surface-white p-6 text-center"
          >
            <h3 className="font-heading text-headline-md font-bold text-on-surface">
              No committed pick lines are available.
            </h3>
            <p className="mx-auto mt-2 max-w-xl font-body text-body-md text-text-secondary">
              This pick list cannot be approved until committed lines are available. Create a replacement draft to continue.
            </p>
            <Link
              href="/inventory?tab=pick-lists"
              className="mt-5 inline-flex min-h-16 items-center justify-center rounded-full bg-primary px-6 font-label text-body-md font-bold text-surface-white active:bg-primary-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              Create replacement draft
            </Link>
          </div>
        ) : (
          <section aria-label="Committed pick list lines" className="mt-5 space-y-3">
            <h3 className="font-heading text-headline-sm font-bold text-on-surface">Committed pick lines</h3>
            {items.map((item, index) => (
              <article key={item.id} className="min-w-0 rounded-2xl border border-outline-variant bg-surface-white p-4 text-body-md text-on-surface">
                <h4 className="wrap-break-word font-mono text-body-lg font-bold">{index + 1}. {item.itemCode}</h4>
                {item.itemDescription && <p className="mt-1 wrap-break-word">{item.itemDescription}</p>}
                <dl className="mt-3 space-y-2 border-t border-border pt-3">
                  {[["Location", item.locationLabel], ["Lot", item.lotNumber], ["Boxes", item.numberOfBoxes], ["Units", item.qty], ["Manufactured", item.manufactureDate ?? "Not provided"], ["Expiry", item.expiryDate ?? "Not provided"]].map(([label, value]) => (
                    <div key={label} className="flex min-w-0 flex-wrap gap-x-2"><dt className="font-semibold">{label}:</dt><dd className="min-w-0 wrap-break-word font-mono">{value}</dd></div>
                  ))}
                </dl>
              </article>
            ))}
          </section>
        )}

        <div className="mt-5 border-t border-status-pending/30 pt-4">
          <form action={deletePickList}>
            <input type="hidden" name="pickListId" value={pickListId} />
            <button type="submit" className="inline-flex min-h-14 w-full items-center justify-center rounded-xl border border-error bg-surface-white px-4 font-label text-body-md font-bold text-error focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary motion-safe:active:scale-[0.97]">Delete Pick List</button>
          </form>
        </div>
      </section>
      {items.length > 0 && <div className="sticky bottom-0 z-10 mt-4 border-t border-border bg-surface px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <form action={approvePickList}>
            <input type="hidden" name="pickListId" value={pickListId} />
            <button type="submit" className="flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-label text-body-md font-bold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-safe:active:scale-[0.97]">
              <Truck className="h-5 w-5" aria-hidden="true" />
              Approve &amp; Move to Dispatch
            </button>
          </form>
        </div>}
    </PageContainer>
  );
}
