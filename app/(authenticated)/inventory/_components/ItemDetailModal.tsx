"use client";

import React, { useState, useEffect } from "react";
import {
  X,
  Package,
  Layers,
  Calendar,
  Building2,
  Barcode,
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  FileText,
  User,
  ShieldCheck,
  Clock,
  History,
  Info,
  QrCode,
  Tag,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  TrendingUp,
  Truck,
  Search,
  CalendarDays,
  SlidersHorizontal,
  Filter,
} from "@/components/ui/icons";
import type { GroupedItem } from "./StockViewFilterableRegister";
import { getItemAuditDetailAction } from "../_actions";
import type { ItemDetail } from "@/lib/db/queries/items";
import type { ItemMovementRow } from "@/lib/db/queries/inventory";
import { LotQrViewer } from "./LotQrViewer";
import { piecesToBoxes } from "@/lib/inventory/quantities";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { DataTable } from "@/components/tables/DataTable";
import type { ColumnDef } from "@tanstack/react-table";
import { BusinessTermHelp } from "@/components/ui/BusinessTermHelp";
import { getContextDefinition } from "@/lib/help/catalog";
import { Tooltip } from "@/components/ui/Tooltip";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";

interface ItemDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  groupedItem: GroupedItem | null;
}

export function ItemDetailModal({ isOpen, onClose, groupedItem }: ItemDetailModalProps) {
  const {
    formatDate,
    formatCalendarDate,
    formatDateKey,
    formatDateLong,
    formatTime,
    formatDateTime,
  } = useFormatSettings();
  const [activeTab, setActiveTab] = useState<"specs" | "stock" | "movements">("specs");
  const [loading, setLoading] = useState(false);
  const [itemDetail, setItemDetail] = useState<ItemDetail | null>(null);
  const [movements, setMovements] = useState<ItemMovementRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Movement tab interactive filters
  const [movementDateFilter, setMovementDateFilter] = useState<string>("");
  const [movementTypeFilter, setMovementTypeFilter] = useState<"all" | "inbound" | "outbound" | "transfer">("all");
  const [movementSearch, setMovementSearch] = useState<string>("");
  const [isDailyTrailGrouped, setIsDailyTrailGrouped] = useState<boolean>(true);

  useEffect(() => {
    if (isOpen && groupedItem) {
      setLoading(true);
      setError(null);
      getItemAuditDetailAction(groupedItem.itemId)
        .then((res) => {
          if (res.ok && res.item) {
            setItemDetail(res.item);
            setMovements(res.movements || []);
          } else {
            setError(res.error || "Failed to load master item details");
          }
        })
        .catch((err) => {
          setError(err?.message || "Failed to fetch item data");
        })
        .finally(() => {
          setLoading(false);
        });
    } else {
      setItemDetail(null);
      setMovements([]);
      setActiveTab("specs");
      setMovementDateFilter("");
      setMovementTypeFilter("all");
      setMovementSearch("");
    }
  }, [isOpen, groupedItem]);

  if (!isOpen || !groupedItem) return null;

  const totalBoxes = groupedItem.boxesOnHand;
  const effectiveSpq = itemDetail?.spq ?? groupedItem.spq ?? 1;
  const totalUnits = groupedItem.totalQty ?? totalBoxes * effectiveSpq;
  const uom = (itemDetail?.uom || groupedItem.uom || "PCS").toUpperCase();
  const currency = itemDetail?.currency || "USD";

  // Financial & Pricing calculations
  const unitBuyingPrice = itemDetail?.buyingPrice ? Number(itemDetail.buyingPrice) : null;
  const unitSellingPrice = itemDetail?.sellingPrice ? Number(itemDetail.sellingPrice) : null;
  const boxBuyingPrice = unitBuyingPrice !== null ? unitBuyingPrice * effectiveSpq : null;
  const boxSellingPrice = unitSellingPrice !== null ? unitSellingPrice * effectiveSpq : null;
  const marginPercent =
    unitBuyingPrice !== null && unitSellingPrice !== null && unitBuyingPrice > 0
      ? (((unitSellingPrice - unitBuyingPrice) / unitBuyingPrice) * 100).toFixed(1)
      : null;
  const totalStockCostValuation = unitBuyingPrice !== null ? unitBuyingPrice * totalUnits : null;
  const totalStockSellingValuation = unitSellingPrice !== null ? unitSellingPrice * totalUnits : null;

  // Filtered movements logic
  const filteredMovements = movements.filter((txn) => {
    // 1. Date filter (format: YYYY-MM-DD, resolved in the facility zone so it
    //    agrees with the daily grouping key and the "Today" preset below).
    if (movementDateFilter) {
      const txnDateStr = formatDateKey(txn.createdAt);
      if (txnDateStr !== movementDateFilter) return false;
    }
    // 2. Type filter
    if (movementTypeFilter === "inbound") {
      if (txn.movementType !== "receive" && txn.movementType !== "putaway") return false;
    } else if (movementTypeFilter === "outbound") {
      if (txn.movementType !== "pick" && txn.movementType !== "dispatch") return false;
    } else if (movementTypeFilter === "transfer") {
      if (
        txn.movementType === "receive" ||
        txn.movementType === "putaway" ||
        txn.movementType === "pick" ||
        txn.movementType === "dispatch"
      ) {
        return false;
      }
    }
    // 3. Search filter
    if (movementSearch.trim()) {
      const term = movementSearch.toLowerCase().trim();
      const match =
        txn.transactionNumber?.toLowerCase().includes(term) ||
        txn.lotNumber?.toLowerCase().includes(term) ||
        txn.wrrNumber?.toLowerCase().includes(term) ||
        txn.pickListNumber?.toLowerCase().includes(term) ||
        txn.commercialInvoiceNo?.toLowerCase().includes(term) ||
        txn.arReferenceNo?.toLowerCase().includes(term) ||
        txn.fromLocationLabel?.toLowerCase().includes(term) ||
        txn.toLocationLabel?.toLowerCase().includes(term) ||
        txn.performedByUserName?.toLowerCase().includes(term);
      if (!match) return false;
    }
    return true;
  });
  const movementSuggestions = [...new Set(movements.flatMap((txn) => [
    txn.transactionNumber,
    txn.lotNumber,
    txn.wrrNumber,
    txn.pickListNumber,
    txn.commercialInvoiceNo,
    txn.arReferenceNo,
    txn.fromLocationLabel,
    txn.toLocationLabel,
    txn.performedByUserName,
  ]).filter((value): value is string => Boolean(value?.trim())))].slice(0, 40).map((value) => ({
    id: value,
    label: value,
    description: "Movement record",
  }));

  // Calculate filtered totals
  let filteredInPieces = 0;
  let filteredOutPieces = 0;
  for (const txn of filteredMovements) {
    if (txn.movementType === "receive" || txn.movementType === "putaway") {
      filteredInPieces += txn.qty;
    } else if (txn.movementType === "pick" || txn.movementType === "dispatch") {
      filteredOutPieces += txn.qty;
    }
  }
  const filteredInBoxes = piecesToBoxes(filteredInPieces, effectiveSpq);
  const filteredOutBoxes = piecesToBoxes(filteredOutPieces, effectiveSpq);
  const filteredNetBoxes = filteredInBoxes - filteredOutBoxes;
  const filteredInUnits = filteredInPieces;
  const filteredOutUnits = filteredOutPieces;
  const filteredNetUnits = filteredInPieces - filteredOutPieces;

  // Group by date for Daily History Trail
  const dailyGroups = (() => {
    const map = new Map<
      string,
      {
        date: string;
        dateObj: Date;
        inBoxes: number;
        outBoxes: number;
        txns: ItemMovementRow[];
      }
    >();
    for (const txn of filteredMovements) {
      const dateKey = formatDateKey(txn.createdAt); // YYYY-MM-DD, facility zone
      let group = map.get(dateKey);
      if (!group) {
        group = {
          date: dateKey,
          dateObj: new Date(txn.createdAt),
          inBoxes: 0,
          outBoxes: 0,
          txns: [],
        };
        map.set(dateKey, group);
      }
      if (txn.movementType === "receive" || txn.movementType === "putaway") {
        group.inBoxes += piecesToBoxes(txn.qty, effectiveSpq);
      } else if (txn.movementType === "pick" || txn.movementType === "dispatch") {
        group.outBoxes += piecesToBoxes(txn.qty, effectiveSpq);
      }
      group.txns.push(txn);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.dateObj.getTime() - a.dateObj.getTime(),
    );
  })();

  // "Today" in the facility zone — must be produced by the same formatter as the
  // movement grouping key and the date filter, or the preset matches nothing.
  const todayKey = formatDateKey(new Date());

  const activeLotColumns: ColumnDef<GroupedItem["lots"][number]>[] = [
    { accessorKey: "lotNumber", header: "Lot Number", cell: ({ getValue }) => <span className="font-mono font-bold text-brand-navy">{String(getValue())}</span> },
    { accessorKey: "lotStatus", header: "Status" },
    { id: "locations", header: "Locations", accessorFn: (lot) => lot.locationLabels?.join(", ") || "—" },
    { id: "availableBoxes", header: "Available Boxes", accessorFn: (lot) => piecesToBoxes(lot.availableQty, effectiveSpq).toLocaleString(undefined, { maximumFractionDigits: 2 }), meta: { align: "right", helpTerm: "Available Boxes", helpContent: getContextDefinition("inventory", "available-quantity")?.definition } },
    { id: "totalUnits", header: "Total Units", accessorFn: (lot) => `${lot.availableQty.toLocaleString()} ${uom}`, meta: { align: "right" } },
    { id: "manufactureDate", header: "Manufacture Date", accessorFn: (lot) => lot.manufactureDate ? formatCalendarDate(lot.manufactureDate) : "—" },
    { id: "expiryDate", header: "Expiry Date", accessorFn: (lot) => lot.expiryDate ? formatCalendarDate(lot.expiryDate) : "—" },
    { id: "qr", header: "QR Label", enableSorting: false, cell: ({ row }) => <LotQrViewer lotId={row.original.lotId} lotNumber={row.original.lotNumber} itemCode={groupedItem.itemCode} compact /> },
  ];
  const movementColumns: ColumnDef<ItemMovementRow>[] = [
    { id: "date", header: "Date / Time", accessorFn: (txn) => formatDateTime(txn.createdAt) },
    { id: "transaction", header: "Txn Number", accessorFn: (txn) => `${txn.transactionNumber} ${txn.lotNumber ?? ""}`, cell: ({ row }) => <div className="font-mono font-bold">{row.original.transactionNumber}{row.original.lotNumber && <span className="block text-[10px] font-normal text-text-grey">Lot: {row.original.lotNumber}</span>}</div> },
    { accessorKey: "movementType", header: "Movement Type", meta: { helpTerm: "Movement Type", helpContent: getContextDefinition("inventory", "movement-type")?.definition }, cell: ({ row }) => { const inbound = row.original.movementType === "receive" || row.original.movementType === "putaway"; const outbound = row.original.movementType === "pick" || row.original.movementType === "dispatch"; return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold uppercase ${inbound ? "bg-emerald-50 text-emerald-700" : outbound ? "bg-rose-50 text-rose-700" : "bg-blue-50 text-blue-700"}`}>{inbound ? <ArrowDownRight size={12} /> : outbound ? <ArrowUpRight size={12} /> : <RefreshCw size={11} />}{row.original.movementType}</span>; } },
    { id: "route", header: "From → To", accessorFn: (txn) => `${txn.fromLocationLabel ?? ""} ${txn.toLocationLabel ?? "Staging"}`, meta: { helpTerm: "From → To", helpContent: getContextDefinition("inventory", "movement-route")?.definition }, cell: ({ row }) => <span className="inline-flex items-center gap-1 font-mono">{row.original.fromLocationLabel || ""}<ArrowRight size={12} />{row.original.toLocationLabel || "Staging"}</span> },
    { id: "spq", header: "SPQ", accessorFn: () => effectiveSpq.toLocaleString(), meta: { align: "right", helpTerm: "SPQ", helpContent: getContextDefinition("inventory", "spq")?.definition } },
    { id: "boxes", header: "Boxes", accessorFn: (txn) => { const sign = txn.movementType === "receive" || txn.movementType === "putaway" ? "+" : txn.movementType === "pick" || txn.movementType === "dispatch" ? "−" : ""; return `${sign}${piecesToBoxes(txn.qty, effectiveSpq).toLocaleString()} bx`; }, meta: { align: "right", helpTerm: "Boxes", helpContent: "The movement quantity converted from individual units using this item's SPQ. A plus sign adds stock; a minus sign removes it." } },
    { id: "qty", header: "Total Qty", accessorFn: (txn) => { const sign = txn.movementType === "receive" || txn.movementType === "putaway" ? "+" : txn.movementType === "pick" || txn.movementType === "dispatch" ? "−" : ""; return `${sign}${txn.qty.toLocaleString()} ${uom}`; }, meta: { align: "right", helpTerm: "Total Qty", helpContent: getContextDefinition("inventory", "movement-quantity")?.definition } },
    { id: "reference", header: "Reference Doc", accessorFn: (txn) => txn.wrrNumber ? `WRR: ${txn.wrrNumber}${txn.commercialInvoiceNo ? ` (${txn.commercialInvoiceNo})` : ""}` : txn.pickListNumber ? `Pick: ${txn.pickListNumber}${txn.arReferenceNo ? ` (${txn.arReferenceNo})` : ""}` : txn.arReferenceNo || txn.commercialInvoiceNo || "—", meta: { helpTerm: "Reference Doc", helpContent: getContextDefinition("inventory", "movement-reference")?.definition } },
    { id: "user", header: "Person in Charge", accessorFn: (txn) => txn.performedByUserName || "System / Operator", meta: { helpTerm: "Person in Charge", helpContent: getContextDefinition("inventory", "movement-person")?.definition } },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-modal-title"
      className="fixed inset-0 z-50 flex min-w-0 items-center justify-center overflow-x-hidden bg-brand-navy/60 p-2 sm:p-5 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div className="flex h-[min(90dvh,900px)] w-full min-w-0 max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-surface-white shadow-2xl **:text-[11px]!">
        {/* ── Modal Header ── */}
        <div className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 bg-[#F8FAFF] px-3 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-navy text-surface-white shadow-xs">
              <Package size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="item-modal-title" className="font-mono text-lg font-bold text-brand-navy truncate">
                  {groupedItem.itemCode}
                </h2>
                <span
                  className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${
                    groupedItem.inventoryModel === "VMI"
                      ? "bg-blue-50 text-blue-800 border border-blue-200"
                      : groupedItem.inventoryModel === "TRADING"
                      ? "bg-slate-100 text-slate-900 border border-slate-300"
                      : "bg-amber-50 text-amber-800 border border-amber-200"
                  }`}
                >
                  {groupedItem.inventoryModel}
                </span>
                {groupedItem.isPerishable && (
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200 uppercase">
                    FEFO Perishable
                  </span>
                )}
                {itemDetail?.isActive === false && (
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    Inactive
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-sm font-medium text-slate-700 truncate" title={groupedItem.itemName}>
                {groupedItem.itemName}
              </p>
            </div>
          </div>

          <Tooltip content="Close item details">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-brand-navy transition-colors"
          >
            <X size={20} />
          </button>
          </Tooltip>
        </div>

        {/* ── Tab Navigation ── */}
        <div data-tab-navigation className="flex min-w-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain border-b border-slate-200 bg-surface-white px-2 sm:px-6">
          <button
            type="button"
            data-tab-active={activeTab === "specs" ? "true" : undefined}
            onClick={() => setActiveTab("specs")}
            className={`flex shrink-0 snap-start items-center gap-2 border-b-2 px-3 py-3 text-[10px] font-bold uppercase tracking-wide transition-colors sm:px-4 sm:text-xs sm:tracking-wider ${
              activeTab === "specs"
                ? "border-brand-navy text-brand-navy"
                : "border-transparent text-text-grey hover:text-slate-800"
            }`}
          >
            <Info size={14} /> Master Specifications
          </button>
          <button
            type="button"
            data-tab-active={activeTab === "stock" ? "true" : undefined}
            onClick={() => setActiveTab("stock")}
            className={`flex shrink-0 snap-start items-center gap-2 border-b-2 px-3 py-3 text-[10px] font-bold uppercase tracking-wide transition-colors sm:px-4 sm:text-xs sm:tracking-wider ${
              activeTab === "stock"
                ? "border-brand-navy text-brand-navy"
                : "border-transparent text-text-grey hover:text-slate-800"
            }`}
          >
            <Layers size={14} /> Live Stock & Lots ({groupedItem.lots.length})
          </button>
          <div className="flex shrink-0 snap-start items-center gap-0.5">
            <button
              type="button"
              data-tab-active={activeTab === "movements" ? "true" : undefined}
              onClick={() => setActiveTab("movements")}
              className={`flex shrink-0 snap-start items-center gap-2 border-b-2 px-3 py-3 text-[10px] font-bold uppercase tracking-wide transition-colors sm:px-4 sm:text-xs sm:tracking-wider ${
                activeTab === "movements"
                  ? "border-brand-navy text-brand-navy"
                  : "border-transparent text-text-grey hover:text-slate-800"
              }`}
            >
              <History size={14} /> Movement History & Audit ({movements.length})
            </button>
            <BusinessTermHelp
              compact
              term="Movement History & Audit"
              content={getContextDefinition("inventory", "audit-log")?.definition ?? "Read-only inventory movement history for this item."}
            />
          </div>
        </div>

        {/* ── Modal Body Content ── */}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-6 bg-[#FAFAFA]/60">
          {loading ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3 text-text-grey">
              <RefreshCw size={24} className="animate-spin text-brand-navy" />
              <p className="text-sm font-medium">Loading item master data and ledger transactions…</p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800 flex items-center gap-3">
              <AlertTriangle size={20} className="shrink-0 text-rose-600" />
              <div>
                <p className="font-bold text-sm">Error Loading Details</p>
                <p className="text-xs">{error}</p>
              </div>
            </div>
          ) : (
            <>
              {/* ── Tab 1: Master Specifications & Dimensions ── */}
              {activeTab === "specs" && (
                <div className="space-y-6">
                  {/* Identifiers Grid */}
                  <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-surface-white p-3 shadow-xs space-y-4 sm:p-5">
                    <h3 className="font-heading text-eyebrow uppercase text-brand-navy flex items-center gap-2">
                      <Barcode size={15} /> Master Identifiers & Hierarchy
                    </h3>
                    <div className="grid min-w-0 grid-cols-2 gap-3 text-xs sm:gap-4 md:grid-cols-4 *:min-w-0 [&_p]:wrap-break-word">
                      <div>
                        <span className="text-text-grey font-medium">Dyna-Serv Item Code</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">{itemDetail?.code || groupedItem.itemCode}</p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Master Barcode</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5 flex items-center gap-1">
                          <Barcode size={13} className="text-slate-400" />
                          {itemDetail?.barcode || "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Customer Item Code (PN)</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.customerItemCode || "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Supplier Item Code</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.supplierItemCode || "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">DSGC Item Number</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.dsgcItemNumber || "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Category</span>
                        <p className="font-medium text-slate-900 mt-0.5">{groupedItem.categoryName || "—"}</p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Subcategory</span>
                        <p className="font-medium text-slate-900 mt-0.5">{groupedItem.subcategoryName || "—"}</p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Organization / Vendor</span>
                        <p className="font-medium text-slate-900 mt-0.5 flex items-center gap-1 truncate">
                          <Building2 size={13} className="text-slate-400 shrink-0" />
                          <span className="truncate">{groupedItem.organizationName || groupedItem.customerName || "—"}</span>
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Packaging & Volumetric Dimensions */}
                  <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-surface-white p-3 shadow-xs space-y-4 sm:p-5">
                    <h3 className="font-heading text-eyebrow uppercase text-brand-navy flex items-center gap-2">
                      <Package size={15} /> Packaging, Dimensions & Weight
                    </h3>
                    <div className="grid min-w-0 grid-cols-2 gap-3 text-xs sm:gap-4 md:grid-cols-4 *:min-w-0 [&_p]:wrap-break-word">
                      <div>
                        <span className="text-text-grey font-medium">Enrolled Unit of Measure (UOM)</span>
                        <p className="font-mono font-bold text-brand-navy mt-0.5 uppercase">{uom}</p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">SPQ (Units per Box)</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {effectiveSpq.toLocaleString()} {uom}/box
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Box Dimensions (L × W × H)</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.lengthCm ? `${itemDetail.lengthCm} × ${itemDetail.widthCm} × ${itemDetail.heightCm} cm` : "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Gross Volume (CBM per Box)</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.volumeCbm ? `${Number(itemDetail.volumeCbm).toFixed(4)} CBM` : "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Boxes per Standard Pallet</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.boxesPerPallet ? `${itemDetail.boxesPerPallet} boxes` : "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Gross Weight per Box</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.weightKg ? `${itemDetail.weightKg} kg` : "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">SPQ Meterage (if Roll)</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.spqMeter ? `${itemDetail.spqMeter} m/roll` : "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Item Type</span>
                        <p className="font-medium text-slate-900 mt-0.5 capitalize">{itemDetail?.itemType || "Standard"}</p>
                      </div>
                    </div>
                  </div>

                  {/* Pricing, Valuation & Rate Structure */}
                  <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/30 p-5 shadow-xs space-y-4">
                    <div className="flex items-center justify-between border-b border-emerald-200/60 pb-3">
                      <h3 className="font-heading text-eyebrow uppercase text-emerald-950 flex items-center gap-2">
                        <Tag size={15} className="text-emerald-700" /> Reference Pricing & Inventory Valuation
                      </h3>
                      <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-100/80 px-2.5 py-0.5 rounded-full border border-emerald-200">
                        Currency: {currency}
                      </span>
                    </div>

                    {/* Pricing KPI Grid */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
                      {/* Buying Price (Unit) */}
                      <div className="rounded-xl border border-slate-200/80 bg-surface-white p-3.5 shadow-xs">
                        <span className="text-[11px] font-medium text-text-grey block">Buying Price (per {uom})</span>
                        <p className="font-mono text-lg font-bold text-slate-900 mt-1">
                          {unitBuyingPrice !== null ? `${currency} ${unitBuyingPrice.toFixed(4)}` : "—"}
                        </p>
                        {boxBuyingPrice !== null && (
                          <span className="text-[10px] font-mono text-text-grey block mt-0.5">
                            ≈ {currency} {boxBuyingPrice.toFixed(2)} / box
                          </span>
                        )}
                      </div>

                      {/* Selling Price (Unit) */}
                      <div className="rounded-xl border border-slate-200/80 bg-surface-white p-3.5 shadow-xs">
                        <span className="text-[11px] font-medium text-text-grey block">Selling Price (per {uom})</span>
                        <p className="font-mono text-lg font-bold text-brand-navy mt-1">
                          {unitSellingPrice !== null ? `${currency} ${unitSellingPrice.toFixed(4)}` : "—"}
                        </p>
                        {boxSellingPrice !== null && (
                          <span className="text-[10px] font-mono text-text-grey block mt-0.5">
                            ≈ {currency} {boxSellingPrice.toFixed(2)} / box
                          </span>
                        )}
                      </div>

                      {/* Gross Margin % */}
                      <div className="rounded-xl border border-slate-200/80 bg-surface-white p-3.5 shadow-xs">
                        <span className="text-[11px] font-medium text-text-grey block">Est. Margin / Markup</span>
                        <p className="font-mono text-lg font-bold text-emerald-700 mt-1">
                          {marginPercent !== null ? `+${marginPercent}%` : "—"}
                        </p>
                        <span className="text-[10px] text-text-grey block mt-0.5">
                          {marginPercent !== null ? "Ref spread" : "No pricing baseline"}
                        </span>
                      </div>

                      {/* Total On-Hand Stock Valuation */}
                      <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-3.5 shadow-xs">
                        <span className="text-[11px] font-bold text-emerald-900 block">Total Stock Valuation</span>
                        <p className="font-mono text-lg font-bold text-emerald-950 mt-1">
                          {totalStockCostValuation !== null
                            ? `${currency} ${totalStockCostValuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : totalStockSellingValuation !== null
                            ? `${currency} ${totalStockSellingValuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : "—"}
                        </p>
                        <span className="text-[10px] font-mono text-emerald-800 block mt-0.5">
                          {totalUnits.toLocaleString()} {uom} on hand
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Valuation & Inventory Rules */}
                  <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-5 shadow-xs space-y-4">
                    <h3 className="font-heading text-eyebrow uppercase text-brand-navy flex items-center gap-2">
                      <Tag size={15} /> Thresholds, Flow Classification & Metadata
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                      <div>
                        <span className="text-text-grey font-medium">Inventory Model / Flow</span>
                        <p className="font-mono font-bold text-brand-navy mt-0.5 uppercase">
                          {groupedItem.inventoryModel}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Minimum Safety Reorder Level</span>
                        <p className="font-mono font-bold text-slate-900 mt-0.5">
                          {itemDetail?.minReorderLevel ? `${itemDetail.minReorderLevel.toLocaleString()} ${uom}` : "0 (No threshold)"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Perishability / Expiry (FEFO)</span>
                        <p className="font-semibold text-slate-900 mt-0.5">
                          {groupedItem.isPerishable ? "Yes — Mandatory Expiry Date Required" : "No (Standard FIFO)"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">VMI Movement Category</span>
                        <p className="font-medium text-slate-900 mt-0.5 uppercase">
                          {itemDetail?.vmiMovementCategory || "Uncategorized"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Enrolled Since</span>
                        <p className="font-mono text-slate-700 mt-0.5">
                          {itemDetail?.createdAt ? formatDate(itemDetail.createdAt) : "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Last Modified</span>
                        <p className="font-mono text-slate-700 mt-0.5">
                          {itemDetail?.updatedAt ? formatDate(itemDetail.updatedAt) : "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-grey font-medium">Active Master Status</span>
                        <p className="font-semibold text-emerald-700 mt-0.5">
                          {itemDetail?.isActive !== false ? "Active for Operations" : "Inactive"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Tab 2: Live Stock & Lots Breakdown ── */}
              {activeTab === "stock" && (
                <div className="space-y-6">
                  {/* Stock Position KPI Cards */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="rounded-2xl border border-blue-200/80 bg-blue-50/60 p-3.5 shadow-xs">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-blue-900 block truncate">Current Net Balance</span>
                      <p className="font-mono text-xl font-bold text-brand-navy mt-1">
                        {totalUnits.toLocaleString()}{" "}
                        <span className="text-xs font-normal text-text-grey">{uom}</span>
                      </p>
                      <p className="font-mono text-xs text-slate-600 mt-0.5">
                        {totalBoxes.toLocaleString()} boxes (SPQ: {effectiveSpq})
                      </p>
                    </div>
                    <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 shadow-xs">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-900 block truncate">Stock Valuation</span>
                      <p className="font-mono text-xl font-bold text-emerald-900 mt-1 truncate" title={totalStockCostValuation ? `${currency} ${totalStockCostValuation.toFixed(2)}` : "—"}>
                        {totalStockCostValuation !== null
                          ? `${currency} ${totalStockCostValuation.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                          : totalStockSellingValuation !== null
                          ? `${currency} ${totalStockSellingValuation.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-3.5 shadow-xs">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block truncate">Occupied Space</span>
                      <p className="font-mono text-xl font-bold text-slate-900 mt-1">
                        {Number(groupedItem.cbmOccupied || 0).toFixed(3)}{" "}
                        <span className="text-xs font-normal text-text-grey">CBM</span>
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-3.5 shadow-xs">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block truncate">Active Lots</span>
                      <p className="font-mono text-xl font-bold text-brand-navy mt-1">
                        {groupedItem.lots.length}{" "}
                        <span className="text-xs font-normal text-text-grey">lots active</span>
                      </p>
                    </div>
                  </div>

                  {/* Active Lots Table */}
                  <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-5 shadow-xs space-y-4">
                    <h3 className="font-heading text-eyebrow uppercase text-brand-navy flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Layers size={15} /> Active Storage Lots & QR Codes
                      </span>
                      <span className="text-text-grey font-mono text-xs">{groupedItem.lots.length} lot records</span>
                    </h3>

                    <DataTable
                      columns={activeLotColumns}
                      data={groupedItem.lots}
                      title="Active storage lots"
                      enableGlobalSearch={false}
                      enablePagination={false}
                      stickyColumnIds={["lotNumber"]}
                      tableBreakpoint="md"
                      emptyMessage="No active stock lots currently on hand."
                    />
                  </div>
                </div>
              )}

              {/* ── Tab 3: Movement History & Person in Charge Audit Ledger ── */}
              {activeTab === "movements" && (
                <div className="space-y-5">
                  {/* Filter & Search Toolbar */}
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {/* Left: Date Filter & Presets */}
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 bg-surface-white px-3 py-1.5 rounded-xl border border-slate-200 text-xs shadow-xs">
                          <CalendarDays size={14} className="text-brand-navy shrink-0" />
                          <input
                            type="date"
                            value={movementDateFilter}
                            onChange={(e) => setMovementDateFilter(e.target.value)}
                            aria-label="Filter by specific date"
                            className="bg-transparent font-mono text-xs text-slate-800 focus:outline-hidden"
                          />
                          {movementDateFilter && (
                            <Tooltip content="Clear date filter">
                            <button
                              type="button"
                              onClick={() => setMovementDateFilter("")}
                              className="ml-1 text-[11px] font-bold text-slate-400 hover:text-slate-700"
                            >
                              ✕
                            </button>
                            </Tooltip>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setMovementDateFilter("")}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                              !movementDateFilter
                                ? "bg-brand-navy text-surface-white shadow-xs"
                                : "bg-surface-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            All Time
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMovementDateFilter(todayKey);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                              movementDateFilter === todayKey
                                ? "bg-brand-navy text-surface-white shadow-xs"
                                : "bg-surface-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            Today
                          </button>
                        </div>
                      </div>

                      {/* Right: View Mode Toggle & Search */}
                      <div className="flex flex-wrap items-center gap-2">
                        <AutosuggestSearchInput
                          value={movementSearch}
                          onSearch={setMovementSearch}
                          suggestions={movementSuggestions}
                          suggestionsLabel="Movement search suggestions"
                          emptySuggestionsText="No movement references match this search."
                          placeholder="Search lot, doc #, operator..."
                          inputClassName="h-11 w-64 rounded-xl border border-slate-200 bg-surface-white pl-10 pr-10 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                        />

                        <div className="flex rounded-xl border border-slate-200 bg-surface-white p-0.5 shadow-xs">
                          <button
                            type="button"
                            onClick={() => setIsDailyTrailGrouped(true)}
                            className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${
                              isDailyTrailGrouped
                                ? "bg-brand-navy text-surface-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Daily Trail
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsDailyTrailGrouped(false)}
                            className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${
                              !isDailyTrailGrouped
                                ? "bg-brand-navy text-surface-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Flat Log
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Movement Type Filter Tabs */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/60">
                      <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                        <Filter size={12} /> Movement Type:
                      </span>
                      {[
                        { id: "all", label: "All Movements" },
                        { id: "inbound", label: "Inbound / Received" },
                        { id: "outbound", label: "Outbound / Dispatched" },
                        { id: "transfer", label: "Internal Transfers" },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setMovementTypeFilter(tab.id as typeof movementTypeFilter)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                            movementTypeFilter === tab.id
                              ? "bg-brand-navy text-surface-white shadow-xs"
                              : "bg-surface-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Summary Metric Cards for Filtered Range */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-3.5 shadow-xs">
                      <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-emerald-900">
                        <span>Received (Inbound)</span>
                        <ArrowDownRight size={16} className="text-emerald-700" />
                      </div>
                      <p className="font-mono text-lg font-bold text-emerald-800 mt-1">
                        +{filteredInBoxes.toLocaleString()} <span className="text-xs font-normal">boxes</span>
                      </p>
                      <p className="font-mono text-xs text-emerald-700 mt-0.5">
                        +{filteredInUnits.toLocaleString()} {uom}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-rose-200/80 bg-rose-50/70 p-3.5 shadow-xs">
                      <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-rose-900">
                        <span>Dispatched (Outbound)</span>
                        <ArrowUpRight size={16} className="text-rose-700" />
                      </div>
                      <p className="font-mono text-lg font-bold text-rose-800 mt-1">
                        -{filteredOutBoxes.toLocaleString()} <span className="text-xs font-normal">boxes</span>
                      </p>
                      <p className="font-mono text-xs text-rose-700 mt-0.5">
                        -{filteredOutUnits.toLocaleString()} {uom}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-blue-200/80 bg-blue-50/70 p-3.5 shadow-xs">
                      <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-blue-900">
                        <span className="inline-flex items-center gap-1">
                          Net Range Delta
                          <BusinessTermHelp compact term="Net Range Delta" content={getContextDefinition("inventory", "net-range-delta")?.definition ?? "Net stock change under the current filters."} />
                        </span>
                        <TrendingUp size={16} className="text-brand-navy" />
                      </div>
                      <p className="font-mono text-lg font-bold text-brand-navy mt-1">
                        {filteredNetBoxes >= 0 ? `+${filteredNetBoxes.toLocaleString()}` : filteredNetBoxes.toLocaleString()} <span className="text-xs font-normal">boxes</span>
                      </p>
                      <p className="font-mono text-xs text-blue-800 mt-0.5">
                        {filteredNetUnits >= 0 ? `+${filteredNetUnits.toLocaleString()}` : filteredNetUnits.toLocaleString()} {uom}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-purple-200/80 bg-purple-50/70 p-3.5 shadow-xs">
                      <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-purple-900">
                        <span className="inline-flex items-center gap-1">
                          Pack SPQ Factor
                          <BusinessTermHelp compact term="Pack SPQ Factor" content={getContextDefinition("inventory", "pack-spq-factor")?.definition ?? "The enrolled number of individual units in one box."} />
                        </span>
                        <Package size={16} className="text-purple-700" />
                      </div>
                      <p className="font-mono text-lg font-bold text-purple-800 mt-1">
                        {effectiveSpq.toLocaleString()} <span className="text-xs font-normal">{uom}/box</span>
                      </p>
                      <p className="font-mono text-xs text-purple-700 mt-0.5">
                        Current On Hand: {totalBoxes.toLocaleString()} boxes
                      </p>
                    </div>
                  </div>

                  {/* Daily Trail Sections or Flat Table */}
                  {filteredMovements.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 bg-surface-white p-12 text-center text-text-grey italic shadow-xs">
                      No inventory movements match the selected date or filter criteria.
                    </div>
                  ) : isDailyTrailGrouped ? (
                    <div className="space-y-4">
                      {dailyGroups.map((group) => {
                        const dayNetBoxes = group.inBoxes - group.outBoxes;
                        const dayInUnits = group.inBoxes * effectiveSpq;
                        const dayOutUnits = group.outBoxes * effectiveSpq;
                        const dayNetUnits = dayNetBoxes * effectiveSpq;

                        return (
                          <div
                            key={group.date}
                            className="rounded-2xl border border-slate-200/90 bg-surface-white overflow-hidden shadow-xs"
                          >
                            {/* Day Header Banner */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#F8FAFF] px-4 py-2.5">
                              <div className="flex items-center gap-2">
                                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-navy text-surface-white">
                                  <CalendarDays size={14} />
                                </span>
                                <div>
                                  <span className="font-heading text-xs font-bold text-brand-navy">
                                    {formatDateLong(group.dateObj, { weekday: true })}
                                  </span>
                                  <span className="text-[11px] font-mono text-text-grey ml-2">
                                    ({group.txns.length} transactions)
                                  </span>
                                </div>
                              </div>

                              {/* Day KPI summary pill */}
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono font-bold">
                                {group.inBoxes > 0 && (
                                  <span className="rounded-md bg-emerald-100/70 text-emerald-800 px-2 py-0.5 border border-emerald-200">
                                    Recv: +{group.inBoxes} bx (+{dayInUnits.toLocaleString()} {uom})
                                  </span>
                                )}
                                {group.outBoxes > 0 && (
                                  <span className="rounded-md bg-rose-100/70 text-rose-800 px-2 py-0.5 border border-rose-200">
                                    Disp: -{group.outBoxes} bx (-{dayOutUnits.toLocaleString()} {uom})
                                  </span>
                                )}
                                <span className="rounded-md bg-blue-100/70 text-brand-navy px-2 py-0.5 border border-blue-200">
                                  Net: {dayNetBoxes >= 0 ? `+${dayNetBoxes}` : dayNetBoxes} bx ({dayNetUnits >= 0 ? `+${dayNetUnits.toLocaleString()}` : dayNetUnits.toLocaleString()} {uom})
                                </span>
                              </div>
                            </div>

                            {/* Day Ledger Table */}
                            <DataTable
                              columns={movementColumns}
                              data={group.txns}
                              title="Daily movement ledger"
                              subtitle="Read-only stock movement records for this item, including operation, route, reference document, and person in charge."
                              enableGlobalSearch={false}
                              enablePagination={false}
                              stickyColumnIds={["transaction"]}
                              tableBreakpoint="md"
                              emptyMessage="No movements are recorded for this day."
                            />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* Flat Table View */
                    <DataTable
                      columns={movementColumns}
                      data={filteredMovements}
                      title="Movement history"
                      subtitle="Read-only stock movement records for this item, including operation, route, reference document, and person in charge."
                      enableGlobalSearch={false}
                      enablePagination={false}
                      stickyColumnIds={["transaction"]}
                      tableBreakpoint="md"
                      emptyMessage="No movements match the selected filters."
                    />
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* ── Modal Footer ── */}
        <div className="flex min-w-0 items-center justify-between gap-3 border-t border-slate-200 bg-surface-white px-3 py-3.5 sm:px-6">
          <span className="min-w-0 break-all text-[10px] text-text-grey sm:text-xs">
            Item ID: <span className="font-mono">{groupedItem.itemId}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-brand-navy px-5 py-2 text-xs font-bold text-surface-white hover:bg-brand-navy/90 transition-all shadow-xs focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
