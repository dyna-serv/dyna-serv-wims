// Location edit page — requires locations.manage (Administrator only).

import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getLocation } from "@/lib/db/queries/locations";
import { listLocations } from "@/lib/db/queries/locations";
import { LocationForm } from "../../_components/location-form";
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

  const [location, locationList] = await Promise.all([
    getLocation(db, locationId),
    listLocations(db, { limit: 5000, offset: 0 }),
  ]);
  if (!location) notFound();
  if (!["storage", "rcv", "hold"].includes(location.zone)) {
    return (
      <section className="mx-auto max-w-2xl rounded-xl border border-outline-variant bg-surface-white p-6">
        <h1 className="font-heading text-headline-md font-semibold text-on-surface">Edit {location.label ?? location.zone}</h1>
        <p className="mt-3 text-body-md text-text-grey">This location uses the {location.zone} warehouse zone. Open Warehouse Layout to review its map position and capacity.</p>
        <Link href={`/enrollment?tab=locations&view=map&id=${location.id}`} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-4 font-semibold text-white">Open Warehouse Layout</Link>
      </section>
    );
  }
  const suggestions = {
    zones: [...new Set(locationList.rows.map((row) => row.zone))].sort(),
    racks: [...new Set(locationList.rows.map((row) => row.rack).filter((value): value is string => Boolean(value)))].sort(),
    levels: [...new Set(locationList.rows.map((row) => row.level).filter((value): value is string => Boolean(value)))].sort(),
    positions: [...new Set(locationList.rows.map((row) => row.position).filter((value): value is string => Boolean(value)))].sort(),
  };

  return (
    <div className="mx-auto max-w-2xl">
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

      <div className="rounded-xl bg-surface-white shadow-elevation-1 p-6">
        <LocationForm
          action={updateLocationAction}
          location={location}
          suggestions={suggestions}
          cancelHref={`/master-data/locations/${locationId}`}
        />
      </div>
    </div>
  );
}
