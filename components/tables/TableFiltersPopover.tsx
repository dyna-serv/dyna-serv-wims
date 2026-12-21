"use client";

import { useMemo, type ReactNode } from "react";
import type { Column, RowData, Table } from "@tanstack/react-table";
import { FilterPopover } from "@/components/ui/FilterPopover";
import { ColumnFilterControl } from "./ColumnFilter";

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0 && !(value.length === 2 && value[0] === "" && value[1] === "");
  return typeof value !== "boolean" || value;
}

export function TableFiltersPopover<TData extends RowData>({
  columns,
  table,
  extraActiveCount = 0,
  onClearAll,
  label = "Filters",
  children,
}: {
  columns: Column<TData, unknown>[];
  table: Table<TData>;
  extraActiveCount?: number;
  onClearAll?: () => void;
  label?: string;
  children?: ReactNode;
}) {
  const activeCount = useMemo(() => columns.filter((column) => hasValue(column.getFilterValue())).length + extraActiveCount, [columns, extraActiveCount, table.getState().columnFilters]);
  return <FilterPopover label={label} activeCount={activeCount} onClear={onClearAll ?? (() => columns.forEach((column) => column.setFilterValue(undefined)))}>
    {children}
    {columns.length > 0 && <div className={`${children ? "mt-4 border-t border-border pt-4" : ""} grid min-w-0 gap-4 sm:grid-cols-2`}>
      {columns.map((column) => {
        const header = typeof column.columnDef.header === "string" ? column.columnDef.header : column.id;
        const label = column.columnDef.meta?.filterLabel ?? header;
        return <section key={column.id} aria-label={label} className="min-w-0 space-y-1.5">
          <h3 className="font-label text-xs font-semibold text-text-secondary">{label}</h3>
          <ColumnFilterControl column={column} table={table} />
        </section>;
      })}
    </div>}
  </FilterPopover>;
}
