import { describe, expect, it } from "vitest";
import { classifyReceivingPlacementDatabaseError, postgresErrorDetails } from "../receiving-pallet-error";

describe("receiving pallet placement database errors", () => {
  it("finds wrapped PostgreSQL constraint names and returns an actionable location conflict", () => {
    const error = new Error("transaction failed", {
      cause: { code: "23505", constraint_name: "pallets_one_active_per_location_unique" },
    });
    expect(postgresErrorDetails(error)).toMatchObject({ code: "23505", constraint: "pallets_one_active_per_location_unique" });
    expect(classifyReceivingPlacementDatabaseError(error)).toBe("location_occupied");
  });

  it("identifies the legacy trigger that cannot commit split-location pallets", () => {
    const error = { cause: { code: "23514", message: "committed draft must reference a fully placed pallet with conserved contents" } };
    expect(classifyReceivingPlacementDatabaseError(error)).toBe("schema_outdated");
  });

  it("identifies a missing receiving migration from a database column error", () => {
    expect(classifyReceivingPlacementDatabaseError({ code: "42703", message: "column d.estimated_cbm does not exist" })).toBe("schema_outdated");
  });

  it("identifies the pre-0156 physical-fit trigger as an unapplied receiving migration", () => {
    expect(classifyReceivingPlacementDatabaseError({
      code: "23514",
      constraint: "storage_position_unverified",
      message: "Storage position capacity is unverified.",
    })).toBe("schema_outdated");
  });

  it("leaves unrelated database failures on the generic secure error path", () => {
    expect(classifyReceivingPlacementDatabaseError({ code: "08006", message: "connection failure" })).toBeNull();
  });
});
