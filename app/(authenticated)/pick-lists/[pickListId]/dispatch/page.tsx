import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { AlertTriangle, ArrowLeft, CheckCircle2, MapPin, Truck } from "@/components/ui/icons";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPickListItems, getPalletPickBoard } from "@/lib/db/queries/withdrawals";
import { dispatchPickList, releaseExpiryBlockedPickList } from "@/lib/actions/withdrawals";
import { pausePickList, resumePickList } from "@/lib/actions/pick-list-lifecycle";
import { evaluateExpiry, expiryReviewKey, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { ExpiryAcknowledgementFields } from "@/components/inventory/ExpiryAcknowledgementFields";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";
import { OnlineOnlySubmitButton } from "@/components/floor/OnlineOnlySubmitButton";
import { currentApprovedPickListReview, latestPickListReview } from "@/lib/approval/pick-list-review-state";

export default async function DispatchConfirmationPage({ params, searchParams }: { params: Promise<{ pickListId: string }>; searchParams: Promise<{ result?: string; reason?: string }> }) {
  const { pickListId } = await params;
  const { result: actionResult, reason: actionReason } = await searchParams;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") notFound();
  const pickList = await getPickList(db, pickListId);
  if (!pickList) notFound();
  if (pickList.status === "allocated") redirect(`/pick-lists/${pickListId}/pick`);
  if (pickList.status !== "picked" && pickList.status !== "dispatched" && pickList.status !== "cancelled") redirect(`/pick-lists/${pickListId}/pick/pallets`);

  async function handlePause(formData: FormData) {
    "use server";
    const paused = await pausePickList(await createPageResolver(), pickListId, String(formData.get("reason") ?? ""));
    if (!paused.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(paused.code)}`);
    redirect(`/pick-lists/${pickListId}/dispatch?result=paused`);
  }

  async function handleResume() {
    "use server";
    const resumed = await resumePickList(await createPageResolver(), pickListId);
    if (!resumed.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(resumed.code)}`);
    redirect(`/pick-lists/${pickListId}/dispatch?result=resumed`);
  }

  async function handleDispatch(formData: FormData) {
    "use server";
    const lines = await getPickListItems(db, pickListId);
    const dispatched = await dispatchPickList(await createPageResolver(), pickListId, lines.map((line) => line.id), undefined, {
      acknowledged: formData.get("expiryAcknowledged") === "yes",
      reason: String(formData.get("expiryReason") ?? ""),
      reviewKey: String(formData.get("expiryReviewKey") ?? ""),
    });
    if (dispatched.ok || dispatched.errors[0] === "already_dispatched") {
      revalidatePath("/outgoing");
      revalidatePath(`/pick-lists/${pickListId}/dispatch`);
      redirect("/outgoing");
    }
    redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(dispatched.errors[0] ?? "dispatch_failed")}`);
  }

  async function handleExpiryRelease(formData: FormData) {
    "use server";
    const released = await releaseExpiryBlockedPickList(await createPageResolver(), pickListId, String(formData.get("reason") ?? ""), formData.get("physicallyReturned") === "yes");
    if (!released.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(released.errors[0] ?? "release_failed")}`);
    revalidatePath("/outgoing");
    revalidatePath("/inventory");
    redirect(`/pick-lists/${pickListId}/dispatch?result=released`);
  }

  if (pickList.pausedAt) return <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-4xl bg-surface-light-grey/30 px-4 py-5 text-on-surface sm:px-6">
    <Link href={`/pick-lists/${pickListId}/pick/pallets`} className="inline-flex min-h-10 items-center gap-2 font-label text-label-sm font-semibold text-brand-navy"><ArrowLeft size={17} aria-hidden="true" />Picking</Link>
    <section className="mt-3 rounded-xl border border-status-pending/40 bg-surface-white p-4"><h1 className="font-heading text-title-lg font-bold">Pick List paused</h1><p className="mt-1 font-body text-body-sm text-text-grey">Reservations remain held. Resume the list to continue.</p>{pickList.pauseReason && <p className="mt-2 font-body text-body-sm"><strong>Reason:</strong> {pickList.pauseReason}</p>}<form action={handleResume} className="mt-3"><button className="min-h-11 rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Resume Pick List</button></form></section>
  </main>;

  const [items, board, secondReview, latestSecondReview, pickListReviewPermission] = await Promise.all([
    getPickListItems(db, pickListId), getPalletPickBoard(db, pickListId),
    currentApprovedPickListReview(db, pickListId, "pick_list_dispatch_review"),
    latestPickListReview(db, pickListId, "pick_list_dispatch_review"),
    requirePermission(resolver, "pick_list.approve"),
  ]);
  const readiness = evaluatePalletPickReadiness(board.map((row) => ({ pickListItemId: row.pickListItemId, itemCode: row.customerItemCode, itemName: row.itemName, palletId: row.palletId, status: row.status, reservedCartons: row.allocatedCartons, pickedCartons: row.pickedCartons, releasedCartons: row.releasedCartons, reservedUnits: row.allocatedUnits, pickedUnits: row.pickedUnits })), items.map((line) => ({ id: line.id, itemCode: line.customerItemCode ?? line.itemId, qty: line.qty })));
  const expiryBlockedLines = items.filter((line) => !evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).eligible);
  const expiryReviewLines = items.filter((line) => evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).requiresAcknowledgement)
    .map((line) => ({ itemId: line.itemId, lotId: line.lotId, lotNumber: line.lotNumber, locationId: line.locationId, qty: line.qty, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy!, expiryPolicyVersion: line.expiryPolicyVersion! })) satisfies ExpiryReviewLine[];
  const expiryBlocked = expiryBlockedLines.length > 0;
  const isDispatched = pickList.status === "dispatched";
  const isCancelled = pickList.status === "cancelled";
  const actionMessage: Record<string, string> = {
    pallet_pick_incomplete: "Some reserved source cartons are not confirmed. Return to Picking and scan the listed source pallet.",
    pallet_demand_mismatch: "Confirmed picks do not equal the committed item demand. Return to Picking and review the affected allocations.",
    source_discrepancy_unresolved: "A source-pallet exception still needs its approved recovery before dispatch.",
    commitment_expired: "This reservation has expired. Review the queue and create a replacement Pick List.",
    network_restricted: "Connect to the approved warehouse network, then retry.",
    concurrent_modification: "The stock changed during confirmation. Refresh the page and review the latest Pick List state.",
    expiry_acknowledgement_required: "Review the expiry acknowledgement and submit again.",
    dispatch_approval_required: "Supervisor approval of this exact pick summary is required before dispatch.",
  };
  const blockers = readiness.incomplete;
  const mismatchDetails = readiness.mismatchedLines.map((line) => ({ ...line, picked: board.filter((row) => row.pickListItemId === line.id).reduce((sum, row) => sum + Number(row.pickedUnits), 0) }));
  const totalCartons = board.reduce((sum, row) => sum + row.pickedCartons, 0);
  const totalUnits = board.reduce((sum, row) => sum + row.pickedUnits, 0);
  const summaryRows = [...new Map(board.map((row) => {
    const key = `${row.pickListItemId}:${row.lotId}:${row.locationId}:${row.palletId}`;
    return [key, row];
  })).values()];

  return <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-4xl bg-surface-light-grey/30 px-4 py-5 pb-8 text-on-surface sm:px-6">
    <Link href={`/pick-lists/${pickListId}/pick/pallets`} className="inline-flex min-h-10 items-center gap-2 font-label text-label-sm font-semibold text-brand-navy"><ArrowLeft size={17} aria-hidden="true" />Picking</Link>
    <header className="mt-2 flex flex-wrap items-end justify-between gap-2"><div><p className="font-label text-label-xs font-semibold uppercase tracking-wide text-text-grey">Step 2 of 2 · Dispatch</p><h1 className="font-heading text-title-lg font-bold">Review and dispatch</h1><p className="font-mono text-body-sm text-text-grey">{pickList.pickListNumber}</p></div><p className="font-label text-label-sm font-semibold text-text-grey">{isDispatched ? "Dispatch completed" : readiness.ready ? "All picks verified" : "Picking needs attention"}</p></header>
    <nav aria-label="Pick List workflow" className="mt-3 grid grid-cols-2 gap-2"><div className="rounded-lg border border-status-available/40 bg-status-available/5 p-2 font-label text-label-sm font-semibold"><CheckCircle2 size={16} className="mr-1 inline" aria-hidden="true" />1. Picking</div><div aria-current="step" className="rounded-lg border border-brand-navy/40 bg-surface-white p-2 font-label text-label-sm font-semibold">2. Dispatch</div></nav>

    {actionResult === "error" && <p role="alert" className="mt-3 rounded-lg border border-status-held/40 bg-status-held/5 p-3 font-body text-body-sm">{actionMessage[actionReason ?? ""] ?? "Dispatch was not confirmed. Refresh to review the current Pick List status."}</p>}
    {actionResult === "paused" && <p role="status" className="mt-3 rounded-lg border border-status-available/40 bg-status-available/5 p-3 font-body text-body-sm">Pick List paused. Reservations remain held.</p>}
    {actionResult === "resumed" && <p role="status" className="mt-3 rounded-lg border border-status-available/40 bg-status-available/5 p-3 font-body text-body-sm">Pick List resumed. Source allocations were rechecked.</p>}
    {actionResult === "released" && <p role="status" className="mt-3 rounded-lg border border-status-available/40 bg-status-available/5 p-3 font-body text-body-sm">Reservations released. Review the original demand and create a replacement Pick List.</p>}

    {isDispatched ? <section role="status" className="mt-3 rounded-xl border border-status-available/40 bg-surface-white p-4"><h2 className="font-heading text-title-md font-bold">Dispatch confirmed</h2><p className="mt-1 font-body text-body-sm text-text-grey">The outgoing inventory transaction was committed.</p><Link href="/outgoing" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Return to Outgoing</Link></section>
      : isCancelled ? <section role="status" className="mt-3 rounded-xl border border-outline-variant bg-surface-white p-4"><h2 className="font-heading text-title-md font-bold">Pick List is no longer active</h2><Link href="/outgoing" className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-4 font-label text-label-sm font-semibold">Return to Outgoing</Link></section>
      : <>
        <details className="mt-3 rounded-lg border border-outline-variant/50 bg-surface-white px-3 py-2"><summary className="min-h-9 cursor-pointer font-label text-label-sm font-semibold">Pause Pick List</summary><form action={handlePause} className="mt-2"><label className="block font-label text-label-sm font-semibold">Reason<textarea name="reason" required maxLength={1000} className="mt-1 min-h-16 w-full rounded-lg border border-outline-variant p-2 font-body text-body-sm" /></label><button className="mt-2 min-h-10 rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold">Pause</button></form></details>

        {!readiness.ready && <section role="alert" className="mt-3 rounded-xl border border-status-held/40 bg-surface-white p-3"><h2 className="font-label text-label-md font-bold">Dispatch is blocked</h2><p className="mt-1 font-body text-body-sm text-text-grey">Confirm or resolve these source allocations before dispatch.</p><ul className="mt-2 grid gap-2 md:grid-cols-2">{blockers.map((row, index) => <li key={`${row.palletId}:${row.itemCode}:${index}`} className="rounded-lg bg-status-held/5 p-2 font-body text-body-sm"><strong>{row.palletId || "Unassigned source pallet"}</strong> · {row.itemCode}<span className="block">{row.remainingCartons} cartons remain unconfirmed</span></li>)}{mismatchDetails.map((line) => <li key={`demand:${line.id}`} className="rounded-lg bg-status-held/5 p-2 font-body text-body-sm"><strong>{line.itemCode}</strong><span className="block">{line.picked.toLocaleString()} of {line.qty.toLocaleString()} units confirmed</span></li>)}</ul><Link href={`/pick-lists/${pickListId}/pick/pallets`} className="mt-3 inline-flex min-h-10 items-center rounded-lg border border-brand-navy px-3 font-label text-label-sm font-semibold text-brand-navy">Return to Picking</Link></section>}

        {expiryBlocked && <section role="alert" className="mt-3 rounded-xl border border-status-held/40 bg-surface-white p-3"><h2 className="font-label text-label-md font-bold">Stock cannot be released</h2><p className="mt-1 font-body text-body-sm text-text-grey">A lot is blocked by its current expiry or availability policy. Dispatch remains unavailable.</p><form action={handleExpiryRelease} className="mt-3 space-y-2"><label className="flex min-h-10 items-start gap-2 font-body text-body-sm"><input type="checkbox" name="physicallyReturned" value="yes" required className="mt-1 h-4 w-4" />I have accounted for and returned physically picked cartons.</label><label className="block font-label text-label-sm font-semibold">Reason<textarea name="reason" required maxLength={1000} className="mt-1 min-h-16 w-full rounded-lg border border-outline-variant p-2 font-body text-body-sm" /></label><button className="min-h-10 rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold">Release reservations and review replacement stock</button></form></section>}

        <section className="mt-3 rounded-xl border border-outline-variant/50 bg-surface-white p-3 shadow-elevation-1 sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-heading text-title-md font-bold">Verified pick summary</h2><p className="font-body text-body-xs text-text-grey">{summaryRows.length} source allocations · {totalCartons} cartons · {totalUnits.toLocaleString()} units</p></div></div><div className="mt-3 grid gap-2 md:grid-cols-2">{summaryRows.map((row) => <article key={`${row.pickListItemId}:${row.lotId}:${row.locationId}:${row.palletId}`} className="rounded-lg border border-outline-variant/40 bg-surface-light-grey/30 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-label text-label-md font-semibold">{row.customerItemCode}</h3><p className="font-body text-body-xs text-text-grey">{row.itemName} · WIMS item code {row.internalItemCode}</p></div><span className="shrink-0 font-mono text-body-sm font-bold">{row.pickedCartons} cartons</span></div><div className="mt-2 grid grid-cols-2 gap-2 font-body text-body-xs"><p>Lot <strong>{row.lotNumber}</strong></p><p className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden="true" />{row.locationLabel}</p><p>Source pallet <strong className="font-mono">{row.palletId}</strong></p><p>{row.pickedUnits.toLocaleString()} units confirmed</p></div></article>)}</div>
          {!secondReview && <div className="mt-3 rounded-lg border border-status-pending/40 bg-status-pending/5 p-3"><h3 className="font-label text-label-sm font-bold">2. Supervisor approval</h3><p className="mt-1 font-body text-body-sm text-text-grey">{latestSecondReview?.status === "pending" ? "The verified pick summary is waiting for supervisor review." : latestSecondReview?.status === "rejected" ? "Supervisor review was rejected. Read the decision remarks and correct the referenced issue before returning." : "Submit the confirmed pick summary from the Picking step for supervisor review."}</p>{latestSecondReview?.status === "pending" && pickListReviewPermission.kind === "authorized" && <Link href={`/approvals/${latestSecondReview.id}`} className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-brand-navy px-3 font-label text-label-sm font-bold text-white">Review request</Link>}{!latestSecondReview && <Link href={`/pick-lists/${pickListId}/pick/pallets`} className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-brand-navy px-3 font-label text-label-sm font-semibold text-brand-navy">Return to Picking</Link>}</div>}
          {secondReview && !expiryBlocked && <form action={handleDispatch} className="mt-3 rounded-lg border border-outline-variant/40 bg-surface-light-grey/20 p-3"><ExpiryAcknowledgementFields lines={expiryReviewLines} /><p className="mb-2 font-body text-body-xs text-text-grey">Supervisor approval is recorded. Confirming dispatch posts the outgoing transaction and releases the reservation once.</p><OnlineOnlySubmitButton type="submit" className="min-h-12 w-full rounded-lg bg-brand-navy px-4 font-label text-body-md font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Confirm Dispatch</OnlineOnlySubmitButton></form>}
        </section>
      </>}
  </main>;
}
