import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, FileText, ShieldCheck } from "@/components/ui/icons";
import { PageContainer } from "@/components/ui/Page";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { parties } from "@/lib/db/schema/parties";
import { getPickList, getPickListItems } from "@/lib/db/queries/withdrawals";
import { deletePickList } from "../../_actions";
import { pausePickList, resumePickList } from "@/lib/actions/pick-list-lifecycle";
import { latestPickListReview } from "@/lib/approval/pick-list-review-state";
import { requestPickListInitialReview } from "@/lib/actions/pick-list-approvals";

type PageProps = {
  params: Promise<{ pickListId: string }>;
  searchParams: Promise<{ result?: string; error?: string }>;
};

/**
 * Pre-dispatch review for an allocated pick list.
 *
 * Allocated work belongs to To Pick. Approval is the only transition into
 * the picked state, which is what makes the list appear in Dispatch.
 */
export default async function PickListApprovalPage({ params, searchParams }: PageProps) {
  const { pickListId } = await params;
  const { result, error } = await searchParams;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") notFound();

  const pickList = await getPickList(db, pickListId);
  if (!pickList) notFound();
  if (pickList.status === "picked") redirect(`/pick-lists/${pickListId}/pick/pallets`);
  if (pickList.status === "dispatched") redirect("/outgoing");
  if (pickList.status !== "allocated") notFound();

  const [items, partyRows, initialReview] = await Promise.all([
    getPickListItems(db, pickListId),
    db
      .select({ name: parties.name })
      .from(parties)
      .where(eq(parties.id, pickList.endCustomerPartyId))
      .limit(1),
    latestPickListReview(db, pickListId, "pick_list_initial_review"),
  ]);
  const canReviewPickList = (await requirePermission(resolver, "pick_list.approve")).kind === "authorized";
  const partyName = partyRows[0]?.name ?? "Unknown recipient";
  const totalBoxes = items.reduce((sum, item) => sum + item.numberOfBoxes, 0);
  const totalUnits = items.reduce((sum, item) => sum + item.qty, 0);

  async function handlePause(formData: FormData) {
    "use server";
    const result = await pausePickList(await createPageResolver(), pickListId, String(formData.get("reason") ?? ""));
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick?result=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick?result=paused`);
  }

  async function handleResume() {
    "use server";
    const result = await resumePickList(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick?result=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick?result=resumed`);
  }

  async function handleRequestInitialReview() {
    "use server";
    const result = await requestPickListInitialReview(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick?error=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick?result=${encodeURIComponent(result.state)}`);
  }

  return (
    <PageContainer surface="floor" className="min-w-0 text-on-surface">
      <header className="mt-2 flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant/30 pb-5">
        <div>
          <p className="font-label text-body-md font-bold text-on-surface">To Pick Queue</p>
          <h1 className="mt-1 font-heading text-headline-lg font-bold tracking-tight text-heading">Review Pick List</h1>
          <p className="mt-1 font-mono text-mono-md text-text-grey">{pickList.pickListNumber}</p>
        </div>
        <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
          <Link href="/pick-lists" aria-label="Back to Pick Lists" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
            <ArrowLeft size={18} aria-hidden="true" />
            Back to Pick Lists
          </Link>
          <Link href={`/pick-lists/${pickListId}/print`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary motion-safe:active:scale-[0.97]">
            <FileText size={16} aria-hidden="true" />
            Review PDF <span className="sr-only">(opens in a new tab)</span>
          </Link>
          <Link href="/inventory?tab=pick-lists" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-brand-navy/25 bg-brand-navy/5 px-4 font-label text-body-md font-bold text-brand-navy hover:bg-brand-navy/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
            Create replacement draft
          </Link>
        </div>
      </header>

      {result && result !== "updated" && <p role={result === "paused" || result === "resumed" ? "status" : "alert"} className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-light-grey/50 p-3 font-body text-body-md">{result === "paused" ? "Pick list paused. Reservations remain held. Resume to continue; cancellation requires a supervisor recount and reconciliation." : result === "resumed" ? "Pick list resumed. Review the committed lines before continuing." : result === "cancellation_reconciliation_required" ? "This pick list cannot be cancelled yet. Its reservations remain active until the required physical recount and supervisor reconciliation are completed." : `The pick list could not continue (${result}). Review the current status or ask a supervisor.`}</p>}

      {pickList.pausedAt ? <section role="status" className="mt-5 rounded-2xl border border-status-pending/40 bg-status-pending/10 p-5"><h2 className="font-heading text-headline-sm font-bold">Pick list paused</h2><p className="mt-2 font-body text-body-md">Reservations remain held while work is paused. Cancellation requires a supervisor recount and reconciliation.</p><p className="mt-2 font-body text-body-md"><strong>Reason:</strong> {pickList.pauseReason || "No reason recorded"}</p><form action={handleResume} className="mt-4"><button className="min-h-14 w-full rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Resume pick list</button></form></section>
        : <form action={handlePause} className="mt-5 rounded-xl border border-outline-variant/50 bg-surface-white p-4"><label className="block font-label text-label-sm font-semibold">Pause reason<textarea name="reason" required maxLength={1000} className="mt-2 min-h-20 w-full rounded-xl border border-outline-variant bg-surface-white p-3 font-body text-body-md focus-visible:outline-2 focus-visible:outline-brand-navy" /></label><button className="mt-3 min-h-12 w-full rounded-xl border border-outline-variant px-4 font-label text-body-md font-semibold focus-visible:outline-2 focus-visible:outline-brand-navy">Pause pick list</button></form>}

      {result === "edit_blocked" && (
        <div role="status" className="mt-5 rounded-xl border border-border bg-surface px-4 py-3 font-body text-body-md text-on-surface">
          Committed pick lists are read-only. Create a replacement draft to recalculate the allocation safely.
        </div>
      )}
      {error && <p role="alert" className="mt-4 rounded-xl border border-rose-700 bg-rose-50 p-4 font-body text-body-md font-semibold text-rose-950">{error === "physical_pick_requires_supervisor_disposition"
        ? "This pick list cannot be cancelled yet. A supervisor must complete the physical recount and reconciliation before reservations can be released."
        : "The pick list action could not be completed. Review the current status and contact a supervisor if this continues."}</p>}

      <section className="mt-6 rounded-2xl border border-status-pending/40 bg-status-pending/10 p-5 shadow-elevation-1" aria-labelledby="approval-heading">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-7 w-7 shrink-0 text-brand-navy" aria-hidden="true" />
          <div>
            <h2 id="approval-heading" className="font-heading text-headline-md font-bold text-on-surface">Pick List Approval Gate</h2>
            <p className="mt-2 max-w-3xl font-body text-body-md text-on-surface">
              Approving this list starts the physical pick checklist. Its committed FIFO/FEFO source allocations and reservations stay in place while picking begins.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-1 rounded-xl border border-outline-variant/30 bg-surface-white px-4 py-3 text-body-md text-on-surface">
          <p className="wrap-break-word font-semibold">Recipient · {partyName}</p>
          <p>{items.length} committed lines · {totalBoxes} boxes · {totalUnits} units</p>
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
                <h4 className="wrap-break-word font-mono text-body-lg font-bold">
                  {index + 1}. {item.customerItemCode || "Customer part number not recorded"}
                </h4>
                <p className="mt-1 wrap-break-word">
                  Internal item code · <span className="font-mono font-semibold">{item.itemCode}</span>
                </p>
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

        {!pickList.pausedAt && <div className="mt-5 border-t border-status-pending/30 pt-4">
          <form action={deletePickList}>
            <input type="hidden" name="pickListId" value={pickListId} />
            <button type="submit" className="inline-flex min-h-14 w-full items-center justify-center rounded-xl border border-error bg-surface-white px-4 font-label text-body-md font-bold text-error focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary motion-safe:active:scale-[0.97]">Delete Pick List</button>
          </form>
        </div>}
      </section>
      {items.length > 0 && <section aria-label="First approval checkpoint" className="mt-4 rounded-xl border border-outline-variant/40 bg-surface-white p-3">
        <h2 className="font-heading text-title-md font-bold">1. Supervisor approval before picking</h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">{initialReview?.status === "approved" ? "Approved. Warehouse picking is now available." : initialReview?.status === "rejected" ? "Returned for correction. Existing records and review history are retained; create a corrected replacement Pick List." : initialReview?.status === "pending" && initialReview.expiryAt > new Date() ? "Waiting for a supervisor to review this committed demand and its source allocations." : initialReview?.status === "pending" ? "This review request expired. Submit a fresh request for supervisor review." : "A current supervisor review request is not available. Submit one to begin the approval checkpoint."}</p>
        {initialReview?.status === "pending" && canReviewPickList && <Link href={`/approvals/${initialReview.id}`} className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Review request</Link>}
        {initialReview?.status === "rejected" && <Link href="/inventory?tab=pick-lists" className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 font-label text-label-sm font-semibold text-brand-navy">Create corrected Pick List</Link>}
        {(!initialReview || (initialReview.status === "pending" && initialReview.expiryAt <= new Date())) && <form action={handleRequestInitialReview} className="mt-2"><button type="submit" className="min-h-11 rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Request supervisor approval</button></form>}
      </section>}
    </PageContainer>
  );
}
