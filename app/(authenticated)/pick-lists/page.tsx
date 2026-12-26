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
import type { ColumnFiltersState, SortingState } from "@tanstack/react-table";
import { readTextFilterValue } from "@/lib/table-filter-values";

export default async function PickListsIndexPage({ searchParams }: { searchParams: Promise<{ tab?: string; search?: string; page?: string; pageSize?: string; sort?: string; direction?: string; filters?: string; error?: string }> }) {
  const resolver = await createPageResolver();
  const [permission, generatePermission] = await Promise.all([
    requirePermission(resolver, "pick_list.read"),
    requirePermission(resolver, "pick_list.generate"),
  ]);
  const executePermission = await requirePermission(resolver, "pick_list.execute");

  if (permission.kind !== "authorized") {
    notFound();
  }

  const canGenerate = generatePermission.kind === "authorized";
  const { tab, search, page: pageParam, pageSize: pageSizeParam, sort, direction, filters: filtersParam, error } = await searchParams;
  const isDeleted = tab === "deleted";
  const isArchived = tab === "archived";
  const parsedPage = Number(pageParam ?? 1);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 100_000) : 1;
  const parsedPageSize = Number(pageSizeParam ?? 10);
  const pageSize = [10, 25, 50, 100].includes(parsedPageSize) ? parsedPageSize : 10;
  const validSorts = new Set(["date", "pickListNumber", "status", "flowType", "recipient", "createdAt"]);
  const sorting: SortingState = [{ id: sort && validSorts.has(sort) ? sort : "date", desc: direction ? direction === "desc" : true }];
  const filters = parsePickListFilters(filtersParam);
  const { rows, total } = await listPickLists(db, {
    limit: pageSize,
    offset: (page - 1) * pageSize,
    search,
    filters,
    sorting: sorting[0],
    ...(isDeleted ? { deleted: true } : isArchived ? { archived: true } : { status: "allocated" }),
  });

  return (
    <div className="mx-auto max-w-container">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-headline-md font-extrabold text-on-surface">
            Pick Lists
          </h1>
          <p className="mt-1 font-body text-body-md text-text-grey">
            Track supervisor review, physical picking, dispatch approval, and completed Pick Lists.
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
        <Link href="/pick-lists" aria-current={!isDeleted && !isArchived ? "page" : undefined} className={`border-b-2 px-4 py-3 font-label text-label font-bold ${!isDeleted && !isArchived ? "border-brand-primary text-brand-primary" : "border-transparent text-text-grey"}`}>Open Queue</Link>
        <Link href="/pick-lists?tab=archived" aria-current={isArchived ? "page" : undefined} className={`border-b-2 px-4 py-3 font-label text-label font-bold ${isArchived ? "border-brand-primary text-brand-primary" : "border-transparent text-text-grey"}`}>Archived</Link>
        <Link href="/pick-lists?tab=deleted" aria-current={isDeleted ? "page" : undefined} className={`border-b-2 px-4 py-3 font-label text-label font-bold ${isDeleted ? "border-brand-primary text-brand-primary" : "border-transparent text-text-grey"}`}>Deleted</Link>
      </nav>

      {error && <p role="alert" className="mt-3 rounded-lg border border-status-held/40 bg-status-held/5 p-3 text-body-sm text-on-surface">{error === "approval_started" ? "This Pick List has entered approval and cannot be deleted. Open its details to review the current status." : error === "reservation_changed" ? "The stock reservation changed. Refresh the Pick List before trying again." : "This Pick List is no longer available for deletion. Refresh the queue to see its current status."}</p>}

      <div className="mt-6">
        <PickListsFilterableTable
          rows={rows}
          total={total}
          isDeleted={isDeleted}
          isArchived={isArchived}
          canExecute={executePermission.kind === "authorized"}
          search={search ?? ""}
          pageIndex={page - 1}
          pageSize={pageSize}
          sorting={sorting}
          filters={filters}
        />
      </div>
    </div>
  );
}

function parsePickListFilters(raw?: string): ColumnFiltersState {
  if (!raw || raw.length > 4_000) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry): ColumnFiltersState => {
      if (!entry || typeof entry !== "object" || !("id" in entry) || !("value" in entry) || typeof entry.id !== "string") return [];
      if (["pickListNumber", "recipient"].includes(entry.id) && readTextFilterValue(entry.value)) return [{ id: entry.id, value: entry.value }];
      if (["status", "flowType"].includes(entry.id) && Array.isArray(entry.value) && entry.value.every((value: unknown) => typeof value === "string")) return [{ id: entry.id, value: entry.value }];
      return [];
    });
  } catch {
    return [];
  }
}
