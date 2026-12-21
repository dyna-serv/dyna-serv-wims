import { describe, expect, it } from "vitest";
import { canReserveRecoveryCartons, splitDemandForRecovery } from "../short-pick-recovery";

describe("splitDemandForRecovery", () => {
  it("conserves units and cartons for a partial alternate allocation", () => {
    expect(splitDemandForRecovery(120, 12, 10, 4)).toEqual({
      originalUnits: 80,
      originalCartons: 8,
      alternateUnits: 40,
      alternateCartons: 4,
    });
  });

  it("allows the full demand to move to the alternate source", () => {
    expect(splitDemandForRecovery(120, 12, 10, 12)).toEqual({
      originalUnits: 0,
      originalCartons: 0,
      alternateUnits: 120,
      alternateCartons: 12,
    });
  });

  it.each([
    [12.5, 12, 1, 1],
    [120, 12.5, 10, 1],
    [120, 12, 10.5, 1],
    [120, 12, 10, 1.5],
    [Number.MAX_SAFE_INTEGER + 1, 12, 1, 1],
    [120, Number.MAX_SAFE_INTEGER + 1, 1, 1],
    [120, 12, Number.MAX_SAFE_INTEGER + 1, 1],
    [120, 12, 10, Number.MAX_SAFE_INTEGER + 1],
  ])("rejects non-integer or unsafe input tuple %j", (units, cartons, spq, recovery) => {
    expect(splitDemandForRecovery(units, cartons, spq, recovery)).toBeNull();
  });

  it("rejects an inconsistent units/cartons/SPQ snapshot", () => {
    expect(splitDemandForRecovery(121, 12, 10, 4)).toBeNull();
  });

  it.each([0, -1, 13])("rejects recovery cartons outside the demand range: %s", (recoveryCartons) => {
    expect(splitDemandForRecovery(120, 12, 10, recoveryCartons)).toBeNull();
  });
});

describe("canReserveRecoveryCartons", () => {
  it.each([
    [5, 5, true],
    [6, 5, true],
    [4, 5, false],
    [0, 1, false],
    [5, 0, false],
    [5, -1, false],
    [5.5, 5, false],
    [5, 1.5, false],
    [Number.MAX_SAFE_INTEGER + 1, 1, false],
    [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, false],
  ])("availability %s vs request %s -> %s", (available, requested, expected) => {
    expect(canReserveRecoveryCartons(available, requested)).toBe(expected);
  });
});
