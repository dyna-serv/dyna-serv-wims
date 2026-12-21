import { describe, expect, it } from "vitest";
import { column, referencesTable, tableName, uniqueConstraints } from "./helpers";
import { palletTransferMovements } from "../pallet_transfer_movements";

describe("pallet_transfer_movements schema", () => {
  it("binds each transfer line to one immutable movement row", () => {
    expect(tableName(palletTransferMovements)).toBe("pallet_transfer_movements");
    expect(uniqueConstraints(palletTransferMovements)).toContainEqual(["transfer_line_id"]);
    expect(referencesTable(palletTransferMovements, "transfer_line_id", "transfer_lines")).toBe(true);
  });

  it("records exact source and destination pallet allocation context", () => {
    for (const key of [
      "sourceAllocationId", "sourcePalletId", "sourceContentId", "sourceLocationId",
      "destinationPalletId", "destinationContentId", "destinationLocationId",
    ]) {
      expect(column(palletTransferMovements, key).notNull).toBe(true);
    }
  });

  it("stores whole-carton SPQ conservation inputs", () => {
    for (const key of ["cartonCount", "quantity", "spqSnapshot"]) {
      expect(column(palletTransferMovements, key).notNull).toBe(true);
    }
  });
});
