"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { PaginationState } from "@tanstack/react-table";
import type { ColumnDef } from "@tanstack/react-table";
import { Building2, Plus } from "@/components/ui/icons";
import { DataTable } from "./DataTable";
import type { PartyListRow } from "@/lib/db/queries/parties";

const ROLE_BADGE_STYLES: Record<string, { label: string; bg: string; text: string; border: string }> = {
  supplier: { label: "Supplier", bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-200" },
  vendor: { label: "Vendor", bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200" },
  customer: { label: "Customer", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
  end_customer: { label: "End Customer", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200" },
  internal_supplies: { label: "Internal Supplies", bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200" },
};

const ROLE_FILTER_OPTIONS = Object.entries(ROLE_BADGE_STYLES).map(([value, style]) => ({
  value,
  label: style.label,
}));

import { ExportDataButton } from "@/components/shared/ExportDataButton";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { useEnrollmentTableSearch } from "./useEnrollmentTableSearch";
import { EnrollmentMultiSelectFilter } from "./EnrollmentMultiSelectFilter";

export function OrganizationsEnrollmentTable({
  data,
  canManage = false,
  search = "",
  pageIndex,
  pageSize,
  total,
  selectedRoles = [],
  availableRoles = [],
}: {
  data: PartyListRow[];
  canManage?: boolean;
  search?: string;
  pageIndex?: number;
  pageSize?: number;
  total?: number;
  selectedRoles?: string[];
  availableRoles?: string[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableSearch = useEnrollmentTableSearch(search);
  const { formatDate } = useFormatSettings();
  const roleOptions = availableRoles.map((value) => ({
    value,
    label: ROLE_BADGE_STYLES[value]?.label ?? value.replace(/_/g, " "),
  }));
  const updateRoles = (values: string[]) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("role");
    values.forEach((value) => params.append("role", value));
    params.set("page", "1");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const updatePagination = (next: PaginationState) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(next.pageIndex + 1));
    params.set("pageSize", String(next.pageSize));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const columns = useMemo<ColumnDef<PartyListRow, unknown>[]>(() => [
    // 1. Organization Code
    {
      accessorKey: "code",
      header: "Code",
      meta: {
        filterVariant: "text",
        filterLabel: "Org Code",
      },
      cell: (info) => (
        <span className="font-mono font-bold text-brand-navy">{String(info.getValue())}</span>
      ),
    },

    // 2. Organization Name
    {
      accessorKey: "name",
      header: "Organization Name",
      meta: {
        filterVariant: "text",
        filterLabel: "Organization Name",
      },
      cell: (info) => {
        const row = info.row.original;
        return (
          <div>
            <span className="font-heading font-semibold text-slate-900">{String(info.getValue())}</span>
            {row.contactPerson && (
              <span className="block text-xs text-text-grey font-medium">
                Contact: {row.contactPerson} {row.email ? `(${row.email})` : ""}
              </span>
            )}
          </div>
        );
      },
    },

    // 3. Business Roles
    {
      id: "roles",
      // The roles value is an array on the row model, so expose an accessor for rendering and search.
      accessorFn: (row) => row.roles ?? [],
      header: "Business Roles",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Business Roles",
        filterOptions: ROLE_FILTER_OPTIONS,
      },
      cell: (info) => {
        const roles = info.row.original.roles ?? [];
        if (roles.length === 0) {
          return <span className="text-xs text-text-grey italic">None</span>;
        }
        return (
          <div className="flex flex-wrap gap-1">
            {roles.map((r) => {
              const style = ROLE_BADGE_STYLES[r] ?? {
                label: r.replace(/_/g, " "),
                bg: "bg-slate-100",
                text: "text-slate-700",
                border: "border-slate-200",
              };
              return (
                <span
                  key={r}
                  className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold ${style.bg} ${style.text} border ${style.border}`}
                >
                  {style.label}
                </span>
              );
            })}
          </div>
        );
      },
    },

    // 4. Email
    {
      accessorKey: "email",
      header: "Email",
      meta: {
        filterVariant: "text",
        filterLabel: "Email",
      },
      cell: (info) => <span className="font-mono text-sm text-text-grey">{String(info.getValue() || "—")}</span>,
    },

    // 4. Active Status (Status pill)
    {
      accessorKey: "isActive",
      header: "Status",
      meta: {
        filterVariant: "boolean",
        filterLabel: "Active Status",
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

    // 5. Created Date
    {
      accessorKey: "createdAt",
      header: "Enrolled Date",
      meta: {
        filterVariant: "date-range",
        filterLabel: "Enrollment Date",
      },
      cell: (info) => (
        <span className="font-mono text-sm text-text-grey font-medium">
          {formatDate(info.getValue() as string | Date)}
        </span>
      ),
    },

    // 6. Action
    {
      id: "actions",
      header: "Actions",
      meta: {
        align: "right",
        mobileActionDisclosure: false,
      },
      cell: (info) => {
        const party = info.row.original;
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Link
              href={`/master-data/parties/${party.id}`}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-3 text-sm font-semibold text-on-surface shadow-xs transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
            >
              View
            </Link>
          </div>
        );
      },
    },
  ], [formatDate]);

  return (
    <DataTable
      columns={columns}
      data={data}
      enableGlobalSearch
      searchLabel="Search organizations"
      searchValue={tableSearch.searchValue}
      onSearchValueChange={tableSearch.onSearchValueChange}
      compactFilterContent={(
        <EnrollmentMultiSelectFilter
          label="Business roles"
          options={roleOptions}
          selected={selectedRoles}
          onChange={updateRoles}
        />
      )}
      filterButtonAlwaysVisible
      compactFilterActiveCount={selectedRoles.length}
      onClearCompactFilters={() => updateRoles([])}
      {...(pageIndex !== undefined && pageSize !== undefined && total !== undefined ? {
        serverPagination: { pageIndex, pageSize, totalCount: total, onChange: updatePagination },
        pageSizeOptions: [10, 25, 50, 100],
        showRowSummary: false,
      } : {})}
      stickyColumnIds={["code"]}
      title="Organizations Directory"
      headerToolbarPlacement="below-title"
      subtitle="Master directory of Suppliers, Customers, End-Customers, and Internal Supplies organizations"
      icon={<Building2 size={18} />}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ExportDataButton
            data={data}
            downloadUrl="/api/enrollment/export?tab=parties"
            filename="organizations_directory"
            sheetName="Organizations"
            buttonLabel="Export all organizations"
            columns={[
              { header: "Code", key: "code" },
              { header: "Name", key: "name" },
              { header: "Roles", format: (r) => (r.roles || []).join(", ") },
              { header: "Contact Person", key: "contactPerson" },
              { header: "Email", key: "email" },
              { header: "Status", format: (r) => (r.isActive ? "Active" : "Inactive") },
              { header: "Enrolled Date", format: (r) => new Date(r.createdAt).toISOString().split("T")[0] },
            ]}
          />
          {canManage && (
            <Link
              href="/master-data/parties/new"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-brand-navy px-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2"
            >
              <Plus size={14} /> New Organization
            </Link>
          )}
        </div>
      }
      emptyMessage="No organizations found matching the specified filters."
    />
  );
}
