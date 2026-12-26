import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { ArrowLeft } from "@/components/ui/icons";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPickListItems, getPalletPickBoard, getSourcePalletContents } from "@/lib/db/queries/withdrawals";
import { dispatchPickList, releaseExpiryBlockedPickList } from "@/lib/actions/withdrawals";
import { resumePickList } from "@/lib/actions/pick-list-lifecycle";
import { evaluateExpiry, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { ExpiryAcknowledgementFields } from "@/components/inventory/ExpiryAcknowledgementFields";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";
import { currentApprovedPickListReview, latestPickListReview } from "@/lib/approval/pick-list-review-state";
import { DispatchWorkflow } from "./_components/DispatchWorkflow";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { userProfiles } from "@/lib/db/schema/rbac";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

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

  const [items, board] = await Promise.all([
    getPickListItems(db, pickListId),
    getPalletPickBoard(db, pickListId),
  ]);
  const sourceContents = await getSourcePalletContents(db, [...new Set(board.filter((row) => row.pickedCartons > 0).map((row) => row.palletId))]);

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

  async function verifySourcePallet(palletId: string) {
    "use server";
    const actionResolver = await createPageResolver();
    const actionPermission = await requirePermission(actionResolver, "dispatch.execute");
    if (actionPermission.kind !== "authorized") return { ok: false, message: "You cannot verify source pallets for this Pick List.", nextAction: "Ask a supervisor to review dispatch access." };
    const currentPickList = await getPickList(db, pickListId);
    if (!currentPickList || currentPickList.status !== "for_dispatch" || currentPickList.pausedAt) return { ok: false, message: "This Pick List is not approved for dispatch verification.", nextAction: "Return to the Pick List queue and refresh its current approval status." };
    const currentBoard = await getPalletPickBoard(db, pickListId);
    const matched = currentBoard.some((row) => normalisePalletId(row.palletId) === normalisePalletId(palletId) && row.pickedCartons > 0);
    if (!matched) return { ok: false, message: "This Pallet ID is not assigned to the picked allocations in this Pick List.", nextAction: "Scan one of the listed source Pallet IDs." };
    return { ok: true, message: "Source pallet matches this Pick List." };
  }

  async function handleDispatch(formData: FormData) {
    "use server";
    const currentBoard = await getPalletPickBoard(db, pickListId);
    const expectedSourceIds = new Set(currentBoard.filter((row) => row.pickedCartons > 0).map((row) => normalisePalletId(row.palletId)));
    const verifiedSourceIds = new Set(formData.getAll("verifiedSourcePalletIds").map((value) => normalisePalletId(String(value))));
    if (expectedSourceIds.size === 0 || expectedSourceIds.size !== verifiedSourceIds.size || [...expectedSourceIds].some((id) => !verifiedSourceIds.has(id))) {
      redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=source_pallet_verification_incomplete`);
    }
    const lines = await getPickListItems(db, pickListId);
    const dispatched = await dispatchPickList(await createPageResolver(), pickListId, lines.map((line) => line.id), undefined, {
      acknowledged: formData.get("expiryAcknowledged") === "yes",
      reason: String(formData.get("expiryReason") ?? ""),
      reviewKey: String(formData.get("expiryReviewKey") ?? ""),
    });
    if (dispatched.ok || dispatched.errors[0] === "already_dispatched") {
      revalidatePath("/outgoing");
      revalidatePath("/pick-lists");
      revalidatePath(`/pick-lists/${pickListId}/dispatch`);
      redirect(`/pick-lists/${pickListId}/dispatch?result=dispatched`);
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
    source_pallet_verification_incomplete: "Every source pallet with picked cartons must be scanned before dispatch can be confirmed.",
    commitment_expired: "This reservation has expired. Review the queue and create a replacement Pick List.",
    network_restricted: "Connect to the approved warehouse network, then retry.",
    concurrent_modification: "The stock changed during confirmation. Refresh the page and review the latest Pick List state.",
    expiry_acknowledgement_required: "Review the expiry acknowledgement and submit again.",
    dispatch_approval_required: "Supervisor approval of this exact pick summary is required before dispatch.",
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
    {actionResult === "error" && <p role="alert" className="mb-3 rounded-xl border border-status-held/40 bg-status-held/5 p-3 font-body text-body-sm">{actionMessage[actionReason ?? ""] ?? "Dispatch was not confirmed. Refresh to review the current Pick List status."}</p>}
    {actionResult === "resumed" && <p role="status" className="mb-3 rounded-xl border border-status-available/40 bg-status-available/5 p-3 font-body text-body-sm">Pick List resumed. Source allocations were rechecked.</p>}
    {actionResult === "released" && <p role="status" className="mb-3 rounded-xl border border-status-available/40 bg-status-available/5 p-3 font-body text-body-sm">Reservations released. Review the original demand and create a replacement Pick List.</p>}
    {isCancelled ? <section role="status" className="rounded-xl border border-outline-variant bg-white p-4"><h2 className="font-heading text-title-md font-bold">Pick List is no longer active</h2><Link href="/outgoing?tab=logistics" className="mt-3 inline-flex min-h-14 items-center rounded-xl border border-outline-variant px-5 font-label text-body-md font-semibold">Return to Picking Queue</Link></section> : <>
      {expiryBlocked && !isDispatched && <section role="alert" className="mb-3 rounded-xl border border-status-held/40 bg-surface-white p-3"><h2 className="font-label text-label-md font-bold">Stock cannot be released</h2><p className="mt-1 font-body text-body-sm text-text-grey">A lot is blocked by its current expiry or availability policy. Dispatch remains unavailable.</p><form action={handleExpiryRelease} className="mt-3 space-y-2"><label className="flex min-h-10 items-start gap-2 font-body text-body-sm"><input type="checkbox" name="physicallyReturned" value="yes" required className="mt-1 h-4 w-4" />I have accounted for and returned physically picked cartons.</label><label className="block font-label text-label-sm font-semibold">Reason<textarea name="reason" required maxLength={1000} className="mt-1 min-h-16 w-full rounded-lg border border-outline-variant p-2 font-body text-body-sm" /></label><button className="min-h-10 rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold">Release reservations and review replacement stock</button></form></section>}
      <DispatchWorkflow
        pickListId={pickListId}
        pickListNumber={pickList.pickListNumber}
        allocations={sourceAllocations}
        sourceContents={sourceContents}
        expiryFields={<ExpiryAcknowledgementFields lines={expiryReviewLines} />}
        dispatchApproved={Boolean(secondReview) && !expiryBlocked}
        approvalMessage={approvalMessage}
        operatorLabel={dispatchRecord?.operator ?? "Warehouse staff"}
        dispatchReference={dispatchRecord?.reference ?? null}
        dispatchDate={dispatchRecord?.createdAt ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(dispatchRecord.createdAt) : null}
        success={isDispatched}
        dispatchAction={handleDispatch}
        verifySourcePallet={verifySourcePallet}
      />
    </>}
  </main>;
}
