import { describe, expect, it } from "vitest";
import { defaultWithdrawalPackPolicy, packConversion, validateWithdrawalQuantity } from "../spq-policy";

describe("model-aware SPQ quantity policy", () => {
  it("defaults Supplies to loose-unit issue and VMI/Trading to required packs", () => {
    expect(defaultWithdrawalPackPolicy("supplies")).toBe("loose_allowed");
    expect(defaultWithdrawalPackPolicy("vmi")).toBe("required");
    expect(defaultWithdrawalPackPolicy("trading")).toBe("required");
  });

  it("shows exact pack to base-unit conversion and treats SPQ 1 as a one-unit pack", () => {
    expect(packConversion(3, 12)).toEqual({ packs: 3, spq: 12, baseUnits: 36 });
    expect(packConversion(5, 1)?.baseUnits).toBe(5);
    expect(packConversion(1.5, 12)).toBeNull();
    expect(packConversion(1, 0)).toBeNull();
  });

  it("requires exact full packs only for an enforced policy and suggests nearest multiples", () => {
    expect(validateWithdrawalQuantity({ baseUnits: 36, spq: 12, policy: "required" })).toMatchObject({ valid: true, packCount: 3, baseUnits: 36 });
    expect(validateWithdrawalQuantity({ baseUnits: 35, spq: 12, policy: "required" })).toEqual({ valid: false, code: "pack_multiple_required", nearestValidBaseUnits: [24, 36] });
    expect(validateWithdrawalQuantity({ baseUnits: 35, spq: 12, policy: "advisory" })).toMatchObject({ valid: true, packCount: null, baseUnits: 35 });
  });

  it("preserves Supplies loose-unit issue and requires an authorized exception to a required pack rule", () => {
    expect(validateWithdrawalQuantity({ baseUnits: 7, spq: 12, policy: "loose_allowed" })).toMatchObject({ valid: true, packCount: null });
    expect(validateWithdrawalQuantity({ baseUnits: 7, spq: 12, policy: "required" })).toEqual({ valid: false, code: "pack_multiple_required", nearestValidBaseUnits: [12] });
    expect(validateWithdrawalQuantity({ baseUnits: 7, spq: 12, policy: "required", looseUnitOverrideAuthorized: true })).toMatchObject({ valid: true, packCount: null });
  });

  it("rejects invalid quantities and missing SPQ without rounding", () => {
    expect(validateWithdrawalQuantity({ baseUnits: 0, spq: 12, policy: "required" })).toMatchObject({ valid: false, code: "invalid_quantity" });
    expect(validateWithdrawalQuantity({ baseUnits: 12, spq: undefined, policy: "required" })).toMatchObject({ valid: false, code: "invalid_spq" });
    expect(validateWithdrawalQuantity({ baseUnits: 1.25, spq: 1, policy: "advisory" })).toMatchObject({ valid: false, code: "invalid_quantity" });
  });
});
