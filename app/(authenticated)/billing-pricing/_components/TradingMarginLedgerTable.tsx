"use client";

import React, { useState, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Search,
  X,
} from "@/components/ui/icons";
import type { TradingMarginRow } from "@/lib/billing/queries/trading-margin";
import { DataTable } from "@/components/tables/DataTable";

interface Props {
  rows: TradingMarginRow[];
  hasMarginView: boolean;
}

export function TradingMarginLedgerTable({ rows, hasMarginView }: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const [marginFilter, setMarginFilter] = useState<string>("all");

  const filteredAndSortedRows = useMemo(() => {
    return rows
      .filter((r) => {
        const revenue = r.qty * r.sellPrice;
        const cogs = r.qty * (r.cogs ?? 0);
        const margin = revenue - cogs;
        const marginPct = revenue > 0 ? (margin / revenue) * 100 : 0;

        // Margin filter
        if (marginFilter === "high_margin" && marginPct < 30) {
          return false;
        }
        if (marginFilter === "medium_margin" && (marginPct < 10 || marginPct >= 30)) {
          return false;
        }
        if (marginFilter === "low_margin" && marginPct >= 10) {
          return false;
        }

        // Omni search
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        const searchCorpus = `${r.orderNumber} ${r.party ?? ""} ${r.item ?? ""} ${r.lot ?? ""}`.toLowerCase();
        return searchCorpus.includes(q);
      });
  }, [rows, searchQuery, marginFilter]);

  const totalFilteredSalesAmount = useMemo(() => {
    return filteredAndSortedRows.reduce((sum, r) => sum + r.qty * r.sellPrice, 0);
  }, [filteredAndSortedRows]);

  const totalFilteredCogsAmount = useMemo(() => {
    return hasMarginView
      ? filteredAndSortedRows.reduce((sum, r) => sum + r.qty * (r.cogs ?? 0), 0)
      : 0;
  }, [filteredAndSortedRows, hasMarginView]);

  const totalFilteredMarginAmount = totalFilteredSalesAmount - totalFilteredCogsAmount;

  const columns = useMemo<ColumnDef<TradingMarginRow>[]>(() => {
    const definition: ColumnDef<TradingMarginRow>[] = [
      { accessorKey: "orderNumber", header: "Order / Ref #", cell: ({ getValue }) => getValue<string>() || "Not recorded" },
      { accessorKey: "party", header: "Customer", cell: ({ getValue }) => getValue<string>() || "Not recorded" },
      { accessorKey: "item", header: "Item Code" },
      { accessorKey: "lot", header: "Lot #", cell: ({ getValue }) => getValue<string>() || "Not recorded" },
      { accessorKey: "qty", header: "Qty", meta: { align: "right" } },
      { accessorKey: "sellPrice", header: "Sell Price", meta: { align: "right" }, cell: ({ getValue }) => `₱${Number(getValue()).toFixed(2)}` },
      { id: "revenue", header: "Total Revenue", accessorFn: (row) => row.qty * row.sellPrice, meta: { align: "right" }, cell: ({ getValue }) => `₱${Number(getValue()).toFixed(2)}` },
    ];
    if (hasMarginView) {
      definition.push(
        { id: "cogs", header: "Buy Cost", accessorFn: (row) => row.qty * (row.cogs ?? 0), meta: { align: "right" }, cell: ({ getValue }) => `₱${Number(getValue()).toFixed(2)}` },
        { id: "margin", header: "Gross Margin", accessorFn: (row) => row.qty * (row.sellPrice - (row.cogs ?? 0)), meta: { align: "right" }, cell: ({ getValue }) => `₱${Number(getValue()).toFixed(2)}` },
        { id: "marginPct", header: "Margin %", accessorFn: (row) => row.marginPct ?? 0, meta: { align: "right" }, cell: ({ getValue }) => `${Number(getValue()).toFixed(1)}%` },
      );
    }
    return definition;
  }, [hasMarginView]);

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-12 text-center shadow-elevation-1">
        <p className="font-body text-body-md text-text-grey">
          No Trading sales recorded for the selected period.
        </p>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          Trading sales are frozen into the ledger automatically when pick lists are generated.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
          <p className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
            Total Sales Revenue
          </p>
          <p className="mt-2 font-mono text-title-lg font-bold text-brand-navy">
            ₱{totalFilteredSalesAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        {hasMarginView && (
          <>
            <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
              <p className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
                Total COGS (Buy Cost)
              </p>
              <p className="mt-2 font-mono text-title-lg font-bold text-text-grey">
                ₱{totalFilteredCogsAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>

            <div className="rounded-xl border border-status-available/30 bg-status-available/10 p-4 shadow-elevation-1">
              <p className="font-label text-label font-bold uppercase tracking-wider text-status-available">
                Total Gross Margin
              </p>
              <p className="mt-2 font-mono text-title-lg font-bold text-status-available">
                ₱{totalFilteredMarginAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className="ml-2 font-body text-body-sm">
                  ({totalFilteredSalesAmount > 0 ? ((totalFilteredMarginAmount / totalFilteredSalesAmount) * 100).toFixed(1) : 0}%)
                </span>
              </p>
            </div>
          </>
        )}
      </div>

      {/* ── Search & Filter Toolbar ────────────────────────────────────── */}
      <div className="flex flex-col gap-3 rounded-xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1 lg:flex-row lg:items-center lg:justify-between">
        {/* Omni Search Box */}
        <div className="relative flex-1 min-w-[280px]">
          <Search
            size={18}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-grey"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
            }}
            placeholder="Search by order #, customer, item code, lot #…"
            className="h-11 w-full rounded-xl border border-outline-variant/40 bg-surface-light-grey/40 pl-10 pr-10 font-body text-body-sm text-on-surface placeholder:text-text-grey focus:border-brand-navy focus:bg-surface-white focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-text-grey hover:text-on-surface"
              aria-label="Clear search"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          {hasMarginView && (
            <div className="flex items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 py-1.5">
              <span className="font-label text-label-xs uppercase text-text-grey">Margin:</span>
              <select
                value={marginFilter}
                onChange={(e) => {
                  setMarginFilter(e.target.value);
                }}
                className="bg-transparent font-body text-body-sm font-semibold text-on-surface focus:outline-hidden cursor-pointer"
              >
                <option value="all">All Tiers</option>
                <option value="high_margin">High (&ge;30%)</option>
                <option value="medium_margin">Medium (10–30%)</option>
                <option value="low_margin">Low (&lt;10%)</option>
              </select>
            </div>
          )}

          {(searchQuery || marginFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setMarginFilter("all");
              }}
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 font-label text-label-xs font-bold text-status-held hover:bg-status-held/10"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* ── Summary Count Strip ────────────────────────────────────────── */}
      <div className="flex items-center gap-2 text-body-sm text-text-grey px-1">
        <span>Showing <strong className="text-on-surface">{filteredAndSortedRows.length}</strong> trading sales records</span>
      </div>

      <DataTable
        title="Trading Sales Ledger"
        columns={columns}
        data={filteredAndSortedRows}
        stickyColumnIds={["orderNumber"]}
        enableGlobalSearch={false}
        initialSorting={[{ id: "orderNumber", desc: false }]}
        initialPageSize={10}
        emptyMessage="No transactions match your filters. Try adjusting the search or resetting the margin filter."
        renderFooter={<tr>
          <th scope="row" colSpan={4}>Total Trading Sales</th>
          <td>{filteredAndSortedRows.reduce((sum, row) => sum + row.qty, 0).toLocaleString()}</td>
          <td>—</td>
          <td>₱{totalFilteredSalesAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          {hasMarginView && <>
            <td>₱{totalFilteredCogsAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            <td>₱{totalFilteredMarginAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            <td>{totalFilteredSalesAmount > 0 ? `${((totalFilteredMarginAmount / totalFilteredSalesAmount) * 100).toFixed(1)}%` : "0.0%"}</td>
          </>}
        </tr>}
        renderMobileFooter={<div className="space-y-1 text-body-sm">
          <p className="font-semibold">Total Trading Sales</p>
          <p>Quantity: {filteredAndSortedRows.reduce((sum, row) => sum + row.qty, 0).toLocaleString()}</p>
          <p>Revenue: ₱{totalFilteredSalesAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
          {hasMarginView && <>
            <p>COGS: ₱{totalFilteredCogsAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            <p>Gross margin: ₱{totalFilteredMarginAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            <p>Margin: {totalFilteredSalesAmount > 0 ? `${((totalFilteredMarginAmount / totalFilteredSalesAmount) * 100).toFixed(1)}%` : "0.0%"}</p>
          </>}
        </div>}
      />
    </div>
  );
}
