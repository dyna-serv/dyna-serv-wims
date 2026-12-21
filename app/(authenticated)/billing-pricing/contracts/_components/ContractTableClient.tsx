"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";
import { useState, useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Search, Filter, Plus } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";

export interface ContractItem {
  id: string;
  contractNumber: string;
  partyId: string;
  partyName: string;
  contractType: "vmi" | "trading" | "vmi_trading";
  status: "draft" | "active" | "suspended" | "pending_approval" | "terminated" | "expired";
  effectiveDate: string;
  expirationDate: string | null;
  currency: string;
  paymentTerms?: string;
  createdAt: Date;
}

interface ContractTableClientProps {
  initialContracts: ContractItem[];
}

export function ContractTableClient({ initialContracts }: ContractTableClientProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const filteredContracts = useMemo(() => {
    return initialContracts.filter((c) => {
      const matchesSearch =
        c.contractNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.partyName.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesStatus = statusFilter === "" || c.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [initialContracts, searchTerm, statusFilter]);

  const columns = useMemo<ColumnDef<ContractItem>[]>(() => [
    {
      accessorKey: "contractNumber",
      header: "Contract #",
      cell: ({ row }) => (
        <Link className="font-mono font-semibold text-brand-blue hover:underline" href={`/billing-pricing/contracts/${row.original.id}`}>
          {row.original.contractNumber}
        </Link>
      ),
    },
    { accessorKey: "partyName", header: "Organization (Customer)" },
    {
      accessorKey: "contractType",
      header: "Contract Type",
      cell: ({ getValue }) => String(getValue()).replace("_", " + "),
    },
    { accessorKey: "effectiveDate", header: "Effective Date" },
    {
      accessorKey: "expirationDate",
      header: "Expiration Date",
      cell: ({ getValue }) => getValue<string | null>() ?? "Open-ended",
    },
    { accessorKey: "currency", header: "Currency" },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ getValue }) => {
        const status = getValue<ContractItem["status"]>();
        return <span className={`inline-flex rounded-full px-2.5 py-1 text-body-xs font-semibold ${status === "active" ? "bg-status-available/10 text-status-available" : status === "pending_approval" ? "bg-status-pending/10 text-status-pending" : "bg-surface-light-grey text-on-surface"}`}>{status.replaceAll("_", " ")}</span>;
      },
    },
    {
      id: "actions",
      header: "Action",
      enableSorting: false,
      meta: { align: "right" },
      cell: ({ row }) => <Link href={`/billing-pricing/contracts/${row.original.id}`} className="inline-flex min-h-11 items-center font-body text-body-sm font-semibold text-brand-blue hover:underline">View &amp; Edit</Link>,
    },
  ], []);

  return (
    <div className="overflow-hidden rounded-card bg-surface-white border border-border-light shadow-card">
      <div className="border-b border-border-light bg-surface-background p-4 flex flex-col sm:flex-row gap-4 justify-between items-center">
        <div className="relative w-full sm:w-80">
          <AutosuggestSearchInput
            aria-label="Search contracts by number or organization"
            value={searchTerm}
            onSearch={setSearchTerm}
            suggestions={initialContracts.slice(0, 20).map((contract) => ({ id: contract.id, label: contract.contractNumber, description: contract.partyName }))}
            placeholder="Search contract or customer…"
            inputClassName="min-h-11 w-full min-w-0 rounded-btn border border-border-medium bg-surface-white pl-10 pr-10 py-1.5 font-body text-body-sm text-ellipsis focus:border-brand-blue focus:outline-hidden"
          />
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Filter size={16} className="text-text-grey" />
          <span className="font-body text-body-sm text-text-grey">Filter:</span>
          <SearchableSelect
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
            }}
            className="rounded-btn border border-border-medium bg-surface-white px-3 py-1.5 font-body text-body-sm"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="pending_approval">Pending Approval</option>
            <option value="suspended">Suspended</option>
          </SearchableSelect>
          <Link
            href="/billing-pricing/contracts/new"
            className="ml-auto inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-4 font-label text-label font-bold text-white shadow-xs transition-colors hover:bg-primary-hover"
          >
            <Plus size={18} /> New Contract
          </Link>
        </div>
      </div>

      <DataTable
        title="Commercial Contracts"
        columns={columns}
        data={filteredContracts}
        stickyColumnIds={["contractNumber"]}
        enableGlobalSearch={false}
        initialPageSize={10}
        emptyMessage={initialContracts.length === 0
          ? "No commercial contracts configured yet. Use New Contract to define a rate-card contract."
          : "No contracts match your search or status filter."}
      />
    </div>
  );
}
