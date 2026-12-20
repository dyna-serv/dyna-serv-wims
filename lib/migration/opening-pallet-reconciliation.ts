export interface OpeningBalanceForPalletization {
  sourceRowId: string;
  itemId: string;
  lotId: string;
  locationId: string;
  bookQuantity: number;
  countedQuantity: number | null;
  varianceResolution?: string | null;
}

export interface OpeningPalletManifest {
  clientKey: string;
  locationId: string;
  contents: Array<{ sourceRowId: string; quantity: number }>;
}

export interface OpeningPalletIssue {
  code: "duplicate_pallet_key" | "pallet_location_required" | "unknown_source_row" | "invalid_quantity" | "assigned_exceeds_counted" | "count_required" | "count_mismatch" | "allocation_mismatch";
  message: string;
  sourceRowId?: string;
  clientKey?: string;
}

export function reconcileOpeningPallets(
  balances: OpeningBalanceForPalletization[],
  pallets: OpeningPalletManifest[],
) {
  const issues: OpeningPalletIssue[] = [];
  const bySource = new Map<string, OpeningBalanceForPalletization>();
  for (const balance of balances) {
    if (bySource.has(balance.sourceRowId)) issues.push({ code: "unknown_source_row", sourceRowId: balance.sourceRowId, message: "Opening source row identity is duplicated." });
    bySource.set(balance.sourceRowId, balance);
  }
  const assigned = new Map<string, number>();
  const keys = new Set<string>();
  for (const pallet of pallets) {
    if (!pallet.clientKey || keys.has(pallet.clientKey)) issues.push({ code: "duplicate_pallet_key", clientKey: pallet.clientKey, message: "Each physical pallet needs a unique manifest key." });
    keys.add(pallet.clientKey);
    if (!pallet.locationId) issues.push({ code: "pallet_location_required", clientKey: pallet.clientKey, message: "Each physical pallet needs one confirmed location." });
    for (const content of pallet.contents) {
      const balance = bySource.get(content.sourceRowId);
      if (!balance) { issues.push({ code: "unknown_source_row", sourceRowId: content.sourceRowId, clientKey: pallet.clientKey, message: "Manifest content refers to an unknown opening source row." }); continue; }
      if (!Number.isSafeInteger(content.quantity) || content.quantity <= 0) { issues.push({ code: "invalid_quantity", sourceRowId: content.sourceRowId, clientKey: pallet.clientKey, message: "Manifest quantity must be a positive whole number." }); continue; }
      assigned.set(content.sourceRowId, (assigned.get(content.sourceRowId) ?? 0) + content.quantity);
    }
  }
  const rows = balances.map((balance) => {
    const assignedQuantity = assigned.get(balance.sourceRowId) ?? 0;
    if (!Number.isSafeInteger(balance.bookQuantity) || balance.bookQuantity <= 0) issues.push({ code: "invalid_quantity", sourceRowId: balance.sourceRowId, message: "Book quantity must be a positive whole number." });
    if (balance.countedQuantity === null || !Number.isSafeInteger(balance.countedQuantity) || balance.countedQuantity < 0) issues.push({ code: "count_required", sourceRowId: balance.sourceRowId, message: "Enter a non-negative physical count before reconciliation." });
    else if (balance.countedQuantity !== balance.bookQuantity && !balance.varianceResolution?.trim()) issues.push({ code: "count_mismatch", sourceRowId: balance.sourceRowId, message: "Physical count differs from book quantity; record a variance resolution before approval." });
    if (assignedQuantity > (balance.countedQuantity ?? 0)) issues.push({ code: "assigned_exceeds_counted", sourceRowId: balance.sourceRowId, message: "Manifest allocation exceeds the physical count." });
    if (balance.countedQuantity !== null && assignedQuantity !== balance.countedQuantity) issues.push({ code: "allocation_mismatch", sourceRowId: balance.sourceRowId, message: "Pallet manifests must account for the full physical count; unassigned stock blocks approval." });
    return { sourceRowId: balance.sourceRowId, bookQuantity: balance.bookQuantity, countedQuantity: balance.countedQuantity, assignedQuantity, difference: balance.countedQuantity === null ? null : balance.countedQuantity - balance.bookQuantity };
  });
  return { complete: issues.length === 0, rows, issues };
}
