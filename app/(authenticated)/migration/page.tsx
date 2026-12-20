import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { MigrationWizard } from "./_components/MigrationWizard";

export default async function MigrationPage() {
  const resolver = await createPageResolver();
  const [partyPermission, itemPermission, locationPermission] = await Promise.all([
    requirePermission(resolver, "parties.manage"),
    requirePermission(resolver, "items.manage"),
    requirePermission(resolver, "locations.manage"),
  ]);
  if (partyPermission.kind !== "authorized" || itemPermission.kind !== "authorized" || locationPermission.kind !== "authorized" || !partyPermission.context.activeRoleKeys.includes("administrator")) {
    return (
      <div className="mx-auto max-w-container px-4 py-12 text-center">
        <p className="font-body text-body-md text-text-grey">You do not have permission to run a data migration.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 lg:px-8">
      <div className="text-center">
        <h1 className="font-heading text-headline-lg font-bold text-on-surface">Data Migration</h1>
        <p className="mx-auto mt-2 max-w-2xl font-body text-body-md text-text-grey">Import workbook data for one or more organizations and inventory models. Review every sheet and resolve mappings before anything is committed.</p>
      </div>
      <div className="mt-8"><MigrationWizard /></div>
    </div>
  );
}
