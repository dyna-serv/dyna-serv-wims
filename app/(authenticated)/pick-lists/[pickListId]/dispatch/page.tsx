import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { ArrowLeft } from "@/components/ui/icons";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPickListItems, getPalletPickBoard } from "@/lib/db/queries/withdrawals";
import { dispatchPickList, releaseExpiryBlockedPickList } from "@/lib/actions/withdrawals";
import { resumePickList } from "@/lib/actions/pick-list-lifecycle";
import { evaluateExpiry, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { ExpiryAcknowledgementFields } from "@/components/inventory/ExpiryAcknowledgementFields";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";
import { currentApprovedPickListReview, latestPickListReview } from "@/lib/approval/pick-list-review-state";
import { DispatchWorkflow } from "./_components/DispatchWorkflow";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { userProfiles } from "@/lib/db/schema/rbac";
import { inventoryCommitments } from "@/lib/db/schema/commitments";

export default async function DispatchConfirmationPage({ params, searchParams }: { params: Promise<{ pickListId: string }>; searchParams: Promise<{ result?: string; reason?: string }> }) {
  const { pickListId } = await params;
  const { result: actionResult, reason: actionReason } = await searchParams;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") notFound();
  const pickList = await getPickList(db, pickListId);
  if (!pickList) notFound();
  if (pickList.status === "allocated") redirect(`/pick-lists/${pickListId}/pick`);
  if (pickList.status === "for_picking" || pickList.status === "pending_dispatch_approval") redirect(`/pick-lists/${pickListId}/pick/pallets`);
  if (pickList.status !== "for_dispatch" && pickList.status !== "dispatched" && pickList.status !== "cancelled") redirect(`/pick-lists/${pickListId}/pick/pallets`);

  const [items, board, commitment] = await Promise.all([
    getPickListItems(db, pickListId),
    getPalletPickBoard(db, pickListId),
    db.select({ status: inventoryCommitments.status, expiresAt: inventoryCommitments.expiresAt })
      .from(inventoryCommitments)
      .where(eq(inventoryCommitments.pickListId, pickListId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  // Dispatch is the completion step. When physical source allocations still
  // need confirmation, take the operator straight back to the scan surface
  // instead of presenting a dead-end blocked panel.
  if (pickList.status === "for_dispatch") {
    const scanReadiness = evaluatePalletPickReadiness(
      board.map((row) => ({ pickListItemId: row.pickListItemId, itemCode: row.customerItemCode, itemName: row.itemName, palletId: row.palletId, status: row.status, reservedCartons: row.allocatedCartons, pickedCartons: row.pickedCartons, releasedCartons: row.releasedCartons, reservedUnits: row.allocatedUnits, pickedUnits: row.pickedUnits })),
      items.map((line) => ({ id: line.id, itemCode: line.customerItemCode ?? line.itemId, qty: line.qty })),
    );
    if (!scanReadiness.ready) redirect(`/pick-lists/${pickListId}/pick/pallets`);
  }

  async function handleResume() {
    "use server";
    const resumed = await resumePickList(await createPageResolver(), pickListId);
    if (!resumed.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(resumed.code)}`);
    redirect(`/pick-lists/${pickListId}/dispatch?result=resumed`);
  }

  async function handleDispatch(formData: FormData) {
    "use server";
    const submittedAllocationIds = formData.getAll("confirmedAllocationIds").map(String);
    if (submittedAllocationIds.length === 0 || new Set(submittedAllocationIds).size !== submittedAllocationIds.length) {
      redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=physical_check_incomplete`);
    }
    const lines = await getPickListItems(db, pickListId);
    const dispatched = await dispatchPickList(await createPageResolver(), pickListId, lines.map((line) => line.id), undefined, {
      acknowledged: formData.get("expiryAcknowledged") === "yes",
      reason: String(formData.get("expiryReason") ?? ""),
      reviewKey: String(formData.get("expiryReviewKey") ?? ""),
    }, { allocationIds: submittedAllocationIds });
    if (dispatched.ok || dispatched.errors[0] === "already_dispatched") {
      revalidatePath("/outgoing");
      revalidatePath("/pick-lists");
      revalidatePath(`/pick-lists/${pickListId}/dispatch`);
      redirect("/outgoing?tab=ledger&dispatch=confirmed");
    }
    redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(dispatched.errors[0] ?? "dispatch_failed")}`);
  }

  async function handleExpiryRelease(formData: FormData) {
    "use server";
    const released = await releaseExpiryBlockedPickList(await createPageResolver(), pickListId, String(formData.get("reason") ?? ""), formData.get("physicallyReturned") === "yes");
    if (!released.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(released.errors[0] ?? "release_failed")}`);
    revalidatePath("/outgoing");
    revalidatePath("/inventory");
    revalidatePath("/pick-lists");
    redirect(`/pick-lists/${pickListId}/dispatch?result=released`);
  }

  if (pickList.pausedAt) return <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-4xl bg-surface-light-grey/30 px-4 py-5 text-on-surface sm:px-6">
    <Link href={`/pick-lists/${pickListId}/pick/pallets`} className="inline-flex min-h-10 items-center gap-2 font-label text-label-sm font-semibold text-brand-navy"><ArrowLeft size={17} aria-hidden="true" />Picking</Link>
    <section className="mt-3 rounded-xl border border-status-pending/40 bg-surface-white p-4"><h1 className="font-heading text-title-lg font-bold">Pick List paused</h1><p className="mt-1 font-body text-body-sm text-text-grey">Reservations remain held. Resume the list to continue.</p>{pickList.pauseReason && <p className="mt-2 font-body text-body-sm"><strong>Reason:</strong> {pickList.pauseReason}</p>}<form action={handleResume} className="mt-3"><button className="min-h-11 rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white">Resume Pick List</button></form></section>
  </main>;

  const [secondReview, latestSecondReview] = await Promise.all([
    currentApprovedPickListReview(db, pickListId, "pick_list_dispatch_review"),
    latestPickListReview(db, pickListId, "pick_list_dispatch_review"),
  ]);
  const expiryBlockedLines = items.filter((line) => !evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).eligible);
  const expiryReviewLines = items.filter((line) => evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).requiresAcknowledgement)
    .map((line) => ({ itemId: line.itemId, lotId: line.lotId, lotNumber: line.lotNumber, locationId: line.locationId, qty: line.qty, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy!, expiryPolicyVersion: line.expiryPolicyVersion! })) satisfies ExpiryReviewLine[];
  const expiryBlocked = expiryBlockedLines.length > 0;
  const reservationExpired = commitment?.status === "expired";
  const reservationActive = commitment?.status === "active";
  const isDispatched = pickList.status === "dispatched";
  const isCancelled = pickList.status === "cancelled";
  const [dispatchRecord] = isDispatched
    ? await db
        .select({
          operator: userProfiles.displayName,
          reference: inventoryTransactions.arReferenceNo,
          createdAt: inventoryTransactions.createdAt,
        })
        .from(inventoryTransactions)
        .leftJoin(userProfiles, eq(userProfiles.id, inventoryTransactions.performedByUserId))
        .where(and(eq(inventoryTransactions.pickListId, pickListId), eq(inventoryTransactions.movementType, "pick")))
        .orderBy(desc(inventoryTransactions.createdAt))
        .limit(1)
    : [null];
  const actionMessage: Record<string, string> = {
    pallet_pick_incomplete: "Some reserved source cartons are not confirmed. Return to Picking and scan the listed source pallet.",
    pallet_demand_mismatch: "Confirmed picks do not equal the committed item demand. Return to Picking and review the affected allocations.",
    source_discrepancy_unresolved: "A source-pallet exception still needs its approved recovery before dispatch.",
    commitment_expired: "This reservation has expired. Review the queue and create a replacement Pick List.",
    network_restricted: "Connect to the approved warehouse network, then retry.",
    concurrent_modification: "The stock changed during confirmation. Refresh the page and review the latest Pick List state.",
    expiry_acknowledgement_required: "Review the expiry acknowledgement and submit again.",
    dispatch_approval_required: "Supervisor approval of this exact pick summary is required before dispatch.",
    physical_check_incomplete: "Confirm every displayed item, lot, and source-pallet line before dispatch.",
    dispatch_stock_conflict: "Dispatch was not confirmed because remaining stock cannot cover the other active Pick List reservations. No stock was deducted. Refresh and ask a Supervisor to review the affected reservations.",
    dispatch_schema_error: "Dispatch was not confirmed because a database update is needed. No stock was deducted. Ask an administrator to update the database, then refresh.",
    dispatch_database_error: "Dispatch was not confirmed because the database could not complete the posting. No stock was deducted. Refresh and retry; contact an administrator if it continues.",
  };
  const sourceAllocations = board.map((row) => ({
    allocationId: row.allocationId,
    customerItemCode: row.customerItemCode,
    internalItemCode: row.internalItemCode,
    itemName: row.itemName,
    categoryName: row.categoryName,
    lotNumber: row.lotNumber,
    locationLabel: row.locationLabel,
    palletId: row.palletId,
    allocatedCartons: row.allocatedCartons,
    allocatedUnits: row.allocatedUnits,
    pickedCartons: row.pickedCartons,
    pickedUnits: row.pickedUnits,
    releasedCartons: row.releasedCartons,
    spq: row.spq,
    sourceOriginalCartons: row.sourceOriginalCartons,
    sourceRemainingCartons: row.sourceRemainingCartons,
    status: row.status,
  }));
  const approvalMessage = latestSecondReview?.status === "pending"
    ? "The confirmed pick summary is waiting for supervisor review."
    : latestSecondReview?.status === "rejected"
      ? "Supervisor review was rejected. Return to Picking, review the decision remarks, and correct the referenced issue."
      : "Supervisor approval of the confirmed pick summary is required before dispatch.";

  return <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-[960px] bg-slate-50 px-4 pb-8 pt-4 text-slate-950 sm:px-5">
    <PageBreadcrumb backHref="/outgoing?tab=logistics" backLabel="Dispatch Queue" currentLabel={pickList.pickListNumber} className="mb-4" />
    {actionResult === "error" && actionReason !== "commitment_expired" && <p role="alert" className="mb-3 rounded-xl border border-status-held/40 bg-status-held/5 p-3 font-body text-body-sm">{actionMessage[actionReason ?? ""] ?? "Dispatch was not confirmed. Refresh to review the current Pick List status."}</p>}
    {actionResult === "resumed" && <p role="status" className="mb-3 rounded-xl border border-status-available/40 bg-status-available/5 p-3 font-body text-body-sm">Pick List resumed. Source allocations were rechecked.</p>}
    {actionResult === "released" && <p role="status" className="mb-3 rounded-xl border border-status-available/40 bg-status-available/5 p-3 font-body text-body-sm">Reservations released. Review the original demand and create a replacement Pick List.</p>}
    {isCancelled ? <section role="status" className="rounded-xl border border-outline-variant bg-white p-4"><h2 className="font-heading text-title-md font-bold">Pick List is no longer active</h2><Link href="/outgoing?tab=logistics" className="mt-3 inline-flex min-h-14 items-center rounded-xl border border-outline-variant px-5 font-label text-body-md font-semibold">Return to Picking Queue</Link></section> : <>
      {expiryBlocked && !isDispatched && <section role="alert" className="mb-3 rounded-xl border border-status-held/40 bg-surface-white p-3"><h2 className="font-label text-label-md font-bold">Stock cannot be released</h2><p className="mt-1 font-body text-body-sm text-text-grey">A lot is blocked by its current expiry or availability policy. Dispatch remains unavailable.</p><form action={handleExpiryRelease} className="mt-3 space-y-2"><label className="flex min-h-10 items-start gap-2 font-body text-body-sm"><input type="checkbox" name="physicallyReturned" value="yes" required className="mt-1 h-4 w-4" />I have accounted for and returned physically picked cartons.</label><label className="block font-label text-label-sm font-semibold">Reason<textarea name="reason" required maxLength={1000} className="mt-1 min-h-16 w-full rounded-lg border border-outline-variant p-2 font-body text-body-sm" /></label><button className="min-h-10 rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold">Release reservations and review replacement stock</button></form></section>}
      <DispatchWorkflow
        pickListId={pickListId}
        pickListNumber={pickList.pickListNumber}
        customerName={pickList.customerPartyName ?? pickList.endCustomerPartyName ?? "Customer unavailable"}
        inventoryModel={pickList.flowType === "vmi" ? "VMI" : pickList.flowType === "trading" ? "Trading" : "Supplies"}
        allocations={sourceAllocations}
        expiryFields={<ExpiryAcknowledgementFields lines={expiryReviewLines} />}
        dispatchApproved={Boolean(secondReview) && !expiryBlocked && reservationActive}
        reservationActive={reservationActive}
        reservationExpired={reservationExpired}
        approvalMessage={reservationExpired
          ? "This reservation has expired. Dispatch is blocked. Review the queue and create a replacement Pick List."
          : !reservationActive
            ? "This reservation is no longer active. Dispatch is blocked; review the queue for the next step."
            : approvalMessage}
        operatorLabel={dispatchRecord?.operator ?? "Warehouse staff"}
        dispatchReference={dispatchRecord?.reference ?? null}
        dispatchDate={dispatchRecord?.createdAt ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(dispatchRecord.createdAt) : null}
        success={isDispatched}
        dispatchAction={handleDispatch}
      />
    </>}
  </main>;
}
