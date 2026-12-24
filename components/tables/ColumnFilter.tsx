"use client";

import React, { createContext, useContext, useState, useRef, useEffect, useMemo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Column, Table, RowData } from "@tanstack/react-table";
import {
  Filter,
  X,
  Check,
  Calendar,
  AlertCircle,
} from "@/components/ui/icons";
import { AutosuggestSearchInput, type SearchSuggestion } from "@/components/ui/AutosuggestSearchInput";
import { FilterDateInput } from "@/components/ui/FilterDateInput";
import { readTextFilterValue, type TextFilterMode } from "@/lib/table-filter-values";

// Extend TanStack Table types with Dyna-Serv filterVariant metadata
declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    filterVariant?:
      | "text"
      | "numeric-range"
      | "date-range"
      | "multi-select"
      | "dependent-multi-select"
      | "status-pill"
      | "boolean";
    filterOptions?: Array<{ label: string; value: string | number | boolean; count?: number }>;
    parentColumnId?: string;
    filterLabel?: string;
    /** Short term definition rendered beside the column title, outside its sort button. */
    helpTerm?: string;
    helpContent?: string;
    textMode?: "contains" | "startsWith" | "equals";
    align?: "left" | "center" | "right";
    /** Keep one high-value action visible in compact record cards. */
    mobileActionDisclosure?: boolean;
  }
}

type FilterDraftContextValue = {
  values: Record<string, unknown>;
  onChange: (columnId: string, value: unknown) => void;
};

const FilterDraftContext = createContext<FilterDraftContextValue | null>(null);

export function ColumnFilterDraftProvider({
  values,
  onChange,
  children,
}: FilterDraftContextValue & { children: ReactNode }) {
  return <FilterDraftContext.Provider value={{ values, onChange }}>{children}</FilterDraftContext.Provider>;
}

function useColumnFilterState<TData extends RowData>(column: Column<TData, unknown> | undefined) {
  const draft = useContext(FilterDraftContext);
  const value = column ? (draft && column.id in draft.values ? draft.values[column.id] : column.getFilterValue()) : undefined;
  const setValue = (next: unknown) => {
    if (!column) return;
    if (draft) draft.onChange(column.id, next);
    else column.setFilterValue(next);
  };
  return [value, setValue] as const;
}

// ── Compact, trigger-anchored filter popover ─────────────────────────────────
export function ColumnFilter<TData extends RowData>({
  column,
  table,
}: {
  column: Column<TData, unknown>;
  table: Table<TData>;
}) {
  const meta = column.columnDef.meta;
  const columnHeader = typeof column.columnDef.header === "string" ? column.columnDef.header : column.id;
  const filterLabel = meta?.filterLabel || columnHeader;

  const [isOpen, setIsOpen] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);
  const [draftValue, setDraftValue] = useState<unknown>(column.getFilterValue());
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Render the popover against the document viewport rather than inside the
  // horizontally scrolling table wrapper. That wrapper clips vertical
  // overflow, which otherwise hides lower filter options.
  useEffect(() => {
    if (!isOpen) {
      setPopoverPosition(null);
      return;
    }

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const width = 280;
      const margin = 16;
      const preferredHeight = Math.min(360, window.innerHeight - margin * 2);
      const alignRight = meta?.align === "right" || rect.left + width > window.innerWidth - margin;
      const left = alignRight
        ? Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin))
        : Math.max(margin, rect.left);
      const opensBelow = rect.bottom + 8 + preferredHeight <= window.innerHeight - margin;
      const top = opensBelow
        ? rect.bottom + 8
        : Math.max(margin, rect.top - preferredHeight - 8);

      setPopoverPosition({ top: Math.min(top, window.innerHeight - preferredHeight - margin), left });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, meta?.align]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  // Determine if column currently has an active filter
  const filterValue = column.getFilterValue();
  const isActive = useMemo(() => {
    if (filterValue === undefined || filterValue === null || filterValue === "") return false;
    if (Array.isArray(filterValue)) {
      if (filterValue.length === 0) return false;
      if (filterValue.length === 2 && filterValue[0] === "" && filterValue[1] === "") return false;
      return true;
    }
    if (typeof filterValue === "boolean") return true;
    return true;
  }, [filterValue]);

  // Click outside listener
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        !popoverRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const handleClear = () => {
    setDraftValue(undefined);
  };

  const cancel = () => setIsOpen(false);
  const apply = () => {
    column.setFilterValue(draftValue);
    setIsOpen(false);
  };

  return (
    <div className="relative inline-flex items-center ml-1.5">
      {/* Funnel Trigger Button */}
      <button
        type="button"
        ref={triggerRef}
        onClick={(e) => {
          e.stopPropagation();
          if (!isOpen) setDraftValue(column.getFilterValue());
          setIsOpen(!isOpen);
        }}
        aria-label={`Filter by ${filterLabel}`}
        title={`Filter by ${filterLabel}`}
        className={`flex h-11 w-11 items-center justify-center rounded-md transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue ${
          isActive
            ? "bg-brand-navy/10 text-brand-navy ring-1 ring-brand-navy/20"
            : "text-text-grey hover:bg-slate-200/80 hover:text-on-surface"
        }`}
      >
        <Filter size={11} className={isActive ? "fill-current stroke-current" : ""} />
      </button>

      {/* Filter popover. It is a menu, so it sits on the slice 9 ladder's
          --z-menu rung with the dropdown and select panels — it used to float
          at a bare z-1000, which put it above every menu in the app and made a
          dropdown opened over it render underneath. See app/globals.css,
          "BoardUI slice 9". The backdrop blur went with it: §10 retires glass. */}
      {isOpen && popoverPosition && typeof document !== "undefined" && createPortal(
        <div
          ref={popoverRef}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label={`${filterLabel} filter`}
          className="fixed z-(--z-menu) w-[280px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-surface-white p-3 shadow-xl animate-in fade-in duration-150"
          style={{
            top: popoverPosition.top,
            left: popoverPosition.left,
            boxShadow:
              "0 12px 24px -8px rgba(15, 23, 42, 0.22), 0 4px 8px -4px rgba(15, 23, 42, 0.12)",
          }}
        >
          {/* Popover Header */}
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
            <span className="font-heading text-xs font-bold text-brand-navy flex items-center gap-1.5 truncate max-w-[190px]">
              <Filter size={12} className="text-brand-navy shrink-0" />
              <span className="truncate">{filterLabel}</span>
            </span>
            {isActive && (
              <button
                type="button"
                onClick={handleClear}
                className="text-[11px] font-bold text-rose-600 hover:text-rose-800 flex items-center gap-0.5 shrink-0"
              >
                <X size={12} /> Clear
              </button>
            )}
          </div>

          <ColumnFilterDraftProvider values={{ [column.id]: draftValue }} onChange={(_id, value) => setDraftValue(value)}>
            <ColumnFilterControl column={column} table={table} />
          </ColumnFilterDraftProvider>
          <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
            <button type="button" onClick={cancel} className="inline-flex min-h-9 items-center rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Cancel</button>
            <button type="button" onClick={apply} className="inline-flex min-h-9 items-center rounded-md bg-brand-navy px-3 text-xs font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Apply</button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Filter fields without an individual trigger, for the table-wide Filters panel. */
export function ColumnFilterControl<TData extends RowData>({
  column,
  table,
}: {
  column: Column<TData, unknown>;
  table: Table<TData>;
}) {
  const meta = column.columnDef.meta;
  const filterVariant = meta?.filterVariant || "text";
  const columnHeader = typeof column.columnDef.header === "string" ? column.columnDef.header : column.id;
  const filterLabel = meta?.filterLabel || columnHeader;

  return (
    <div className="min-w-0">
      {filterVariant === "text" && <TextFilterContent column={column} filterLabel={filterLabel} />}
      {filterVariant === "numeric-range" && <NumericRangeFilterContent column={column} />}
      {filterVariant === "date-range" && <DateRangeFilterContent column={column} />}
      {filterVariant === "multi-select" && <MultiSelectFilterContent column={column} table={table} />}
      {filterVariant === "dependent-multi-select" && <DependentMultiSelectFilterContent column={column} table={table} />}
      {filterVariant === "status-pill" && <StatusPillFilterContent column={column} />}
      {filterVariant === "boolean" && <BooleanFilterContent column={column} filterLabel={filterLabel} />}
    </div>
  );
}

// ── 1. Text Filter Variant ───────────────────────────────────────────────────
function TextFilterContent<TData extends RowData>({
  column,
  filterLabel,
}: {
  column: Column<TData, unknown>;
  filterLabel: string;
}) {
  const [filterValue, setFilterValue] = useColumnFilterState(column);
  const activeFilter = readTextFilterValue(filterValue);
  const value = activeFilter?.query ?? "";
  const [emptyMode, setEmptyMode] = useState<TextFilterMode>(column.columnDef.meta?.textMode || "contains");
  const mode = activeFilter?.mode ?? emptyMode;
  const suggestions = useMemo<SearchSuggestion[]>(() => {
    const values = Array.from(column.getFacetedUniqueValues().keys())
      .filter((item) => typeof item === "string" || typeof item === "number")
      .map((item) => String(item).trim())
      .filter(Boolean);
    return [...new Set(values)].slice(0, 8).map((item) => ({ id: item, label: item }));
  }, [column]);

  const handleInputChange = (val: string) => {
    setFilterValue(val ? { query: val, mode } : undefined);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-bold text-text-grey">
        {(["contains", "startsWith", "equals"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setEmptyMode(m);
              setFilterValue(value ? { query: value, mode: m } : undefined);
            }}
            className={`flex-1 rounded-md py-1 capitalize transition-all ${
              mode === m ? "bg-surface-white font-bold text-brand-navy shadow-xs" : "hover:text-on-surface"
            }`}
          >
            {m === "startsWith" ? "Starts with" : m}
          </button>
        ))}
      </div>
      <AutosuggestSearchInput
        value={value}
        onSearch={handleInputChange}
        onClear={() => handleInputChange("")}
        suggestions={suggestions}
        onSuggestionSelect={(suggestion) => handleInputChange(suggestion.label)}
        aria-label={`Search ${filterLabel}`}
        placeholder={`Search ${filterLabel}…`}
        suggestionsLabel={`${filterLabel} suggestions`}
        emptySuggestionsText={`No matching ${filterLabel.toLowerCase()} values.`}
        inputClassName="h-11 min-h-11 w-full rounded-lg border border-slate-200 bg-surface-white pl-10 pr-10 text-sm text-on-surface placeholder:text-text-grey focus:border-brand-navy focus:outline-hidden focus:ring-1 focus:ring-brand-navy"
      />
    </div>
  );
}

// ── 2. Numeric Range Filter Variant ──────────────────────────────────────────
function NumericRangeFilterContent<TData extends RowData>({
  column,
}: {
  column: Column<TData, unknown>;
}) {
  const [filterValue, setFilterValue] = useColumnFilterState(column);
  const [min, max] = ((filterValue as [number | "", number | ""]) || ["", ""]);

  const handleMinChange = (val: string) => {
    const num = val === "" ? "" : Number(val);
    setFilterValue(num !== "" || max !== "" ? [num, max] : undefined);
  };

  const handleMaxChange = (val: string) => {
    const num = val === "" ? "" : Number(val);
    setFilterValue(min !== "" || num !== "" ? [min, num] : undefined);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs font-bold uppercase text-text-grey">Min</label>
          <input
            type="number"
            value={min}
            onChange={(e) => handleMinChange(e.target.value)}
            placeholder="0"
            className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-surface-white px-2 text-xs font-mono text-on-surface focus:border-brand-navy focus:outline-hidden"
          />
        </div>
        <div>
          <label className="text-xs font-bold uppercase text-text-grey">Max</label>
          <input
            type="number"
            value={max}
            onChange={(e) => handleMaxChange(e.target.value)}
            placeholder="Max"
            className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-surface-white px-2 text-xs font-mono text-on-surface focus:border-brand-navy focus:outline-hidden"
          />
        </div>
      </div>
    </div>
  );
}

// ── 3. Date Range Filter Variant ─────────────────────────────────────────────
function DateRangeFilterContent<TData extends RowData>({
  column,
}: {
  column: Column<TData, unknown>;
}) {
  const [filterValue, setFilterValue] = useColumnFilterState(column);
  const [startDate, endDate] = ((filterValue as [string, string]) || ["", ""]);

  const handleStartChange = (val: string) => {
    setFilterValue(val !== "" || endDate !== "" ? [val, endDate] : undefined);
  };

  const handleEndChange = (val: string) => {
    setFilterValue(startDate !== "" || val !== "" ? [startDate, val] : undefined);
  };

  const setPreset = (days: number) => {
    const end = new Date().toISOString().split("T")[0];
    const d = new Date();
    d.setDate(d.getDate() - days);
    const start = d.toISOString().split("T")[0];
    setFilterValue([start, end]);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => setPreset(7)}
          className="flex-1 rounded-md bg-slate-100 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-200"
        >
          Last 7D
        </button>
        <button
          type="button"
          onClick={() => setPreset(30)}
          className="flex-1 rounded-md bg-slate-100 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-200"
        >
          Last 30D
        </button>
        <button
          type="button"
          onClick={() => setPreset(0)}
          className="flex-1 rounded-md bg-slate-100 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-200"
        >
          Today
        </button>
      </div>
      <div className="space-y-1.5">
        <div>
          <FilterDateInput
            label="Start date"
            value={startDate}
            onChange={(e) => handleStartChange(e.target.value)}
            className="text-[10px]"
          />
        </div>
        <div>
          <FilterDateInput
            label="End date"
            value={endDate}
            onChange={(e) => handleEndChange(e.target.value)}
            className="text-[10px]"
          />
        </div>
      </div>
    </div>
  );
}

// ── 4. Categorical Multi-Select Filter Variant ────────────────────────────────
function MultiSelectFilterContent<TData extends RowData>({
  column,
  table,
}: {
  column: Column<TData, unknown>;
  table: Table<TData>;
}) {
  const [filterValue, setFilterValue] = useColumnFilterState(column);
  const selectedValues = (filterValue as string[]) || [];
  const [search, setSearch] = useState("");

  // Extract distinct options either from meta.filterOptions or dynamically from table rows
  const options = useMemo(() => {
    if (column.columnDef.meta?.filterOptions) {
      return column.columnDef.meta.filterOptions;
    }
    const counts = new Map<string, number>();
    table.getCoreRowModel().rows.forEach((row) => {
      const rawValue = row.getValue(column.id);
      const values = Array.isArray(rawValue) ? rawValue : [rawValue];
      for (const value of values) {
        const val = String(value || "");
        if (val) counts.set(val, (counts.get(val) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ label: value, value, count }));
  }, [column, table]);

  const filteredOptions = options.filter((opt) =>
    String(opt.label).toLowerCase().includes(search.toLowerCase())
  );

  const toggleOption = (val: string) => {
    const next = selectedValues.includes(val)
      ? selectedValues.filter((v) => v !== val)
      : [...selectedValues, val];
    setFilterValue(next.length > 0 ? next : undefined);
  };

  const selectAll = () => setFilterValue(options.map((o) => String(o.value)));
  const deselectAll = () => setFilterValue(undefined);

  return (
    <div className="space-y-2">
      <AutosuggestSearchInput
        value={search}
        onSearch={setSearch}
        onClear={() => setSearch("")}
        suggestions={filteredOptions.map((option) => ({ id: String(option.value), label: String(option.label), description: option.count === undefined ? undefined : `${option.count} records` }))}
        onSuggestionSelect={(suggestion) => toggleOption(suggestion.id)}
        aria-label="Search filter options"
        placeholder="Search items…"
        suggestionsLabel="Filter value suggestions"
        emptySuggestionsText="No matching filter values."
        inputClassName="h-11 min-h-11 w-full rounded-md border border-slate-200 bg-slate-50/50 pl-10 pr-10 text-sm text-on-surface placeholder:text-text-grey focus:bg-surface-white focus:outline-hidden"
      />
      <div className="flex justify-between text-[10px] font-bold text-brand-navy">
        <button type="button" onClick={selectAll} className="hover:underline">
          Select All ({options.length})
        </button>
        <button type="button" onClick={deselectAll} className="hover:underline text-text-grey">
          Clear
        </button>
      </div>
      <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
        {filteredOptions.map((opt) => {
          const optStr = String(opt.value);
          const isChecked = selectedValues.includes(optStr);
          return (
            <label
              key={optStr}
              onClick={() => toggleOption(optStr)}
              className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-slate-100/80 cursor-pointer select-none"
            >
              <div className="flex items-center gap-2">
                <div
                  className={`flex h-3.5 w-3.5 items-center justify-center rounded border transition-colors ${
                    isChecked
                      ? "bg-brand-navy border-brand-navy text-surface-white"
                      : "border-slate-300 bg-white"
                  }`}
                >
                  {isChecked && <Check size={10} strokeWidth={3} />}
                </div>
                <span className="font-medium text-slate-800">{opt.label}</span>
              </div>
              {opt.count !== undefined && (
                <span className="text-[10px] font-mono text-text-grey">{opt.count}</span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}

// ── 5. Dependent Categorical Multi-Select Filter Variant ───────────────────────
function DependentMultiSelectFilterContent<TData extends RowData>({
  column,
  table,
}: {
  column: Column<TData, unknown>;
  table: Table<TData>;
}) {
  const parentColumnId = column.columnDef.meta?.parentColumnId || "categoryName";
  const [parentValue] = useColumnFilterState(table.getColumn(parentColumnId));
  const parentFilterValue = parentValue as string[] | undefined;

  const [filterValue, setFilterValue] = useColumnFilterState(column);
  const selectedValues = (filterValue as string[]) || [];
  const [search, setSearch] = useState("");

  // Dynamically compute options based on active parent category selection
  const options = useMemo(() => {
    const counts = new Map<string, number>();
    table.getCoreRowModel().rows.forEach((row) => {
      if (parentFilterValue && parentFilterValue.length > 0) {
        const parentVal = String(row.getValue(parentColumnId) || "");
        if (!parentFilterValue.includes(parentVal)) return;
      }
      const val = String(row.getValue(column.id) || "");
      if (val && val !== "null" && val !== "undefined") {
        counts.set(val, (counts.get(val) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ label: value, value, count }));
  }, [column, table, parentColumnId, parentFilterValue]);

  const filteredOptions = options.filter((opt) =>
    String(opt.label).toLowerCase().includes(search.toLowerCase())
  );

  const toggleOption = (val: string) => {
    const next = selectedValues.includes(val)
      ? selectedValues.filter((v) => v !== val)
      : [...selectedValues, val];
    setFilterValue(next.length > 0 ? next : undefined);
  };

  const selectAll = () => setFilterValue(options.map((o) => String(o.value)));
  const deselectAll = () => setFilterValue(undefined);

  return (
    <div className="space-y-2">
      {parentFilterValue && parentFilterValue.length > 0 && (
        <div className="rounded bg-blue-50/70 p-1.5 text-[10px] text-blue-900 border border-blue-100 flex items-center gap-1">
          <AlertCircle size={12} className="shrink-0 text-blue-700" />
          <span>Filtered by parent: <strong>{parentFilterValue.join(", ")}</strong></span>
        </div>
      )}

      <AutosuggestSearchInput
        value={search}
        onSearch={setSearch}
        onClear={() => setSearch("")}
        suggestions={filteredOptions.map((option) => ({ id: String(option.value), label: String(option.label), description: option.count === undefined ? undefined : `${option.count} records` }))}
        onSuggestionSelect={(suggestion) => toggleOption(suggestion.id)}
        aria-label="Search subcategory filter options"
        placeholder="Search subcategories…"
        suggestionsLabel="Subcategory suggestions"
        emptySuggestionsText="No matching subcategories."
        inputClassName="h-11 min-h-11 w-full rounded-md border border-slate-200 bg-slate-50/50 pl-10 pr-10 text-sm text-on-surface placeholder:text-text-grey focus:bg-surface-white focus:outline-hidden"
      />

      <div className="flex justify-between text-[10px] font-bold text-brand-navy">
        <button type="button" onClick={selectAll} className="hover:underline">
          Select All ({options.length})
        </button>
        <button type="button" onClick={deselectAll} className="hover:underline text-text-grey">
          Clear
        </button>
      </div>

      <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
        {filteredOptions.length === 0 ? (
          <p className="text-[11px] text-text-grey italic py-2">No subcategories available</p>
        ) : (
          filteredOptions.map((opt) => {
            const optStr = String(opt.value);
            const isChecked = selectedValues.includes(optStr);
            return (
              <label
                key={optStr}
                onClick={() => toggleOption(optStr)}
                className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-slate-100/80 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-3.5 w-3.5 items-center justify-center rounded border transition-colors ${
                      isChecked
                        ? "bg-brand-navy border-brand-navy text-surface-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {isChecked && <Check size={10} strokeWidth={3} />}
                  </div>
                  <span className="font-medium text-slate-800">{opt.label}</span>
                </div>
                {opt.count !== undefined && (
                  <span className="text-[10px] font-mono text-text-grey">{opt.count}</span>
                )}
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── 6. Status Pill Filter Variant ─────────────────────────────────────────────
function StatusPillFilterContent<TData extends RowData>({
  column,
}: {
  column: Column<TData, unknown>;
}) {
  const [filterValue, setFilterValue] = useColumnFilterState(column);
  const current = (filterValue as string) || "all";

  const options = [
    { value: "all", label: "All Statuses" },
    ...(column.columnDef.meta?.filterOptions ?? [
      { value: "in_stock", label: "In-Stock" },
      { value: "low_stock", label: "Low Stock" },
      { value: "out_of_stock", label: "Out of Stock" },
    ]),
  ];

  return (
    <div className="flex flex-col gap-1.5">
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          onClick={() => setFilterValue(opt.value === "all" ? undefined : opt.value)}
          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${
            current === opt.value
              ? "bg-brand-navy text-surface-white shadow-xs"
              : "hover:bg-slate-100 text-slate-700"
          }`}
        >
          <span>{opt.label}</span>
          {current === opt.value && <Check size={13} strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

// ── 7. Boolean Toggle Filter Variant ──────────────────────────────────────────
function BooleanFilterContent<TData extends RowData>({
  column,
  filterLabel,
}: {
  column: Column<TData, unknown>;
  filterLabel: string;
}) {
  const [value, setFilterValue] = useColumnFilterState(column);

  return (
    <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
      {([
        { label: "Any", value: undefined },
        { label: "Yes", value: true },
        { label: "No", value: false },
      ] as const).map((option) => {
        const selected = value === option.value;
        return <button
          key={option.label}
          type="button"
          aria-pressed={selected}
          aria-label={`${filterLabel}: ${option.label}`}
          onClick={() => setFilterValue(option.value)}
          className={`min-h-9 rounded-md px-2 ${selected ? "bg-surface-white text-brand-navy shadow-xs" : "text-text-grey hover:text-on-surface"}`}
        >{option.label}</button>;
      })}
    </div>
  );
}
