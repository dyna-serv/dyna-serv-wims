import { describe, expect, it, vi } from "vitest";
import { getSavedWarehouseLayout, operationalMapCells, withWarehouseMapCoordinates } from "../warehouse-layout";
import type { LocationMapRow } from "../locations";

describe("saved warehouse layout", () => {
  it("uses stable location IDs even when a cell's label differs from its coordinate", async () => {
    const execute = vi.fn()
      .mockResolvedValueOnce([{ version: 7, editing_issues: [] }])
      .mockResolvedValueOnce([{
        id: "rack-1", code: "A", name: "Rack A", level_count: 2, position_count: 2,
        map_x: "10", map_y: "20", map_width: "100", map_height: "100",
        rotation_degrees: 0, vertical_positions: true,
      }])
      .mockResolvedValueOnce([{
        id: "cell-1", rack_id: "rack-1", level_number: 1, position_number: 2,
        location_id: "stable-location-id", label: "Custom A location", is_disabled: false,
      }, {
        id: "cell-2", rack_id: "rack-1", level_number: 2, position_number: 2,
        location_id: null, label: null, is_disabled: true,
      }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const layout = await getSavedWarehouseLayout({ execute });
    expect(layout.version).toBe(7);
    expect(layout.editingReady).toBe(true);
    expect(layout.racks[0]).toMatchObject({ id: "rack-1", rack: "A", name: "Rack A" });
    expect(layout.cells[0]).toMatchObject({
      id: "cell-1", locationId: "stable-location-id", label: "Custom A location",
      x: 60, y: 20, width: 50, height: 50,
    });
    expect(layout.cells[1]).toMatchObject({ isDisabled: true, locationId: null });
  });

  it("keeps the reference map available when the approved migration is pending", async () => {
    const execute = vi.fn().mockRejectedValue({ code: "42P01" });
    const layout = await getSavedWarehouseLayout({ execute });
    expect(layout.version).toBe(0);
    expect(layout.cells).toHaveLength(472);
    expect(layout.cells.every((cell) => cell.locationId === null)).toBe(true);
    expect(layout.editingIssues).toContain("warehouse_layout table is missing");
  });

  it("reports the exact unavailable editor functions from the database readiness check", async () => {
    const execute = vi.fn().mockResolvedValueOnce([{ version: 3, editing_issues: ["bulk_configure_warehouse_storage_positions"] }]);
    // The remaining layout reads are present but empty in this focused readiness fixture.
    execute.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const layout = await getSavedWarehouseLayout({ execute });
    expect(layout.editingReady).toBe(false);
    expect(layout.editingIssues).toEqual(["bulk_configure_warehouse_storage_positions"]);
  });

  it("surfaces database errors other than an absent layout table", async () => {
    const execute = vi.fn().mockRejectedValue({ code: "42501" });
    await expect(getSavedWarehouseLayout({ execute })).rejects.toMatchObject({ code: "42501" });
  });

  it("renders adjacent component cells as one operational target without dropping physical cells", () => {
    const cells = [
      { id: "a", key: "a", rack: "A", level: "1", position: "03", label: "A02-1-P03", x: 10, y: 20, width: 50, height: 40, locationId: "merged", isDisabled: false },
      { id: "b", key: "b", rack: "A", level: "2", position: "03", label: "A02-1-P03", x: 60, y: 20, width: 50, height: 40, locationId: "merged", isDisabled: false },
      { id: "c", key: "c", rack: "A", level: "3", position: "03", label: "A03-3", x: 110, y: 20, width: 50, height: 40, locationId: "other", isDisabled: false },
    ];
    const layout = { version: 2, editingReady: true, editingIssues: [], racks: [], cells, merges: [{ locationId: "merged", label: "A02-1-P03", componentCount: 2 }], capacitySettings: [], levelDefaults: [] };
    const rendered = operationalMapCells(layout);
    expect(layout.cells).toHaveLength(3);
    expect(rendered).toHaveLength(2);
    expect(rendered.find((cell) => cell.locationId === "merged")).toMatchObject({ x: 10, y: 20, width: 100, height: 40, level: "1–2" });
  });

  it("shows saved map coordinates while preserving a legacy location's own rack tag", () => {
    const row = { id: "legacy", label: "J1-01", rack: "J", level: "1", position: "01", isMapped: true } as LocationMapRow;
    const layout = {
      version: 2, editingReady: true, editingIssues: [], racks: [], merges: [], capacitySettings: [], levelDefaults: [],
      cells: [{ id: "cell", key: "cell", rack: "A", level: "3", position: "01", label: "J1-01", x: 0, y: 0, width: 10, height: 10, locationId: "legacy", isDisabled: false }],
    };
    expect(withWarehouseMapCoordinates([row], layout)[0]).toMatchObject({
      id: "legacy", rack: "J", mapRack: "A", mapLevel: "3", mapPosition: "01",
    });
  });
});
