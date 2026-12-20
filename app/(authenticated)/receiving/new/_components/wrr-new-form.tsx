"use client";

// Create-WRR form body — header fields, expected lines, and actions.
//
// Split out from page.tsx (2026-08-19 user request) so Inventory Model
// selection can be shared client-side state between the header select and
// WrrLineItems' conditional Item Code label. Organization is a dropdown of
// real organizations (page.tsx fetches the list). PEZA Number and manual CIPL
// file attachment are not collected on this form.
//
// Traceability:
//   specs/07-incoming-receiving/design.md §5 (pre-receiving WRR design), §5.1
//     (expected line fields)
//   specs/04-services-and-infrastructure/design.md §10 (Supabase Storage
//     design — `cipl-documents` bucket, object path convention)

import { useCallback, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { SupplierPartyOption, WrrItemOption } from "@/lib/db/queries/items";
import { WrrLineItems, type ImportedWrrLine } from "./wrr-line-items";
import { AutosuggestSearchInput, type SearchSuggestion } from "@/components/ui/AutosuggestSearchInput";
import { CiPlImportModal } from "../../_components/CiPlImportModal";
import { ChevronDown, ExternalLink, FileSpreadsheet, PlusCircle, Search } from "@/components/ui/icons";
import { useOfflineStatus } from "@/lib/offline/provider";
import { saveWrrCreationDraft } from "../_actions";

const BUSINESS_ROLE_LABELS: Record<string, string> = {
  supplier: "Supplier",
  vendor: "Supplier",
  customer: "Customer",
  internal_supplies: "Internal Supplies",
  internal_warehouse: "Internal Supplies",
};

function getBusinessRoleLabel(party: SupplierPartyOption): string {
  return (party.roles ?? [])
    .map((role) => BUSINESS_ROLE_LABELS[role] ?? role)
    .filter(Boolean)
    .join(" / ") || "Organization";
}

function CreateWrrSubmitButton({ offline, disabled }: { offline: boolean; disabled: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={disabled || offline || pending}
      className="inline-flex h-11 items-center justify-center rounded-xl bg-brand-navy px-7 font-label text-label font-bold text-surface-white shadow-xs hover:bg-brand-navy/90 motion-safe:active:scale-[0.98] transition-all focus:outline-hidden focus:ring-2 focus:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-50"
    >
      {offline ? "Reconnect to create WRR" : pending ? "Creating WRR…" : "Create Staged WRR"}
    </button>
  );
}

interface WrrNewFormProps {
  action: (formData: FormData) => void;
  vendorParties: SupplierPartyOption[];
  itemOptions: WrrItemOption[];
  canEnrollItems?: boolean;
}

export function WrrNewForm({ action, vendorParties, itemOptions, canEnrollItems = false, initialDraft }: WrrNewFormProps & { initialDraft?: { id: string; payload: Record<string, string>; targetLineKey: string | null; resolvedItemId: string | null } }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [catalogItems, setCatalogItems] = useState(itemOptions);
  const [importedLines, setImportedLines] = useState<ImportedWrrLine[]>(() => {
    if (!initialDraft) return [];
    const count = Number(initialDraft.payload.lineCount) || 0;
    return Array.from({ length: count }, (_, index) => {
      const value = (name: string) => initialDraft.payload[`line_${index}_${name}`] ?? "";
      const itemId = value("itemId");
      return {
        itemId,
        sourceItemCode: value("sourceItemCode"),
        customerItemCode: value("customerItemCode"),
        description: value("itemDescription"),
        lotNumber: value("lotNumber"),
        mfgDate: value("manufactureDate"),
        expiryDate: value("expiryDate"),
        expectedQty: value("expectedQty"),
        sourceQuantity: value("sourceQuantity"),
        quantityUnit: value("sourceQuantityUnit") === "boxes" ? "boxes" as const : "units" as const,
        spq: value("sourceSpq"),
        packageCount: value("expectedCartonCount"),
        unitCbm: value("unitCbm"),
        uom: value("uom"),
        remarks: value("remarks"),
        disposition: "store" as const,
        itemWasMatched: value("importedLocked") === "true",
        isImportedSource: value("isImportedSource") === "true",
      };
    });
  });
  const shipmentDetailsHeadingRef = useRef<HTMLHeadingElement>(null);
  const [shipmentLineSuggestions, setShipmentLineSuggestions] = useState<SearchSuggestion[]>([]);
  const [unmappedLineNumbers, setUnmappedLineNumbers] = useState<number[]>([]);
  const [showAllUnmappedLines, setShowAllUnmappedLines] = useState(false);
  const [jumpToShipmentLine, setJumpToShipmentLine] = useState<((id: string) => void) | null>(null);
  const handleLineNavigationReady = useCallback(
    (suggestions: SearchSuggestion[], jump: (id: string) => void, unmapped: number[]) => {
      setShipmentLineSuggestions(suggestions);
      setJumpToShipmentLine(() => jump);
      setUnmappedLineNumbers(unmapped);
    },
    [],
  );
  useEffect(() => {
    if (!initialDraft?.resolvedItemId || !initialDraft.targetLineKey || !jumpToShipmentLine) return;
    const targetLineKey = initialDraft.targetLineKey;
    const timeout = window.setTimeout(() => jumpToShipmentLine(targetLineKey), 120);
    return () => window.clearTimeout(timeout);
  }, [initialDraft?.resolvedItemId, initialDraft?.targetLineKey, jumpToShipmentLine]);
  const [flowType, setFlowType] = useState(initialDraft?.payload.flowType ?? "");
  const [vendorPartyId, setVendorPartyId] = useState(initialDraft?.payload.vendorPartyId ?? "");
  const [vendorSearch, setVendorSearch] = useState(() => {
    const party = vendorParties.find((entry) => entry.id === initialDraft?.payload.vendorPartyId);
    return party ? `${party.code} — ${party.name}` : "";
  });
  const [isVendorOpen, setIsVendorOpen] = useState(false);
  const vendorSearchRef = useRef<HTMLDivElement>(null);

  // Reserved up front for the auto-parse modal's document context and the
  // deterministic imported-line flow.
  const [wrrId] = useState(() => initialDraft?.id ?? crypto.randomUUID());
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState("");
  const [showImportModal, setShowImportModal] = useState(false);
  // Storage path of the CIPL this form's lines were parsed from. Submitted
  // with the WRR so wrr_documents.cipl_file_url points at the source document
  // instead of the object being left unreferenced in the private bucket.
  const [ciplFileUrl, setCiplFileUrl] = useState<string | null>(initialDraft?.payload.ciplFileUrl || null);
  useEffect(() => {
    if (!initialDraft) return;
    for (const id of ["commercialInvoiceNo", "ipNumber", "mawbMblNumber"]) {
      const input = document.getElementById(id) as HTMLInputElement | null;
      const key = id === "commercialInvoiceNo" ? id : id;
      if (input) input.value = initialDraft.payload[key] ?? "";
    }
    setCiplFileUrl(initialDraft.payload.ciplFileUrl || null);
  }, [initialDraft]);
  const { connectivity } = useOfflineStatus();
  const offline = connectivity === "offline";

  async function handleEnrollImportedLine(lineIndex: number) {
    if (!formRef.current || savingDraft) return;
    setSavingDraft(true);
    setDraftError("");
    const formData = new FormData(formRef.current);
    const lineKey = `line-${lineIndex}`;
    const result = await saveWrrCreationDraft(wrrId, lineKey, formData);
    if (!result.ok) {
      setDraftError(result.error);
      setSavingDraft(false);
      return;
    }
    const line = importedLines[lineIndex];
    const params = new URLSearchParams({
      code: line?.sourceItemCode ?? "",
      organizationId: vendorPartyId,
      wrrDraftId: wrrId,
      wrrLineKey: lineKey,
    });
    router.push(`/master-data/items/new?${params.toString()}`);
  }

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (vendorSearchRef.current && !vendorSearchRef.current.contains(event.target as Node)) {
        setIsVendorOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredVendorParties = vendorParties.filter((party) => {
    const query = vendorSearch.trim().toLowerCase();
    return !query || `${party.code} ${party.name}`.toLowerCase().includes(query);
  });
  const selectedVendor = vendorParties.find((party) => party.id === vendorPartyId);
  const inheritedModel = selectedVendor?.defaultInventoryModel ?? "";

  return (
    <form ref={formRef} action={action} className="mt-6 space-y-6">
      {/* Client-generated WRR id */}
      <input type="hidden" name="id" value={wrrId} />
      <input type="hidden" name="ciplFileUrl" value={ciplFileUrl ?? ""} />

      {/* ── Top Option: Fast Intake via Auto-Parse CIPL (Excel / PDF) ── */}
      <div className="relative overflow-hidden rounded-2xl border border-blue-200/80 bg-linear-to-r from-blue-50/90 via-indigo-50/50 to-surface-white p-5 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-navy text-surface-white shadow-xs">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-heading text-title-sm font-bold text-brand-navy">
                  Auto-Parse Commercial Invoice / Packing List
                </h2>
              </div>
              <p className="mt-0.5 font-body text-body-xs text-text-grey">
                Upload an Excel spreadsheet (.xlsx, .csv) or PDF/image to automatically extract lines, quantities, and invoice references.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={!vendorPartyId}
              onClick={() => setShowImportModal(true)}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-label font-bold text-surface-white shadow-xs hover:bg-brand-navy/90 motion-safe:active:scale-[0.98] transition-all focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Auto-Parse Excel / PDF CIPL
            </button>
          </div>
        </div>

        {importedLines.length > 0 && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-2.5 text-xs font-medium text-emerald-900">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 font-bold"><span className="h-2 w-2 rounded-full bg-emerald-600" />{importedLines.length} line item(s) parsed and applied below from document</span>
              <button type="button" onClick={() => { setImportedLines([]); setCiplFileUrl(null); }} className="shrink-0 font-bold text-emerald-800 underline hover:text-emerald-950">Clear Parsed Lines</button>
            </div>
            {unmappedLineNumbers.length > 0 && <div role="group" className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Unmapped imported lines">
              <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold leading-4 text-red-700">{unmappedLineNumbers.length} Unmapped</span>
              {(showAllUnmappedLines ? unmappedLineNumbers : unmappedLineNumbers.slice(0, 5)).map((lineNumber) => <button key={lineNumber} type="button" onClick={() => jumpToShipmentLine?.(`line-${lineNumber - 1}`)} className="inline-flex min-h-8 items-center rounded-md border border-red-200 bg-surface-white px-2 text-xs font-semibold text-brand-navy hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600">Line {lineNumber}</button>)}
              {unmappedLineNumbers.length > 5 && <button type="button" onClick={() => setShowAllUnmappedLines((value) => !value)} aria-expanded={showAllUnmappedLines} className="min-h-8 px-2 text-xs font-semibold text-red-700 underline underline-offset-2">{showAllUnmappedLines ? "Show fewer" : `View all (${unmappedLineNumbers.length})`}</button>}
            </div>}
          </div>
        )}
      </div>

      {showImportModal && (
        <CiPlImportModal
          wrrId={wrrId}
          vendorPartyId={vendorPartyId}
          itemOptions={catalogItems}
          onCatalogRefresh={(items) => setCatalogItems((previous) => [
            ...previous.filter((item) => item.defaultSupplierPartyId !== vendorPartyId),
            ...items,
          ])}
          onClose={() => setShowImportModal(false)}
          onApply={(header, lines, ciplFilePath) => {
            if (header.ciplReference) {
              const ciplInput = document.getElementById("commercialInvoiceNo") as HTMLInputElement | null;
              if (ciplInput) ciplInput.value = header.ciplReference;
            }
            if (header.ipNumber) {
              const ipInput = document.getElementById("ipNumber") as HTMLInputElement | null;
              if (ipInput) ipInput.value = header.ipNumber;
            }
            if (header.mawbMbl) {
              const mawbInput = document.getElementById("mawbMblNumber") as HTMLInputElement | null;
              if (mawbInput) mawbInput.value = header.mawbMbl;
            }
            setImportedLines(lines.map((line) => ({ ...line, itemWasMatched: Boolean(line.itemId), isImportedSource: true })));
            setCiplFileUrl(ciplFilePath);
          }}
        />
      )}

      {/* Header section — clean card container */}
      <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-heading text-title-md font-bold text-on-surface">
              Header Information
            </h2>
            <p className="font-body text-body-xs text-text-grey">
              General commercial shipping references and source organization.
            </p>
          </div>
          {selectedVendor?.roles?.length && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-brand-navy border border-blue-200">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
              Role: {getBusinessRoleLabel(selectedVendor)}
            </span>
          )}
        </div>

        {/* 2-column balanced grid */}
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {/* Organization — dropdown of active receiving source parties */}
          <div className="grid grid-rows-[1.75rem_3rem_auto]">
            <div className="flex items-center">
              <label
                htmlFor="vendorPartyId"
                className="block font-label text-label text-text-grey"
              >
                Organization{" "}
                <span aria-hidden="true" className="text-brand-red">
                  *
                </span>
                <span className="sr-only">(required)</span>
              </label>
            </div>
            <p className="overflow-hidden pt-1 font-body text-xs leading-5 text-text-grey">Select the organization named on the CIPL; the relationship label identifies VMI Customer or Trading Supplier.</p>
            <div className="relative pt-1" ref={vendorSearchRef}>
              <input type="hidden" name="vendorPartyId" value={vendorPartyId} />
              <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-text-grey" />
              <input
                id="vendorPartyId"
                type="text"
                required
                disabled={vendorParties.length === 0}
                value={vendorSearch || (selectedVendor ? `${selectedVendor.code} — ${selectedVendor.name}` : "")}
                placeholder={vendorParties.length === 0 ? "No active organizations available" : "Search organization…"}
                onFocus={() => vendorParties.length > 0 && setIsVendorOpen(true)}
                onChange={(event) => {
                  setVendorSearch(event.target.value);
                  setVendorPartyId("");
                  setFlowType("");
                  setIsVendorOpen(true);
                }}
                className="h-11 w-full rounded-lg border border-slate-200 bg-surface-white pl-9 pr-9 font-body text-body-md text-on-surface disabled:cursor-not-allowed disabled:bg-surface-light-grey focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20"
              />
              <ChevronDown
                className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-grey transition-transform ${isVendorOpen ? "rotate-180" : ""}`}
              />
              {isVendorOpen && vendorParties.length > 0 && (
                <div className="absolute left-0 right-0 z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-outline-variant/40 bg-surface-white p-1 shadow-elevation-4">
                  {filteredVendorParties.length > 0 ? filteredVendorParties.map((party) => (
                    <button
                      key={`${party.id}:${party.relationship ?? "legacy"}`}
                      type="button"
                      onClick={() => {
                        if (vendorPartyId !== party.id) setImportedLines([]);
                        setVendorPartyId(party.id);
                        setVendorSearch(`${party.code} — ${party.name}`);
                        setIsVendorOpen(false);
                        if (party.defaultInventoryModel) {
                          setFlowType(party.defaultInventoryModel);
                        } else {
                          setFlowType("");
                        }
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left font-body text-body-sm text-on-surface hover:bg-slate-50 focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-brand-navy">{party.code}</span>
                        <span className="ml-2 truncate text-slate-700">— {party.name}</span>
                      </div>
                      {party.roles?.length && (
                        <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 border border-slate-200 shrink-0">
                          {getBusinessRoleLabel(party)}{party.relationship ? ` · ${party.relationship === "vmi_customer" ? "VMI" : party.relationship === "trading_customer" ? "Trading Customer" : "Trading Supplier"}` : ""}
                        </span>
                      )}
                    </button>
                  )) : (
                    <p className="px-3 py-3 font-body text-body-sm text-text-grey">No matching organizations.</p>
                  )}
                  <div className="border-t border-outline-variant/30 bg-[#F0F4FF] p-2.5">
                    <Link
                      href={`/master-data/parties/new${vendorSearch.trim() ? `?code=${encodeURIComponent(vendorSearch.trim())}` : ""}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex min-w-0 items-center justify-between gap-2 rounded-lg border border-brand-navy/30 bg-surface-white px-3 py-2 font-label text-label-xs font-bold text-brand-navy shadow-xs transition-colors hover:bg-brand-navy hover:text-surface-white"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <PlusCircle className="h-4 w-4 shrink-0 text-brand-royal-blue group-hover:text-surface-white" />
                        <span className="truncate">
                          {vendorSearch.trim() ? `+ Enroll "${vendorSearch.trim()}" in Master Data` : "+ Enroll New Organization in Master Data"}
                        </span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-text-grey group-hover:text-surface-white" />
                    </Link>
                  </div>
                </div>
              )}
            </div>
            {vendorParties.length === 0 && (
              <p className="mt-1 font-body text-body-sm text-status-held">
                No active organizations are available for receiving. Activate an organization with a receiving role before creating a WRR.
              </p>
            )}
          </div>

          {/* Inventory Model — inherited from the selected Organization */}
          <div className="grid grid-rows-[1.75rem_3rem_auto]">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="flowType"
                className="block font-label text-label text-text-grey"
              >
                Inventory Model{" "}
                <span aria-hidden="true" className="text-brand-red">
                  *
                </span>
                <span className="sr-only">(required)</span>
              </label>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                Inherited from organization
              </span>
            </div>
            <p className="overflow-hidden pt-1 font-body text-xs leading-5 text-text-grey">
              The Inventory Model is inherited from the organization&apos;s active receiving relationship and cannot be overridden here.
            </p>
            <div className={`flex h-11 items-center justify-between rounded-lg border px-3 font-body text-body-md ${inheritedModel ? "border-emerald-200 bg-emerald-50/60 text-on-surface" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
              <span>{inheritedModel === "vmi" ? "VMI (Consignment)" : inheritedModel === "trading" ? "Trading (Owned)" : inheritedModel === "supplies" ? "Supplies" : "Select an organization with one active receiving model"}</span>
              {inheritedModel && <span className="font-label text-xs font-bold uppercase tracking-wide text-emerald-700">Auto</span>}
            </div>
            <input type="hidden" id="flowType" name="flowType" value={inheritedModel} required />
          </div>

          {/* Commercial Invoice No — optional */}
          <div>
            <label
              htmlFor="commercialInvoiceNo"
              className="block font-label text-label text-text-grey"
            >
              Commercial Invoice No.
            </label>
            <input
              id="commercialInvoiceNo"
              name="commercialInvoiceNo"
                defaultValue={initialDraft?.payload.commercialInvoiceNo ?? ""}
              type="text"
              placeholder="CIPL / commercial invoice reference"
              className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            />
          </div>

          {/* IP Number — optional */}
          <div>
            <label
              htmlFor="ipNumber"
              className="block font-label text-label text-text-grey"
            >
              IP Number
            </label>
            <input
              id="ipNumber"
              name="ipNumber"
              defaultValue={initialDraft?.payload.ipNumber ?? ""}
              type="text"
              placeholder="Import permit number"
              className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            />
          </div>

          {/* MAWB/MBL Number — optional */}
          <div>
            <label
              htmlFor="mawbMblNumber"
              className="block font-label text-label text-text-grey"
            >
              MAWB / MBL Number
            </label>
            <input
              id="mawbMblNumber"
              name="mawbMblNumber"
              defaultValue={initialDraft?.payload.mawbMblNumber ?? ""}
              type="text"
              placeholder="Master Air Waybill / Bill of Lading number"
              className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            />
          </div>
        </div>
      </div>

      {/* Incoming Shipment Details section — clean matching card container */}
      <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-surface-white p-3 shadow-xs sm:p-5 lg:p-6">
        <div className="border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                ref={shipmentDetailsHeadingRef}
                tabIndex={-1}
                className="font-heading text-title-md font-bold text-on-surface focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-navy"
              >
                Incoming Shipment Details
              </h2>
              <p className="mt-1 font-body text-body-sm text-text-grey">
                At least one line is required. Specify the item, expected quantity, unit CBM, and UOM. Lot numbers are assigned during receiving.
              </p>
              {importedLines.length > 0 && unmappedLineNumbers.length === 0 && <p role="status" className="mt-2 text-xs font-medium text-emerald-800">All items mapped.</p>}
            </div>
            {shipmentLineSuggestions.length > 0 && (
              <AutosuggestSearchInput
                aria-label="Find selected shipment line"
                placeholder="Search selected item lines"
                suggestions={shipmentLineSuggestions}
                suggestionsLabel="Selected shipment lines"
                emptySuggestionsText="No selected item lines match."
                onSuggestionSelect={(suggestion) => jumpToShipmentLine?.(suggestion.id)}
                surface="floor"
                inputClassName="h-14 w-full rounded-xl border border-outline-variant bg-surface-white pl-10 pr-10 font-body text-base text-on-surface placeholder:text-text-grey focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20"
                containerClassName="w-full sm:max-w-sm"
              />
            )}
          </div>
        </div>
        <div>
          <WrrLineItems
            flowType={flowType}
            vendorPartyId={vendorPartyId}
            itemOptions={catalogItems}
            importedLines={importedLines}
            onRefresh={() => router.refresh()}
            onLineNavigationReady={handleLineNavigationReady}
            onEnrollItem={handleEnrollImportedLine}
            onImportedLinesChange={setImportedLines}
            canEnrollItems={canEnrollItems}
          />
        </div>
      </div>
      {draftError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{draftError}</p>}
      {savingDraft && <p role="status" className="text-sm text-text-grey">Saving WRR progress before opening item enrollment…</p>}

      {/* Form actions */}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <CreateWrrSubmitButton offline={offline} disabled={vendorParties.length === 0} />
        <button
          type="button"
          aria-label="Scroll to top"
          title="Scroll to top"
          onClick={() => {
            window.scrollTo({
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "auto"
                : "smooth",
              top: 0,
            });
          }}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-outline-variant bg-surface-white text-xl font-bold leading-none text-brand-navy hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
        >
          <span aria-hidden="true">↑</span>
        </button>
        <Link
          href="/receiving"
          className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-surface-white px-6 font-label text-label text-slate-700 transition-colors hover:bg-slate-50 focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
