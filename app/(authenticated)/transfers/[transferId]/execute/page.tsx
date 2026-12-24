// Execute Transfer — floor-priority physical transfer execution screen.
//
// Traceability:
//   specs/11-transfer-and-inspection/design.md §3 (route), §7 (physical execution/commit)
//   specs/11-transfer-and-inspection/requirements.md R2.1–R2.3
//   specs/00-steering/ui-ux-design-plan.md §3 (floor surface rules — mobile-first
//     base styles, NO glassmorphism, active: press not hover:, one primary action,
//     primary action in bottom third full-width, 64px minimum touch targets),
//     §6 (solid bg-surface-white — no backdrop-blur-sm on floor), §1.5 (AAA contrast
//     for time-critical text), §2 (no text below 16px on floor),
//     §8 (no backdrop-blur, animation constraints), §9 (card-based list not table)
//
// Surface: FLOOR. Designed at 375px viewport first. No glassmorphism.
// Permission gate: transfer.execute
//
// Completion uses the scan-verified atomic stock movement command. A status
// update alone cannot confirm a transfer.

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getTransferRequest } from "@/lib/db/queries/transfers";
import { completeTransfer } from "@/lib/actions/transfers";
import { locations } from "@/lib/db/schema/locations";
import { displayLocationLabel } from "@/lib/location-map/label";
import { and, asc, eq } from "drizzle-orm";
import type { TransferLineRow } from "@/lib/db/queries/transfers";
import {
  ArrowRight,
  Check,
  AlertTriangle,
  AlertCircle,
} from "@/components/ui/icons";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { SearchableSelect } from "@/components/ui/SearchableSelect";

// ─── Error reason → plain language ──────────────────────────────────────────

function getExecuteErrorMessage(reason: string): string {
  switch (reason) {
    case "forbidden":
      return "You do not have permission to execute transfers.";
    case "not_found":
      return "Transfer request not found.";
    case "invalid_status":
      return "This transfer cannot be executed in its current state.";
    case "completion_requires_scan_commit":
      return "Transfer completion is unavailable until both location labels and the source Pallet ID are verified. No stock was moved.";
    case "both_locations_required":
      return "Choose both the source and destination location labels before completing the transfer.";
    case "source_pallet_required":
      return "Scan or enter the source Pallet ID before completing the transfer.";
    case "source_pallet_mismatch":
      return "The scanned Pallet ID is not active at the requested source location. Check the pallet label and source location.";
    case "source_pallet_content_mismatch":
      return "The transfer lines do not match the scanned pallet contents. No stock was moved. Review the item and lot lines.";
    case "pallet_split_requires_movement_support":
      return "This transfer does not account for the full contents of the scanned pallet. No stock was moved; ask a supervisor to review a physical split.";
    case "pallet_carton_records_mismatch":
      return "The pallet contents and available carton records do not match. No stock was moved; ask a supervisor to review the source pallet.";
    case "pallet_movement_migration_required":
      return "Pallet movement recording is not available yet. No stock was moved. Ask a supervisor to review the transfer.";
    case "location_scan_mismatch":
      return "The selected source or destination does not match this transfer. Choose the expected location labels and try again.";
    case "location_unavailable":
      return "The source or destination is no longer active storage. No stock was moved. Ask a supervisor to review the transfer.";
    case "destination_capacity_exceeded":
      return "The destination does not have enough CBM capacity for this transfer. No stock was moved. Choose another location.";
    case "destination_position_occupied":
      return "The destination already contains stock. Choose an empty storage location for this transfer.";
    case "insufficient_uncommitted_stock":
      return "The source no longer has enough uncommitted stock. Refresh the transfer and ask a supervisor to review it.";
    case "carton_traceability_conflict":
      return "The available stock records do not match the requested transfer quantity. No stock was moved. Ask a supervisor to review the source pallet and lot quantities.";
    case "quantity_not_carton_aligned":
      return "The quantity must match whole cartons for this item. Check the item’s pack size, update the quantity, and try again.";
    case "approval_required":
      return "This transfer needs approval before it can be completed. No stock was moved.";
    case "inspection_not_passed":
      return "The transfer inspection has not passed. No stock was moved; review the inspection before retrying.";
    case "duplicate_lot_line":
      return "This transfer contains the same lot more than once. No stock was moved. Ask a supervisor to correct the transfer lines.";
    case "lot_unavailable":
      return "One or more lots are not available for transfer. No stock was moved.";
    case "stale_record":
      return "This transfer changed in another session. Refresh it before retrying.";
    default:
      return "We could not update this transfer. Refresh the request and review its current status.";
  }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ transferId: string }>;
  searchParams: Promise<{
    result?: string;
    reason?: string;
  }>;
}

export default async function ExecuteTransferPage({
  params,
  searchParams,
}: PageProps) {
  const { transferId } = await params;
  const { result, reason: reasonParam } = await searchParams;

  const resolver = await createPageResolver();

  // Gate: transfer.execute — floor staff / warehouse operator capability.
  const permResult = await requirePermission(resolver, "transfer.execute");
  if (permResult.kind !== "authorized") {
    notFound();
  }

  const transfer = await getTransferRequest(db, transferId);
  if (!transfer) {
    notFound();
  }
  const rawStorageLocations = await db.select({ id: locations.id, label: locations.label })
    .from(locations)
    .where(and(eq(locations.isActive, true), eq(locations.locationType, "storage")))
    .orderBy(asc(locations.label));
  const storageLocations = rawStorageLocations.map((location) => ({
    ...location,
    label: displayLocationLabel(location.label),
  }));
  const sourceLocation = storageLocations.find((location) => location.id === transfer.fromLocationId);
  const destinationLocation = storageLocations.find((location) => location.id === transfer.toLocationId);
  const locationOptions = storageLocations.flatMap((location) =>
    location.label ? [{ value: location.label, label: location.label }] : [],
  );

  async function completeTransferAction(formData: FormData) {
    "use server";
    const currentResolver = await createPageResolver();
    const sourceLocationScan = String(formData.get("sourceLocation") ?? "");
    const destinationLocationScan = String(formData.get("destinationLocation") ?? "");
    const sourcePalletId = String(formData.get("sourcePalletId") ?? "");
    const completion = await completeTransfer(currentResolver, transferId, {
      sourceLocation: sourceLocationScan,
      destinationLocation: destinationLocationScan,
      sourcePalletId,
    });
    if (!completion.ok) {
      redirect(`/transfers/${transferId}/execute?result=error&reason=${encodeURIComponent(completion.reason)}`);
    }
    redirect(`/transfers/${transferId}/execute?result=completed`);
  }

  // Only allow execution when transfer is in_progress.
  const isExecutable = transfer.status === "in_progress";

  const transferMarkedComplete = transfer.status === "completed";
  const transferError = result === "error";
  const errorReason = reasonParam ?? "";

  const totalLines = transfer.lines.length;
  const completedLines = transfer.lines.filter(
    (l: TransferLineRow) => l.status === "completed"
  ).length;

  return (
    // Floor screen: solid bg-surface-light-grey, no glassmorphism, 16px padding.
    // ui-ux-design-plan.md §4: floor screens use 16px page padding.
    <div className="flex min-h-screen flex-col bg-surface-light-grey">
      {/* Top bar — compact, floor-appropriate, brand-navy background */}
      <div className="bg-brand-navy px-4 py-3">
        <div className="flex items-center justify-between">
          <PageBreadcrumb
            backHref={`/transfers/${transferId}`}
            backLabel="Transfer Request"
            currentLabel="Execute Transfer"
            className="mb-0"
          />
          {/* Inventory model badge — Epilogue, floor-visible */}
          <span className="font-label text-body-md text-white/70 uppercase">
            {transfer.flowType.toUpperCase()}
          </span>
        </div>
      </div>

      {/* Main floor content — flex-1, single-column, 16px padding */}
      <div className="flex flex-1 flex-col px-4 py-4">
        {/* Progress header — solid surface, Level 2 shadow per §6 floor rule */}
        <div className="rounded-xl bg-surface-white p-4 shadow-elevation-2">
          <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
            Execute Transfer
          </h1>
          {/* Route — Roboto Mono for location IDs per §9; min 16px on floor per §2 */}
          <div className="mt-2 flex items-center gap-2 font-body text-body-md text-on-surface">
            <span className="font-mono text-mono-md">{sourceLocation?.label ?? transfer.fromLocationId}</span>
            <ArrowRight size={16} className="text-slate-400 shrink-0" aria-hidden="true" />
            <span className="font-mono text-mono-md">{destinationLocation?.label ?? transfer.toLocationId}</span>
          </div>
          {/* Progress — no text below 16px (body-md) on floor screens per §2 */}
          <p className="mt-2 font-body text-body-md text-on-surface">
            <span className="font-mono text-mono-lg font-bold">
              {completedLines} / {totalLines}
            </span>{" "}
            lines completed
          </p>
          {!isExecutable && (
            <div
              role="alert"
              className="mt-3 rounded bg-status-pending px-3 py-2"
            >
              {/* Icon paired with color per §1.3 floor color-blind rule */}
              <p className="flex items-center gap-2 font-body text-body-md text-on-surface">
                <AlertTriangle size={18} className="text-amber-800 shrink-0" aria-hidden="true" />
                This transfer is not in progress. Return to the transfer detail
                to start it first.
              </p>
            </div>
          )}
        </div>

        {/* Execution feedback — full-screen flash equivalent via solid color block.
            ui-ux-design-plan.md §9 §10: scan feedback is a solid color fill,
            not a gradient or blurred overlay. AAA contrast (7:1) for
            time-critical text per §1.5.
            text-on-surface (#0F172A) on status-available (#10B981) → 7.04:1, meets AAA. */}
        {transferMarkedComplete && (
          <div
            role="alert"
            aria-live="assertive"
            // White background + status-available left border — text-on-surface (#0F172A)
            // on white (#FFFFFF) → >15:1, meets AAA (7:1 floor requirement per
            // ui-ux-design-plan.md §1.5). Left border + icon carry the semantic
            // color signal per §1.3 floor color-blind rule.
            className="mt-4 rounded-xl border border-status-available/40 bg-status-available/5 px-4 py-4 shadow-xs"
          >
            <p className="font-heading font-semibold text-headline-md text-on-surface flex items-center gap-2">
              <Check size={22} className="text-status-available" aria-hidden="true" /> Transfer completed
            </p>
            <p className="mt-1 font-body text-body-md text-on-surface">
              The source and destination labels and source Pallet ID were verified. Transfer quantities and the inventory transaction were recorded.
            </p>
          </div>
        )}

        {transferError && (
          <div
            role="alert"
            aria-live="assertive"
            // White background + status-held left border — text-on-surface (#0F172A)
            // on white (#FFFFFF) → >15:1, meets AAA (7:1 floor requirement per
            // ui-ux-design-plan.md §1.5). The left border + icon carry the
            // color-semantic signal per §1.3 floor color-blind rule.
            className="mt-4 rounded-xl border border-status-held/40 bg-status-held/5 px-4 py-4 shadow-xs"
          >
            {/* Icon paired with color per §1.3 floor color-blind rule */}
            <p className="font-heading font-semibold text-headline-md text-on-surface flex items-center gap-2">
              <AlertCircle size={22} className="text-status-held" aria-hidden="true" /> Action Failed
            </p>
            <p className="mt-1 font-body text-body-md text-on-surface">
              {getExecuteErrorMessage(errorReason)}
            </p>
          </div>
        )}

        {/* Transfer lines — card-based list, NOT a table.
            ui-ux-design-plan.md §9: floor tables are a fail case;
            use card-based list, one item per row. */}
        <div className="mt-4 space-y-2">
          {transfer.lines.map((line: TransferLineRow) => {
            const isCompleted = line.status === "completed";
            const qtyRequested = parseFloat(line.qtyRequested) || 0;
            const qtyTransferred = parseFloat(line.qtyTransferred) || 0;
            const progressPct =
              qtyRequested > 0
                ? Math.min(100, Math.round((qtyTransferred / qtyRequested) * 100))
                : 0;

            return (
              <div
                key={line.id}
                // Floor card: solid surface-white, Level 2 shadow, no glassmorphism per §6
                className="rounded-xl bg-surface-white p-4 shadow-elevation-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {/* Lot ID — Roboto Mono per §9, min 16px on floor */}
                    <p className="font-mono text-mono-lg font-bold text-on-surface">
                      {line.lotId}
                    </p>
                    {/* Item ID — Roboto Mono per §9 */}
                    <p className="mt-0.5 font-mono text-mono-md text-on-surface">
                      {line.itemId}
                    </p>
                    {/* Qty progress text — min body-md (16px) per §2 */}
                    <p className="mt-2 font-body text-body-md text-on-surface">
                      {line.qtyTransferred} / {line.qtyRequested} transferred
                      {" "}({progressPct}%)
                    </p>
                    {/* Progress bar — visual aide, not the sole signal (text is primary) */}
                    <div
                      role="progressbar"
                      aria-valuenow={progressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${progressPct}% transferred`}
                      className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-light-grey"
                    >
                      <div
                        className={`h-full rounded-full transition-none ${isCompleted ? "bg-status-available" : "bg-status-pending"}`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                  {/* Completion indicator — icon + color, never color alone per §1.3 */}
                  {isCompleted && (
                    <span
                      aria-label="Line completed"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-status-available text-surface-white font-heading font-bold"
                    >
                      <Check size={20} strokeWidth={3} />
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Search/select location labels by keyboard; the warehouse has no location QR codes. */}
      {isExecutable && !transferMarkedComplete && (
        <div className="sticky bottom-0 bg-brand-navy px-4 pb-6 pt-4 shadow-elevation-2">
          <form action={completeTransferAction} className="space-y-3">
            <input type="hidden" name="transferId" value={transferId} />
            <SearchableSelect
              name="sourceLocation"
              label={`Source location label${sourceLocation?.label ? ` (expected: ${sourceLocation.label})` : ""}`}
              required
              surface="floor"
              options={locationOptions}
              defaultValue={sourceLocation?.label ?? ""}
              placeholder="Search active storage locations"
              emptyText="No active storage locations found"
            />
            <label className="block font-label text-base font-semibold text-surface-white">
              Source Pallet ID
              <span className="mt-1 block text-sm font-normal text-white/80">Scan the pallet label or enter its ID with the keyboard.</span>
              <input
                name="sourcePalletId"
                required
                autoComplete="off"
                inputMode="text"
                aria-label="Source Pallet ID"
                className="mt-2 min-h-14 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-mono text-base text-on-surface"
                placeholder="Scan or enter Pallet ID"
              />
            </label>
            <SearchableSelect
              name="destinationLocation"
              label={`Destination location label${destinationLocation?.label ? ` (expected: ${destinationLocation.label})` : ""}`}
              required
              surface="floor"
              options={locationOptions}
              defaultValue={destinationLocation?.label ?? ""}
              placeholder="Search active storage locations"
              emptyText="No active storage locations found"
            />
            <button type="submit" className="h-16 w-full rounded-xl bg-surface-white font-label text-body-md font-bold text-brand-navy active:scale-[0.98] focus:outline-hidden focus:ring-4 focus:ring-brand-blue">
              Verify locations and Pallet ID, then complete transfer
            </button>
          </form>
        </div>
      )}

      {/* Return navigation for records already marked complete. */}
      {transferMarkedComplete && (
        <div className="sticky bottom-0 bg-brand-navy px-4 pb-6 pt-4 shadow-elevation-2">
          <Link
            href={`/transfers/${transferId}`}
            className="flex h-16 w-full items-center justify-center rounded bg-brand-navy border-2 border-surface-white font-label text-body-md text-surface-white active:scale-[0.97] focus:outline-hidden focus:ring-4 focus:ring-brand-navy"
          >
            Return to Transfer
          </Link>
        </div>
      )}
    </div>
  );
}
