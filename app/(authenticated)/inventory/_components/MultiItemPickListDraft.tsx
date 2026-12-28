"use client";

import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { evaluateExpiry, type ExpiryPolicy, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { ExpiryAcknowledgementFields } from "@/components/inventory/ExpiryAcknowledgementFields";
import { BoxQuantityControl, capBoxesInput } from "./BoxQuantityControl";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { createPortal } from "react-dom";
import { AlertCircle, AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronRight, PackagePlus, Search, Trash2 } from "@/components/ui/icons";
import { FileImportDialog } from "@/components/ui/FileImportDialog";
import { parseDraDocumentAction } from "../_actions";
import type { DraParseResult, ParsedDraRow } from "@/lib/parsers/dra-parser";
import { isAutomaticIdentity, matchByCustomerItemCode, matchItemAgainstCatalog } from "@/lib/parsers/item-matcher";
import { ItemForm } from "../../master-data/items/_components/item-form";
import { boxesToPieces, piecesToBoxes } from "@/lib/inventory/quantities";
import { buildAllocationPlan, orderLotLocationRows, type AllocationPlan } from "@/lib/withdrawal/allocation";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type StockSource = {
  itemId: string;
  itemCode: string;
  itemName: string;
  description?: string | null;
  categoryName?: string | null;
  supplierItemCode?: string | null;
  dsgcItemNumber?: string | null;
  customerItemCode: string | null;
  wrrCustomerItemCode?: string | null;
  organizationId: string | null;
  organizationName: string | null;
  flowType: "vmi" | "trading" | "supplies";
  uom: string;
  volumeCbm?: string | number | null;
  spq: number;
  spqMeter?: string | number | null;
  manufactureDate?: string | null;
  balanceId: string;
  lotId: string;
  lotNumber: string;
  locationId: string;
  locationLabel: string;
  availableQty: number;
  receivedAt?: Date;
  palletSources?: Array<{ palletId: string; availableCartons: number }>;
  expiryDate?: string | null;
  expiryPolicy?: ExpiryPolicy;
  expiryPolicyVersion?: number;
  isPerishable?: boolean;
  priority?: number;
  locationPickSequence?: number | null;
};

type DraftLine = {
  id: string;
  itemId: string;
  boxes: string;
  sourceBalanceId: string;
  manualSplit: boolean;
  manualAllocations: Array<{ balanceId: string; boxes: string }>;
  customerItemCode: string;
  itemCode: string;
  importedSourceRow?: number;
  importedSourceCode?: string;
  importedSourceDescription?: string;
  importedRawQuantity?: number;
  importedQuantityUnit?: "boxes" | "units";
  unmappedItemCode?: string;
  unmappedDescription?: string;
  unmappedQuantity?: number;
  unmappedQuantityUnit?: "boxes" | "units";
};

function blankDraftLine(id: string): DraftLine {
  return {
    id,
    itemId: "",
    boxes: "",
    sourceBalanceId: "",
    manualSplit: true,
    manualAllocations: [],
    customerItemCode: "",
    itemCode: "",
  };
}

function PendingActionButton({
  children,
  pendingLabel,
  disabled = false,
  className,
}: {
  children: ReactNode;
  pendingLabel: string;
  disabled?: boolean;
  className: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={className}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

type FifoBoxAllocation = {
  source: StockSource;
  boxes: number;
  availableBoxes: number;
};

type CatalogItem = {
  itemId: string;
  organizationId?: string | null;
  flowType?: string;
  itemCode: string;
  itemName: string;
  description?: string | null;
  categoryName?: string | null;
  supplierItemCode?: string | null;
  dsgcItemNumber?: string | null;
  customerItemCode: string | null;
  uom: string;
  spq: number;
  volumeCbm?: string | number | null;
  isPerishable: boolean;
  sources: StockSource[];
};

function itemCodeFor(item: Pick<CatalogItem, "itemCode">, _flowType: string) {
  return item.itemCode;
}

function hasRequiredItemCode(item: Pick<CatalogItem, "itemCode" | "supplierItemCode" | "dsgcItemNumber">, flowType: string): boolean {
  void flowType;
  return Boolean(item.itemCode.trim());
}

function availableBoxesForSource(source: Pick<StockSource, "availableQty" | "spq">): number {
  return Math.max(0, Math.floor(piecesToBoxes(source.availableQty, source.spq)));
}

// Manufacture/expiry/received dates are calendar dates on the lot, so they are
// formatted without timezone conversion — see lib/user-settings/format.ts.
function formatStockDate(
  value: string | null | undefined,
  format: (v: string | null | undefined) => string,
): string | null {
  if (!value) return null;
  const dateOnly = value.slice(0, 10);
  return format(dateOnly) || dateOnly;
}

function receiptDetail(receivedAt: Date | undefined, formatDate: (value: Date) => string, dateKey: (value: Date) => string) {
  if (!receivedAt || !dateKey(receivedAt)) return "Receiving date unavailable";
  const days = Math.max(0, Math.round((Date.parse(dateKey(new Date())) - Date.parse(dateKey(receivedAt))) / 86400000));
  return `Received ${formatDate(receivedAt)} · ${days} ${days === 1 ? "day" : "days"} in stock`;
}

function stockAge(receivedAt: Date | undefined, dateKey: (value: Date) => string) {
  if (!receivedAt || !dateKey(receivedAt)) return null;
  const days = Math.max(0, Math.round((Date.parse(dateKey(new Date())) - Date.parse(dateKey(receivedAt))) / 86400000));
  return `${days} ${days === 1 ? "day" : "days"} in stock`;
}

function AllocationRankPlan({ plan, sources, allocations, requestedBoxes, disabled, onToggle, onChange }: {
  plan: AllocationPlan | null;
  sources: StockSource[];
  allocations: DraftLine["manualAllocations"];
  requestedBoxes: number | null;
  disabled: boolean;
  onToggle: (balanceId: string) => void;
  onChange: (balanceId: string, value: string) => void;
}) {
  const { formatCalendarDateMedium, formatDateMedium, formatDateKey } = useFormatSettings();
  if (!plan || plan.lots.length === 0) return null;
  const selected = new Map(allocations.map((entry) => [entry.balanceId, entry.boxes]));
  const allocated = allocations.reduce((sum, entry) => sum + (Number(entry.boxes) || 0), 0);
  const sourceByKey = new Map(sources.map((source) => [`${source.lotId}:${source.locationId}`, source]));
  const rankGroups = [...new Set(plan.lots.map((lot) => lot.rank))].map((rank) => {
    const lots = plan.lots.filter((lot) => lot.rank === rank);
    // Opening-balance imports can retain separate lot IDs for split locations
    // of one business lot number. Group only the presentation; each control
    // still targets its exact balance/lot/location IDs for server validation.
    const byNumber = new Map<string, { lotNumber: string; sources: StockSource[] }>();
    for (const lot of lots) {
      const key = lot.lotNumber.trim() || lot.lotId;
      const group = byNumber.get(key) ?? { lotNumber: lot.lotNumber, sources: [] };
      for (const location of lot.locations) {
        const source = sourceByKey.get(`${lot.lotId}:${location.locationId}`);
        if (source) group.sources.push(source);
      }
      byNumber.set(key, group);
    }
    return { rank, firstLot: lots[0], lots: [...byNumber.values()] };
  });

  return (
    <div aria-label={`${plan.strategy} lot and location plan`} className="max-h-96 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3">
      <p className="mb-3 font-body text-sm leading-5 text-slate-700">Select locations and enter boxes below. {requestedBoxes !== null && allocated >= requestedBoxes ? "To move boxes, reduce an existing allocation first." : `${Math.max(0, (requestedBoxes ?? 0) - allocated)} boxes still need a location.`}</p>
      <div className="grid gap-2">
        {rankGroups.map(({ rank, firstLot, lots }) => (
          <section key={rank} aria-label={`${plan.strategy} rank ${rank}`} className="rounded-lg bg-slate-50 p-3">
            <h4 className="font-heading text-base font-bold text-brand-navy">
              {plan.strategy} #{rank}
              {plan.strategy === "FIFO"
                ? ` · Received ${formatDateMedium(firstLot.receivedAt) || "date not recorded"}`
                : ` · Expires ${formatStockDate(firstLot.expiryDate?.toISOString() ?? null, formatCalendarDateMedium) ?? "date not recorded"}`}
            </h4>
            <div className="mt-2 grid gap-2">
              {lots.map((lot) => {
                const available = lot.sources.reduce((sum, source) => sum + availableBoxesForSource(source), 0);
                const lotAllocated = lot.sources.reduce((sum, source) => sum + (Number(selected.get(source.balanceId)) || 0), 0);
                return (
                  <div key={lot.lotNumber} role="group" aria-label={`Lot ${lot.lotNumber}`} className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="break-all font-semibold text-slate-800">Lot {lot.lotNumber}</span>
                      <span className="text-slate-600">{lotAllocated} allocated · {available} available</span>
                    </div>
                    <div className="mt-1 divide-y divide-slate-100">
                      {lot.sources.map((source) => {
                        const isSelected = selected.has(source.balanceId);
                        const boxes = selected.get(source.balanceId) ?? "";
                        const availableBoxes = availableBoxesForSource(source);
                        const maximum = Math.min(availableBoxes, Math.max(0, (requestedBoxes ?? 0) - allocated + (Number(boxes) || 0)));
                        return (
                          <div key={source.balanceId} className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2">
                            <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm text-slate-800">
                              <input type="checkbox" aria-label={`Select location ${source.locationLabel} from lot ${source.lotNumber}`} checked={isSelected} onChange={() => onToggle(source.balanceId)} disabled={disabled || requestedBoxes === null} className="h-4 w-4 accent-brand-navy" />
                              <span><span className="block font-semibold">{source.locationLabel}</span><span className="block text-slate-700">{availableBoxes} boxes available · {receiptDetail(source.receivedAt, formatDateMedium, formatDateKey)}</span>
                                {source.palletSources?.map((pallet) => <span key={pallet.palletId} className="block text-slate-700">{pallet.palletId} · {pallet.availableCartons} cartons available</span>)}
                              </span>
                            </label>
                            {isSelected && <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                              <input aria-label={`Boxes from ${source.locationLabel}`} type="number" min="0" max={maximum} step="1" value={boxes} onChange={(event) => onChange(source.balanceId, event.target.value)} disabled={disabled} className="h-11 w-24 rounded-lg border border-brand-navy/30 bg-white px-2 text-right font-mono text-base font-semibold text-slate-900 outline-hidden focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10" />
                              boxes
                            </label>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function PickListItemSearch({
  catalog,
  flowType,
  selectedItemId,
  importedItemCode,
  importedRowMessage,
  canEnroll,
  onEnroll,
  onSelectItem,
  disabled = false,
}: {
  catalog: CatalogItem[];
  flowType: string;
  selectedItemId: string;
  importedItemCode?: string;
  importedRowMessage?: string;
  canEnroll?: boolean;
  onEnroll?: () => void;
  onSelectItem: (itemId: string) => void;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const listboxId = useId();
  const selectedItem = catalog.find((item) => item.itemId === selectedItemId);

  useEffect(() => {
    if (selectedItem) setInputValue(itemCodeFor(selectedItem, flowType));
    else if (importedItemCode) setInputValue(importedItemCode);
    setActiveIndex(-1);
  }, [flowType, importedItemCode, selectedItem]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // The desktop line list scrolls horizontally. Render the menu at document
  // level so that the table's overflow container cannot clip the choices.
  useEffect(() => {
    if (!isOpen) {
      setMenuPosition(null);
      return;
    }

    function syncMenuPosition() {
      const bounds = dropdownRef.current?.getBoundingClientRect();
      if (!bounds) return;
      setMenuPosition({
        top: bounds.bottom + 4,
        left: bounds.left,
        width: bounds.width,
      });
    }

    syncMenuPosition();
    window.addEventListener("resize", syncMenuPosition);
    window.addEventListener("scroll", syncMenuPosition, true);
    return () => {
      window.removeEventListener("resize", syncMenuPosition);
      window.removeEventListener("scroll", syncMenuPosition, true);
    };
  }, [isOpen]);

  const query = inputValue.trim().toLowerCase();
  const filteredItems = catalog.filter((item) => {
    if (!query) return true;
    return [
      itemCodeFor(item, flowType),
      item.itemCode,
      item.itemName,
      item.categoryName,
      item.customerItemCode,
      item.supplierItemCode,
      item.dsgcItemNumber,
    ].some((value) => value?.toLowerCase().includes(query));
  });

  function selectItem(item: CatalogItem) {
    onSelectItem(item.itemId);
    setInputValue(itemCodeFor(item, flowType));
    setIsOpen(false);
    setActiveIndex(-1);
  }

  return (
    <div className="relative" ref={dropdownRef}>
      <div className="relative flex items-center">
        <Search className="absolute left-3 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          value={inputValue}
          role="combobox"
          aria-label="Search item code"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-activedescendant={isOpen && activeIndex >= 0 && filteredItems[activeIndex] ? `${listboxId}-option-${filteredItems[activeIndex].itemId}` : undefined}
          onFocus={() => {
            if (!disabled) {
              setIsOpen(true);
              setActiveIndex(-1);
            }
          }}
          onBlur={() => setIsOpen(false)}
          onChange={(event) => {
            const value = event.target.value;
            setInputValue(value);
            setActiveIndex(-1);
            if (selectedItem && value !== selectedItem.itemCode) onSelectItem("");
            if (!isOpen && !disabled) setIsOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && filteredItems.length > 0) {
              event.preventDefault();
              setIsOpen(true);
              setActiveIndex((current) => current < 0 ? 0 : (current + 1) % filteredItems.length);
            } else if (event.key === "ArrowUp" && filteredItems.length > 0) {
              event.preventDefault();
              setIsOpen(true);
              setActiveIndex((current) => current < 0 ? filteredItems.length - 1 : (current - 1 + filteredItems.length) % filteredItems.length);
            } else if (event.key === "Enter" && isOpen && filteredItems.length > 0) {
              event.preventDefault();
              selectItem(filteredItems[activeIndex >= 0 ? activeIndex : 0]);
            } else if (event.key === "Escape" && isOpen) {
              event.preventDefault();
              setIsOpen(false);
              setActiveIndex(-1);
            }
          }}
          placeholder={disabled ? "Complete organization and recipient first" : "Search by code, description, or category…"}
          className={`h-11 w-full rounded-xl border pl-9 pr-9 font-body text-base text-slate-900 outline-hidden transition-colors focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10 ${
            disabled ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400" : "border-slate-200 bg-white"
          }`}
        />
        <button
          type="button"
          aria-label="Show item suggestions"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          disabled={disabled}
          onClick={() => setIsOpen((open) => !open)}
          className="absolute right-0 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 focus-visible:outline-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed"
        >
          <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>

      {!selectedItem && importedRowMessage && !disabled && <div className="mt-2 grid min-w-0 gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div role="status" className="min-w-0">
          <p className="font-label text-sm font-bold text-amber-950">{importedRowMessage ?? "This DRA row needs an item match."}</p>
          <p className="mt-1 text-sm leading-5 text-amber-900">Select an enrolled item or add this material to Master Data.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => {
            setIsOpen(true);
            inputRef.current?.focus();
            inputRef.current?.select();
          }} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-brand-navy hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Select Existing Item</button>
          {canEnroll && <button type="button" onClick={onEnroll} className="min-h-11 rounded-lg bg-brand-navy px-3 text-sm font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Add to Master Data</button>}
        </div>
      </div>}

      {isOpen && !disabled && menuPosition && typeof document !== "undefined" && createPortal(
        <div
          ref={menuRef}
          className="fixed z-100 max-h-80 min-w-0 max-w-[min(28rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          style={menuPosition}
        >
          <div className="border-b border-slate-100 bg-[#F0F4FF] px-3 py-2">
            <p className="truncate font-label text-xs font-semibold uppercase tracking-wider text-slate-600">
              Available Item Recommendations ({filteredItems.length})
            </p>
          </div>
          <div id={listboxId} role="listbox" className="max-h-64 overflow-y-auto divide-y divide-slate-100 p-1">
            {filteredItems.length > 0 ? filteredItems.map((item) => {
              const formattedCode = item.itemCode;
              const flowCode = itemCodeFor(item, flowType);
              const isSelected = item.itemId === selectedItemId;
              const codeIsProvisional = !hasRequiredItemCode(item, flowType);
              const availableBoxes = item.sources.reduce(
                (sum, source) => sum + availableBoxesForSource(source),
                0,
              );
              return (
                <div
                  id={`${listboxId}-option-${item.itemId}`}
                  key={item.itemId}
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(filteredItems.findIndex((candidate) => candidate.itemId === item.itemId))}
                  onClick={() => selectItem(item)}
                  className={`flex min-h-11 w-full cursor-pointer items-start justify-between gap-3 rounded-lg p-2.5 text-left transition-colors focus:outline-hidden ${activeIndex === filteredItems.indexOf(item) ? "ring-2 ring-inset ring-brand-navy" : ""} ${isSelected ? "bg-brand-navy/10 text-brand-navy" : codeIsProvisional ? "bg-amber-50/50 text-slate-900 hover:bg-amber-50" : "text-slate-900 hover:bg-slate-50"}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-mono text-sm font-bold text-brand-navy">{formattedCode}</span>
                      {flowCode !== item.itemCode && <span className="truncate font-mono text-xs text-slate-700">(Flow code: {flowCode})</span>}
                      {item.customerItemCode && <span className="truncate font-mono text-xs text-slate-700">(Customer PN: {item.customerItemCode})</span>}
                      <span className={`shrink-0 rounded px-2 py-1 font-label text-xs font-bold ${codeIsProvisional ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900"}`}>{codeIsProvisional ? "Needs item code" : "Available"}</span>
                    </div>
                    <p className="mt-1 truncate font-body text-sm text-slate-800">{item.itemName}{item.categoryName && ` · ${item.categoryName}`}</p>
                    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-slate-700">
                      <span>SPQ: {item.spq}</span>
                      <span aria-hidden="true">•</span>
                      <span>UOM: {item.uom}</span>
                      <span aria-hidden="true">•</span>
                      <span>CBM: {item.volumeCbm ?? "—"}</span>
                      <span aria-hidden="true">•</span>
                      <span>{availableBoxes} boxes available</span>
                    </div>
                  </div>
                  {isSelected && <Check className="mt-1 h-4 w-4 shrink-0 text-brand-navy" aria-hidden="true" />}
                </div>
              );
            }) : (
              <div className="p-4 text-center">
                <AlertCircle className="mx-auto h-7 w-7 text-rose-400" aria-hidden="true" />
                <p className="mt-2 font-body text-sm font-semibold text-slate-800">No available item found</p>
                <p className="mt-1 font-body text-sm text-slate-700">Try another item code, description, or customer code.</p>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

function sourceAsBoxPlanRow(source: StockSource) {
  return {
    lotId: source.lotId,
    locationId: source.locationId,
    lotStatus: "available",
    qtyRemaining: availableBoxesForSource(source),
    qtyCommitted: 0,
    receivedAt: source.receivedAt ?? new Date(0),
    expiryDate: source.expiryDate ? new Date(`${source.expiryDate}T00:00:00.000Z`) : null,
    expiryPolicy: source.expiryPolicy,
    lotNumber: source.lotNumber,
    locationLabel: source.locationLabel,
    locationPickSequence: source.locationPickSequence,
  };
}

function orderedSourcesForItem(sources: StockSource[], isPerishable: boolean): StockSource[] {
  const byKey = new Map(sources.map((source) => [`${source.lotId}:${source.locationId}`, source]));
  return orderLotLocationRows(sources.map(sourceAsBoxPlanRow), isPerishable)
    .map((row) => byKey.get(`${row.lotId}:${row.locationId}`))
    .filter((source): source is StockSource => Boolean(source));
}

function buildBoxAllocationPlan(
  sources: StockSource[],
  requestedBoxes: number,
  isPerishable: boolean,
): { plan: AllocationPlan; allocations: FifoBoxAllocation[] } {
  const plan = buildAllocationPlan(
    sources.map(sourceAsBoxPlanRow),
    requestedBoxes,
    isPerishable,
  );
  const byKey = new Map(sources.map((source) => [`${source.lotId}:${source.locationId}`, source]));
  const allocations = plan.lines.flatMap((line) => {
    const source = byKey.get(`${line.lotId}:${line.locationId}`);
    if (!source || line.qtyAllocated <= 0) return [];
    const availableBoxes = availableBoxesForSource(source);
    return [{ source, boxes: line.qtyAllocated, availableBoxes }];
  });
  return { plan, allocations };
}

function allocateDefaultFifoLocation(
  sources: StockSource[],
  requestedBoxes: number,
  isPerishable: boolean,
): DraftLine["manualAllocations"] {
  const { allocations } = buildBoxAllocationPlan(sources, requestedBoxes, isPerishable);
  return allocations.map(({ source, boxes }) => ({ balanceId: source.balanceId, boxes: String(boxes) }));
}

function allocationsMatchFifoPlan(
  selected: FifoBoxAllocation[],
  fifoPlan: FifoBoxAllocation[],
): boolean {
  // FIFO/FEFO orders receipt lots. Locations are interchangeable within one
  // lot/batch, so a split across two locations in that same batch is not an
  // alternate-lot override.
  const selectedByLot = new Map<string, number>();
  const fifoByLot = new Map<string, number>();
  for (const { source, boxes } of selected) selectedByLot.set(source.lotId, (selectedByLot.get(source.lotId) ?? 0) + boxes);
  for (const { source, boxes } of fifoPlan) fifoByLot.set(source.lotId, (fifoByLot.get(source.lotId) ?? 0) + boxes);
  const lotIds = new Set([...selectedByLot.keys(), ...fifoByLot.keys()]);
  return [...lotIds].every((lotId) => (selectedByLot.get(lotId) ?? 0) === (fifoByLot.get(lotId) ?? 0));
}

function rebalanceManualAllocations(
  sources: StockSource[],
  existing: DraftLine["manualAllocations"],
  requestedBoxes: number,
  isPerishable: boolean,
): DraftLine["manualAllocations"] {
  if (existing.length === 0) return allocateDefaultFifoLocation(sources, requestedBoxes, isPerishable);

  let remaining = requestedBoxes;
  const existingByBalanceId = new Map(existing.map((allocation) => [allocation.balanceId, allocation]));
  const sortedSources = orderedSourcesForItem(sources, isPerishable);
  const allocations: DraftLine["manualAllocations"] = [];

  // Preserve the operator's selected locations first, while filling each one
  // up to its on-hand quantity and the requested line quantity.
  for (const source of sortedSources) {
    const current = existingByBalanceId.get(source.balanceId);
    if (!current) continue;
    const availableBoxes = availableBoxesForSource(source);
    const parsedBoxes = Number(current.boxes);
    const boxes = Number.isInteger(parsedBoxes)
      ? Math.min(Math.max(0, parsedBoxes), availableBoxes, Math.max(0, remaining))
      : 0;
    allocations.push({ balanceId: source.balanceId, boxes: String(boxes) });
    remaining -= boxes;
  }

  // If demand grew, first use spare capacity in already-selected locations,
  // then add further locations, all in authoritative FIFO/FEFO order.
  for (const source of sortedSources) {
    if (remaining <= 0) break;
    const existingIndex = allocations.findIndex((allocation) => allocation.balanceId === source.balanceId);
    const currentBoxes = existingIndex >= 0 ? Number(allocations[existingIndex].boxes) : 0;
    const current = Number.isInteger(currentBoxes) ? currentBoxes : 0;
    const boxes = Math.min(Math.max(0, availableBoxesForSource(source) - current), remaining);
    if (boxes <= 0) continue;
    if (existingIndex >= 0) {
      allocations[existingIndex] = { balanceId: source.balanceId, boxes: String(current + boxes) };
    } else {
      allocations.push({ balanceId: source.balanceId, boxes: String(boxes) });
    }
    remaining -= boxes;
  }

  return allocations;
}

export function MultiItemPickListDraft({
  stock,
  customers,
  endCustomers,
  canEnrollItems = false,
  createAction,
  overrideAction,
}: {
  stock: StockSource[];
  customers: Array<{ id: string; code: string; name: string; relationship: string }>;
  endCustomers: Array<{ id: string; code: string; name: string }>;
  canEnrollItems?: boolean;
  createAction: (formData: FormData) => Promise<{ error: string } | { redirectTo: string }>;
  overrideAction: (formData: FormData) => void;
}) {
  const { formatCalendarDateMedium, formatDateMedium, formatDateKey } = useFormatSettings();
  const organizations = useMemo(() => {
    const unique = new Map<string, string>();
    stock.forEach((row) => {
      if (row.organizationId) unique.set(row.organizationId, row.organizationName ?? row.organizationId);
    });
    return [...unique].map(([id, name]) => ({ id, name, code: customers.find((party) => party.id === id)?.code })).sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, stock]);

  const [organizationId, setOrganizationId] = useState("");
  const [customerPartyId, setCustomerPartyId] = useState("");
  const [endCustomerPartyId, setEndCustomerPartyId] = useState("");
  const [flowType, setFlowType] = useState<"" | "vmi" | "trading" | "supplies">("");
  // Keep one starter row visible from the beginning. It remains disabled until
  // the organization, model, and required recipient are selected; additional
  // rows are added only after the first row becomes available for entry.
  const [lines, setLines] = useState<DraftLine[]>(() => [blankDraftLine("draft-line-1")]);
  const [openAllocationLineIds, setOpenAllocationLineIds] = useState<Set<string>>(() => new Set());
  const [activeId, setActiveId] = useState("draft-line-1");
  const [enrolledItems, setEnrolledItems] = useState<CatalogItem[]>([]);
  const [enrollment, setEnrollment] = useState<{ lineId: string; options: NonNullable<Awaited<ReturnType<typeof import("../../master-data/items/_actions").loadDraEnrollmentOptions>>> } | null>(null);
  const [enrollmentLoading, setEnrollmentLoading] = useState(false);
  const [enrollmentMessage, setEnrollmentMessage] = useState("");
  const [generationError, setGenerationError] = useState("");
  const [overrideKey] = useState(() => crypto.randomUUID());
  const editorRef = useRef<HTMLHeadingElement>(null);
  const lineRefs = useRef(new Map<string, HTMLFieldSetElement>());
  const [draImporting, setDraImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<{ type: "success" | "warning" | "error"; message: string; details?: string[] } | null>(null);
  const [showAllUnmappedLines, setShowAllUnmappedLines] = useState(false);
  const visibleCustomers = useMemo(() => customers.filter((customer) =>
    flowType === "vmi"
      ? customer.relationship === "vmi_customer"
      : flowType === "trading"
        ? customer.relationship === "trading_customer"
        : false,
  ), [customers, flowType]);

  const canEditLines = Boolean(
    organizationId &&
    flowType &&
    (flowType === "vmi" ? endCustomerPartyId : flowType === "trading" ? customerPartyId : true),
  );

  const catalog = useMemo(() => {
    const grouped = new Map<string, StockSource[]>();
    stock
      .filter((row) => row.organizationId === organizationId && row.flowType === flowType)
      .forEach((row) => grouped.set(row.itemId, [...(grouped.get(row.itemId) ?? []), row]));
    const availableItems = [...grouped.values()].map((sources): CatalogItem => ({
      itemId: sources[0].itemId,
      organizationId: sources[0].organizationId,
      flowType: sources[0].flowType,
      itemCode: sources[0].itemCode,
      itemName: sources[0].itemName,
      description: sources[0].description,
      categoryName: sources[0].categoryName,
      supplierItemCode: sources[0].supplierItemCode,
      dsgcItemNumber: sources[0].dsgcItemNumber,
      customerItemCode: sources[0].customerItemCode,
      uom: sources[0].uom,
      spq: sources[0].spq,
      volumeCbm: sources[0].volumeCbm,
      isPerishable: sources[0].isPerishable ?? false,
      sources: orderedSourcesForItem(sources, sources[0].isPerishable ?? false),
    }));
    const addedItems = enrolledItems.filter((item) => item.organizationId === organizationId && item.flowType === flowType);
    return [...availableItems, ...addedItems.filter((item) => !availableItems.some((candidate) => candidate.itemId === item.itemId))];
  }, [enrolledItems, flowType, organizationId, stock]);

  const lineDetails = lines.map((line) => {
    const item = catalog.find((candidate) => candidate.itemId === line.itemId);
    const itemHasRequiredCode = Boolean(item && hasRequiredItemCode(item, flowType));
    const effectiveSpq = item?.spq ?? 0;
    const requestedBoxes = item && Number.isInteger(Number(line.boxes)) && Number(line.boxes) > 0
      ? Number(line.boxes)
      : null;
    const requestedUnits = requestedBoxes !== null ? boxesToPieces(requestedBoxes, effectiveSpq) : null;
    const totalAvailableBoxes = item?.sources.reduce(
      (sum, source) => sum + availableBoxesForSource(source),
      0,
    ) ?? 0;
    const selectedSource = item?.sources.find((source) => source.balanceId === line.sourceBalanceId) ?? null;
    const selectedAvailableBoxes = selectedSource && !line.manualSplit ? availableBoxesForSource(selectedSource) : totalAvailableBoxes;
    const manualAllocations = line.manualSplit && item
      ? line.manualAllocations.flatMap(({ balanceId, boxes }) => {
          const source = item.sources.find((candidate) => candidate.balanceId === balanceId);
          const parsedBoxes = Number(boxes);
          if (!source || !Number.isInteger(parsedBoxes) || parsedBoxes <= 0) return [];
          const availableBoxes = availableBoxesForSource(source);
          return [{
            source,
            boxes: Math.min(parsedBoxes, availableBoxes),
            availableBoxes,
          }];
        })
      : null;
    const standardPlanResult = item
      ? buildBoxAllocationPlan(item.sources, requestedBoxes ?? 0, item.isPerishable)
      : null;
    const fifoPlan = standardPlanResult?.allocations ?? [];
    const selectedPlanResult = item && selectedSource && requestedBoxes
      ? buildBoxAllocationPlan([selectedSource], requestedBoxes, item.isPerishable)
      : null;
    const fifoAllocations = manualAllocations
      ?? selectedPlanResult?.allocations
      ?? (requestedBoxes !== null ? fifoPlan : []);
    const allocatedBoxes = fifoAllocations.reduce((sum, allocation) => sum + allocation.boxes, 0);
    const palletTraceabilityShortageBoxes = fifoAllocations.reduce((sum, { source, boxes }) => {
      const traceableCartons = source.palletSources?.reduce(
        (cartons, pallet) => cartons + Math.max(0, Number(pallet.availableCartons) || 0),
        0,
      ) ?? 0;
      return sum + Math.max(0, boxes - traceableCartons);
    }, 0);
    const stockShortageBoxes = requestedBoxes === null ? 0 : Math.max(0, requestedBoxes - totalAvailableBoxes);
    const allocationShortageBoxes = requestedBoxes === null ? 0 : Math.max(0, requestedBoxes - allocatedBoxes);
    const hasWholeCartonQuantity = requestedBoxes !== null;
    const hasEnoughStock = requestedBoxes !== null && allocatedBoxes === requestedBoxes;
    const requiresOverride = hasEnoughStock && (line.manualSplit
      ? !allocationsMatchFifoPlan(fifoAllocations, fifoPlan)
      : Boolean(selectedSource && !allocationsMatchFifoPlan(fifoAllocations, fifoPlan)));
    return {
      line,
      item,
      effectiveSpq,
      requestedUnits,
      requestedBoxes,
      fifoAllocations,
      recommendedAllocations: fifoPlan,
      allocationPlan: standardPlanResult?.plan ?? null,
      allocatedBoxes,
      palletTraceabilityShortageBoxes,
      stockShortageBoxes,
      allocationShortageBoxes,
      totalAvailableBoxes,
      selectedAvailableBoxes,
      selectedSource,
      manualAllocations,
      requiresOverride,
      itemHasRequiredCode,
      hasWholeCartonQuantity,
      hasEnoughStock,
    };
  });

  const maxBoxesForLine = (lineId: string) => {
    const detail = lineDetails.find(({ line }) => line.id === lineId);
    if (!detail?.item) return 0;
    const otherLineDemand = lineDetails
      .filter(({ line }) => line.id !== lineId && line.itemId === detail.item?.itemId)
      .reduce((sum, other) => sum + (other.requestedBoxes ?? 0), 0);
    return Math.max(0, detail.totalAvailableBoxes - otherLineDemand);
  };

  const handleBoxesChange = (lineId: string, val: string) => {
    const detail = lineDetails.find(({ line }) => line.id === lineId);
    const maximum = maxBoxesForLine(lineId);
    const nextValue = capBoxesInput(val, maximum);
    const nextRequestedBoxes = nextValue === "" ? Number.NaN : Number(nextValue);
    let manualAllocationsPatch: DraftLine["manualAllocations"] | undefined;
    if (detail?.line.manualSplit && detail.item && Number.isInteger(nextRequestedBoxes) && nextRequestedBoxes > 0) {
      const previousRequestedBoxes = Number(detail.line.boxes);
      const previousPlan = Number.isInteger(previousRequestedBoxes) && previousRequestedBoxes > 0
        ? buildBoxAllocationPlan(detail.item.sources, previousRequestedBoxes, detail.item.isPerishable).allocations
        : [];
      const isStillFollowingDefaultPlan = detail.line.manualAllocations.length === 0
        || allocationsMatchFifoPlan(detail.fifoAllocations, previousPlan);
      manualAllocationsPatch = isStillFollowingDefaultPlan
        ? allocateDefaultFifoLocation(detail.item.sources, nextRequestedBoxes, detail.item.isPerishable)
        : rebalanceManualAllocations(detail.item.sources, detail.line.manualAllocations, nextRequestedBoxes, detail.item.isPerishable);
    } else if (nextValue === "" && detail?.line.manualSplit) {
      manualAllocationsPatch = [];
    }
    updateLine(lineId, {
      boxes: nextValue,
      ...(manualAllocationsPatch ? { manualAllocations: manualAllocationsPatch } : {}),
    });
  };

  const handleSourceChange = (lineId: string, sourceBalanceId: string) => {
    const detail = lineDetails.find(({ line }) => line.id === lineId);
    const nextSource = detail?.item?.sources.find((source) => source.balanceId === sourceBalanceId);
    updateLine(lineId, {
      sourceBalanceId,
      manualSplit: false,
      manualAllocations: [],
      itemCode: nextSource?.wrrCustomerItemCode?.trim() ?? "",
    });
  };

  const handleManualSplitToggle = (lineId: string) => {
    const detail = lineDetails.find(({ line }) => line.id === lineId);
    if (!detail) return;

    setOpenAllocationLineIds((current) => new Set(current).add(lineId));

    if (detail.line.manualSplit) {
      const fixedSource = detail.item?.sources[0] ?? null;
      updateLine(lineId, {
        manualSplit: false,
        manualAllocations: [],
        sourceBalanceId: fixedSource?.balanceId ?? "",
        itemCode: fixedSource?.wrrCustomerItemCode?.trim() ?? "",
      });
      return;
    }

    updateLine(lineId, {
      manualSplit: true,
      sourceBalanceId: "",
      manualAllocations: detail.item
        ? allocateDefaultFifoLocation(detail.item.sources, detail.requestedBoxes ?? 0, detail.item.isPerishable)
        : [],
    });
  };

  const handleManualLocationToggle = (lineId: string, balanceId: string) => {
    const detail = lineDetails.find(({ line }) => line.id === lineId);
    const currentAllocations = detail?.line.manualAllocations ?? [];
    const isSelected = currentAllocations.some((allocation) => allocation.balanceId === balanceId);
    updateLine(lineId, {
      manualAllocations: isSelected
        ? currentAllocations.filter((allocation) => allocation.balanceId !== balanceId)
        : [...currentAllocations, {
          balanceId,
          boxes: String(Math.min(
            availableBoxesForSource(detail?.item?.sources.find((source) => source.balanceId === balanceId) ?? { availableQty: 0, spq: 1 }),
            Math.max(0, (detail?.requestedBoxes ?? 0) - currentAllocations.reduce((sum, entry) => sum + (Number(entry.boxes) || 0), 0)),
          )),
        }],
    });
  };

  const handleManualAllocationChange = (lineId: string, balanceId: string, value: string) => {
    const detail = lineDetails.find(({ line }) => line.id === lineId);
    const source = detail?.item?.sources.find((candidate) => candidate.balanceId === balanceId);
    const parsed = Number(value);
    const otherAllocatedBoxes = (detail?.line.manualAllocations ?? [])
      .filter((allocation) => allocation.balanceId !== balanceId)
      .reduce((sum, allocation) => sum + (Number.isInteger(Number(allocation.boxes)) ? Number(allocation.boxes) : 0), 0);
    const remainingLineBoxes = Math.max(0, (detail?.requestedBoxes ?? Number.MAX_SAFE_INTEGER) - otherAllocatedBoxes);
    const nextValue = value === ""
      ? ""
      : Number.isFinite(parsed)
        ? String(Math.min(Math.max(0, Math.floor(parsed)), source ? availableBoxesForSource(source) : 0, remainingLineBoxes))
        : "";
    const currentAllocations = detail?.line.manualAllocations ?? [];
    updateLine(lineId, {
      manualAllocations: currentAllocations.some((allocation) => allocation.balanceId === balanceId)
        ? currentAllocations.map((allocation) => allocation.balanceId === balanceId ? { ...allocation, boxes: nextValue } : allocation)
        : [...currentAllocations, { balanceId, boxes: nextValue }],
    });
  };

  const buildRequest = (details: typeof lineDetails) => {
    const effectiveCustomerPartyId = flowType === "vmi" ? organizationId : customerPartyId;
    if (!organizationId || !effectiveCustomerPartyId || !flowType || details.length === 0) return "";
    if (flowType === "vmi" && !endCustomerPartyId) return "";
    const recipientPartyId = flowType === "supplies"
      ? organizationId
      : flowType === "trading" ? customerPartyId : endCustomerPartyId;
    const prepared = details.flatMap(({ line, item, itemHasRequiredCode, requestedBoxes, fifoAllocations, hasWholeCartonQuantity, hasEnoughStock, palletTraceabilityShortageBoxes }) =>
      fifoAllocations.map(({ source, boxes }) => {
        const customerItemCode = line.customerItemCode.trim() || source.customerItemCode?.trim() || "";
        return {
          itemId: line.itemId,
          lotId: source.lotId,
          locationId: source.locationId,
          qty: boxesToPieces(boxes, item?.spq ?? 1),
          itemCode: line.itemCode.trim(),
          ...(customerItemCode ? { customerItemCode } : {}),
          itemCodeIsProvisional: false,
          valid: Boolean(item && itemHasRequiredCode && requestedBoxes !== null && hasWholeCartonQuantity && hasEnoughStock && palletTraceabilityShortageBoxes === 0),
        };
      }),
    );
    if (
      prepared.length === 0 ||
      details.some(({ item, itemHasRequiredCode, requestedBoxes, hasWholeCartonQuantity, hasEnoughStock, palletTraceabilityShortageBoxes }) =>
        !item || !itemHasRequiredCode || requestedBoxes === null || !hasWholeCartonQuantity || !hasEnoughStock || palletTraceabilityShortageBoxes > 0,
      ) ||
      prepared.some((line) => !line.valid)
    ) return "";
    return JSON.stringify({
      partyId: organizationId,
      customerPartyId: effectiveCustomerPartyId,
      endCustomerPartyId: recipientPartyId,
      flowType,
      lines: prepared.map(({ valid: _valid, ...line }) => line),
      enforceSourceSelection: true,

    });
  };

  const request = lineDetails.some(({ requiresOverride }) => requiresOverride) ? "" : buildRequest(lineDetails);
  const overrideDetails = lineDetails.filter(({ requiresOverride }) => requiresOverride);
  const expiryBySource = new Map<string, ExpiryReviewLine>();
  for (const detail of lineDetails) {
    for (const { source, boxes } of detail.fifoAllocations) {
      if (boxes <= 0 || !evaluateExpiry({ expiryDate: source.expiryDate ?? null, expiryPolicy: source.expiryPolicy ?? "block_release" }).requiresAcknowledgement) continue;
      const key = `${source.itemId}:${source.lotId}:${source.locationId}`;
      const previous = expiryBySource.get(key);
      expiryBySource.set(key, { itemId: source.itemId, lotId: source.lotId, lotNumber: source.lotNumber, locationId: source.locationId,
        qty: (previous?.qty ?? 0) + boxesToPieces(boxes, source.spq), expiryDate: source.expiryDate ?? null,
        expiryPolicy: source.expiryPolicy!, expiryPolicyVersion: source.expiryPolicyVersion ?? 1 });
    }
  }
  const expiryReviewLines = [...expiryBySource.values()];
  const overrideDetail = overrideDetails[0] ?? null;
  const overridePayload = overrideDetails.length === 1 && overrideDetail ? buildRequest([overrideDetail]) : "";
  const overrideRequest = overridePayload ? JSON.stringify({ ...JSON.parse(overridePayload), idempotencyKey: overrideKey }) : "";
  const [overrideReason, setOverrideReason] = useState("");
  const generationBlocker = !organizationId
    ? "Select an organization."
    : !flowType
      ? "Select an inventory model."
      : flowType === "vmi" && !endCustomerPartyId
        ? endCustomers.length === 0
          ? "No active End Customer is enrolled. Complete End Customer enrollment before generating a pick list."
          : "Select an End Customer / Recipient before generating a VMI pick list."
        : flowType === "trading" && !customerPartyId
          ? "Select a Trading Customer / Recipient before generating a pick list."
        : lines.length === 0
          ? "Add at least one item line."
          : lineDetails.some(({ item }) => !item)
            ? "Choose an item code for every line."
            : lineDetails.some(({ itemHasRequiredCode }) => !itemHasRequiredCode)
              ? "This item needs its enrolled supplier/DSGC item code before a pick list can be created."
            : lineDetails.some(({ requestedBoxes }) => requestedBoxes === null)
              ? "Enter a positive whole-box quantity for every line."
              : lineDetails.some(({ stockShortageBoxes }) => stockShortageBoxes > 0)
                ? "One or more lines exceed available stock. Add/receive stock or intentionally adjust the requested quantity; generation stays blocked while any shortage remains."
              : lineDetails.some(({ palletTraceabilityShortageBoxes }) => palletTraceabilityShortageBoxes > 0)
                ? "Available stock is missing pallet source records. Complete its pallet inventory record before creating the Pick List."
              : lineDetails.some(({ line, allocationShortageBoxes }) => line.manualSplit && allocationShortageBoxes > 0)
                ? "Some requested boxes still need a location. Add a FIFO/FEFO location or complete the split allocation."
              : lineDetails.some(({ allocationShortageBoxes }) => allocationShortageBoxes > 0)
                ? "The selected location cannot cover the request. Switch to multi-location allocation or choose a location with enough boxes."
                : null;

  async function generateDirect(formData: FormData) {
    setGenerationError("");
    const rawRequest = formData.get("request");
    if (typeof rawRequest !== "string") {
      setGenerationError("The Pick List draft is incomplete. Review the required fields and try again.");
      return;
    }
    try {
      formData.set("request", JSON.stringify({ ...JSON.parse(rawRequest), generationRequestId: crypto.randomUUID() }));
      const result = await createAction(formData);
      if ("error" in result) setGenerationError(result.error);
      else window.location.assign(result.redirectTo);
    } catch {
      setGenerationError("The Pick List could not be generated. Your draft is still available; try again.");
    }
  }

  const addLine = () => {
    const id = crypto.randomUUID();
    setLines((current) => [...current, blankDraftLine(id)]);
    setActiveId(id);
    requestAnimationFrame(() => lineRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const updateLine = (id: string, patch: Partial<DraftLine>) => setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line));
  const removeLine = (id: string) => {
    const next = lines.filter((line) => line.id !== id);
    setLines(next);
    if (activeId === id) setActiveId(next[0]?.id ?? "");
    setOpenAllocationLineIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  };
  const resetDraft = () => {
    setLines([blankDraftLine("draft-line-1")]);
    setActiveId("draft-line-1");
    setOpenAllocationLineIds(new Set());
  };
  const toggleAllocationDetails = (lineId: string) => {
    setOpenAllocationLineIds((current) => {
      const next = new Set(current);
      if (next.has(lineId)) next.delete(lineId);
      else next.add(lineId);
      return next;
    });
  };
  const handleOrganization = (value: string) => {
    setOrganizationId(value);
    setOpenAllocationLineIds(new Set());
    const keepImportedLines = lines.some((line) => line.importedSourceRow !== undefined);
    if (!keepImportedLines) resetDraft();
    if (!value) {
      setFlowType("");
      return;
    }
    const availableFlows = (["vmi", "trading", "supplies"] as const).filter((flow) =>
      stock.some((row) => row.organizationId === value && row.flowType === flow)
    );
    if (availableFlows.length > 0) {
      setFlowType(availableFlows[0]);
      setCustomerPartyId(availableFlows[0] === "vmi" || availableFlows[0] === "supplies" ? value : "");
      setEndCustomerPartyId(availableFlows[0] === "supplies" ? value : "");
      if (keepImportedLines) {
        const sources = stock.filter((row) => row.organizationId === value && row.flowType === availableFlows[0]);
        const uniqueItems = [...new Map(sources.map((source) => [source.itemId, source])).values()];
        setLines((current) => current.map((line) => {
          if (line.importedSourceRow === undefined) return line;
          const match = matchItemAgainstCatalog({ itemCode: line.importedSourceCode, customerItemCode: line.customerItemCode, description: line.importedSourceDescription }, uniqueItems.map((item) => ({ ...item, id: item.itemId, code: item.itemCode, name: item.itemName })));
          const matched = isAutomaticIdentity(match) ? uniqueItems.find((item) => item.itemId === match.bestMatch?.item.id) : undefined;
          const boxes = matched ? line.importedQuantityUnit === "boxes" ? line.importedRawQuantity ?? 0 : line.importedRawQuantity && matched.spq > 0 && line.importedRawQuantity % matched.spq === 0 ? line.importedRawQuantity / matched.spq : 0 : 0;
          return { ...line, itemId: matched?.itemId ?? "", itemCode: matched?.wrrCustomerItemCode?.trim() ?? "", boxes: matched ? String(boxes || "") : line.importedQuantityUnit === "boxes" ? String(line.importedRawQuantity || "") : "", manualAllocations: [], sourceBalanceId: "", customerItemCode: matched?.customerItemCode ?? "", unmappedItemCode: matched ? undefined : line.importedSourceCode, unmappedDescription: matched ? undefined : line.importedSourceDescription, unmappedQuantity: line.importedRawQuantity, unmappedQuantityUnit: line.importedQuantityUnit };
        }));
      }
    } else {
      setFlowType("");
      setCustomerPartyId("");
      setEndCustomerPartyId("");
    }
  };
  function resolveHeaderName<T extends { id: string; name: string; code?: string }>(value: string | undefined, options: T[]): T | undefined {
    const normalized = value?.trim().toLocaleLowerCase();
    if (!normalized) return undefined;
    const matches = options.filter((option) => [option.name, option.code, option.id]
      .some((candidate) => candidate?.trim().toLocaleLowerCase() === normalized));
    return matches.length === 1 ? matches[0] : undefined;
  }

  function mapDraRow(row: ParsedDraRow, sourceIndex: number, availableStock: StockSource[]) {
    const itemCatalog = [...new Map(availableStock.map((source) => [source.itemId, source])).values()];
    const catalogItems = itemCatalog.map((item) => ({ ...item, id: item.itemId, code: item.itemCode, name: item.itemName }));
    const customerMatch = matchByCustomerItemCode(row.customerItemCode, catalogItems);
    const customerCodeIsAmbiguous = customerMatch.status === "ambiguous";
    const match = customerMatch.status === "not_provided" ? matchItemAgainstCatalog(
      { itemCode: row.itemCode, description: row.itemDescription },
      catalogItems,
    ) : null;
    const item = customerMatch.status === "matched"
      ? itemCatalog.find((candidate) => candidate.itemId === customerMatch.item.id)
      : customerMatch.status === "unmatched" ? undefined
      : match && isAutomaticIdentity(match) ? itemCatalog.find((candidate) => candidate.itemId === match.bestMatch?.item.id) : undefined;
    const quantityUnit: "boxes" | "units" = row.packageCount !== undefined || /^(?:box(?:es)?|ctns?|cartons?|pkgs?|packages?)$/i.test(row.uom?.trim() ?? "") ? "boxes" : "units";
    const rawQuantity = row.packageCount ?? row.requestedQty ?? 0;
    const boxes = item
      ? quantityUnit === "boxes" ? rawQuantity : item.spq > 0 && rawQuantity % item.spq === 0 ? rawQuantity / item.spq : 0
      : quantityUnit === "boxes" ? rawQuantity : 0;
    return {
      item,
      rawQuantity,
      quantityUnit,
      boxes,
      sourceRow: row.sourceRow ?? sourceIndex + 1,
      code: row.itemCode?.trim() || row.customerItemCode?.trim() || "",
      description: row.itemDescription?.trim() || "",
      customerItemCode: item?.customerItemCode ?? "",
      itemCode: item?.wrrCustomerItemCode?.trim() ?? "",
      customerCodeIsAmbiguous,
    };
  }

  async function importDraFile(file?: File) {
    if (!file || draImporting) return;
    setDraImporting(true);
    setImportSummary(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await parseDraDocumentAction(form);
      if (!response.ok || !response.parseResult) {
        setImportSummary({ type: "error", message: response.error ?? "The DRA could not be read. Choose another file and try again." });
        return;
      }
      const parsed: DraParseResult = response.parseResult;
      if (parsed.rows.length === 0) {
        setImportSummary({ type: "error", message: parsed.errors[0] ?? parsed.warnings[0] ?? "No DRA line items were found. Choose a file with item codes and requested quantities." });
        return;
      }
      const hasDraft = lines.some((line) => line.itemId || line.boxes || line.customerItemCode || line.manualAllocations.length > 0);
      if (hasDraft && !window.confirm("Replace the current draft with the imported DRA lines? Your current draft entries will be discarded.")) return;

      const requestedOrganization = resolveHeaderName(parsed.header.requestingOrganization, organizations);
      const nextOrganizationId = requestedOrganization?.id ?? organizationId;
      const availableFlows = (["vmi", "trading", "supplies"] as const).filter((flow) => stock.some((source) => source.organizationId === nextOrganizationId && source.flowType === flow));
      const nextFlow = availableFlows.length === 1 ? availableFlows[0] : availableFlows.includes(flowType as typeof availableFlows[number]) ? flowType as typeof availableFlows[number] : "";
      const recipientOptions = nextFlow === "vmi" ? endCustomers : nextFlow === "trading" ? customers.filter((party) => party.relationship === "trading_customer") : [];
      const requestedRecipient = resolveHeaderName(parsed.header.recipientOrganization, recipientOptions);
      const nextCustomerPartyId = nextFlow === "trading" ? requestedRecipient?.id ?? (customerPartyId && recipientOptions.some((party) => party.id === customerPartyId) ? customerPartyId : "") : nextFlow === "supplies" ? nextOrganizationId : nextOrganizationId;
      const nextEndCustomerPartyId = nextFlow === "vmi" ? requestedRecipient?.id ?? (endCustomerPartyId && recipientOptions.some((party) => party.id === endCustomerPartyId) ? endCustomerPartyId : "") : nextFlow === "supplies" ? nextOrganizationId : "";
      const availableStock = (!parsed.header.requestingOrganization || requestedOrganization)
        ? stock.filter((source) => source.organizationId === nextOrganizationId && source.flowType === nextFlow)
        : [];
    const remainingByBalance = new Map(availableStock.map((source) => [source.balanceId, source.availableQty]));
    const nextLines: DraftLine[] = [];
    const warnings: string[] = [];
      let allocated = 0;
      let unmapped = 0;
      parsed.rows.forEach((row, index) => {
        const request = mapDraRow(row, index, availableStock);
        const boxes = request.boxes;
        const sources = request.item
          ? availableStock.filter((source) => source.itemId === request.item?.itemId)
            .map((source) => ({ ...source, availableQty: remainingByBalance.get(source.balanceId) ?? 0 }))
          : [];
        const allocations = request.item
          ? allocateDefaultFifoLocation(orderedSourcesForItem(sources, sources[0]?.isPerishable ?? false), boxes, sources[0]?.isPerishable ?? false)
          : [];
        const allocatedBoxes = allocations.reduce((sum, allocation) => sum + Number(allocation.boxes), 0);
        for (const allocation of allocations) {
          const source = sources.find((candidate) => candidate.balanceId === allocation.balanceId);
          if (source) remainingByBalance.set(source.balanceId, Math.max(0, source.availableQty - Number(allocation.boxes) * source.spq));
        }
        if (request.item && allocatedBoxes < boxes) warnings.push(`${sources[0]?.itemCode ?? request.item.itemCode}: requested ${boxes}, allocated ${allocatedBoxes}, short ${boxes - allocatedBoxes} boxes. Review the allocation before generating the pick list.`);
        if (!request.item) {
          unmapped += 1;
          warnings.push(request.customerCodeIsAmbiguous
            ? `DRA row ${request.sourceRow} has an ambiguous Customer Item Code${request.code ? ` (${request.code})` : ""}. Select the enrolled item explicitly.`
            : `DRA row ${request.sourceRow} needs an item match${request.code ? ` (${request.code})` : ""}. Select an enrolled item in the draft.`);
        }
        if (request.item && request.quantityUnit === "units" && request.rawQuantity > 0 && !boxes) warnings.push(`DRA row ${request.sourceRow}: ${request.rawQuantity} units do not match ${request.item.spq} units per box. Enter the intended box quantity before generating.`);
        if (!request.rawQuantity || request.rawQuantity < 0 || !Number.isSafeInteger(request.rawQuantity)) warnings.push(`DRA row ${request.sourceRow} has an invalid or missing quantity. Correct it in the draft before generating.`);
        nextLines.push({ id: crypto.randomUUID(), itemId: request.item?.itemId ?? "", itemCode: request.item?.wrrCustomerItemCode?.trim() ?? "", boxes: request.item ? String(boxes || "") : request.quantityUnit === "boxes" ? String(boxes || "") : "", sourceBalanceId: "", manualSplit: true, manualAllocations: allocations, customerItemCode: request.customerItemCode, importedSourceRow: request.sourceRow, importedSourceCode: request.code, importedSourceDescription: request.description, importedRawQuantity: request.rawQuantity, importedQuantityUnit: request.quantityUnit, ...(!request.item ? { unmappedItemCode: request.code, unmappedDescription: request.description, unmappedQuantity: request.rawQuantity, unmappedQuantityUnit: request.quantityUnit } : {}) });
        allocated += allocatedBoxes;
      });
      setOrganizationId(nextOrganizationId);
      setFlowType(nextFlow);
      setCustomerPartyId(nextCustomerPartyId);
      setEndCustomerPartyId(nextEndCustomerPartyId);
      setLines(nextLines);
      setActiveId(nextLines[0]?.id ?? "");
      setOpenAllocationLineIds(new Set());
      setShowAllUnmappedLines(false);
      const headerWarning = parsed.header.requestingOrganization && !requestedOrganization ? `Organization “${parsed.header.requestingOrganization}” was not matched automatically. Select the correct organization before resolving items.` : "";
      const recipientWarning = parsed.header.recipientOrganization && !requestedRecipient ? `Recipient “${parsed.header.recipientOrganization}” was not matched automatically. Review the recipient field.` : "";
      setImportSummary({ type: warnings.length || parsed.warnings.length || parsed.errors.length || headerWarning || recipientWarning ? "warning" : "success",
        message: `Imported ${nextLines.length} line(s) from ${file.name} into the draft. ${unmapped} item(s) need mapping; ${allocated} box(es) are allocated in the FIFO preview. Review all lines and allocations before generating the pick list.`, details: [...(headerWarning ? [headerWarning] : []), ...(recipientWarning ? [recipientWarning] : []), ...parsed.errors, ...parsed.warnings, ...warnings] });
    } catch {
      setImportSummary({ type: "error", message: "The DRA could not be imported. Your current draft is still available; try the file again or choose another copy." });
    } finally {
      setDraImporting(false);
    }
  }

  function handleDraImport(event: React.ChangeEvent<HTMLInputElement>) {
    void importDraFile(event.target.files?.[0]);
    event.target.value = "";
  }
  async function openEnrollment(lineId: string) {
    if (!canEnrollItems || !organizationId || enrollmentLoading) return;
    setEnrollmentMessage("");
    setEnrollmentLoading(true);
    try {
      const { loadDraEnrollmentOptions } = await import("../../master-data/items/_actions");
      const options = await loadDraEnrollmentOptions(organizationId);
      if (options) setEnrollment({ lineId, options });
      else setEnrollmentMessage("Material enrollment requires material management access for this Organization. Ask an authorized user to enroll the material.");
    } catch {
      setEnrollmentMessage("Enrollment could not be opened. Check your connection and try again.");
    } finally {
      setEnrollmentLoading(false);
    }
  }

  const enrollmentLine = enrollment ? lines.find((line) => line.id === enrollment.lineId) : undefined;

  return (
    <div className="space-y-4">
      {enrollment && enrollmentLine && <div className="fixed inset-0 z-100 flex items-center justify-center bg-slate-900/60 p-2 sm:p-6">
        <section role="dialog" aria-modal="true" aria-labelledby="pick-enroll-title" className="max-h-[94dvh] w-full max-w-5xl overflow-y-auto rounded-xl bg-surface-white p-4 text-on-surface shadow-elevation-2 sm:p-6">
          <h2 id="pick-enroll-title" className="mb-4 font-heading text-lg font-bold text-brand-navy">Enroll material from DRA line {enrollmentLine.importedSourceRow}</h2>
          <ItemForm categories={enrollment.options.categories} supplierParties={enrollment.options.supplierParties}
            initialPartyId={organizationId} initialCode={enrollmentLine.importedSourceCode}
            initialValues={{ name: enrollmentLine.importedSourceDescription, description: enrollmentLine.importedSourceDescription, customerItemCode: enrollmentLine.customerItemCode, spq: "1" }}
            suggestedGenericCode={enrollment.options.nextGenericCode} suggestedDsgcCode={enrollment.options.nextDsgcCode}
            cancelHref="#" onCancel={() => setEnrollment(null)} action={async (_, data) => {
              const { saveCatalogItem } = await import("../../master-data/items/_actions");
              let saved;
              try { saved = await saveCatalogItem(data); } catch { return { error: "Material enrollment could not be confirmed. Check the catalog before retrying." }; }
              if (!saved.itemId) return saved;
              const value = (field: string) => String(data.get(field) ?? "");
              const spq = Number(value("spq")) || 1;
              const selectedCategory = enrollment.options.categories.find((entry) => entry.id === value("categoryId"));
              const item: CatalogItem = {
                itemId: saved.itemId,
                organizationId,
                flowType,
                itemCode: value("code"),
                itemName: value("name"),
                description: value("description"),
                categoryName: selectedCategory?.parentId
                  ? enrollment.options.categories.find((entry) => entry.id === selectedCategory.parentId)?.name
                  : selectedCategory?.name,
                supplierItemCode: value("supplierItemCode"),
                dsgcItemNumber: value("dsgcItemNumber"),
                customerItemCode: value("customerItemCode"),
                uom: value("uom") || "piece",
                spq,
                volumeCbm: value("volumeCbm"),
                isPerishable: value("isPerishable") === "true",
                sources: [],
              };
              setEnrolledItems((current) => [...current.filter((candidate) => candidate.itemId !== item.itemId), item]);
              const raw = enrollmentLine.importedRawQuantity ?? 0;
              const boxes = enrollmentLine.importedQuantityUnit === "boxes" ? raw : raw > 0 && raw % spq === 0 ? raw / spq : 0;
              setLines((current) => current.map((line) => line.id === enrollmentLine.id ? { ...line, itemId: item.itemId, itemCode: "", boxes: String(boxes || ""), manualAllocations: [], sourceBalanceId: "", unmappedItemCode: undefined, unmappedDescription: undefined } : line));
              setEnrollment(null);
              setEnrollmentMessage("Material enrolled and mapped. Receive stock before allocating this material.");
              return saved;
            }} />
        </section>
      </div>}
      <section aria-labelledby="dra-import-heading" className="space-y-3 rounded-2xl border border-blue-200/80 bg-linear-to-r from-blue-50/90 via-indigo-50/50 to-surface-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="dra-import-heading" className="font-heading text-lg font-bold text-brand-navy">Import DRA</h2>
            <p className="mt-1 font-body text-sm text-text-grey">Upload a document to fill detected lines into this draft. Unmatched items stay here for resolution.</p>
          </div>
          <FileImportDialog triggerLabel={draImporting ? "Importing DRA…" : "Import DRA"} title="Upload a DRA file" description="Choose or drop an Excel, CSV, or PDF document. Detected lines will fill this Pick List draft." accept=".xlsx,.xls,.csv,.pdf,application/pdf,text/csv" fileTypes="Excel (.xlsx, .xls) · CSV · PDF" onFile={(file) => void importDraFile(file)} disabled={draImporting} />
        </div>
        {/* DRA Import Feedback Banner */}
        {draImporting && <p role="status" aria-live="polite" className="text-sm font-semibold text-brand-navy">Reading DRA and filling the draft…</p>}
        {importSummary && (
          <div
            className={`flex items-center justify-between rounded-lg px-3 py-2 border font-body text-xs ${
              importSummary.type === "success"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : importSummary.type === "warning"
                ? "bg-amber-50 text-amber-800 border-amber-200"
                : "bg-rose-50 text-rose-800 border-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {importSummary.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              )}
              <div className="min-w-0">
                <p>{importSummary.message}</p>
                {importSummary.details && importSummary.details.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5" aria-label="DRA rows to review">
                    {importSummary.details.map((detail, index) => <li key={`${index}-${detail}`}>{detail}</li>)}
                  </ul>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setImportSummary(null)}
              className="ml-3 font-label text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Dismiss
            </button>
          </div>
        )}
        {(enrollmentLoading || enrollmentMessage) && <p role="status" aria-live="polite" className="text-xs font-semibold text-slate-700">{enrollmentLoading ? "Opening material enrollment…" : enrollmentMessage}</p>}
        {lines.some((line) => line.importedSourceRow !== undefined) && <section aria-label="Parsed DRA lines" className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm font-medium text-emerald-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-bold"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-600" />{lines.filter((line) => line.importedSourceRow !== undefined).length} line item(s) parsed and applied below from document</span>
            <button type="button" onClick={() => { const blankLine = blankDraftLine(crypto.randomUUID()); setLines([blankLine]); setActiveId(blankLine.id); setImportSummary(null); setShowAllUnmappedLines(false); }} className="min-h-8 font-bold text-emerald-800 underline hover:text-emerald-950">Clear Parsed Lines</button>
          </div>
          {(() => {
            const unmappedLines = lines.filter((line) => line.importedSourceRow !== undefined && !line.itemId);
            if (!unmappedLines.length) return <p role="status" className="mt-2 text-xs font-semibold text-emerald-800">All items mapped.</p>;
            const shownLines = showAllUnmappedLines ? unmappedLines : unmappedLines.slice(0, 5);
            return <div role="group" aria-label="Unmapped imported lines" className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-red-200 bg-red-50 px-2 py-1 text-xs font-semibold text-red-700">{unmappedLines.length} Unmapped</span>
              {shownLines.map((line) => <button key={line.id} type="button" onClick={() => { setActiveId(line.id); lineRefs.current.get(line.id)?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="inline-flex min-h-9 items-center rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-brand-navy hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600">Line {line.importedSourceRow}</button>)}
              {unmappedLines.length > 5 && <button type="button" onClick={() => setShowAllUnmappedLines((value) => !value)} aria-expanded={showAllUnmappedLines} className="min-h-9 px-2 text-xs font-semibold text-red-700 underline underline-offset-2">{showAllUnmappedLines ? "Show fewer" : `View all (${unmappedLines.length})`}</button>}
            </div>;
          })()}
        </section>}

      </section>
      <section aria-labelledby="pick-header" className="space-y-3 rounded-2xl border border-slate-200/80 bg-surface-white p-3 shadow-xs sm:p-4">
        <h2 id="pick-header" className="font-heading text-lg font-bold text-brand-navy">Header Information</h2>
        <div className="grid min-w-0 max-w-full gap-3 md:grid-cols-2">
          <label className="grid min-w-0 gap-1 font-label text-xs font-bold text-slate-700">
            Organization
            <SearchableSelect
              aria-label="Organization"
              value={organizationId}
              onChange={(event) => handleOrganization(event.target.value)}
              className="h-10 min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-3 font-body text-sm text-slate-900 outline-hidden focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10"
            >
              <option value="">Select organization…</option>
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <div className="grid min-w-0 gap-1 font-label text-xs font-bold text-slate-700">
            <div className="flex items-center justify-between gap-2">
              <span>Inventory Model <span className="text-rose-600">*</span></span>
              {flowType && organizationId && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Inherited from organization
                </span>
              )}
            </div>
            <div
              role="status"
              aria-label="Inventory Model"
              className="flex h-10 min-w-0 items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 font-body text-sm text-slate-900"
            >
              <span>{flowType === "vmi" ? "VMI (Consignment)" : flowType === "trading" ? "Trading (Owned)" : flowType === "supplies" ? "Supplies" : "Select an organization first"}</span>
              {flowType && <span className="font-label text-[10px] font-bold text-emerald-700">AUTO</span>}
            </div>
          </div>

          {flowType === "vmi" && <label className="grid min-w-0 gap-1 font-label text-xs font-bold text-slate-700">
            <span className="inline-flex items-baseline gap-1">
              End Customer / Recipient <span aria-hidden="true" className="text-sm font-extrabold leading-none text-rose-600">*</span>
            </span>
            <SearchableSelect aria-label="End Customer / Recipient" value={endCustomerPartyId} onChange={(event) => setEndCustomerPartyId(event.target.value)} disabled={!organizationId} required aria-invalid={!endCustomerPartyId} className="h-10 min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-3 font-body text-sm text-slate-900 outline-hidden focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10 disabled:bg-slate-50 disabled:text-slate-400">
              <option value="">Select end customer…</option>
              {endCustomers.map((party) => <option key={party.id} value={party.id}>{party.name} ({party.code})</option>)}
            </SearchableSelect>
          </label>}
          {flowType === "trading" && <label className="grid min-w-0 gap-1 font-label text-xs font-bold text-slate-700">
            <span className="inline-flex items-baseline gap-1">
              Trading Customer / Recipient <span aria-hidden="true" className="text-sm font-extrabold leading-none text-rose-600">*</span>
            </span>
            <SearchableSelect aria-label="Trading Customer / Recipient" value={customerPartyId} onChange={(event) => { const next = event.target.value; setCustomerPartyId(next); setEndCustomerPartyId(next); }} required className="h-10 min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-3 font-body text-sm text-slate-900 outline-hidden focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10">
              <option value="">Select customer…</option>
              {visibleCustomers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name} — Customer · Trading</option>)}
            </SearchableSelect>
          </label>}
          {flowType === "supplies" && <div className="grid min-w-0 gap-1 font-label text-xs font-bold text-slate-700">
            Internal Supplies Organization
            <div className="flex h-10 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 font-body text-sm font-normal text-slate-700">{organizations.find((organization) => organization.id === organizationId)?.name ?? "Select an organization first"}</div>
          </div>}

        </div>

      </section>
      <section aria-labelledby="item-details" className="space-y-3 rounded-2xl border border-slate-200/80 bg-surface-white p-3 shadow-xs sm:p-4">
        <h2 id="item-details" ref={editorRef} tabIndex={-1} className="font-heading text-lg font-bold text-brand-navy">Item Details</h2>
        {!canEditLines && <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm">Select the organization and required recipient to enter items.</p>}
        {lineDetails.map((detail) => {
          const { line, item, requestedUnits, requestedBoxes, fifoAllocations, recommendedAllocations, allocationPlan, allocatedBoxes, stockShortageBoxes, allocationShortageBoxes, totalAvailableBoxes, selectedAvailableBoxes, selectedSource, requiresOverride } = detail;
          const allocatedSources = fifoAllocations.filter(({ boxes }) => boxes > 0);
          const allocatedLocationLabel = [...new Set(allocatedSources.map(({ source }) => source.locationLabel))].join(", ");
          const allocatedAge = stockAge(allocatedSources[0]?.source.receivedAt, formatDateKey);
          const recommendedSource = item?.sources[0] ?? null;
          const allocationStrategy = allocationPlan?.strategy ?? (item?.isPerishable ? "FEFO" : "FIFO");
          return (
          <fieldset key={line.id} ref={(node) => { if (node) lineRefs.current.set(line.id, node); else lineRefs.current.delete(line.id); }} className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="sr-only">Item {lines.findIndex((entry) => entry.id === line.id) + 1}</legend>
            <div className="col-span-full flex min-h-8 items-center justify-between gap-2">
              <h3 className="font-heading text-lg font-bold text-on-surface">Item {lines.findIndex((entry) => entry.id === line.id) + 1}</h3>
              <button type="button" onClick={() => removeLine(line.id)} aria-label={`Delete item line ${lines.findIndex((entry) => entry.id === line.id) + 1}`} title="Delete item line" className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700">
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
                    <div className={`grid min-w-0 gap-1 font-label text-sm font-bold text-slate-700 ${!item && line.importedSourceRow !== undefined ? "col-span-full" : ""}`}>
                      <span>Customer PN</span>
                      <PickListItemSearch
                        catalog={catalog}
                        flowType={flowType}
                        selectedItemId={line.itemId}
                        importedItemCode={line.unmappedItemCode}
                        importedRowMessage={!item && line.importedSourceRow !== undefined
                          ? `Unmapped DRA row ${line.importedSourceRow}${line.unmappedItemCode ? ` · ${line.unmappedItemCode}` : ""}${line.unmappedDescription ? ` · ${line.unmappedDescription}` : ""}. Requested ${line.unmappedQuantity} ${line.unmappedQuantityUnit}.`
                          : undefined}
                        canEnroll={canEnrollItems}
                        onEnroll={() => void openEnrollment(line.id)}
                        onSelectItem={(itemId) => {
                          const selectedItem = catalog.find((candidate) => candidate.itemId === itemId);
                          const resolvedBoxes = line.unmappedQuantityUnit === "units" && selectedItem?.spq
                            ? line.unmappedQuantity && line.unmappedQuantity % selectedItem.spq === 0
                              ? String(line.unmappedQuantity / selectedItem.spq) : ""
                            : line.unmappedQuantityUnit === "boxes" && line.unmappedQuantity
                              ? String(line.unmappedQuantity) : "";
                          updateLine(line.id, {
                            itemId,
                            itemCode: selectedItem?.sources[0]?.wrrCustomerItemCode?.trim() ?? "",
                            boxes: resolvedBoxes,
                            sourceBalanceId: "",
                            manualSplit: true,
                            manualAllocations: [],
                            customerItemCode: "",
                            unmappedItemCode: undefined,
                            unmappedDescription: undefined,
                          });
                        }}
                        disabled={!canEditLines}
                      />
                    </div>
                    <label className="grid min-w-0 gap-1 font-label text-sm font-bold text-slate-700">
                      Item Code
                      <input aria-label="Item Code" maxLength={100} value={line.itemCode} onChange={(event) => updateLine(line.id, { itemCode: event.currentTarget.value })} disabled={!canEditLines} className="h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 font-mono text-base text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:bg-slate-100" />
                    </label>
                    <label className="grid min-w-0 gap-1 font-label text-sm font-bold text-slate-700">
                      Category
                      <input aria-label="Material category" readOnly value={item?.categoryName ?? ""} className="h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-100 px-3 font-body text-base font-normal text-slate-700" />
                    </label>
                    <label className="grid min-w-0 gap-1 font-label text-sm font-bold text-slate-700">
                      Description
                      <input aria-label="Material description" readOnly value={item?.description?.trim() || item?.itemName || line.unmappedDescription || ""} className="h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-100 px-3 font-body text-base font-normal text-slate-700" />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid min-w-0 gap-1 font-label text-sm font-bold text-slate-700">
                        Qty (Boxes)
                        <BoxQuantityControl itemNumber={lines.findIndex((entry) => entry.id === line.id) + 1} value={line.boxes} maximum={maxBoxesForLine(line.id)} onChange={(value) => handleBoxesChange(line.id, value)} disabled={!canEditLines || !item} />
                        <span id={`box-limit-${line.id}`} className="font-body text-xs font-normal text-slate-600">{maxBoxesForLine(line.id)} boxes available</span>
                      </label>
                      <label className="grid min-w-0 gap-1 font-label text-sm font-bold text-slate-700">
                        Qty (Units)
                        <div className="flex h-11 items-center justify-end rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-base font-semibold text-slate-900">
                          {requestedUnits ?? "—"}
                        </div>
                      </label>
                    </div>
                    <section className="grid min-w-0 gap-3 sm:col-span-2 lg:col-span-4" aria-label="Location allocation">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-label text-base font-bold text-slate-800">Location allocation</h4>
                        {requestedBoxes !== null && item && <p className="text-sm font-semibold text-slate-700">{allocatedBoxes} of {requestedBoxes} boxes allocated</p>}
                      </div>
                      {requestedBoxes !== null && item && <>
                        <div aria-label="Allocation summary" className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 sm:grid-cols-2 xl:grid-cols-5">
                          <p><span className="block text-sm font-semibold text-slate-600">Requested</span><strong className="mt-0.5 block font-mono text-base text-slate-900">{requestedBoxes} boxes</strong></p>
                          <p><span className="block text-sm font-semibold text-slate-600">Available</span><strong className="mt-0.5 block font-mono text-base text-slate-900">{totalAvailableBoxes} boxes</strong></p>
                          <p><span className="block text-sm font-semibold text-slate-600">Allocated</span><strong className="mt-0.5 block font-mono text-base text-slate-900">{allocatedBoxes} boxes</strong></p>
                          {allocatedSources.length > 0 && <p><span className="block text-sm font-semibold text-slate-600">Location</span><strong className="mt-0.5 block text-base text-slate-900">{allocatedLocationLabel}</strong></p>}
                          {allocatedSources.length > 0 && <p><span className="block text-sm font-semibold text-slate-600">Aging</span><strong className="mt-0.5 block text-base text-slate-900">{allocatedAge ?? "—"}</strong></p>}
                        </div>
                        <button type="button" onClick={() => toggleAllocationDetails(line.id)} aria-expanded={openAllocationLineIds.has(line.id)} aria-controls={`allocation-editor-mobile-${line.id}`} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 font-label text-sm font-bold text-brand-navy hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">
                          {openAllocationLineIds.has(line.id) ? "Hide location options" : `Change from ${allocationStrategy}`}
                          <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${openAllocationLineIds.has(line.id) ? "rotate-180" : ""}`} />
                        </button>
                      </>}
                      {openAllocationLineIds.has(line.id) && item && requestedBoxes !== null && (
                        <div id={`allocation-editor-mobile-${line.id}`} className="grid min-w-0 gap-2 rounded-xl border border-brand-navy/15 bg-slate-50 p-2 font-normal md:grid-cols-2 md:p-3">
                          <section aria-labelledby={`other-locations-${line.id}`} className={`min-w-0 rounded-lg border p-2.5 sm:p-3 ${line.manualSplit ? "border-brand-navy bg-blue-50/70" : "border-slate-200 bg-white"}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <h5 id={`other-locations-${line.id}`} className="font-heading text-sm font-bold text-brand-navy">Other locations</h5>
                                <p className="mt-0.5 text-xs leading-4 text-slate-700">Split boxes across eligible locations in {allocationStrategy} order.</p>
                              </div>
                              {!line.manualSplit && <button type="button" onClick={() => handleManualSplitToggle(line.id)} disabled={!canEditLines} className="min-h-11 shrink-0 rounded-lg border border-brand-navy bg-white px-2.5 text-xs font-bold text-brand-navy hover:bg-blue-50 disabled:opacity-50">Use multiple locations</button>}
                            </div>
                            {line.manualSplit ? <div className="mt-2"><AllocationRankPlan plan={allocationPlan} sources={item.sources} allocations={line.manualAllocations} requestedBoxes={requestedBoxes} disabled={!canEditLines} onToggle={(balanceId) => handleManualLocationToggle(line.id, balanceId)} onChange={(balanceId, value) => handleManualAllocationChange(line.id, balanceId, value)} /></div> : <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs leading-4 text-slate-700">Fixed location is active. Choose multiple locations to split cartons across the {allocationStrategy} order.</p>}
                          </section>
                          <section aria-labelledby={`fixed-location-${line.id}`} className={`min-w-0 rounded-lg border p-2.5 sm:p-3 ${!line.manualSplit ? "border-brand-navy bg-blue-50/70" : "border-slate-200 bg-white"}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <h5 id={`fixed-location-${line.id}`} className="font-heading text-sm font-bold text-brand-navy">Fixed {allocationStrategy} location</h5>
                                <p className="mt-0.5 text-xs leading-4 text-slate-700">Use one location from the {allocationStrategy === "FEFO" ? "earliest-expiring" : "oldest-received"} eligible stock.</p>
                              </div>
                              {line.manualSplit && <button type="button" onClick={() => handleManualSplitToggle(line.id)} disabled={!canEditLines} className="min-h-11 shrink-0 rounded-lg border border-brand-navy bg-white px-2.5 text-xs font-bold text-brand-navy hover:bg-blue-50 disabled:opacity-50">Use fixed {allocationStrategy}</button>}
                            </div>
                            {!line.manualSplit && <div className="mt-2 grid gap-2">
                              <label className="grid gap-1 text-xs font-semibold text-slate-800">Select fixed location
                                <SearchableSelect aria-label={`Fixed ${allocationStrategy} location`} value={line.sourceBalanceId} onChange={(event) => handleSourceChange(line.id, event.target.value)} disabled={!canEditLines} className="min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 font-body text-sm text-slate-900 outline-hidden focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/15 disabled:bg-slate-100">
                                  <option value="">Select a location</option>
                                  {item.sources.map((source) => {
                                    const lotRank = allocationPlan?.lots.find((lot) => lot.lotId === source.lotId)?.rank;
                                    return <option key={source.balanceId} value={source.balanceId}>{source.locationLabel} · {allocationStrategy} #{lotRank ?? "—"} · Lot {source.lotNumber} · {availableBoxesForSource(source)} boxes · {receiptDetail(source.receivedAt, formatDateMedium, formatDateKey)}{lotRank === 1 ? " · Recommended" : " · Approval required"}</option>;
                                  })}
                                </SearchableSelect>
                              </label>
                              {(selectedSource ?? recommendedSource) && <div className="rounded-lg border border-blue-200 bg-white p-2.5 text-xs text-slate-800">
                                <p className="font-semibold">{(selectedSource ?? recommendedSource)?.locationLabel} · Lot {(selectedSource ?? recommendedSource)?.lotNumber}</p>
                                <p className="mt-1 text-sm text-slate-700">{receiptDetail((selectedSource ?? recommendedSource)?.receivedAt, formatDateMedium, formatDateKey)}</p>
                                <p className="mt-2 font-semibold">{selectedSource ? selectedAvailableBoxes : availableBoxesForSource(recommendedSource!)} boxes available · {fifoAllocations.reduce((sum, allocation) => sum + allocation.boxes, 0)} allocated</p>
                              </div>}
                            </div>}
                            {line.manualSplit && recommendedSource && <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 text-xs text-slate-800">
                              <p className="font-semibold">Recommended first: {recommendedSource.locationLabel} · Lot {recommendedSource.lotNumber}</p>
                              <p className="mt-1 text-sm text-slate-700">{receiptDetail(recommendedSource.receivedAt, formatDateMedium, formatDateKey)}</p>
                              <p className="mt-2 font-semibold">{availableBoxesForSource(recommendedSource)} boxes available</p>
                            </div>}
                          </section>
                        </div>
                      )}
                    </section>
                    {requestedBoxes !== null && allocatedBoxes < requestedBoxes && (
                      <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 font-body text-sm leading-5 text-amber-950">
                        {!line.manualSplit && selectedSource && requestedBoxes > selectedAvailableBoxes
                          ? `This location has ${selectedAvailableBoxes} boxes; ${totalAvailableBoxes} are available across FIFO/FEFO locations${requestedBoxes > totalAvailableBoxes ? `, leaving ${stockShortageBoxes} boxes short` : ""}. Keep the ${requestedBoxes}-box request and split across locations${stockShortageBoxes > 0 ? " or receive/locate more stock" : ""}.`
                          : requestedBoxes > totalAvailableBoxes
                            ? `Short ${requestedBoxes - allocatedBoxes} boxes: ${requestedBoxes} requested, ${totalAvailableBoxes} available. Add/receive stock or intentionally adjust the request.`
                            : `${requestedBoxes - allocatedBoxes} requested boxes still need a location. Add a location or complete the split.`}
                      </p>
                    )}
                    {requiresOverride && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-900 sm:col-span-2">
                      {item?.isPerishable ? "This selection bypasses the recommended FEFO stock." : "This selection bypasses the recommended FIFO stock."} Use the recommended allocation or request supervisor approval.
                    </p>}
          </fieldset>
          );
        })}
        <button type="button" disabled={!canEditLines} onClick={addLine} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-4 font-label text-sm font-bold text-brand-navy disabled:opacity-50">
          <PackagePlus size={16} aria-hidden="true" /> Add item line
        </button>
        {generationError && (
          <div role="alert" className="mt-3 flex w-full items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-900">
            <AlertCircle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-label text-sm font-bold">Pick List not created</p>
              <p className="mt-1 font-body text-sm leading-5">{generationError}</p>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-end justify-end gap-3">
          {overrideDetails.length > 0 ? (
            <div className="flex flex-wrap items-end justify-end gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div className="min-w-[260px] max-w-md">
                <p className="font-label text-xs font-bold text-amber-900">
                  {overrideDetails.length > 1 ? "Select only one alternate location per approval request." : "FIFO/FEFO override required"}
                </p>
                {overrideDetails.length === 1 && (
                  <input
                    value={overrideReason}
                    onChange={(event) => setOverrideReason(event.target.value)}
                    placeholder="Optional reason for choosing this location"
                    className="mt-2 h-10 w-full rounded-lg border border-amber-300 bg-white px-3 font-body text-xs text-slate-900 outline-hidden focus:border-brand-navy focus:ring-2 focus:ring-brand-navy/10"
                  />
                )}
              </div>
              <form action={overrideAction}>
                <input type="hidden" name="request" value={overrideRequest} />
                <input type="hidden" name="reason" value={overrideReason} />
                <PendingActionButton
                  pendingLabel="Sending…"
                  disabled={!overrideRequest}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-amber-600 px-5 font-label text-xs font-bold text-white shadow-xs hover:bg-amber-700 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
                >
                  Request Approval
                  <ChevronRight size={16} aria-hidden="true" />
                </PendingActionButton>
              </form>
            </div>
          ) : (
            <div className="flex flex-wrap items-end justify-end gap-3">
              {!request && generationBlocker && <p className="max-w-sm text-right font-body text-xs text-amber-700">{generationBlocker}</p>}
              {request && <form action={generateDirect} className="flex flex-wrap items-end gap-3">
                <ExpiryAcknowledgementFields lines={expiryReviewLines} />
                <input type="hidden" name="request" value={request} />
                <PendingActionButton pendingLabel="Generating…" className="min-h-11 rounded-xl bg-brand-navy px-5 font-label font-bold text-surface-white disabled:opacity-50">Generate Pick List</PendingActionButton>
              </form>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
