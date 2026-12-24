import { describe, expect, it } from "vitest";
import { toggleMapSelection } from "@/lib/location-map/selection";

describe("toggleMapSelection", () => {
  it("replaces the selection on a normal click", () => {
    expect(toggleMapSelection(["A01-4", "A02-4"], "A03-4", false)).toEqual(["A03-4"]);
  });

  it("adds a cell on shift-click", () => {
    expect(toggleMapSelection(["A01-4"], "A02-4", true)).toEqual(["A01-4", "A02-4"]);
  });

  it("removes a cell when shift-clicking an already selected cell", () => {
    expect(toggleMapSelection(["A01-4", "A02-4"], "A01-4", true)).toEqual(["A02-4"]);
  });
});

