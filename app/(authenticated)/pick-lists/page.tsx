// Pick Lists — dedicated operational queue for committed outbound work.
//
// This index provides the allocated To Pick queue. Approved lists move to the
// separate Dispatch queue under /outgoing.

import Link from "next/link";
import { notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { db } from "@/lib/db/client";
import { listPickLists } from "@/lib/db/queries/withdrawals";
import { requirePermission } from "@/lib/rbac/guard";
import { CreatePickListLink } from "./_components/CreatePickListLink";
import { PickListsFilterableTable } from "./_components/PickListsFilterableTable";

export default async function PickListsIndexPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const resolver = await createPageResolver();
  const [permission, generatePermission, executePermission] = await Promise.all([
    requirePermission(resolver, "pick_list.read"),
    requirePermission(resolver, "pick_list.generate"),
    requirePermission(resolver, "pick_list.execute"),
  ]);

  if (permission.kind !== "authorized") {
    notFound();
  }

  const canGenerate = generatePermission.kind === "authorized";
  const canExecute = executePermission.kind === "authorized";
  const { tab } = await searchParams;
  const isDeleted = tab === "deleted";
  const { rows, total } = await listPickLists(db, {
    limit: 50,
    offset: 0,
    ...(isDeleted ? { deleted: true } : { status: "allocated" }),
  });

  return (
    <div className="mx-auto max-w-container">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-headline-md font-extrabold text-on-surface">
            Pick Lists
          </h1>
          <p className="mt-1 font-body text-body-md text-text-grey">
            Review allocated outbound work, edit it before approval, and move approved lists to Dispatch.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/inventory"
            className="inline-flex min-h-11 items-center justify-center rounded border border-outline-variant/30 bg-surface-white px-4 font-label text-label font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
          >
            Stock View
          </Link>
          {canGenerate && <CreatePickListLink />}
        </div>
      </div>

      <nav data-floor-tabs className="mt-6 flex gap-1 border-b border-outline-variant/30" aria-label="Pick list views">
        <Link href="/pick-lists" aria-current={!isDeleted ? "page" : undefined} className={`border-b-2 px-4 py-3 font-label text-label font-bold ${!isDeleted ? "border-brand-primary text-brand-primary" : "border-transparent text-text-grey"}`}>Open</Link>
        <Link href="/pick-lists?tab=deleted" aria-current={isDeleted ? "page" : undefined} className={`border-b-2 px-4 py-3 font-label text-label font-bold ${isDeleted ? "border-brand-primary text-brand-primary" : "border-transparent text-text-grey"}`}>Deleted</Link>
      </nav>

      <div className="mt-6">
        <PickListsFilterableTable
          rows={rows}
          total={total}
          canExecute={canExecute}
          isDeleted={isDeleted}
        />
      </div>
    </div>
  );
}
