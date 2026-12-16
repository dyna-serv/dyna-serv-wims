"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import React, { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Eye, Search } from "@/components/ui/icons";
import type { ColumnDef } from "@tanstack/react-table";
import type { VmiBillingPeriodRow } from "@/lib/billing/queries/vmi-ledger";
import { PeriodCloseModal } from "../vmi/periods/_components/PeriodCloseModal";
import { SoaStatusSelect } from "@/components/billing/SoaStatusSelect";
import { DataTable } from "@/components/tables/DataTable";
import { BusinessTermHelp } from "@/components/ui/BusinessTermHelp";

interface StatementOfAccountTabProps {
  periods: VmiBillingPeriodRow[];
  parties: { id: string; name: string; code: string }[];
  selectedPartyId: string;
  selectedMonth: number;
  selectedYear: number;
}

export function StatementOfAccountTab({
  periods,
  parties,
  selectedPartyId,
  selectedMonth,
  selectedYear,
}: StatementOfAccountTabProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const handlePartyChange = (partyId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "soa");
    if (partyId) {
      params.set("partyId", partyId);
    } else {
      params.delete("partyId");
    }
    router.push(`/billing-pricing?${params.toString()}`);
  };

  const filteredPeriods = useMemo(() => {
    return periods.filter((p) => {
      const matchesStatus = statusFilter === "all" || p.status.toLowerCase() === statusFilter.toLowerCase();
      const matchesSearch =
        !searchQuery.trim() ||
        p.periodNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.partyName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.partyCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.periodStartDate.includes(searchQuery) ||
        p.periodEndDate.includes(searchQuery);

      return matchesStatus && matchesSearch;
    });
  }, [periods, statusFilter, searchQuery]);

  const totalInvoicedUsd = useMemo(() => {
    return filteredPeriods.reduce((sum, p) => sum + p.billingStatementTotalUsd, 0);
  }, [filteredPeriods]);

  const columns = useMemo<ColumnDef<VmiBillingPeriodRow>[]>(() => [
    { accessorKey: "periodNumber", header: "Period #", cell: ({ getValue }) => <span className="font-mono font-bold text-brand-navy">{getValue<string>()}</span> },
    { accessorKey: "partyName", header: "Organization", cell: ({ row }) => <div><div className="font-heading font-bold text-on-surface">{row.original.partyName}</div><div className="font-mono text-mono-sm text-text-grey">{row.original.partyCode}</div></div> },
    { id: "dateRange", header: "Billing Date Range", accessorFn: (row) => row.periodStartDate, cell: ({ row }) => <span className="font-mono text-mono-sm text-text-grey">{row.original.periodStartDate} to {row.original.periodEndDate}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <SoaStatusSelect value={row.original.status} /> },
    { id: "billingStatementTotalUsd", header: "Statement Total (USD)", accessorFn: (row) => row.billingStatementTotalUsd, meta: { align: "right" }, cell: ({ row }) => <span className="font-mono font-bold text-on-surface">${row.original.billingStatementTotalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> },
    { id: "lockedExchangeRatePhp", header: "Locked FX (PHP)", accessorFn: (row) => row.lockedExchangeRatePhp, meta: { align: "right", helpTerm: "Locked FX", helpContent: "The PHP-to-USD conversion rate captured for this issued billing period. It preserves the rate used to calculate its statement." }, cell: ({ row }) => <span className="font-mono text-text-grey">{row.original.lockedExchangeRatePhp ? `₱${row.original.lockedExchangeRatePhp.toFixed(2)}` : "—"}</span> },
    { id: "actions", header: "Actions", enableSorting: false, cell: ({ row }) => <Link href={`/billing-pricing/soa/${row.original.partyId.slice(0, 8)}?partyId=${row.original.partyId}&month=${selectedMonth}&year=${selectedYear}`} className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-brand-royal-blue/25 bg-surface px-4 font-label text-label font-bold text-brand-navy shadow-xs transition-all hover:-translate-y-0.5 hover:border-brand-royal-blue/50 hover:bg-background hover:shadow-elevation-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-royal-blue"><Eye size={14} /> View SOA Schedule</Link> },
  ], [selectedMonth, selectedYear]);

  return (
    <div className="space-y-6">
      {/* Header bar with Close Period Trigger */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
        <div>
          <h2 className="font-heading text-heading-md font-bold text-on-surface">
            Statements of Account (<span className="inline-flex items-center gap-1">SOA<BusinessTermHelp compact term="SOA" content="Statement of Account: the period statement summarizing charges, payments, and the amount due." /></span> Archive &amp; History)
          </h2>
          <p className="font-body text-body-sm text-text-grey">
            Historical billing statements, locked exchange rates, and period settlement records.
          </p>
        </div>

        <div className="inline-flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setIsCloseModalOpen(true)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 font-label text-label font-bold text-white shadow-md hover:bg-primary-hover transition-colors"
          >
            <Plus size={16} /> Close Period &amp; Generate SOA
          </button>
          <BusinessTermHelp compact term="Close Period" content="Starts the billing-period preparation flow. Confirm the organization and date range, then review the draft before it is saved." />
        </div>
      </div>

      {/* Period Close Modal */}
      <PeriodCloseModal
        isOpen={isCloseModalOpen}
        onClose={() => setIsCloseModalOpen(false)}
        parties={parties}
        selectedPartyId={selectedPartyId}
        selectedMonth={selectedMonth}
        selectedYear={selectedYear}
      />

      {/* Metric Quick Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
          <span className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
            Statements Found
          </span>
          <p className="mt-1 font-heading text-headline-md font-extrabold text-on-surface">
            {filteredPeriods.length}
          </p>
        </div>

        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
          <span className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
            Total Billed Volume
          </span>
          <p className="mt-1 font-heading text-headline-md font-extrabold text-brand-navy">
            ${totalInvoicedUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>

        <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
          <span className="font-label text-label font-bold uppercase tracking-wider text-text-grey">
            Active Filter Scope
          </span>
          <p className="mt-1 font-body text-body-md font-semibold text-on-surface truncate">
            {selectedPartyId ? parties.find((p) => p.id === selectedPartyId)?.name ?? "Selected Client" : "All Client Organizations"}
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1">
        {/* Organization Filter */}
        <div className="flex flex-col gap-1 min-w-[220px]">
          <label htmlFor="soa-party-select" className="font-label text-label font-bold text-text-grey">
            Organization
          </label>
          <SearchableSelect
            id="soa-party-select"
            value={selectedPartyId}
            onChange={(e) => handlePartyChange(e.target.value)}
            className="h-10 rounded-lg border border-outline-variant/30 bg-surface-white px-3 font-body text-body-sm text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
          >
            <option value="">All Organizations (Global Archive)</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} - {p.name}
              </option>
            ))}
          </SearchableSelect>
        </div>

        {/* Status Filter */}
        <div className="flex flex-col gap-1 min-w-[140px]">
          <label htmlFor="soa-status-select" className="font-label text-label font-bold text-text-grey">
            Status
          </label>
          <SearchableSelect
            id="soa-status-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-lg border border-outline-variant/30 bg-surface-white px-3 font-body text-body-sm text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
          >
            <option value="all">All Statuses</option>
            <option value="issued">Issued</option>
            <option value="draft">Draft</option>
            <option value="closed">Closed</option>
            <option value="paid">Paid</option>
          </SearchableSelect>
        </div>

        {/* Text Search */}
        <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <label htmlFor="soa-search-input" className="font-label text-label font-bold text-text-grey">
            Search Period / Date
          </label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-grey" />
            <input
              id="soa-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by period #, date (e.g. 2026-09), or name..."
              className="h-10 w-full rounded-lg border border-outline-variant/30 bg-surface-white pl-9 pr-3 font-body text-body-sm text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            />
          </div>
        </div>
      </div>

      <DataTable
        title="Statements of Account Archive"
        columns={columns}
        data={filteredPeriods}
        stickyColumnIds={["periodNumber"]}
        enableGlobalSearch={false}
        initialPageSize={10}
        emptyMessage="No Statement of Account records found matching filters. Adjust the organization, status, or search filters, or close a period to generate an SOA."
      />
    </div>
  );
}
