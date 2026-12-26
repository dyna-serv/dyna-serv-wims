"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef, ColumnFiltersState, PaginationState, SortingState } from "@tanstack/react-table";
import { Package, Plus, Upload } from "@/components/ui/icons";
import { DataTable } from "./DataTable";
import type { ItemListRow, ListItemsOpts } from "@/lib/db/queries/items";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { useEnrollmentTableSearch } from "./useEnrollmentTableSearch";
import { DeleteMasterRecord } from "./DeleteMasterRecord";

type OrganizationOption = { id: string; code: string; name: string };
type CategoryOption = { id: string; name: string; flowType: string | null; parentId: string | null };
type SortKey = NonNullable<ListItemsOpts["sortBy"]>;

export function ItemsEnrollmentTable({
  data,
  total,
  catalogTotal,
  canManage = false,
  search = "",
  organizations,
  categories,
  page,
  pageSize,
  organizationPartyId,
  categoryIds,
  sortBy,
  sortDirection,
}: {
  data: ItemListRow[];
  total: number;
  catalogTotal: number;
  canManage?: boolean;
  search?: string;
  organizations: OrganizationOption[];
  categories: CategoryOption[];
  page: number;
  pageSize: number;
  organizationPartyId: string;
  categoryIds: string[];
  sortBy: SortKey;
  sortDirection: "asc" | "desc";
}) {
  const tableSearch = useEnrollmentTableSearch(search);
  const { formatDate } = useFormatSettings();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [, startTransition] = useTransition();

  useEffect(() => setIsLoading(false), [search, page, pageSize, organizationPartyId, categoryIds.join(","), sortBy, sortDirection]);

  const updateQuery = (updates: Record<string, string | undefined>, resetPage = false) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    if (resetPage) params.delete("page");
    const suffix = params.toString();
    setIsLoading(true);
    startTransition(() => router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false }));
  };

  const columns = useMemo<ColumnDef<ItemListRow, unknown>[]>(() => [
    {
      accessorKey: "code",
      header: "Item Code",
      cell: (info) => <span className="font-mono font-bold text-brand-navy">{String(info.getValue())}</span>,
    },
    {
      accessorKey: "organizationCode",
      header: "Organization",
      enableSorting: true,
      cell: ({ row }) => {
        const { organizationCode, organizationName } = row.original;
        return organizationCode ? (
          <span title={organizationName ?? organizationCode} className="inline-flex max-w-32 items-center truncate rounded-full border border-brand-navy/15 bg-brand-navy/5 px-2.5 py-1 font-mono text-xs font-semibold text-brand-navy">{organizationCode}</span>
        ) : <span className="inline-flex items-center rounded-full border border-outline-variant/40 bg-slate-50 px-2.5 py-1 text-xs font-medium text-text-grey">Unassigned</span>;
      },
    },
    {
      accessorKey: "categoryId",
      header: "Category",
      enableSorting: true,
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Category",
        filterOptions: categories.map((category) => ({ label: category.name, value: category.id })),
      },
      cell: ({ row }) => <span className="text-sm text-text-grey">{row.original.categoryName || "Uncategorized"}</span>,
    },
    {
      accessorKey: "name",
      header: "Description",
      cell: (info) => <span className="block min-w-48 max-w-xl truncate font-medium text-slate-800" title={String(info.getValue())}>{String(info.getValue())}</span>,
    },
    {
      accessorKey: "uom",
      header: "UOM",
      cell: (info) => <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold uppercase text-slate-700">{String(info.getValue() || "—")}</span>,
    },
    {
      accessorKey: "isActive",
      header: "Status",
      enableSorting: true,
      cell: (info) => {
        const active = Boolean(info.getValue());
        return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${active ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-600"}`}><span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />{active ? "Active" : "Inactive"}</span>;
      },
    },
    {
      accessorKey: "createdAt",
      header: "Created Date",
      cell: (info) => <span className="whitespace-nowrap font-mono text-xs font-medium text-text-grey">{formatDate(info.getValue() as string | Date)}</span>,
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      meta: { align: "right", mobileActionDisclosure: false },
      cell: ({ row }) => <ItemActions item={row.original} canManage={canManage} />,
    },
  ], [categories, canManage, formatDate]);

  const sorting: SortingState = [{ id: sortBy, desc: sortDirection === "desc" }];
  const filters: ColumnFiltersState = categoryIds.length ? [{ id: "categoryId", value: categoryIds }] : [];

  return (
    <DataTable
      columns={columns}
      data={data}
      title="Master Material Catalog"
      subtitle="Search and manage registered materials by organization."
      titleBadge={<span className="inline-flex items-center rounded-full border border-brand-navy/15 bg-brand-navy/5 px-2.5 py-1 text-xs font-semibold text-brand-navy">{total === catalogTotal ? `${catalogTotal} materials` : `${total} of ${catalogTotal} materials`}</span>}
      icon={<Package size={18} />}
      headerToolbarPlacement="below-title"
      enableGlobalSearch
      searchLabel="Search materials"
      searchPlaceholder="Search code, description, category, or organization"
      searchValue={tableSearch.searchValue}
      onSearchValueChange={(value) => { setIsLoading(true); tableSearch.onSearchValueChange(value); }}
      toolbarFilters={(
        <label className="flex min-w-0 w-full items-center gap-2 sm:w-auto">
          <span className="shrink-0 text-xs font-semibold text-text-grey">Organization</span>
          <select
            aria-label="Filter materials by organization"
            value={organizationPartyId}
            onChange={(event) => updateQuery({ organization: event.target.value || undefined }, true)}
            className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm font-medium text-on-surface shadow-xs focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20 sm:w-48 sm:flex-none"
          >
            <option value="">All Organizations</option>
            {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.code} — {organization.name}</option>)}
          </select>
        </label>
      )}
      actions={(
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <a href="/api/enrollment/export?tab=items" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Export Materials</a>
          {canManage && <>
            <Link href="/master-data/items/import" className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"><Upload size={14} aria-hidden="true" /> Import Materials</Link>
            <Link href="/master-data/items/new" className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-brand-navy px-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2"><Plus size={14} aria-hidden="true" /> New Material</Link>
          </>}
        </div>
      )}
      serverPagination={{
        pageIndex: page - 1,
        pageSize,
        totalCount: total,
        onChange: (next: PaginationState) => updateQuery({ page: String(next.pageIndex + 1), pageSize: String(next.pageSize) }),
      }}
      serverSorting={{
        value: sorting,
        onChange: (next) => {
          const first = next[0];
          updateQuery({ sort: first?.id ?? "createdAt", direction: first?.desc ? "desc" : "asc" }, true);
        },
      }}
      serverFiltering={{
        value: filters,
        onChange: (next) => {
          const categoryFilter = next.find((filter) => filter.id === "categoryId");
          const values = Array.isArray(categoryFilter?.value) ? categoryFilter.value.map(String) : [];
          updateQuery({ category: values.length ? values.join(",") : undefined }, true);
        },
      }}
      pageSizeOptions={[10, 25, 50, 100]}
      paginationItemLabel="items"
      showRowSummary={false}
      stickyColumnIds={["code"]}
      isLoading={isLoading}
      externalFiltersActive={Boolean(organizationPartyId)}
      emptyMessage="No matching materials found"
      emptyDescription="Try changing your search or organization filter."
      onClearAllFilters={() => updateQuery({ organization: undefined, category: undefined }, true)}
      renderMobileCard={({ row }) => <MaterialMobileCard item={row.original} canManage={canManage} />}
      className="space-y-3"
    />
  );
}

function ItemActions({ item, canManage }: { item: ItemListRow; canManage: boolean }) {
  return <div className="flex items-center justify-end gap-1.5"><Link href={`/master-data/items/${item.id}`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">View</Link>{canManage && <DeleteMasterRecord target="material" id={item.id} name={item.name} />}</div>;
}

function MaterialMobileCard({ item, canManage }: { item: ItemListRow; canManage: boolean }) {
  return <article className="rounded-xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-2">
        <p className="font-mono text-sm font-bold text-brand-navy">{item.code}</p>
        <span className={`inline-flex max-w-full truncate rounded-full border px-2.5 py-1 text-xs font-semibold ${item.organizationCode ? "border-brand-navy/15 bg-brand-navy/5 text-brand-navy" : "border-outline-variant/40 bg-slate-50 text-text-grey"}`}>{item.organizationCode ?? "Unassigned"}</span>
        <p className="break-words text-sm font-medium text-on-surface">{item.name}</p>
      </div>
      <ItemActions item={item} canManage={canManage} />
    </div>
    <details className="mt-3 border-t border-outline-variant/30 pt-2 text-xs text-text-grey">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-brand-navy">More material details</summary>
      <div className="grid grid-cols-2 gap-3 pb-2">
        <span>Category<br /><strong className="text-on-surface">{item.categoryName || "Uncategorized"}</strong></span>
        <span>UOM<br /><strong className="text-on-surface">{item.uom}</strong></span>
        <span>Status<br /><strong className="text-on-surface">{item.isActive ? "Active" : "Inactive"}</strong></span>
      </div>
    </details>
  </article>;
}
