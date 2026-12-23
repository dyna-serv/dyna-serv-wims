import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { listMigrationHistory } from "@/lib/actions/multi-scope-migration";
import { MigrationHub } from "./_components/MigrationHub";

export default async function MigrationPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const resolver = await createPageResolver();
  const [partyPermission, itemPermission, locationPermission] = await Promise.all([
    requirePermission(resolver, "parties.manage"),
    requirePermission(resolver, "items.manage"),
    requirePermission(resolver, "locations.manage"),
  ]);
  const admin = partyPermission.kind === "authorized" && partyPermission.context.activeRoleKeys.includes("administrator");
  if (!admin || itemPermission.kind !== "authorized" || locationPermission.kind !== "authorized") {
    return <div className="mx-auto max-w-container px-4 py-12 text-center"><p className="font-body text-body-md text-text-grey">You do not have permission to run or review data migrations.</p></div>;
  }
  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);
  const result = await listMigrationHistory({ query: params.q, page, pageSize: 10 });
  if (!result.ok) return <div className="mx-auto max-w-container px-4 py-12"><p role="alert" className="rounded-lg border border-error/30 bg-error/5 p-4 font-body text-body-sm text-error">{result.error}</p></div>;
  return <MigrationHub history={result.history} query={params.q ?? ""} page={result.page} totalPages={result.totalPages} />;
}
