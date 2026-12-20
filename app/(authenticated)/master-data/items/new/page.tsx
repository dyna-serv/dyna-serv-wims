import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
// Item create page — requires items.manage.

import { notFound } from "next/navigation";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getActiveSupplierParties, getItemCategories, getNextSuggestedItemCodes } from "@/lib/db/queries/items";
import { ItemForm } from "../_components/item-form";
import { createItemAction } from "../_actions";
import { MASTER_DATA_FORM_PANEL } from "../../_components/presentation";

interface PageProps {
  searchParams: Promise<{ code?: string; organizationId?: string }>;
}

export default async function NewItemPage({ searchParams }: PageProps) {
  const resolver = await createPageResolver();
  const perm = await requirePermission(resolver, "items.manage");

  if (perm.kind !== "authorized") {
    notFound();
  }

  const { code, organizationId } = await searchParams;

  const [categories, supplierParties, suggestedCodes] = await Promise.all([
    getItemCategories(db),
    getActiveSupplierParties(db),
    getNextSuggestedItemCodes(db),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageBreadcrumb backHref="/enrollment?tab=items" backLabel="Items" currentLabel="New Item" />
      <div className="mb-6">
        <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
          New Item Enrollment
        </h1>
        <p className="mt-1 font-body text-body-md text-text-grey">
          Enroll a new item in the shared master catalog.
        </p>
      </div>

      <div className={MASTER_DATA_FORM_PANEL}>
        <ItemForm
          action={createItemAction}
          categories={categories}
          supplierParties={supplierParties}
          cancelHref="/enrollment?tab=items"
          initialCode={code}
          initialPartyId={organizationId}
          suggestedDsgcCode={suggestedCodes.nextDsgcCode}
          suggestedGenericCode={suggestedCodes.nextGenericCode}
        />
      </div>
    </div>
  );
}
