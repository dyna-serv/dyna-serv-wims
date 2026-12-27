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
import { loadWrrCreationDraft, refreshWrrCreationDraft } from "./_actions";
import { wrrCreationDrafts } from "@/lib/db/schema";
import { and, eq, isNull, or } from "drizzle-orm";

// ─── Inline server action ─────────────────────────────────────────────────────

// Parses FormData from the create-WRR form into the structured input shape
// required by validateCreateWrr, then delegates to the createWrr server action.
// Lines are encoded as `line_N_fieldName` fields with a `lineCount` summary.
async function handleCreateWrr(_previousState: { errors: string[] }, formData: FormData): Promise<{ errors: string[] }> {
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
      ipNumber:
        (formData.get(`line_${i}_ipNumber`) as string | null) || null,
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
    ipNumber: null,
    mawbMblNumber:
      (formData.get("mawbMblNumber") as string | null) || null,
    lines,
  };

  const draftId = String(formData.get("id") ?? "");
  const refreshedDraft = await refreshWrrCreationDraft(draftId, formData);
  if (!refreshedDraft) return { errors: ["The draft could not be saved. Your entered values are still here; retry the save or contact an administrator if it continues."] };

  const result = await createWrr(actionResolver, input);
  if (result.ok) {
    redirect(`/receiving?tab=wrrs&created=${encodeURIComponent(result.wrrId)}`);
  }

  // Return errors in-place so controlled shipment-line state and the CIPL
  // review remain available for correction without a redirect.
  return { errors: result.errors };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ errors?: string; resumeDraftId?: string; lineKey?: string; itemId?: string }>;
}

export default async function NewWrrPage({ searchParams }: PageProps) {
  const { errors: encodedErrors, resumeDraftId, lineKey, itemId } = await searchParams;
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

  let initialDraft: { id: string; payload: Record<string, string>; targetLineKey: string | null; resolvedItemId: string | null } | undefined;
  if (resumeDraftId) {
    const saved = await loadWrrCreationDraft(resumeDraftId);
    if (saved && saved.formPayload && typeof saved.formPayload === "object") {
      const payload = Object.fromEntries(Object.entries(saved.formPayload).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
      let resolvedItemId = saved.resolvedItemId;
      if (lineKey && itemId && saved.targetLineKey === lineKey && /^line-\d+$/.test(lineKey)) {
        const item = wrrItemOptions.find((candidate) => candidate.id === itemId);
        const itemOrganizationIds = item?.organizationPartyIds?.length ? item.organizationPartyIds : item?.organizationPartyId ? [item.organizationPartyId] : [];
        if (item && itemOrganizationIds.includes(saved.vendorPartyId) && (!saved.resolvedItemId || saved.resolvedItemId === item.id)) {
          const lineIndex = Number(lineKey.slice(5));
          const spq = Number(item.spq);
          const sourceQuantity = Number(payload[`line_${lineIndex}_sourceQuantity`]);
          const unit = payload[`line_${lineIndex}_sourceQuantityUnit`];
          const totalUnits = unit === "boxes" && Number.isInteger(sourceQuantity) && sourceQuantity > 0
            ? sourceQuantity * spq
            : Number(payload[`line_${lineIndex}_expectedQty`]) || sourceQuantity;
          payload[`line_${lineIndex}_itemId`] = item.id;
          payload[`line_${lineIndex}_itemCode`] = item.code;
          payload[`line_${lineIndex}_itemDescription`] = item.description?.trim() || item.name;
          payload[`line_${lineIndex}_uom`] = item.uom.toLowerCase();
          payload[`line_${lineIndex}_unitCbm`] = item.volumeCbm;
          payload[`line_${lineIndex}_sourceSpq`] = String(item.spq);
          payload[`line_${lineIndex}_expectedQty`] = String(totalUnits || "");
          if (unit === "boxes" && Number.isInteger(sourceQuantity)) payload[`line_${lineIndex}_expectedCartonCount`] = String(sourceQuantity);
          else if (Number.isInteger(totalUnits) && spq > 0 && totalUnits % spq === 0) payload[`line_${lineIndex}_expectedCartonCount`] = String(totalUnits / spq);
          payload[`line_${lineIndex}_isImportedSource`] = "true";
          const updatedDraft = await db.update(wrrCreationDrafts).set({ formPayload: payload, resolvedItemId: item.id, updatedAt: new Date() }).where(and(
            eq(wrrCreationDrafts.id, saved.id),
            eq(wrrCreationDrafts.createdByUserId, saved.createdByUserId),
            or(isNull(wrrCreationDrafts.resolvedItemId), eq(wrrCreationDrafts.resolvedItemId, item.id)),
          )).returning({ id: wrrCreationDrafts.id });
          if (updatedDraft.length === 1) resolvedItemId = item.id;
          else {
            const latest = await loadWrrCreationDraft(saved.id);
            if (latest?.formPayload && typeof latest.formPayload === "object") Object.assign(payload, latest.formPayload);
            resolvedItemId = latest?.resolvedItemId ?? null;
          }
        }
      }
      initialDraft = { id: saved.id, payload, targetLineKey: saved.targetLineKey, resolvedItemId };
    }
  }

  const errors = encodedErrors
    ? decodeURIComponent(encodedErrors).split("|").filter(Boolean)
    : [];

  return (
    <div className="mx-auto max-w-container space-y-2">
      <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel="New WRR" />

      <h1 className="font-heading text-[24px] leading-8 font-semibold text-on-surface">
        New WRR
      </h1>
      <p className="max-w-3xl font-body text-body-md leading-6 text-text-grey">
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
        initialDraft={initialDraft}
      />
    </div>
  );
}
