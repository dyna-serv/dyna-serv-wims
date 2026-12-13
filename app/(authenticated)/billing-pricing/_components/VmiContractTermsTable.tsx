"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Plus,
  FileText,
  Search,
  X,
} from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import type { VmiContractTermsRow } from "@/lib/db/queries/vmi-contracts";
import { VmiContractTermsModal } from "../vmi/contracts/_components/VmiContractTermsModal";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type Option = { id: string; name: string; code: string };

interface Props {
  rows: VmiContractTermsRow[];
  parties: Option[];
}

export function VmiContractTermsTable({ rows, parties }: Props) {
  const { formatDate } = useFormatSettings();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const filteredRows = useMemo(() => {
    return rows
      .filter((row) => {
        // Status filter
        if (statusFilter === "active" && !row.isActive) return false;
        if (statusFilter === "superseded" && row.isActive) return false;

        // Omni search
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        const searchCorpus = `${row.partyCode} ${row.partyName} ${row.billingTiming} ${row.billingCurrency}`.toLowerCase();
        return searchCorpus.includes(q);
      });
  }, [rows, searchQuery, statusFilter]);

  const columns = useMemo<ColumnDef<VmiContractTermsRow>[]>(() => [
    { accessorKey: "partyName", header: "Organization", cell: ({ row }) => `${row.original.partyCode} — ${row.original.partyName}` },
    { id: "storageRatePerCbmDay", header: "Storage Rate ($/m³/day)", accessorFn: (row) => Number(row.storageRatePerCbmDay), meta: { align: "right" }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(4)}` },
    { id: "handlingInRatePerCbm", header: "Handling IN ($/m³)", accessorFn: (row) => Number(row.handlingInRatePerCbm), meta: { align: "right" }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(2)}` },
    { id: "handlingOutRatePerCbm", header: "Handling OUT ($/m³)", accessorFn: (row) => Number(row.handlingOutRatePerCbm), meta: { align: "right" }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(2)}` },
    { id: "documentationDefaultRateUsd", header: "Documentation ($)", accessorFn: (row) => Number(row.documentationDefaultRateUsd), meta: { align: "right" }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(2)}` },
    { accessorKey: "billingTiming", header: "Billing Timing", cell: ({ getValue }) => String(getValue()).replace(/_/g, " ") },
    { accessorKey: "isActive", header: "Status", cell: ({ getValue }) => getValue<boolean>() ? <span className="font-semibold text-status-available">Active</span> : <span className="font-semibold text-text-grey">Superseded</span> },
    { accessorKey: "effectiveFrom", header: "Effective Range", cell: ({ row }) => `${formatDate(row.original.effectiveFrom)}${row.original.effectiveTo ? ` — ${formatDate(row.original.effectiveTo)}` : " — Present"}` },
    { id: "configuration", header: "Configuration", enableSorting: false, cell: ({ row }) => <div className="flex flex-wrap items-center gap-2"><Link href={`/billing-pricing/contracts/${row.original.partyId}`} className="inline-flex min-h-11 items-center font-label text-label font-bold text-brand-navy hover:underline">Master Sheet</Link><Link href={`/billing-pricing/vmi/permits/${row.original.partyId}`} className="inline-flex min-h-11 items-center font-label text-label font-bold text-brand-blue hover:underline">Permits &amp; LOA</Link></div> },
  ], [formatDate]);

  return (
    <div className="space-y-4">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
        <div>
          <h2 className="font-heading text-title-md font-bold text-on-surface flex items-center gap-2">
            <FileText size={20} className="text-brand-navy" />
            Commercial Storage &amp; Handling Contract Terms
          </h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Configured storage rates ($/CBM/day), handling IN/OUT rates, doc fees, and billing currency per VMI Organization.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="inline-flex h-11 items-center gap-2 rounded bg-primary px-4 font-label text-label font-bold text-surface-white hover:bg-primary-hover focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
        >
          <Plus size={18} />
          Manage Contracts &amp; Rate Cards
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
            placeholder="Search by organization code, name, timing…"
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
            <span className="font-label text-label-xs uppercase text-text-grey">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
              }}
              className="bg-transparent font-body text-body-sm font-semibold text-on-surface focus:outline-hidden cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="superseded">Superseded Only</option>
            </select>
          </div>

          {(searchQuery || statusFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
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
        <span>Showing <strong className="text-on-surface">{filteredRows.length}</strong> contract terms</span>
      </div>

      <DataTable
        title="VMI Contract Terms"
        columns={columns}
        data={filteredRows}
        stickyColumnIds={["partyName"]}
        enableGlobalSearch={false}
        initialSorting={[{ id: "partyName", desc: false }]}
        initialPageSize={10}
        emptyMessage="No VMI contract terms match your search or status filter."
      />

      <VmiContractTermsModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        parties={parties}
      />
    </div>
  );
}
