"use client";

import React, { useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CloudOff,
  PlusCircle,
  ScanLine,
  Search,
  X,
  XCircle,
  type LucideIcon,
} from "@/components/ui/icons";

interface ScanDiscrepancyModalProps {
  isOpen: boolean;
  onClose: () => void;
  scannedBarcode?: string;
  reason?: string;
  contextType: "receiving" | "dispatch" | "transfer";
  contextRef?: string;
}

function reasonIcon(reasonCode: string): LucideIcon {
  switch (reasonCode) {
    case "wrong_item":
    case "wrong_lot":
    case "no_match":
    case "duplicate_unit_scan":
    case "duplicate":
      return XCircle;
    case "unknown_item":
    case "pick_not_completed":
    case "invalid_status":
    case "physical_pallet_receiving_active":
      return Ban;
    case "offline":
    case "offline_blocked":
      return CloudOff;
    default:
      return AlertTriangle;
  }
}

export function ScanDiscrepancyModal({
  isOpen,
  onClose,
  scannedBarcode,
  reason = "unknown_error",
  contextType,
  contextRef,
}: ScanDiscrepancyModalProps) {
  const primaryRef = useRef<HTMLButtonElement>(null);

  const dismiss = useCallback(() => {
    onClose();
    document.getElementById("scan-flow-input")?.focus();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    primaryRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, dismiss]);

  if (!isOpen) return null;

  const getDetails = (reasonCode: string) => {
    switch (reasonCode) {
      case "expiry_acknowledgement_required":
        return {
          title: "Expiry Review Required",
          description: "This dispatch includes past-expiry material allowed by its item policy, but the current review was not acknowledged.",
          recommendation: "Review the listed lots and expiry dates, enter a reason, and confirm dispatch again.",
          canEnroll: false,
        };
      case "expiry_review_stale":
        return {
          title: "Expiry Review Changed",
          description: "The date, item policy, or dispatch allocation changed after this review was shown.",
          recommendation: "Refresh this Pick List, review the affected material again, and confirm with a new acknowledgement.",
          canEnroll: false,
        };
      case "unknown_item":
        return {
          title: "Unregistered Item Barcode",
          description: "This barcode isn't a registered item.",
          recommendation: "Enroll this item in Master Data or verify if the vendor used an internal part number.",
          canEnroll: true,
        };
      case "physical_pallet_receiving_active":
        return {
          title: "Physical Pallet Receiving Started",
          description: "This WRR has staged or placed physical pallets, so line-based scans cannot continue.",
          recommendation: "Continue with the staged pallet labels, place every pallet, then reconcile the WRR.",
          canEnroll: false,
        };
      case "no_match":
        return {
          title: "Barcode Not on This Document",
          description: `This label does not belong to any item or lot listed on ${contextType === "receiving" ? "WRR" : "Pick List"} ${contextRef || ""}. It may have been printed for a different document.`,
          recommendation: contextType === "receiving"
            ? "Open the correct WRR and scan the Pallet ID assigned to that receiving pallet."
            : "Check whether this Pallet ID belongs to a different dispatch or pick list.",
          canEnroll: false,
        };
      case "duplicate_unit_scan":
      case "duplicate":
        return {
          title: "Pallet ID Already Scanned",
          description: "This Pallet ID has already been recorded for this workflow.",
          recommendation: "Check the pallet status on screen. If you scanned a different pallet, scan its Pallet ID or ask a supervisor to review the record.",
          canEnroll: false,
        };
      case "over_quantity":
        return {
          title: "Quantity Exceeds Expected Baseline",
          description: "The recorded carton quantity already meets the expected amount for this line.",
          recommendation: "If physical delivery has extra excess boxes, use the Overage Intake workflow or set aside for supervisor verification.",
          canEnroll: false,
        };
      case "fully_scanned":
        return {
          title: "Line Already Fully Scanned",
          description: "This line has already reached its expected carton quantity.",
          recommendation: "Refresh the receiving screen and continue with the next line. If cartons are still shown as remaining, report the WRR number to a supervisor so the quantities can be reconciled.",
          canEnroll: false,
        };
      case "stale_scan":
        return {
          title: "Scan State Changed",
          description: "Another scan updated this receiving line before this scan could be recorded.",
          recommendation: "Refresh the receiving screen and check the saved pallet quantity before continuing.",
          canEnroll: false,
        };
      case "invalid_barcode":
        return {
          title: "Barcode Could Not Be Read",
          description: "The scanner submitted an empty or invalid barcode value.",
          recommendation: "Clean the label, keep the full code inside the scan area, and try again or enter the barcode manually.",
          canEnroll: false,
        };
      case "flow_type_mismatch":
        return {
          title: "Inventory Model Mismatch",
          description: "The scanned item belongs to a different inventory model (e.g. VMI vs. Trading vs. Supplies) than this document.",
          recommendation: "Segregate this carton into the appropriate flow staging lane.",
          canEnroll: false,
        };
      case "pick_not_completed":
        return {
          title: "Pick Stage Not Complete",
          description: "This Pick List has not completed its approval and physical picking stage, so dispatch cannot be finalized yet.",
          recommendation: "Complete the Pick List approval and source-pallet quantity checklist, then build and verify outbound Pallet IDs.",
          canEnroll: false,
        };
      case "invalid_status":
        return {
          title: "Dispatch Not Ready",
          description: "This Pick List is not currently in the dispatch scanning stage.",
          recommendation: "Refresh the page and follow the approval or picking step shown above.",
          canEnroll: false,
        };
      case "wrong_pick_list_handling_unit":
        return {
          title: "Pallet ID Belongs to Another Pick List",
          description: "The scanned outbound Pallet ID was not issued for this Pick List.",
          recommendation: "Scan or enter one of the outbound Pallet IDs shown on this dispatch screen.",
          canEnroll: false,
        };
      case "outbound_handling_unit_not_verified":
        return {
          title: "Verify the Outbound Pallet First",
          description: "An outbound Pallet ID has been issued, but its scan has not been confirmed for this Pick List.",
          recommendation: "Scan the Pallet ID shown on this screen, then verify its manifest quantities.",
          canEnroll: false,
        };
      case "handling_unit_manifest_mismatch":
        return {
          title: "Outbound Pallet Manifest Changed",
          description: "The outbound pallet observations do not match this Pick List manifest. No stock was dispatched.",
          recommendation: "Recount each item and lot on the outbound pallet. Ask a supervisor to review unresolved differences.",
          canEnroll: false,
        };
      case "wrong_item":
      case "wrong_lot":
        return {
          title: "Incorrect Item / Lot Scanned",
          description: "The observed item/lot does not match the outbound pallet manifest.",
          recommendation: "Hold the outbound pallet, recount its contents, and ask a supervisor to resolve any remaining difference.",
          canEnroll: false,
        };
      default:
        return {
          title: "Scan Discrepancy Detected",
          description: "The scanned barcode could not be processed.",
          recommendation: "Verify the physical label and try scanning again, or contact a warehouse supervisor.",
          canEnroll: false,
        };
    }
  };

  const details = getDetails(reason);
  const Icon = reasonIcon(reason);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="discrepancy-modal-title"
      data-surface="floor"
      className="fixed inset-0 z-50 flex items-center justify-center bg-secondary p-4"
    >
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl border-2 border-error bg-surface shadow-elevation-2">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b-2 border-error bg-surface px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Icon aria-hidden="true" className="h-6 w-6 shrink-0 text-error" />
            <div className="min-w-0">
              <p className="font-label text-body-md font-bold text-text-primary">What happened</p>
              <h3 id="discrepancy-modal-title" className="wrap-break-word font-heading text-headline-sm font-bold text-text-primary">
                {details.title}
              </h3>
                          </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close modal"
            className="flex min-h-14 min-w-14 shrink-0 items-center justify-center rounded-full text-text-primary active:bg-background transition-transform duration-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-4 p-4">
          {/* Scanned Barcode Display */}
          {scannedBarcode && (
            <div className="rounded-xl border-2 border-text-secondary bg-background p-3">
              <span className="block font-label text-body-md font-bold text-text-primary">
                Scanned Value / Barcode:
              </span>
              <span className="mt-1 block break-all font-mono text-mono-md font-bold text-heading">
                {scannedBarcode}
              </span>
            </div>
          )}

          {/* Description & Explanation */}
          <div className="space-y-2">
            <p className="font-label text-body-md font-bold text-text-primary">Why</p>
            <p className="font-body text-body-md text-text-primary">
              {details.description}
            </p>
            <div className="rounded-lg border-2 border-text-secondary bg-surface p-3">
              <p className="font-body text-body-md font-bold text-text-primary">
                Next action
              </p>
              <p className="mt-0.5 font-body text-body-md text-text-primary">
                {details.recommendation}
              </p>
            </div>
          </div>
        </div>

        {/* Modal Footer / Quick Actions: secondary above, primary full width last */}
        <div className="flex flex-col gap-3 border-t border-border bg-surface px-4 pt-4 pb-4">
          {details.canEnroll && (
            <Link
              href="/inventory"
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full border-2 border-primary bg-surface px-4 font-label text-body-md font-bold text-primary active:bg-background transition-transform duration-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <PlusCircle aria-hidden="true" className="h-5 w-5" />
              Enroll Item
            </Link>
          )}

          <Link
            href="/inventory?tab=stock-view"
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full border-2 border-primary bg-surface px-4 font-label text-body-md font-bold text-primary active:bg-background transition-transform duration-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <Search aria-hidden="true" className="h-5 w-5" />
            Lookup Stock
          </Link>

          <button
            ref={primaryRef}
            type="button"
            onClick={dismiss}
            className="flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-label text-body-md font-bold text-surface-white active:bg-primary-hover transition-transform duration-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <ScanLine aria-hidden="true" className="h-5 w-5" />
            Back to scanning
          </button>
        </div>
      </div>
    </div>
  );
}
