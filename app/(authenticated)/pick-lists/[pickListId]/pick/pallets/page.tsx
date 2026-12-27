import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Package } from "@/components/ui/icons";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPalletPickBoard } from "@/lib/db/queries/withdrawals";
import { recordCanonicalPalletPick, resetRejectedPickForCorrection } from "@/lib/actions/canonical-pallet-pick-dispatch";
import { resumePickList } from "@/lib/actions/pick-list-lifecycle";
import { PalletPickPanel, type PalletPickObservation } from "../_components/PalletPickPanel";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";
import { normalisePalletId } from "@/lib/receiving/loop-rules";
import { requestPickListDispatchReview, requestPickListInitialReview } from "@/lib/actions/pick-list-approvals";
import { currentApprovedPickListReview, latestPickListReview } from "@/lib/approval/pick-list-review-state";

function correctionErrorMessage(code: string) {
  const messages: Record<string, string> = {
    forbidden: "You do not have permission to correct this Pick List. Ask a Supervisor for access.",
    network_restricted: "Correction is available only from the approved warehouse network.",
    invalid_transition: "This Pick List is no longer waiting for correction. Refresh its current status.",
    pick_list_paused: "This Pick List is paused. Resume it before correcting the picks.",
    rejected_review_required: "A rejected dispatch review is required before this Pick List can be corrected.",
    outbound_manifest_exists: "A dispatch record already exists for this Pick List. Ask a Supervisor to review it before making changes.",
    picked_quantity_mismatch: "The recorded picked cartons do not match their unit quantities. Ask a Supervisor to reconcile the Pick List.",
    source_content_changed: "The source pallet quantities changed, so the picked cartons could not be safely returned. Ask a Supervisor to reconcile the pallet.",
  };
  return messages[code] ?? "Correction could not start. Refresh the Pick List and ask a Supervisor if the problem continues.";
}

export default async function PalletPickPage({ params, searchParams }: { params: Promise<{ pickListId: string }>; searchParams: Promise<{ result?: string; correction?: string }> }) {
  const { pickListId } = await params;
  const { result: lifecycleResult, correction } = await searchParams;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") notFound();
  const list = await getPickList(db, pickListId);
  if (!list) notFound();
  if (list.status === "allocated") redirect(`/pick-lists/${pickListId}/pick`);
  if (list.status === "for_dispatch") redirect(`/pick-lists/${pickListId}/dispatch`);
  if (list.status === "dispatched") redirect("/outgoing");
  if (list.status !== "for_picking" && list.status !== "pending_dispatch_approval" && list.status !== "needs_revision") notFound();
  const board = await getPalletPickBoard(db, pickListId);
  const remainingAtSource = (entry: (typeof board)[number]) => Math.max(0, entry.allocatedCartons - entry.pickedCartons - entry.releasedCartons);
  const unresolved = board.some((entry) => entry.status === "short" && remainingAtSource(entry) > 0);
  const readiness = evaluatePalletPickReadiness(board.map((entry) => ({ pickListItemId: entry.pickListItemId, itemCode: entry.customerItemCode, itemName: entry.itemName, palletId: entry.palletId, status: entry.status, reservedCartons: entry.allocatedCartons, pickedCartons: entry.pickedCartons, releasedCartons: entry.releasedCartons, reservedUnits: entry.allocatedUnits, pickedUnits: entry.pickedUnits })), [...new Map(board.map((entry) => [entry.pickListItemId, { id: entry.pickListItemId, itemCode: entry.customerItemCode, qty: entry.demandQty }])).values()]);
  const allPicked = readiness.ready;
  const [dispatchReview, approvedDispatchReview, initialReview, approvedInitialReview, canReview] = await Promise.all([
    latestPickListReview(db, pickListId, "pick_list_dispatch_review"),
    currentApprovedPickListReview(db, pickListId, "pick_list_dispatch_review"),
    latestPickListReview(db, pickListId, "pick_list_initial_review"),
    currentApprovedPickListReview(db, pickListId, "pick_list_initial_review"),
    requirePermission(resolver, "pick_list.approve"),
  ]);

  async function requestInitialReview() {
    "use server";
    const result = await requestPickListInitialReview(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick/pallets?result=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick/pallets?result=${encodeURIComponent(result.state)}`);
  }

  async function requestDispatchReview() {
    "use server";
    const result = await requestPickListDispatchReview(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick/pallets?result=${encodeURIComponent(result.code)}`);
    redirect("/outgoing?tab=dispatch");
  }

  async function beginCorrection() {
    "use server";
    const result = await resetRejectedPickForCorrection(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick/pallets?result=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick/pallets?correction=active`);
  }

  async function confirmPick(scannedPalletId: string, allocationId: string, actualCartons: number, operationRequestId: string) {
    "use server";
    const resolver = await createPageResolver();
    const permission = await requirePermission(resolver, "pick_list.execute");
    if (permission.kind !== "authorized") return { ok: false as const, code: "forbidden", message: "You cannot record picks for this list.", nextAction: "Ask a supervisor for access." };
    const currentBoard = await getPalletPickBoard(db, pickListId);
    const allocation = currentBoard.find((entry) => entry.allocationId === allocationId);
    if (!allocation || normalisePalletId(allocation.palletId) !== normalisePalletId(scannedPalletId)) return { ok: false as const, code: "source_pallet_mismatch", message: "The scanned Pallet ID does not match this allocation.", nextAction: "Scan an assigned source pallet and review its item and lot." };
    const remaining = Math.max(0, allocation.allocatedCartons - allocation.pickedCartons - allocation.releasedCartons);
    if (remaining <= 0) return { ok: false as const, code: "already_confirmed", message: "This allocation is already complete.", nextAction: "Scan another source pallet with cartons still assigned." };
    if (!Number.isSafeInteger(actualCartons) || actualCartons < 1 || actualCartons > remaining || actualCartons > allocation.sourceRemainingCartons) return { ok: false as const, code: "quantity_exceeds_allocation", message: "The carton quantity exceeds the remaining approved allocation or available source cartons.", nextAction: "Enter a whole-carton quantity within both displayed limits." };
    const result = await recordCanonicalPalletPick(resolver, { pickListId, allocationId, operationRequestId, actualCartons, outcome: "picked" });
    if (result.ok) return { ok: true as const, pickedCartons: result.pickedCartons, remainingDemand: result.remainingDemand };
    return result;
  }

  async function reportIssue(observation: PalletPickObservation) {
    "use server";
    return recordCanonicalPalletPick(await createPageResolver(), { pickListId, ...observation });
  }

  async function handleResume() {
    "use server";
    const result = await resumePickList(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick/pallets?result=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick/pallets?result=resumed`);
  }

  if (list.pausedAt) return <main data-surface="floor" className="mx-auto flex min-h-screen w-full max-w-4xl flex-col bg-surface-white px-4 py-5 pb-28 text-on-surface sm:px-6">
    <PageBreadcrumb backHref="/outgoing?tab=picking" backLabel="Picking Queue" currentLabel={list.pickListNumber} monoCurrent className="mb-3" />
    {lifecycleResult && lifecycleResult !== "paused" && <p role={lifecycleResult === "resumed" ? "status" : "alert"} className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-light-grey/50 p-3 font-body text-body-md">{lifecycleResult === "resumed" ? "Pick list resumed. Source allocations were rechecked before work continued." : `The pick list could not continue (${lifecycleResult}). Review the current status or ask a supervisor.`}</p>}
    <section role="status" className="mt-5 rounded-2xl border border-status-pending/40 bg-status-pending/10 p-5"><h1 className="font-heading text-headline-lg font-bold">Pick list paused</h1><p className="mt-2 font-body text-body-md">Reservations remain held while work is paused.</p><p className="mt-2 font-body text-body-md"><strong>Reason:</strong> {list.pauseReason || "No reason recorded"}</p><p className="mt-1 font-body text-body-sm text-text-grey">Paused {list.pausedAt.toLocaleString()} · {list.pausedPhase || "pick work"}</p><form action={handleResume} className="mt-5"><button className="min-h-14 w-full rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Resume pick list</button></form></section>
  </main>;

  if (!approvedInitialReview) return <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-3xl bg-surface-light-grey/30 px-4 py-5 text-on-surface sm:px-6">
    <PageBreadcrumb backHref="/outgoing?tab=picking" backLabel="Picking Queue" currentLabel={list.pickListNumber} monoCurrent className="mb-3" />
    <section className="mt-3 rounded-xl border border-outline-variant/50 bg-surface-white p-4"><p className="font-label text-label-xs font-semibold uppercase tracking-wide text-text-grey">Step 1 · Supervisor approval</p><h1 className="mt-1 font-heading text-title-lg font-bold">Picking is waiting for approval</h1><p className="mt-1 font-mono text-body-sm text-text-grey">{list.pickListNumber}</p><p className="mt-2 font-body text-body-sm text-text-grey">Source-pallet scanning stays locked until an authorized supervisor approves the current allocation snapshot.</p>
      {initialReview?.status === "pending" && <div className="mt-3 rounded-lg bg-status-pending/5 p-3 font-body text-body-sm">Waiting for supervisor review.{canReview.kind === "authorized" && <Link href={`/approvals/${initialReview.id}`} className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-brand-navy px-3 font-label text-label-sm font-bold text-white">Review request</Link>}</div>}
      {initialReview?.status === "rejected" && <p className="mt-3 rounded-lg bg-status-held/5 p-3 font-body text-body-sm">The review was rejected. Read its remarks, correct the allocation, and submit a new review. The prior decision remains in history.</p>}
      {(!initialReview || initialReview.status === "rejected") && <form action={requestInitialReview} className="mt-3"><button type="submit" className="min-h-11 w-full rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Request supervisor approval</button></form>}
    </section>
  </main>;

  if (list.status === "needs_revision" && correction !== "active") return <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-3xl bg-surface-light-grey/30 px-4 py-5 text-on-surface sm:px-6">
    <PageBreadcrumb backHref="/pick-lists" backLabel="Pick Lists" currentLabel={list.pickListNumber} monoCurrent className="mb-3" />
    {lifecycleResult && <p role="alert" className="mt-3 rounded-xl border border-status-held/30 bg-status-held/10 p-3 font-body text-body-sm">{correctionErrorMessage(lifecycleResult)}</p>}
    <section className="mt-3 rounded-xl border border-status-pending/40 bg-surface-white p-4">
      <p className="font-label text-label-xs font-semibold uppercase tracking-wide text-status-pending">Needs Revision</p>
      <h1 className="mt-1 font-heading text-title-lg font-bold">Correct picking for {list.pickListNumber}</h1>
      <p className="mt-2 font-body text-body-sm text-text-grey">The Supervisor rejected dispatch approval. Start correction to return the previously picked cartons to their source pallet records, then scan and confirm the corrected quantities. The Pick List number and approval history stay unchanged.</p>
      <form action={beginCorrection} className="mt-4"><button type="submit" className="min-h-11 w-full rounded-lg bg-brand-navy px-4 font-label text-body-sm font-bold text-white">Start correction</button></form>
    </section>
  </main>;

  return <main data-surface="floor" className="mx-auto flex min-h-screen w-full max-w-[960px] flex-col bg-slate-50 px-4 py-4 pb-24 text-on-surface sm:px-5">
    <PageBreadcrumb backHref="/outgoing?tab=picking" backLabel="Picking Queue" currentLabel={list.pickListNumber} monoCurrent className="mb-3" />
    {lifecycleResult && <p role={lifecycleResult === "paused" || lifecycleResult === "resumed" ? "status" : "alert"} className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-light-grey/50 p-3 font-body text-body-md">{lifecycleResult === "paused" ? "Pick list paused. Reservations remain held. Resume the list to continue; cancellation requires a supervisor recount and reconciliation." : lifecycleResult === "resumed" ? "Pick list resumed. Source allocations were rechecked before work continued." : `The pick list could not continue (${lifecycleResult}). Review the current status or ask a supervisor.`}</p>}
    {unresolved && <section role="alert" className="mt-3 rounded-xl border border-status-held/40 bg-status-held/10 p-3"><h2 className="font-label text-body-sm font-bold">Picking exception needs resolution</h2><p className="mt-1 font-body text-body-sm">The observed quantity or condition did not match a source allocation. Dispatch remains blocked. A supervisor must approve another eligible pallet or record an authorized disposition.</p></section>}
    <section className="mt-2"><PalletPickPanel pickListNumber={list.pickListNumber} allocations={board} allPicked={allPicked} onConfirmPick={confirmPick} onReportIssue={reportIssue} /></section>
    {allPicked && <section className="sticky bottom-0 mt-2 rounded-xl border border-status-available/40 bg-surface-white p-2.5 shadow-elevation-1"><p className="font-label text-label-sm font-bold">2. Supervisor approval before dispatch</p>{approvedDispatchReview ? <><p className="mt-1 font-body text-body-xs text-text-grey">Confirmed picks are approved for dispatch.</p><Link href="/outgoing?tab=dispatch" className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-navy px-4 font-label text-body-sm font-bold text-surface-white"><Package size={16} aria-hidden="true" />Open Dispatch Queue</Link></> : dispatchReview?.status === "pending" ? <><p className="mt-1 font-body text-body-xs text-text-grey">Waiting for Supervisor approval. This Pick List is visible in Dispatch Queue and will become dispatchable after approval.</p>{canReview.kind === "authorized" && <Link href={`/approvals/${dispatchReview.id}`} className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Review dispatch request</Link>}</> : <><p className="mt-1 font-body text-body-xs text-text-grey">{list.status === "needs_revision" ? "Corrected picks are complete. Submit them for Supervisor approval again." : "All reserved cartons are confirmed. Submit this exact pick summary for Supervisor approval before dispatch."}</p><form action={requestDispatchReview} className="mt-2"><button type="submit" className="min-h-11 w-full rounded-lg bg-brand-navy px-4 font-label text-body-sm font-bold text-surface-white">{list.status === "needs_revision" ? "Resubmit for Approval" : "Complete Picking"}</button></form></>}</section>}
  </main>;
}
