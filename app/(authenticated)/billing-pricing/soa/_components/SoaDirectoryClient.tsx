"use client";

import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Building2, ChevronRight } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";

interface PartySummary {
  id: string;
  name: string;
  code: string | null;
}

interface VmiSummary {
  id: string;
  avgDailyCbm: number;
  subtotal: number;
}

interface HistoricalPeriod {
  month: string;
  monthIdx: number;
  year: number;
  status: string;
  tier: string;
}

interface SoaDirectoryClientProps {
  displayedParties: PartySummary[];
  vmiSummaries: VmiSummary[];
  selectedMonth: number;
  selectedYear: number;
  monthName: string;
  selectedParty?: PartySummary;
  initialHistoricalPeriods?: HistoricalPeriod[];
  activePeriodStatuses?: Record<string, string>;
}

function formatPeriodStatus(status?: string): string {
  if (!status) return "Not generated";
  if (status === "voided") return "Voided";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function statusClasses(status?: string): string {
  if (status === "issued") return "bg-blue-50 text-blue-800 border-blue-300";
  if (status === "voided") return "bg-slate-100 text-slate-700 border-slate-300";
  if (status === "draft") return "bg-amber-50 text-amber-800 border-amber-300";
  return "bg-slate-50 text-slate-600 border-slate-200";
}

export function SoaDirectoryClient({
  displayedParties,
  vmiSummaries,
  selectedMonth,
  selectedYear,
  monthName,
  selectedParty,
  initialHistoricalPeriods = [],
  activePeriodStatuses = {},
}: SoaDirectoryClientProps) {
  const partyColumns: ColumnDef<PartySummary>[] = [
    {
      accessorKey: "name",
      header: "Customer Organization",
      cell: ({ row }) => <span className="flex items-center gap-2 font-semibold text-brand-navy"><Building2 size={16} aria-hidden="true" />{row.original.name}</span>,
    },
    { accessorKey: "code", header: "Account Code", cell: ({ getValue }) => getValue<string | null>() || "Not assigned" },
    { id: "currency", header: "Billing Currency", accessorFn: () => "USD / PHP" },
    {
      id: "avgDailyCbm",
      header: "Avg Daily CBM",
      meta: { align: "right" },
      accessorFn: (party) => vmiSummaries.find((summary) => summary.id === party.id)?.avgDailyCbm ?? null,
      cell: ({ getValue }) => getValue<number | null>() == null ? "Not available" : `${getValue<number>().toFixed(2)} CBM`,
    },
    {
      id: "estStorageUsd",
      header: "Est. Storage USD",
      meta: { align: "right" },
      accessorFn: (party) => vmiSummaries.find((summary) => summary.id === party.id)?.subtotal ?? null,
      cell: ({ getValue }) => getValue<number | null>() == null ? "Not available" : `$${getValue<number>().toFixed(2)}`,
    },
    {
      id: "periodStatus",
      header: "Period Status",
      accessorFn: (party) => activePeriodStatuses[party.id] ?? "not_generated",
      cell: ({ getValue }) => {
        const status = getValue<string>();
        return <span className={`inline-flex rounded-full border px-2.5 py-1 text-label font-semibold ${statusClasses(status === "not_generated" ? undefined : status)}`}>{formatPeriodStatus(status === "not_generated" ? undefined : status)}</span>;
      },
    },
    {
      id: "actions",
      header: "Action",
      enableSorting: false,
      meta: { align: "right" },
      cell: ({ row }) => {
        const party = row.original;
        const href = `/billing-pricing/soa/${party.id}?partyId=${party.id}&month=${selectedMonth}&year=${selectedYear}`;
        return <Link href={href} className="inline-flex min-h-11 items-center gap-1 font-body text-body-sm font-bold text-brand-blue hover:underline">View Full SOA Package <ChevronRight size={14} /></Link>;
      },
    },
  ];
  const historyColumns: ColumnDef<HistoricalPeriod>[] = [
    { accessorKey: "month", header: "Billing Period" },
    { id: "reference", header: "SOA Reference #", accessorFn: (row) => `SOA-${row.year}-${String(row.monthIdx + 1).padStart(2, "0")}-${selectedParty?.code || "VMI"}` },
    { accessorKey: "tier", header: "Retention Tier" },
    { accessorKey: "status", header: "Status", cell: ({ getValue }) => {
      const status = getValue<string>();
      return <span className={`inline-flex rounded-full border px-2.5 py-1 text-label font-semibold ${statusClasses(status)}`}>{formatPeriodStatus(status)}</span>;
    } },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      meta: { align: "right" },
      cell: ({ row }) => <div className="flex flex-wrap justify-end gap-3">
        <Link href={`/billing-pricing?partyId=${selectedParty?.id}&month=${row.original.monthIdx}&year=${row.original.year}`} className="inline-flex min-h-11 items-center font-body text-body-sm font-semibold text-text-grey hover:underline">Ledger</Link>
        <Link href={`/billing-pricing/soa/${selectedParty?.id}?partyId=${selectedParty?.id}&month=${row.original.monthIdx}&year=${row.original.year}`} className="inline-flex min-h-11 items-center gap-1 font-body text-body-sm font-bold text-brand-blue hover:underline">View SOA <ChevronRight size={14} /></Link>
      </div>,
    },
  ];
  return (
    <div className="space-y-6">
      {/* Customer Statements Grid / Table */}
      <div className="overflow-hidden rounded-card bg-surface-white border border-border-light shadow-card">
        <div className="border-b border-border-light bg-surface-background p-4 flex justify-between items-center">
          <h2 className="font-heading text-heading-sm font-bold text-text-dark">
            Customer Billing Statements &mdash; {monthName} {selectedYear}
          </h2>
          <span className="text-body-xs font-mono text-text-grey">
            {displayedParties.length} {displayedParties.length === 1 ? "Account" : "Accounts"}
          </span>
        </div>

        <DataTable
          title={`Customer Billing Statements — ${monthName} ${selectedYear}`}
          columns={partyColumns}
          data={displayedParties}
          stickyColumnIds={["name"]}
          enableGlobalSearch={false}
          initialPageSize={10}
          emptyMessage="No customer accounts found."
        />
      </div>

      {/* Multi-Period Historical Archive for Selected Organization */}
      {selectedParty && (
        <div className="overflow-hidden rounded-card bg-surface-white border border-border-light shadow-card">
          <div className="border-b border-border-light bg-surface-background p-4 flex justify-between items-center">
            <div>
              <h2 className="font-heading text-heading-sm font-bold text-text-dark">
                Historical Statements Archive &mdash; {selectedParty.name}
              </h2>
              <p className="mt-0.5 font-body text-body-xs text-text-grey">
                Permanent Tiered Retention (3 Years Hot in Supabase Database Archive)
              </p>
            </div>
            <span className="inline-flex items-center rounded-full bg-brand-navy/10 px-2.5 py-0.5 font-mono text-body-xs font-semibold text-brand-navy">
              {initialHistoricalPeriods.length} Periods Available
            </span>
          </div>

          <DataTable
            title={`Historical Statements — ${selectedParty.name}`}
            columns={historyColumns}
            data={initialHistoricalPeriods}
            stickyColumnIds={["month"]}
            enableGlobalSearch={false}
            initialPageSize={10}
            emptyMessage="No historical statements are available for this Organization."
          />
        </div>
      )}
    </div>
  );
}
