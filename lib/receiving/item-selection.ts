import type { WrrItemOption } from "@/lib/db/queries/items";

/**
 * WRR lines may use only catalog rows explicitly assigned to the selected
 * source Organization. Unassigned legacy rows require Master Data enrollment.
 */
export function filterReceivingItemOptions(
  itemOptions: WrrItemOption[],
  vendorPartyId: string,
): WrrItemOption[] {
  if (!vendorPartyId) return [];

  const normalizedVendorPartyId = vendorPartyId.trim().toLowerCase();

  return itemOptions.filter(
    (item) => {
      const assignedPartyId = item.defaultSupplierPartyId?.trim().toLowerCase();
      return Boolean(assignedPartyId) && assignedPartyId === normalizedVendorPartyId;
    },
  );
}
