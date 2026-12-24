"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { Column, RowData, Table } from "@tanstack/react-table";
import { FilterPopover } from "@/components/ui/FilterPopover";
import { ColumnFilterControl, ColumnFilterDraftProvider } from "./ColumnFilter";

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0 && !(value.length === 2 && value[0] === "" && value[1] === "");
  return true;
}

export function TableFiltersPopover<TData extends RowData>({
  columns,
  table,
  extraActiveCount = 0,
  onClearAll,
  label = "Filters",
  children,
  applyOnConfirm = false,
  mobileDrawer = false,
}: {
  columns: Column<TData, unknown>[];
  table: Table<TData>;
  extraActiveCount?: number;
  onClearAll?: () => void;
  label?: string;
  children?: ReactNode;
  applyOnConfirm?: boolean;
  mobileDrawer?: boolean;
}) {
  const [draftValues, setDraftValues] = useState<Record<string, unknown>>({});
  const activeCount = useMemo(() => columns.filter((column) => hasValue(column.getFilterValue())).length + extraActiveCount, [columns, extraActiveCount, table.getState().columnFilters]);
  const startDraft = (open: boolean) => {
    if (open) setDraftValues(Object.fromEntries(columns.map((column) => [column.id, column.getFilterValue()])));
  };
  const clearDraft = () => setDraftValues(Object.fromEntries(columns.map((column) => [column.id, undefined])));
  const applyDraft = () => {
    const columnIds = new Set(columns.map((column) => column.id));
    const next = table.getState().columnFilters.filter((filter) => !columnIds.has(filter.id));
    for (const column of columns) {
      const value = draftValues[column.id];
      if (hasValue(value)) next.push({ id: column.id, value });
    }
    table.setColumnFilters(next);
  };
  return <FilterPopover
    label={label}
    activeCount={activeCount}
    onClear={applyOnConfirm ? undefined : onClearAll ?? (() => columns.forEach((column) => column.setFilterValue(undefined)))}
    mobileDrawer={mobileDrawer}
    showApplyActions={applyOnConfirm}
    onApply={applyDraft}
    onCancel={() => undefined}
    onOpenChange={applyOnConfirm ? startDraft : undefined}
  >
    {children}
    {columns.length > 0 && <div className={`${children ? "mt-4 border-t border-border pt-4" : ""} grid min-w-0 gap-4 sm:grid-cols-2`}>
      {applyOnConfirm ? <ColumnFilterDraftProvider values={draftValues} onChange={(id, value) => setDraftValues((current) => ({ ...current, [id]: value }))}>
        {columns.map((column) => {
          const header = typeof column.columnDef.header === "string" ? column.columnDef.header : column.id;
          const columnLabel = column.columnDef.meta?.filterLabel ?? header;
          return <section key={column.id} aria-label={columnLabel} className="min-w-0 space-y-1.5">
            <h3 className="font-label text-xs font-semibold text-text-secondary">{columnLabel}</h3>
            <ColumnFilterControl column={column} table={table} />
          </section>;
        })}
      </ColumnFilterDraftProvider> : columns.map((column) => {
        const header = typeof column.columnDef.header === "string" ? column.columnDef.header : column.id;
        const columnLabel = column.columnDef.meta?.filterLabel ?? header;
        return <section key={column.id} aria-label={columnLabel} className="min-w-0 space-y-1.5">
          <h3 className="font-label text-xs font-semibold text-text-secondary">{columnLabel}</h3>
          <ColumnFilterControl column={column} table={table} />
        </section>;
      })}
    </div>}
  </FilterPopover>;
}
