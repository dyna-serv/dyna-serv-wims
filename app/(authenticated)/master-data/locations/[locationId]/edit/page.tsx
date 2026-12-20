import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
// Location edit page — requires locations.manage (Administrator only).

import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getLocation } from "@/lib/db/queries/locations";
import { listLocationMapRows } from "@/lib/db/queries/locations";
import { getSavedWarehouseLayout, withWarehouseMapCoordinates } from "@/lib/db/queries/warehouse-layout";
import { WarehouseCapacityEditor } from "@/app/(authenticated)/enrollment/_components/WarehouseRackEditor";
import { LocationForm } from "../../_components/location-form";
import { MASTER_DATA_FORM_PANEL } from "../../../_components/presentation";
import { updateLocationAction } from "../../_actions";

interface PageProps {
  params: Promise<{ locationId: string }>;
}

export default async function EditLocationPage({ params }: PageProps) {
  const { locationId } = await params;
  const resolver = await createPageResolver();

  const perm = await requirePermission(resolver, "locations.manage");
  if (perm.kind !== "authorized") {
    notFound();
  }

  const [location, layout, mapRows] = await Promise.all([
    getLocation(db, locationId),
    getSavedWarehouseLayout(db),
    listLocationMapRows(db),
  ]);
  if (!location) notFound();
  const mapLocation = withWarehouseMapCoordinates(mapRows, layout).find((row) => row.id === locationId);
  if (!["storage", "rcv", "hold"].includes(location.zone)) {
    return (
      <section className="mx-auto max-w-2xl rounded-xl border border-outline-variant bg-surface-white p-6">
        <PageBreadcrumb backHref="/enrollment?tab=locations" backLabel="Locations" currentLabel="Edit Location" />
        <h1 className="font-heading text-headline-md font-semibold text-on-surface">Edit {location.label ?? location.zone}</h1>
        <p className="mt-3 text-body-md text-text-grey">This location uses the {location.zone} warehouse zone. Open Warehouse Layout to review its map position and capacity.</p>
        <Link href={`/enrollment?tab=locations&view=map&id=${location.id}`} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-4 font-semibold text-white">Open Warehouse Layout</Link>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageBreadcrumb backHref={`/master-data/locations/${locationId}`} backLabel="Location" currentLabel="Edit Location" />
      <div className="mb-6">
        <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
          Edit Location
        </h1>
        <p className="mt-1 font-mono text-mono-md text-text-grey">
          {location.label ?? `${location.zone.toUpperCase()} tracking zone`}
        </p>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          Changing rack, level, or position will recompute the label
          server-side and validate its uniqueness before saving.
        </p>
      </div>

      <div className={MASTER_DATA_FORM_PANEL}>
        <LocationForm
          key={`${location.id}:${location.maxCbmCapacity}`}
          action={updateLocationAction}
          location={location}
          cancelHref={`/master-data/locations/${locationId}`}
          capacityManagedByLayout
        />
      </div>
      {location.locationType === "storage" && mapLocation && (
        layout.editingReady ? (
          <div className="mt-5">
            <WarehouseCapacityEditor layout={layout} location={mapLocation} />
          </div>
        ) : (
          <section className="mt-5 rounded-xl border border-outline-variant bg-surface-white p-4 text-body-sm text-text-grey">
            Storage capacity editing is unavailable until the warehouse layout database update is applied.
          </section>
        )
      )}
    </div>
  );
}
