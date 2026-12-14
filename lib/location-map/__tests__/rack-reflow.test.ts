import { describe, expect, it } from "vitest";
import { reflowWarehouseRacks, savedRackPositions } from "@/lib/location-map/rack-reflow";
import type { RackLayout } from "@/lib/location-map/layout";

const racks: RackLayout[] = [
  { id: "a", rack: "A", levels: 1, positions: 1, x: 0, y: 100, width: 100, height: 80 },
  { id: "b", rack: "B", levels: 1, positions: 1, x: 110, y: 100, width: 100, height: 80 },
  { id: "c", rack: "C", levels: 1, positions: 1, x: 220, y: 100, width: 100, height: 80 },
];

describe("warehouse rack reflow", () => {
  it("moves neighboring racks into clear space as a chain", () => {
    const original = savedRackPositions(racks);
    const result = reflowWarehouseRacks(racks, [], original, "a", { x: 80, y: 100 });

    expect(result).toMatchObject({
      a: { x: 80, y: 100 },
      b: { x: 196, y: 100 },
      c: { x: 312, y: 100 },
    });
    expect(original).toMatchObject({
      a: { x: 0, y: 100 },
      b: { x: 110, y: 100 },
      c: { x: 220, y: 100 },
    });
  });

  it("rejects a move when the selected rack would cover a fixed warehouse area", () => {
    const original = savedRackPositions(racks);
    const result = reflowWarehouseRacks(
      racks,
      [{ x: 80, y: 100, width: 100, height: 80 }],
      original,
      "a",
      { x: 80, y: 100 },
    );

    expect(result).toBeNull();
  });
});
