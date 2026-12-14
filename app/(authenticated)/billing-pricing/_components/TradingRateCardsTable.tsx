"use client";

import React, { useState, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Plus,
  Tag,
  Search,
  X,
} from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import type { TradingPolicyRow } from "@/lib/db/queries/trading-policies";
import { PolicyFormModal } from "../trading/policies/_components/PolicyFormModal";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type Option = { id: string; name: string; code: string };

interface Props {
  rows: TradingPolicyRow[];
  parties: Option[];
  items: Option[];
}

export function TradingRateCardsTable({ rows, parties, items }: Props) {
  const { formatDate } = useFormatSettings();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [marginTypeFilter, setMarginTypeFilter] = useState<string>("all");
  const filteredRows = useMemo(() => {
    return rows
      .filter((row) => {
        // Margin type filter
        if (marginTypeFilter !== "all" && row.marginType !== marginTypeFilter) {
          return false;
        }

        // Omni search
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        const searchCorpus = `${row.partyCode} ${row.partyName} ${row.itemCode} ${row.itemName}`.toLowerCase();
        return searchCorpus.includes(q);
      });
  }, [rows, searchQuery, marginTypeFilter]);

  const columns = useMemo<ColumnDef<TradingPolicyRow>[]>(() => [
    { accessorKey: "partyName", header: "Customer", cell: ({ row }) => `${row.original.partyCode} — ${row.original.partyName}` },
    { accessorKey: "itemCode", header: "Item / Code", cell: ({ row }) => <div><span className="font-mono font-bold">{row.original.itemCode}</span><span className="block text-body-sm text-text-grey">{row.original.itemName}</span></div> },
    { id: "buyCost", header: "Buy Cost", accessorFn: (row) => Number(row.buyCost), meta: { align: "right" }, cell: ({ row }) => `${row.original.buyCurrency} $${Number(row.original.buyCost).toFixed(2)}` },
    { accessorKey: "marginType", header: "Margin", cell: ({ row }) => row.original.marginType === "percentage" ? `+${Number(row.original.marginValue).toFixed(1)}%` : `+$${Number(row.original.marginValue).toFixed(2)} / unit` },
    { id: "sellPrice", header: "Sell Price", accessorFn: (row) => Number(row.sellPrice), meta: { align: "right" }, cell: ({ row }) => <span>{row.original.sellCurrency} ₱{Number(row.original.sellPrice).toFixed(2)}{row.original.sellPriceIsOverride ? <span className="ml-1 rounded bg-status-pending/20 px-1 py-0.5 text-label-xs text-status-pending">Override</span> : null}</span> },
    { accessorKey: "isActive", header: "Status", cell: ({ getValue }) => getValue<boolean>() ? <span className="font-semibold text-status-available">Active</span> : <span className="font-semibold text-text-grey">Superseded</span> },
    { accessorKey: "effectiveFrom", header: "Effective Range", cell: ({ row }) => `${formatDate(row.original.effectiveFrom)}${row.original.effectiveTo ? ` — ${formatDate(row.original.effectiveTo)}` : " — Present"}` },
  ], [formatDate]);

  return (
    <div className="space-y-4">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
        <div>
          <h2 className="font-heading text-title-md font-bold text-on-surface flex items-center gap-2">
            <Tag size={20} className="text-brand-navy" />
            Trading Rate Cards (trading_policies)
          </h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Configured default buy cost, margin formula, and sell price per Customer &amp; Item.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="inline-flex h-11 items-center gap-2 rounded bg-primary px-4 font-label text-label font-bold text-surface-white hover:bg-primary-hover focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
        >
          <Plus size={18} />
          Configure Rate Card
        </button>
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
            placeholder="Search by customer, item code, item name…"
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
          <div className="flex items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 py-1.5">
            <span className="font-label text-label-xs uppercase text-text-grey">Margin Type:</span>
            <select
              value={marginTypeFilter}
              onChange={(e) => {
                setMarginTypeFilter(e.target.value);

              }}
              className="bg-transparent font-body text-body-sm font-semibold text-on-surface focus:outline-hidden cursor-pointer"
            >
              <option value="all">All Types</option>
              <option value="percentage">Percentage</option>
              <option value="fixed">Fixed</option>
            </select>
          </div>

          {(searchQuery || marginTypeFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setMarginTypeFilter("all");

              }}
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 font-label text-label-xs font-bold text-status-held hover:bg-status-held/10"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* ── Summary Count Strip ────────────────────────────────────────── */}
      <div className="flex items-center gap-2 text-body-sm text-text-grey px-1">
        <span>Showing <strong className="text-on-surface">{filteredRows.length}</strong> trading rate cards</span>
      </div>

      <DataTable
        title="Trading Rate Cards"
        columns={columns}
        data={filteredRows}
        stickyColumnIds={["partyName"]}
        enableGlobalSearch={false}
        initialSorting={[{ id: "partyName", desc: false }]}
        initialPageSize={10}
        emptyMessage="No Trading rate cards match your search or margin type filter."
      />
      <PolicyFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        parties={parties}
        items={items}
      />
    </div>
  );
}
