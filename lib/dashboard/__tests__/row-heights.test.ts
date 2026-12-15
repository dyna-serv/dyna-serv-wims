import { describe, expect, it } from "vitest";
import { matchDashboardRowHeights, type DashboardWidget } from "@/lib/dashboard/config";

function widget(id: string, x: number, y: number, h: number): DashboardWidget {
  return { instanceId: id, widgetKey: "quick-access", displayTitle: id, layout: { x, y, w: 6, h }, settings: {} };
}

describe("matching dashboard row heights", () => {
  it("matches same-row cards to the selected height without changing widths or other rows", () => {
    const widgets = [widget("a", 0, 0, 5), widget("b", 6, 0, 3), widget("c", 0, 5, 4)];
    const result = matchDashboardRowHeights(widgets, "a");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.widgets.map((entry) => entry.layout)).toEqual([
      { x: 0, y: 0, w: 6, h: 5 }, { x: 6, y: 0, w: 6, h: 5 }, { x: 0, y: 5, w: 6, h: 4 },
    ]);
    expect(widgets[1]!.layout.h).toBe(3);
  });

  it("rejects a match that would overlap another row", () => {
    const result = matchDashboardRowHeights([widget("a", 0, 0, 5), widget("b", 6, 0, 3), widget("c", 6, 3, 4)], "a");
    expect(result.ok).toBe(false);
  });

  it("rejects unknown selections", () => {
    expect(matchDashboardRowHeights([widget("a", 0, 0, 3)], "missing").ok).toBe(false);
  });
});
