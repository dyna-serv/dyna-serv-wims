import { describe, expect, it } from "vitest";
import { checkConstraints, hasColumn, indexes, tableName } from "./helpers";
import { inspectionCases } from "../transfers";
import { palletLocationAllocations, palletAllocationMovements } from "../pallet_allocations";
import { palletPickAllocations } from "../pallet-pick-canonical";

describe("outbound pick Inspection schema (20261220101019)", () => {
  it("models exact source damage and Inspection linkage on pick allocations", () => {
    for (const key of ["cartonsReleased", "quantityReleased", "cartonsDamaged", "quantityDamaged", "inspectionCaseId", "damagedChildPalletId", "cycleCountSessionId"]) {
      expect(hasColumn(palletPickAllocations, key)).toBe(true);
    }
    expect(checkConstraints(palletPickAllocations)).toContain("pallet_pick_allocation_spq_conservation");
  });

  it("models outbound inspection provenance and held carton quantity", () => {
    for (const key of ["pickListId", "palletPickAllocationId", "sourcePalletId", "sourceLocationId", "inspectionLocationId", "childPalletId", "heldQuantity", "heldCartonCount"]) {
      expect(hasColumn(inspectionCases, key)).toBe(true);
    }
  });

  it("links physical location allocation and movement rows to Inspection", () => {
    expect(hasColumn(palletLocationAllocations, "inspectionCaseId")).toBe(true);
    expect(tableName(palletAllocationMovements)).toBe("pallet_allocation_movements");
    for (const key of ["destinationPalletId", "destinationLocationId", "inspectionCaseId", "cycleCountSessionId"]) {
      expect(hasColumn(palletAllocationMovements, key)).toBe(true);
    }
    expect(checkConstraints(palletAllocationMovements)).toContain("pallet_allocation_movement_destination_check");
    expect(indexes(palletAllocationMovements).find((index) => index.config.name === "pallet_allocation_movements_allocation_type_unique")?.config.unique).toBe(true);
    expect(indexes(palletAllocationMovements).find((index) => index.config.name === "pallet_allocation_movements_cycle_count_unique")?.config.unique).toBe(true);
    expect(indexes(palletLocationAllocations).find((index) => index.config.name === "pallet_location_allocations_inspection_case_unique")?.config.unique).toBe(true);
  });
});
