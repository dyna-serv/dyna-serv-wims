import { SearchableSelect } from "@/components/ui/SearchableSelect";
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
import { receivingUnexpectedExceptions } from "@/lib/db/schema/receiving_unexpected_exceptions";
import { resolveUnexpectedReceivingException } from "@/lib/actions/receiving-unexpected-exceptions";
import { startReceiving, getCiplSignedUrl, cancelWrr } from "@/lib/actions/receiving";
import { FlaskConical, ChevronRight } from "@/components/ui/icons";
import { CiplDocumentLink, type SignedUrlResult } from "./_components/CiplDocumentLink";
import { JumpToShipmentDetailsButton } from "./_components/WrrDetailTabs";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { DetailCard, DetailPageHeader, DetailSectionHeading } from "@/components/global/DetailPage";
import { boxesToPieces } from "@/lib/inventory/quantities";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDateTime } from "@/lib/user-settings/format";
import { ReceivingShipmentTable, ReceivingShortageTable } from "./_components/ReceivingWrrTables";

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
  searchParams?: Promise<{ startError?: string; discrepancyError?: string; discrepancyResult?: string; unexpectedError?: string; unexpectedResult?: string }>;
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
  const query = (await searchParams) ?? {};
  const startError = query.startError;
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
  let unexpectedExceptions: Array<typeof receivingUnexpectedExceptions.$inferSelect> = [];
  let unexpectedExceptionsAvailable = true;
  try {
    unexpectedExceptions = await db.select().from(receivingUnexpectedExceptions).where(eq(receivingUnexpectedExceptions.wrrId, wrrId));
  } catch {
    unexpectedExceptionsAvailable = false;
  }
  const discrepancyPermission = await requirePermission(resolver, "receiving.discrepancy_resolve");
  const canResolveDiscrepancy = discrepancyPermission.kind === "authorized";

  async function handleResolveDiscrepancy(formData: FormData): Promise<void> {
    "use server";
    const discrepancyId = String(formData.get("discrepancyId") ?? "");
    const resolution = String(formData.get("resolution") ?? "");
    const notes = String(formData.get("notes") ?? "");
    const result = await resolveReceivingDiscrepancy(discrepancyId, resolution, notes);
    if (!result.ok) redirect(`/receiving/${wrrId}?discrepancyError=resolution_failed`);
    redirect(`/receiving/${wrrId}?discrepancyResult=resolved`);
  }
  async function handleResolveUnexpectedException(formData: FormData): Promise<void> {
    "use server";
    const result = await resolveUnexpectedReceivingException({
      exceptionId: String(formData.get("exceptionId") ?? ""),
      outcome: String(formData.get("outcome") ?? "") as "wrr_amended" | "wrr_amended_inspection" | "returned_to_vendor",
      notes: String(formData.get("notes") ?? ""),
      physicalReturnAttested: formData.get("physicalReturnAttested") === "on",
    });
    if (!result.ok) redirect(`/receiving/${wrrId}?unexpectedError=resolution_failed`);
    redirect(`/receiving/${wrrId}?unexpectedResult=reviewed`);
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

      <div className="mt-3">
        <JumpToShipmentDetailsButton />
      </div>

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
              <ReceivingShortageTable items={shortageItems} />
            </div>
          </div>
        </div>
      )}

      {!unexpectedExceptionsAvailable ? (
        <section role="status" className="mt-6 rounded-2xl border border-status-held/30 bg-status-held/5 p-4">
          <h2 className="font-heading text-heading-sm font-bold text-on-surface">Unexpected receiving exceptions unavailable</h2>
          <p className="mt-1 font-body text-body-md text-text-grey">The exception record could not be loaded. Refresh this WRR before continuing; its receiving status has not been changed.</p>
        </section>
      ) : unexpectedExceptions.length > 0 ? (
        <section aria-labelledby="unexpected-exceptions-heading" className="mt-6 rounded-2xl border border-status-held/30 bg-surface-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="unexpected-exceptions-heading" className="font-heading text-heading-sm font-bold text-on-surface">Unexpected item and lot exceptions</h2>
              <p className="mt-1 font-body text-body-md text-text-grey">The WRR stays open while an exception is open or its approved pallet quantity is awaiting receipt.</p>
            </div>
            <span className="rounded-full bg-status-held/10 px-3 py-1 font-label text-label font-bold text-status-held">{unexpectedExceptions.filter((exception) => exception.status === "open" || exception.status === "awaiting_receipt").length} unresolved</span>
          </div>
          {query.unexpectedError && <p role="alert" className="mt-3 rounded-lg border border-rose-300 bg-rose-50 p-3 font-body text-body-md text-rose-900">The exception was not resolved. Refresh this WRR and try again.</p>}
          {query.unexpectedResult && <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 font-body text-body-md text-emerald-900">Supervisor review was recorded. Check the current exception status below.</p>}
          <div className="mt-4 space-y-3">
            {unexpectedExceptions.map((exception) => (
              <article key={exception.id} className="rounded-xl border border-outline-variant/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-body text-body-md font-bold text-on-surface">{exception.itemCode} · Lot {exception.lotNumber}</h3>
                  <span className="rounded-full bg-status-held/10 px-2.5 py-1 font-label text-label font-bold uppercase text-status-held">{exception.status.replaceAll("_", " ")}</span>
                </div>
                <p className="mt-1 font-body text-body-md text-text-grey">Pallet {exception.palletId} · {exception.cartonCount} cartons · {exception.quantity.toLocaleString()} units</p>
                <p className="mt-1 font-body text-body-md text-text-grey">Recorded reason: {exception.reason}</p>
                {exception.resolutionNotes && <p className="mt-1 font-body text-body-md text-text-grey">Review note: {exception.resolutionNotes}</p>}
                {canResolveDiscrepancy && exception.status === "open" && (
                  <form action={handleResolveUnexpectedException} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
                    <input type="hidden" name="exceptionId" value={exception.id} />
                    <label className="grid gap-1 font-label text-label text-on-surface">Supervisor outcome
                      <select name="outcome" className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md">
                        <option value="wrr_amended">Amend WRR; receive to Storage</option>
                        <option value="wrr_amended_inspection">Amend WRR; route to Inspection</option>
                        <option value="returned_to_vendor">Return to vendor</option>
                      </select>
                    </label>
                    <label className="grid gap-1 font-label text-label text-on-surface">Review note
                      <input name="notes" required minLength={3} maxLength={1000} className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md" />
                    </label>
                    <label className="flex min-h-14 items-start gap-2 font-body text-body-sm text-on-surface sm:col-span-2"><input type="checkbox" name="physicalReturnAttested" className="mt-1 h-5 w-5" /><span>For a vendor return, confirm the unexpected goods have physically left the warehouse before recording that outcome.</span></label>
                    <button type="submit" className="min-h-14 rounded-xl bg-primary px-4 font-heading text-body-md font-bold text-surface-white">Record review</button>
                  </form>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {discrepancies.length > 0 && (
        <section className="mt-6 rounded-xl border border-status-held/30 bg-surface-white p-5 shadow-elevation-1" aria-labelledby="osd-resolution-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="osd-resolution-title" className="font-heading text-title-md font-bold text-on-surface">OS&amp;D Resolution</h2>
              <p className="mt-1 font-body text-body-md text-text-grey">Shortage records are retained here for supervisor follow-up. This is separate from physical inspection.</p>
            </div>
            <span className="rounded-full bg-status-held/10 px-3 py-1 font-label text-label font-bold text-status-held">{discrepancies.filter((d) => d.status === "open").length} Open</span>
          </div>
          {query.discrepancyError && <p role="alert" className="mt-3 rounded-lg border border-rose-300 bg-rose-50 p-3 font-body text-body-md text-rose-900">The discrepancy was not resolved. Refresh the record and try again.</p>}
          {query.discrepancyResult === "resolved" && <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 font-body text-body-md text-emerald-950">The discrepancy resolution was recorded. Review the updated status below.</p>}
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
                    <label className="font-label text-label font-bold text-text-grey">Resolution<SearchableSelect name="resolution" required defaultValue="" className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface"><option value="" disabled>Select resolution</option><option value="vendor_short_shipped">Vendor short-shipped</option><option value="backorder_expected">Backorder expected</option><option value="replacement_requested">Replacement requested</option><option value="credit_claim_filed">Credit / claim filed</option><option value="variance_accepted">Variance accepted</option><option value="other">Other</option></SearchableSelect></label>
                    <label className="font-label text-label font-bold text-text-grey">Resolution notes<span className="sr-only">Required resolution reason</span><input name="notes" required minLength={3} placeholder="Explain the resolution" className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface" /></label>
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

      <div className="overflow-hidden rounded-xl bg-surface-white shadow-elevation-1">
            <div className="px-6 py-4">
              <h2 id="incoming-shipment-details-heading" tabIndex={-1} className="scroll-mt-24 font-heading font-semibold text-data-display text-on-surface focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-navy">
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
              <ReceivingShipmentTable items={wrr.items} wrrStatus={wrr.status} />
            </>)}
      </div>
    </div>
  );
}
