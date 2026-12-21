import { describe, expect, it } from "vitest";
import { checkConstraints, hasColumn, indexes, tableName } from "./helpers";
import { inspectionCases } from "../transfers";
import { palletLocationAllocations, palletAllocationMovements } from "../pallet_allocations";
import { palletPickAllocations } from "../pallet-pick-canonical";
import { outboundPalletDiscrepancies } from "../pallet-pick-canonical";
import { outboundPalletStagingContents, outboundStagedContentMovements, outboundSourcePalletRecountMovements, outboundDiscrepancyReplacementManifests } from "../outbound-staged-content";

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
    for (const key of ["destinationPalletId", "destinationLocationId", "inspectionCaseId", "cycleCountSessionId", "outboundDiscrepancyId"]) {
      expect(hasColumn(palletAllocationMovements, key)).toBe(true);
    }
    expect(checkConstraints(palletAllocationMovements)).toContain("pallet_allocation_movement_destination_check");
    expect(indexes(palletAllocationMovements).find((index) => index.config.name === "pallet_allocation_movements_allocation_type_unique")?.config.unique).toBe(true);
    expect(indexes(palletAllocationMovements).find((index) => index.config.name === "pallet_allocation_movements_cycle_count_unique")?.config.unique).toBe(true);
    expect(indexes(palletAllocationMovements).find((index) => index.config.name === "pallet_allocation_movements_outbound_discrepancy_unique")?.config.unique).toBe(true);
    expect(indexes(palletLocationAllocations).find((index) => index.config.name === "pallet_location_allocations_inspection_case_unique")?.config.unique).toBe(true);
  });
});

describe("outbound source carton reconciliation candidate", () => {
  it("models conserved good/damaged/missing counts with picked as a good sub-count", () => {
    for (const key of ["goodCartons", "pickedCartons", "damagedCartons", "missingCartons", "inspectionCaseId", "alternateAllocationId", "replacementManifestId"]) {
      expect(hasColumn(outboundPalletDiscrepancies, key)).toBe(true);
    }
    expect(checkConstraints(outboundPalletDiscrepancies)).toContain("outbound_discrepancy_carton_conservation");
  });
});

describe("outbound physical staging content", () => {
  it("keeps staged pallet evidence separate from source pallet contents", () => {
    expect(tableName(outboundPalletStagingContents)).toBe("outbound_pallet_staging_contents");
    for (const key of ["manifestId", "manifestSourceId", "allocationId", "outboundPalletId", "sourcePalletId", "sourceContentId", "sourceLocationId", "spqSnapshot", "cartonsStaged", "quantityStaged"]) {
      expect(hasColumn(outboundPalletStagingContents, key)).toBe(true);
    }
    expect(checkConstraints(outboundPalletStagingContents)).toContain("outbound_staging_content_conservation");
    expect(tableName(outboundStagedContentMovements)).toBe("outbound_staged_content_movements");
    expect(checkConstraints(outboundStagedContentMovements)).toContain("outbound_staged_movement_shape");
    expect(tableName(outboundSourcePalletRecountMovements)).toBe("outbound_source_pallet_recount_movements");
    for (const key of ["discrepancyId", "sourcePalletId", "palletContentId", "sourceLocationId", "remainingGoodCartons", "pickedCartons", "damagedCartons", "missingCartons", "clientRequestId"]) {
      expect(hasColumn(outboundSourcePalletRecountMovements, key)).toBe(true);
    }
    expect(tableName(outboundDiscrepancyReplacementManifests)).toBe("outbound_discrepancy_replacement_manifests");
    for (const key of ["discrepancyId", "manifestId", "allocationId"]) {
      expect(hasColumn(outboundDiscrepancyReplacementManifests, key)).toBe(true);
    }
  });
});
