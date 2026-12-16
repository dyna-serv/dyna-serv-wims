import { describe, expect, it } from "vitest";
import { safeInternalPath } from "../safe-internal-path";

describe("safeInternalPath", () => {
  it("preserves same-origin paths with query and fragment", () => {
    expect(safeInternalPath("/inventory?tab=stock#lot-1")).toBe("/inventory?tab=stock#lot-1");
  });

  it("defaults missing or unsafe destinations to the dashboard", () => {
    for (const value of [null, "", "inventory", "https://evil.example", "//evil.example", "/\\\\evil.example", "/\u0000bad"]) {
      expect(safeInternalPath(value)).toBe("/");
    }
  });
});
