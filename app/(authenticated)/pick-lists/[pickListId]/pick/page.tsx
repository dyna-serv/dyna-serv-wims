import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, FileText, ShieldCheck, Truck } from "@/components/ui/icons";
import { PageContainer } from "@/components/ui/Page";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { parties } from "@/lib/db/schema/parties";
import { getPickList, getPickListItems } from "@/lib/db/queries/withdrawals";
import { approvePickList, deletePickList } from "../../_actions";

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
  if (pickList.deletedAt) redirect("/pick-lists");
  if (pickList.status === "picked") redirect(`/pick-lists/${pickListId}/dispatch`);
  if (pickList.status === "dispatched") redirect("/outgoing");
  if (pickList.status !== "allocated") notFound();
  if (pickList.approvedAt) redirect(`/pick-lists/${pickListId}/pick-work`);

  const [items, partyRows] = await Promise.all([
    getPickListItems(db, pickListId),
    db
      .select({ name: parties.name })
      .from(parties)
      .where(eq(parties.id, pickList.endCustomerPartyId))
      .limit(1),
  ]);
  const partyName = partyRows[0]?.name ?? "Unknown recipient";
  const totalBoxes = items.reduce((sum, item) => sum + item.numberOfBoxes, 0);
  const totalUnits = items.reduce((sum, item) => sum + item.qty, 0);
  const demandGroups = [...items.reduce((groups, item) => {
    const key = `${item.itemId}|${item.customerItemCode ?? ""}|${item.itemCode}`;
    const group = groups.get(key) ?? { key, customerItemCode: item.customerItemCode, itemCode: item.itemCode, description: item.itemDescription, rows: [] as typeof items };
    group.rows.push(item);
    groups.set(key, group);
    return groups;
  }, new Map<string, { key: string; customerItemCode: string | null; itemCode: string; description: string | null; rows: typeof items }>()).values()];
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
              Review the committed FIFO allocations. Approval opens the quantity checklist for picking; QR scanning is reserved for outbound pallet verification at dispatch.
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
            <p className="mt-1 font-mono text-mono-md font-bold text-brand-navy">{demandGroups.length}</p>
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
            {demandGroups.map((group, index) => (
              <article key={group.key} className="min-w-0 rounded-2xl border border-outline-variant bg-surface-white p-4 text-body-md text-on-surface">
                <div className="grid gap-2 sm:grid-cols-2"><div><p className="text-label-xs font-bold uppercase tracking-wide text-text-secondary">Customer Part Number</p><h4 className="wrap-break-word font-mono text-body-lg font-bold">{index + 1}. {group.customerItemCode || "Not mapped"}</h4></div><div><p className="text-label-xs font-bold uppercase tracking-wide text-text-secondary">Item Code</p><p className="wrap-break-word font-mono text-body-lg font-bold">{group.itemCode}</p></div></div>
                {group.description && <p className="mt-2 wrap-break-word">{group.description}</p>}
                <p className="mt-2 font-semibold">Demand: {group.rows.reduce((sum, row) => sum + row.numberOfBoxes, 0)} cartons · {group.rows.reduce((sum, row) => sum + row.qty, 0)} units</p>
                <ol className="mt-3 space-y-2 border-t border-border pt-3" aria-label={`FIFO lots and locations for ${group.customerItemCode ?? group.itemCode}`}>
                  {group.rows.map((row, rowIndex) => <li key={row.id} className="rounded-lg bg-surface-light-grey p-3"><p className="font-semibold">FIFO {rowIndex + 1} · Lot {row.lotNumber} · Location {row.locationLabel}</p><p className="mt-1 text-text-grey">{row.numberOfBoxes} cartons · {row.qty} units{row.expiryDate ? ` · Expires ${row.expiryDate}` : ""}</p></li>)}
                </ol>
              </article>
            ))}
          </section>
        )}

        <div className="mt-5 border-t border-status-pending/30 pt-4">
          <form action={deletePickList}>
            <input type="hidden" name="pickListId" value={pickListId} />
            <p className="mb-2 text-body-sm text-text-grey">Cancel releases reservations and keeps an audit record. Lists with physical picks need supervisor disposition.</p>
            <label className="mb-3 block text-label font-semibold">Reason for cancellation<input name="reason" required maxLength={1000} className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-white px-3 text-body-md" /></label>
            <button type="submit" className="inline-flex min-h-14 w-full items-center justify-center rounded-xl border border-error bg-surface-white px-4 font-label text-body-md font-bold text-error focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary motion-safe:active:scale-[0.97]">Cancel Pick List and Release Reservations</button>
          </form>
        </div>
      </section>
      {items.length > 0 && <div className="sticky bottom-0 z-10 mt-4 border-t border-border bg-surface px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <form action={approvePickList}>
            <input type="hidden" name="pickListId" value={pickListId} />
            <button type="submit" className="flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-label text-body-md font-bold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-safe:active:scale-[0.97]">
              <Truck className="h-5 w-5" aria-hidden="true" />
              Approve &amp; Start Pick Checklist
            </button>
          </form>
        </div>}
    </PageContainer>
  );
}
