import Link from "next/link";
import { notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import type { MigrationImportType } from "@/lib/migration/types";
import { MigrationWizard } from "../_components/MigrationWizard";

const importTypes = new Set<MigrationImportType>(["organizations", "items", "incoming", "outgoing", "opening_inventory"]);

export default async function NewMigrationPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  if (!type || !importTypes.has(type as MigrationImportType)) notFound();
  const resolver = await createPageResolver();
  const [partyPermission, itemPermission, locationPermission] = await Promise.all([
    requirePermission(resolver, "parties.manage"),
    requirePermission(resolver, "items.manage"),
    requirePermission(resolver, "locations.manage"),
  ]);
  if (partyPermission.kind !== "authorized" || itemPermission.kind !== "authorized" || locationPermission.kind !== "authorized" || !partyPermission.context.activeRoleKeys.includes("administrator")) notFound();
  const title = ({ organizations: "Organizations", items: "Items", incoming: "Incoming (IN)", outgoing: "Outgoing (OUT)", opening_inventory: "Opening Inventory" } as const)[type as Exclude<MigrationImportType, "mixed">];
  return <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 lg:px-8">
    <nav aria-label="Breadcrumb" className="font-body text-body-sm text-text-grey"><ol className="flex flex-wrap gap-2"><li><Link href="/enrollment?tab=migration" className="font-semibold text-brand-blue underline">Data Management</Link></li><li aria-hidden="true">/</li><li><Link href="/migration" className="font-semibold text-brand-blue underline">Data Migration</Link></li><li aria-hidden="true">/</li><li aria-current="page">Import {title}</li></ol></nav>
    <header><h1 className="font-heading text-headline-md font-bold text-on-surface">Import {title}</h1><p className="mt-1 font-body text-body-md text-text-grey">Upload the source file, choose the relevant worksheets, map fields, and review every record before import.</p></header>
    <MigrationWizard importType={type as MigrationImportType} />
  </div>;
}
