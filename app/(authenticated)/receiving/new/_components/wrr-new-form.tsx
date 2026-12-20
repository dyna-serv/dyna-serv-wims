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
      className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-brand-navy px-5 font-label text-label font-semibold text-surface-white transition-colors hover:bg-brand-navy/90 motion-safe:active:scale-[0.98] focus:outline-hidden focus:ring-2 focus:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
    >
      {pending ? "Creating WRR…" : "Create Staged WRR"}
    </button>
  );
}

interface WrrNewFormProps {
  action: (formData: FormData) => void;
  vendorParties: SupplierPartyOption[];
  itemOptions: WrrItemOption[];
}

export function WrrNewForm({ action, vendorParties, itemOptions }: WrrNewFormProps) {
  const router = useRouter();
  const [catalogItems, setCatalogItems] = useState(itemOptions);
  const [shipmentLineSuggestions, setShipmentLineSuggestions] = useState<SearchSuggestion[]>([]);
  const [jumpToShipmentLine, setJumpToShipmentLine] = useState<((id: string) => void) | null>(null);
  const handleLineNavigationReady = useCallback(
    (suggestions: SearchSuggestion[], jump: (id: string) => void) => {
      setShipmentLineSuggestions(suggestions);
      setJumpToShipmentLine(() => jump);
    },
    [],
  );
  const [flowType, setFlowType] = useState("");
  const [vendorPartyId, setVendorPartyId] = useState("");
  const [vendorSearch, setVendorSearch] = useState("");
  const [isVendorOpen, setIsVendorOpen] = useState(false);
  const vendorSearchRef = useRef<HTMLDivElement>(null);

  // Reserved up front for the auto-parse modal's document context and the
  // deterministic imported-line flow.
  const [wrrId] = useState(() => crypto.randomUUID());
  const [showImportModal, setShowImportModal] = useState(false);
  const [importedLines, setImportedLines] = useState<ImportedWrrLine[]>([]);
  // Storage path of the CIPL this form's lines were parsed from. Submitted
  // with the WRR so wrr_documents.cipl_file_url points at the source document
  // instead of the object being left unreferenced in the private bucket.
  const [ciplFileUrl, setCiplFileUrl] = useState<string | null>(null);
  const { connectivity } = useOfflineStatus();
  const offline = connectivity === "offline";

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
    <form action={action} className="mt-5 space-y-5">
      {/* Client-generated WRR id */}
      <input type="hidden" name="id" value={wrrId} />
      <input type="hidden" name="ciplFileUrl" value={ciplFileUrl ?? ""} />

      {/* ── Top Option: Fast Intake via Auto-Parse CIPL (Excel / PDF) ── */}
      <section aria-labelledby="cipl-parse-heading" className="rounded-xl border border-border bg-surface-white p-4 sm:p-5">
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-navy text-surface-white">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="cipl-parse-heading" className="font-heading text-[18px] leading-6 font-semibold text-on-surface">
                  Auto-Parse Commercial Invoice / Packing List
                </h2>
              </div>
              <p className="mt-1 max-w-2xl font-body text-body-sm leading-5 text-text-grey">
                Choose an organization below first. Then upload an Excel, CSV, PDF, or image to fill invoice references and expected lines.
              </p>
            </div>
          </div>
          <div className="flex w-full shrink-0 flex-col gap-1 sm:w-auto">
            <button
              type="button"
              disabled={!vendorPartyId}
              onClick={() => setShowImportModal(true)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-navy px-4 font-label text-label font-semibold text-surface-white transition-colors hover:bg-brand-navy/90 motion-safe:active:scale-[0.98] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Auto-Parse Excel / PDF CIPL
            </button>
            {!vendorPartyId && <p className="font-body text-xs leading-4 text-text-grey sm:text-right">Select an organization below to enable</p>}
          </div>
        </div>

        {importedLines.length > 0 && (
          <div role="status" className="mt-3 flex flex-col items-start justify-between gap-2 rounded-lg border border-status-available/30 bg-status-available/10 px-3 py-2.5 text-sm text-on-surface sm:flex-row sm:items-center">
            <span className="flex items-center gap-1.5 font-bold">
              {importedLines.length} expected line(s) added below from the document
            </span>
            <button
              type="button"
              onClick={() => {
                setImportedLines([]);
                setCiplFileUrl(null);
              }}
              className="min-h-10 rounded px-2 font-semibold text-on-surface underline underline-offset-2 hover:bg-surface-light-grey"
            >
              Clear Parsed Lines
            </button>
          </div>
        )}
      </section>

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
            setImportedLines(lines);
            setCiplFileUrl(ciplFilePath);
          }}
        />
      )}

      {/* Header section — clean card container */}
      <section aria-labelledby="wrr-header-heading" className="rounded-xl border border-border bg-surface-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 id="wrr-header-heading" className="font-heading text-[18px] leading-6 font-semibold text-on-surface">
              Header Information
            </h2>
            <p className="mt-1 font-body text-body-sm leading-5 text-text-grey">
              General commercial shipping references and source organization.
            </p>
          </div>
          {selectedVendor?.roles?.length && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-on-surface">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
              Role: {getBusinessRoleLabel(selectedVendor)}
            </span>
          )}
        </div>

        {/* 2-column balanced grid */}
        <div className="mt-4 grid min-w-0 gap-x-5 gap-y-4 md:grid-cols-2">
          {/* Organization — dropdown of active receiving source parties */}
          <div className="min-w-0 space-y-2">
            <div className="flex items-center">
              <label
                htmlFor="vendorPartyId"
                className="block font-label text-label font-medium text-on-surface"
              >
                Organization{" "}
                <span aria-hidden="true" className="text-brand-red">
                  *
                </span>
                <span className="sr-only">(required)</span>
              </label>
            </div>
            <p className="font-body text-sm leading-5 text-text-grey">Choose the organization named on the CIPL.</p>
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
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left font-body text-body-sm text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-brand-navy">{party.code}</span>
                        <span className="ml-2 truncate text-on-surface">— {party.name}</span>
                      </div>
                      {party.roles?.length && (
                        <span className="ml-2 shrink-0 rounded-md border border-border bg-surface-light-grey px-2 py-0.5 text-xs font-semibold text-on-surface">
                          {getBusinessRoleLabel(party)}{party.relationship ? ` · ${party.relationship === "vmi_customer" ? "VMI" : party.relationship === "trading_customer" ? "Trading Customer" : "Trading Supplier"}` : ""}
                        </span>
                      )}
                    </button>
                  )) : (
                    <p className="px-3 py-3 font-body text-body-sm text-text-grey">No matching organizations.</p>
                  )}
                  <div className="border-t border-outline-variant/30 bg-surface-light-grey p-2.5">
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
          <div className="min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="flowType"
                className="block font-label text-label font-medium text-on-surface"
              >
                Inventory Model{" "}
                <span aria-hidden="true" className="text-brand-red">
                  *
                </span>
                <span className="sr-only">(required)</span>
              </label>
            </div>
            <p className="font-body text-sm leading-5 text-text-grey">
              Inherited from the organization&apos;s active receiving relationship.
            </p>
            <div className={`flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 py-2 font-body text-body-md ${inheritedModel ? "border-status-available/30 bg-status-available/10 text-on-surface" : "border-status-pending/40 bg-status-pending/10 text-on-surface"}`}>
              <span>{inheritedModel === "vmi" ? "VMI (Consignment)" : inheritedModel === "trading" ? "Trading (Owned)" : inheritedModel === "supplies" ? "Supplies" : "Select an organization with one active receiving model"}</span>
              {inheritedModel && <span className="font-label text-xs font-semibold text-text-grey">Inherited</span>}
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
              type="text"
              placeholder="Master Air Waybill / Bill of Lading number"
              className="mt-1 h-11 w-full rounded-lg border border-slate-200 bg-surface-white px-3 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            />
          </div>
        </div>
      </section>

      {/* Incoming Shipment Details section — clean matching card container */}
      <section aria-labelledby="wrr-lines-heading" className="min-w-0 space-y-4 rounded-xl border border-border bg-surface-white p-4 sm:p-5">
        <div className="border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="wrr-lines-heading" className="font-heading text-[18px] leading-6 font-semibold text-on-surface">
                Incoming Shipment Details
              </h2>
              <p className="mt-1 max-w-3xl font-body text-body-sm leading-5 text-text-grey">
                Add each expected item, quantity, carton volume, and unit of measure. Lot numbers are recorded during physical receiving.
              </p>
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
          />
        </div>
      </section>

      {/* Form actions */}
      <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:gap-3">
        <CreateWrrSubmitButton offline={offline} disabled={vendorParties.length === 0} />
        <Link
          href="/receiving"
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border bg-surface-white px-5 font-label text-label font-medium text-on-surface transition-colors hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy sm:w-auto"
        >
          Cancel
        </Link>
        {offline && <p role="status" className="font-body text-sm leading-5 text-status-pending sm:ml-auto">Reconnect before creating the staged WRR.</p>}
      </div>
    </form>
  );
}
