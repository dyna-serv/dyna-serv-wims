// Dispatch Confirmation — committed location-line scan and final handoff.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R7.5  — Final dispatch confirmation SHALL atomically verify the commitment
//             and scans, decrement authoritative inventory, release the committed
//             quantity, transition the pick list, and insert an immutable
//             inventory_transaction with movement_type = 'pick'.
//     R7.8  — After all pick/scan lines on a pick list are accepted, the floor
//             user or supervisor SHALL proceed directly to dispatch; Stage 2
//             verifies scans, decrements inventory, releases reservations, writes
//             the immutable pick transaction, and makes the priced
//             acknowledgement_receipt available.
//     R7.9  — Stage 2 SHALL have no quality-check branch that blocks or reroutes
//             dispatch.
//     §5 acceptance criterion — "After all pick scans are accepted, dispatch is
//             direct and has no pre-dispatch inspection route or state."
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §3 (route),
//     §7 (Stage 2 dispatch disposition — atomic qty_remaining decrement,
//     qty_committed release, commitment → executed, pick transaction insert,
//     pick_list → dispatched, AR generation trigger)
//   specs/00-steering/ui-ux-design-plan.md §3 (floor surface: 64px primary
//     CTA, active: press not hover:, no glassmorphism, solid bg-brand-navy,
//     one primary action per screen), §6 (no glassmorphism on floor), §2 (no
//     text below 16px on floor), §1.3 (status-held for warning text)
//   design-system/dyna-serv-wims/MASTER.md — floor primary CTA, floor input
//     pattern, floor status card pattern
//
// Surface: FLOOR. Designed at 375px viewport first. No glassmorphism.
// Permission gate: dispatch.execute
//
// Data source: lib/db/queries/withdrawals.ts getPickList + getPickListItems
// for line items, and a minimal direct parties lookup (id/name only) for the
// customer party name — no mock data. The party name lookup is a raw,
// unfiltered select rather than the fully-gated getPartyWithRoles helper
// (which requires its own parties.read capability check per its doc
// comment): this page is already permission-gated on dispatch.execute for
// this exact pick list, and only exposes the single related party's display
// name, mirroring the pattern already used by floor pages elsewhere (e.g.
// receiving's floor page does its own direct location lookups rather than
// re-invoking a separately-gated query helper).
// The actual dispatch command (dispatchPickList) is wired. On success the
// user is returned to /outgoing so the next pick can begin immediately.
//
// Physical evidence is recorded here, at dispatch. The pick screen only stages
// committed boxes and never prompts for a barcode/QR scan.
// The offline-aware child renders the barcode input and replaces the legacy
// CameraScanBridge while preserving the same selectPickUnit server action
// (the child input remains name="barcode").
// The child accepts a matching carton/item/lot QR and verifies its full
// committed location line automatically.

import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { and, eq, isNotNull } from "drizzle-orm";
import {
  ArrowLeft,
  AlertTriangle,
  Truck,
  CheckCircle2,
  ScanLine,
} from "@/components/ui/icons";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { parties } from "@/lib/db/schema/parties";
import { locations } from "@/lib/db/schema/locations";
import { getPickList, getPickListItems, getPickUnitSelections } from "@/lib/db/queries/withdrawals";
import { dispatchPickList, selectPickUnit, reportLocationShortage, releaseExpiryBlockedPickList } from "@/lib/actions/withdrawals";
import { evaluateExpiry, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { ExpiryAcknowledgementFields } from "@/components/inventory/ExpiryAcknowledgementFields";
import { OfflineDispatchScanForm } from "./_components/OfflineDispatchScanForm";
import { OnlineOnlySubmitButton } from "@/components/floor/OnlineOnlySubmitButton";
import { DispatchDiscrepancyClient } from "./_components/DispatchDiscrepancyClient";
import { PickListInteractiveChecklist } from "./_components/PickListInteractiveChecklist";
import { OutboundPalletManifestPanel } from "./_components/OutboundPalletManifestPanel";
import { getOutboundPalletBoard } from "@/lib/db/queries/withdrawals";
import { attestCanonicalOutboundLine, stageCanonicalOutboundPallets, verifyCanonicalOutboundPallet, openCanonicalOutboundDiscrepancy, recordCanonicalOutboundSourceRecount, resolveCanonicalOutboundSourceDiscrepancy, applyCanonicalOutboundPhysicalDisposition } from "@/lib/actions/canonical-pallet-pick-dispatch";
import { expiryReviewKey } from "@/lib/inventory/expiry-policy";
import { randomUUID } from "node:crypto";
import { pausePickList, resumePickList } from "@/lib/actions/pick-list-lifecycle";
import { getPalletPickBoard } from "@/lib/db/queries/withdrawals";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ pickListId: string }>;
  searchParams: Promise<{
    result?: string;
    reason?: string;
    barcode?: string;
    shortageReported?: string;
  }>;
}

export default async function DispatchConfirmationPage({
  params,
  searchParams,
}: PageProps) {
  const { pickListId } = await params;
  const { result, reason: reasonParam, barcode: barcodeParam } = await searchParams;

  const resolver = await createPageResolver();

  // Gate: dispatch.execute — floor staff / warehouse operator capability.
  // Floor-style forbidden: dark navy surface, no redirect loop.
  const permResult = await requirePermission(resolver, "dispatch.execute");
  if (permResult.kind !== "authorized") {
    return (
      <div data-surface="floor" className="flex min-h-screen flex-col items-center justify-center bg-surface-white px-4">
        <p className="font-heading text-headline-md text-on-surface">
          Access denied
        </p>
        <p className="mt-2 font-body text-body-md text-text-grey">
          You do not have permission to dispatch pick lists.
        </p>
        <Link
          href="/outgoing"
          aria-label="Back to Outgoing"
          className="mt-6 inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
        >
          <ArrowLeft size={20} aria-hidden="true" />
          <span>Back to Outgoing</span>
        </Link>
      </div>
    );
  }

  const pickList = await getPickList(db, pickListId);
  if (!pickList) {
    notFound();
  }
  // Allocated lists belong to the To Pick queue. Keep the approval gate out
  // of the dispatch surface so this route can only be used after approval.
  if (pickList.status === "allocated") {
    redirect(`/pick-lists/${pickListId}/pick`);
  }

  async function handlePausePickList(formData: FormData): Promise<void> {
    "use server";
    const paused = await pausePickList(await createPageResolver(), pickListId, String(formData.get("reason") ?? ""));
    if (!paused.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(paused.code)}`);
    redirect(`/pick-lists/${pickListId}/dispatch?result=paused`);
  }

  async function handleResumePickList(): Promise<void> {
    "use server";
    const resumed = await resumePickList(await createPageResolver(), pickListId);
    if (!resumed.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(resumed.code)}`);
    redirect(`/pick-lists/${pickListId}/dispatch?result=resumed`);
  }

  if (pickList.pausedAt) return <main data-surface="floor" className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-surface-white px-4 py-5 text-on-surface sm:px-6">
    <Link href="/outgoing" className="inline-flex min-h-14 w-fit items-center gap-2 rounded-lg px-2 font-label text-body-md font-semibold text-brand-navy"><ArrowLeft size={18} aria-hidden="true" />Back to Outgoing</Link>
    <section role="status" className="mt-5 rounded-2xl border border-status-pending/40 bg-status-pending/10 p-5"><h1 className="font-heading text-headline-lg font-bold">Pick list paused</h1><p className="mt-2 font-body text-body-md">Reservations remain held. Picking and dispatch actions are unavailable until the list is resumed.</p><p className="mt-2 font-body text-body-md"><strong>Reason:</strong> {pickList.pauseReason || "No reason recorded"}</p><form action={handleResumePickList} className="mt-5"><button className="min-h-14 w-full rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Resume pick list</button></form></section>
  </main>;

  const [items, selections, outboundPallets, inspectionLocations, pickBoard] = await Promise.all([
    getPickListItems(db, pickListId),
    getPickUnitSelections(db, pickListId),
    getOutboundPalletBoard(db, pickListId),
    db.select({ id: locations.id, label: locations.label }).from(locations).where(and(eq(locations.isActive, true), eq(locations.locationType, "inspection"), isNotNull(locations.label))),
    getPalletPickBoard(db, pickListId),
  ]);
  const pickReadiness = evaluatePalletPickReadiness(pickBoard.map((entry) => ({ pickListItemId: entry.pickListItemId, itemCode: entry.customerItemCode, itemName: entry.itemName, palletId: entry.palletId, status: entry.status, reservedCartons: entry.allocatedCartons, pickedCartons: entry.pickedCartons, releasedCartons: entry.releasedCartons, reservedUnits: entry.allocatedUnits, pickedUnits: entry.pickedUnits })), [...new Map(pickBoard.map((entry) => [entry.pickListItemId, { id: entry.pickListItemId, itemCode: entry.customerItemCode, qty: entry.demandQty }])).values()]);
  const selectionCountByLine = new Map<string, number>();
  for (const selection of selections) {
    if (selection.pickListItemId) selectionCountByLine.set(selection.pickListItemId, (selectionCountByLine.get(selection.pickListItemId) ?? 0) + 1);
  }

  const partyRows = (await db
    .select({ id: parties.id, name: parties.name })
    .from(parties)
    .where(eq(parties.id, pickList.endCustomerPartyId))
    .limit(1)) as Array<{ id: string; name: string }>;
  const partyName = partyRows[0]?.name ?? (pickList.flowType === "vmi" ? "Unknown End Customer" : "Unknown Customer");

  const alreadyDispatched = pickList.status === "dispatched";
  const cancelled = pickList.status === "cancelled";
  const expiryBlocked = items.some((line) => !evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).eligible);
  const expiryReviewLines = items.filter((line) => evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).requiresAcknowledgement)
    .map((line) => ({ itemId: line.itemId, lotId: line.lotId, lotNumber: line.lotNumber, locationId: line.locationId, qty: line.qty,
      expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy!, expiryPolicyVersion: line.expiryPolicyVersion! })) satisfies ExpiryReviewLine[];

  const totalLines = items.length;
  const totalRequiredBoxes = items.reduce((sum, item) => sum + item.numberOfBoxes, 0);
  const selectedBoxCount = selections.length;
  const scanReady = pickList.status === "picked";
  const activeItem = scanReady
    ? items.find((item) => (selectionCountByLine.get(item.id) ?? 0) < item.numberOfBoxes)
    : undefined;
  const remainingLineCount = items.filter(
    (item) => (selectionCountByLine.get(item.id) ?? 0) < item.numberOfBoxes,
  ).length;
  const allLinesVerified = scanReady && items.length > 0 && remainingLineCount === 0;

  async function handleBoxScan(formData: FormData): Promise<void> {
    "use server";
    const barcode = String(formData.get("barcode") ?? "").trim();
    const actionResolver = await createPageResolver();
    const scanResult = await selectPickUnit(
      actionResolver,
      pickListId,
      barcode,
    );
    if (!scanResult.ok) {
      redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(scanResult.errors[0] ?? "unable_to_select_box")}&barcode=${encodeURIComponent(barcode)}`);
    }
    redirect(`/pick-lists/${pickListId}/dispatch?result=scanned`);
  }

  async function handleReportShortage(formData: FormData): Promise<void> {
    "use server";
    const pickListItemId = String(formData.get("shortageLineId") ?? "");
    const actualFoundQty = Number(formData.get("actualFoundQty") ?? 0);
    const actionResolver = await createPageResolver();
    const shortageResult = await reportLocationShortage(actionResolver, {
      pickListId,
      pickListItemId,
      actualFoundQty,
    });
    if (!shortageResult.ok) {
      redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(shortageResult.error ?? "shortage_failed")}`);
    }
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    redirect(`/pick-lists/${pickListId}/dispatch?shortageReported=true`);
  }

  // Inline server action — executes Stage 2 dispatch.
  // design.md §7: atomically decrements qty_remaining, releases qty_committed,
  // transitions commitment → executed, inserts immutable pick transaction,
  // transitions pick_list → dispatched, triggers AR generation.
  // On success: redirects to /outgoing (floor user returns to queue).
  // Non-fatal doc-generation failure does not roll back the stock movement (R8.5).
  async function handleDispatch(formData: FormData): Promise<void> {
    "use server";
    const actionResolver = await createPageResolver();
    const dispatchResult = await dispatchPickList(
      actionResolver,
      pickListId,
      items.map((item) => item.id),
      undefined,
      { acknowledged: formData.get("expiryAcknowledged") === "yes", reason: String(formData.get("expiryReason") ?? ""), reviewKey: String(formData.get("expiryReviewKey") ?? "") },
    );
    // A duplicate submit means the first request already completed. Treat it
    // as success for navigation so the operator is never left on a stale
    // dispatch error screen after the stock has moved.
    if (dispatchResult.ok || dispatchResult.errors[0] === "already_dispatched") {
      // Return to outgoing queue — dispatch is complete.
      revalidatePath("/outgoing");
      redirect("/outgoing");
    }
    redirect(
      `/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(
        dispatchResult.errors[0] ?? "dispatch_failed",
      )}`,
    );
  }

  async function handleExpiryRecovery(formData: FormData): Promise<void> {
    "use server";
    const recovery = await releaseExpiryBlockedPickList(await createPageResolver(), pickListId,
      String(formData.get("recoveryReason") ?? ""), formData.get("physicallyReturned") === "yes");
    if (!recovery.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(recovery.errors[0])}`);
    revalidatePath("/inventory");
    revalidatePath("/outgoing");
    redirect(`/pick-lists/${pickListId}/dispatch?result=released`);
  }

  async function handleStageOutbound(formData: FormData): Promise<void> {
    "use server";
    if (formData.get("sourcePalletGroupingConfirmed") !== "yes") redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=outbound_grouping_required`);
    const staged = await stageCanonicalOutboundPallets(await createPageResolver(), pickListId, randomUUID());
    if (!staged.ok) redirect(`/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(staged.code)}`);
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    redirect(`/pick-lists/${pickListId}/dispatch`);
  }

  async function handleOutboundScan(palletId: string) {
    "use server";
    const scan = await verifyCanonicalOutboundPallet(await createPageResolver(), pickListId, palletId);
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    return scan.ok
      ? { ok: true, message: `Pallet ${scan.palletId} verified against its manifest.`, nextAction: "Count each listed item and lot on this pallet." }
      : { ok: false, message: scan.message, nextAction: scan.nextAction };
  }

  async function handleOutboundAttestation(_palletId: string, manifestLineId: string, observedCartons: number, reason: string) {
    "use server";
    const saved = await attestCanonicalOutboundLine(await createPageResolver(), pickListId, manifestLineId, observedCartons, reason);
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    return saved.ok
      ? { ok: true, message: saved.observationState === "matched" ? "Physical count matches the frozen manifest." : "Count recorded. Dispatch remains blocked until a recount matches the frozen manifest.", nextAction: saved.observationState === "matched" ? "Continue with the next item and lot." : "Recount the item and lot, then record the confirmed picked quantity." }
      : { ok: false, message: saved.message, nextAction: saved.nextAction };
  }

  async function handleOpenSourceDiscrepancy(manifestLineId: string, manifestSourceId: string, condition: "missing" | "damaged" | "wrong_lot" | "extra", reason: string, operationRequestId: string) {
    "use server";
    const saved = await openCanonicalOutboundDiscrepancy(await createPageResolver(), { pickListId, manifestLineId, manifestSourceId, operationRequestId, condition, reason });
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    return saved.ok ? { ok: true, message: "Exact source-pallet discrepancy opened.", nextAction: "Record a same-source recount. Dispatch remains blocked until independent review and supported resolution.", discrepancyId: saved.discrepancyId, approvalRequestId: saved.approvalRequestId } : { ok: false, message: saved.message, nextAction: saved.nextAction };
  }

  async function handleSourceRecount(discrepancyId: string, counts: { goodCartons: number; pickedCartons: number; damagedCartons: number; missingCartons: number }, reason: string, operationRequestId: string) {
    "use server";
    const saved = await recordCanonicalOutboundSourceRecount(await createPageResolver(), { pickListId, discrepancyId, operationRequestId, ...counts, reason });
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    return saved.ok ? { ok: true, message: "Source-pallet recount recorded for independent review.", nextAction: "Open the recovery approval and ask a distinct supervisor to review it.", discrepancyId: saved.discrepancyId, approvalRequestId: saved.approvalRequestId } : { ok: false, message: saved.message, nextAction: saved.nextAction };
  }

  async function handleSourceResolution(discrepancyId: string, reason: string, operationRequestId: string) {
    "use server";
    const saved = await resolveCanonicalOutboundSourceDiscrepancy(await createPageResolver(), { pickListId, discrepancyId, operationRequestId, reason });
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    return saved.ok ? { ok: true, message: "Exact source discrepancy resolved with no stock quantity change.", nextAction: "Refresh the manifest and continue dispatch verification.", discrepancyId: saved.discrepancyId } : { ok: false, message: saved.message, nextAction: saved.nextAction };
  }

  async function handleApplyPhysicalDisposition(discrepancyId: string, approvalId: string, version: number, locationId: string | null, reason: string, operationRequestId: string) {
    "use server";
    const saved = await applyCanonicalOutboundPhysicalDisposition(await createPageResolver(), { discrepancyId, approvalRequestId: approvalId, expectedVersion: version, operationRequestId, inspectionLocationId: locationId, reason });
    revalidatePath(`/pick-lists/${pickListId}/dispatch`);
    return saved.ok ? { ok: true, message: "Approved source disposition recorded.", nextAction: "Continue with remaining good cartons and the approved alternate." } : { ok: false, message: saved.message, nextAction: saved.nextAction };
  }

  async function handleConfirmPalletDispatch(acknowledgement?: { acknowledged: boolean; reason: string; reviewKey: string }) {
    "use server";
    const result = await dispatchPickList(await createPageResolver(), pickListId, items.map((item) => item.id), undefined, acknowledgement);
    if (result.ok || result.errors[0] === "already_dispatched") {
      revalidatePath("/outgoing");
      redirect("/outgoing");
    }
    return { ok: false, message: "Dispatch was not confirmed.", nextAction: `Resolve ${result.errors[0] ?? "the dispatch issue"} and retry.` };
  }

  // Do not show a stale error query alongside the authoritative dispatched
  // state. This can happen when a duplicate request follows a successful one.
  const dispatchError = result === "error" && !alreadyDispatched;
  const errorReason = reasonParam ?? "";
  const isDispatchError = dispatchError;

  if (pickList.status === "picked" && !alreadyDispatched && !cancelled) {
    const allLines = items.length > 0;
    const palletFlowError = errorReason === "pallet_pick_incomplete" || errorReason === "pick_incomplete" ? "One or more source allocations still have cartons reserved or an unresolved pick exception." : errorReason === "pallet_demand_mismatch" || errorReason === "demand_mismatch" ? "Picked quantities do not reconcile to the committed item demand." : errorReason === "outbound_grouping_required" ? "Confirm the physical outbound pallet grouping before creating Pallet IDs." : errorReason === "outbound_pallet_unverified" ? "Scan every outbound Pallet ID before dispatch." : errorReason === "outbound_manifest_mismatch" || errorReason === "manifest_mismatch" ? "The outbound manifest does not match the confirmed source allocations." : errorReason === "network_restricted" ? "Connect to the approved warehouse network before continuing." : errorReason ? `The dispatch action failed (${errorReason}). Review the current pick and manifest state before retrying.` : null;
    return <main data-surface="floor" className="mx-auto flex min-h-screen w-full max-w-5xl flex-col bg-surface-white px-4 py-5 pb-28 text-on-surface sm:px-6">
      <Link href={`/pick-lists/${pickListId}/pick/pallets`} className="inline-flex min-h-14 w-fit items-center gap-2 rounded-lg px-2 font-label text-body-md font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy"><ArrowLeft size={18} aria-hidden="true" />Pallet picking</Link>
      <header className="mt-3 border-b border-outline-variant/40 pb-4"><h1 className="font-heading text-headline-lg font-bold">Outbound pallet dispatch</h1><p className="mt-1 font-mono text-body-md">{pickList.pickListNumber}</p><p className="mt-2 font-body text-body-md text-text-grey">Customer item code remains the demand identifier. Review the item, lot, source location, source Pallet ID, and quantity on the outbound manifest.</p></header>
      <nav aria-label="Dispatch steps" className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-white p-3"><ol className="grid grid-cols-2 gap-2"><li aria-current={!outboundPallets.length || outboundPallets.some((pallet) => pallet.status !== "verified") ? "step" : undefined} className="rounded-lg bg-surface-light-grey/50 p-3 font-label text-body-md font-semibold">1. Scan outbound pallets</li><li aria-current={outboundPallets.length > 0 && outboundPallets.every((pallet) => pallet.status === "verified") ? "step" : undefined} className="rounded-lg bg-surface-light-grey/50 p-3 font-label text-body-md font-semibold">2. Confirm dispatch</li></ol></nav>
      {palletFlowError && <div role="alert" className="mt-5 rounded-xl border border-error/40 bg-error/5 p-4"><p className="font-label text-body-md font-bold">Dispatch is blocked</p><p className="mt-1 font-body text-body-md">{palletFlowError} Return to Pallet picking to finish or resolve the source allocation, then retry.</p></div>}
      {(result === "paused" || result === "resumed") && <p role="status" className="mt-4 rounded-xl border border-status-available/40 bg-status-available/5 p-3 font-body text-body-md">{result === "paused" ? "Pick list paused. Reservations remain held while work is stopped." : "Pick list resumed. Source allocations were rechecked before continuing."}</p>}
      <details className="mt-5 rounded-xl border border-outline-variant/50 bg-surface-white p-4"><summary className="min-h-11 cursor-pointer font-label text-body-md font-semibold">Pause this pick list</summary><form action={handlePausePickList} className="mt-3"><label className="block font-label text-label-md font-semibold">Reason<textarea name="reason" required maxLength={1000} className="mt-2 min-h-20 w-full rounded-xl border border-outline-variant bg-surface-white p-3 font-body text-body-md focus-visible:outline-2 focus-visible:outline-brand-navy" /></label><button className="mt-3 min-h-14 w-full rounded-xl border border-outline-variant px-4 font-label text-body-md font-semibold focus-visible:outline-2 focus-visible:outline-brand-navy">Pause pick list</button></form></details>
      {expiryBlocked && <section role="alert" className="mt-5 rounded-xl border border-status-held/40 bg-status-held/5 p-4"><h2 className="font-label text-body-md font-bold">Stock cannot be released</h2><p className="mt-1 font-body text-body-md">At least one lot is blocked by its expiry or availability policy. No inventory will be dispatched.</p><form action={handleExpiryRecovery} className="mt-4 space-y-3"><label className="flex min-h-14 items-start gap-3 font-body text-body-md"><input type="checkbox" name="physicallyReturned" value="yes" required className="mt-1 h-5 w-5" />I have accounted for and returned any physically picked quantities.</label><label className="block font-label text-body-md font-semibold">Reason<textarea name="recoveryReason" required maxLength={1000} className="mt-1 min-h-20 w-full rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md" /></label><button className="min-h-14 w-full rounded-xl border border-outline-variant px-4 font-label text-body-md font-semibold">Release reservations and review replacement stock</button></form></section>}
      {!outboundPallets.length ? <section className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-white p-4"><h2 className="font-heading text-title-md font-bold">Outbound pallet grouping</h2>{!pickReadiness.ready ? <><p className="mt-2 font-body text-body-md text-text-grey">Complete each physical source pick before outbound grouping.</p><ul className="mt-2 space-y-1">{pickReadiness.incomplete.map((entry, index) => <li key={`${entry.palletId}-${entry.itemCode}-${index}`} className="font-body text-body-sm text-on-surface"><strong>{entry.palletId}</strong> · {entry.itemCode} · {entry.remainingCartons} cartons remain</li>)}</ul><Link href={`/pick-lists/${pickListId}/pick/pallets`} className="mt-3 inline-flex min-h-12 items-center rounded-lg border border-brand-navy px-4 font-label text-body-md font-semibold text-brand-navy">Return to pallet picking</Link></> : <><form action={handleStageOutbound} className="mt-3 space-y-3"><label className="flex min-h-12 items-start gap-3 font-body text-body-md"><input type="checkbox" name="sourcePalletGroupingConfirmed" value="yes" required className="mt-1 h-5 w-5" />I grouped the picked cartons by their source pallets and attached each outbound Pallet ID.</label><p className="font-body text-body-sm text-text-grey">This records the known physical grouping, then freezes the picked item, lot, source and carton quantities for scanning.</p><button disabled={!allLines} className="min-h-14 w-full rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:opacity-50">Prepare outbound pallets</button></form></>}</section>
        : expiryBlocked ? <p className="mt-5 rounded-xl border border-outline-variant/50 bg-surface-white p-4 font-body text-body-md">Outbound pallet verification and dispatch remain unavailable until the blocked expiry reservation is resolved.</p> : <section className="mt-5"><OutboundPalletManifestPanel pickListNumber={pickList.pickListNumber} pallets={outboundPallets} inspectionLocations={inspectionLocations.filter((location): location is typeof location & { label: string } => location.label !== null)} onScan={handleOutboundScan} onAttest={handleOutboundAttestation} onOpenSourceDiscrepancy={handleOpenSourceDiscrepancy} onRecountSourceDiscrepancy={handleSourceRecount} onResolveSourceDiscrepancy={handleSourceResolution} onApplyPhysicalDisposition={handleApplyPhysicalDisposition} onConfirmDispatch={handleConfirmPalletDispatch} expiryAcknowledgementRequired={expiryReviewLines.length > 0} expiryReviewKey={expiryReviewKey(expiryReviewLines)} /></section>}
    </main>;
  }

  // Derive inventory model badge color from flowType value.
  const flowTypeBadgeClass =
    pickList.flowType === "vmi"
      ? "bg-status-pending/20 text-status-pending"
      : pickList.flowType === "trading"
        ? "bg-status-available/20 text-status-available"
        : "bg-status-neutral/20 text-status-neutral";

  return (
    // Floor screen: solid bg-surface-white, no glassmorphism, 16px padding.
    // ui-ux-design-plan.md §4: floor screens use 16px page padding.
    <div data-surface="floor" className="flex min-h-screen flex-col bg-surface-white">

      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="sticky top-0 z-10 border-b border-outline-variant/30 bg-surface-white px-4 py-3 shadow-xs">
        <div className="mx-auto w-full max-w-5xl">
          <Link
            href="/outgoing"
            aria-label="Back to Outgoing"
            className="mb-2 inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
          >
            <ArrowLeft size={20} aria-hidden="true" />
            <span>Back to Outgoing</span>
          </Link>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              {/* Compact heading scale consistent with other floor flows. */}
              <h1 className="font-heading text-headline-sm font-extrabold text-on-surface">
                Dispatch
              </h1>
              {/* Pick list reference — Roboto Mono, secondary text */}
              <p className="font-mono text-mono-md text-text-grey">
                {pickList.pickListNumber}
              </p>
            </div>
          </div>
          {/* Pick-verification progress counter */}
          {!alreadyDispatched && (
            <div className="text-right">
              <span className="font-mono text-body-md font-bold text-on-surface">
                {items.filter((item) => (selectionCountByLine.get(item.id) ?? 0) >= item.numberOfBoxes).length} / {totalLines} lines verified
              </span>
              <span className="block font-body text-body-md text-text-grey">
                ({selectedBoxCount} / {totalRequiredBoxes} committed boxes confirmed)
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Main content (scrollable) ─────────────────────────────────────── */}
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5 pb-8">

        {/* Updated Banner */}
        {result === "updated" && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3 flex items-center gap-3 rounded-xl bg-status-available/15 border border-status-available/40 px-4 py-3"
          >
            <CheckCircle2 size={22} className="shrink-0 text-status-available" aria-hidden="true" />
            <div>
              <p className="font-heading text-body-md font-bold text-on-surface">Pick List Updated</p>
              <p className="mt-0.5 font-body text-body-md text-text-grey">
                Line quantities, SPQ, and package counts updated. Review the list before dispatch.
              </p>
            </div>
          </div>
        )}

        {/* Already dispatched state */}
        {alreadyDispatched && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3 rounded-xl bg-status-available/20 border border-status-available/40 px-4 py-4"
          >
            <p className="font-heading text-headline-sm font-bold text-on-surface">
              Already Dispatched
            </p>
            <p className="mt-1 font-body text-body-md text-text-grey">
              This pick list has already been dispatched.
            </p>
          </div>
        )}

        {/* Dispatch error feedback (non-scan errors: e.g. already_dispatched, not_found) */}
        {isDispatchError && (
          <div
            role="alert"
            aria-live="assertive"
            className="mb-3 flex items-start gap-2 rounded-xl bg-status-held/20 border border-status-held/40 px-4 py-4"
          >
            <AlertTriangle
              size={24}
              strokeWidth={2}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-status-held"
            />
            <div>
              <p className="font-heading text-headline-sm font-bold text-on-surface">
                Dispatch Failed
              </p>
              <p className="mt-1 font-body text-body-md text-text-grey">
                {errorReason === "already_dispatched"
                  ? "This pick list was already dispatched."
                  : errorReason === "not_found"
                    ? "Pick list not found. Contact a supervisor."
                    : errorReason === "commitment_expired"
                      ? "Pick list no longer active — return to queue."
                      : errorReason === "location_unavailable"
                        ? "A pick location is no longer active storage. No stock was dispatched. Refresh the pick list and ask a supervisor to review it."
                      : errorReason === "invalid_transition"
                        ? "This pick list or reservation is no longer dispatchable. Refresh the page and review the current status."
                        : errorReason === "shortage_after_selection"
                          ? "This line already has selected boxes. Complete or reset the selection before reporting a shortage."
                          : errorReason === "shortage_quantity_exceeds_requested"
                            ? "The found quantity cannot exceed the quantity reserved on this pick list."
                            : errorReason === "stale_record"
                              ? "This record changed in another session. Refresh to see the current state."
                              : errorReason === "wrong_item_or_lot_qr"
                        ? "This QR does not match an unfinished item or lot on this Pick List."
                          : errorReason === "network_restricted"
                          ? "Dispatch is restricted to the configured warehouse network. Connect to approved warehouse Wi-Fi and try again; no stock was moved."
                          : errorReason === "line_complete"
                          ? "This item has already reached its required box count. Continue with the next line."
                          : "We could not confirm dispatch. Refresh the pick list and ask a supervisor for help if this continues."}
              </p>
            </div>
          </div>
        )}

        {/* ── Summary card ─────────────────────────────────────────────── */}
        {/* Floor card: solid bg-surface-white, no glassmorphism.          */}
        <div className="mb-3 rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-2 sm:p-5">
          {/* Party name — Fira Sans SemiBold heading, floor minimum text */}
          <div className="flex items-start gap-3">
            <Truck
              size={24}
              strokeWidth={2}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-text-grey"
            />
            <div className="min-w-0">
              <p className="font-heading text-headline-sm font-semibold text-on-surface">
                {partyName}
              </p>
              <div className="mt-1 flex items-center gap-2">
                {/* Inventory model badge — color + text per §1.3, icon ensures non-color signal */}
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 font-label text-body-md uppercase tracking-wide ${flowTypeBadgeClass}`}
                >
                  {pickList.flowType.toUpperCase()}
                </span>
                <span className="font-body text-body-md text-text-grey">
                  {items.length} items
                </span>
              </div>
            </div>
          </div>

          {/* Items list — one per card, scan status indicator per item.
              ui-ux-design-plan.md §9: floor tables are a fail case — card list. */}
          <div className="mt-4">
            <PickListInteractiveChecklist
              items={items}
              selectionCountByLine={Object.fromEntries(selectionCountByLine.entries())}
              alreadyDispatched={alreadyDispatched}
              pickListId={pickListId}
              reportShortageAction={handleReportShortage}
            />
          </div>
        </div>

        <DispatchDiscrepancyClient
          pickListId={pickListId}
          pickListNumber={pickList.pickListNumber}
          isError={dispatchError}
          reason={errorReason}
          scannedBarcode={barcodeParam}
        />

        {!alreadyDispatched && scanReady && activeItem && (
          <section className="mb-3 rounded-2xl border border-brand-blue/30 bg-brand-blue/5 p-4">
            <div className="flex items-start gap-3"><ScanLine size={24} className="mt-0.5 shrink-0 text-brand-navy" aria-hidden="true" /><div><h2 className="font-heading text-headline-sm font-bold text-on-surface">Scan QR for dispatch</h2><p className="mt-1 font-body text-body-md text-text-grey">Scan one carton, item, or lot QR on this Pick List. The matching unfinished location line is verified automatically. Next: {activeItem.itemCode} · Lot {activeItem.lotNumber} · {activeItem.locationLabel}.</p></div></div>
            <OfflineDispatchScanForm
              action={handleBoxScan}
              pickListId={pickListId}
              lines={items.map((item) => ({
                id: item.id,
                itemCode: item.itemCode,
                itemBarcode: item.itemBarcode,
                lotId: item.lotId,
                lotNumber: item.lotNumber,
                locationId: item.locationId,
                locationLabel: item.locationLabel,
                numberOfBoxes: item.numberOfBoxes,
                selectedCount: selectionCountByLine.get(item.id) ?? 0,
              }))}
            />
          </section>
        )}

        {/* ── Optional fields ──────────────────────────────────────────── */}
        {/* Vehicle/driver reference and notes — optional, floor style.
            h-14 (56px) floor input touch target per §3. */}
        {!alreadyDispatched && (
          <div className="mb-3 space-y-3">
            <div>
              <label
                htmlFor="vehicle-ref"
                className="mb-1.5 block font-body text-body-md text-text-grey"
              >
                Vehicle / driver reference{" "}
                <span className="text-status-neutral">(optional)</span>
              </label>
              <input
                id="vehicle-ref"
                type="text"
                name="vehicleRef"
                autoComplete="off"
                className="h-14 w-full rounded-xl border border-outline-variant/30 bg-surface-white px-4 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                placeholder="e.g. TRK-221 / John Smith"
              />
            </div>
            <div>
              <label
                htmlFor="dispatch-notes"
                className="mb-1.5 block font-body text-body-md text-text-grey"
              >
                Notes{" "}
                <span className="text-status-neutral">(optional)</span>
              </label>
              <textarea
                id="dispatch-notes"
                name="notes"
                rows={2}
                className="w-full resize-none rounded-xl border border-outline-variant/30 bg-surface-white px-4 py-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                placeholder="Any handoff notes…"
              />
            </div>
          </div>
        )}

        {/* ── Final-action notice ──────────────────────────────────────── */}
        {/* §1.3: status-held (semantic warning) + icon ensures non-color signal */}
        {!alreadyDispatched && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-status-held/30 bg-status-held/10 px-4 py-3">
            <AlertTriangle
              size={24}
              strokeWidth={2}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-status-held"
            />
            <p className="font-body text-body-md text-on-surface">
              Scan one matching QR for each committed location line. Each scan confirms that line&apos;s full box quantity. Dispatch is final and deducts all listed quantities.
            </p>
          </div>
        )}
      </div>

      {/* One matching QR verifies each committed location line before final dispatch. */}
      {expiryBlocked && !cancelled && !alreadyDispatched && <section role="alert" className="mx-auto my-4 w-full max-w-5xl rounded-xl border border-status-held/40 bg-status-held/5 p-4 text-base">
        <h2 className="font-semibold">Stock cannot be released</h2>
        <p>A lot is past expiry under a blocking policy, held, or unavailable. Review the affected material before continuing. Expiry-blocked reservations can be released below.</p>
        <form action={handleExpiryRecovery} className="mt-3 space-y-3">
          <p>Release cancels this entire pick list and frees its reservations. Physical on-hand quantities remain unchanged. Create and review a replacement draft using the original demand.</p>
          <label className="flex min-h-14 items-center gap-2 font-body text-body-md"><input type="checkbox" name="physicallyReturned" value="yes" required className="h-5 w-5" />I have accounted for and returned any physically picked cartons.</label>
          <label className="block font-body text-body-md">Reason<textarea name="recoveryReason" required maxLength={1000} className="mt-1 block min-h-14 w-full rounded-lg border border-outline-variant bg-surface-white p-3 text-body-md focus-visible:outline-2 focus-visible:outline-primary" /></label>
          <OnlineOnlySubmitButton type="submit" className="min-h-16 w-full rounded-xl bg-primary p-3 font-semibold text-white">Release reservations and review replacement stock</OnlineOnlySubmitButton>
        </form>
      </section>}
      {cancelled && <section role="status" className="mx-auto my-4 w-full max-w-5xl rounded-xl border p-4 font-body text-body-md"><h2 className="font-semibold">Reservations released</h2><p>This pick list is cancelled. Review the original quantities below and create a replacement from eligible stock.</p><Link href={`/inventory?tab=pick-lists&replacementFor=${pickListId}`} className="inline-flex min-h-14 items-center underline">Review replacement stock</Link></section>}
      {!alreadyDispatched && !cancelled && (
        <div className="sticky bottom-0 border-t border-outline-variant/30 bg-surface-white px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4 shadow-elevation-2">
          <div className="mx-auto w-full max-w-5xl">
            {totalLines > 0 ? (
              <form action={handleDispatch}>
                <ExpiryAcknowledgementFields lines={expiryReviewLines} />
                <OnlineOnlySubmitButton
                  type="submit"
                  disabled={!scanReady || !allLinesVerified || expiryBlocked}
                  className="flex h-16 w-full items-center justify-center gap-2 rounded-xl bg-primary font-label text-body-md uppercase tracking-wide text-surface-white focus:outline-hidden focus:ring-2 focus:ring-brand-navy focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 motion-safe:active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100"
                >
                  <Truck size={24} strokeWidth={2} aria-hidden="true" />
                  {allLinesVerified
                      ? "Confirm Dispatch"
                      : `Scan ${remainingLineCount} More ${remainingLineCount === 1 ? "Line" : "Lines"}`}
                </OnlineOnlySubmitButton>
              </form>
            ) : (
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="flex h-16 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-surface-light-grey font-label text-body-md uppercase tracking-wide text-status-neutral"
              >
                <Truck size={24} strokeWidth={2} aria-hidden="true" />
                No Items to Dispatch
              </button>
            )}
          </div>
        </div>
      )}

      {/* Post-dispatch navigation back to queue */}
      {alreadyDispatched && (
        <div className="sticky bottom-0 border-t border-outline-variant/30 bg-surface-white px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4 shadow-elevation-2">
          <div className="mx-auto w-full max-w-5xl">
            <Link
              href="/outgoing"
              className="flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-primary font-label text-body-md font-bold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-safe:active:scale-[0.97]"
            >
              <ArrowLeft size={20} aria-hidden="true" />
              Return to Outgoing
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
