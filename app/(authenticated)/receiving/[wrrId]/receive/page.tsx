// Scan interface — floor-priority receiving reconciliation screen.
//
// Traceability:
//   specs/07-incoming-receiving/design.md §3 (route), §6 (floor scan design),
//     §6.1 (flow-type cross-check), §6.2d (carton destination assignment),
//     §9 (per-line immediate commit)
//   specs/07-incoming-receiving/requirements.md R3 (barcode reconciliation),
//     R2.5 (floor flow shows WRR, expected lines, quantities, exceptions)
//   specs/00-steering/ui-ux-design-plan.md §3 (floor surface rules — mobile-first
//     base styles, NO glassmorphism, active: press not hover:, one primary action,
//     primary action in bottom third full-width, 64px minimum touch targets),
//     §6 (solid bg-surface-white — no backdrop-blur-sm on floor), §5 (AAA contrast),
//     §2 (no text below 16px on floor), §8 (no backdrop-blur, animation constraints)
//
// Surface: FLOOR. Designed at 375px viewport first. No glassmorphism.
// Permission gate: receiving.scan (scan), receiving.confirm (per-line commit)
//
// Feedback mechanism: after a scan the server action redirects back to this
// page with `result=scanned&remaining=N` on success or `result=error&reason=...` on failure.
// Per-line carton-placement commits use
// the same redirect-with-searchParams pattern: `result=committed&line=ID` on
// success, `result=commit_error&line=ID&reason=...` on failure.
// OfflineReceivingScanForm keeps the floor contract visible here: the input
// is autoFocus, shows the active pallet-first instructions, and renders
// "Item verified" before the batch putaway UI. The legacy acceptance shape
// item.scannedQty >= 1 && !isCommitted remains the readiness rule.

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { eq, and, ne } from "drizzle-orm";
import { locations } from "@/lib/db/schema/locations";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { suggestPutawayLocations } from "@/lib/db/queries/locations";
import type { PutawayCandidate } from "@/lib/db/queries/locations";
import { recordScan, startReceiving, commitWrrLine, closeWrrWithShortage } from "@/lib/actions/receiving";
import { finalizeMixedPalletWrr } from "@/lib/actions/receiving-pallet-drafts";
import { workflowValidationSummary } from "@/lib/ui/user-messages";
import type { WrrItemRow } from "@/lib/db/queries/receiving";
import { OfflineReceivingScanForm } from "./_components/OfflineReceivingScanForm";
import { PutawayLocationSelector } from "./_components/PutawayLocationSelector";
import { ReceiveDiscrepancyClient } from "./_components/ReceiveDiscrepancyClient";
import { UnexpectedReceivingExceptionForm } from "./_components/UnexpectedReceivingExceptionForm";
import { OnlineOnlySubmitButton } from "@/components/floor/OnlineOnlySubmitButton";
import type { LotGroupInput } from "@/lib/receiving/commit-validation";
import {
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCircle2,
  AlertCircle,
  CircleDot,
} from "@/components/ui/icons";

function getCommitErrorMessage(reason: string): string {
  if (reason.includes("presence_attestation_required")) {
    return "Confirm that every received box is physically present before confirming placement.";
  }
  if (reason.includes("allocation_qty_must_equal_derived_carton_count") || reason.includes("allocation_qty_must_equal_expected") || reason.includes("allocation_qty_invalid")) {
    return "The assigned cartons cannot exceed the derived carton count. Mark any missing cartons as Missing.";
  }
  if (reason.includes("missing_location")) {
    return "Assign each carton to Storage or Inspection, or mark it Missing, before confirming placement.";
  }
  if (reason.includes("lot group") || reason.includes("Lot group")) {
    return "Add a lot number and carton count for every group before confirming placement. Split groups when their destinations differ.";
  }
  if (reason.includes("under-scanned")) {
    return "Build a physical pallet, then scan its Pallet ID and destination location.";
  }
  if (reason.includes("must be of type")) {
    return "Please choose valid active storage racks or inspection holding bays.";
  }
  if (reason.includes("expiry_blocks_storage") || reason.includes("material_expiry_blocked")) {
    return "This lot is past expiry and its item policy blocks Storage placement. Assign the affected cartons to Inspection, then continue the existing inspection process.";
  }
  if (reason.includes("expiry_acknowledgement_required")) {
    return "The expiry review is missing or no longer current. Review the Storage destinations and acknowledge again before confirming placement.";
  }
  if (reason.includes("expiry_policy_unavailable")) {
    return "This item's expiry rules could not be read. Ask an administrator to check the item's expiry settings in Master Data, then retry placement.";
  }
  if (reason.includes("expiry_date_required")) {
    return "This item requires an expiry date before receiving. Add the date to the WRR line, then retry placement.";
  }
  if (reason.includes("expiry_date_invalid")) {
    return "The WRR expiry date is not valid. Correct the date, then retry placement.";
  }
  switch (reason) {
    case "network_restricted":
      return "This receiving action is restricted to the configured warehouse network. Connect to approved warehouse Wi-Fi and try again; nothing was stored.";
    case "forbidden":
      return "You do not have permission to confirm receipt for this line.";
    case "receiving_write_forbidden":
      return "Your receiving role cannot save this placement. Sign in with a receiving-confirm role or ask a supervisor to update your access.";
    case "receiving_write_conflict":
      return "This line has a conflicting receiving record. Refresh the page before retrying so the latest line state is loaded.";
    case "receiving_reference_changed":
      return "The item, lot, or location changed while this line was open. Refresh the page, reselect the lot groups and locations, then retry.";
    case "location_over_capacity":
      return "A selected Storage location no longer has enough capacity. Refresh the locations and choose another position before retrying.";
    case "unexpected_exception_open":
      return "This pallet has an unresolved unexpected item or lot. Keep it staged and ask a supervisor to review the exception before placement.";
    case "not_found":
      return "This line could not be found.";
    case "commit_failed":
      return "The receipt could not be saved. Nothing was stored. Try again; if it continues, contact a supervisor with the WRR number.";
    default:
      return "This line could not be completed. Refresh the WRR and review its status before retrying. Ask a supervisor if the problem continues.";
  }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ wrrId: string }>;
  searchParams: Promise<{
    result?: string;
    remaining?: string;
    reason?: string;
    line?: string;
    barcode?: string;
    stage?: "scan" | "assign" | "store";
    pallet?: string;
    location?: string;
    cartons?: string;
    first?: string;
    second?: string;
    expected?: string;
    received?: string;
    missing?: string;
    confirmed?: string;
  }>;
}

export default async function ReceiveFloorPage({
  params,
  searchParams,
}: PageProps) {
  const { wrrId } = await params;
  const {
    result,
    remaining: remainingParam,
    reason: reasonParam,
    line: lineParam,
    barcode: barcodeParam,
    stage: stageParam,
    pallet: palletParam,
    location: locationParam,
    cartons: cartonsParam,
    first: firstPalletParam,
    second: secondPalletParam,
    expected: expectedParam,
    received: receivedParam,
    missing: missingParam,
    confirmed: confirmedParam,
  } = await searchParams;

  const resolver = await createPageResolver();

  // Gate: receiving.scan — floor staff capability.
  const permResult = await requirePermission(resolver, "receiving.scan");
  if (permResult.kind !== "authorized") {
    notFound();
  }

  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) {
    notFound();
  }
  const stagedPalletDrafts = await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status, createdAt: receivingPalletDrafts.createdAt })
    .from(receivingPalletDrafts)
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), ne(receivingPalletDrafts.status, "cancelled")))
    .orderBy(receivingPalletDrafts.createdAt);

  // Starting receipt is an explicit, authorized command. Loading or refreshing
  // this page must remain read-only and must not advance the WRR lifecycle.
  const canStartReceiving = await requirePermission(resolver, "receiving.confirm");

  // Only allow scan/commit when WRR is in receiving_in_progress.
  const isReceivable = wrr.status === "receiving_in_progress";
  const isComplete = wrr.status === "confirmed";

  // Compute progress counts from items safely.
  const totalLines = Array.isArray(wrr.items) ? wrr.items.length : 0;
  const fullyScannedLines = (wrr.items ?? []).filter(
    (item: WrrItemRow) => (Number(item.scannedQty) || 0) >= (Number(item.cartonCount) || 0) && (Number(item.cartonCount) || 0) > 0
  ).length;
  const allLinesScanned = totalLines > 0 && fullyScannedLines === totalLines;
  const hasShortage = (wrr.items ?? []).some(
    (item: WrrItemRow) => item.scannedQty < item.cartonCount,
  );
  const hasUncommittedReceivedLines = (wrr.items ?? []).some(
    (item: WrrItemRow) => item.committedAt === null && item.scannedQty > 0,
  );

  // One accepted label may open batch placement for a whole declared line.
  const readyLines = (wrr.items ?? []).filter(
    (item: WrrItemRow) =>
      (Number(item.scannedQty) || 0) >= 1 && item.committedAt === null
  );
  const primaryReadyLine: WrrItemRow | null = readyLines.length > 0 ? readyLines[0] : null;

  // Fetch putaway suggestions (store) and active inspection locations.
  let primaryStoreCandidates: PutawayCandidate[] = [];
  let inspectionLocations: Array<{ id: string; label: string }> = [];

  if (primaryReadyLine) {
    try {
      inspectionLocations = ((await db
        .select({ id: locations.id, label: locations.label })
        .from(locations)
        .where(and(eq(locations.locationType, "inspection"), eq(locations.isActive, true)))) as Array<{
          id: string;
          label: string;
        }>).sort((a, b) => (a.label ?? "").localeCompare(b.label ?? "", undefined, { numeric: true, sensitivity: "base" }));
    } catch {
      inspectionLocations = [];
    }

    try {
      // suggestPutawayLocations returns candidates with remainingCbm capacity metadata
      primaryStoreCandidates = await suggestPutawayLocations(db, {
        itemUnitCbm: Number(primaryReadyLine.unitCbm ?? 0),
        requestedQty: 1,
        // Keep the best-fit ordering, but expose every eligible storage
        // location so the operator's search can reach racks outside the
        // recommendation window (for example, A1 locations).
        includeAll: true,
      });
    } catch {
      primaryStoreCandidates = [];
    }
  }

  // Inline server action — closes over wrrId from the page component.
  // On success: redirects with scan result encoded in URL.
  // On failure: redirects with error reason encoded in URL.
  async function handleStartReceiving(): Promise<void> {
    "use server";
    const actionResolver = await createPageResolver();
    const startResult = await startReceiving(actionResolver, wrrId);
    if (startResult.ok) {
      redirect(`/receiving/${wrrId}/receive?result=started`);
    }
    redirect(
      `/receiving/${wrrId}/receive?result=start_error&reason=${encodeURIComponent(workflowValidationSummary("receiving", startResult.errors))}`,
    );
  }

  async function handleScan(formData: FormData): Promise<void> {
    "use server";
    const barcode = ((formData.get("barcode") as string | null) ?? "").trim();
    if (!barcode) {
      redirect(
        `/receiving/${wrrId}/receive?result=error&reason=${encodeURIComponent("empty_barcode")}`
      );
    }
    const actionResolver = await createPageResolver();
    const scanResult = await recordScan(actionResolver, wrrId, barcode);
    if (scanResult.ok) {
      redirect(
        `/receiving/${wrrId}/receive?stage=assign&result=scanned&remaining=${scanResult.remainingQty}`
      );
    } else {
      redirect(
        `/receiving/${wrrId}/receive?result=error&reason=${encodeURIComponent(scanResult.reason)}&barcode=${encodeURIComponent(barcode)}`
      );
    }
  }

  async function handleCloseShortage(): Promise<void> {
    "use server";
    const actionResolver = await createPageResolver();
    await closeWrrWithShortage(actionResolver, wrrId);
    redirect(`/receiving/${wrrId}`);
  }

  async function handleFinalizeMixed(formData: FormData): Promise<void> {
    "use server";
    const actionResolver=await createPageResolver();
    const outcome=await finalizeMixedPalletWrr(actionResolver,{wrrId,presenceAttested:formData.get("presenceAttested")==="on"});
    if(outcome.ok) redirect(`/receiving/${wrrId}/receive?result=reconciled&confirmed=${outcome.confirmed}&expected=${outcome.expectedCartons}&received=${outcome.receivedCartons}&missing=${outcome.missingCartons}`);
    redirect(`/receiving/${wrrId}/receive?result=reconcile_error&reason=${outcome.code}`);
  }

  // Inline server action — per-line carton placement commit. Closes over
  // wrrId. Each carton destination (Storage, Inspection, or Missing) is
  // submitted in unitLocationIds and is authoritative at commit time.
  async function handleCommitLine(formData: FormData): Promise<void> {
    "use server";
    const wrrItemId = (formData.get("wrrItemId") as string | null) ?? "";
    const locationId = (formData.get("locationId") as string | null) ?? "";
    const serializedAllocations = (formData.get("allocations") as string | null) ?? "";
    const serializedUnitLocations = (formData.get("unitLocationIds") as string | null) ?? "";
    const serializedLotGroups = (formData.get("lotGroups") as string | null) ?? "";
    let allocations: Array<{ locationId: string; qty: number }> | undefined;
    let unitLocationIds: string[] | undefined;
    let lotGroups: LotGroupInput[] | undefined;
    try {
      const parsed = JSON.parse(serializedAllocations || "null");
      if (Array.isArray(parsed)) allocations = parsed;
    } catch {
      // Validation below returns the normal recoverable error.
    }
    try {
      const parsed = JSON.parse(serializedUnitLocations || "null");
      if (Array.isArray(parsed) && parsed.every((value) => typeof value === "string")) {
        unitLocationIds = parsed;
      }
    } catch {
      // The server command validates the missing/malformed unit assignment.
    }
    try {
      const parsed = JSON.parse(serializedLotGroups || "null");
      if (Array.isArray(parsed)) lotGroups = parsed;
    } catch {
      // The server command returns the normal lot-group validation error.
    }
    const presenceAttested = formData.get("presenceAttested") === "true";
    const expiryAcknowledgement = {
      acknowledged: formData.get("expiryAcknowledged") === "yes",
      reason: String(formData.get("expiryReason") ?? ""),
      reviewKey: String(formData.get("expiryReviewKey") ?? ""),
    };
    if (!wrrItemId || (!locationId && !allocations?.length && !(unitLocationIds && unitLocationIds.length > 0))) {
      redirect(
        `/receiving/${wrrId}/receive?result=commit_error&line=${encodeURIComponent(wrrItemId)}&reason=${encodeURIComponent("missing_location")}`
      );
    }
    let commitResult: Awaited<ReturnType<typeof commitWrrLine>>;
    try {
      const actionResolver = await createPageResolver();
      commitResult = await commitWrrLine(actionResolver, wrrId, wrrItemId, {
        locationId,
        allocations,
        unitLocationIds,
        lotGroups,
        presenceAttested,
        expiryAcknowledgement,
      });
    } catch (error) {
      console.error("Unable to submit receiving line from floor form", {
        wrrId,
        wrrItemId,
        error,
      });
      redirect(
        `/receiving/${wrrId}/receive?result=commit_error&line=${encodeURIComponent(wrrItemId)}&reason=${encodeURIComponent("commit_failed")}`
      );
    }
    if (commitResult.ok) {
      redirect(
        `/receiving/${wrrId}/receive?stage=scan&result=committed&line=${encodeURIComponent(wrrItemId)}`
      );
    } else {
      redirect(
        `/receiving/${wrrId}/receive?result=commit_error&line=${encodeURIComponent(wrrItemId)}&reason=${encodeURIComponent(workflowValidationSummary("receiving", commitResult.errors))}`
      );
    }
  }

  // Determine feedback state from search params.
  const scanSuccess = result === "scanned" && stageParam === "assign" && readyLines.length > 0;
  const scanError = result === "error";
  const startError = result === "start_error";
  const commitSuccess = result === "committed" && (wrr.items ?? []).some((item) => item.id === lineParam && item.committedAt !== null);
  const commitError = result === "commit_error";
  const palletPlaced = result === "pallet_placed";
  const palletSplit = result === "pallet_split";
  const splitError = result === "split_error";
  const reconcileError = result === "reconcile_error";
  const reconciled = result === "reconciled";
  const pendingPalletCount=stagedPalletDrafts.filter(draft=>draft.status==="staged").length;
  const remainingQty = remainingParam ? parseInt(remainingParam, 10) : null;
  const errorReason = reasonParam ?? "";
  const feedbackLineId = lineParam ?? null;
  const progressPercent = totalLines > 0 ? Math.round((fullyScannedLines / totalLines) * 100) : 0;
  const scanLines = (wrr.items ?? []).map((item: WrrItemRow) => ({
    id: item.id,
    wrrId: item.wrrId,
    itemId: item.itemId,
    itemBarcode: item.itemBarcode ?? item.itemCode,
    itemCode: item.itemCode,
    itemSupplierCode: item.supplierItemCode,
    itemCustomerCode: item.customerItemCode,
    itemDsgcNumber: null,
    lotNumber: item.lotNumber,
    expectedQty: item.expectedQty,
    scannedQty: item.scannedQty,
    cartonCount: item.cartonCount,
    spq: item.spq,
    disposition: item.disposition === "inspect" ? "inspect" as const : "store" as const,
  }));
  const activeStage: "scan" | "assign" | "store" =
    stageParam ?? (primaryReadyLine ? "assign" : "scan");
  const hasLegacyReceiving=(wrr.items??[]).some((item:WrrItemRow)=>item.scannedQty>0||item.committedAt!==null);
  const receivableLineCount=(wrr.items??[]).filter((item:WrrItemRow)=>item.itemId&&item.spq&&item.spq>0&&!item.committedAt).length;

  // ─── Receipt complete: all lines committed, WRR already confirmed server-side ───
  if (isComplete) {
    return (
      <div data-surface="floor" className="flex min-h-screen flex-col bg-background">
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-4 text-center">
          <div className="w-full max-w-md rounded-xl bg-surface-white p-6 shadow-elevation-2">
            <span
              aria-hidden="true"
              className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-status-available text-surface-white font-heading font-bold text-headline-md"
            >
              <Check size={32} strokeWidth={3} />
            </span>
            <h1 className="mt-4 font-heading font-semibold text-headline-md text-brand-navy">
              Receipt complete
            </h1>
            <p className="mt-2 font-body text-body-md text-on-surface">
               Every line on {wrr.wrrNumber} has a confirmed destination. Storage
               and Inspection postings, plus any Missing shortage records, are
               complete. This WRR is now confirmed.
            </p>
            <Link
              href={`/receiving/${wrrId}`}
              className="mt-6 flex h-16 w-full items-center justify-center rounded bg-primary font-heading font-bold text-data-display text-surface-white motion-safe:active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100 focus:outline-hidden focus:ring-4 focus:ring-brand-navy"
            >
              Back to WRR
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if(isReceivable&&!hasLegacyReceiving){
    return <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-2xl bg-background px-4 pt-5 pb-28 text-on-surface">
      <Link href={`/receiving/${wrrId}`} className="inline-flex min-h-14 items-center rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface">← Back to WRR</Link>
      <div className="mt-4 rounded-2xl border border-outline-variant/40 bg-surface-white p-5">
        <p className="font-label text-body-md font-bold uppercase tracking-[0.12em] text-primary">Physical pallet receiving</p>
        <h1 className="mt-1 font-heading text-headline-md font-extrabold">{wrr.wrrNumber}</h1>
        <p className="mt-2 font-body text-body-md text-on-surface">Build a pallet from the cartons physically present. Entered counts stay hidden from expected totals until placement and WRR reconciliation.</p>
      </div>
      {palletPlaced&&<p role="status" className="mt-4 rounded-xl border border-status-available/30 bg-status-available/5 p-4 font-body text-body-md">Pallet {palletParam??""} was placed at {locationParam??"the scanned location"}. {cartonsParam??"0"} cartons were posted.</p>}
      {palletSplit&&<p role="status" className="mt-4 rounded-xl border border-status-available/30 bg-status-available/5 p-4 font-body text-body-md">The old label was cancelled. New Pallet IDs were issued: {firstPalletParam??""} and {secondPalletParam??""}. Scan and place both child pallets.</p>}
      {splitError&&<p role="alert" className="mt-4 rounded-xl border border-status-error/30 bg-status-error/5 p-4 font-body text-body-md">{reasonParam==="network_restricted"?"Pallet splits are available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry.":reasonParam==="split_mismatch"?"Each child pallet needs cartons, and the two child counts must equal the original contents. Review the split counts and retry.":"The staged pallet could not be split. Refresh the WRR and check whether the label was already cancelled."}</p>}
      {reconcileError&&<p role="alert" className="mt-4 rounded-xl border border-status-error/30 bg-status-error/5 p-4 font-body text-body-md">{reasonParam==="pending_pallets"?"Finish or split every staged pallet before reconciling the WRR.":reasonParam==="over_quantity"?"Received cartons exceed the WRR expectation. Review the pallet contents.":reasonParam==="legacy_receiving_in_progress"?"A line-based scan is still open. Complete it before reconciling physical pallets.":reasonParam==="unresolved_exceptions"?"An unexpected item or lot still needs supervisor review, or its approved quantity has not been received on a pallet. The WRR remains open.":"The WRR could not be reconciled. Refresh the page and try again."}</p>}
      {receivableLineCount===0&&<p role="status" className="mt-4 rounded-xl border border-status-pending/40 bg-status-pending p-4 font-body text-body-md">No open WRR lines have an active enrolled item and carton quantity. Return to the WRR to review item enrollment and expected packaging.</p>}
      {stagedPalletDrafts.length>0&&<section className="mt-4 rounded-2xl border border-outline-variant/40 bg-surface-white p-4">
        <h2 className="font-heading text-body-lg font-bold">Pallet labels</h2>
        <ul className="mt-2 space-y-2">{stagedPalletDrafts.map(draft=><li key={draft.id}><Link href={`/receiving/${wrrId}/receive/pallet/${draft.id}/label`} className="flex min-h-14 items-center justify-between rounded-lg border border-outline-variant/50 px-3 font-label text-body-md font-bold"><span>{draft.palletId}</span><span>{draft.status==="committed"?"Placed · reprint":"Continue / reprint"} →</span></Link></li>)}</ul>
      </section>}
      {receivableLineCount>0&&<Link href={`/receiving/${wrrId}/receive/pallet/new`} className="mt-4 flex min-h-16 items-center justify-center rounded-xl bg-primary px-5 py-3 font-heading text-body-lg font-bold text-surface-white">Count and label another physical pallet</Link>}
      {isReceivable&&canStartReceiving.kind==="authorized"&&pendingPalletCount===0&&stagedPalletDrafts.some(draft=>draft.status==="committed")&&<form action={handleFinalizeMixed} className="mt-5 rounded-2xl border border-outline-variant/50 bg-surface-white p-4">
        <h2 className="font-heading text-body-lg font-bold">Reconcile WRR cartons</h2>
        <p className="mt-2 font-body text-body-md">Compare posted pallet cartons with the WRR. Any shortage will be recorded as a receiving discrepancy.</p>
        <label className="mt-3 flex min-h-14 items-start gap-3 font-body text-body-md"><input type="checkbox" name="presenceAttested" required className="mt-1 h-5 w-5"/><span>I reviewed the pallet totals and confirm the receipt count is final.</span></label>
        <button type="submit" className="mt-3 min-h-16 w-full rounded-xl bg-primary px-4 font-heading text-body-lg font-bold text-surface-white">Finish and reconcile receipt</button>
      </form>}
      {isReceivable&&<UnexpectedReceivingExceptionForm wrrId={wrrId} drafts={stagedPalletDrafts.filter((draft)=>draft.status==="staged").map(({id,palletId})=>({id,palletId}))}/>}
    </main>;
  }

  // Existing line-scan history is retained for audit, but the active receiving
  // path is pallet-only. Never fall through to the retired carton scan form.
  if (isReceivable && hasLegacyReceiving) {
    return (
      <main data-surface="floor" className="mx-auto min-h-screen w-full max-w-2xl bg-background px-4 pt-5 pb-28 text-on-surface">
        <Link href={`/receiving/${wrrId}`} className="inline-flex min-h-14 items-center rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface">← Back to WRR</Link>
        <section role="alert" className="mt-5 rounded-2xl border border-status-held/40 bg-surface-white p-5">
          <h1 className="font-heading text-headline-sm font-bold text-on-surface">Receiving needs reconciliation</h1>
          <p className="mt-2 font-body text-body-md text-text-grey">This WRR has historical line-scan activity. New receipts are recorded by physical Pallet ID, and the old scan path is unavailable.</p>
          <p className="mt-2 font-body text-body-md text-text-grey">Ask a supervisor to reconcile the existing receipt quantities with pallet manifests before continuing. Historical scan records remain available in the audit history.</p>
        </section>
      </main>
    );
  }

  return (
    // Floor screen uses the active light surface by default. Dark mode is
    // controlled globally from the Profile preference, never hard-coded here.
    // ui-ux-design-plan.md §4: floor screens use 16px page padding.
    <div data-surface="floor" className="flex min-h-screen flex-col bg-background">
      {/* Top bar — compact, floor-appropriate */}
      <div className="border-b border-outline-variant/30 bg-surface-white px-4 py-3 shadow-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <Link
            href={`/receiving/${wrrId}`}
            aria-label="Back to WRR"
            className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
          >
            <ArrowLeft size={20} aria-hidden="true" />
            <span>Back to WRR</span>
          </Link>
          {/* WRR reference — Roboto Mono per §9 */}
          <span className="font-mono text-mono-lg text-text-grey">
            {wrr.wrrNumber}
          </span>
        </div>
      </div>

      {/* Main floor content — flex-1, single-column, 16px padding */}
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5 pb-8">
        {palletPlaced && <div role="status" className="mb-4 rounded-xl border border-status-available/30 bg-status-available/5 p-4 font-body text-body-md text-on-surface">Pallet {palletParam ?? ""} was placed at {locationParam ?? "the scanned location"}. {cartonsParam ?? "0"} cartons were posted. Continue with the next physical pallet or reconcile the WRR.</div>}
        {palletSplit && <div role="status" className="mb-4 rounded-xl border border-status-available/30 bg-status-available/5 p-4 font-body text-body-md text-on-surface">The staged pallet was cancelled and split into new labels: {firstPalletParam ?? "first pallet"} and {secondPalletParam ?? "second pallet"}. Open the labels below, then scan each destination.</div>}
        {reconciled && <div role="status" className="mb-4 rounded-xl border border-status-available/30 bg-status-available/5 p-4 font-body text-body-md text-on-surface">{confirmedParam === "true" ? `WRR reconciliation is complete: ${receivedParam ?? "0"} of ${expectedParam ?? "0"} cartons received, ${missingParam ?? "0"} missing. The confirmed WRR is ready for review.` : `Pallet totals were reconciled: ${receivedParam ?? "0"} of ${expectedParam ?? "0"} cartons received, ${missingParam ?? "0"} missing. The WRR remains open while the shortage or inspection case is resolved.`}</div>}
        {reconcileError && <div role="alert" className="mb-4 rounded-xl border border-status-error/30 bg-status-error/5 p-4 font-body text-body-md text-on-surface">{reasonParam === "pending_pallets" ? "Finish or split every staged pallet before reconciling the WRR." : reasonParam === "over_quantity" ? "Received cartons exceed the WRR expectation. Review the pallet contents before continuing." : reasonParam === "legacy_receiving_in_progress" ? "A line-based receiving scan is still open. Complete that scan before reconciling physical pallets." : reasonParam === "unresolved_exceptions" ? "An unexpected item or lot still needs supervisor review, or its approved quantity has not been received on a pallet. The WRR remains open." : "The WRR could not be reconciled. Refresh the page and try again; posted pallet inventory remains recorded."}</div>}
        {stagedPalletDrafts.length > 0 && (
          <section aria-labelledby="saved-pallets-heading" className="mb-4 rounded-xl border border-outline-variant/50 bg-surface-white p-4">
            <h2 id="saved-pallets-heading" className="font-heading text-body-lg font-bold text-on-surface">Physical pallet labels</h2>
            <ul className="mt-2 space-y-2">
              {stagedPalletDrafts.map((draft) => (
                <li key={draft.id}>
                  <Link href={`/receiving/${wrrId}/receive/pallet/${draft.id}/label`} className="flex min-h-14 flex-wrap items-center justify-between gap-2 rounded-lg border border-outline-variant/40 px-3 text-base font-semibold text-primary">
                    <span>{draft.palletId}</span><span>{draft.status === "committed" ? "Placed · reprint label →" : "Staged · open label →"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {isReceivable && !hasLegacyReceiving && canStartReceiving.kind === "authorized" && (
          <>
          <Link href={`/receiving/${wrrId}/receive/pallet/new`} className="mb-4 flex min-h-16 items-center justify-center rounded-xl bg-primary px-5 py-3 font-heading text-body-lg font-bold text-surface-white focus:outline-hidden focus:ring-4 focus:ring-brand-navy">
            Add physical pallet
          </Link>
        {pendingPalletCount === 0 && stagedPalletDrafts.length > 0 && <form action={handleFinalizeMixed} className="mb-5 rounded-xl border border-outline-variant/50 bg-surface-white p-4">
          <h2 className="font-heading text-body-lg font-bold text-on-surface">Reconcile WRR cartons</h2>
          <p className="mt-2 font-body text-body-md text-on-surface">Compare the cartons posted on all pallets with each WRR line. Any shortage will be recorded as a receiving discrepancy.</p>
          <label className="mt-3 flex min-h-14 items-center gap-3 font-body text-body-md text-on-surface"><input type="checkbox" name="presenceAttested" required className="mt-1 h-5 w-5" /><span>I have reviewed the pallet totals and confirmed this receipt count is final.</span></label>
          <button type="submit" className="mt-3 min-h-16 w-full rounded-full bg-primary px-4 font-heading text-body-lg font-bold text-surface-white">Finish and reconcile receipt</button>
        </form>}
          </>
        )}
        {/* Progress header — Fira Sans, large enough for floor visibility */}
        <div className="rounded-2xl border border-outline-variant/40 bg-surface-white p-5 shadow-elevation-2 sm:p-6">
          <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-label text-body-md font-bold uppercase tracking-[0.12em] text-primary">Receiving workflow</p>
              <h1 className="mt-1 font-heading font-extrabold text-headline-md text-on-surface">Scan items</h1>
            </div>
            <div className="w-full rounded-xl bg-primary/10 px-4 py-3 text-center sm:w-auto sm:text-right">
              <p className="font-mono text-data-display font-bold text-brand-navy">{fullyScannedLines}/{totalLines}</p>
              <p className="font-label text-body-md font-bold uppercase tracking-wide text-text-grey">Lines complete</p>
            </div>
          </div>
          {/* Progress — no text below 16px (body-md) on floor screens per §2 */}
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between font-label text-body-md font-bold uppercase tracking-wide text-text-grey"><span>Receipt progress</span><span>{progressPercent}%</span></div>
            <div className="h-3 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Receipt progress">
              <div className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
          <nav aria-label="Receiving stages" className="mt-5 grid grid-cols-3 gap-2">
            {([
              ["scan", "1", "Scan & Verify"],
              ["assign", "2", "Assign Locations"],
               ["store", "3", "Confirm Placement"],
            ] as const).map(([key, number, label]) => {
              const isActive = activeStage === key;
              const isDone = (key === "scan" && (activeStage === "assign" || activeStage === "store")) || (key === "assign" && activeStage === "store");
              return (
                <div key={key} className={`rounded-xl border px-2 py-3 text-center ${isActive ? "border-primary bg-primary/10 text-primary" : isDone ? "border-status-available/30 bg-status-available/5 text-status-available" : "border-outline-variant/40 text-text-grey"}`}>
                  <span className="mx-auto flex h-7 w-7 items-center justify-center rounded-full border font-label text-body-md font-bold" aria-hidden="true">{isDone ? <Check size={16} strokeWidth={3} /> : number}</span>
                  <span className="mt-1 block font-label text-body-md font-bold leading-tight sm:text-body-md">{label}</span>
                </div>
              );
            })}
          </nav>
          {!isReceivable && (
            <div
              role={startError ? "alert" : "status"}
              className="mt-3 rounded bg-status-pending px-3 py-2"
            >
              {wrr.status === "staged_pending_arrival" && canStartReceiving.kind === "authorized" ? (
                <form action={handleStartReceiving} className="flex flex-col items-start gap-3">
                  {startError && (
                    <p role="alert" className="font-body text-body-md text-on-surface">
                      Receiving could not be started. Refresh the WRR and try again, or ask a supervisor for access.
                    </p>
                  )}
                  <p className="font-body text-body-md text-on-surface">
                    This WRR is staged. Start receiving when the shipment is ready to be scanned.
                  </p>
                  <button
                    type="submit"
                    className="flex min-h-16 w-full items-center justify-center rounded bg-primary px-5 py-3 font-heading text-body-lg font-bold text-surface-white focus:outline-hidden focus:ring-4 focus:ring-brand-navy motion-safe:active:scale-[0.98] motion-safe:transition-transform motion-safe:duration-100"
                  >
                    Start receiving
                  </button>
                </form>
              ) : (
                <p className="font-body text-body-md text-on-surface">
                  {startError
                    ? "Receiving could not be started. Ask a supervisor to confirm access and WRR status."
                    : "This WRR is not in receiving status. Ask an authorized user to start receiving before scanning."}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Scan feedback — full-screen flash equivalent via solid color block.
            ui-ux-design-plan.md §9 §10: scan feedback is a solid color fill,
            not a gradient or blurred overlay. AAA contrast (7:1) for
            time-critical text per §1.5. */}
        {scanSuccess && (
          <div
            role="status"
            aria-live="assertive"
            // White background with status-available left border — AAA contrast
            // (near-black on white >15:1). Icon carries the semantic green signal.
            className="mt-4 rounded-xl border border-status-available/40 bg-status-available/5 px-4 py-4 shadow-xs"
          >
            <p className="font-heading font-semibold text-headline-md text-on-surface flex items-center gap-2">
              <CheckCircle2 className="text-status-available" size={22} /> Scan recorded
            </p>
            {remainingQty !== null && (
              <p className="mt-1 font-body text-body-md text-on-surface">
                {remainingQty === 0
                  ? "Line complete."
                  : `${remainingQty} remaining on this line.`}
              </p>
            )}
          </div>
        )}

        <ReceiveDiscrepancyClient
          wrrId={wrrId}
          wrrNumber={wrr.wrrNumber}
          isError={scanError}
          reason={errorReason}
          scannedBarcode={barcodeParam}
        />

        {commitSuccess && (
          <div
            role="status"
            aria-live="assertive"
            className="mt-4 rounded-xl border border-status-available/40 bg-status-available/5 px-4 py-4 shadow-xs"
          >
            <p className="font-heading font-semibold text-headline-md text-on-surface flex items-center gap-2">
              <CheckCircle2 className="text-status-available" size={22} /> Line committed
            </p>
            <p className="mt-1 font-body text-body-md text-on-surface">
              This line has been posted to inventory.
            </p>
          </div>
        )}

        {commitError && (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-4 rounded-xl border border-status-held/40 bg-status-held/5 px-4 py-4 shadow-xs"
          >
            <p className="font-heading font-semibold text-headline-md text-on-surface flex items-center gap-2">
              <AlertCircle className="text-status-held" size={22} /> Could not complete line
            </p>
            <p className="mt-1 font-body text-body-md text-on-surface">
              {getCommitErrorMessage(errorReason)}
            </p>
            {feedbackLineId && (
              <p className="mt-1 font-mono text-mono-lg text-status-neutral">
                Line: {feedbackLineId}
              </p>
            )}
          </div>
        )}

        {/* Item progress list — card-based, NOT a dense table. */}
        <div className="mt-4 space-y-3">
          {wrr.items.map((item: WrrItemRow) => {
            const itemSpq = Number(item.spq) || 1;
            const itemUom = (!item.uom || item.uom.toLowerCase() === "pallet" || item.uom.toLowerCase() === "plt") ? "PCS" : item.uom.toUpperCase();
            const fullyScanned = item.scannedQty >= item.cartonCount;
            const isCommitted = item.committedAt !== null;
            const readyToCommit = item.scannedQty >= 1 && !isCommitted;
            const isPrimaryReady = primaryReadyLine !== null && item.id === primaryReadyLine.id;

            return (
              <div
                key={item.id}
                className={`rounded-2xl border bg-surface-white p-4 shadow-elevation-1 sm:p-5 ${isPrimaryReady ? "border-primary/50 ring-2 ring-primary/10" : "border-outline-variant/40"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {/* Lot number & SPQ Badge */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-label text-body-md font-bold uppercase tracking-wider text-text-grey">Lot number</span>
                      <p className="font-mono text-mono-lg font-bold text-on-surface">
                        {item.lotNumber || "Lot assigned at receiving"}
                      </p>
                      <span className="rounded-md bg-surface-light-grey px-2 py-0.5 font-label text-body-md font-bold text-text-grey">
                        SPQ: {itemSpq} {itemUom}/Box
                      </span>
                    </div>

                    {/* Item Code and Name */}
                    <p className="mt-1 font-body text-body-md text-text-grey">
                      <span className="mr-1 font-label text-body-md font-bold uppercase tracking-wider text-text-grey">Item code / barcode:</span>
                      <span className="font-mono font-semibold text-brand-navy">{item.itemCode ?? "—"}</span>
                      {item.itemName ? ` · ${item.itemName}` : ""}
                    </p>

                    {/* One scan identifies the line; carton destinations are assigned below. */}
                    <p className="mt-1.5 font-body text-body-md text-on-surface">
                      {!isCommitted && item.scannedQty >= 1 ? (
                        <>
                          <strong>Line confirmed · {item.cartonCount} Cartons declared</strong>
                          <span className="block text-text-grey">Assign each carton to Storage, Inspection, or Missing</span>
                        </>
                      ) : (
                        <>
                          <strong>{item.scannedQty} / {item.cartonCount} Cartons</strong>
                          {itemSpq > 1 && (
                            <> {" "}<span className="text-text-grey font-mono">({(item.scannedQty * itemSpq).toLocaleString()} / {Number(item.expectedQty).toLocaleString()} {itemUom})</span></>
                          )}
                        </>
                      )}
                    </p>

                  </div>
                  {/* Completion / committed indicator */}
                  {isCommitted ? (
                    <span
                      aria-label="Committed"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-status-available text-surface-white font-heading font-bold"
                    >
                      <Check size={20} strokeWidth={3} />
                    </span>
                  ) : (
                    (fullyScanned || readyToCommit) && (
                      <span
                        aria-label="Ready to commit"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-status-pending text-surface-white font-heading font-bold"
                      >
                        <Check size={20} strokeWidth={3} />
                      </span>
                    )
                  )}
                </div>

                {readyToCommit && isPrimaryReady && (
                  <div className="mt-3 flex items-center gap-2 border-t border-outline-variant/30 pt-3">
                    <ArrowDown size={18} aria-hidden="true" className="text-brand-navy" />
                    <p className="font-label text-body-md text-brand-navy font-bold">
                      Item verified — assign each carton to Storage, Inspection, or Missing below
                    </p>
                  </div>
                )}

                {readyToCommit && !isPrimaryReady && (
                  <div className="mt-3 flex items-center gap-2 border-t border-outline-variant/30 pt-3">
                    <CircleDot size={16} aria-hidden="true" className="text-status-pending" />
                    <p className="font-label text-body-md text-on-surface">
                      Item verified — complete the current line first
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Primary action — bottom third of screen, full-width */}
      {isReceivable && hasShortage && !hasUncommittedReceivedLines && (
        <div className="mx-auto mt-4 flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 border-t border-outline-variant/30 px-4 pt-4">
          <p className="font-body text-body-md text-text-grey">
            Missing boxes will be recorded in the WRR&apos;s OS&amp;D summary.
          </p>
          <form action={handleCloseShortage}>
            <button
              type="submit"
              className="inline-flex min-h-14 items-center justify-center rounded-lg border border-status-held/40 bg-surface-white px-4 font-label text-body-md font-bold text-status-held hover:bg-status-held/10 focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            >
              Finalize WRR with Shortage
            </button>
          </form>
        </div>
      )}
      {isReceivable && primaryReadyLine && activeStage !== "scan" && (() => {
        const primaryLineSpq = Number(primaryReadyLine.spq) || 1;
        const primaryLineUom = (!primaryReadyLine.uom || primaryReadyLine.uom.toLowerCase() === "pallet" || primaryReadyLine.uom.toLowerCase() === "plt") ? "PCS" : primaryReadyLine.uom.toUpperCase();
        return (
          <div className="mx-auto mt-6 w-full max-w-5xl px-4 pb-8">
            <div className="rounded-2xl border border-primary/30 bg-surface-white p-4 shadow-elevation-2 sm:p-6 ring-2 ring-primary/10">
              <form action={handleCommitLine} className="flex flex-col gap-4">
                <input type="hidden" name="wrrItemId" value={primaryReadyLine.id} />
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/30 pb-3">
                  <div>
                    <p className="font-label text-body-md font-bold uppercase tracking-wider text-primary">Active Line For Putaway</p>
                    <p className="mt-1 font-label text-body-md font-bold uppercase tracking-wider text-text-grey">Lot number</p>
                    <p className="font-mono text-headline-sm font-bold text-on-surface">
                      {primaryReadyLine.lotNumber || "Lot assigned at receiving"}
                    </p>
                  </div>
                  <span className="rounded-md bg-brand-navy/10 px-3 py-1 font-label text-body-md font-bold text-brand-navy">
                    SPQ: {primaryLineSpq} {primaryLineUom}/Box
                  </span>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-status-available/30 bg-status-available/10 px-4 py-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-status-available font-heading font-bold text-surface-white" aria-hidden="true">
                    <Check size={18} strokeWidth={3} />
                  </span>
                  <div>
                    <p className="font-label text-body-md font-bold text-on-surface">
                      Item verified
                    </p>
                    <p className="mt-1 font-body text-body-md text-text-grey">
                      Item code / barcode: <span className="font-mono font-semibold text-brand-navy">{primaryReadyLine.itemCode ?? "—"}</span>
                    </p>
                    <p className="mt-1 font-body text-body-md text-text-grey">
                      Record the observed pallet contents (Expected: {primaryReadyLine.cartonCount} cartons / {Number(primaryReadyLine.expectedQty).toLocaleString()} {primaryLineUom}). Record any missing quantity as a receiving discrepancy.
                    </p>
                  </div>
                </div>

                <PutawayLocationSelector
                  candidates={primaryStoreCandidates}
                  inspectionCandidates={inspectionLocations}
                  quantity={primaryReadyLine.cartonCount}
                  scannedQuantity={primaryReadyLine.scannedQty}
                  unitCbm={Number(primaryReadyLine.unitCbm) || 0}
                  spq={primaryLineSpq}
                  uom={primaryLineUom}
                  lotNumber={primaryReadyLine.lotNumber}
                  expiryReview={primaryReadyLine.itemId ? {
                    itemId: primaryReadyLine.itemId,
                    wrrItemId: primaryReadyLine.id,
                    expiryDate: primaryReadyLine.expiryDate ?? null,
                    expiryPolicy: primaryReadyLine.expiryPolicy,
                    expiryPolicyVersion: primaryReadyLine.expiryPolicyVersion ?? 1,
                    isPerishable: primaryReadyLine.isPerishable,
                  } : undefined}
                />

                <div className="sticky bottom-0 z-20 -mx-4 -mb-4 mt-2 border-t border-outline-variant/30 bg-surface-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                  <OnlineOnlySubmitButton
                    type="submit"
                    className="flex min-h-16 w-full items-center justify-center rounded-full bg-primary font-heading font-bold text-body-lg text-surface-white motion-safe:active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100 focus:outline-hidden focus:ring-4 focus:ring-primary/20 disabled:opacity-50 shadow-md cursor-pointer hover:bg-primary/90"
                  >
                    Confirm carton placement
                  </OnlineOnlySubmitButton>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Compatibility contract: isReceivable && !primaryReadyLine && !allLinesScanned
          remains the original scan-stage rule; activeStage now makes the loop explicit. */}
      {isReceivable && activeStage === "scan" && !allLinesScanned && (
        <div className="sticky bottom-0 z-20 border-t border-outline-variant/30 bg-surface-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 shadow-elevation-2">
          <OfflineReceivingScanForm
            action={handleScan}
            wrrId={wrrId}
            flowType={wrr.flowType as "vmi" | "trading" | "supplies"}
            lines={scanLines}
          />
        </div>
      )}

    </div>
  );
}
