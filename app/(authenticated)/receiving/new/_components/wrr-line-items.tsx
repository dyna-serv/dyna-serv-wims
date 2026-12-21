"use client";

import { SearchableSelect } from "@/components/ui/SearchableSelect";

// WRR line items — dynamic list of expected line inputs.
//
// Traceability:
//   specs/07-incoming-receiving/design.md §5.1 — expected line fields
//   specs/07-incoming-receiving/requirements.md R1.3 — expectedQty,
//     UOM, unit_cbm, disposition required per line
//   specs/00-steering/ui-ux-design-plan.md §9 (forms), §3 (touch targets h-11)
//
// Manages a stateful array of lines. Each line is rendered as a group of
// form inputs named `line_N_fieldName`. A hidden `lineCount` input tells the
// server action how many lines to parse. The disposition is submitted as `store`.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown } from "@/components/ui/icons";
import type { WrrItemOption } from "@/lib/db/queries/items";
import { exactCartonCount } from "@/lib/inventory/quantities";
import { filterReceivingItemOptions } from "@/lib/receiving/item-selection";
import { DatePickerField } from "@/components/ui/DatePickerField";
import { ItemSearchCombobox } from "./ItemSearchCombobox";
import type { SearchSuggestion } from "@/components/ui/AutosuggestSearchInput";

export interface ImportedWrrLine {
  itemId: string;
  sourceItemCode?: string;
  customerItemCode: string;
  description?: string;
  lotNumber: string;
  mfgDate: string;
  expiryDate: string;
  expectedQty: string;
  packageCount?: string;
  unitCbm?: string;
  uom: string;
  remarks: string;
  disposition: "store" | "inspect";
}

interface LineState {
  cartonQty: string;
  lotNumber: string;
  sourceItemCode: string;
  expectedQty: string;
  unitCbm: string;
  uom: string;
  itemCode: string;
  itemDescription: string;
  customerItemCode: string;
  manufactureDate: string;
  expiryDate: string;
  remarks: string;
  itemId: string;
  disposition: "store" | "inspect";
}

const EMPTY_LINE: LineState = {
  cartonQty: "",
  lotNumber: "",
  sourceItemCode: "",
  expectedQty: "",
  unitCbm: "",
  uom: "",
  itemCode: "",
  itemDescription: "",
  customerItemCode: "",
  manufactureDate: "",
  expiryDate: "",
  remarks: "",
  itemId: "",
  disposition: "store",
};

const STANDARD_UOM_OPTIONS = [
  { value: "piece", label: "PIECE" },
  { value: "roll", label: "ROLL" },
  { value: "meter", label: "METER" },
] as const;

function itemCodeLabel(flowType: string): string {
  return flowType === "trading" ? "DSGC Item Number" : "Item Code";
}

export function WrrLineItems({
  flowType,
  vendorPartyId,
  itemOptions,
  importedLines,
  onRefresh,
  onLineNavigationReady,
}: {
  flowType: string;
  vendorPartyId: string;
  itemOptions: WrrItemOption[];
  importedLines?: ImportedWrrLine[];
  onRefresh?: () => void;
  onLineNavigationReady?: (suggestions: SearchSuggestion[], jump: (id: string) => void) => void;
}) {
  const [lines, setLines] = useState<LineState[]>([{ ...EMPTY_LINE }]);
  const codeFor = useCallback((item: WrrItemOption): string => {
    return flowType === "trading"
      ? (item.dsgcItemNumber ?? item.code)
      : (item.supplierItemCode ?? item.code);
  }, [flowType]);

  // Handle imported document lines automatically
  useEffect(() => {
    if (importedLines && importedLines.length > 0) {
      const mapped: LineState[] = importedLines.map((imp) => {
        const item = itemOptions.find((candidate) => candidate.id === imp.itemId);
        return {
          cartonQty: imp.packageCount || (item ? String(exactCartonCount(Number(imp.expectedQty), item.spq) ?? "") : ""),
          lotNumber: imp.lotNumber || "",
          sourceItemCode: imp.sourceItemCode || "",
          expectedQty: imp.expectedQty || "",
          unitCbm: imp.unitCbm || (item ? item.volumeCbm : "0.001"),
          // Once an enrolled item is known, its UOM is authoritative. The
          // imported CIPL value is only a fallback for unresolved items.
          uom: item ? item.uom.toLowerCase() : (imp.uom || "BOX").toLowerCase(),
          itemCode: item
            ? flowType === "trading"
              ? (item.dsgcItemNumber ?? item.code)
              : (item.supplierItemCode ?? item.code)
            : (imp.sourceItemCode ?? ""),
          itemDescription: item ? (item.description?.trim() || item.name) : (imp.description || ""),
          customerItemCode: imp.customerItemCode || (item ? (item.customerItemCode ?? "") : ""),
          manufactureDate: imp.mfgDate || "",
          expiryDate: imp.expiryDate || "",
          remarks: imp.remarks || "",
          itemId: imp.itemId || "",
          disposition: imp.disposition || "store",
        };
      });
      setLines(mapped);
    }
  }, [importedLines, itemOptions, flowType]);

  // Never retain a selection from a different organization when vendor changes manually,
  // unless imported lines were just applied.
  useEffect(() => {
    if (!importedLines || importedLines.length === 0) {
      setLines((prev) => prev.map((line) => ({
        ...line,
        itemId: "",
        itemCode: "",
        itemDescription: "",
        customerItemCode: "",
        unitCbm: "",
        uom: "",
        expiryDate: "",
      })));
    }
  }, [vendorPartyId, importedLines]);

  // Keep item-derived values aligned when the operator changes the inventory
  // model (the display code can change between supplier and DSGC fields) or
  // when the catalog finishes loading after the form has mounted. This also
  // repairs imported lines once their enrolled item is available.
  useEffect(() => {
    setLines((prev) => prev.map((line) => {
      const item = itemOptions.find((candidate) => candidate.id === line.itemId);
      if (!item) return line;
      return {
        ...line,
        cartonQty: line.cartonQty || String(exactCartonCount(Number(line.expectedQty), item.spq) ?? ""),
        itemCode: codeFor(item),
        itemDescription: item.description?.trim() || item.name,
        customerItemCode: item.customerItemCode ?? "",
        uom: item.uom.toLowerCase(),
        unitCbm: item.volumeCbm,
        expectedQty: line.expectedQty,
      };
    }));
  }, [codeFor, importedLines, itemOptions]);

  const availableItems = filterReceivingItemOptions(itemOptions, vendorPartyId);

  const lineSuggestions = useMemo<SearchSuggestion[]>(
    () => lines.flatMap((line, index) => {
      if (!line.itemId) return [];
      return [{
        id: `line-${index}`,
        label: `Line ${index + 1} · ${line.itemCode || "Selected item"}`,
        description: line.itemDescription,
      }];
    }),
    [lines],
  );
  const jumpToLine = useCallback((id: string) => {
    const target = document.querySelector<HTMLElement>(`[data-wrr-line="${id}"]`);
    if (!target) return;
    target.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "center",
    });
    target.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    onLineNavigationReady?.(lineSuggestions, jumpToLine);
  }, [lineSuggestions, onLineNavigationReady, jumpToLine]);

  function chooseItem(index: number, itemId: string) {
    const item = availableItems.find((candidate) => candidate.id === itemId);
    if (!item) return;
    setLines((prev) => prev.map((line, i) => i === index ? {
      ...line,
      cartonQty: line.cartonQty || String(exactCartonCount(Number(line.expectedQty), item.spq) ?? ""),
      itemId: item.id,
      itemCode: codeFor(item),
      itemDescription: item.description?.trim() || item.name,
      customerItemCode: item.customerItemCode ?? "",
      uom: item.uom.toLowerCase(),
      unitCbm: item.volumeCbm,
      expectedQty: line.expectedQty,
      expiryDate: item.isPerishable ? line.expiryDate : "",
    } : line));
  }

  function editItemCode(index: number, _value: string) {
    setLines((prev) => prev.map((line, i) => i === index ? {
      ...line,
      itemId: "",
      // Search text is not an enrolled item code and is never written to WRR.
      itemCode: "",
      itemDescription: "",
      customerItemCode: "",
      unitCbm: "",
      uom: "",
      expiryDate: "",
    } : line));
  }

  function addLine() {
    setLines((prev) => [...prev, { ...EMPTY_LINE }]);
  }

  function removeLine(index: number) {
    setLines((prev) => prev.filter((_, i) => i !== index));
  }

  function updateLine(index: number, field: keyof LineState, value: string) {
    setLines((prev) =>
      prev.map((line, i) =>
        i === index ? { ...line, [field]: value } : line
      )
    );
  }

  function updateCartonQty(index: number, value: string) {
    setLines((prev) => prev.map((line, i) => {
      if (i !== index) return line;
      const item = itemOptions.find((candidate) => candidate.id === line.itemId);
      const cartons = Number(value);
      return {
        ...line,
        cartonQty: value,
        expectedQty: item && Number.isInteger(cartons) && cartons > 0
          ? String(cartons * item.spq)
          : "",
      };
    }));
  }

  return (
    <div className="space-y-4">
      {/* Hidden lineCount — consumed by the server action to know how many lines to parse */}
      <input type="hidden" name="lineCount" value={lines.length} />

      {lines.map((line, index) => {
        const isImported = Boolean(importedLines && importedLines.length > 0 && line.itemId);
        const selectedItem = itemOptions.find((item) => item.id === line.itemId);
        const isPerishable = Boolean(selectedItem?.isPerishable);
        return (
          <div
            key={index}
            data-wrr-line={`line-${index}`}
            tabIndex={-1}
            className="min-w-0 space-y-4 rounded-2xl border border-slate-200/80 bg-surface-light-grey/50 p-3 shadow-xs focus:outline-2 focus:outline-offset-2 focus:outline-brand-navy sm:p-4"
          >
            {/* Line Card Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 pb-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-navy font-mono text-xs font-bold text-surface-white">
                  {index + 1}
                </span>
                <span className="font-heading text-sm font-bold text-on-surface">
                  Line {index + 1}
                </span>
                {isImported && (
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-label text-label-xs font-semibold text-brand-navy border border-blue-200">
                    Auto-populated from CIPL (Locked)
                  </span>
                )}
              </div>
              {lines.length > 1 && !isImported && (
                <button
                  type="button"
                  onClick={() => removeLine(index)}
                  className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-rose-50 px-3 font-label text-label-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors focus:outline-hidden focus:ring-2 focus:ring-rose-500"
                >
                  Remove Line
                </button>
              )}
            </div>

            <input type="hidden" name={`line_${index}_itemId`} value={line.itemId} />
            <input type="hidden" name={`line_${index}_itemCode`} value={line.itemCode} />
            <input type="hidden" name={`line_${index}_sourceItemCode`} value={line.sourceItemCode} />
            <input type="hidden" name={`line_${index}_lotNumber`} value={line.lotNumber} />
            <input type="hidden" name={`line_${index}_expectedCartonCount`} value={line.cartonQty} />
            <input type="hidden" name={`line_${index}_disposition`} value="store" />

            {/* Let fields wrap according to the space inside the form card. */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-start gap-4">
              {/* Col 1: Item Code (Combobox) */}
              <div>
                <label htmlFor={`line-${index}-itemCode`} className="block font-label text-label text-text-grey">
                  {itemCodeLabel(flowType)} <span aria-hidden="true" className="text-brand-red">*</span>
                </label>
                <div className="mt-1">
                  <ItemSearchCombobox
                    index={index}
                    label={itemCodeLabel(flowType)}
                    flowType={flowType}
                    vendorPartyId={vendorPartyId}
                    availableItems={availableItems}
                    selectedItemId={line.itemId}
                    selectedItemCode={line.itemCode}
                    selectedItemDescription={line.itemDescription}
                    onSelectItem={(item) => chooseItem(index, item.id)}
                    onInputValueChange={(value) => editItemCode(index, value)}
                    onRefresh={onRefresh}
                    disabled={isImported}
                  />
                </div>
              </div>

              {/* Col 2: Item Description (Auto-filled) */}
              <div>
                <label htmlFor={`line-${index}-itemDescription`} className="block font-label text-label text-text-grey">
                  Item Description
                </label>
                <textarea
                  id={`line-${index}-itemDescription`}
                  value={line.itemDescription}
                  readOnly
                  rows={2}
                  placeholder="Auto-filled from item selection"
                  className="mt-1 min-h-11 w-full resize-y rounded-lg border border-slate-200 bg-surface-light-grey px-3 py-2 font-body text-body-md text-on-surface placeholder:text-status-neutral"
                />
              </div>

              {/* Col 3: Customer Item Code */}
              <div>
                <label htmlFor={`line-${index}-customerItemCode`} className="block font-label text-label text-text-grey">
                  Customer Item Code
                </label>
                <input
                  id={`line-${index}-customerItemCode`}
                  name={`line_${index}_customerItemCode`}
                  value={line.customerItemCode}
                  onChange={(e) => updateLine(index, "customerItemCode", e.target.value)}
                  placeholder="Customer SKU / reference"
                  className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                />
              </div>
            </div>

            {/* Row 2: Expected lot and dates */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-start gap-4">
              <div>
                <label htmlFor={`line-${index}-lotNumber`} className="block font-label text-label text-text-grey">Expected Lot Number (CIPL)</label>
                <input id={`line-${index}-lotNumber`} value={line.lotNumber} readOnly={isImported} onChange={(e) => updateLine(index, "lotNumber", e.target.value)} placeholder="Not supplied" className={`mt-1 h-11 w-full rounded-lg border border-slate-200 px-3 font-body text-body-md text-on-surface ${isImported ? "bg-slate-100" : "bg-surface-white"}`} />
                <p className="mt-1 font-body text-body-sm text-text-grey">Expected lot only; it does not define pallet contents.</p>
              </div>
              {/* Col 1: Manufacturing Date */}
              <div>
                <label id={`line-${index}-manufactureDate-label`} htmlFor={`line-${index}-manufactureDate`} className="block font-label text-label text-text-grey">
                  Manufacturing Date
                </label>
                <DatePickerField
                  id={`line-${index}-manufactureDate`}
                  labelId={`line-${index}-manufactureDate-label`}
                  fitViewport
                  name={`line_${index}_manufactureDate`}
                  value={line.manufactureDate}
                  onChange={(value) => updateLine(index, "manufactureDate", value)}
                />
              </div>

              {/* Col 2: Expiry Date — mandatory for perishable items */}
              <div>
                <label id={`line-${index}-expiryDate-label`} htmlFor={`line-${index}-expiryDate`} className="block font-label text-label text-text-grey">
                  Expiry Date {isPerishable && <span aria-hidden="true" className="text-brand-red">*</span>}
                </label>
                <DatePickerField
                  id={`line-${index}-expiryDate`}
                  labelId={`line-${index}-expiryDate-label`}
                  fitViewport
                  name={`line_${index}_expiryDate`}
                  value={line.expiryDate}
                  required={isPerishable}
                  onChange={(value) => updateLine(index, "expiryDate", value)}
                />
                {isPerishable && <p className="mt-1 text-xs text-status-warning">Required for perishable inventory.</p>}
              </div>

              {/* Col 3: Remarks */}
              <div>
                <label htmlFor={`line-${index}-remarks`} className="block font-label text-label text-text-grey">
                  Remarks
                </label>
                <input
                  id={`line-${index}-remarks`}
                  name={`line_${index}_remarks`}
                  value={line.remarks}
                  onChange={(e) => updateLine(index, "remarks", e.target.value)}
                  type="text"
                  placeholder="Optional receiving or CIPL note"
                  className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                />
              </div>
            </div>

            {/* Row 3: Pre-alert quantities and packaging validation */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] items-start gap-4">
              {/* Col 1: CIPL carton quantity, with total units derived from SPQ */}
              <div>
                {selectedItem ? (
                  <>
                    <label htmlFor={`line-${index}-cartonQty`} className="block font-label text-label text-text-grey">Expected Cartons / Packages (CIPL)</label>
                    <input
                      id={`line-${index}-cartonQty`}
                      type="number"
                      min="1"
                      step="1"
                      value={line.cartonQty}
                      readOnly={isImported}
                      onChange={(e) => updateCartonQty(index, e.target.value)}
                      className={`mt-1 h-11 w-full rounded-lg border border-slate-200 px-3 font-mono text-mono-md text-on-surface ${isImported ? "cursor-not-allowed bg-slate-100" : "bg-surface-white"}`}
                    />
                    <input type="hidden" name={`line_${index}_expectedQty`} value={line.expectedQty} />
                    <p className="mt-1 font-body text-body-sm text-text-grey">
                      {line.cartonQty
                        ? `${line.expectedQty} total units (${line.cartonQty} cartons × SPQ ${selectedItem.spq}).`
                        : `Total units are calculated from cartons × SPQ ${selectedItem.spq}.`}
                    </p>
                  </>
                ) : (
                  <>
                    <label htmlFor={`line-${index}-expectedQty`} className="block font-label text-label text-text-grey">
                      Expected Qty (Total Units) <span aria-hidden="true" className="text-brand-red">*</span>
                    </label>
                    <input
                      id={`line-${index}-expectedQty`}
                      name={`line_${index}_expectedQty`}
                      type="number"
                      required
                      min="1"
                      step="1"
                      value={line.expectedQty}
                      onChange={(e) => updateLine(index, "expectedQty", e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-surface-white px-3 font-mono text-mono-md text-on-surface"
                    />
                    <p className="mt-1 font-body text-body-sm text-text-grey">
                      Total base units from the CIPL/WRR.
                    </p>
                  </>
                )}
              </div>

              {/* Col 2: SPQ reconciliation only; labels are created per pallet at receiving. */}
              <div>
                <label className="block font-label text-label text-text-grey">Expected Total Units</label>
                <div aria-live="polite" className="mt-1 flex h-11 items-center rounded-lg border border-outline-variant/40 bg-surface-white px-3 font-mono text-mono-md text-on-surface">{line.expectedQty || "Resolve item and SPQ"}</div>
                <p className="mt-1 font-body text-body-sm text-text-grey">
                  {selectedItem ? `${line.cartonQty || "0"} cartons × SPQ ${selectedItem.spq}.` : "Select an enrolled item to validate total units against SPQ."}
                </p>
              </div>

              {/* Col 3: Unit CBM */}
              <div>
                <label htmlFor={`line-${index}-unitCbm`} className="block font-label text-label text-text-grey">
                  Unit CBM (Per Carton) <span aria-hidden="true" className="text-brand-red">*</span>
                </label>
                <input
                  id={`line-${index}-unitCbm`}
                  name={`line_${index}_unitCbm`}
                  type="number"
                  required
                  min="0.0001"
                  step="0.0001"
                  readOnly={isImported}
                  value={line.unitCbm}
                  onChange={(e) => updateLine(index, "unitCbm", e.target.value)}
                  placeholder="0.0000"
                  className={`mt-1 h-11 w-full rounded-lg border border-slate-200 px-3 font-mono text-mono-md text-on-surface placeholder:font-body placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy ${
                    isImported ? "bg-slate-100 cursor-not-allowed" : "bg-surface-white"
                  }`}
                />
                <p className="mt-1 font-body text-body-sm text-text-grey">
                  Cubic meter volume per carton
                </p>
              </div>

              {/* Col 4: UOM */}
              <div>
                <label htmlFor={`line-${index}-uom`} className="block font-label text-label text-text-grey">
                  UOM <span aria-hidden="true" className="text-brand-red">*</span>
                </label>
                <div className="relative mt-1">
                  <SearchableSelect
                    id={`line-${index}-uom`}
                    name={line.itemId || isImported ? undefined : `line_${index}_uom`}
                    required
                    disabled={Boolean(line.itemId) || isImported}
                    value={line.uom}
                    onChange={(e) => updateLine(index, "uom", e.target.value)}
                    className={`h-11 w-full appearance-none rounded-lg border border-slate-200 px-3 pr-10 font-body text-body-md text-on-surface focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20 ${
                      line.itemId || isImported ? "cursor-not-allowed bg-slate-100" : "bg-surface-white"
                    }`}
                  >
                    {!line.uom && <option value="">Select UOM…</option>}
                    {line.uom && !STANDARD_UOM_OPTIONS.some((option) => option.value === line.uom) && (
                      <option value={line.uom}>{line.uom.toUpperCase()} (current)</option>
                    )}
                    {STANDARD_UOM_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </SearchableSelect>
                  {(line.itemId || isImported) && <input type="hidden" name={`line_${index}_uom`} value={line.uom} />}
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-grey" aria-hidden="true" />
                </div>
                <p className="mt-1 font-body text-body-sm text-text-grey">
                  {line.itemId ? "Inherited from enrolled item" : "Standard unit of measure"}
                </p>
              </div>
            </div>
          </div>
        );
      })}

      {/* Add Line button */}
      <button
        type="button"
        onClick={addLine}
        className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-surface-white px-5 font-label text-label font-bold text-brand-navy hover:bg-slate-50 transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-navy shadow-xs"
      >
        + Add Another Line
      </button>
    </div>
  );
}
