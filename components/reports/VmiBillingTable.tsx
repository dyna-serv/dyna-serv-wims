"use client";

import { useState, useMemo } from "react";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Building2,
  FileText,
  Clock,
  Receipt,
} from "@/components/ui/icons";
import type { VmiBillingRow } from "./types";
import { Badge } from "@/components/ui/Badge";
import { DataTable } from "@/components/tables/DataTable";

interface VmiBillingTableProps {
  initialData?: VmiBillingRow[];
  onAuditDwellTime: (row: VmiBillingRow) => void;
}

function formatCurrency(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function VmiBillingTable({
  initialData,
  onAuditDwellTime,
}: VmiBillingTableProps) {
  const [data] = useState<VmiBillingRow[]>(initialData || []);
  const [searchTerm, setSearchTerm] = useState("");

  const columns = useMemo<ColumnDef<VmiBillingRow>[]>(
    () => [
      {
        accessorKey: "clientName",
        header: "Client / Consignor",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-primary font-bold text-xs shrink-0 border border-blue-100">
                <Building2 size={14} />
              </div>
              <div>
                <span className="font-heading font-bold text-text-primary block text-sm">
                  {item.clientName}
                </span>
                <span className="font-mono text-[11px] text-text-secondary">
                  {item.clientCode} · {item.contactPerson}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "occupiedCbm",
        header: "Avg. Occupied CBM (MTD)",
        cell: ({ row }) => (
          <span className="font-mono font-bold text-text-primary text-xs">
            {row.original.occupiedCbm} m³
          </span>
        ),
      },
      {
        accessorKey: "cbmThresholdCbm",
        header: "Contract CBM Threshold",
        cell: ({ row }) => (
          <span className="font-mono text-text-secondary text-xs">
            {row.original.cbmThresholdType === "none" || row.original.cbmThresholdCbm === null
              ? "None"
              : `${row.original.cbmThresholdType.replaceAll("_", " ")} · ${row.original.cbmThresholdCbm.toLocaleString()} m³`}
          </span>
        ),
      },
      {
        accessorKey: "contractedRatePerCbmDay",
        header: "Rate / m³ / Day",
        cell: ({ row }) => (
          <span className="font-mono text-text-secondary text-xs">
            {formatCurrency(row.original.contractedRatePerCbmDay, row.original.currency)}
          </span>
        ),
      },
      {
        accessorKey: "mtdAccruedStorage",
        header: "MTD Accrued",
        cell: ({ row }) => (
          <span className="font-mono font-bold text-emerald-700 text-xs">
            $
            {row.original.mtdAccruedStorage.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        ),
      },
      {
        accessorKey: "currentPeriodNumber",
        header: "Current Period",
        cell: ({ row }) => (
          <span className="font-mono text-text-secondary text-xs">
            {row.original.currentPeriodNumber ? `#${row.original.currentPeriodNumber} · ${formatCurrency(row.original.currentPeriodTotalUsd ?? 0, "USD")}` : "—"}
          </span>
        ),
      },
      {
        accessorKey: "soaBalanceUsd",
        header: "SOA Balance",
        cell: ({ row }) => (
          <span className="font-mono font-bold text-text-primary text-xs">
            {row.original.soaBalanceUsd === null ? "—" : formatCurrency(row.original.soaBalanceUsd, "USD")}
          </span>
        ),
      },
      {
        accessorKey: "billingStatus",
        header: "Status",
        cell: ({ row }) => {
          const status = row.original.billingStatus;
          return (
            <Badge
              size="sm"
              variant={
                status === "Ready to Invoice" || status === "Paid"
                  ? "success"
                  : status === "Draft Generated"
                  ? "primary"
                  : "neutral"
              }
            >
              {status}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => onAuditDwellTime(item)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-surface-white px-2.5 py-1 font-label text-xs font-semibold text-brand-navy hover:bg-blue-50/60 hover:border-blue-200 transition-colors cursor-pointer"
                title={`Open itemized day-by-day CBM & dwell audit for ${item.clientName}`}
              >
                <Clock size={12} className="text-brand-navy/70" />
                <span>Audit</span>
              </button>
              <Link
                href={`/billing-pricing/soa/${item.id || item.clientCode}?partyId=${item.id}`}
                className="inline-flex items-center gap-1 rounded-lg bg-brand-navy px-2.5 py-1 font-label text-xs font-bold text-white hover:bg-brand-navy/90 transition-colors"
                title={`View canonical Statement of Account (SOA) for ${item.clientName}`}
              >
                <FileText size={12} />
                <span>SOA</span>
              </Link>
            </div>
          );
        },
      },
    ],
    [onAuditDwellTime]
  );

  const filteredData = useMemo(() => {
    const normalized = searchTerm.trim().toLowerCase();
    return data.filter(
      (row) =>
        normalized.length === 0 ||
        row.clientName.toLowerCase().includes(normalized) ||
        row.clientCode.toLowerCase().includes(normalized)
    );
  }, [data, searchTerm]);

  const totalAccrued = data.reduce((acc, row) => acc + row.mtdAccruedStorage, 0);
  const totalOccupied = data.reduce((acc, row) => acc + row.occupiedCbm, 0);

  return (
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs space-y-4">
      {/* ── Table Header & Controls ────────────────────────────────────────── */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-heading text-[14px] leading-5 font-bold text-text-primary flex items-center gap-2">
              <Receipt size={18} className="text-primary" />
              VMI Client Storage &amp; CBM Billing Reconciliation
            </h3>
            <Badge size="sm" variant="primary">
              AUDIT READY
            </Badge>
          </div>
          <p className="mt-0.5 font-body text-xs text-text-secondary">
            Consolidated daily CBM consumption, contracted rates, and unbilled storage accruals across consignment clients.
          </p>
        </div>

        {/* Global Stats and Search Bar */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px]">
            <AutosuggestSearchInput
              aria-label="Search VMI clients"
              placeholder="Search VMI Client..."
              value={searchTerm}
              onSearch={setSearchTerm}
              suggestions={data.slice(0, 20).map((row) => ({ id: row.clientCode, label: row.clientName, description: `${row.clientCode} · ${row.contactPerson}` }))}
              inputClassName="min-h-11 w-full rounded-xl border border-border bg-surface pl-10 pr-10 font-body text-xs text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-hidden"
            />
          </div>

          <div className="flex items-center gap-3 bg-slate-50 px-3 py-1.5 rounded-xl border border-border font-mono text-xs">
            <div>
              <span className="text-[10px] text-text-secondary uppercase block">Total Occupied:</span>
              <span className="font-bold text-text-primary">{totalOccupied.toLocaleString()} m³</span>
            </div>
            <div className="border-l border-border pl-3">
              <span className="text-[10px] text-text-secondary uppercase block">MTD Accrued:</span>
              <span className="font-bold text-emerald-700">
                ${totalAccrued.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={filteredData}
        enableGlobalSearch={false}
        initialSorting={[{ id: "mtdAccruedStorage", desc: true }]}
        initialPageSize={5}
        tableBreakpoint="md"
        stickyColumnIds={["clientName"]}
        emptyMessage="No VMI billing clients match your search."
        renderMobileCard={({ row }) => {
          const item = row.original;
          return (
            <article className="rounded-xl border border-border bg-surface-white p-4 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="font-heading text-[14px] leading-5 font-bold text-text-primary">{item.clientName}</h4>
                  <p className="font-mono text-xs text-text-secondary">{item.clientCode} · {item.contactPerson}</p>
                </div>
                <Badge size="sm" variant={item.billingStatus === "Ready to Invoice" || item.billingStatus === "Paid" ? "success" : item.billingStatus === "Draft Generated" ? "primary" : "neutral"}>{item.billingStatus}</Badge>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <dt className="text-text-secondary">Avg. Occupied CBM (MTD)</dt><dd className="text-right font-mono">{item.occupiedCbm.toFixed(2)} m³</dd>
                <dt className="text-text-secondary">Contract CBM threshold</dt><dd className="text-right font-mono">{item.cbmThresholdType === "none" || item.cbmThresholdCbm === null ? "None" : `${item.cbmThresholdType.replaceAll("_", " ")} · ${item.cbmThresholdCbm} m³`}</dd>
                <dt className="text-text-secondary">Rate / CBM / day</dt><dd className="text-right font-mono">{formatCurrency(item.contractedRatePerCbmDay, item.currency)} / m³ / day</dd>
                <dt className="text-text-secondary">MTD accrued</dt><dd className="text-right font-mono font-bold">${item.mtdAccruedStorage.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd>
                {item.currentPeriodNumber ? <>
                  <dt className="text-text-secondary">Current period</dt><dd className="text-right font-mono">#{item.currentPeriodNumber} · {formatCurrency(item.currentPeriodTotalUsd ?? 0, "USD")}</dd>
                  <dt className="text-text-secondary">SOA balance</dt><dd className="text-right font-mono">{formatCurrency(item.soaBalanceUsd ?? 0, "USD")}</dd>
                </> : null}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
                <button type="button" onClick={() => onAuditDwellTime(item)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 font-label text-sm font-bold text-brand-navy"><Clock size={15} /> Audit</button>
                <Link href={`/billing-pricing/soa/${item.id || item.clientCode}?partyId=${item.id}`} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-navy px-3 font-label text-sm font-bold text-white"><FileText size={15} /> SOA</Link>
              </div>
            </article>
          );
        }}
      />
    </div>
  );
}
