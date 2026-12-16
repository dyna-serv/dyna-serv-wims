import { describe, expect, it } from "vitest";
import { safeAuthDestination } from "../safe-auth-destination";

describe("safeAuthDestination", () => {
  it("routes recovery and invitation tokens to their own screens", () => {
    expect(safeAuthDestination("https://evil.example", "recovery")).toBe("/password-recovery");
    expect(safeAuthDestination("/password-recovery", "invite")).toBe("/accept-invite");
  });
  it("allows only known local destinations for authorization codes", () => {
    expect(safeAuthDestination("/password-recovery", null)).toBe("/password-recovery");
    for (const next of ["https://evil.example", "//evil.example", "/\\\\evil.example", "/%2f%2fevil.example", "/settings", null]) {
      expect(safeAuthDestination(next, null)).toBe("/accept-invite");
    }
  });
});
