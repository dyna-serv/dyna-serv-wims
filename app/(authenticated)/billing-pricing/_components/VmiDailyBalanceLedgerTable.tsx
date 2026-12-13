"use client";

import React, { useState, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Calculator,
  Search,
  X,
} from "@/components/ui/icons";
import type { VmiDailyBalanceRow, VmiCbmLedgerRow } from "@/lib/billing/queries/vmi-ledger";
import { PeriodCloseModal } from "../vmi/periods/_components/PeriodCloseModal";
import { FilterSelect } from "@/components/ui/FilterSelect";
import { DataTable } from "@/components/tables/DataTable";

type Option = { id: string; name: string; code: string };

interface Props {
  summary: VmiCbmLedgerRow | null;
  dailyRows: VmiDailyBalanceRow[];
  parties?: Option[];
  selectedPartyId?: string;
  selectedMonth?: number;
  selectedYear?: number;
}

export function VmiDailyBalanceLedgerTable({
  summary,
  dailyRows,
  parties = [],
  selectedPartyId = "",
  selectedMonth = new Date().getMonth(),
  selectedYear = new Date().getFullYear(),
}: Props) {
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activityFilter, setActivityFilter] = useState<string>("all");
  const filteredAndSortedRows = useMemo(() => {
    return dailyRows
      .filter((row) => {
        // Activity filter
        if (activityFilter === "in_only" && (row.inFgCbm + row.inRawCbm <= 0)) {
          return false;
        }
        if (activityFilter === "out_only" && (row.outFgCbm + row.outRawCbm <= 0)) {
          return false;
        }
        if (activityFilter === "has_activity" && (row.inFgCbm + row.inRawCbm + row.outFgCbm + row.outRawCbm <= 0)) {
          return false;
        }

        // Omni search
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        const searchCorpus = `${row.ledgerDate} ${row.beginningCbm} ${row.endingCbm} ${row.storageAmountUsd} ${row.appliedStorageRateUsd}`.toLowerCase();
        return searchCorpus.includes(q);
      });
  }, [dailyRows, searchQuery, activityFilter]);

  const totalFilteredStorageAmount = useMemo(() => {
    return filteredAndSortedRows.reduce((sum, r) => sum + r.storageAmountUsd, 0);
  }, [filteredAndSortedRows]);

  const columns = useMemo<ColumnDef<VmiDailyBalanceRow>[]>(() => [
    { accessorKey: "ledgerDate", header: "Date" },
    { accessorKey: "beginningCbm", header: "Beginning (m³)", meta: { align: "right", helpTerm: "Beginning balance", helpContent: "Eligible cubic-metre balance at the start of the billing day, before that day's recorded movements." }, cell: ({ getValue }) => `${Number(getValue()).toFixed(2)} m³` },
    { accessorKey: "inFgCbm", header: "IN FG (m³)", meta: { align: "right", helpTerm: "IN FG", helpContent: "Inbound volume for Finished Goods (FG) recorded during the billing day." }, cell: ({ getValue }) => Number(getValue()) > 0 ? `+${Number(getValue()).toFixed(2)}` : "0.00" },
    { accessorKey: "inRawCbm", header: "IN Raw (m³)", meta: { align: "right", helpTerm: "IN Raw", helpContent: "Inbound volume for Raw Materials recorded during the billing day." }, cell: ({ getValue }) => Number(getValue()) > 0 ? `+${Number(getValue()).toFixed(2)}` : "0.00" },
    { accessorKey: "outFgCbm", header: "OUT FG (m³)", meta: { align: "right", helpTerm: "OUT FG", helpContent: "Outbound volume for Finished Goods (FG) recorded during the billing day." }, cell: ({ getValue }) => Number(getValue()) > 0 ? `-${Number(getValue()).toFixed(2)}` : "0.00" },
    { accessorKey: "outRawCbm", header: "OUT Raw (m³)", meta: { align: "right", helpTerm: "OUT Raw", helpContent: "Outbound volume for Raw Materials recorded during the billing day." }, cell: ({ getValue }) => Number(getValue()) > 0 ? `-${Number(getValue()).toFixed(2)}` : "0.00" },
    { accessorKey: "endingCbm", header: "Ending (m³)", meta: { align: "right", helpTerm: "Ending balance", helpContent: "Eligible cubic-metre balance at the end of the billing day after recorded inbound and outbound movements." }, cell: ({ getValue }) => `${Number(getValue()).toFixed(2)} m³` },
    { accessorKey: "appliedStorageRateUsd", header: "Rate ($/m³)", meta: { align: "right", helpTerm: "Applied rate", helpContent: "The contract storage rate applied to each billable cubic metre for this billing day." }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(4)}` },
    { accessorKey: "storageAmountUsd", header: "Amount ($)", meta: { align: "right", helpTerm: "Daily storage amount", helpContent: "The storage charge calculated for this day using its eligible balance and applied contract rate." }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(2)}` },
  ], []);

  if (!summary && dailyRows.length === 0) {
    return (
      <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-12 text-center shadow-elevation-1">
        <p className="font-body text-body-md text-text-grey">
          No VMI daily balance ledger records found for the selected Organization and month.
        </p>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          The nightly balance replay engine calculates daily balances automatically at 23:59 Asia/Manila.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
        <div>
          <h3 className="font-heading text-title-md font-bold text-on-surface">
            VMI Daily Balance Storage Ledger
          </h3>
          <p className="font-body text-body-sm text-text-grey">
            Nightly-computed CBM balances and storage amounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsCloseModalOpen(true)}
          className="inline-flex h-11 items-center gap-2 rounded bg-primary px-4 font-label text-label font-bold text-surface-white hover:bg-primary-hover focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
        >
          <Calculator size={18} />
          Generate Period Billing &amp; SOA
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
          <p className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
            Starting Period CBM
          </p>
          <p className="mt-2 font-mono text-title-lg font-bold text-on-surface">
            {dailyRows.length > 0 ? dailyRows[0].beginningCbm.toFixed(2) : "0.00"} m³
          </p>
        </div>

        <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
          <p className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
            Peak Consumed CBM
          </p>
          <p className="mt-2 font-mono text-title-lg font-bold text-on-surface">
            {dailyRows.reduce((max, r) => Math.max(max, r.endingCbm), 0).toFixed(2)} m³
          </p>
        </div>

        <div className="rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
          <p className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
            Closing Period CBM
          </p>
          <p className="mt-2 font-mono text-title-lg font-bold text-on-surface">
            {dailyRows.length > 0 ? dailyRows[dailyRows.length - 1].endingCbm.toFixed(2) : "0.00"} m³
          </p>
        </div>

        <div className="rounded-xl border border-brand-navy/20 bg-brand-navy/5 p-4 shadow-elevation-1">
          <p className="font-label text-label font-bold uppercase tracking-wider text-brand-navy">
            Period Storage Subtotal
          </p>
          <p className="mt-2 font-mono text-title-lg font-bold text-brand-navy">
            ${totalFilteredStorageAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
          </p>
        </div>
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
            placeholder="Search by date (YYYY-MM-DD), CBM balance, amount…"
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
          <FilterSelect
            label="Activity"
              value={activityFilter}
              onChange={(value) => {
                setActivityFilter(value);
              }}
              options={[
                { value: "all", label: "All Days" },
                { value: "has_activity", label: "Active Days (IN/OUT)" },
                { value: "in_only", label: "Days with IN" },
                { value: "out_only", label: "Days with OUT" },
              ]}
          />

          {(searchQuery || activityFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setActivityFilter("all");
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
        <span>Showing <strong className="text-on-surface">{filteredAndSortedRows.length}</strong> ledger records in period</span>
      </div>

      {/* Daily Balance Ledger Table */}
      <DataTable
        title="VMI Daily Balance Storage Ledger"
        columns={columns}
        data={filteredAndSortedRows}
        stickyColumnIds={["ledgerDate"]}
        enableGlobalSearch={false}
        initialSorting={[{ id: "ledgerDate", desc: false }]}
        initialPageSize={10}
        emptyMessage="No daily ledger rows match your filter. Clear the search or choose All Days."
        renderFooter={<tr>
          <th scope="row">Period Totals</th>
          <td>{filteredAndSortedRows[0]?.beginningCbm.toFixed(2) ?? "Not recorded"}</td>
          <td>{filteredAndSortedRows.reduce((sum, row) => sum + row.inFgCbm, 0).toFixed(2)}</td>
          <td>{filteredAndSortedRows.reduce((sum, row) => sum + row.inRawCbm, 0).toFixed(2)}</td>
          <td>{filteredAndSortedRows.reduce((sum, row) => sum + row.outFgCbm, 0).toFixed(2)}</td>
          <td>{filteredAndSortedRows.reduce((sum, row) => sum + row.outRawCbm, 0).toFixed(2)}</td>
          <td>{filteredAndSortedRows[filteredAndSortedRows.length - 1]?.endingCbm.toFixed(2) ?? "Not recorded"}</td>
          <td>Average</td>
          <td>${totalFilteredStorageAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>}
        renderMobileFooter={<div className="space-y-1 text-body-sm">
          <p className="font-semibold">Period Totals</p>
          <p>IN FG: {filteredAndSortedRows.reduce((sum, row) => sum + row.inFgCbm, 0).toFixed(2)} m³ · IN Raw: {filteredAndSortedRows.reduce((sum, row) => sum + row.inRawCbm, 0).toFixed(2)} m³</p>
          <p>OUT FG: {filteredAndSortedRows.reduce((sum, row) => sum + row.outFgCbm, 0).toFixed(2)} m³ · OUT Raw: {filteredAndSortedRows.reduce((sum, row) => sum + row.outRawCbm, 0).toFixed(2)} m³</p>
          <p>Storage subtotal: ${totalFilteredStorageAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD</p>
        </div>}
      />

      <PeriodCloseModal
        isOpen={isCloseModalOpen}
        onClose={() => setIsCloseModalOpen(false)}
        parties={parties}
        selectedPartyId={selectedPartyId}
        selectedMonth={selectedMonth}
        selectedYear={selectedYear}
      />
    </div>
  );
}
