// Item detail page.
//
// Traceability: specs/06-party-and-item-enrollment/design.md §6

import Link from "next/link";
import { EnrollmentSavedNotice } from "@/components/ui/EnrollmentSavedNotice";
import { notFound } from "next/navigation";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getItem, getItemOrganizations } from "@/lib/db/queries/items";
import { DeactivateItemSection } from "../_components/item-deactivate";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { DetailCard, DetailPageHeader, DetailSectionHeading } from "@/components/global/DetailPage";
import { MASTER_DATA_PRIMARY_ACTION } from "../../_components/presentation";

interface PageProps {
  params: Promise<{ itemId: string }>;
  searchParams: Promise<{ notice?: string }>;
}

export default async function ItemDetailPage({ params, searchParams }: PageProps) {
  const { itemId } = await params;
  const { notice } = await searchParams;
  const resolver = await createPageResolver();

  const readPerm = await requirePermission(resolver, "items.read");
  if (readPerm.kind !== "authorized") {
    notFound();
  }

  const [item, linkedOrganizations, canManage] = await Promise.all([
    getItem(db, itemId),
    getItemOrganizations(db, itemId),
    requirePermission(resolver, "items.manage").then(
      (r) => r.kind === "authorized",
    ),
  ]);

  if (!item) notFound();

  return (
    <div className="mx-auto max-w-container space-y-6">
      <EnrollmentSavedNotice notice={notice} record="Material" />
      <DetailPageHeader
        breadcrumb={<PageBreadcrumb backHref="/enrollment?tab=items" backLabel="Items" currentLabel={item.code} monoCurrent />}
        title={item.name}
        subtitle={<span className="font-mono">{item.code}</span>}
        actions={canManage ? <Link href={`/master-data/items/${itemId}/edit`} className={MASTER_DATA_PRIMARY_ACTION}>Edit</Link> : undefined}
        badges={item.isActive
          ? <span className="inline-flex items-center rounded-full bg-status-available/10 px-3 py-1 font-body text-sm text-status-available">Active</span>
          : <span className="inline-flex items-center rounded-full bg-status-neutral/10 px-3 py-1 font-body text-sm text-status-neutral">Inactive</span>}
      />

      {/* Core identifiers */}
      <DetailCard>
        <DetailSectionHeading title="Item Information" />
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="font-label text-label text-text-grey">Barcode</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.barcode}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Item Type</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface capitalize">
              {item.itemType.replace(/_/g, " ")}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">UOM</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface uppercase">
              {item.uom}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Currency</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {item.currency}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">SPQ</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.spq}
            </dd>
          </div>
          {item.spqMeter && (
            <div>
              <dt className="font-label text-label text-text-grey">
                SPQ Meter
              </dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {item.spqMeter} m
              </dd>
            </div>
          )}
          <div>
            <dt className="font-label text-label text-text-grey">
              Supplier Item Code
            </dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.supplierItemCode ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              DSGC Item Number
            </dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.dsgcItemNumber ?? "—"}
            </dd>
          </div>
          {item.description && (
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="font-label text-label text-text-grey">
                Description
              </dt>
              <dd className="mt-1 font-body text-body-md text-on-surface">
                {item.description}
              </dd>
            </div>
          )}
        </dl>
      </DetailCard>

      <DetailCard>
        <DetailSectionHeading title="Linked Organizations" />
        {linkedOrganizations.length ? (
          <div className="mt-3 flex flex-wrap gap-2" aria-label="Linked Organizations">
            {linkedOrganizations.map((organization) => (
              <span key={organization.id} title={organization.name} className="inline-flex min-h-8 items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 font-label text-sm font-semibold text-brand-navy">
                {organization.code}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-3 font-body text-body-md text-text-grey">No organizations assigned.</p>
        )}
      </DetailCard>

      {/* Dimensions and volume */}
      <DetailCard>
        <DetailSectionHeading title="Dimensions & Volume" />
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="font-label text-label text-text-grey">Length</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.lengthCm ? `${item.lengthCm} cm` : "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Width</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.widthCm ? `${item.widthCm} cm` : "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Height</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.heightCm ? `${item.heightCm} cm` : "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Volume CBM
            </dt>
            <dd className="mt-1 font-mono text-mono-md font-bold text-on-surface">
              {item.volumeCbm} m³
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Weight</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.weightKg ? `${item.weightKg} kg` : "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Boxes per Pallet
            </dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.boxesPerPallet ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Min Reorder Level
            </dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.minReorderLevel}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Perishable
            </dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {item.isPerishable ? "Yes" : "No"}
            </dd>
          </div>
        </dl>
      </DetailCard>

      {/* Deactivation zone */}
      {canManage && item.isActive && (
        <DetailCard>
          <DetailSectionHeading title="Danger Zone" description="Deactivating an item prevents it from being selected in new transactions. Existing linked records are not deleted." />
          <div className="mt-4">
            <DeactivateItemSection itemId={itemId} />
          </div>
        </DetailCard>
      )}

      {/* Pricing */}
      <DetailCard>
        <DetailSectionHeading title="Pricing" />
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="font-label text-label text-text-grey">
              Buying Price ({item.currency})
            </dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.buyingPrice ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Selling Price ({item.currency})
            </dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {item.sellingPrice ?? "—"}
            </dd>
          </div>
        </dl>
      </DetailCard>
    </div>
  );
}
