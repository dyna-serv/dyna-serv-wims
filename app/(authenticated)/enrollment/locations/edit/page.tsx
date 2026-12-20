import Link from "next/link";
import { notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listLocationMapRows } from "@/lib/db/queries/locations";
import { getSavedWarehouseLayout, withWarehouseMapCoordinates } from "@/lib/db/queries/warehouse-layout";
import { LocationsEditWorkspace } from "../../_components/LocationsEditWorkspace";

export default async function EditLocationsPage({ searchParams }: { searchParams: Promise<{ rack?: string }> }) {
  const { rack } = await searchParams;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "locations.manage");
  if (permission.kind !== "authorized") notFound();
  const layout = await getSavedWarehouseLayout(db);
  const rows = withWarehouseMapCoordinates(await listLocationMapRows(db), layout);

  return <div className="mx-auto max-w-container px-4 py-5">
    <Link href="/enrollment?tab=locations" className="text-sm font-semibold text-brand-navy underline">Locations</Link>
    <h1 className="mt-3 font-heading text-headline-md font-semibold text-brand-navy">Edit Locations</h1>
    <p className="mt-1 text-sm text-text-grey">Select racks, then update their configuration and storage position limits.</p>
    {layout.editingReady ? <LocationsEditWorkspace layout={layout} rows={rows} initialRack={rack} /> : <p role="alert" className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Location editing is unavailable until the warehouse layout database update is applied.</p>}
  </div>;
}
