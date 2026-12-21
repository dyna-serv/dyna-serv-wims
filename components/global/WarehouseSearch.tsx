"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, ScanLine } from "@/components/ui/icons";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";
import { getBarcodeSuggestions, verifyBarcodeAction, type ScanVerificationResult } from "@/lib/actions/scanner";
import { FilterSearchInput } from "@/components/ui";
import { Modal, ModalBody } from "@/components/ui/Modal";
import type { SearchSuggestion } from "@/components/ui/AutosuggestSearchInput";
import { ItemLookupPanel } from "@/components/dashboard/ItemLookupPanel";

export function WarehouseSearchDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<ScanVerificationResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [lookupItemId, setLookupItemId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsUnavailable, setSuggestionsUnavailable] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 639px)");
    const updateViewport = () => setIsMobile(mediaQuery.matches);
    updateViewport();
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    const query = value.trim();
    if (!isOpen || query.length < 2) {
      setSuggestions([]);
      setSuggestionsLoading(false);
      setSuggestionsUnavailable(false);
      return;
    }
    let active = true;
    setSuggestionsLoading(true);
    setSuggestionsUnavailable(false);
    const timer = window.setTimeout(() => {
      void getBarcodeSuggestions(query).then((nextSuggestions) => {
        if (!active) return;
        setSuggestions(nextSuggestions ?? []);
        setSuggestionsUnavailable(nextSuggestions === null);
        setSuggestionsLoading(false);
      });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, value]);

  async function verify(code: string) {
    const cleanCode = code.trim();
    if (!cleanCode || isVerifying) return;
    setValue(cleanCode);
    setIsVerifying(true);
    setResult(null);
    try {
      const nextResult = await verifyBarcodeAction(cleanCode);
      setResult(nextResult);
      if (nextResult.success && nextResult.data?.type === "item") {
        setIsScannerOpen(false);
        setLookupItemId(nextResult.data.id);
        onClose();
      }
    } finally {
      setIsVerifying(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void verify(value);
  }

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={() => { setIsScannerOpen(false); onClose(); }}
        title="Warehouse search"
        description="Find an item, lot, or location"
        size="md"
      >
        <ModalBody className="space-y-4">
          <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
            <div className="min-w-0 flex-1">
              <FilterSearchInput
                autoFocus={isOpen}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="Search item, lot, or location"
                aria-label="Search item, lot, or location"
                maxLength={100}
                suggestions={suggestions}
                suggestionsLoading={suggestionsLoading}
                suggestionsUnavailable={suggestionsUnavailable}
                onSuggestionSelect={(suggestion) => void verify(suggestion.label)}
                suggestionsLabel="Warehouse lookup suggestions"
                onClear={() => { setValue(""); setResult(null); }}
              />
            </div>
            <button
              type="submit"
              disabled={isVerifying || !value.trim()}
              className="min-h-11 shrink-0 rounded-lg bg-primary px-4 font-label text-[14px] font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isVerifying ? "Searching" : "Search"}
            </button>
          </form>

          {isMobile && (
            <div className="space-y-3">
              <button
                type="button"
                aria-expanded={isScannerOpen}
                onClick={() => setIsScannerOpen((open) => !open)}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface px-3 font-label text-[14px] font-semibold text-on-surface transition-colors hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-primary"
              >
                <ScanLine size={17} aria-hidden="true" />
                {isScannerOpen ? "Close scanner" : "Scan QR code"}
              </button>
              {isScannerOpen && <MobileQRScanner onScan={(code) => void verify(code)} />}
            </div>
          )}

          {result && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 font-body text-[14px] leading-5 ${result.success ? "border-status-available/30 bg-status-available/10 text-on-surface" : "border-status-held/30 bg-status-held/10 text-on-surface"}`}
              role="status"
            >
              {result.success
                ? <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                : <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />}
              <span>{result.message}</span>
            </div>
          )}
        </ModalBody>
      </Modal>
      {lookupItemId && <ItemLookupPanel itemId={lookupItemId} onClose={() => setLookupItemId(null)} />}
    </>
  );
}
