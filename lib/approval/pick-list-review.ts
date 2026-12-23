import { eq } from "drizzle-orm";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { palletPickAllocations, outboundPalletDiscrepancies, outboundPalletManifestLines, outboundPalletManifests } from "@/lib/db/schema/pallet-pick-canonical";

export type PickListReviewType = "pick_list_initial_review" | "pick_list_dispatch_review";
export type PickListReviewDb = { select: (...args: any[]) => any };

/** Canonical, sorted snapshot reused by request, approval, and dispatch checks. */
export async function getPickListReviewSnapshot(db: PickListReviewDb, pickListId: string, type: PickListReviewType) {
  const [list] = await db.select({ id: pickLists.id, customerPartyId: pickLists.customerPartyId, endCustomerPartyId: pickLists.endCustomerPartyId, flowType: pickLists.flowType })
    .from(pickLists).where(eq(pickLists.id, pickListId)).limit(1);
  if (!list) return null;
  const lines = await db.select({ id: pickListItems.id, itemId: pickListItems.itemId, itemCode: pickListItems.itemCode,
    customerItemCode: pickListItems.customerItemCode, itemDescription: pickListItems.itemDescription, lotId: pickListItems.lotId,
    lotNumber: pickListItems.lotNumber, locationId: pickListItems.locationId, locationLabel: pickListItems.locationLabel,
    qty: pickListItems.qty, spq: pickListItems.spq, cartons: pickListItems.numberOfBoxes })
    .from(pickListItems).where(eq(pickListItems.pickListId, pickListId)).orderBy(pickListItems.id);
  const allocationRows = await db.select({ id: palletPickAllocations.id, pickListItemId: palletPickAllocations.pickListItemId,
    itemId: palletPickAllocations.itemId, lotId: palletPickAllocations.lotId, sourcePalletId: palletPickAllocations.sourcePalletIdSnapshot,
    sourceLocationId: palletPickAllocations.sourceLocationId, cartonsReserved: palletPickAllocations.cartonsReserved,
    quantityReserved: palletPickAllocations.quantityReserved, spq: palletPickAllocations.spqSnapshot,
    status: palletPickAllocations.status, cartonsPicked: palletPickAllocations.cartonsPicked,
    quantityPicked: palletPickAllocations.quantityPicked, cartonsReleased: palletPickAllocations.cartonsReleased })
    .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
    .where(eq(pickListItems.pickListId, pickListId)).orderBy(palletPickAllocations.id);
  const allocations = allocationRows.map((row: Record<string, unknown>) => type === "pick_list_initial_review"
    ? { id: row.id, pickListItemId: row.pickListItemId, itemId: row.itemId, lotId: row.lotId, sourcePalletId: row.sourcePalletId,
      sourceLocationId: row.sourceLocationId, cartonsReserved: Number(row.cartonsReserved), quantityReserved: Number(row.quantityReserved), spq: Number(row.spq) }
    : { ...row, cartonsReserved: Number(row.cartonsReserved), quantityReserved: Number(row.quantityReserved), spq: Number(row.spq),
      cartonsPicked: Number(row.cartonsPicked), quantityPicked: Number(row.quantityPicked), cartonsReleased: Number(row.cartonsReleased ?? 0) });
  const discrepancies = type === "pick_list_dispatch_review"
    ? await db.select({ id: outboundPalletDiscrepancies.id, status: outboundPalletDiscrepancies.status, version: outboundPalletDiscrepancies.version })
      .from(outboundPalletDiscrepancies).innerJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.id, outboundPalletDiscrepancies.manifestLineId))
      .innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
      .where(eq(outboundPalletManifests.pickListId, pickListId)).orderBy(outboundPalletDiscrepancies.id)
    : [];
  return { pickListId, customerPartyId: list.customerPartyId, endCustomerPartyId: list.endCustomerPartyId, flowType: list.flowType,
    lines, allocations, ...(type === "pick_list_dispatch_review" ? { discrepancies } : {}) };
}

export function reviewSnapshotMatches(current: unknown, saved: unknown) {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)]));
    return value;
  };
  return JSON.stringify(canonical(current)) === JSON.stringify(canonical(saved));
}
