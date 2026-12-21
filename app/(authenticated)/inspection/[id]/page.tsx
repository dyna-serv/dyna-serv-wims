// Inspection Detail — floor/office inspection flow for a single inspection case.
//
// Traceability:
//   specs/11-transfer-and-inspection/design.md §6.1 (inspection contexts),
//     §6.2 (context isolation), §6.3 (disposition table with balance effects)
//   specs/11-transfer-and-inspection/requirements.md R3, R3.1–R3.4
//   specs/00-steering/ui-ux-design-plan.md

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Package,
  MapPin,
  Layers,
  FlaskConical,
  Building2,
  FileCheck,
  ShieldAlert,
} from "@/components/ui/icons";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getInspectionCase } from "@/lib/db/queries/transfers";
import { resolveInspectionCase } from "@/lib/actions/transfers";
import { commitInboundPalletDisposition } from "@/lib/actions/receiving-inspection-disposition";
import { InspectionResolutionForm } from "./_components/InspectionResolutionForm";
import { locations } from "@/lib/db/schema/locations";
import { inspectionCasePalletHolds } from "@/lib/db/schema/inbound-pallet-dispositions";
import { pallets } from "@/lib/db/schema/pallets";
import { and, asc, eq, sql } from "drizzle-orm";
import { InboundPalletDispositionForm } from "./_components/InboundPalletDispositionForm";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { workflowValidationSummary } from "@/lib/ui/user-messages";

// ─── Disposition options — design.md §6.3 ────────────────────────────────────

type DispositionType = "store_as_is" | "inspect_further" | "flag_for_review";

function resolveDispositionType(
  contextType: string,
  uiValue: DispositionType,
): string {
  switch (uiValue) {
    case "store_as_is":
      return contextType === "inbound" ? "store" : "return_to_stock";
    case "inspect_further":
      return "hold";
    case "flag_for_review":
      return contextType === "inbound" ? "quarantine" : "reject";
    default:
      return "hold";
  }
}

interface DispositionOption {
  value: DispositionType;
  label: string;
  badge: string;
  description: string;
  icon: typeof CheckCircle2;
  accentColor: string;
  selectedClasses: string;
}

const DISPOSITION_OPTIONS: DispositionOption[] = [
  {
    value: "store_as_is",
    label: "Store as-is (Pass)",
    badge: "Passed Inspection",
    description: "Item meets quality standards. Move to standard storage racks for active picking and issuance.",
    icon: CheckCircle2,
    accentColor: "text-emerald-600 bg-emerald-50 border-emerald-200",
    selectedClasses: "border-emerald-600 bg-emerald-50/50 shadow-xs ring-2 ring-emerald-600/20",
  },
  {
    value: "inspect_further",
    label: "Inspect Further (Hold)",
    badge: "Hold / Secondary Review",
    description: "Hold for in-depth lab testing or secondary verification. Item remains stored in inspection bay.",
    icon: Clock,
    accentColor: "text-amber-600 bg-amber-50 border-amber-200",
    selectedClasses: "border-amber-600 bg-amber-50/50 shadow-xs ring-2 ring-amber-600/20",
  },
  {
    value: "flag_for_review",
    label: "Flag for Review / Quarantine",
    badge: "Non-Conformance",
    description: "Defect or damage detected. Escalate to supervisor and vendor for disposition or RMA return.",
    icon: AlertTriangle,
    accentColor: "text-rose-600 bg-rose-50 border-rose-200",
    selectedClasses: "border-rose-600 bg-rose-50/50 shadow-xs ring-2 ring-rose-600/20",
  },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ disposition?: string; result?: string; reason?: string }>;
}

export default async function InspectionDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { id } = await params;
  const { disposition: selectedDisposition, result, reason: errorReason } = await searchParams;

  const resolver = await createPageResolver();

  // Gate: inspection.perform required to view.
  const permResult = await requirePermission(resolver, "inspection.perform");
  if (permResult.kind !== "authorized") {
    notFound();
  }

  // Gate: inspection.resolve required to submit a disposition.
  const canResolve =
    (await requirePermission(resolver, "inspection.resolve")).kind === "authorized";

  const inspection = await getInspectionCase(db, id);
  if (!inspection) {
    notFound();
  }

  const storageLocations = (await db
    .select({
      id: locations.id,
      label: locations.label,
      remainingCbm: sql<number>`GREATEST(COALESCE(${locations.maxCbmCapacity},0) - COALESCE((
        SELECT sum(GREATEST(a.carton_count
          - COALESCE((SELECT sum(m.cartons_removed) FROM public.pallet_allocation_movements m
            WHERE m.pallet_content_id=a.pallet_content_id AND m.location_id=a.location_id),0)
          - COALESCE((SELECT sum(m.carton_count) FROM public.inbound_pallet_disposition_movements m
            WHERE m.source_pallet_content_id=a.pallet_content_id AND m.source_location_id=a.location_id),0)
          + COALESCE((SELECT sum(c.cartons_delta) FROM public.pallet_count_adjustments c
            WHERE c.pallet_location_allocation_id=a.id),0),0) * a.unit_cbm)
        FROM public.pallet_location_allocations a JOIN public.pallets p ON p.id=a.pallet_uuid
        WHERE a.location_id=${locations.id} AND p.status='active'
      ),0),0)`,
      occupied: sql<boolean>`EXISTS (SELECT 1 FROM public.pallets p WHERE p.location_id=${locations.id} AND p.status='active')`,
    })
    .from(locations)
    .where(and(eq(locations.locationType, "storage"), eq(locations.isActive, true)))
    .orderBy(asc(locations.label))) as Array<{ id: string; label: string; remainingCbm: number | string; occupied: boolean }>;

  const inboundHolds = inspection.contextType === "inbound"
    ? await db.select({
        id: inspectionCasePalletHolds.id,
        palletId: pallets.id,
        palletCode: pallets.palletId,
        contentId: inspectionCasePalletHolds.palletContentId,
        locationId: inspectionCasePalletHolds.inspectionLocationId,
        locationLabel: locations.label,
        cartons: inspectionCasePalletHolds.cartonCount,
        quantity: inspectionCasePalletHolds.quantity,
        spq: inspectionCasePalletHolds.spqSnapshot,
      }).from(inspectionCasePalletHolds)
      .innerJoin(pallets, eq(pallets.id, inspectionCasePalletHolds.palletId))
      .innerJoin(locations, eq(locations.id, inspectionCasePalletHolds.inspectionLocationId))
      .where(eq(inspectionCasePalletHolds.inspectionCaseId, id))
    : [];

  const isOpen = inspection.status === "open";

  async function handleSubmitInspection(formData: FormData): Promise<void> {
    "use server";
    const dispositionValue = ((formData.get("disposition") as string | null) ??
      "store_as_is") as DispositionType;
    const inspectedQty = parseInt(
      (formData.get("inspectedQty") as string | null) ?? "0",
      10
    );
    const passedQty = parseInt(
      (formData.get("passedQty") as string | null) ?? "0",
      10
    );
    const failedQty = parseInt(
      (formData.get("failedQty") as string | null) ?? "0",
      10
    );
    const notesInput = (formData.get("notes") as string | null) ?? "";
    const allocationsInput = (formData.get("putawayAllocations") as string | null) ?? "";
    let putawayAllocations: Array<{ locationId: string; qty: number }> = [];
    try {
      const parsed = JSON.parse(allocationsInput);
      if (Array.isArray(parsed)) {
        putawayAllocations = parsed;
      }
    } catch {
      putawayAllocations = [];
    }

    const actionResolver = await createPageResolver();
    const dispositionType = resolveDispositionType(
      inspection!.contextType,
      dispositionValue,
    );
    const combinedNotes =
      `Passed: ${passedQty}, Failed: ${failedQty}` +
      (notesInput ? ` — ${notesInput}` : "");

    const submitResult = await resolveInspectionCase(actionResolver, id, {
      dispositionType,
      quantityAffected: inspectedQty,
      putawayAllocations,
      notes: combinedNotes,
    });

    if (submitResult.ok) {
      redirect(`/inspection/${id}?result=${submitResult.pendingReview ? "pending" : "submitted"}`);
    } else {
      redirect(
        `/inspection/${id}?result=error&reason=${encodeURIComponent(workflowValidationSummary("inspection", submitResult.errors))}`
      );
    }
  }

  async function handleInboundDisposition(input: Parameters<typeof commitInboundPalletDisposition>[0]) {
    "use server";
    return commitInboundPalletDisposition(input);
  }

  const showSuccess = result === "submitted" && (inspection.status === "passed" || inspection.status === "failed");
  const showPending = result === "pending" && inspection.status === "open";
  const showError = result === "error";
  const visibleError = errorReason === "inbound_pallet_disposition_required"
    ? "This inbound quantity is still quarantined. The pallet-specific putaway and disposition step is not available yet, so the inspection case remains open."
    : "Could not record this inspection disposition. Check the quantities and locations, then try again.";

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      {/* ── Breadcrumb & Top Navigation ─────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <PageBreadcrumb
            backHref="/inventory?tab=inspection"
            backLabel="Inspection Queue"
            currentLabel="Quality Review"
            className="mb-2"
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
                Inspection Case
              </span>
              <span className="font-mono text-xs text-text-secondary/60">·</span>
              <span className="font-mono text-xs font-bold text-primary">
                {inspection.sourceRefType}:{inspection.sourceRefId.slice(0, 8)}
              </span>
            </div>
            <h1 className="font-heading text-2xl font-bold tracking-tight text-text-primary">
              Quality Inspection Review
            </h1>
          </div>
        </div>

        {/* Status Badge */}
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-label text-xs font-bold uppercase tracking-wider ${
              isOpen
                ? "bg-amber-100 text-amber-800 border border-amber-300"
                : "bg-emerald-100 text-emerald-800 border border-emerald-300"
            }`}
          >
            {isOpen ? <Clock size={14} /> : <CheckCircle2 size={14} />}
            {inspection.status}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-3 py-1 font-label text-xs font-semibold text-text-secondary">
            <FlaskConical size={13} className="text-primary" />
            {inspection.contextType.toUpperCase()} Context
          </span>
        </div>
      </div>

      {/* ── Alert Banners ──────────────────────────────────────────────── */}
      {showSuccess && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 shadow-xs backdrop-blur-xs"
        >
          <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-600" />
          <div className="min-w-0">
            <p className="font-heading text-body-md font-bold text-emerald-950">
              Inspection disposition recorded
            </p>
            <p className="mt-0.5 font-body text-body-sm text-emerald-800">
              The inspection case is closed. Return to the queue to review the receiving record.
            </p>
            <div className="mt-3">
              <Link
                href="/inventory?tab=inspection"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 font-label text-xs font-bold text-white shadow-xs hover:bg-emerald-700 active:scale-95 transition-all"
              >
                <ArrowLeft size={14} /> Return to Queue
              </Link>
            </div>
          </div>
        </div>
      )}

      {showPending && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 shadow-xs">
          <Clock size={20} className="mt-0.5 shrink-0 text-amber-700" />
          <div>
            <p className="font-heading text-body-md font-bold text-amber-950">Inspection hold recorded</p>
            <p className="mt-0.5 font-body text-body-sm text-amber-900">This case remains open and the inventory remains unavailable. Continue review or return to the inspection queue.</p>
          </div>
        </div>
      )}

      {showError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 shadow-xs backdrop-blur-xs"
        >
          <ShieldAlert size={20} className="mt-0.5 shrink-0 text-rose-600" />
          <div>
            <p className="font-heading text-body-md font-bold text-rose-950">
              Submission Failed
            </p>
            <p className="mt-0.5 font-body text-body-sm text-rose-800">
              {visibleError}
            </p>
          </div>
        </div>
      )}

      {/* ── Item & Location Overview Card ─────────────────────────────── */}
      <section aria-labelledby="item-summary-heading" className="overflow-hidden rounded-2xl border border-border bg-surface shadow-elevation-1">
        <div className="border-b border-border bg-surface px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-label text-xs font-bold uppercase tracking-wider text-text-secondary">
                Inspected Article
              </p>
              <h2 id="item-summary-heading" className="font-heading text-xl font-bold text-text-primary">
                {inspection.itemName}
              </h2>
            </div>
            <span className="rounded-xl border border-primary/20 bg-primary/6 px-3 py-1 font-mono text-xs font-bold text-primary">
              {inspection.itemCode}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 p-6 sm:grid-cols-4 bg-surface/50">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-100">
              <Building2 size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-label text-xs font-semibold text-text-secondary">Partner Organization</p>
              <p className="truncate font-heading text-body-md font-bold text-text-primary">
                {inspection.partyName}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 border border-purple-100">
              <Layers size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-label text-xs font-semibold text-text-secondary">Lot Number</p>
              <p className="truncate font-mono text-body-md font-bold text-text-primary">
                {inspection.lotNumber}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-100">
              <MapPin size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-label text-xs font-semibold text-text-secondary">Current Location</p>
              <p className="truncate font-mono text-body-md font-bold text-text-primary">
                {inspection.locationLabel ?? "Unassigned Bay"}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100">
              <Package size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-label text-xs font-semibold text-text-secondary">Qty to Inspect</p>
              <p className="font-mono text-body-md font-bold text-text-primary">
                {inspection.qtyToInspect} <span className="font-normal text-text-secondary text-xs">{inspection.itemUom}</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Inspection Resolution Form ─────────────────────────────────── */}
      {isOpen && !canResolve && (
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-elevation-1">
          <div className="flex items-center gap-3 text-text-secondary">
            <Clock size={20} className="text-amber-600" />
            <p className="font-body text-body-md">
              This case is open and awaiting supervisor resolution. You hold view-only{" "}
              <code className="rounded bg-background px-1.5 py-0.5 font-mono text-xs font-bold text-text-primary">
                inspection.perform
              </code>{" "}
              permissions.
            </p>
          </div>
        </div>
      )}

      {isOpen && canResolve && inspection.contextType === "inbound" ? (
        <InboundPalletDispositionForm
          caseId={id}
          caseVersion={inspection.resolutionVersion}
          holds={inboundHolds.map((hold) => ({
            id: hold.id, palletId: hold.palletId, palletCode: hold.palletCode,
            contentId: hold.contentId, locationId: hold.locationId,
            locationLabel: hold.locationLabel ?? undefined,
            cartons: hold.cartons, quantity: hold.quantity, spq: hold.spq,
          }))}
          locations={storageLocations.map((location) => ({
            id: location.id, label: location.label,
            remainingCbm: Number(location.remainingCbm), occupied: location.occupied,
          }))}
          isAdministrator={permResult.kind === "authorized" && permResult.context.activeRoleKeys.includes("administrator")}
          recipientPartyId={inspection.partyId}
          itemUom={inspection.itemUom}
          action={handleInboundDisposition}
        />
      ) : isOpen && canResolve ? (
        <InspectionResolutionForm
          inspectionId={id}
          qtyToInspect={inspection.qtyToInspect}
          itemUom={inspection.itemUom}
          storageLocations={storageLocations}
          onSubmitAction={handleSubmitInspection}
        />
      ) : !isOpen ? (
        <div className="rounded-2xl border border-border bg-surface p-6 text-center shadow-elevation-1">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 size={24} />
          </div>
          <h3 className="mt-3 font-heading text-lg font-bold text-text-primary">
            Inspection Case Closed
          </h3>
          <p className="mt-1 font-body text-body-sm text-text-secondary">
            This case has already been resolved and finalized.
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              href="/inventory?tab=inspection"
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-2.5 font-label text-body-md font-bold text-white shadow-xs hover:bg-primary-hover active:scale-95 transition-all"
            >
              <ArrowLeft size={16} />
              Back to Queue
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
