import { describe, expect, it } from "vitest";
import { reconcileOpeningPallets } from "../opening-pallet-reconciliation";

const balances = [{ sourceRowId: "r1", itemId: "i1", lotId: "l1", locationId: "loc1", bookQuantity: 10, countedQuantity: 10 }];
const pallets = [{ clientKey: "p1", locationId: "loc1", contents: [{ sourceRowId: "r1", quantity: 4 }, { sourceRowId: "r1", quantity: 6 }] }];

describe("opening pallet reconciliation", () => {
  it("accepts complete physical counts and conserved pallet manifests", () => {
    expect(reconcileOpeningPallets(balances, pallets)).toMatchObject({ complete: true, rows: [{ assignedQuantity: 10, difference: 0 }], issues: [] });
  });
  it("blocks an undocumented book/count variance and unassigned quantity", () => {
    const result = reconcileOpeningPallets([{ ...balances[0], countedQuantity: 12 }], [{ ...pallets[0], contents: [{ sourceRowId: "r1", quantity: 10 }] }]);
    expect(result.complete).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(["count_mismatch", "allocation_mismatch"]));
  });
  it("allows a documented count variance when the physical count is fully palletized", () => {
    const result = reconcileOpeningPallets([{ ...balances[0], countedQuantity: 12, varianceResolution: "Cycle count confirmed; workbook book quantity was stale." }], [{ ...pallets[0], contents: [{ sourceRowId: "r1", quantity: 12 }] }]);
    expect(result).toMatchObject({ complete: true, rows: [{ bookQuantity: 10, countedQuantity: 12, assignedQuantity: 12, difference: 2 }], issues: [] });
  });
  it("blocks duplicate pallet keys, missing locations, unknown rows, and invalid quantities", () => {
    const result = reconcileOpeningPallets(balances, [
      { clientKey: "p1", locationId: "", contents: [{ sourceRowId: "unknown", quantity: 2 }, { sourceRowId: "r1", quantity: 0 }] },
      { clientKey: "p1", locationId: "loc1", contents: [{ sourceRowId: "r1", quantity: 10 }] },
    ]);
    expect(result.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(["duplicate_pallet_key", "pallet_location_required", "unknown_source_row", "invalid_quantity"]));
  });
  it("requires physical counts, including explicit zero counts", () => {
    expect(reconcileOpeningPallets([{ ...balances[0], countedQuantity: null }], []).issues.map((issue) => issue.code)).toContain("count_required");
    expect(reconcileOpeningPallets([{ ...balances[0], countedQuantity: 0 }], []).issues.map((issue) => issue.code)).toContain("count_mismatch");
  });
});
