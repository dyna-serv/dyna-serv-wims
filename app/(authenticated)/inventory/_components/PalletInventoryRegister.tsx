"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ChevronDown, ChevronRight, Package } from "@/components/ui/icons";
import type { PalletInventoryRow } from "@/lib/db/queries/pallet-inventory";
import { PalletCompositionIllustration } from "@/components/inventory/PalletCompositionIllustration";
import { DataTable } from "@/components/tables/DataTable";

type Props = { pallets: PalletInventoryRow[]; initialQuery?: string };

function statusLabel(status: string) {
  if (status === "active") return "Available";
  if (status === "released") return "Released";
  if (status === "consumed") return "Consumed";
  return status.replace(/_/g, " ");
}

function totalUnits(pallet: PalletInventoryRow) {
  return pallet.contents.reduce((total, content) => total + content.quantity, 0);
}

function totalCartonsOnHand(pallet: PalletInventoryRow) {
  return pallet.contents.reduce((total, content) => total + content.cartonCount, 0);
}

function shortDate(date: Date) {
  const value = new Date(date);
  return `${String(value.getMonth() + 1).padStart(2, "0")}/${String(value.getDate()).padStart(2, "0")}/${String(value.getFullYear()).slice(-2)}`;
}

function compactLocation(label: string | null) {
  if (!label) return null;
  const locations = label.split(/\s*(?:\+|,|;|·)\s*/).filter(Boolean);
  return locations.length > 1 ? `${locations[0]} +${locations.length - 1}` : locations[0];
}

function palletContentsSearchText(pallet: PalletInventoryRow) {
  return pallet.contents
    .map((content) => [content.itemName, content.itemCode, content.lotNumber, content.wrrNumber ?? ""].join(" "))
    .join(" ");
}

export function PalletInventoryRegister({ pallets, initialQuery = "" }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const columns = useMemo<ColumnDef<PalletInventoryRow, unknown>[]>(() => [
    {
      accessorKey: "createdAt",
      id: "date",
      header: "Date",
      meta: { align: "left" },
      cell: ({ row, getValue }) => {
        const expanded = row.getIsExpanded();
        return (
          <button
            type="button"
            onClick={() => row.toggleExpanded()}
            aria-expanded={expanded}
            aria-label={`${expanded ? "Hide" : "Show"} details for pallet ${row.original.palletId}, created ${shortDate(getValue() as Date)}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-1.5 font-mono text-body-sm font-semibold tabular-nums text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue"
          >
            {shortDate(getValue() as Date)}
            {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          </button>
        );
      },
    },
    {
      accessorKey: "palletId",
      header: "Pallet ID",
      meta: { filterVariant: "text", filterLabel: "Pallet ID" },
      cell: ({ row, getValue }) => (
        <span className="break-all font-mono font-semibold text-brand-navy">{String(getValue() ?? row.original.palletId)}</span>
      ),
    },
    {
      accessorFn: (pallet) => statusLabel(pallet.status),
      id: "status",
      header: "Status",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Status",
      },
      cell: ({ getValue, row }) => (
        <span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 font-label text-label-xs font-semibold ${row.original.status === "active" ? "bg-status-available/10 text-status-available" : "bg-surface-light-grey text-text-grey"}`}>
          {String(getValue())}
        </span>
      ),
    },
    {
      accessorFn: (pallet) => compactLocation(pallet.locationLabel) ?? (pallet.status === "active" ? "Placement pending" : "No current location"),
      id: "location",
      header: "Location",
      meta: { filterVariant: "text", filterLabel: "Location" },
      cell: ({ getValue }) => <span className="text-on-surface">{String(getValue())}</span>,
    },
    {
      accessorFn: totalCartonsOnHand,
      id: "cartonCount",
      header: "Cartons",
      meta: { filterVariant: "numeric-range", filterLabel: "Cartons", align: "center" },
      cell: ({ getValue }) => <span className="font-mono tabular-nums font-semibold text-on-surface">{Number(getValue()).toLocaleString()}</span>,
    },
    {
      accessorFn: totalUnits,
      id: "units",
      header: "Units",
      meta: { filterVariant: "numeric-range", filterLabel: "Units", align: "center" },
      cell: ({ getValue }) => <span className="font-mono tabular-nums font-semibold text-on-surface">{Number(getValue()).toLocaleString()}</span>,
    },
    {
      accessorFn: palletContentsSearchText,
      id: "contents",
      header: "Contents",
      meta: { filterVariant: "text", filterLabel: "Contents" },
      cell: ({ row }) => <span className="text-text-secondary">{row.original.contents.length} item/lot {row.original.contents.length === 1 ? "row" : "rows"}</span>,
    },
  ], []);

  return (
    <DataTable
      columns={columns}
      data={pallets}
      searchValue={query}
      onSearchValueChange={setQuery}
      title="Pallet monitoring"
      subtitle="Review pallet status, location, quantities, and item/lot contents."
      icon={<Package size={18} aria-hidden="true" />}
      searchLabel="Search pallets, contents, lots, WRRs, or locations"
      searchPlaceholder="Search pallet, item, lot, or location"
      emptyMessage="Pallets appear here after receiving confirms their placement."
      tableBreakpoint="lg"
      renderRowSubComponent={({ row }) => {
        const pallet = row.original;
        return (
          <section className="grid gap-3 border-t border-outline-variant/40 bg-background/50 p-3 sm:grid-cols-[minmax(0,1fr)_9rem] sm:p-4" aria-label={`Details for pallet ${pallet.palletId}`}>
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-heading text-base font-semibold text-on-surface">Pallet details</h3>
                <Link
                  href={`/inventory/pallets/${encodeURIComponent(pallet.palletId)}`}
                  className="inline-flex min-h-10 items-center rounded-lg border border-outline-variant/60 bg-surface px-3 font-label text-label-sm font-semibold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue"
                >
                  View more
                </Link>
              </div>
              <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 font-body text-body-xs text-text-secondary">
                <span>Status: <strong className="text-on-surface">{statusLabel(pallet.status)}</strong></span>
                <span>On hand: <strong className="font-mono tabular-nums text-on-surface">{totalCartonsOnHand(pallet).toLocaleString()} cartons</strong></span>
                <span><strong className="font-mono tabular-nums text-on-surface">{totalUnits(pallet).toLocaleString()}</strong> units</span>
                {pallet.parentPalletId && <span>Parent: <strong className="font-mono text-on-surface">{pallet.parentPalletId}</strong></span>}
              </p>
              {pallet.contents.length === 0 ? (
                <p className="rounded-lg border border-outline-variant/40 bg-surface px-3 py-3 font-body text-body-sm text-text-secondary">No pallet contents recorded.</p>
              ) : (
                <ul className="divide-y divide-outline-variant/40 rounded-lg border border-outline-variant/40 bg-surface px-3">
                  {pallet.contents.map((content) => (
                    <li key={`${content.itemId}-${content.lotId}`} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2">
                      <div className="min-w-0">
                        <p className="break-words font-body text-body-sm font-semibold text-on-surface">{content.itemName}</p>
                        <p className="mt-0.5 break-words font-mono text-body-xs text-text-secondary">{content.itemCode} · Lot {content.lotNumber}</p>
                        {content.wrrNumber && <p className="mt-0.5 font-body text-body-xs text-text-secondary">WRR {content.wrrNumber}</p>}
                      </div>
                      <p className="shrink-0 font-body text-body-xs text-on-surface">
                        <span className="font-mono tabular-nums font-semibold">{content.cartonCount.toLocaleString()}</span> cartons · <span className="font-mono tabular-nums font-semibold">{content.quantity.toLocaleString()}</span> units
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="ml-auto w-full min-w-0 max-w-[9rem]">
              <PalletCompositionIllustration compact contents={pallet.contents.map((content) => ({ itemCode: content.itemCode, itemName: content.itemName, lotNumber: content.lotNumber, cartonCount: content.cartonCount }))} />
            </div>
          </section>
        );
      }}
    />
  );
}
