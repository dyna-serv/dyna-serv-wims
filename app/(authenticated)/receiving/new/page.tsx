// Create WRR — office pre-receiving form.
//
// Traceability:
//   specs/07-incoming-receiving/design.md §5 (pre-receiving WRR design), §5.1
//     (expected line fields)
//   specs/07-incoming-receiving/requirements.md R1 (CIPL/WRR pre-receiving staging)
//   specs/00-steering/ui-ux-design-plan.md §6 (office surface), §3 (touch targets)
//
// Surface: Office. Permission gate: receiving.confirm.
// The createWrr action stages the WRR header and every expected line together.

import { redirect, notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { createWrr } from "@/lib/actions/receiving";
import { db } from "@/lib/db/client";
import { getActiveWrrOrganizations, listActiveWrrItemOptions } from "@/lib/db/queries/items";
import { WrrNewForm } from "./_components/wrr-new-form";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";

// ─── Inline server action ─────────────────────────────────────────────────────

// Parses FormData from the create-WRR form into the structured input shape
// required by validateCreateWrr, then delegates to the createWrr server action.
// Lines are encoded as `line_N_fieldName` fields with a `lineCount` summary.
async function handleCreateWrr(formData: FormData): Promise<void> {
  "use server";
  const actionResolver = await createPageResolver();

  const lineCount = parseInt(
    (formData.get("lineCount") as string | null) ?? "0",
    10
  );

  const lines = [];
  for (let i = 0; i < lineCount; i++) {
    const rawExpectedQty = formData.get(`line_${i}_expectedQty`) as string | null;
    const rawUnitCbm = formData.get(`line_${i}_unitCbm`) as string | null;
    lines.push({
      itemId: (formData.get(`line_${i}_itemId`) as string | null) || null,
      expectedQty: rawExpectedQty ? parseFloat(rawExpectedQty) : NaN,
      unitCbm: rawUnitCbm ? parseFloat(rawUnitCbm) : NaN,
      uom: (formData.get(`line_${i}_uom`) as string | null) ?? "",
      disposition:
        ((formData.get(`line_${i}_disposition`) as string | null) ?? "store") as
          | "store"
          | "inspect",
      itemCode:
        (formData.get(`line_${i}_itemCode`) as string | null) || null,
      sourceItemCode:
        (formData.get(`line_${i}_sourceItemCode`) as string | null) || null,
      lotNumber:
        (formData.get(`line_${i}_lotNumber`) as string | null) || null,
      expectedCartonCount: (() => {
        const value = (formData.get(`line_${i}_expectedCartonCount`) as string | null)?.trim();
        return value ? Number(value) : null;
      })(),
      customerItemCode:
        (formData.get(`line_${i}_customerItemCode`) as string | null) || null,
      manufactureDate:
        (formData.get(`line_${i}_manufactureDate`) as string | null) || null,
      expiryDate:
        (formData.get(`line_${i}_expiryDate`) as string | null) || null,
      remarks:
        (formData.get(`line_${i}_remarks`) as string | null) || null,
    });
  }

  const input = {
    // Client-generated id keeps the auto-parse/import context deterministic.
    id: (formData.get("id") as string | null) || undefined,
    vendorPartyId:
      (formData.get("vendorPartyId") as string | null) ?? "",
    flowType:
      (formData.get("flowType") as string | null) ?? "",
    commercialInvoiceNo:
      (formData.get("commercialInvoiceNo") as string | null) || null,
    // Storage path of the CIPL the lines were parsed from, when the form was
    // filled by the auto-parse import. Empty when no document was imported.
    ciplFileUrl:
      (formData.get("ciplFileUrl") as string | null) || null,
    // PEZA Number is no longer collected on this form (2026-08-19 user
    // request) — wrr_documents.peza_number stays nullable and unset here.
    pezaNumber: null,
    ipNumber:
      (formData.get("ipNumber") as string | null) || null,
    mawbMblNumber:
      (formData.get("mawbMblNumber") as string | null) || null,
    lines,
  };

  const result = await createWrr(actionResolver, input);
  if (result.ok) {
    redirect(`/receiving/${result.wrrId}`);
  }

  // Redirect with encoded errors. The page re-reads them via searchParams.
  const encodedErrors = encodeURIComponent(result.errors.join("|"));
  redirect(`/receiving/new?errors=${encodedErrors}`);
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ errors?: string }>;
}

export default async function NewWrrPage({ searchParams }: PageProps) {
  const { errors: encodedErrors } = await searchParams;
  const resolver = await createPageResolver();

  // Gate: receiving.confirm — matches specs/00-steering revision-log's
  // resolved decision (02-rbac-roles design.md §3.2) and the RBAC seed
  // (supabase/migrations/0005_rbac_constraints_and_seed.sql), which never
  // grants a "receiving.create" capability to any role. Gating on that
  // nonexistent string silently blocked every session from ever reaching
  // this form — the underlying createWrr action itself already requires
  // receiving.confirm (lib/actions/receiving.ts), so this now matches.
  const permResult = await requirePermission(resolver, "receiving.confirm");
  if (permResult.kind !== "authorized") {
    notFound();
  }

  // A WRR header holds a foreign key to parties.id. Showing the available
  // source organizations prevents operators from having to discover
  // and paste an internal UUID (and avoids a database exception on submit).
  const [vendorParties, wrrItemOptions, itemPermission] = await Promise.all([
    getActiveWrrOrganizations(db),
    listActiveWrrItemOptions(db),
    requirePermission(resolver, "items.manage"),
  ]);

  const errors = encodedErrors
    ? decodeURIComponent(encodedErrors).split("|").filter(Boolean)
    : [];

  return (
    <div className="mx-auto max-w-container">
      <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel="New WRR" />

      <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
        New Warehouse Receipt Record
      </h1>
      <p className="mt-1 font-body text-body-md text-text-grey">
        Encode the CIPL/packing-list reference and expected lines before
        physical receiving begins.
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

      {/* Create WRR form — standard office surface. WrrNewForm is a client
          component: it owns Inventory Model state (shared with WrrLineItems'
          conditional Item Code label) and renders the Organization
          dropdown, header fields (no PEZA Number — no longer collected),
          expected lines, and form actions. */}
      <WrrNewForm
        action={handleCreateWrr}
        vendorParties={vendorParties}
        itemOptions={wrrItemOptions}
        canEnrollItems={itemPermission.kind === "authorized"}
      />
    </div>
  );
}
