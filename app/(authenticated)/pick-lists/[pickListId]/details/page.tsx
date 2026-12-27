import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "@/components/ui/icons";
import { PageContainer } from "@/components/ui/Page";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPickListItems } from "@/lib/db/queries/withdrawals";
import { latestPickListReview } from "@/lib/approval/pick-list-review-state";

const statusLabels: Record<string, string> = {
  allocated: "Pending Picking Approval",
  for_picking: "For Picking",
  pending_dispatch_approval: "Pending Dispatch Approval",
  for_dispatch: "For Dispatch",
  dispatched: "Dispatched",
  cancelled: "Cancelled",
  rejected: "Rejected",
  needs_revision: "Needs Revision",
};

export default async function PickListDetailsPage({ params }: { params: Promise<{ pickListId: string }> }) {
  const { pickListId } = await params;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "pick_list.read")).kind !== "authorized") notFound();
  const canExecute = (await requirePermission(resolver, "pick_list.execute")).kind === "authorized";
  const list = await getPickList(db, pickListId);
  if (!list) notFound();
  const [items, pickingReview, dispatchReview] = await Promise.all([
    getPickListItems(db, pickListId),
    latestPickListReview(db, pickListId, "pick_list_initial_review"),
    latestPickListReview(db, pickListId, "pick_list_dispatch_review"),
  ]);
  const cartons = items.reduce((total, item) => total + item.numberOfBoxes, 0);
  const units = items.reduce((total, item) => total + item.qty, 0);
  const stageName = (status: string | undefined) => status ? status.replaceAll("_", " ") : "Not submitted";

  return (
    <PageContainer className="pb-10">
      <Link href="/pick-lists" className="inline-flex min-h-11 items-center gap-2 font-label text-label-sm font-semibold text-brand-navy"><ArrowLeft size={17} aria-hidden="true" />Pick Lists</Link>
      <header className="mt-4 flex flex-wrap items-start justify-between gap-3 border-b border-outline-variant/30 pb-4">
        <div>
          <p className="font-label text-label-sm text-text-grey">Pick List details</p>
          <h1 className="mt-1 font-mono text-title-lg font-bold text-on-surface">{list.pickListNumber}</h1>
          <p className="mt-2"><span className="rounded-full bg-brand-navy/10 px-2.5 py-1 font-label text-label-sm font-semibold text-brand-navy">{statusLabels[list.status] ?? list.status}</span></p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/pick-lists/${pickListId}/print`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-outline-variant/50 bg-surface-white px-3 font-label text-label-sm font-semibold text-on-surface"><FileText size={15} aria-hidden="true" />PDF</Link>
          {list.status === "allocated" && canExecute && pickingReview?.status !== "pending" ? (
            <>
              <Link href={`/pick-lists/${pickListId}/edit`} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant/50 px-4 font-label text-label-sm font-bold text-on-surface">Edit demand</Link>
              <Link href={`/pick-lists/${pickListId}/pick`} className="inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Review and submit</Link>
            </>
          ) : null}
          {list.status === "allocated" && canExecute && pickingReview?.status === "pending" && <Link href={`/approvals/${pickingReview.id}`} className="inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 font-label text-label-sm font-bold text-brand-navy">View pending approval</Link>}
          {list.status === "for_picking" && <Link href="/outgoing?tab=picking" className="inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 font-label text-label-sm font-bold text-brand-navy">Open Picking Queue</Link>}
          {list.status === "needs_revision" && canExecute && <Link href={`/pick-lists/${pickListId}/pick/pallets`} className="inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Correct picking</Link>}
          {list.status === "for_dispatch" && <Link href="/outgoing?tab=dispatch" className="inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 font-label text-label-sm font-bold text-brand-navy">Open Dispatch Queue</Link>}
        </div>
      </header>

      <section className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-outline-variant/30 bg-surface-white p-3 sm:grid-cols-4" aria-label="Pick List totals">
        <Metric label="Recipient" value={list.endCustomerPartyName ?? "Not assigned"} />
        <Metric label="Inventory model" value={list.flowType.toUpperCase()} />
        <Metric label="Cartons" value={String(cartons)} />
        <Metric label="Units" value={String(units)} />
      </section>

      <section className="mt-5 overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-white">
        <h2 className="border-b border-outline-variant/30 px-4 py-3 font-heading text-title-md font-bold">Requested items and FIFO allocations</h2>
        <div className="divide-y divide-outline-variant/20">
          {items.map((item) => <article key={item.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))] sm:items-center">
            <div className="min-w-0"><p className="font-body text-body-sm font-semibold text-on-surface">{item.itemDescription ?? "Item"}</p><p className="font-mono text-label-sm text-text-grey">{item.itemCode}{item.customerItemCode ? ` · Customer PN ${item.customerItemCode}` : ""}</p></div>
            <Metric label="Lot" value={item.lotNumber} />
            <Metric label="Source location" value={item.locationLabel} />
            <Metric label="Cartons" value={String(item.numberOfBoxes)} />
            <Metric label="Units" value={String(item.qty)} />
          </article>)}
          {items.length === 0 && <p className="px-4 py-6 text-body-sm text-text-grey">No committed item lines are available.</p>}
        </div>
      </section>

      <section className="mt-5 rounded-xl border border-outline-variant/30 bg-surface-white p-4">
        <h2 className="font-heading text-title-md font-bold">Approval history</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <Metric label="Picking approval" value={stageName(pickingReview?.status)} />
          <Metric label="Dispatch approval" value={stageName(dispatchReview?.status)} />
        </dl>
        {(pickingReview?.status === "pending" || dispatchReview?.status === "pending") && <p className="mt-3 font-body text-body-sm text-text-grey">Supervisor decisions and any rejection reasons are retained in the Approval Queue request history.</p>}
      </section>
    </PageContainer>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="font-label text-label-xs font-semibold uppercase tracking-wide text-text-grey">{label}</p><p className="mt-0.5 break-words font-body text-body-sm font-semibold text-on-surface">{value}</p></div>;
}
