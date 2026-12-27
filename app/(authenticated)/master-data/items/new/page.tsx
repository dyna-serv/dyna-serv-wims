import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
// Item create page — requires items.manage.

import { notFound } from "next/navigation";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getActiveSupplierParties, getItemCategories, getNextSuggestedItemCodes } from "@/lib/db/queries/items";
import { ItemForm } from "../_components/item-form";
import { createItemAction } from "../_actions";
import { createWrrItemAction } from "../_actions";
import { loadWrrCreationDraft } from "@/app/(authenticated)/receiving/new/_actions";
import { MASTER_DATA_FORM_PANEL } from "../../_components/presentation";

interface PageProps {
  searchParams: Promise<{ code?: string; organizationId?: string; wrrDraftId?: string; wrrLineKey?: string }>;
}

export default async function NewItemPage({ searchParams }: PageProps) {
  const resolver = await createPageResolver();
  const perm = await requirePermission(resolver, "items.manage");

  if (perm.kind !== "authorized") {
    notFound();
  }

  const { code, organizationId, wrrDraftId, wrrLineKey } = await searchParams;

  let wrrContext: { draftId: string; lineKey: string; code: string; values: { name: string; customerItemCode: string; description: string; uom: string; spq: string; volumeCbm: string } } | undefined;
  if (wrrDraftId || wrrLineKey) {
    if (!wrrDraftId || !wrrLineKey || !/^line-\d+$/.test(wrrLineKey)) notFound();
    const savedDraft = await loadWrrCreationDraft(wrrDraftId);
    if (!savedDraft || savedDraft.targetLineKey !== wrrLineKey || savedDraft.vendorPartyId !== organizationId || !savedDraft.formPayload || typeof savedDraft.formPayload !== "object") notFound();
    const payload = savedDraft.formPayload as Record<string, unknown>;
    const lineIndex = Number(wrrLineKey.slice(5));
    const value = (field: string) => String(payload[`line_${lineIndex}_${field}`] ?? "");
    wrrContext = {
      draftId: savedDraft.id,
      lineKey: wrrLineKey,
      code: value("sourceItemCode") || value("itemCode"),
      values: {
        name: value("itemDescription"),
        customerItemCode: value("customerItemCode"),
        description: value("itemDescription"),
        uom: value("uom"),
        spq: value("sourceSpq"),
        volumeCbm: value("unitCbm"),
      },
    };
  }

  const [categories, supplierParties, suggestedCodes, canManageOrganizations] = await Promise.all([
    getItemCategories(db),
    getActiveSupplierParties(db),
    getNextSuggestedItemCodes(db),
    requirePermission(resolver, "parties.manage").then((result) => result.kind === "authorized"),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageBreadcrumb backHref={wrrContext ? `/receiving/new?resumeDraftId=${encodeURIComponent(wrrContext.draftId)}` : "/enrollment?tab=items"} backLabel={wrrContext ? "Back" : "Items"} currentLabel="New Item" />
      <div className="mb-6">
        <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
          New Item Enrollment
        </h1>
        <p className="mt-1 font-body text-body-md text-text-grey">
          {wrrContext ? "Complete item details to continue your saved WRR." : "Enroll a new item in the shared master catalog."}
        </p>
      </div>

      {wrrContext && <p role="status" className="mb-4 rounded-lg border border-brand-navy/15 bg-brand-navy/5 px-3 py-2 text-sm text-brand-navy">This item came from WRR line {Number(wrrContext.lineKey.slice(5)) + 1}. Saving it returns you to that saved WRR line.</p>}

      <div className={MASTER_DATA_FORM_PANEL}>
        <ItemForm
          action={wrrContext ? createWrrItemAction : createItemAction}
          categories={categories}
          supplierParties={supplierParties}
          canManageOrganizations={canManageOrganizations}
          cancelHref={wrrContext ? `/receiving/new?resumeDraftId=${encodeURIComponent(wrrContext.draftId)}` : "/enrollment?tab=items"}
          initialCode={wrrContext?.code ?? code}
          initialPartyId={organizationId}
          initialValues={wrrContext?.values}
          wrrResumeContext={wrrContext ? { draftId: wrrContext.draftId, lineKey: wrrContext.lineKey, submitLabel: "Save Item & Continue to WRR" } : undefined}
          cancelLabel="Cancel"
          suggestedDsgcCode={suggestedCodes.nextDsgcCode}
          suggestedGenericCode={suggestedCodes.nextGenericCode}
        />
      </div>
    </div>
  );
}
