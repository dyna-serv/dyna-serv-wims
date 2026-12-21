import { SearchableSelect } from "@/components/ui/SearchableSelect";
// Create Transfer — office request form.
//
// Traceability:
//   specs/11-transfer-and-inspection/design.md §2 (transfer_requests fields),
//     §4 (staged initial status), §5 (request design)
//   specs/11-transfer-and-inspection/requirements.md R1.1–R1.3
//   specs/00-steering/ui-ux-design-plan.md §6 (office surface, Level 1 elevation),
//     §3 (touch targets h-11), §9 (primary CTA bg-brand-red)
//
// Surface: Office. Permission gate: transfer.request.
// Lines are encoded as `line_N_fieldName` fields with a `lineCount` summary.
// On success: redirects to /transfers/[transferId].
// On error: redirects back with errors= searchParam.

import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { items, locations, lots } from "@/lib/db/schema";
import { and, eq, asc, or } from "drizzle-orm";
import { createTransfer } from "@/lib/actions/transfers";
import { TransferLineItems } from "./_components/transfer-line-items";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { workflowValidationSummary } from "@/lib/ui/user-messages";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function resolveTransferLineReferences(
  lotReference: string,
  itemReference: string,
) {
  const lotValue = lotReference.trim();
  const itemValue = itemReference.trim();

  const itemRows = UUID_PATTERN.test(itemValue)
    ? await db.select({ id: items.id }).from(items).where(eq(items.id, itemValue)).limit(1)
    : await db
        .select({ id: items.id })
        .from(items)
        .where(or(eq(items.code, itemValue), eq(items.barcode, itemValue)))
        .limit(1);
  const item = itemRows[0];
  if (!item) return { lotId: "", itemId: "", error: "Item not found. Scan a valid item barcode or enter an item code." };

  const lotRows = UUID_PATTERN.test(lotValue)
    ? await db.select({ id: lots.id, itemId: lots.itemId }).from(lots).where(eq(lots.id, lotValue)).limit(1)
    : await db
        .select({ id: lots.id, itemId: lots.itemId })
        .from(lots)
        .where(and(eq(lots.lotNumber, lotValue), eq(lots.itemId, item.id)))
        .limit(2);
  const lot = lotRows[0];
  if (!lot) return { lotId: "", itemId: "", error: "Lot not found for this item. Scan the matching lot label." };
  if (lot.itemId !== item.id) return { lotId: "", itemId: "", error: "The scanned lot and item do not match." };

  return { lotId: lot.id, itemId: item.id, error: lotRows.length > 1 ? "Lot number is ambiguous. Scan the lot barcode instead." : undefined };
}

// ─── Inline server action ─────────────────────────────────────────────────────

async function handleCreateTransfer(formData: FormData): Promise<void> {
  "use server";
  const actionResolver = await createPageResolver();

  const lineCount = parseInt(
    (formData.get("lineCount") as string | null) ?? "0",
    10
  );

  const lines = [];
  const lineErrors: string[] = [];
  const seenLots = new Set<string>();
  for (let i = 0; i < lineCount; i++) {
    const rawQty = formData.get(`line_${i}_qtyRequested`) as string | null;
    const references = await resolveTransferLineReferences(
      (formData.get(`line_${i}_lotId`) as string | null) ?? "",
      (formData.get(`line_${i}_itemId`) as string | null) ?? "",
    );
    if (references.error) lineErrors.push(`Line ${i + 1}: ${references.error}`);
    if (references.lotId && seenLots.has(references.lotId)) {
      lineErrors.push(`Line ${i + 1}: This lot is already included in another transfer line.`);
    }
    if (references.lotId) seenLots.add(references.lotId);
    lines.push({ ...references, qtyRequested: rawQty ? parseFloat(rawQty) : NaN });
  }

  if (lineErrors.length > 0) {
    redirect(`/transfers/new?errors=${encodeURIComponent(workflowValidationSummary("transfer", lineErrors))}`);
  }

  const rawRequiresApproval = formData.get("requiresApproval");

  const input = {
    fromLocationId:
      (formData.get("fromLocationId") as string | null) ?? "",
    toLocationId:
      (formData.get("toLocationId") as string | null) ?? "",
    flowType:
      (formData.get("flowType") as string | null) ?? "",
    lines,
    reason:
      (formData.get("reason") as string | null) || null,
    requiresApproval: rawRequiresApproval === "on",
  };

  const result = await createTransfer(actionResolver, input);
  if (result.ok) {
    redirect(`/transfers/${result.transferId}`);
  }

  const encodedErrors = encodeURIComponent(workflowValidationSummary("transfer", result.errors));
  redirect(`/transfers/new?errors=${encodedErrors}`);
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{
    errors?: string;
    fromLocationId?: string;
    toLocationId?: string;
    flowType?: string;
    reason?: string;
    lotId?: string;
    itemId?: string;
    qty?: string;
  }>;
}

export default async function NewTransferPage({ searchParams }: PageProps) {
  const {
    errors: encodedErrors,
    fromLocationId,
    toLocationId,
    flowType,
    reason,
    lotId,
    itemId,
    qty,
  } = await searchParams;
  const resolver = await createPageResolver();

  // Gate: transfer.request required to create a transfer.
  const permResult = await requirePermission(resolver, "transfer.request");
  if (permResult.kind !== "authorized") {
    notFound();
  }

  const errors = encodedErrors ? [decodeURIComponent(encodedErrors)] : [];

  const locationList = await db
    .select({
      id: locations.id,
      label: locations.label,
      locationType: locations.locationType,
      zone: locations.zone,
    })
    .from(locations)
    .where(and(eq(locations.isActive, true), eq(locations.locationType, "storage")))
    .orderBy(asc(locations.label));

  const initialLines =
    lotId || itemId
      ? [
          {
            lotId: lotId ?? "",
            itemId: itemId ?? "",
            qtyRequested: qty ?? "",
          },
        ]
      : undefined;

  return (
    <div className="mx-auto max-w-container">
      <PageBreadcrumb backHref="/transfers" backLabel="Transfer Queue" currentLabel="New Transfer" />

      <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
        New Transfer Request
      </h1>
      <p className="mt-1 font-body text-body-md text-text-grey">
        Request an internal location-to-location stock movement.
      </p>

      {/* Validation errors — shown when the server action returns errors */}
      {errors.length > 0 && (
        <div
          role="alert"
          className="mt-4 rounded-xl bg-status-held/10 px-4 py-3"
        >
          <p className="font-label text-label uppercase text-status-held">
            Validation errors
          </p>
          <ul className="mt-2 list-inside list-disc space-y-1">
            {errors.map((err) => (
              <li key={err} className="font-body text-body-md text-status-held">
                {err}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Create Transfer form — standard office surface */}
      <form action={handleCreateTransfer} className="mt-6 space-y-6">
        {/* Header section — office card, Level 1 elevation */}
        <div className="rounded-xl bg-surface-white shadow-elevation-1 p-6">
          <h2 className="font-heading font-semibold text-data-display text-on-surface">
            Transfer Details
          </h2>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {/* From Location ID — required */}
            <div>
              <label
                htmlFor="fromLocationId"
                className="block font-label text-label text-text-grey"
              >
                From Location{" "}
                <span aria-hidden="true" className="text-brand-red">
                  *
                </span>
                <span className="sr-only">(required)</span>
              </label>
              <SearchableSelect
                id="fromLocationId"
                name="fromLocationId"
                required
                defaultValue={fromLocationId ?? ""}
                className="mt-1 h-11 w-full rounded border border-outline-variant/30 bg-surface-white px-3 font-body text-body-md text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
              >
                <option value="">Select source location…</option>
                {locationList.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.label} ({loc.locationType} · Zone {loc.zone})
                  </option>
                ))}
              </SearchableSelect>
            </div>

            {/* To Location ID — required */}
            <div>
              <label
                htmlFor="toLocationId"
                className="block font-label text-label text-text-grey"
              >
                To Location{" "}
                <span aria-hidden="true" className="text-brand-red">
                  *
                </span>
                <span className="sr-only">(required)</span>
              </label>
              <SearchableSelect
                id="toLocationId"
                name="toLocationId"
                required
                defaultValue={toLocationId ?? ""}
                className="mt-1 h-11 w-full rounded border border-outline-variant/30 bg-surface-white px-3 font-body text-body-md text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
              >
                <option value="">Select destination location…</option>
                {locationList.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.label} ({loc.locationType} · Zone {loc.zone})
                  </option>
                ))}
              </SearchableSelect>
            </div>

            {/* Inventory Model — required */}
            <div>
              <label
                htmlFor="flowType"
                className="block font-label text-label text-text-grey"
              >
                Inventory Model{" "}
                <span aria-hidden="true" className="text-brand-red">
                  *
                </span>
                <span className="sr-only">(required)</span>
              </label>
              <SearchableSelect
                id="flowType"
                name="flowType"
                required
                defaultValue={flowType ?? ""}
                className="mt-1 h-11 w-full rounded border border-outline-variant/30 bg-surface-white px-3 font-body text-body-md text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
              >
                <option value="">Select inventory model…</option>
                <option value="vmi">VMI</option>
                <option value="trading">Trading</option>
                <option value="supplies">Supplies</option>
              </SearchableSelect>
            </div>

            {/* Reason — optional */}
            <div>
              <label
                htmlFor="reason"
                className="block font-label text-label text-text-grey"
              >
                Reason
              </label>
              <input
                id="reason"
                name="reason"
                type="text"
                defaultValue={reason ?? ""}
                placeholder="Optional reason for the transfer"
                className="mt-1 h-11 w-full rounded border border-outline-variant/30 bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
              >
              </input>
            </div>

            {/* Requires Approval — optional checkbox */}
            <div className="flex items-center gap-3 md:col-span-2">
              <input
                id="requiresApproval"
                name="requiresApproval"
                type="checkbox"
                className="h-5 w-5 rounded border border-outline-variant/30 accent-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
              />
              <label
                htmlFor="requiresApproval"
                className="font-label text-label text-text-grey"
              >
                Requires approval before execution
              </label>
            </div>
          </div>
        </div>

        {/* Transfer lines section */}
        <div className="rounded-xl bg-surface-white shadow-elevation-1 p-6">
          <h2 className="font-heading font-semibold text-data-display text-on-surface">
            Transfer Lines
          </h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Add one line for each item and lot. Enter the quantity being moved;
            the item’s pack size is used to validate whole cartons. Pallet IDs
            identify physical pallets, and cartons do not receive individual QR
            codes.
          </p>
          <div className="mt-4">
            {/* TransferLineItems is a client component — handles dynamic add/remove. */}
            <TransferLineItems initialLines={initialLines} />
          </div>
        </div>

        {/* Form actions */}
        <div className="flex flex-wrap gap-3">
          {/* Primary CTA — brand-red per ui-ux-design-plan.md §9, h-11 office touch target */}
          <button
            type="submit"
            className="flex h-11 items-center justify-center rounded bg-primary px-6 font-label text-label text-surface-white hover:bg-primary-hover motion-safe:active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100 focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
          >
            Create Transfer
          </button>
          <Link
            href="/transfers"
            className="flex h-11 items-center justify-center rounded border border-outline-variant/30 px-6 font-label text-label text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
