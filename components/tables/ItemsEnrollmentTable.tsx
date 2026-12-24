"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef, ColumnFiltersState, PaginationState, SortingState } from "@tanstack/react-table";
import { Package, Plus, Upload, X } from "@/components/ui/icons";
import { DataTable } from "./DataTable";
import type { ItemListRow } from "@/lib/db/queries/items";
import { ExportDataButton } from "@/components/shared/ExportDataButton";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { useEnrollmentTableSearch } from "./useEnrollmentTableSearch";
import { DeleteMasterRecord } from "./DeleteMasterRecord";

export function ItemsEnrollmentTable({
  data,
  canManage = false,
  search = "",
  pageIndex,
  pageSize,
  total,
  sorting,
  filters,
  categories,
  uoms,
  organizations,
}: {
  data: ItemListRow[];
  canManage?: boolean;
  search?: string;
  pageIndex: number;
  pageSize: number;
  total: number;
  sorting: SortingState;
  filters: ColumnFiltersState;
  categories: Array<{ id: string; name: string }>;
  uoms: string[];
  organizations: Array<{ id: string; name: string }>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableSearch = useEnrollmentTableSearch(search);
  const { formatDate } = useFormatSettings();
  const updateQuery = (updates: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === "") params.delete(key);
      else params.set(key, value);
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const columns = useMemo<ColumnDef<ItemListRow, unknown>[]>(() => [
    // 1. Item Code
    {
      accessorKey: "code",
      header: "Item Code",
      meta: {
        filterVariant: "text",
        filterLabel: "Item Code",
      },
      cell: (info) => (
        <span className="font-mono font-bold text-brand-navy">{String(info.getValue())}</span>
      ),
    },

    {
      accessorKey: "categoryName",
      header: "Category",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Category",
        filterOptions: [
          { value: "__uncategorized__", label: "Uncategorized" },
          ...categories.map((category) => ({ value: category.name, label: category.name })),
        ],
      },
      cell: ({ getValue }) => String(getValue() || "Uncategorized"),
    },

    // 3. Imported material description is stored as the canonical item name.
    {
      accessorKey: "name",
      header: "Description",
      meta: {
        filterVariant: "text",
        filterLabel: "Description",
      },
      cell: (info) => (
        <span className="font-medium text-slate-800">{String(info.getValue())}</span>
      ),
    },

    // 4. UOM
    {
      accessorKey: "uom",
      header: "UOM",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "UOM",
        filterOptions: uoms.map((uom) => ({ value: uom, label: uom })),
      },
      cell: (info) => (
        <span className="font-mono text-xs uppercase text-slate-700 font-semibold bg-slate-100 px-2 py-0.5 rounded border border-slate-200">{String(info.getValue() || "—")}</span>
      ),
    },

    // 5. Active Status
    {
      accessorKey: "isActive",
      header: "Status",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Status",
        filterOptions: [
          { value: "true", label: "Active" },
          { value: "false", label: "Inactive" },
        ],
      },
      cell: (info) => {
        const active = Boolean(info.getValue());
        return (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
              active
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-slate-100 text-slate-600 border border-slate-200"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />
            {active ? "Active" : "Inactive"}
          </span>
        );
      },
    },

    // 6. Created Date
    {
      accessorKey: "createdAt",
      header: "Created Date",
      meta: {
        filterVariant: "date-range",
        filterLabel: "Created Date",
      },
      cell: (info) => (
        <span className="font-mono text-sm text-text-grey font-medium">
          {formatDate(info.getValue() as string | Date)}
        </span>
      ),
    },

    // Organization assignment
    {
      accessorKey: "organizationId",
      header: "Organization",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Organization",
        filterOptions: [
          { value: "__unassigned__", label: "Unassigned" },
          ...organizations.map((organization) => ({ value: organization.id, label: organization.name })),
        ],
      },
      cell: ({ row }) => String(row.original.organizationName || "Unassigned"),
    },

    // 8. Actions
    {
      id: "actions",
      header: "Actions",
      meta: {
        align: "right",
        mobileActionDisclosure: false,
      },
      cell: (info) => {
        const item = info.row.original;
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Link
              href={`/master-data/items/${item.id}`}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
            >
              View
            </Link>
            {canManage && <DeleteMasterRecord target="material" id={item.id} name={item.name} />}
          </div>
        );
      },
    },
  ], [formatDate, canManage, categories, uoms, organizations]);

  const filterChips = filters.flatMap((filter) => {
    const labelById: Record<string, string> = {
      code: "Item Code",
      categoryName: "Category",
      name: "Description",
      uom: "UOM",
      isActive: "Status",
      createdAt: "Created Date",
      organizationId: "Organization",
    };
    const raw = filter.value;
    if (raw === undefined || raw === null || raw === "") return [];
    let value = "";
    if (filter.id === "createdAt" && Array.isArray(raw)) {
      value = [raw[0] ? `From ${raw[0]}` : "", raw[1] ? `To ${raw[1]}` : ""].filter(Boolean).join(" · ");
    } else if ((filter.id === "code" || filter.id === "name") && typeof raw === "object" && "query" in raw) {
      value = String((raw as { query?: unknown }).query ?? "");
    } else {
      const values = (Array.isArray(raw) ? raw : [raw]).map(String);
      value = values.map((entry) => {
        if (filter.id === "categoryName") return entry === "__uncategorized__" ? "Uncategorized" : categories.find((option) => option.name === entry)?.name ?? entry;
        if (filter.id === "organizationId") return entry === "__unassigned__" ? "Unassigned" : organizations.find((option) => option.id === entry)?.name ?? entry;
        if (filter.id === "isActive") return entry === "true" ? "Active" : entry === "false" ? "Inactive" : entry;
        return entry;
      }).join(", ");
    }
    return value ? [{ id: filter.id, label: labelById[filter.id] ?? filter.id, value }] : [];
  });
  const activeChips = [
    ...(search.trim() ? [{ id: "__search", label: "Search", value: search.trim() }] : []),
    ...filterChips,
  ];

  return (
    <DataTable
      columns={columns}
      data={data}
      enableGlobalSearch
      searchLabel="Search materials"
      searchValue={tableSearch.searchValue}
      onSearchValueChange={tableSearch.onSearchValueChange}
      initialPageSize={pageSize}
      pageSizeOptions={[10, 25, 50, 100]}
      serverPagination={{
        pageIndex,
        pageSize,
        totalCount: total,
        onChange: (next: PaginationState) => updateQuery({
          page: String(next.pageIndex + 1),
          pageSize: String(next.pageSize),
        }),
      }}
      serverSorting={{
        value: sorting,
        onChange: (next: SortingState) => updateQuery({
          sort: next[0]?.id ?? "createdAt",
          direction: next[0]?.desc === false ? "asc" : "desc",
          page: "1",
        }),
      }}
      serverFiltering={{
        value: filters,
        onChange: (next: ColumnFiltersState) => updateQuery({
          filters: next.length ? JSON.stringify(next) : null,
          page: "1",
        }),
        onClearAll: () => updateQuery({ filters: null, search: null, page: "1" }),
      }}
      mobileFilterDrawer
      deferMobileFilterApply
      headerContent={activeChips.length > 0 ? (
        <div role="group" aria-label="Active material filters" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-text-secondary">Filters</span>
          {activeChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                if (chip.id === "__search") {
                  updateQuery({ search: null, page: "1" });
                  return;
                }
                const remainingFilters = filters.filter((filter) => filter.id !== chip.id);
                updateQuery({
                  filters: remainingFilters.length ? JSON.stringify(remainingFilters) : null,
                  page: "1",
                });
              }}
              aria-label={`Remove ${chip.label} filter`}
              className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border border-brand-navy/20 bg-brand-navy/5 px-2.5 text-xs font-medium text-brand-navy hover:bg-brand-navy/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
            >
              <span className="font-semibold">{chip.label}:</span>
              <span className="truncate">{chip.value}</span>
              <X size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : undefined}
      showRowSummary={false}
      stickyColumnIds={["code"]}
      title="Master Material Catalog"
      headerToolbarPlacement="below-title"
      subtitle="Catalog of active materials and their measurement specifications"
      icon={<Package size={18} />}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ExportDataButton
            data={data}
            filename="materials_catalog"
            sheetName="Materials"
            buttonLabel="Export loaded rows"
            columns={[
              { header: "Material Code", key: "code" },
              { header: "Category", key: "categoryName" },
              { header: "Description", key: "name" },
              { header: "Organization", key: "organizationName" },
              { header: "UOM", key: "uom" },
              { header: "Status", format: (r) => (r.isActive ? "Active" : "Inactive") },
              { header: "Enrolled Date", format: (r) => new Date(r.createdAt).toISOString().split("T")[0] },
            ]}
          />
          {canManage && (
            <>
              <Link href="/master-data/items/import" className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"><Upload size={14} /> Import Materials</Link>
              <Link href="/master-data/items/new" className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-brand-navy px-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2"><Plus size={14} /> New Material</Link>
            </>
          )}
        </div>
      }
      emptyMessage="No items found matching the specified filters."
    />
  );
}
