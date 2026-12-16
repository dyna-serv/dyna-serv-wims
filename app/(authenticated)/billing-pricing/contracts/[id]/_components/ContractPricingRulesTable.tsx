"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useState, useMemo } from "react";
import Link from "next/link";
import { Sliders, Plus, Search, Filter } from "@/components/ui/icons";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/DataTable";

export interface PricingRuleRow {
  id: string;
  chargeName: string;
  chargeCode: string;
  chargeCategory: string;
  billingBasis: string;
  rate: string;
  minCharge?: string | null;
  maxCharge?: string | null;
  priority?: number | null;
}

interface ContractPricingRulesTableProps {
  contractId: string;
  rules: PricingRuleRow[];
  currency: string;
}

const CATEGORY_COLORS: Record<string, string> = {
  warehousing: "bg-blue-50 text-blue-700 border-blue-200",
  handling_in: "bg-emerald-50 text-emerald-700 border-emerald-200",
  handling_out: "bg-teal-50 text-teal-700 border-teal-200",
  delivery: "bg-indigo-50 text-indigo-700 border-indigo-200",
  documentation: "bg-purple-50 text-purple-700 border-purple-200",
  loa: "bg-amber-50 text-amber-700 border-amber-200",
  manpower: "bg-rose-50 text-rose-700 border-rose-200",
  trading: "bg-orange-50 text-orange-700 border-orange-200",
  other: "bg-slate-50 text-slate-700 border-slate-200",
};

function formatBasis(basis: string): string {
  switch (basis) {
    case "cbm_day":
      return "CBM / Day";
    case "volume":
      return "CBM (m³)";
    case "transaction":
      return "Per Shipment / AR";
    case "flat":
      return "Flat Monthly";
    case "hour":
      return "Per Man-Hour";
    default:
      return basis.replace(/_/g, " ");
  }
}

export function ContractPricingRulesTable({ contractId, rules, currency }: ContractPricingRulesTableProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const filteredRules = useMemo(() => {
    return (rules || []).filter((r: PricingRuleRow) => {
      const matchesSearch =
        searchQuery === "" ||
        r.chargeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.chargeCode.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCat = selectedCategory === "all" || r.chargeCategory === selectedCategory;

      return matchesSearch && matchesCat;
    });
  }, [rules, searchQuery, selectedCategory]);

  const columns = useMemo<ColumnDef<PricingRuleRow>[]>(() => [
    { accessorKey: "chargeName", header: "Rule & Code", cell: ({ row }) => <div><div className="font-semibold text-on-surface">{row.original.chargeName}</div><div className="font-mono text-mono-xs text-text-grey">{row.original.chargeCode}</div></div> },
    { accessorKey: "chargeCategory", header: "Category", cell: ({ getValue }) => { const category = String(getValue()); const catClass = CATEGORY_COLORS[category] ?? "bg-slate-50 text-slate-700 border-slate-200"; return <span className={`inline-flex rounded-lg border px-2.5 py-0.5 font-label text-label-xs font-bold uppercase ${catClass}`}>{category.replace("_", " ")}</span>; } },
    { accessorKey: "billingBasis", header: "Basis", cell: ({ getValue }) => <span className="font-label text-label-xs uppercase font-medium text-text-grey">{formatBasis(String(getValue()))}</span> },
    { id: "rate", header: "Rate", accessorFn: (row) => Number(row.rate), meta: { align: "right" }, cell: ({ row }) => <span className="font-mono font-bold text-brand-navy">{currency} {Number(row.original.rate).toFixed(4)}</span> },
    { id: "minCharge", header: "Min Charge", accessorFn: (row) => row.minCharge == null ? null : Number(row.minCharge), meta: { align: "right" }, cell: ({ row }) => <span className="font-mono text-text-grey">{row.original.minCharge ? `${currency} ${Number(row.original.minCharge).toFixed(2)}` : "—"}</span> },
    { accessorKey: "priority", header: "Priority", cell: ({ getValue }) => <span className="font-mono text-mono-xs font-bold text-on-surface">{getValue<number | null>() ?? 10}</span> },
  ], [currency]);

  return (
    <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-6 shadow-elevation-1 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant/20 pb-4">
        <div>
          <h3 className="font-heading text-title-md font-bold text-on-surface flex items-center gap-2">
            <Sliders size={20} className="text-brand-navy" />
            Configured Dynamic Pricing Rules
          </h3>
          <p className="font-body text-body-sm text-text-grey">
            Detailed rate card line items, priority order, and calculation overrides.
          </p>
        </div>

        <Link
          href={`/billing-pricing/contracts/${contractId}/rules/new`}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-brand-navy/20 bg-brand-navy/5 px-3.5 font-label text-label font-bold text-brand-navy hover:bg-brand-navy/10 transition-colors"
        >
          <Plus size={14} /> Add Rule
        </Link>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-grey" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter rule name or code…"
            className="h-10 w-full rounded-xl border border-outline-variant/40 bg-surface-light-grey/40 pl-10 pr-4 font-body text-body-sm focus:border-brand-navy focus:bg-surface-white focus:outline-hidden"
          />
        </div>

        <div className="flex items-center gap-2">
          <Filter size={15} className="text-text-grey" />
          <SearchableSelect
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="h-10 rounded-xl border border-outline-variant/40 bg-surface-white px-3 font-label text-label font-bold text-on-surface focus:border-brand-navy focus:outline-hidden"
          >
            <option value="all">All Categories</option>
            <option value="warehousing">Warehousing</option>
            <option value="handling_in">Handling IN</option>
            <option value="handling_out">Handling OUT</option>
            <option value="delivery">Delivery</option>
            <option value="documentation">Documentation</option>
            <option value="loa">Compliance Fee (LOA / PEZA / Bond)</option>
            <option value="manpower">Manpower</option>
            <option value="trading">Trading</option>
          </SearchableSelect>
        </div>
      </div>

      <DataTable
        title="Configured Dynamic Pricing Rules"
        columns={columns}
        data={filteredRules}
        stickyColumnIds={["chargeName"]}
        enableGlobalSearch={false}
        initialSorting={[{ id: "priority", desc: false }]}
        initialPageSize={10}
        emptyMessage="No pricing rules match your search or filter criteria."
      />
    </div>
  );
}
