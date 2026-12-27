import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
// Item edit page — requires items.manage.

import { notFound } from "next/navigation";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import {
  getItem,
  getItemCategories,
  getActiveSupplierParties,
  getItemOrganizations,
} from "@/lib/db/queries/items";
import { ItemForm } from "../../_components/item-form";
import { updateItemAction } from "../../_actions";
import { MASTER_DATA_FORM_PANEL } from "../../../_components/presentation";

interface PageProps {
  params: Promise<{ itemId: string }>;
}

export default async function EditItemPage({ params }: PageProps) {
  const { itemId } = await params;
  const resolver = await createPageResolver();

  const perm = await requirePermission(resolver, "items.manage");
  if (perm.kind !== "authorized") {
    notFound();
  }

  const [item, categories, allSupplierParties, linkedOrganizations, canManageOrganizations] = await Promise.all([
    getItem(db, itemId),
    getItemCategories(db),
    getActiveSupplierParties(db),
    getItemOrganizations(db, itemId),
    requirePermission(resolver, "parties.manage").then((result) => result.kind === "authorized"),
  ]);

  if (!item) notFound();
  const itemModel = allSupplierParties.find((party) => party.id === item.defaultSupplierPartyId)?.defaultInventoryModel;
  const supplierParties = itemModel
    ? allSupplierParties.filter((party) => party.defaultInventoryModel === itemModel)
    : allSupplierParties;

  return (
    <div className="mx-auto max-w-3xl">
      <PageBreadcrumb backHref={`/master-data/items/${itemId}`} backLabel="Item" currentLabel="Edit Item" />
      <div className="mb-6">
        <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
          Edit Item
        </h1>
        <p className="mt-1 font-mono text-mono-md text-text-grey">
          {item.code} — {item.name}
        </p>
      </div>

      <div className={MASTER_DATA_FORM_PANEL}>
        <ItemForm
          action={updateItemAction}
          item={item}
          categories={categories}
          supplierParties={supplierParties}
          linkedOrganizations={linkedOrganizations}
          canManageOrganizations={canManageOrganizations}
          cancelHref={`/master-data/items/${itemId}`}
        />
      </div>
    </div>
  );
}
