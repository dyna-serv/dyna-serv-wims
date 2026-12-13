"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { Building2, Package, Layers, Calendar, CheckCircle2, ArrowRight } from "@/components/ui/icons";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/DataTable";
import { BusinessTermHelp } from "@/components/ui/BusinessTermHelp";
import type { VmiCbmLedgerRow } from "@/lib/billing/queries/vmi-ledger";

interface BillingOverviewTabProps {
  summaryRows: VmiCbmLedgerRow[];
  selectedMonthName: string;
  selectedYear: number;
  selectedMonth: number;
}

export function BillingOverviewTab({
  summaryRows,
  selectedMonthName,
  selectedYear,
  selectedMonth,
}: BillingOverviewTabProps) {
  const totalOrgs = summaryRows.length;
  const totalLots = summaryRows.reduce((sum, r) => sum + r.lotsInStorage, 0);
  const totalAvgCbm = summaryRows.reduce((sum, r) => sum + r.avgDailyCbm, 0);
  const totalAccruedStorage = summaryRows.reduce((sum, r) => sum + r.subtotal, 0);
  const columns = useMemo<ColumnDef<VmiCbmLedgerRow>[]>(() => [
    { accessorKey: "party", header: "Client Organization", cell: ({ row }) => <div><div className="font-heading font-bold text-on-surface">{row.original.party}</div><div className="font-mono text-mono-sm text-text-grey">ID: {row.original.id.slice(0, 8)}</div></div> },
    { accessorKey: "lotsInStorage", header: "Active Lots", meta: { align: "right" }, cell: ({ getValue }) => Number(getValue()).toLocaleString() },
    { accessorKey: "avgDailyCbm", header: "Avg Daily CBM", meta: { align: "right" }, cell: ({ getValue }) => Number(getValue()).toFixed(2) },
    { accessorKey: "ratePerCbm", header: "Storage Rate ($/CBM)", meta: { align: "right" }, cell: ({ getValue }) => `$${Number(getValue()).toFixed(2)}` },
    { id: "subtotal", header: "Accrued Storage (USD)", accessorFn: (row) => row.subtotal, meta: { align: "right" }, cell: ({ row }) => <span className="font-bold text-brand-navy">${row.original.subtotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> },
    { id: "actions", header: "Actions", enableSorting: false, cell: ({ row }) => <Link href={`/billing-pricing?section=ledger&subtab=vmi&partyId=${row.original.id}&month=${selectedMonth}&year=${selectedYear}`} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 font-label text-label font-bold text-brand-navy hover:bg-background transition-colors">View Ledger <ArrowRight size={14} /></Link> },
  ], [selectedMonth, selectedYear]);

  return (
    <div className="space-y-6">
      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
          <div className="flex items-center justify-between">
            <span className="font-label text-label font-bold text-text-grey uppercase tracking-wider">
              Active Clients in Storage
            </span>
            <Building2 className="text-brand-navy" size={20} />
          </div>
          <div className="mt-2 font-heading text-headline-md font-extrabold text-on-surface">
            {totalOrgs}
          </div>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Organizations with stored inventory
          </p>
        </div>

        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center font-label text-label font-bold text-text-grey uppercase tracking-wider">
              Total Storage Footprint
              <BusinessTermHelp compact term="storage footprint" content="Average daily occupied volume for the selected month, shown in cubic metres (CBM)." />
            </span>
            <Layers className="text-brand-blue" size={20} />
          </div>
          <div className="mt-2 font-heading text-headline-md font-extrabold text-on-surface">
            {totalAvgCbm.toFixed(2)} <span className="text-body-md font-normal text-text-grey">CBM</span>
          </div>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Average daily occupied volume ({selectedMonthName})
          </p>
        </div>

        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
          <div className="flex items-center justify-between">
            <span className="font-label text-label font-bold text-text-grey uppercase tracking-wider">
              Active Lots In Warehouse
            </span>
            <Package className="text-status-available" size={20} />
          </div>
          <div className="mt-2 font-heading text-headline-md font-extrabold text-on-surface">
            {totalLots.toLocaleString()}
          </div>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Physical lots on warehouse shelves
          </p>
        </div>

        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center font-label text-label font-bold text-text-grey uppercase tracking-wider">
              Accrued Storage Fees
              <BusinessTermHelp compact term="accrued storage fees" content="Estimated storage charges accumulated for the selected month. The issued VMI period documents are the official bill." />
            </span>
            <Calendar className="text-brand-navy" size={20} />
          </div>
          <div className="mt-2 font-heading text-headline-md font-extrabold text-on-surface">
            ${totalAccruedStorage.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Estimated MTD storage revenue ({selectedMonthName} {selectedYear})
          </p>
        </div>
      </div>

      {/* Organization Status & Storage Snapshot */}
      <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-6 shadow-elevation-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
          <div>
            <h2 className="font-heading text-heading-md font-bold text-on-surface">
              Client Storage &amp; Billing Overview
            </h2>
            <p className="font-body text-body-sm text-text-grey">
              Warehouse space occupancy and billing status for {selectedMonthName} {selectedYear}
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-lg bg-surface-light-grey px-3 py-1.5 font-label text-label text-text-grey">
            <CheckCircle2 size={16} className="text-status-available" />
            <span>Daily CBM Replay Active</span>
            <BusinessTermHelp compact term="daily CBM replay" content="The daily balance calculation is available to build the selected month's storage summary." />
          </div>
        </div>

        <div className="mb-2 flex flex-wrap items-center gap-2 font-body text-body-sm text-text-secondary">
          <span>Billing terms:</span>
          <BusinessTermHelp term="average daily CBM" content="Cubic metres of storage averaged across the selected billing month. This is a volume measure, not a one-day peak." />
          <BusinessTermHelp term="storage rate per CBM" content="The contract rate applied to each billable cubic metre of storage for the selected period." />
        </div>
        <DataTable
          title={`Client Storage & Billing Overview — ${selectedMonthName} ${selectedYear}`}
          columns={columns}
          data={summaryRows}
          stickyColumnIds={["party"]}
          enableGlobalSearch={false}
          initialSorting={[{ id: "party", desc: false }]}
          initialPageSize={10}
          emptyMessage={`No storage balance data recorded for ${selectedMonthName} ${selectedYear}.`}
        />
      </div>
    </div>
  );
}
