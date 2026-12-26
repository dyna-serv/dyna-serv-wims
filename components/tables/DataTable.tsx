"use client";

import React, { useState, useMemo, type ReactNode } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getGroupedRowModel,
  getExpandedRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
  type ColumnFiltersState,
  type GroupingState,
  type ExpandedState,
  type PaginationState,
  type Row,
  type FilterFn,
} from "@tanstack/react-table";
import {
  ChevronRight,
  ChevronDown,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Layers,
  Database,
} from "@/components/ui/icons";
import { TableFiltersPopover } from "./TableFiltersPopover";
import { ColumnFilter } from "./ColumnFilter";
import { AutosuggestSearchInput, type SearchSuggestion } from "@/components/ui/AutosuggestSearchInput";
import { TablePagination } from "@/components/ui/TablePagination";
import { BusinessTermHelp } from "@/components/ui/BusinessTermHelp";
import { readTextFilterValue } from "@/lib/table-filter-values";

// ── Built-in Standard TanStack Filter Functions ───────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const customFilterFns: Record<string, FilterFn<any>> = {
  // Text search
  textSearch: (row, columnId, filterValue: unknown) => {
    const filter = readTextFilterValue(filterValue);
    if (!filter) return true;
    const cellValue = String(row.getValue(columnId) || "").toLowerCase();
    const query = filter.query.toLowerCase();
    if (filter.mode === "startsWith") return cellValue.startsWith(query);
    if (filter.mode === "equals") return cellValue === query;
    return cellValue.includes(query);
  },

  // Numeric Range [min, max]
  numericRange: (row, columnId, filterValue: [number | "", number | ""]) => {
    if (!filterValue) return true;
    const [min, max] = filterValue;
    const cellValue = Number(row.getValue(columnId) || 0);
    if (min !== "" && cellValue < Number(min)) return false;
    if (max !== "" && cellValue > Number(max)) return false;
    return true;
  },

  // Date Range [startDate, endDate]
  dateRange: (row, columnId, filterValue: [string, string]) => {
    if (!filterValue) return true;
    const [start, end] = filterValue;
    const cellValue = row.getValue(columnId);
    if (!cellValue) return false;
    const rowDate = new Date(cellValue as string | Date).toISOString().split("T")[0];
    if (start && rowDate < start) return false;
    if (end && rowDate > end) return false;
    return true;
  },

  // Multi-Select / Dependent Multi-Select
  multiSelect: (row, columnId, filterValues: string[]) => {
    if (!filterValues || filterValues.length === 0) return true;
    const rawValue = row.getValue(columnId);
    const cellValues = Array.isArray(rawValue) ? rawValue : [rawValue];
    return cellValues.some((value) => filterValues.includes(String(value)));
  },

  // Status Pill
  statusPill: (row, columnId, statusVal: string) => {
    if (!statusVal || statusVal === "all") return true;
    const cell = String(row.getValue(columnId) || "").toLowerCase().replace(/[^a-z0-9]/g, "_");
    const query = statusVal.toLowerCase().replace(/[^a-z0-9]/g, "_");
    return cell.includes(query);
  },

  // Boolean Toggle
  booleanToggle: (row, columnId, filterValue: boolean) => {
    if (filterValue === undefined) return true;
    const cell = row.getValue(columnId);
    return Boolean(cell) === filterValue;
  },
};

export interface DataTableProps<TData> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<TData, any>[];
  data: TData[];
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  showHeader?: boolean;
  enableGrouping?: boolean;
  initialGrouping?: GroupingState;
  initialSorting?: SortingState;
  enableGlobalSearch?: boolean;
  searchLabel?: string;
  searchPlaceholder?: string;
  searchMaxLength?: number;
  /** Controlled search state for server-backed tables. */
  searchValue?: string;
  onSearchValueChange?: (value: string) => void;
  enablePagination?: boolean;
  initialPageSize?: number;
  /** Total matching server records when the supplied data contains only a loaded page. */
  sourceTotalCount?: number;
  /** Server-owned pagination state for queries that return one database page. */
  serverPagination?: {
    pageIndex: number;
    pageSize: number;
    totalCount: number;
    onChange: (next: PaginationState) => void;
  };
  /** Server-owned sorting for queries that sort before applying their limit. */
  serverSorting?: {
    value: SortingState;
    onChange: (next: SortingState) => void;
  };
  /** Server-owned filters for queries that filter before applying their limit. */
  serverFiltering?: {
    value: ColumnFiltersState;
    onChange: (next: ColumnFiltersState) => void;
    onClearAll?: () => void;
  };
  /** Hide the loaded-row summary when the parent renders shared server pagination. */
  showRowSummary?: boolean;
  pageSizeOptions?: number[];
  renderRowSubComponent?: (props: { row: Row<TData> }) => ReactNode;
  isRowExpanded?: (row: Row<TData>) => boolean;
  /** Make each desktop data row an accessible disclosure trigger. */
  expandOnRowClick?: boolean;
  /** Navigate from any non-interactive portion of a desktop row. */
  onRowClick?: (row: Row<TData>) => void;
  renderMobileCard?: (props: { row: Row<TData> }) => ReactNode;
  /** Custom summary/footer rows, kept inside the semantic desktop table. */
  renderFooter?: ReactNode;
  /** Contextual search filters rendered within the table header card. */
  headerContent?: ReactNode;
  /** Filters that supplement column filters on stacked layouts. */
  compactFilterContent?: ReactNode;
  /** Keep the supplemental filter button beside search at every viewport width. */
  filterButtonAlwaysVisible?: boolean;
  compactFilterActiveCount?: number;
  onClearCompactFilters?: () => void;
  /** Use a bottom-docked, Apply/Cancel filter drawer on compact screens. */
  mobileFilterDrawer?: boolean;
  deferMobileFilterApply?: boolean;
  /** Places list controls on a full-width row below the title when toolbars are dense. */
  headerToolbarPlacement?: "inline" | "below-title";
  /** Equivalent summary content for the stacked layout, if the table needs it. */
  renderMobileFooter?: ReactNode;
  actions?: ReactNode;
  emptyMessage?: string;
  /** True when the authoritative read failed; never present this as no data. */
  unavailable?: boolean;
  unavailableMessage?: string;
  /** Width at which this table switches from stacked records to a full table. */
  tableBreakpoint?: "md" | "lg";
  /** Column IDs to keep visible while the semantic table scrolls horizontally. */
  stickyColumnIds?: string[];
  className?: string;
}

export function DataTable<TData>({
  columns,
  data,
  title,
  subtitle,
  icon,
  showHeader,
  enableGrouping = false,
  initialGrouping = [],
  initialSorting = [],
  enableGlobalSearch = true,
  searchLabel = "Search records",
  searchPlaceholder,
  searchMaxLength,
  searchValue,
  onSearchValueChange,
  enablePagination = true,
  initialPageSize = 10,
  sourceTotalCount,
  serverPagination,
  serverSorting,
  serverFiltering,
  showRowSummary = true,
  pageSizeOptions = [5, 10, 20, 50],
  renderRowSubComponent,
  isRowExpanded,
  expandOnRowClick = false,
  onRowClick,
  renderMobileCard,
  renderFooter,
  headerContent,
  compactFilterContent,
  filterButtonAlwaysVisible = false,
  compactFilterActiveCount = 0,
  onClearCompactFilters,
  mobileFilterDrawer = false,
  deferMobileFilterApply = false,
  headerToolbarPlacement = "inline",
  renderMobileFooter,
  actions,
  emptyMessage = "No records found matching current criteria.",
  unavailable = false,
  unavailableMessage = "This data is unavailable right now. Try again or contact a supervisor.",
  tableBreakpoint = "lg",
  stickyColumnIds = [],
  className = "",
}: DataTableProps<TData>) {
  // Table State
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState<string>("");
  const visibleGlobalFilter = searchValue ?? globalFilter;
  const [grouping, setGrouping] = useState<GroupingState>(initialGrouping);
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: initialPageSize,
  });
  // Rows start collapsed; expandable detail panels should only appear after
  // the user explicitly opens the row.
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState<Set<string>>(() => new Set());

  // Auto-attach appropriate filterFn based on meta.filterVariant if not explicitly defined
  const enrichedColumns = useMemo(() => {
    return columns.map((col) => {
      const meta = col.meta;
      if (!col.filterFn && meta?.filterVariant) {
        if (meta.filterVariant === "text") {
          return { ...col, filterFn: customFilterFns.textSearch };
        }
        if (meta.filterVariant === "numeric-range") {
          return { ...col, filterFn: customFilterFns.numericRange };
        }
        if (meta.filterVariant === "date-range") {
          return { ...col, filterFn: customFilterFns.dateRange };
        }
        if (meta.filterVariant === "multi-select" || meta.filterVariant === "dependent-multi-select") {
          return { ...col, filterFn: customFilterFns.multiSelect };
        }
        if (meta.filterVariant === "status-pill") {
          return { ...col, filterFn: customFilterFns.statusPill };
        }
        if (meta.filterVariant === "boolean") {
          return { ...col, filterFn: customFilterFns.booleanToggle };
        }
      }
      return col;
    });
  }, [columns]);

  const table = useReactTable({
    data,
    columns: enrichedColumns,
    state: {
      sorting: serverSorting?.value ?? sorting,
      columnFilters: serverFiltering?.value ?? columnFilters,
      globalFilter: onSearchValueChange ? undefined : globalFilter,
      grouping,
      expanded,
      pagination: enablePagination
        ? serverPagination
          ? { pageIndex: serverPagination.pageIndex, pageSize: serverPagination.pageSize }
          : pagination
        : undefined,
    },
    onSortingChange: (updater) => {
      if (serverSorting) {
        const previous = serverSorting.value;
        serverSorting.onChange(typeof updater === "function" ? updater(previous) : updater);
      } else {
        setSorting(updater);
      }
    },
    onColumnFiltersChange: (updater) => {
      if (serverFiltering) {
        const previous = serverFiltering.value;
        serverFiltering.onChange(typeof updater === "function" ? updater(previous) : updater);
      } else {
        setColumnFilters(updater);
      }
    },
    onGlobalFilterChange: onSearchValueChange ? undefined : setGlobalFilter,
    onGroupingChange: setGrouping,
    onExpandedChange: setExpanded,
    onPaginationChange: enablePagination
      ? serverPagination
        ? (updater) => {
            const previous = { pageIndex: serverPagination.pageIndex, pageSize: serverPagination.pageSize };
            const next = typeof updater === "function" ? updater(previous) : updater;
            serverPagination.onChange({
              ...next,
              pageIndex: next.pageSize !== previous.pageSize ? 0 : next.pageIndex,
            });
          }
        : setPagination
      : undefined,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getGroupedRowModel: enableGrouping ? getGroupedRowModel() : undefined,
    getExpandedRowModel: getExpandedRowModel(),
    getPaginationRowModel: enablePagination ? getPaginationRowModel() : undefined,
    filterFns: customFilterFns,
    manualPagination: Boolean(serverPagination),
    manualSorting: Boolean(serverSorting),
    manualFiltering: Boolean(serverFiltering),
    pageCount: serverPagination
      ? Math.ceil(serverPagination.totalCount / serverPagination.pageSize)
      : undefined,
  });

  const isGrouped = grouping.length > 0;
  const toggleGrouping = () => {
    if (isGrouped) {
      setGrouping([]);
    } else if (initialGrouping.length > 0) {
      setGrouping(initialGrouping);
    } else {
      const groupableCols = columns
        .filter((c) => c.enableGrouping !== false && "accessorKey" in c)
        .map((c) => String((c as { accessorKey?: string }).accessorKey ?? ""));
      setGrouping(groupableCols.slice(0, 2));
    }
  };

  const hasActiveFilters = columnFilters.length > 0 || Boolean(!onSearchValueChange && visibleGlobalFilter);
  const searchSuggestions = useMemo<SearchSuggestion[]>(() => {
    const query = visibleGlobalFilter.trim().toLocaleLowerCase();
    const searchableColumns = table.getVisibleLeafColumns().filter((column) => column.getCanGlobalFilter());
    const suggestions: SearchSuggestion[] = [];
    const seen = new Set<string>();

    for (const row of table.getPreFilteredRowModel().rows) {
      const values = searchableColumns
        .map((column) => row.getValue(column.id))
        .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
        .map((value) => String(value).trim())
        .filter(Boolean);
      const match = values.find((value) => !query || value.toLocaleLowerCase().includes(query));
      if (!match || seen.has(match.toLocaleLowerCase())) continue;
      seen.add(match.toLocaleLowerCase());
      suggestions.push({
        id: `${row.id}-${suggestions.length}`,
        label: match,
        description: values.find((value) => value !== match),
      });
      if (suggestions.length === 6) break;
    }
    return suggestions;
  }, [data, table, visibleGlobalFilter]);
  const handleGlobalSearchChange = (value: string) => {
    if (onSearchValueChange) onSearchValueChange(value);
    else setGlobalFilter(value);
  };
  const rows = unavailable ? [] : table.getRowModel().rows;
  const emptyReason = unavailable ? "unavailable" : data.length === 0 ? "no-data" : "no-match";
  const visibleEmptyMessage = unavailable
    ? unavailableMessage
    : emptyReason === "no-match"
      ? "No records match the current filters."
      : emptyMessage;
  const emptyStateRole = unavailable ? "alert" : "status";

  const clearAllFilters = () => {
    if (serverFiltering) {
      if (serverFiltering.onClearAll) {
        onSearchValueChange?.("");
        serverFiltering.onClearAll();
      }
      else {
        serverFiltering.onChange([]);
        onSearchValueChange?.("");
      }
    } else {
      setColumnFilters([]);
      if (onSearchValueChange) onSearchValueChange("");
      else setGlobalFilter("");
    }
    onClearCompactFilters?.();
  };

  const filterableHeaders = table
    .getHeaderGroups()[0]
    ?.headers.filter((header) => header.column.getCanFilter());

  const shouldRenderHeader = showHeader ?? Boolean(title || subtitle || actions || filterableHeaders?.length || compactFilterContent || enableGrouping || hasActiveFilters);
  const desktopVisibility = tableBreakpoint === "md" ? "md:block" : "lg:block";
  const stackedVisibility = tableBreakpoint === "md" ? "md:hidden" : "lg:hidden";
  const isStickyColumn = (columnId: string) => stickyColumnIds.includes(columnId);
  const searchContext = title?.replace(/\b(ledger|catalog|directory|register|table)\b/gi, "").replace(/\s+/g, " ").trim();
  const resolvedSearchPlaceholder = searchPlaceholder ?? (searchContext ? `Search ${searchContext.toLocaleLowerCase()}…` : "Quick search records…");
  const searchControl = enableGlobalSearch ? (
    <AutosuggestSearchInput
      value={visibleGlobalFilter}
      onSearch={handleGlobalSearchChange}
      onClear={() => handleGlobalSearchChange("")}
      suggestions={searchSuggestions}
      aria-label={searchLabel}
      placeholder={resolvedSearchPlaceholder}
      maxLength={searchMaxLength}
      suggestionsLabel={`${title ?? "Table"} search suggestions`}
      emptySuggestionsText={visibleGlobalFilter ? "No matching records." : "No suggestions available."}
      containerClassName={headerToolbarPlacement === "below-title" ? "min-w-0 flex-1 basis-0 sm:w-80 sm:flex-none sm:basis-auto" : "min-w-[180px] grow sm:min-w-[220px] sm:grow-0"}
      inputClassName="h-11 w-full rounded-lg border border-border bg-surface pl-10 pr-10 text-sm text-ellipsis text-on-surface placeholder:text-text-secondary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
    />
  ) : null;
  const filtersControl = filterableHeaders?.length || compactFilterContent ? (
    <div className={filterButtonAlwaysVisible ? "" : stackedVisibility}>
      <TableFiltersPopover
        columns={(filterableHeaders ?? []).map((header) => header.column)}
        table={table}
        label="Filters"
        extraActiveCount={(visibleGlobalFilter ? 1 : 0) + compactFilterActiveCount}
        onClearAll={clearAllFilters}
        mobileDrawer={mobileFilterDrawer}
        applyOnConfirm={deferMobileFilterApply}
      >
        {compactFilterContent}
      </TableFiltersPopover>
    </div>
  ) : null;
  const groupingControl = enableGrouping ? (
    <button
      type="button"
      onClick={toggleGrouping}
      className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-all shadow-xs ${
        isGrouped
          ? "bg-primary/10 border-primary/30 text-on-surface"
          : "bg-surface border-border text-text-secondary hover:text-on-surface"
      }`}
    >
      <Layers size={13} />
      {isGrouped ? "Ungroup" : "Group"}
    </button>
  ) : null;
  const headerToolbar = (
    <div className={`flex min-w-0 flex-wrap items-center gap-2 ${headerToolbarPlacement === "below-title" ? "w-full" : "flex-1 justify-end"}`}>
      {headerToolbarPlacement === "below-title" ? (
        <>
          {(searchControl || filtersControl || groupingControl) && (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              {searchControl}
              {filtersControl}
              {groupingControl}
            </div>
          )}
          {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
        </>
      ) : (
        <>
          {searchControl}
          {filtersControl}
          {groupingControl}
          {actions}
        </>
      )}
    </div>
  );
  const hasHeaderToolbar = Boolean(searchControl || filtersControl || groupingControl || actions);

  return (
    <div className={`min-w-0 w-full space-y-4 ${className}`}>
      {/* ── Table card header and filter toolbar ── */}
      {shouldRenderHeader && (
        <div className="rounded-xl border border-border bg-surface p-4 shadow-elevation-1 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Title & Metadata */}
            <div className="flex items-center gap-3">
              {icon ? (
                <div data-icon-tile className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-surface-white shrink-0">
                  {icon}
                </div>
              ) : (
                <div data-icon-tile className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-surface-white shrink-0">
                  <Database size={16} />
                </div>
              )}
              <div>
                {title && <h2 className="font-heading text-subgroup-title text-on-surface">{title}</h2>}
                {subtitle && <p className="mt-2 font-body text-body-xs text-text-secondary">{subtitle}</p>}
              </div>
            </div>

          {headerToolbarPlacement === "inline" && hasHeaderToolbar && headerToolbar}
        </div>

        {headerToolbarPlacement === "below-title" && hasHeaderToolbar && <div className="border-t border-border pt-3">{headerToolbar}</div>}
        {headerContent && <div className="border-t border-border pt-3">{headerContent}</div>}

        {/* Row count & Active status summary */}
        {showRowSummary && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs font-medium text-text-secondary">
          <div className="flex items-center gap-2">
            <span>
              {serverPagination ? (
                <>Showing <strong className="font-bold text-on-surface">{serverPagination.totalCount === 0 ? 0 : serverPagination.pageIndex * serverPagination.pageSize + 1}</strong> to{" "}
                  <strong className="font-bold text-on-surface">{Math.min((serverPagination.pageIndex + 1) * serverPagination.pageSize, serverPagination.totalCount)}</strong> of{" "}
                  <strong className="font-bold text-on-surface">{serverPagination.totalCount}</strong> entries</>
              ) : (
                <>Showing <strong className="font-bold text-on-surface">{table.getRowModel().rows.length}</strong> of{" "}
                  <strong className="font-bold text-on-surface">{table.getFilteredRowModel().rows.length}</strong> loaded records
                  {sourceTotalCount !== undefined && sourceTotalCount !== data.length && (
                    <span> · {sourceTotalCount} total</span>
                  )}</>
              )}
            </span>
            {hasActiveFilters && (
              <span className="rounded-md bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-on-surface">
                Filtered
              </span>
            )}
          </div>
        </div>}
      </div>
    )}

      {/* ── Desktop Data-Dense Table (lg:block) ────────────────────────── */}
      <div className={`hidden ${desktopVisibility} rounded-xl border border-border bg-surface shadow-elevation-1`}>
        <div
          className="overflow-x-auto rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue"
          role="region"
          aria-label={title ? `${title} table` : "Data table"}
          tabIndex={0}
        >
          {/* `bui-table` carries the shared table appearance — row rhythm,
            * header treatment, separators, numeric alignment. It is defined
            * once in app/globals.css (BoardUI slice 4) and styles plain
            * table elements, so this stays native semantic HTML, which is
            * what data-table-design-proposal-2026-12-03.md §1 and §6 ask
            * for. Per-cell padding/type/colour classes were removed with it;
            * what remains below is behaviour, not appearance. */}
          <table
            className={`bui-table ${stickyColumnIds.length > 0 ? "bui-table--sticky" : ""}`}
            aria-label={title ?? "Data table records"}
          >
            {/* Header with sorting and per-column filters */}
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="select-none">
                  {headerGroup.headers.map((header) => {
                    const isSorted = header.column.getIsSorted();
                    const align = header.column.columnDef.meta?.align || "left";

                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={isSorted === "asc" ? "ascending" : isSorted === "desc" ? "descending" : "none"}
                        data-sticky={isStickyColumn(header.column.id) ? "start" : undefined}
                        data-align={align === "left" ? undefined : align}
                        data-numeric={align === "right" ? "" : undefined}
                        style={header.column.columnDef.size ? { width: `${header.column.columnDef.size}px` } : undefined}
                      >
                        {header.isPlaceholder ? null : (
                          <div
                            className={`flex items-center gap-1 ${
                              align === "right"
                                ? "justify-end"
                                : align === "center"
                                ? "justify-center"
                                : "justify-start"
                            }`}
                          >
                            {/* Sortable Header Label */}
                            <div className="inline-flex min-w-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={header.column.getToggleSortingHandler()}
                                disabled={!header.column.getCanSort()}
                                className="inline-flex min-h-11 items-center gap-1 rounded-sm text-left hover:text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue disabled:cursor-default"
                              >
                                <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
                                {isSorted === "asc" ? (
                                  <ArrowUp size={14} className="text-brand-navy font-bold shrink-0" />
                                ) : isSorted === "desc" ? (
                                  <ArrowDown size={14} className="text-brand-navy font-bold shrink-0" />
                                ) : header.column.getCanSort() ? (
                                  <ArrowUpDown size={13} aria-hidden="true" className="opacity-60 shrink-0" />
                                ) : null}
                              </button>
                              {header.column.columnDef.meta?.helpContent && (
                                <BusinessTermHelp
                                  compact
                                  term={header.column.columnDef.meta.helpTerm ?? String(header.column.columnDef.header ?? header.column.id)}
                                  content={header.column.columnDef.meta.helpContent}
                                />
                              )}
                            </div>
                            {header.column.getCanFilter() && <ColumnFilter column={header.column} table={table} />}

                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>

            {/* Table Body */}
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-4 py-12 text-center text-text-grey"
                  >
                    <div
                      data-testid="data-table-empty-state"
                      data-empty-reason={emptyReason}
                      role={emptyStateRole}
                      className="mx-auto max-w-md space-y-1"
                    >
                      <p className="font-heading text-body-md font-semibold text-on-surface">
                        {visibleEmptyMessage}
                      </p>
                      {emptyReason === "no-match" && (
                        <p className="font-body text-body-sm text-text-grey">
                          Clear a filter or search for a different value to see more records.
                        </p>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => {
                  if (row.getIsGrouped()) {
                    return (
                      <tr
                        key={row.id}
                        className="bg-slate-100/80 font-semibold text-brand-navy cursor-pointer"
                        onClick={row.getToggleExpandedHandler()}
                      >
                        <td colSpan={row.getVisibleCells().length} className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            {row.getIsExpanded() ? (
                              <ChevronDown size={16} />
                            ) : (
                              <ChevronRight size={16} />
                            )}
                            <span>
                              {(() => {
                                const col = row.groupingColumnId ? table.getColumn(row.groupingColumnId) : undefined;
                                const headerDef = col?.columnDef.header;
                                return typeof headerDef === "string" ? headerDef : (row.groupingColumnId ?? "");
                              })()}
                              : <strong className="ml-1 text-on-surface">{String(row.groupingValue ?? "")}</strong>
                            </span>
                            <span className="ml-2 rounded-full bg-slate-200/80 px-2 py-0.5 text-xs text-text-secondary">
                              ({row.subRows.length} items)
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <React.Fragment key={row.id}>
                      <tr
                        className={`group ${expandOnRowClick || onRowClick ? "cursor-pointer hover:bg-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-brand-royal-blue" : "hover:bg-background"}`}
                        tabIndex={expandOnRowClick || onRowClick ? 0 : undefined}
                        aria-expanded={expandOnRowClick ? (row.getIsExpanded() || Boolean(isRowExpanded?.(row))) : undefined}
                        onClick={expandOnRowClick || onRowClick ? (event) => {
                          const target = event.target as HTMLElement;
                          if (target.closest("button, a, input, select, textarea, [role='button']")) return;
                          if (expandOnRowClick) row.toggleExpanded();
                          onRowClick?.(row);
                        } : undefined}
                        onKeyDown={expandOnRowClick || onRowClick ? (event) => {
                          if (event.key !== "Enter" && event.key !== " ") return;
                          if (event.target !== event.currentTarget) return;
                          event.preventDefault();
                          if (expandOnRowClick) row.toggleExpanded();
                          onRowClick?.(row);
                        } : undefined}
                      >
                        {row.getVisibleCells().map((cell) => {
                          const align = cell.column.columnDef.meta?.align || "left";
                          return (
                            <td
                              key={cell.id}
                              data-sticky={isStickyColumn(cell.column.id) ? "start" : undefined}
                              data-align={align === "left" ? undefined : align}
                              data-numeric={align === "right" ? "" : undefined}
                              style={cell.column.columnDef.size ? { width: `${cell.column.columnDef.size}px` } : undefined}
                              className="whitespace-nowrap"
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </td>
                          );
                        })}
                      </tr>
                      {(row.getIsExpanded() || isRowExpanded?.(row)) && renderRowSubComponent && (
                        <tr>
                          <td colSpan={row.getVisibleCells().length} className="p-0">
                            {renderRowSubComponent({ row })}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
            {renderFooter && <tfoot>{renderFooter}</tfoot>}
          </table>
        </div>
      </div>

      {/* ── Mobile Bento-Cards (Stacked Rows for Handhelds / Screens < 1024px) ── */}
      <div className={`space-y-4 block ${stackedVisibility}`}>
        {rows.length === 0 ? (
          <div
            data-testid="data-table-empty-state"
            data-empty-reason={emptyReason}
            role={emptyStateRole}
            className="rounded-2xl border border-slate-200 bg-surface-white p-8 text-center"
          >
            <p className="font-heading text-body-md font-semibold text-on-surface">
              {visibleEmptyMessage}
            </p>
            {emptyReason === "no-match" && (
              <p className="mt-1 font-body text-body-sm text-text-grey">
                Clear a filter or search for a different value to see more records.
              </p>
            )}
          </div>
        ) : (
          table.getRowModel().rows.map((row) => {
            if (renderMobileCard) {
              return <React.Fragment key={row.id}>{renderMobileCard({ row })}</React.Fragment>;
            }

            // Default Floor Bento Card for any table
            const cells = row.getVisibleCells();
            const primaryCell = cells[0];
            const actionCell = cells.find((c) => c.column.id === "actions");
            const detailCells = cells.filter(
              (c) => c.column.id !== primaryCell?.column.id && c.column.id !== "actions"
            );
            const detailsOpen = mobileDetailsOpen.has(row.id);
            const mobileDetailsId = `mobile-row-details-${row.id}`;

            return (
              <div
                key={row.id}
                data-stacked-row
                /* min-h-stacked-row is data-table-design-proposal §3's 72px
                 * narrow-screen minimum. The content already exceeds it; the
                 * class keeps that true for a one-column table too. A caller
                 * passing `renderMobileCard` owns its own geometry. */
                className="min-h-stacked-row rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1 transition-all space-y-3"
              >
                {/* Mobile Card Header */}
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-h-10 items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1 text-xs uppercase font-bold text-text-grey">
                        <span>{String(primaryCell?.column.columnDef.header || "Item")}</span>
                        {primaryCell?.column.columnDef.meta?.helpContent && (
                          <BusinessTermHelp
                            compact
                            term={primaryCell.column.columnDef.meta.helpTerm ?? String(primaryCell.column.columnDef.header ?? primaryCell.column.id)}
                            content={primaryCell.column.columnDef.meta.helpContent}
                          />
                        )}
                      </div>
                      {detailCells.length > 0 && (
                        <button
                          type="button"
                          aria-label={detailsOpen ? "Hide details" : "View details"}
                          aria-expanded={detailsOpen}
                          aria-controls={mobileDetailsId}
                          onClick={() => setMobileDetailsOpen((current) => {
                            const next = new Set(current);
                            if (next.has(row.id)) next.delete(row.id);
                            else next.add(row.id);
                            return next;
                          })}
                          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          <ChevronDown size={18} aria-hidden="true" className={`transition-transform duration-150 ${detailsOpen ? "rotate-180" : ""}`} />
                        </button>
                      )}
                    </div>
                    <div className="break-words text-sm font-bold text-brand-navy">
                      {primaryCell && flexRender(primaryCell.column.columnDef.cell, primaryCell.getContext())}
                    </div>
                  </div>
                  {actionCell && (
                    actionCell.column.columnDef.meta?.mobileActionDisclosure === false ? (
                      <div className="min-w-0 max-w-full">{flexRender(actionCell.column.columnDef.cell, actionCell.getContext())}</div>
                    ) : (
                      <div className="relative min-w-0 max-w-full">
                        <details className="group relative">
                          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-border bg-surface px-3 font-label text-label font-semibold text-brand-navy shadow-xs hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                            Actions <ChevronDown size={15} aria-hidden="true" className="transition-transform group-open:rotate-180" />
                          </summary>
                          <div className="absolute right-0 top-full z-20 mt-2 min-w-48 rounded-xl border border-border bg-surface p-2 shadow-elevation-2 [&_a]:w-full [&_a]:justify-start [&_button]:w-full [&_button]:justify-start [&_div:first-child]:!flex-col [&_div:first-child]:!items-stretch">
                            {flexRender(actionCell.column.columnDef.cell, actionCell.getContext())}
                          </div>
                        </details>
                      </div>
                    )
                  )}
                </div>

                {detailCells.length > 0 && (
                  <>
                    {detailsOpen && (
                      <div id={mobileDetailsId} className="grid grid-cols-1 gap-3 border-t border-border pt-3 text-sm sm:grid-cols-2">
                        {detailCells.map((cell) => {
                          const colHeader = cell.column.columnDef.header;
                          const label = typeof colHeader === "string" ? colHeader : cell.column.id;
                          return (
                            <div key={cell.id} className="min-w-0">
                              <div className="flex items-center gap-1 text-xs text-text-grey font-medium">
                                <span>{label}</span>
                                {cell.column.columnDef.meta?.helpContent && <BusinessTermHelp compact term={cell.column.columnDef.meta.helpTerm ?? label} content={cell.column.columnDef.meta.helpContent} />}
                              </div>
                              <div className="break-words font-semibold text-on-surface">{flexRender(cell.column.columnDef.cell, cell.getContext())}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {/* Optional Expandable Details */}
                {(row.getIsExpanded() || isRowExpanded?.(row)) && renderRowSubComponent && (
                  <div className="pt-2 border-t border-slate-100">
                    {renderRowSubComponent({ row })}
                  </div>
                )}
              </div>
            );
          })
        )}
        {renderMobileFooter && (
          <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-3 shadow-elevation-1">
            {renderMobileFooter}
          </div>
        )}
      </div>

      {/* ── Table Pagination ─────────────────────────────────────────────── */}
      {enablePagination && (serverPagination ? serverPagination.totalCount > 0 : table.getFilteredRowModel().rows.length > 0) && (
        <TablePagination
          pageIndex={table.getState().pagination.pageIndex}
          pageSize={table.getState().pagination.pageSize}
          totalCount={serverPagination?.totalCount ?? table.getFilteredRowModel().rows.length}
          pageCount={serverPagination ? Math.ceil(serverPagination.totalCount / serverPagination.pageSize) : table.getPageCount()}
          canPreviousPage={table.getCanPreviousPage()}
          canNextPage={table.getCanNextPage()}
          onPageChange={(p) => table.setPageIndex(p)}
          onPageSizeChange={(s) => table.setPageSize(s)}
          pageSizeOptions={pageSizeOptions}
        />
      )}
    </div>
  );
}
