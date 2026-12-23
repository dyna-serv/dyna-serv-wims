// lib/receiving/scan-matcher.ts
//
// Legacy item-code lookup matcher retained for compatibility. Current receiving
// uses pallet manifests and Pallet ID scans, so no carton identity is parsed.
//
// Traceability:
//   specs/07-incoming-receiving/design.md §6 — Floor scan and reconciliation
//   specs/07-incoming-receiving/design.md §5.2 — Scan-line state table
//   specs/07-incoming-receiving/requirements.md R3.1 — match against expected item/line
//   specs/07-incoming-receiving/requirements.md R3.2 — track scanned vs expected qty; prevent silent over-receipt
//   specs/07-incoming-receiving/requirements.md R3.3 — immediate non-success feedback for wrong/unknown/over-qty scans
//   specs/07-incoming-receiving/requirements.md R4.1 — null itemId means item not enrolled; pause line, explain exception
//   specs/07-incoming-receiving/design.md §6.1 — flow-type cross-check (added 2026-08-10):
//     once a scanned barcode resolves to an active item, its own item flow_type is compared
//     against the WRR's own flow_type; a mismatch is rejected through the same exception path.
//   specs/07-incoming-receiving/requirements.md R3.3 (amended 2026-08-10) — a scanned item
//     whose own flow_type does not match the WRR's flow_type SHALL produce immediate
//     non-success feedback and a recoverable exception state.

import { exactCartonCount } from "@/lib/inventory/quantities";

export type WrrLine = {
  id: string;
  itemId: string | null;
  itemBarcode: string | null;
  /** Visible item code accepted as the camera-free manual fallback. */
  itemCode?: string | null;
  /** Alternate item identities printed on supplier/customer/DSGC labels. */
  itemSupplierCode?: string | null;
  itemCustomerCode?: string | null;
  itemDsgcNumber?: string | null;
  /** Legacy WRR-line lot; new receiving flow supplies lot groups separately. */
  lotNumber?: string | null;
  ipNumber?: string | null;
  manufactureDate?: string | null;
  expiryDate?: string | null;
  isPerishable?: boolean;
  /** Derived carton quantity; not an individual physical identity. */
  cartonCount?: number;
  spq?: number;
  /** Per-carton volume on the WRR line, used for commit-time capacity checks. */
  unitCbm?: number;
  expectedQty: number;
  scannedQty: number;
  disposition: "store" | "inspect";
  putawayLocationId?: string | null;
  itemFlowType?: "vmi" | "trading" | "supplies" | null;
};

export type ScanMatchResult =
  | { matched: true; line: WrrLine; remainingQty: number; scanQty: number }
  | {
      matched: false;
      reason:
        | "invalid_barcode"
        | "unknown_item"
        | "no_match"
        | "fully_scanned"
        | "over_quantity"
        | "flow_type_mismatch"
        | "duplicate_unit_scan";
    };

function normalizeScanIdentity(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Matches an item-code lookup against expected WRR lines for legacy callers.
 *
 * Priority order for failure reasons:
 * 1. invalid_barcode — barcode is empty or whitespace-only
 * 2. unknown_item — no line matches the barcode, or matched line has null itemId
 * 3. flow_type_mismatch — matched line's itemFlowType differs from the WRR's flowType
 * 4. duplicate_unit_scan — reserved legacy result; legacy unit payloads are not parsed.
 * 5. over_quantity — matched line's scannedQty already exceeds the derived carton count (corrupted state)
 * 6. fully_scanned — matched line's scannedQty equals the derived carton count
 *
 * When multiple lines share the same barcode, the first non-exhausted line is selected.
 * A Store-line QR confirms the line and consumes its remaining declared cartons;
 * an Inspect-line item barcode consumes one carton at a time.
 *
 * The final argument remains for source compatibility and is ignored.
 */
export function matchScan(
  barcode: string,
  lines: WrrLine[],
  wrrFlowType?: "vmi" | "trading" | "supplies",
  _alreadyScannedUnitIds?: Set<string>
): ScanMatchResult {
  const normalizedBarcode = normalizeScanIdentity(barcode);

  // Guard: reject empty or whitespace-only barcodes
  if (normalizedBarcode === "") {
    return { matched: false, reason: "invalid_barcode" };
  }

  // A unit label belongs to the exact WRR line encoded on it. Legacy item
  // lookup must not turn a label from another receipt into an unknown item.
  if (normalizedBarcode.startsWith("{")) {
    try {
      const payload = JSON.parse(normalizedBarcode) as { type?: unknown; wrr_item_id?: unknown };
      if (payload.type === "wrr_item_unit" && typeof payload.wrr_item_id === "string"
        && !lines.some((line) => line.id === payload.wrr_item_id)) {
        return { matched: false, reason: "no_match" };
      }
    } catch { /* The normal barcode matcher handles malformed input. */ }
  }

  // Structured physical labels are intentionally not decoded. Match only
  // enrolled item/line lookup values used by legacy callers.
  const matchingLines = lines.filter((l) => {
    return [
      l.itemBarcode,
      l.itemCode,
      l.itemSupplierCode,
      l.itemCustomerCode,
      l.itemDsgcNumber,
      l.itemId,
      l.id,
      l.lotNumber,
    ].some((identity) => identity != null && normalizeScanIdentity(identity) === normalizedBarcode);
  });

  if (matchingLines.length === 0) {
    // Unknown values remain rejected. Pallet IDs are resolved by the pallet
    // workflow, not this compatibility item-code matcher.
    return { matched: false, reason: "unknown_item" };
  }

  // Walk matching lines in order; skip exhausted ones to support multi-line shared barcode
  for (const line of matchingLines) {
    // Item not yet enrolled — cannot fulfill this scan (R4.1)
    if (line.itemId === null) {
      return { matched: false, reason: "unknown_item" };
    }

    // Cross-check: resolved item's own flow_type must match the WRR's flow_type (§6.1)
    if (
      wrrFlowType !== undefined &&
      line.itemFlowType !== undefined &&
      line.itemFlowType !== null &&
      line.itemFlowType !== wrrFlowType
    ) {
      return { matched: false, reason: "flow_type_mismatch" };
    }

    // Exact duplicate-label check (§2.2): takes priority over quantity-state
    // checks, since a duplicate physical label is a rejection independent of
    // the line's quantity state, not a consequence of it.
    // Corrupted/malformed state: scanned already exceeds expected
    const cartonCount = line.cartonCount ?? exactCartonCount(line.expectedQty, line.spq) ?? 0;
    if (cartonCount <= 0) {
      return { matched: false, reason: "over_quantity" };
    }
    if (line.scannedQty > cartonCount) {
      return { matched: false, reason: "over_quantity" };
    }

    // Line is already fully scanned; continue to next matching line
    if (line.scannedQty >= cartonCount) {
      continue;
    }

    // Store lines use one valid QR as the line key. The WRR already knows the
    // line's declared carton count, so the scan completes the line's scan
    // step and opens whole-line putaway. Inspection lines retain the
    // one-carton-at-a-time scan behavior because Hold is location-first.
    const scanQty = line.disposition === "store"
      ? cartonCount - line.scannedQty
      : 1;
    const remainingQty = cartonCount - line.scannedQty - scanQty;
    return {
      matched: true,
      line,
      remainingQty,
      scanQty,
    };
  }

  // All matching lines are fully scanned
  return { matched: false, reason: "fully_scanned" };
}
