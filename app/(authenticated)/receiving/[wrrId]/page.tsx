// WRR detail — review, action buttons, and item line table.
//
// Traceability:
//   specs/07-incoming-receiving/design.md §3 (route), §4 (state model/commands),
//     §5.2 (scan-line state), §7 (disposition)
//   specs/07-incoming-receiving/requirements.md R2, R7
//   specs/00-steering/ui-ux-design-plan.md §6 (office surface, Level 1 elevation)
//
// Surface: Office. Permission gate: receiving.confirm.
//
// Action buttons are shown conditionally by WRR status:
//   staged_pending_arrival → "Start Receiving"
//   receiving_in_progress  → "Scan / Receive Items" link (per-line commit now
//     happens on the floor scan screen — [wrrId]/receive/page.tsx — per
//     design.md §9's 2026-08-10 per-line-commit reversal; this detail page no
//     longer offers a whole-WRR commit action)
//   confirmed              → "Print Receipt" link

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { eq } from "drizzle-orm";
import { getWrrDocument, getWrrPutawayAllocations } from "@/lib/db/queries/receiving";
import { receivingDiscrepancies } from "@/lib/db/schema/receiving_discrepancies";
import { resolveReceivingDiscrepancy } from "@/lib/actions/receiving-discrepancies";
import { startReceiving, getCiplSignedUrl, cancelWrr } from "@/lib/actions/receiving";
import type { WrrItemRow } from "@/lib/db/queries/receiving";
import { WRRUnitLabelGenerator } from "@/components/barcode/WRRUnitLabelGenerator";
import { FlaskConical, ChevronRight } from "@/components/ui/icons";
import { CiplDocumentLink, type SignedUrlResult } from "./_components/CiplDocumentLink";
import { WrrDetailTabs } from "./_components/WrrDetailTabs";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { DetailCard, DetailPageHeader, DetailSectionHeading } from "@/components/global/DetailPage";
import { boxesToPieces } from "@/lib/inventory/quantities";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDateTime } from "@/lib/user-settings/format";
import { DataTable } from "@/components/tables/DataTable";
import type { ColumnDef } from "@tanstack/react-table";

// ─── Constants ────────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<string, string> = {
  staged_pending_arrival: "STAGED",
  receiving_in_progress: "IN PROGRESS",
  confirmed: "CONFIRMED",
  cancelled: "CANCELLED",
};

const STATUS_CLASSES: Record<string, string> = {
  staged_pending_arrival: "bg-status-pending/10 text-status-pending",
  receiving_in_progress: "bg-status-pending/10 text-status-pending",
  confirmed: "bg-status-available/10 text-status-available",
  cancelled: "bg-status-held/10 text-status-held",
};

const FLOW_LABELS: Record<string, string> = {
  vmi: "VMI",
  trading: "Trading",
  supplies: "Supplies",
};

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ wrrId: string }>;
  searchParams?: Promise<{ startError?: string }>;
}

const START_RECEIVING_ERRORS: Record<string, string> = {
  forbidden: "Your account is not authorized to start receiving.",
  network_restricted: "Receiving is restricted to the configured warehouse Wi‑Fi network.",
  not_found: "This WRR could not be found.",
  invalid_status: "This WRR is no longer waiting to start receiving.",
  stale_record: "The WRR changed before receiving could start. Refresh and try again.",
};

export default async function WrrDetailPage({ params, searchParams }: PageProps) {
  const { wrrId } = await params;
  const startError = (await searchParams)?.startError;
  const resolver = await createPageResolver();

  // Gate: receiving.view — read-only detail/review surface visible to any staff
  // who can view WRRs, not only those who can confirm.
  const permResult = await requirePermission(resolver, "receiving.view");
  if (permResult.kind !== "authorized") {
    notFound();
  }

  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) {
    notFound();
  }

  const putawayAllocations = await getWrrPutawayAllocations(db, wrrId);
  const formatPreferences = await getFormatPreferences();

  // Captured as its own binding (not `wrr.ciplFileUrl` inline) so the two
  // inline "use server" closures below can reference it — TypeScript
  // doesn't retain the `!wrr` early-return's narrowing of `wrr` itself
  // across a hoisted `function` declaration's body.
  const ciplFileUrl = wrr.ciplFileUrl;
  const shortageItems = wrr.items.filter((item) => item.scannedQty < item.cartonCount);
  const totalExpectedCartons = wrr.items.reduce((sum, item) => sum + item.cartonCount, 0);
  const totalReceivedCartons = wrr.items.reduce((sum, item) => sum + item.scannedQty, 0);
  const totalExpectedUnits = wrr.items.reduce((sum, item) => sum + item.expectedQty, 0);
  const totalReceivedUnits = wrr.items.reduce((sum, item) => sum + boxesToPieces(item.scannedQty, item.spq), 0);
  const totalMissingCartons = shortageItems.reduce(
    (sum, item) => sum + Math.max(0, item.cartonCount - item.scannedQty),
    0,
  );
  const totalMissingUnits = shortageItems.reduce(
    (sum, item) => sum + boxesToPieces(Math.max(0, item.cartonCount - item.scannedQty), item.spq),
    0,
  );
  const shortageColumns: ColumnDef<WrrItemRow>[] = [
    { id: "item", header: "Item / Lot", accessorFn: (item) => `${item.itemCode ?? "—"} Lot ${item.lotNumber}`, cell: ({ row }) => <div><span className="block font-mono font-bold">{row.original.itemCode ?? "—"}</span><span className="block text-text-grey">Lot {row.original.lotNumber}</span></div> },
    { id: "expected", header: "Expected", accessorFn: (item) => `${item.expectedQty.toLocaleString()} ${item.uom || "PCS"} (${item.cartonCount} cartons)`, meta: { align: "right" } },
    { id: "posted", header: "Posted", accessorFn: (item) => `${boxesToPieces(item.scannedQty, Number(item.spq) || 1).toLocaleString()} ${item.uom || "PCS"} (${item.scannedQty} cartons)`, meta: { align: "right" } },
    { id: "missing", header: "Missing", accessorFn: (item) => { const cartons = Math.max(0, item.cartonCount - item.scannedQty); return `${boxesToPieces(cartons, Number(item.spq) || 1).toLocaleString()} ${item.uom || "PCS"} (${cartons} cartons)`; }, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono font-bold text-status-held">{String(getValue())}</span> },
  ];
  const shipmentColumns: ColumnDef<WrrItemRow>[] = [
    { accessorKey: "lotNumber", header: "Lot Number", cell: ({ getValue }) => <span className="font-mono font-bold">{String(getValue())}</span> },
    { id: "item", header: "Item Code & SPQ", accessorFn: (item) => `${item.itemCode ?? "—"} SPQ ${Number(item.spq) || 1}`, cell: ({ row }) => <div><span className="block font-mono font-bold text-brand-navy">Dyna-Serv: {row.original.itemCode ?? "—"}</span><span className="mt-0.5 block text-text-grey">Supplier: {row.original.supplierItemCode ?? "—"}</span><span className="mt-1 inline-block rounded bg-surface-light-grey px-1.5 py-0.5 font-label text-label-xs font-bold text-text-grey">SPQ: {Number(row.original.spq) || 1} {row.original.uom || "PCS"}/Carton</span></div> },
    { accessorKey: "customerItemCode", header: "Customer Code", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "manufactureDate", header: "Mfg. Date", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "expiryDate", header: "Expiry Date", cell: ({ getValue }) => String(getValue() ?? "—") },
    { id: "expected", header: "Expected Qty (Units)", accessorFn: (item) => `${item.expectedQty.toLocaleString()} ${item.uom || "PCS"} (${item.cartonCount} cartons)`, meta: { align: "right" } },
    { id: "received", header: "Received Qty (Units)", accessorFn: (item) => `${boxesToPieces(item.scannedQty, Number(item.spq) || 1).toLocaleString()} ${item.uom || "PCS"} (${item.scannedQty} cartons)`, meta: { align: "right" }, cell: ({ row }) => { const item = row.original; const short = item.scannedQty < item.cartonCount && wrr.status === "confirmed"; return <span className={`font-mono font-bold ${short ? "text-status-held" : ""}`}>{boxesToPieces(item.scannedQty, Number(item.spq) || 1).toLocaleString()} {item.uom || "PCS"}<small className="block font-normal text-text-grey">({item.scannedQty} cartons)</small></span>; } },
    { accessorKey: "remarks", header: "Remarks", cell: ({ getValue }) => <span className="block max-w-56 truncate">{String(getValue() ?? "—")}</span> },
    { id: "labels", header: "Labels", enableSorting: false, cell: ({ row }) => { const item = row.original; return <WRRUnitLabelGenerator wrrItemId={item.id} wrrNumber={wrr.wrrNumber} itemCode={item.itemCode ?? item.lotNumber} lotNumber={item.lotNumber} cartonCount={item.cartonCount} spq={Number(item.spq) || 1} uom={item.uom || "units"} />; } },
  ];
  let discrepancies: Array<typeof receivingDiscrepancies.$inferSelect> = [];
  try {
    discrepancies = await db
      .select()
      .from(receivingDiscrepancies)
      .where(eq(receivingDiscrepancies.wrrId, wrrId));
  } catch {
    // The feature migration may not yet be applied; the existing WRR view
    // remains usable until the deployment migration is completed.
  }
  const discrepancyPermission = await requirePermission(resolver, "receiving.discrepancy_resolve");
  const canResolveDiscrepancy = discrepancyPermission.kind === "authorized";

  async function handleResolveDiscrepancy(formData: FormData): Promise<void> {
    "use server";
    const discrepancyId = String(formData.get("discrepancyId") ?? "");
    const resolution = String(formData.get("resolution") ?? "");
    const notes = String(formData.get("notes") ?? "");
    await resolveReceivingDiscrepancy(discrepancyId, resolution, notes);
    redirect(`/receiving/${wrrId}`);
  }
  const inspectionAllocations = putawayAllocations.filter(
    (a) =>
      a.locationType === "inspection" ||
      a.locationType === "hold" ||
      a.locationLabel?.toLowerCase().includes("inspection") ||
      a.locationLabel?.toLowerCase().includes("qa") ||
      a.locationLabel?.toLowerCase().includes("hold"),
  );
  const totalInspectionCartons = inspectionAllocations.reduce((sum, a) => sum + a.qty, 0);
  const totalInspectionUnits = inspectionAllocations.reduce((sum, a) => sum + boxesToPieces(a.qty, a.spq), 0);

  // ─── Inline server action: startReceiving ──────────────────────────────────
  async function handleStartReceiving(): Promise<void> {
    "use server";
    const actionResolver = await createPageResolver();
    const result = await startReceiving(actionResolver, wrrId);
    if (!result.ok) {
      const errorCode = result.errors[0] ?? "unknown";
      redirect(`/receiving/${wrrId}?startError=${encodeURIComponent(errorCode)}`);
    }
    // Revalidate by redirecting back to this page so the updated status renders.
    redirect(`/receiving/${wrrId}`);
  }

  // ─── Inline server action: getCiplSignedUrl ────────────────────────────────
  async function handleGetCiplSignedUrl(): Promise<SignedUrlResult> {
    "use server";
    if (!ciplFileUrl) {
      return { ok: false, error: "No CIPL document is attached to this WRR." };
    }
    const actionResolver = await createPageResolver();
    return getCiplSignedUrl(actionResolver, ciplFileUrl);
  }

  async function handleCancelWrr(): Promise<void> {
    "use server";
    const actionResolver = await createPageResolver();
    await cancelWrr(actionResolver, wrrId);
    redirect(`/receiving/${wrrId}`);
  }

  return (
    <div className="mx-auto max-w-container">
      <DetailPageHeader
        breadcrumb={<PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent />}
        title={wrr.wrrNumber}
        badges={<span className={`inline-flex items-center rounded-full px-3 py-1 font-body text-sm uppercase ${STATUS_CLASSES[wrr.status] ?? "bg-status-neutral/10 text-status-neutral"}`}>{STATUS_LABELS[wrr.status] ?? wrr.status.toUpperCase()}</span>}
      />

      {/* WRR summary card — Level 1 office elevation */}
      <DetailCard className="mt-6">
        <DetailSectionHeading title="Document Details" />
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="font-label text-label text-text-grey">WRR Number</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {wrr.wrrNumber}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Inventory Model</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {FLOW_LABELS[wrr.flowType] ?? wrr.flowType}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Vendor Organization ID
            </dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {wrr.vendorPartyName ?? (
                <span className="font-mono text-mono-md">{wrr.vendorPartyId}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Person in Charge</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {wrr.stagedByDisplayName ?? (
                <span className="font-mono text-mono-md">{wrr.stagedByUserId}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Created At</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {formatDateTime(wrr.createdAt, formatPreferences)}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Received Date</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">{wrr.confirmedAt ? formatDateTime(wrr.confirmedAt, formatPreferences) : "Pending receipt"}</dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Status</dt>
            <dd className="mt-1">
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 font-label text-label uppercase ${STATUS_CLASSES[wrr.status] ?? "bg-status-neutral/10 text-status-neutral"}`}
              >
                {STATUS_LABELS[wrr.status] ?? wrr.status.toUpperCase()}
              </span>
            </dd>
          </div>
        </dl>
      </DetailCard>

      {/* Action buttons — conditional on WRR status */}
      <div className="mt-6 rounded-xl bg-surface-white shadow-elevation-1 p-6">
        <h2 className="font-heading font-semibold text-data-display text-on-surface">
          Actions
        </h2>
        {startError && (
          <div role="alert" className="mt-4 rounded-lg border border-status-held/30 bg-status-held/10 px-4 py-3 font-body text-body-sm text-status-held">
            {START_RECEIVING_ERRORS[startError] ?? "Receiving could not be started. Refresh and try again."}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          {wrr.status === "staged_pending_arrival" && (
            <>
              <form action={handleStartReceiving}>
                <button type="submit" className="flex h-11 items-center justify-center rounded bg-brand-navy px-4 font-label text-label text-surface-white hover:opacity-90 motion-safe:active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100 focus:outline-hidden focus:ring-2 focus:ring-brand-navy">Start Receiving</button>
              </form>
              <Link href={`/receiving/${wrrId}/edit`} className="inline-flex h-11 items-center justify-center rounded border border-outline-variant/30 px-4 font-label text-label text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy">Edit WRR</Link>
            </>
          )}

          {wrr.status === "receiving_in_progress" && (
            // Scan / Receive — links to the floor scan-and-carton-placement
            // interface. Carton placement commits happen there; this office
            // detail page does not offer a whole-WRR commit action.
            <Link
              href={`/receiving/${wrrId}/receive`}
              className="inline-flex h-11 items-center justify-center rounded bg-brand-navy px-4 font-label text-label text-surface-white hover:opacity-90 focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            >
              Scan / Receive Items
            </Link>
          )}

          {wrr.status === "confirmed" && (
            <Link
              href={`/receiving/${wrrId}/print`}
              className="inline-flex h-11 items-center justify-center rounded bg-brand-navy px-4 font-label text-label text-surface-white hover:opacity-90 focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            >
              Print Receipt
            </Link>
          )}

          <Link
            href={`/receiving/${wrrId}/pre-alert`}
            target="_blank"
            className="inline-flex h-11 items-center justify-center gap-2 rounded border border-brand-navy/40 bg-surface-white px-4 font-label text-label font-bold text-brand-navy hover:bg-brand-navy/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
          >
            Export Pre-Alert (PDF)
          </Link>

          {wrr.ciplFileUrl && (
            <CiplDocumentLink onGetSignedUrl={handleGetCiplSignedUrl} />
          )}
          {(wrr.status === "staged_pending_arrival" || wrr.status === "receiving_in_progress") && (
            <form action={handleCancelWrr}>
              <button type="submit" className="inline-flex h-11 items-center justify-center rounded border border-status-held px-4 font-label text-label text-status-held hover:bg-status-held/10 focus:outline-hidden focus:ring-2 focus:ring-brand-navy">Cancel WRR</button>
            </form>
          )}
        </div>
      </div>

      {/* Inbound Inspection Alert Banner */}
      {totalInspectionCartons > 0 && (
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-amber-300/80 bg-linear-to-r from-amber-50 to-[#FFFDF5] p-5 shadow-elevation-1">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-800">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-heading text-title-md font-bold text-amber-950">
                  Inbound Inspection Bay Routing Triggered
                </h3>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 font-label text-label-xs font-bold text-amber-800">
                  QA HOLD
                </span>
              </div>
              <p className="mt-1 font-body text-body-sm text-amber-900">
                <strong>{totalInspectionUnits.toLocaleString()} units ({totalInspectionCartons} carton{totalInspectionCartons === 1 ? "" : "s"})</strong> in this shipment {totalInspectionCartons === 1 ? "was" : "were"} assigned to QA Holding / Inspection Bays. Stock is locked until floor inspection and verification are completed.
              </p>
            </div>
          </div>

          <Link
            href="/inventory?tab=inspection"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2.5 font-label text-label font-bold text-white shadow-xs hover:bg-amber-700 transition-colors focus:outline-hidden focus:ring-2 focus:ring-amber-500"
          >
            <span>Open Inspection Queue</span>
            <ChevronRight size={16} />
          </Link>
        </div>
      )}

      {/* OS&D Discrepancy Notice */}
      {wrr.status === "confirmed" && shortageItems.length > 0 && (
        <div className="mt-6 rounded-xl border border-status-held/40 bg-status-held/10 p-5 shadow-elevation-1">
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-status-held text-surface-white font-bold text-body-sm">
              !
            </span>
            <div>
              <h3 className="font-heading text-title-md font-bold text-on-surface">
                OS&D Discrepancy Summary — Delivery Shortage
              </h3>
              <p className="mt-1 font-body text-body-md text-text-grey">
                This shipment was finalized with fewer units than declared on the Pre-Alert / CIPL.
                Total expected: <strong className="font-mono text-on-surface">{totalExpectedUnits.toLocaleString()} units ({totalExpectedCartons} cartons)</strong> |
                Total received & posted to inventory: <strong className="font-mono text-on-surface">{totalReceivedUnits.toLocaleString()} units ({totalReceivedCartons} cartons)</strong> |
                <span className="font-mono font-bold text-status-held">
                  {totalMissingUnits.toLocaleString()} units ({totalMissingCartons} cartons) missing
                </span>.
              </p>
              <DataTable
                columns={shortageColumns}
                data={shortageItems}
                title="Shortage by item and lot"
                enableGlobalSearch={false}
                enablePagination={false}
                stickyColumnIds={["item"]}
                tableBreakpoint="md"
                emptyMessage="No delivery shortages are recorded."
              />
            </div>
          </div>
        </div>
      )}

      {discrepancies.length > 0 && (
        <section className="mt-6 rounded-xl border border-status-held/30 bg-surface-white p-5 shadow-elevation-1" aria-labelledby="osd-resolution-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="osd-resolution-title" className="font-heading text-title-md font-bold text-on-surface">OS&amp;D Resolution</h2>
              <p className="mt-1 font-body text-body-md text-text-grey">Shortage records are retained here for supervisor follow-up. This is separate from physical inspection.</p>
            </div>
            <span className="rounded-full bg-status-held/10 px-3 py-1 font-label text-label font-bold text-status-held">{discrepancies.filter((d) => d.status === "open").length} Open</span>
          </div>
          <div className="mt-4 space-y-3">
            {discrepancies.map((discrepancy) => (
              <div key={discrepancy.id} className="rounded-xl border border-outline-variant/40 bg-surface-light-grey/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-body text-body-md font-bold text-on-surface">{discrepancy.missingCartons} carton{discrepancy.missingCartons === 1 ? "" : "s"} missing</p>
                  <span className={`rounded-full px-2.5 py-1 font-label text-label font-bold uppercase ${discrepancy.status === "resolved" ? "bg-status-available/10 text-status-available" : "bg-status-held/10 text-status-held"}`}>{discrepancy.status}</span>
                </div>
                {discrepancy.status === "resolved" ? (
                  <p className="mt-2 font-body text-body-md text-text-grey">Resolution: <strong>{discrepancy.resolution?.replaceAll("_", " ")}</strong>{discrepancy.resolutionNotes ? ` · ${discrepancy.resolutionNotes}` : ""}</p>
                ) : canResolveDiscrepancy ? (
                  <form action={handleResolveDiscrepancy} className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                    <input type="hidden" name="discrepancyId" value={discrepancy.id} />
                    <label className="font-label text-label font-bold text-text-grey">Resolution<select name="resolution" required defaultValue="" className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface"><option value="" disabled>Select resolution</option><option value="vendor_short_shipped">Vendor short-shipped</option><option value="backorder_expected">Backorder expected</option><option value="replacement_requested">Replacement requested</option><option value="credit_claim_filed">Credit / claim filed</option><option value="variance_accepted">Variance accepted</option><option value="other">Other</option></select></label>
                    <label className="font-label text-label font-bold text-text-grey">Notes<span className="sr-only">Resolution notes</span><input name="notes" placeholder="Optional notes" className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface" /></label>
                    <button type="submit" className="h-11 rounded-lg bg-primary px-4 font-label text-label font-bold text-white">Resolve</button>
                  </form>
                ) : (
                  <p className="mt-2 font-body text-body-md text-text-grey">Awaiting supervisor resolution.</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* WRR Subtabs: Shipment Details vs Putaway Routing */}
      <WrrDetailTabs
        wrrId={wrrId}
        wrrNumber={wrr.wrrNumber}
        itemsCount={wrr.items.length}
        allocations={putawayAllocations}
        shipmentDetailsContent={
          <div className="overflow-hidden rounded-xl bg-surface-white shadow-elevation-1">
            <div className="px-6 py-4">
              <h2 className="font-heading font-semibold text-data-display text-on-surface">
                Incoming Shipment Details ({wrr.items.length})
              </h2>
            </div>
            {wrr.items.length === 0 ? (
              <div className="px-6 pb-8 text-center">
                <p className="font-body text-body-md text-text-grey">
                  No line items on this WRR.
                </p>
              </div>
            ) : (<>
              <DataTable
                columns={shipmentColumns}
                data={wrr.items}
                title="Incoming shipment details"
                enableGlobalSearch={false}
                enablePagination={false}
                stickyColumnIds={["lotNumber"]}
                tableBreakpoint="md"
                emptyMessage="No line items on this WRR."
                renderMobileCard={({ row }) => {
                  const item = row.original;
                  const spq = Number(item.spq) || 1;
                  const isShortage = item.scannedQty < item.cartonCount && wrr.status === "confirmed";
                  return <article className="rounded-xl border border-outline-variant/40 bg-surface-white p-4">
                    <header className="flex items-center justify-between gap-3"><div><h3 className="font-mono font-bold text-brand-navy">{item.itemCode ?? "Unknown item"}</h3><p className="font-mono text-xs text-text-grey">Lot {item.lotNumber}</p></div><span className="rounded-full bg-surface-light-grey px-2 py-1 font-label text-xs font-bold">SPQ {spq}</span></header>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-text-grey">Customer code</dt><dd>{item.customerItemCode ?? "—"}</dd></div><div><dt className="text-text-grey">Mfg. date</dt><dd>{item.manufactureDate ?? "—"}</dd></div><div><dt className="text-text-grey">Expiry date</dt><dd>{item.expiryDate ?? "—"}</dd></div><div><dt className="text-text-grey">Expected</dt><dd>{item.expectedQty.toLocaleString()} {item.uom || "PCS"} ({item.cartonCount} cartons)</dd></div><div className="col-span-2"><dt className="text-text-grey">Received</dt><dd className={isShortage ? "font-bold text-status-held" : ""}>{boxesToPieces(item.scannedQty, spq).toLocaleString()} {item.uom || "PCS"} ({item.scannedQty} cartons)</dd></div><div className="col-span-2"><dt className="text-text-grey">Remarks</dt><dd>{item.remarks ?? "—"}</dd></div></dl>
                    <div className="mt-3 border-t border-border pt-3"><WRRUnitLabelGenerator wrrItemId={item.id} wrrNumber={wrr.wrrNumber} itemCode={item.itemCode ?? item.lotNumber} lotNumber={item.lotNumber} cartonCount={item.cartonCount} spq={spq} uom={item.uom || "units"} /></div>
                  </article>;
                }}
              />
            </>)}
          </div>
        }
      />
    </div>
  );
}
