import Link from "next/link";
import { redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getMigrationSummary } from "@/lib/actions/data-migration";
import { MigrationPalletBuilder } from "../_components/MigrationPalletBuilder";

export default async function MigrationPalletBuilderPage({
  searchParams,
}: {
  searchParams: Promise<{ batch?: string }>;
}) {
  const { batch } = await searchParams;
  if (!batch) redirect("/migration");
  const resolver = await createPageResolver();
  const [partyPermission, itemPermission, locationPermission] = await Promise.all([
    requirePermission(resolver, "parties.manage"),
    requirePermission(resolver, "items.manage"),
    requirePermission(resolver, "locations.manage"),
  ]);
  if (partyPermission.kind !== "authorized" || itemPermission.kind !== "authorized" ||
      locationPermission.kind !== "authorized" || !partyPermission.context.activeRoleKeys.includes("administrator")) {
    return <p className="mx-auto max-w-3xl px-4 py-12 text-center font-body text-body-md">You do not have permission to build migration pallets.</p>;
  }
  const summary = await getMigrationSummary(batch);
  if (!summary.ok || summary.batch.status !== "committed") redirect("/migration");

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 lg:px-8">
      <nav aria-label="Breadcrumb" className="font-body text-body-sm text-text-grey">
        <Link href="/migration" className="text-brand-blue underline underline-offset-2">Data Migration</Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">Pallet Builder</span>
      </nav>
      <header className="max-w-3xl">
        <h1 className="font-heading text-headline-md font-bold text-on-surface">Build pallets for migrated stock</h1>
        <p className="mt-2 font-body text-body-md text-text-grey">Choose a storage position, search its migrated item and lot rows, confirm the physical contents, then generate and print a Pallet ID. Stock stays visible while palletization is pending.</p>
      </header>
      <MigrationPalletBuilder batchId={batch} />
    </main>
  );
}
