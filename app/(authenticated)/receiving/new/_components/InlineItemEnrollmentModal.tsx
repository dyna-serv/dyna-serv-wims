"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import type { WrrItemOption } from "@/lib/db/queries/items";
import { createWrrItemAction, type ItemFormState } from "../../../master-data/items/_actions";

function itemUom(value: string): "piece" | "roll" | "meter" {
  const normalized = value.trim().toLowerCase();
  if (["roll", "rolls", "rl"].includes(normalized)) return "roll";
  if (["meter", "meters", "m"].includes(normalized)) return "meter";
  return "piece";
}

function InputField({
  id,
  label,
  name,
  defaultValue,
  value,
  onChange,
  required = false,
  type = "text",
  min,
  step,
  error,
}: {
  id: string;
  label: string;
  name: string;
  defaultValue: string;
  value?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  type?: string;
  min?: string;
  step?: string;
  error?: string;
}) {
  const errorId = `${id}-error`;
  return <label htmlFor={id} className="grid min-w-0 gap-1 text-xs font-semibold text-text-grey">
    <span>{label}{required && <span className="ml-1 text-status-held" aria-hidden="true">*</span>}</span>
    <input
      id={id}
      name={name}
      type={type}
      {...(value !== undefined ? { value } : { defaultValue })}
      onChange={onChange ? (event) => onChange(event.currentTarget.value) : undefined}
      required={required}
      min={min}
      step={step}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
      className="min-h-11 w-full min-w-0 rounded-lg border border-outline-variant/50 bg-surface-white px-3 text-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy"
    />
    {error && <span id={errorId} role="alert" className="font-normal text-status-held">{error}</span>}
  </label>;
}

export function InlineItemEnrollmentModal({
  open,
  flowType,
  organizationId,
  itemCode,
  customerItemCode,
  description,
  uom,
  spq,
  unitCbm,
  onCancel,
  onCreated,
}: {
  open: boolean;
  flowType: string;
  organizationId: string;
  itemCode: string;
  customerItemCode: string;
  description: string;
  uom: string;
  spq: string;
  unitCbm: string;
  onCancel: () => void;
  onCreated: (item: WrrItemOption) => void;
}) {
  const initialCode = /^(?:n\s*\/\s*a|na|none|unknown|not available|not applicable|[-–—]+)$/i.test(itemCode.trim()) ? "" : itemCode.trim();
  const [state, formAction, pending] = useActionState<ItemFormState, FormData>(createWrrItemAction, {});
  const [codeValue, setCodeValue] = useState(initialCode);
  const [selectedUom, setSelectedUom] = useState(() => itemUom(uom));
  const deliveredId = useRef<string | null>(null);

  useEffect(() => {
    const item = state.createdItem;
    if (!item || deliveredId.current === item.id) return;
    deliveredId.current = item.id;
    onCreated(item);
  }, [onCreated, state.createdItem]);

  const codeFieldName = flowType === "trading" ? "dsgcItemNumber" : flowType === "vmi" ? "supplierItemCode" : "code";
  const codeLabel = flowType === "trading" ? "DSGC item number" : flowType === "vmi" ? "Supplier item code" : "Item code";

  return <Modal
    isOpen={open}
    onClose={onCancel}
    title="Add item to Master Data"
    description="Complete the item details to map this WRR line."
    size="md"
    compactHeader
    showCloseButton={false}
    closeOnBackdropClick={!pending}
    closeOnEsc={!pending}
    className="max-h-[90dvh] sm:max-w-xl"
  >
    <form action={formAction} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
        <input type="hidden" name="defaultSupplierPartyId" value={organizationId} />
        {flowType !== "supplies" && <input type="hidden" name="code" value={codeValue} />}
        <input type="hidden" name="barcode" value={codeValue} />
        {flowType === "trading" && <input type="hidden" name="supplierItemCode" value="" />}
        {flowType !== "trading" && <input type="hidden" name="dsgcItemNumber" value="" />}
        <input type="hidden" name="currency" value="USD" />
        <input type="hidden" name="minReorderLevel" value="0" />
        <input type="hidden" name="isPerishable" value="false" />
        <input type="hidden" name="isActive" value="true" />

        {state.error && <p role="alert" className="rounded-lg border border-status-held/30 bg-status-held/10 px-3 py-2 text-sm text-status-held">{state.error}</p>}
        {state.fieldErrors?.defaultSupplierPartyId && <p role="alert" className="rounded-lg border border-status-held/30 bg-status-held/10 px-3 py-2 text-sm text-status-held">{state.fieldErrors.defaultSupplierPartyId}</p>}

        <div className="grid gap-3 sm:grid-cols-2">
          <InputField id="inline-item-code" label={codeLabel} name={codeFieldName} defaultValue={initialCode} value={codeValue} onChange={setCodeValue} required error={state.fieldErrors?.code} />
          <InputField id="inline-item-name" label="Item name" name="name" defaultValue={description} required error={state.fieldErrors?.name} />
          <InputField id="inline-customer-code" label="Customer part number" name="customerItemCode" defaultValue={customerItemCode} error={state.fieldErrors?.customerItemCode} />
          <label htmlFor="inline-uom" className="grid min-w-0 gap-1 text-xs font-semibold text-text-grey">
            <span>Unit of measure <span className="ml-1 text-status-held" aria-hidden="true">*</span></span>
            <select id="inline-uom" name="uom" value={selectedUom} onChange={(event) => setSelectedUom(itemUom(event.target.value))} className="min-h-11 w-full rounded-lg border border-outline-variant/50 bg-surface-white px-3 text-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy">
              <option value="piece">Piece</option><option value="roll">Roll</option><option value="meter">Meter</option>
            </select>
            {state.fieldErrors?.uom && <span role="alert" className="font-normal text-status-held">{state.fieldErrors.uom}</span>}
          </label>
          <InputField id="inline-spq" label="SPQ (standard package quantity)" name="spq" defaultValue={spq} required type="number" min="1" step="1" error={state.fieldErrors?.spq} />
          {selectedUom === "roll" && <InputField id="inline-spq-meter" label="SPQ meter" name="spqMeter" defaultValue="750" required type="number" min="0.0001" step="0.0001" error={state.fieldErrors?.spqMeter} />}
          <InputField id="inline-unit-cbm" label="Unit CBM (per carton)" name="volumeCbm" defaultValue={unitCbm} required type="number" min="0.0001" step="0.0001" error={state.fieldErrors?.volumeCbm} />
        </div>
        <label htmlFor="inline-item-description" className="grid gap-1 text-xs font-semibold text-text-grey">
          <span>Description</span>
          <textarea id="inline-item-description" name="description" defaultValue={description} rows={2} className="w-full rounded-lg border border-outline-variant/50 bg-surface-white px-3 py-2 text-sm font-normal text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy" />
          {state.fieldErrors?.description && <span role="alert" className="font-normal text-status-held">{state.fieldErrors.description}</span>}
        </label>
      </div>
      <div className="sticky bottom-0 flex shrink-0 justify-end gap-2 border-t border-border bg-surface-white p-3">
        <button type="button" onClick={onCancel} disabled={pending} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant px-4 text-sm font-semibold text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-60">Cancel</button>
        <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-navy px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-60">{pending ? "Saving item…" : "Save Item"}</button>
      </div>
    </form>
  </Modal>;
}
