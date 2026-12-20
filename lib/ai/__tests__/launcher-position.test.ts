import { describe, expect, it } from "vitest";
import { clampLauncherPosition, dockLauncherToEdge, type LauncherBounds } from "@/lib/ai/launcher-position";

const bounds: LauncherBounds = { minLeft: 20, maxLeft: 980, minTop: 30, maxTop: 670 };

describe("floating assistant launcher docking", () => {
  it("snaps a released middle position to the nearest edge", () => {
    expect(dockLauncherToEdge({ left: 500, top: 350 }, bounds)).toEqual({
      position: { left: 500, top: 30 },
      edge: "top",
    });
  });

  it("keeps the along-edge position while docking to any requested edge", () => {
    expect(dockLauncherToEdge({ left: 220, top: 300 }, bounds, "left")).toEqual({
      position: { left: 20, top: 300 },
      edge: "left",
    });
    expect(dockLauncherToEdge({ left: 220, top: 300 }, bounds, "right")).toEqual({
      position: { left: 980, top: 300 },
      edge: "right",
    });
    expect(dockLauncherToEdge({ left: 220, top: 300 }, bounds, "bottom")).toEqual({
      position: { left: 220, top: 670 },
      edge: "bottom",
    });
  });

  it("clamps oversized coordinates before choosing an edge", () => {
    expect(clampLauncherPosition({ left: 2400, top: -40 }, bounds)).toEqual({ left: 980, top: 30 });
    expect(dockLauncherToEdge({ left: 2400, top: -40 }, bounds)).toEqual({
      position: { left: 980, top: 30 },
      edge: "right",
    });
  });
});
