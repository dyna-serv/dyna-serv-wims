import { notFound } from "next/navigation";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { db } from "@/lib/db/client";
import { listStockView } from "@/lib/db/queries/inventory";
import { listActiveCustomerFlowParties, listActiveEndCustomers } from "@/lib/db/queries/parties";
import { evaluateExpiry } from "@/lib/inventory/expiry-policy";
import { requirePermission } from "@/lib/rbac/guard";
import { MultiItemPickListDraft } from "../../inventory/_components/MultiItemPickListDraft";
import { createPickList, requestPickListOverride } from "../../inventory/actions";

export default async function NewPickListPage() {
  const resolver = await createPageResolver();
  const [readPermission, generatePermission] = await Promise.all([
    requirePermission(resolver, "pick_list.read"),
    requirePermission(resolver, "pick_list.generate"),
  ]);
  if (readPermission.kind !== "authorized" || generatePermission.kind !== "authorized") notFound();

  const [stockRows, endCustomers, customers, itemPermission] = await Promise.all([
    listStockView(db, { includePalletSources: true }),
    listActiveEndCustomers(db),
    listActiveCustomerFlowParties(db),
    requirePermission(resolver, "items.manage"),
  ]);

  return (
    <div className="mx-auto max-w-container space-y-2">
      <PageBreadcrumb backHref="/inventory?tab=pick-lists" backLabel="Pick List Queue" currentLabel="New Pick List" />
      <h1 className="font-heading text-[24px] leading-8 font-semibold text-on-surface">New Pick List</h1>
      <p className="max-w-3xl font-body text-body-md leading-6 text-text-grey">
        Select materials or import a DRA, then review the stock allocation before reserving it.
      </p>
      <MultiItemPickListDraft
        endCustomers={endCustomers}
        customers={customers}
        canEnrollItems={itemPermission.kind === "authorized"}
        stock={stockRows.filter((row) => evaluateExpiry({ ...row, expiryPolicy: row.expiryPolicy ?? "block_release" }).eligible).map((row) => ({
          itemId: row.itemId,
          itemCode: row.itemCode,
          itemName: row.itemName,
          description: row.description ?? null,
          categoryName: row.categoryName ?? null,
          subcategoryName: row.subcategoryName ?? null,
          palletSources: row.palletSources,
          supplierItemCode: row.supplierItemCode ?? null,
          dsgcItemNumber: row.dsgcItemNumber ?? null,
          customerItemCode: row.customerItemCode ?? null,
          wrrCustomerItemCode: row.wrrCustomerItemCode ?? null,
          organizationId: row.organizationId ?? null,
          organizationName: row.organizationName ?? null,
          flowType: row.flowType,
          uom: row.uom,
          volumeCbm: row.volumeCbm ?? null,
          spq: row.spq ?? 1,
          spqMeter: row.spqMeter,
          balanceId: row.balanceId ?? `${row.lotId}:${row.locationId}`,
          lotId: row.lotId,
          lotNumber: row.lotNumber,
          receivedAt: row.receivedAt,
          expiryDate: row.expiryDate,
          expiryPolicy: row.expiryPolicy,
          expiryPolicyVersion: row.expiryPolicyVersion,
          isPerishable: row.isPerishable,
          manufactureDate: row.manufactureDate ?? null,
          locationId: row.locationId,
          locationLabel: row.locationLabel,
          availableQty: row.qtyRemaining - row.qtyCommitted,
        }))}
        createAction={createPickList}
        overrideAction={requestPickListOverride}
      />
    </div>
  );
}
