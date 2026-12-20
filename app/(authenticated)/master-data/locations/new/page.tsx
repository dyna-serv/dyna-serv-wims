import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
// Location create page — requires locations.manage (Administrator only).

import { notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { LocationForm } from "../_components/location-form";
import { createLocationAction } from "../_actions";
import { MASTER_DATA_FORM_PANEL } from "../../_components/presentation";

export default async function NewLocationPage() {
  const resolver = await createPageResolver();
  const perm = await requirePermission(resolver, "locations.manage");

  if (perm.kind !== "authorized") {
    notFound();
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageBreadcrumb backHref="/enrollment?tab=locations" backLabel="Locations" currentLabel="New Location" />
      <div className="mb-6">
        <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
          New Location
        </h1>
        <p className="mt-1 font-body text-body-md text-text-grey">
          Enroll a new physical storage or staging location. The location label
          is computed by the server from rack, level, and position.
        </p>
      </div>

      <div className={MASTER_DATA_FORM_PANEL}>
        <LocationForm
          action={createLocationAction}
          cancelHref="/enrollment?tab=locations"
        />
      </div>
    </div>
  );
}
