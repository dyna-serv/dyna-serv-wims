import { describe, expect, it } from "vitest";
import { aggregateOutboundManifestItemLots } from "../outbound-manifest";

describe("aggregate outbound manifest item/lot rows", () => {
  it("combines duplicate demand rows at the physical attestation grain", () => {
    expect(aggregateOutboundManifestItemLots([
      { itemId: "item-a", lotId: "lot-a", itemCode: "INT-1", lotNumber: "LOT-1", cartons: 2, quantity: 20 },
      { itemId: "item-a", lotId: "lot-a", itemCode: "INT-1", lotNumber: "LOT-1", cartons: 3, quantity: 30 },
      { itemId: "item-a", lotId: "lot-b", itemCode: "INT-1", lotNumber: "LOT-2", cartons: 1, quantity: 10 },
    ])).toEqual([
      { itemId: "item-a", lotId: "lot-a", itemCode: "INT-1", lotNumber: "LOT-1", cartons: 5, quantity: 50 },
      { itemId: "item-a", lotId: "lot-b", itemCode: "INT-1", lotNumber: "LOT-2", cartons: 1, quantity: 10 },
    ]);
  });

  it("rejects different snapshots for the same item/lot key", () => {
    expect(() => aggregateOutboundManifestItemLots([
      { itemId: "item-a", lotId: "lot-a", itemCode: "INT-1", lotNumber: "LOT-1", cartons: 1, quantity: 10 },
      { itemId: "item-a", lotId: "lot-a", itemCode: "INT-1-CHANGED", lotNumber: "LOT-1", cartons: 1, quantity: 10 },
    ])).toThrow("Outbound manifest item/lot snapshots are inconsistent.");
  });
});
