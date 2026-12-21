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

function palletContentsSearchText(pallet: PalletInventoryRow) {
  return pallet.contents
    .map((content) => [content.itemName, content.itemCode, content.lotNumber, content.wrrNumber ?? ""].join(" "))
    .join(" ");
}

export function PalletInventoryRegister({ pallets, initialQuery = "" }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const columns = useMemo<ColumnDef<PalletInventoryRow, unknown>[]>(() => [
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
      accessorFn: (pallet) => pallet.locationLabel ?? (pallet.status === "active" ? "Placement pending" : "No current location"),
      id: "location",
      header: "Location",
      meta: { filterVariant: "text", filterLabel: "Location" },
      cell: ({ getValue }) => <span className="text-on-surface">{String(getValue())}</span>,
    },
    {
      accessorKey: "cartonCount",
      header: "Cartons",
      meta: { filterVariant: "numeric-range", filterLabel: "Cartons", align: "right" },
      cell: ({ getValue }) => <span className="font-mono tabular-nums font-semibold text-on-surface">{Number(getValue()).toLocaleString()}</span>,
    },
    {
      accessorFn: totalUnits,
      id: "units",
      header: "Units",
      meta: { filterVariant: "numeric-range", filterLabel: "Units", align: "right" },
      cell: ({ getValue }) => <span className="font-mono tabular-nums font-semibold text-on-surface">{Number(getValue()).toLocaleString()}</span>,
    },
    {
      accessorFn: palletContentsSearchText,
      id: "contents",
      header: "Contents",
      meta: { filterVariant: "text", filterLabel: "Contents" },
      cell: ({ row }) => <span className="text-text-secondary">{row.original.contents.length} item/lot {row.original.contents.length === 1 ? "row" : "rows"}</span>,
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => row.toggleExpanded()}
            aria-label={`${row.getIsExpanded() ? "Hide" : "View"} manifest for pallet ${row.original.palletId}`}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 font-label text-label-sm font-semibold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue"
          >
            {row.getIsExpanded() ? "Hide manifest" : "View manifest"}
            {row.getIsExpanded() ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          </button>
          <Link
            href={`/inventory/pallets/${encodeURIComponent(row.original.palletId)}`}
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-outline-variant/60 bg-surface px-3 font-label text-label-sm font-semibold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue"
          >
            Open record
          </Link>
        </div>
      ),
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
          <section className="grid gap-4 border-t border-outline-variant/40 bg-background/50 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(12rem,0.75fr)]" aria-label={`Manifest for pallet ${pallet.palletId}`}>
            <div className="min-w-0">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-heading text-base font-semibold text-on-surface">Pallet manifest</h3>
                {pallet.parentPalletId && <p className="font-body text-body-xs text-text-secondary">Parent pallet: <span className="font-mono text-on-surface">{pallet.parentPalletId}</span></p>}
              </div>
              {pallet.contents.length === 0 ? (
                <p className="rounded-lg border border-outline-variant/40 bg-surface px-3 py-3 font-body text-body-sm text-text-secondary">No pallet contents recorded.</p>
              ) : (
                <ul className="divide-y divide-outline-variant/40 rounded-xl border border-outline-variant/40 bg-surface px-3 sm:px-4">
                  {pallet.contents.map((content) => (
                    <li key={`${content.itemId}-${content.lotId}`} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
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
            <div className="hidden min-w-0 items-center lg:flex">
              <PalletCompositionIllustration contents={pallet.contents.map((content) => ({ itemCode: content.itemCode, itemName: content.itemName, lotNumber: content.lotNumber, cartonCount: content.cartonCount }))} />
            </div>
          </section>
        );
      }}
    />
  );
}
