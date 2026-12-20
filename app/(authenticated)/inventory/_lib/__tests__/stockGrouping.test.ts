import { describe, expect, it } from "vitest";
import type { StockViewRow } from "@/lib/db/queries/inventory";
import { groupStockByItem } from "../stockGrouping";

function balance(overrides: Partial<StockViewRow>): StockViewRow {
  return {
    itemId: "item-a", itemCode: "ITEM-A", itemName: "Item A", defaultSupplierPartyId: null,
    uom: "PCS", spq: 100, isPerishable: false, flowType: "trading", lotId: "lot-a",
    lotNumber: "LOT-A", lotStatus: "available", expiryDate: null, receivedAt: new Date("2026-01-01"),
    locationId: "loc-a", locationLabel: "A1-01", qtyRemaining: 0, qtyCommitted: 0,
    ...overrides,
  };
}

describe("Stock View item/lot grouping", () => {
  it("reconciles balances by item and lot without adding pallet totals", () => {
    const grouped = groupStockByItem([
      balance({ qtyRemaining: 200, qtyCommitted: 50, qtyReceived: 200, locationId: "loc-a", locationLabel: "A1-01" }),
      balance({ qtyRemaining: 100, qtyCommitted: 20, qtyReceived: 100, locationId: "loc-b", locationLabel: "A1-02" }),
      balance({ itemId: "item-b", itemCode: "ITEM-B", itemName: "Item B", lotId: "lot-b", lotNumber: "LOT-B", qtyRemaining: 40, qtyCommitted: 0, qtyReceived: 40, locationId: "loc-a", locationLabel: "A1-01" }),
    ]);

    const itemA = grouped.find((item) => item.itemId === "item-a")!;
    expect(itemA.totalQty).toBe(300);
    expect(itemA.boxesOnHand).toBe(3);
    expect(itemA.lots[0]).toMatchObject({ lotId: "lot-a", onHandQty: 300, availableQty: 230 });
    expect(itemA.lots[0].locationLabels).toEqual(["A1-01", "A1-02"]);

    const itemB = grouped.find((item) => item.itemId === "item-b")!;
    expect(itemB.totalQty).toBe(40);
    expect(itemB.lots[0].onHandQty).toBe(40);
    expect(itemB.lots[0].locationLabels).toEqual(["A1-01"]);
    expect("pallets" in itemA.lots[0]).toBe(false);
  });
});
