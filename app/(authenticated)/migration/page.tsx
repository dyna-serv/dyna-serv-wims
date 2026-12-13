import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { MigrationUploadForm } from "./_components/MigrationUploadForm";
import { BusinessTermHelp } from "@/components/ui/BusinessTermHelp";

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
        <p className="mx-auto mt-2 max-w-2xl font-body text-body-md text-text-grey">Move the approved UBoT VMI opening snapshot into the warehouse system in four controlled steps.</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 font-body text-body-sm text-text-secondary">
          <span>About this import:</span>
          <BusinessTermHelp term="opening stock" content="Opening stock is the initial on-hand quantity recorded for inventory that existed before WIMS began tracking its movements." />
          <BusinessTermHelp term="staging" content="Staging reads the workbook and prepares records for review. It does not create opening stock; that happens only after approval and confirmation." />
          <BusinessTermHelp term="UBoT VMI snapshot" content="The approved legacy workbook snapshot for vendor-owned inventory. Review its imported rows and exceptions before confirming the opening stock." />
        </div>
      </div>
      <div className="mt-8"><MigrationUploadForm /></div>
    </div>
  );
}
