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

export function PalletInventoryRegister({ pallets, initialQuery = "" }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const visiblePallets = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return pallets;
    return pallets.filter((pallet) => [
      pallet.palletId,
      pallet.status,
      pallet.locationLabel ?? "",
      shortDate(pallet.createdAt),
      ...pallet.contents.flatMap((content) => [content.itemName, content.itemCode, content.lotNumber, content.wrrNumber ?? ""]),
    ].some((value) => value.toLocaleLowerCase().includes(term)));
  }, [pallets, query]);
  const columns = useMemo<ColumnDef<PalletInventoryRow, unknown>[]>(() => [
    {
      accessorKey: "createdAt",
      id: "date",
      header: "Date",
      size: 108,
      meta: { align: "left" },
      cell: ({ row, getValue }) => {
        const expanded = row.getIsExpanded();
        return (
          <span className="inline-flex items-center gap-1.5 font-mono text-body-sm font-semibold tabular-nums text-brand-navy">
            {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
            {shortDate(getValue() as Date)}
          </span>
        );
      },
    },
    {
      accessorKey: "palletId",
      size: 230,
      header: "Pallet ID",
      meta: { filterVariant: "text", filterLabel: "Pallet ID" },
      cell: ({ row, getValue }) => (
        <span className="break-all font-mono font-semibold text-brand-navy">{String(getValue() ?? row.original.palletId)}</span>
      ),
    },
    {
      accessorFn: (pallet) => statusLabel(pallet.status),
      id: "status",
      size: 124,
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
      size: 150,
      header: "Location",
      meta: { filterVariant: "text", filterLabel: "Location" },
      cell: ({ getValue }) => <span className="text-on-surface">{String(getValue())}</span>,
    },
    {
      accessorFn: totalCartonsOnHand,
      id: "cartonCount",
      header: "Cartons",
      size: 110,
      meta: { filterVariant: "numeric-range", filterLabel: "Cartons", align: "right" },
      cell: ({ getValue }) => <span className="block pr-2 text-right font-mono tabular-nums font-semibold text-on-surface">{Number(getValue()).toLocaleString()}</span>,
    },
    {
      accessorFn: totalUnits,
      id: "units",
      header: "Units",
      size: 110,
      meta: { filterVariant: "numeric-range", filterLabel: "Units", align: "right" },
      cell: ({ getValue }) => <span className="block pr-2 text-right font-mono tabular-nums font-semibold text-on-surface">{Number(getValue()).toLocaleString()}</span>,
    },
  ], []);

  return (
    <DataTable
      columns={columns}
      data={visiblePallets}
      searchValue={query}
      onSearchValueChange={setQuery}
      title="Pallet monitoring"
      subtitle="Review pallet status, location, quantities, and item/lot contents."
      icon={<Package size={18} aria-hidden="true" />}
      searchLabel="Search pallets, contents, lots, WRRs, or locations"
      searchPlaceholder="Search pallet, item, lot, or location"
      emptyMessage={query.trim() ? "No records match the current filters." : "Pallets appear here after receiving confirms their placement."}
      tableBreakpoint="lg"
      expandOnRowClick
      renderMobileCard={({ row }) => {
        const pallet = row.original;
        const expanded = row.getIsExpanded();
        return (
          <article key={row.id} className="overflow-hidden rounded-xl border border-outline-variant/40 bg-surface-white">
            <button
              type="button"
              onClick={() => row.toggleExpanded()}
              aria-expanded={expanded}
              className="flex min-h-14 w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-brand-royal-blue"
            >
              {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="w-[4.5rem] shrink-0 font-mono text-xs tabular-nums text-text-secondary">{shortDate(pallet.createdAt)}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs font-semibold text-brand-navy">{pallet.palletId}</span>
                  <span className="shrink-0 font-mono text-xs tabular-nums">{totalCartonsOnHand(pallet)} ct</span>
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-2 text-[0.7rem] text-text-secondary">
                  <span className="shrink-0">{statusLabel(pallet.status)}</span>
                  <span className="truncate">{compactLocation(pallet.locationLabel) || "No current location"}</span>
                  <span className="ml-auto shrink-0 font-mono tabular-nums">{totalUnits(pallet)} units</span>
                </span>
              </span>
            </button>
            {expanded && <div className="border-t border-outline-variant/40">{renderDetails(pallet)}</div>}
          </article>
        );
      }}
      renderRowSubComponent={({ row }) => {
        return renderDetails(row.original);
      }}
    />
  );
}

function renderDetails(pallet: PalletInventoryRow) {
  const quantitySummary = pallet.contents.reduce((sum, content) => ({
    total: sum.total + content.totalCartons,
    available: sum.available + content.availableCartons,
    picked: sum.picked + content.pickedCartons,
    shipped: sum.shipped + content.shippedCartons,
  }), { total: 0, available: 0, picked: 0, shipped: 0 });
  return (
    <section className="grid grid-cols-1 gap-2.5 bg-background/40 p-2.5 sm:grid-cols-[minmax(0,1fr)_8.5rem] sm:items-center" aria-label={`Details for pallet ${pallet.palletId}`}>
      <div className="min-w-0">
        <dl className="mb-2 grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-outline-variant/40 bg-surface px-2.5 py-1.5 text-xs sm:grid-cols-4">
          {([ ["Total", quantitySummary.total], ["Available", quantitySummary.available], ["Picked", quantitySummary.picked], ["Shipped", quantitySummary.shipped] ] as const).map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-1 sm:block"><dt className="text-text-secondary">{label}</dt><dd className="font-mono font-semibold tabular-nums text-on-surface">{value.toLocaleString()}</dd></div>
          ))}
        </dl>
        {pallet.contents.length === 0 ? (
          <p className="px-1 py-2 text-sm text-text-secondary">No pallet contents recorded.</p>
        ) : (
          <ul className="divide-y divide-outline-variant/40 rounded-lg border border-outline-variant/40 bg-surface px-2.5">
            {pallet.contents.map((content) => (
              <li key={`${content.itemId}-${content.lotId}`} className="grid gap-x-3 gap-y-0.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-on-surface" title={content.itemName}>{content.itemName}</p>
                  <p className="truncate font-mono text-[0.7rem] text-text-secondary" title={`${content.itemCode} · Lot ${content.lotNumber}`}>
                    {content.itemCode} · Lot {content.lotNumber}
                    {content.wrrNumber && <span className="font-body"> · WRR {content.wrrNumber}</span>}
                  </p>
                </div>
                <p className="text-xs text-on-surface sm:text-right">
                  <span className="font-mono tabular-nums font-semibold">{content.totalCartons.toLocaleString()}</span> total · <span className="font-mono tabular-nums">{content.availableCartons.toLocaleString()}</span> available · <span className="font-mono tabular-nums">{content.pickedCartons.toLocaleString()}</span> picked · <span className="font-mono tabular-nums">{content.shippedCartons.toLocaleString()}</span> shipped
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[0.7rem] text-text-secondary">
          <span>Locations: <strong className="font-mono text-on-surface">{pallet.locationLabel || "Not assigned"}</strong></span>
          {pallet.parentPalletId && <span>Parent: <strong className="font-mono text-on-surface">{pallet.parentPalletId}</strong></span>}
          <Link
            href={`/inventory/pallets/${encodeURIComponent(pallet.palletId)}`}
            className="inline-flex min-h-8 items-center rounded-md px-1.5 font-label text-label-xs font-semibold text-brand-navy underline decoration-brand-navy/30 underline-offset-2 hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-royal-blue"
          >
            View more
          </Link>
        </p>
      </div>
      <div className="w-[8.5rem] justify-self-center sm:justify-self-end">
        <PalletCompositionIllustration compact contents={pallet.contents.map((content) => ({ itemCode: content.itemCode, itemName: content.itemName, lotNumber: content.lotNumber, cartonCount: content.cartonCount }))} />
      </div>
    </section>
  );
}
