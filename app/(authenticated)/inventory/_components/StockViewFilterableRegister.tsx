"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import type { StockPalletTrace } from "@/lib/db/queries/pallet-monitoring";
import { ChevronDown, Package, Layers, Building2, Eye } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import { LotQrViewer } from "./LotQrViewer";
import { ItemDetailModal } from "./ItemDetailModal";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { BusinessTermHelp } from "@/components/ui/BusinessTermHelp";
import { PalletDigitalCartons } from "./PalletDigitalCartons";

export type AggregatedLot = {
  lotId: string;
  lotNumber: string;
  lotStatus: string;
  manufactureDate: string | null;
  expiryDate: string | null;
  expiryPolicy?: "block_release" | "allow_with_acknowledgement";
  receivedAt: Date | string;
  locationLabels: string[];
  availableQty: number;
  onHandQty: number;
  committedQty: number;
  expiryBlockedQty: number;
  expiryAcknowledgementRequiredQty: number;
  qualityUnavailableQty: number;
  priority: number;
  pallets?: StockPalletTrace[];
};

export type GroupedItem = {
  itemId: string;
  itemCode: string;
  itemName: string;
  organizationName?: string | null;
  categoryName: string | null;
  subcategoryName: string | null;
  inventoryModel: string;
  uom: string;
  isPerishable: boolean;
  flowType: "vmi" | "trading" | "supplies";
  organizationId: string | null;
  availableQty: number;
  codes: string;
  lotNumbers: string;
  locationLabels: string;
  customerName: string | null;
  totalIn: number;
  totalOut: number;
  spq: number;
  boxesOnHand: number;
  totalQty: number;
  pcsOnHand?: number;
  cbmOccupied: number;
  lots: AggregatedLot[];
};

const compactCount = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function getOldestReceivedAt(item: GroupedItem): Date | null {
  return item.lots
    .filter((lot) => lot.lotStatus === "available" && lot.onHandQty > 0)
    .reduce<Date | null>((oldest, lot) => {
      const receivedAt = new Date(lot.receivedAt);
      if (Number.isNaN(receivedAt.getTime())) return oldest;
      return !oldest || receivedAt < oldest ? receivedAt : oldest;
    }, null);
}

export function StockViewFilterableRegister({ items, canOpenPalletDetails = false }: { items: GroupedItem[]; canOpenPalletDetails?: boolean }) {
  const { formatCalendarDate } = useFormatSettings();
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [selectedItemForView, setSelectedItemForView] = useState<GroupedItem | null>(null);

  const columns = useMemo<ColumnDef<GroupedItem, unknown>[]>(() => [
    // 1. Item Code (Priority Identifier)
    {
      accessorKey: "itemCode",
      header: "Item Code",
      meta: {
        filterVariant: "text",
        filterLabel: "Item Code",
      },
      cell: (info) => {
        const item = info.row.original;
        return (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExpandedItemId(expandedItemId === item.itemId ? null : item.itemId)}
              className="inline-flex min-w-0 items-center gap-1 text-left font-mono font-bold text-brand-navy hover:underline"
              title="Show lot details"
            >
              {expandedItemId === item.itemId ? <ChevronDown size={14} className="shrink-0" /> : <ChevronDown size={14} className="-rotate-90 shrink-0" />}
              <span className="truncate">{String(info.getValue())}</span>
            </button>
            {item.isPerishable && (
              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-xs font-bold text-rose-700 border border-rose-200 uppercase tracking-wider">
                FEFO
              </span>
            )}
          </div>
        );
      },
    },

    // 2. Description / Item Name
    {
      accessorKey: "itemName",
      header: "Description",
      meta: {
        filterVariant: "text",
        filterLabel: "Description",
      },
      cell: (info) => {
        const item = info.row.original;
        return (
          <div className="max-w-[220px]">
            <p className="font-semibold text-slate-800 truncate" title={item.itemName}>
              {item.itemName}
            </p>
          </div>
        );
      },
    },

    // 3. Organization (Search / Filter)
    {
      accessorKey: "organizationName",
      header: "Organization",
      meta: {
        filterVariant: "text",
        filterLabel: "Organization",
      },
      cell: (info) => {
        const val = String(info.getValue() || "—");
        return (
          <div className="flex items-center gap-1.5 max-w-[170px]">
            <Building2 size={13} className="text-slate-400 shrink-0" />
            <span className="font-medium text-sm text-slate-800 truncate" title={val}>
              {val}
            </span>
          </div>
        );
      },
    },

    // 4. Lots & Locations (Consolidated Interactive Pill)
    {
      id: "lotsAndLocations",
      accessorFn: (row) => `${row.lotNumbers} ${row.locationLabels}`,
      header: "Lots & Locations",
      meta: {
        filterVariant: "text",
        filterLabel: "Lot or Location",
      },
      cell: (info) => {
        const item = info.row.original;
        const isExpanded = expandedItemId === item.itemId;
        const lotCount = item.lots.length;
        const locationCount = new Set(item.lots.flatMap((l) => l.locationLabels).filter(Boolean)).size;

        return (
          <button
            type="button"
            onClick={() => setExpandedItemId(isExpanded ? null : item.itemId)}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? "Hide" : "Show"} lots and locations for ${item.itemCode}, ${lotCount} ${lotCount === 1 ? "lot" : "lots"} across ${locationCount} ${locationCount === 1 ? "location" : "locations"}`}
            className={`group inline-flex w-44 max-w-full items-center justify-between gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums transition-all shadow-xs ${
              isExpanded
                ? "border-brand-navy bg-brand-navy text-surface-white"
                : "border-slate-200 bg-surface-white text-brand-navy hover:bg-slate-50 hover:border-brand-navy/40"
            }`}
            title={`View ${lotCount} lot(s) across ${locationCount} location(s)`}
          >
            <Layers size={13} className={isExpanded ? "text-surface-white" : "text-brand-navy/70"} />
            <span>
              {compactCount.format(lotCount)} {lotCount === 1 ? "Lot" : "Lots"} · {compactCount.format(locationCount)} {locationCount === 1 ? "Loc" : "Locs"}
            </span>
            <ChevronDown
              size={13}
              className={`transition-transform duration-200 ${isExpanded ? "rotate-180 text-surface-white" : "text-slate-400 group-hover:text-brand-navy"}`}
            />
          </button>
        );
      },
    },

    // 6. Inventory Model (Trading, VMI, Supplies)
    {
      accessorKey: "inventoryModel",
      header: "Model",
      meta: {
        helpTerm: "Inventory Model",
        helpContent: "How this inventory is owned and handled: VMI is vendor-owned stock, Trading is warehouse-owned stock for resale, and Supplies are items for internal use.",
        filterVariant: "multi-select",
        filterLabel: "Model",
        filterOptions: [
          { label: "Trading (Owned)", value: "TRADING" },
          { label: "VMI (Consignment)", value: "VMI" },
          { label: "Supplies", value: "SUPPLIES" },
        ],
      },
      cell: (info) => {
        const val = String(info.getValue() || "TRADING").toUpperCase();
        return (
          <span
            className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${
              val === "VMI"
                ? "bg-blue-50 text-blue-800 border border-blue-200"
                : val === "TRADING"
                ? "bg-slate-100 text-slate-900 border border-slate-300"
                : "bg-amber-50 text-amber-800 border border-amber-200"
            }`}
          >
            {val}
          </span>
        );
      },
    },

    // 6. Category
    {
      accessorKey: "categoryName",
      header: "Category",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Category",
      },
      cell: (info) => (
        <span className="font-medium text-slate-700">{String(info.getValue() || "—")}</span>
      ),
    },

    // 7. Subcategory
    {
      accessorKey: "subcategoryName",
      header: "Subcategory",
      meta: {
        filterVariant: "dependent-multi-select",
        parentColumnId: "categoryName",
        filterLabel: "Subcategory",
      },
      cell: (info) => <span className="text-text-grey">{String(info.getValue() || "—")}</span>,
    },

    // 8. Total In
    {
      accessorKey: "totalIn",
      header: "Total In",
      meta: {
        filterVariant: "numeric-range",
        filterLabel: "Total In",
        align: "right",
      },
      cell: (info) => (
        <span className="font-mono text-slate-600">
          {Number(info.getValue() || 0).toLocaleString()}
        </span>
      ),
    },

    // 9. Total Out
    {
      accessorKey: "totalOut",
      header: "Total Out",
      meta: {
        filterVariant: "numeric-range",
        filterLabel: "Total Out",
        align: "right",
      },
      cell: (info) => (
        <span className="font-mono text-slate-600">
          {Number(info.getValue() || 0).toLocaleString()}
        </span>
      ),
    },

    // 10. SPQ (Standard Pack Quantity per Box)
    {
      accessorKey: "spq",
      header: "SPQ",
      meta: {
        helpTerm: "SPQ",
        helpContent: "Standard Pack Quantity: the enrolled number of base units in one box. Total quantity is calculated from SPQ multiplied by boxes.",
        filterVariant: "numeric-range",
        filterLabel: "SPQ",
        align: "right",
      },
      cell: (info) => {
        const item = info.row.original;
        return (
          <span className="font-mono font-medium text-slate-700">
            {Number(info.getValue() || item.spq || 1).toLocaleString()}
          </span>
        );
      },
    },

    // 11. Boxes on Hand
    {
      accessorKey: "boxesOnHand",
      header: "Boxes",
      meta: {
        filterVariant: "numeric-range",
        filterLabel: "Boxes",
        align: "right",
      },
      cell: (info) => (
        <span className="font-mono text-slate-700">
          {Number(info.getValue() || 0).toLocaleString()}
        </span>
      ),
    },

    // 12. Total Qty (SPQ × Boxes)
    {
      accessorKey: "totalQty",
      header: "Total Qty",
      meta: {
        helpTerm: "Total Qty",
        helpContent: "Total individual units on hand, calculated as boxes multiplied by the enrolled SPQ.",
        filterVariant: "numeric-range",
        filterLabel: "Total Quantity (SPQ × Boxes)",
        align: "right",
      },
      cell: (info) => {
        const item = info.row.original;
        const total = Number(info.getValue() || item.totalQty || (item.spq * item.boxesOnHand) || 0);
        return (
          <span className="font-mono font-bold text-brand-navy">
            {total.toLocaleString()}
          </span>
        );
      },
    },

    {
      id: "oldestReceivedAt",
      accessorFn: getOldestReceivedAt,
      header: "Oldest Received",
      meta: {
        filterVariant: "date-range",
        filterLabel: "Oldest Received Date",
      },
      cell: (info) => {
        const value = info.getValue();
        return value instanceof Date && !Number.isNaN(value.getTime())
          ? <time dateTime={value.toISOString()}>{formatCalendarDate(value)}</time>
          : <span className="text-text-grey">Not recorded</span>;
      },
    },

    // 13. UOM (Unit of Measure from Item Enrollment — beside Total Qty)
    {
      accessorKey: "uom",
      header: "UOM",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "UOM",
      },
      cell: (info) => {
        const val = String(info.getValue() || "").toUpperCase();
        return (
          <span className="font-mono text-xs font-semibold text-slate-700 uppercase bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
            {val || "—"}
          </span>
        );
      },
    },

    // 14. CBM
    {
      accessorKey: "cbmOccupied",
      header: "CBM",
      meta: {
        helpTerm: "CBM",
        helpContent: "Cubic metres of warehouse volume occupied by this inventory, based on the item's packaging dimensions and quantity.",
        filterVariant: "numeric-range",
        filterLabel: "CBM",
        align: "right",
      },
      cell: (info) => (
        <span className="font-mono text-slate-600">
          {Number(info.getValue() || 0).toLocaleString(undefined, { maximumFractionDigits: 3 })}
        </span>
      ),
    },

    // 14. Quick Action (View Item Master Details & Movement Audit)
    {
      id: "actions",
      header: "Action",
      meta: {
        align: "right",
      },
      cell: (info) => {
        const item = info.row.original;
        return (
          <button
            type="button"
            onClick={() => setSelectedItemForView(item)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-navy px-3 py-1.5 text-xs font-bold text-surface-white hover:bg-brand-navy/90 transition-all shadow-xs"
          >
            <Eye size={13} /> View
          </button>
        );
      },
    },
  ], [expandedItemId, formatCalendarDate]);

  return (
    <div className="space-y-3">
      <DataTable
        columns={columns}
        data={items}
        title="Master Inventory Register"
        subtitle="Filter by item code, lot or location, organization, model, category, quantity, and packaging."
        icon={<Package size={18} />}
        enableGrouping={false}
        initialSorting={[{ id: "totalQty", desc: true }]}
        tableBreakpoint="md"
        stickyColumnIds={["itemCode"]}
        emptyMessage="No inventory items match the specified filters."
        isRowExpanded={(row) => expandedItemId === row.original.itemId}
        renderRowSubComponent={({ row }) => {
          const item = row.original;
          const total = item.totalQty ?? item.spq * item.boxesOnHand;
          return (
            <div className="border-t border-blue-100 bg-[#F8FAFF] px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-slate-700">
                  Lots for <strong className="font-mono text-brand-navy">{item.itemCode}</strong> · {item.isPerishable ? "FEFO" : "FIFO"}
                  <BusinessTermHelp
                    compact
                    term={item.isPerishable ? "FEFO" : "FIFO"}
                    content={item.isPerishable
                      ? "First Expired, First Out: eligible perishable stock with the earliest expiry date is prioritized."
                      : "First In, First Out: eligible stock received earliest is prioritized."
                    }
                  />
                </span>
                <span className="font-mono text-sm font-bold text-brand-navy">Eligible quantity (expiry review may be required): {total.toLocaleString()} {item.uom}</span>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                {item.lots.map((lot) => (
                  <details key={lot.lotId} className="group w-full max-w-[280px] rounded-lg border border-slate-200 bg-white p-2 shadow-xs">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="flex min-w-0 items-center gap-1.5 font-mono text-sm font-bold text-slate-900">
                        <ChevronDown size={14} className="shrink-0 text-text-grey transition-transform group-open:rotate-180" />
                        <span className="truncate" title={lot.lotNumber}>{lot.lotNumber}</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-bold text-brand-navy">{lot.availableQty.toLocaleString()} {item.uom}</span>
                    </summary>
                    <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs">
                      {(lot.pallets?.length ?? 0) === 0 && <div className="flex justify-between gap-2 text-text-grey"><span>Lot locations:</span><span className="font-mono font-semibold text-slate-800">{lot.locationLabels.join(", ") || "—"}</span></div>}
                      <div className="flex justify-between gap-2 text-text-grey"><span>Manufactured:</span><span className="font-mono text-slate-800">{lot.manufactureDate || "Not dated"}</span></div>
                      <div className="flex justify-between gap-2 text-text-grey"><span>Expiry:</span><span className="font-mono text-slate-800">{lot.expiryDate || "Not dated"}</span></div>
                      <div className="flex justify-between gap-2 text-text-grey"><span>On hand:</span><span className="font-mono text-slate-800">{lot.onHandQty.toLocaleString()} {item.uom}</span></div>
                      <div className="flex justify-between gap-2 text-text-grey"><span>Committed:</span><span className="font-mono text-slate-800">{lot.committedQty.toLocaleString()} {item.uom}</span></div>
                      {lot.expiryBlockedQty > 0 && <div role="status" className="flex justify-between gap-2 font-semibold text-rose-800"><span>Past expiry — release blocked:</span><span className="font-mono">{lot.expiryBlockedQty.toLocaleString()} {item.uom}</span></div>}
                      {lot.expiryAcknowledgementRequiredQty > 0 && <div role="status" className="flex justify-between gap-2 font-semibold text-amber-900"><span>Past expiry — acknowledgement required:</span><span className="font-mono">{lot.expiryAcknowledgementRequiredQty.toLocaleString()} {item.uom}</span></div>}
                      {lot.qualityUnavailableQty > 0 && <div role="status" className="flex justify-between gap-2 font-semibold text-slate-700"><span>Quality unavailable:</span><span className="font-mono">{lot.qualityUnavailableQty.toLocaleString()} {item.uom}</span></div>}
                      <div className="flex justify-between gap-2 text-text-grey"><span>Stock state:</span><span className="font-semibold text-slate-800 lowercase">{lot.lotStatus}</span></div>
                      <PalletTraceDetails pallets={lot.pallets ?? []} canOpenPalletDetails={canOpenPalletDetails} />
                      <LotQrViewer lotId={lot.lotId} lotNumber={lot.lotNumber} itemCode={item.itemCode} compact />
                    </div>
                  </details>
                ))}
              </div>
            </div>
          );
        }}
        renderMobileCard={({ row }) => {
          const item = row.original;
          const isLotsExpanded = expandedItemId === item.itemId;
          const locationCount = new Set(item.lots.flatMap((lot) => lot.locationLabels).filter(Boolean)).size;
          const totalCalculated = item.totalQty || (item.spq * item.boxesOnHand) || 0;
          const modelVal = String(item.inventoryModel || "TRADING").toUpperCase();
          const oldestDate = getOldestReceivedAt(item);

          return (
            <div className="rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1 space-y-3 transition-all">
              {/* Card Header: Item Code, Model Badge & View Action */}
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm font-bold text-brand-navy">{item.itemCode}</span>
                    {item.isPerishable && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 uppercase tracking-wider">
                        FEFO
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        modelVal === "VMI"
                          ? "bg-blue-50 text-blue-800 border border-blue-200"
                          : modelVal === "TRADING"
                          ? "bg-slate-100 text-slate-800 border border-slate-300"
                          : "bg-amber-50 text-amber-800 border border-amber-200"
                      }`}
                    >
                      {modelVal}
                    </span>
                    {item.organizationName && (
                      <span className="text-[11px] font-medium text-slate-500 truncate max-w-[140px]">
                        {item.organizationName}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedItemForView(item)}
                  aria-label={`View ${item.itemCode}`}
                  className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-brand-navy px-3.5 text-xs font-bold text-surface-white shadow-xs hover:bg-brand-navy/90 active:scale-[0.98] transition-all shrink-0"
                >
                  <Eye size={13} /> View
                </button>
              </div>

              {/* Description & Category */}
              <div>
                <p className="text-sm font-semibold text-slate-900 leading-snug">{item.itemName}</p>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-grey mt-1">
                  <span>{item.categoryName || "Uncategorized"}</span>
                  {item.subcategoryName && (
                    <>
                      <span>·</span>
                      <span>{item.subcategoryName}</span>
                    </>
                  )}
                </div>
                <p className="mt-2 text-sm text-slate-700">
                  Oldest received: <span className="font-mono font-semibold text-on-surface">
                    {oldestDate ? formatCalendarDate(oldestDate) : "Not recorded"}
                  </span>
                </p>
              </div>

              {/* Key Metrics: Current Net Balance (Total Qty) with Boxes & SPQ */}
              <div className="rounded-xl bg-slate-50/90 p-3.5 border border-slate-200/70 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold tracking-wider text-text-grey block">
                    Total Quantity On Hand
                  </span>
                  <p className="font-mono text-lg font-bold text-brand-navy mt-0.5">
                    {totalCalculated.toLocaleString()}{" "}
                    <span className="text-xs font-normal text-slate-600">{item.uom || "PCS"}</span>
                  </p>
                  <p className="text-xs font-mono text-slate-600 mt-0.5">
                    <strong>{item.boxesOnHand.toLocaleString()}</strong> boxes · SPQ: {item.spq.toLocaleString()} {item.uom || "PCS"}/box
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-brand-navy border border-blue-100 shadow-xs">
                  <Package size={20} />
                </div>
              </div>

              {/* Lots & Locations Accordion Bar */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="min-w-0 text-xs text-slate-600 font-mono truncate max-w-[180px]">
                  Locs: <strong className="text-slate-800">{item.locationLabels || "—"}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setExpandedItemId(isLotsExpanded ? null : item.itemId)}
                  aria-expanded={isLotsExpanded}
                  aria-label={`${isLotsExpanded ? "Hide" : "Show"} lots and locations for ${item.itemCode}, ${item.lots.length} ${item.lots.length === 1 ? "lot" : "lots"} across ${locationCount} ${locationCount === 1 ? "location" : "locations"}`}
                  title={`View ${item.lots.length} lot(s) across ${locationCount} location(s)`}
                  className={`inline-flex min-h-14 w-44 shrink-0 items-center justify-between gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-bold tabular-nums transition-all shadow-xs ${
                    isLotsExpanded
                      ? "border-brand-navy bg-brand-navy text-surface-white"
                      : "border-slate-200 bg-surface-white text-brand-navy hover:bg-slate-50"
                  }`}
                >
                  <Layers size={13} />
                  <span>
                    {compactCount.format(item.lots.length)} {item.lots.length === 1 ? "Lot" : "Lots"} · {compactCount.format(locationCount)} {locationCount === 1 ? "Loc" : "Locs"}
                  </span>
                  <ChevronDown
                    size={13}
                    className={`transition-transform duration-200 ${isLotsExpanded ? "rotate-180 text-surface-white" : "text-slate-400"}`}
                  />
                </button>
              </div>

              {/* Mobile Expanded Lots View */}
              {isLotsExpanded && (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  {item.lots.map((lot) => (
                    <div
                      key={lot.lotId}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-brand-navy text-sm">{lot.lotNumber}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                            lot.lotStatus === "available"
                              ? "bg-status-available/15 text-status-available"
                              : lot.lotStatus === "hold"
                              ? "bg-status-held/15 text-status-held"
                              : "bg-status-pending/15 text-status-pending"
                          }`}
                        >
                          {lot.lotStatus}
                        </span>
                      </div>
                      <div className={`grid gap-2 text-xs text-slate-600 font-mono ${(lot.pallets?.length ?? 0) === 0 ? "grid-cols-2" : "grid-cols-1"}`}>
                        {(lot.pallets?.length ?? 0) === 0 && <div>
                          <span className="text-[10px] uppercase text-text-grey block">Lot locations</span>
                          <strong className="text-slate-800">{lot.locationLabels.join(", ") || "—"}</strong>
                        </div>}
                        <div>
                          <span className="text-[10px] uppercase text-text-grey block">Available Qty</span>
                          <strong className="text-brand-navy">{lot.availableQty.toLocaleString()} {item.uom}</strong>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11px] text-text-grey font-mono">
                        <span>Manufactured: {lot.manufactureDate ? formatCalendarDate(lot.manufactureDate) : "Not dated"}</span>
                        <span>Expires: {lot.expiryDate ? formatCalendarDate(lot.expiryDate) : "Not dated"}</span>
                      </div>
                      <PalletTraceDetails pallets={lot.pallets ?? []} canOpenPalletDetails={canOpenPalletDetails} />
                      <div className="pt-2 border-t border-slate-200/60 flex justify-end">
                        <LotQrViewer
                          lotId={lot.lotId}
                          lotNumber={lot.lotNumber}
                          itemCode={item.itemCode}
                          compact
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }}
      />

      {/* Item Detail & Movement Audit Modal */}
      <ItemDetailModal
        isOpen={Boolean(selectedItemForView)}
        onClose={() => setSelectedItemForView(null)}
        groupedItem={selectedItemForView}
      />

    </div>
  );
}

function PalletTraceDetails({ pallets, canOpenPalletDetails }: { pallets: StockPalletTrace[]; canOpenPalletDetails: boolean }) {
  if (!pallets.length) return <p className="border-t border-slate-200/60 pt-2 text-xs text-text-grey">No current pallet trace for this lot.</p>;
  return <details className="border-t border-slate-200/60 pt-2">
    <summary className="min-h-11 cursor-pointer content-center font-semibold text-brand-navy">Pallets · {pallets.length}</summary>
    <div className="mt-1 space-y-2">
      {pallets.map((pallet) => <article key={pallet.palletId} className="rounded-lg border border-slate-200 bg-white p-2.5">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="mr-1 text-xs font-semibold text-text-grey">Original pallet</span>
            {canOpenPalletDetails
              ? <Link href={`/inventory/pallets/${encodeURIComponent(pallet.palletId)}`} className="break-all font-mono text-sm font-bold text-brand-navy underline focus-visible:outline-2 focus-visible:outline-brand-navy">{pallet.palletId}</Link>
              : <span className="break-all font-mono text-sm font-bold text-on-surface">{pallet.palletId}</span>}
          </div>
          <span className="shrink-0 rounded-full bg-surface-light-grey px-2 py-1 text-xs font-semibold text-on-surface">{pallet.cartonCount} cartons on hand</span>
        </div>
        <p className="mt-1 text-xs text-slate-700">{pallet.available} available · {pallet.reserved} reserved</p>
        {canOpenPalletDetails && <Link href={`/inventory/pallets/${encodeURIComponent(pallet.palletId)}`} className="mt-1 inline-flex min-h-11 items-center font-label text-label-sm font-semibold text-brand-navy underline">Activity &amp; pallet details</Link>}
        <div className="mt-1 space-y-1 border-t border-slate-100 pt-1">
          {pallet.locations.map((location) => <details key={location.id} className="rounded-md px-1">
            <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-slate-700">{location.label ?? "Unlabeled location"} · {location.cartons} cartons</summary>
            <div className="pl-2">
              <Link href={`/master-data/locations/${encodeURIComponent(location.id)}`} className="inline-flex min-h-11 items-center font-label text-label-sm text-brand-navy underline">Open location</Link>
              <PalletDigitalCartons palletId={pallet.palletId} locationId={location.id} />
            </div>
          </details>)}
        </div>
      </article>)}
    </div>
  </details>;
}
