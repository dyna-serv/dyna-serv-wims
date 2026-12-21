// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { DEFAULT_DASHBOARD_CONFIGURATION } from "@/lib/dashboard/config";
import { DashboardGridEditor, stackLayout, tabletLayout } from "../DashboardGridEditor";

describe("dashboard responsive editor layouts", () => {
  it("keeps mobile layouts full-width and non-draggable when desktop geometry is the only persisted layout", () => {
    const layout = stackLayout(DEFAULT_DASHBOARD_CONFIGURATION.widgets.slice(0, 2), 1, false);

    expect(layout).toHaveLength(2);
    expect(layout[0]).toMatchObject({ x: 0, w: 1, isDraggable: false, isResizable: false });
    expect(layout[1]?.y).toBe(layout[0]!.h);
  });

  it("keeps stacked widgets draggable only when the caller explicitly enables it", () => {
    const layout = stackLayout(DEFAULT_DASHBOARD_CONFIGURATION.widgets.slice(0, 1), 6, true);

    expect(layout[0]).toMatchObject({ x: 0, w: 6, isDraggable: true, isResizable: false });
  });

  it("uses a two-column tablet grid while keeping its unsaved geometry static", () => {
    const widgets = DEFAULT_DASHBOARD_CONFIGURATION.widgets.slice(0, 4).map((widget, index) => ({
      ...widget,
      layout: { ...widget.layout, w: index === 3 ? 8 : 4 },
    }));
    const layout = tabletLayout(widgets);

    expect(layout[0]).toMatchObject({ x: 0, w: 6, isDraggable: false, isResizable: false });
    expect(layout[1]).toMatchObject({ x: 6, w: 6, isDraggable: false, isResizable: false });
    expect(layout[2]).toMatchObject({ x: 0, w: 6 });
    expect(layout[2]!.y).toBeGreaterThan(layout[0]!.y);
    expect(layout[3]).toMatchObject({ x: 0, w: 12 });
  });

  it("renders keyed widgets when the responsive grid is mounted", async () => {
    const widget = DEFAULT_DASHBOARD_CONFIGURATION.widgets[0]!;
    render(
      <DashboardGridEditor widgets={[widget]} onLayoutChange={() => undefined} onReady={() => undefined}>
        <div key={widget.instanceId}>Widget body</div>
      </DashboardGridEditor>,
    );

    expect(await screen.findByText("Widget body")).toBeInTheDocument();
  });
});
