import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Exercise the actual stylesheet in a standalone fixture so this layout
// regression can run without warehouse accounts or a live database.
const css = readFileSync(
  join(process.cwd(), "components/dashboard/CustomizableDashboard.module.css"),
  "utf8",
);

test("saved dashboard cards respect grid widths and row heights", async ({ page }) => {
  for (const width of [320, 375, 430, 500, 768, 900, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1200 });
    await page.setContent(`
      <style>html,body{margin:0;padding:0}${css}</style>
      <div class="dashboard" style="width:${width}px">
        <div class="widgetGrid">
          <div class="widget" style="--grid-x:1;--grid-y:1;--grid-w:8;--grid-h:6;height:120px">Flow</div>
          <div class="widget" style="--grid-x:9;--grid-y:1;--grid-w:4;--grid-h:6;height:120px">Occupancy</div>
          <div class="widget" style="--grid-x:1;--grid-y:7;--grid-w:12;--grid-h:3;height:80px">Activity</div>
        </div>
      </div>
    `);
    const layout = await page.locator(".widget").evaluateAll((elements) => {
      const widgets = elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      });
      return { widgets, documentWidth: document.documentElement.scrollWidth };
    });
    const [flow, occupancy, activity] = layout.widgets;
    expect(layout.documentWidth).toBeLessThanOrEqual(width);
    if (width < 680) {
      expect(flow.width).toBe(width);
      expect(occupancy.width).toBe(width);
      expect(occupancy.y).toBeGreaterThan(flow.y);
      expect(activity.y).toBeGreaterThan(occupancy.y);
    } else if (width < 880) {
      expect(flow.width).toBeGreaterThan(width * 0.45);
      expect(occupancy.x).toBeGreaterThan(flow.x);
      expect(occupancy.y).toBe(flow.y);
      expect(activity.y).toBeGreaterThan(occupancy.y);
    } else {
      expect(flow.width).toBeGreaterThan(width * 0.55);
      expect(occupancy.width).toBeGreaterThan(width * 0.25);
      expect(occupancy.x).toBeGreaterThan(flow.x + flow.width);
      expect(occupancy.y).toBe(flow.y);
      expect(occupancy.height).toBe(flow.height);
      expect(activity.y).toBeGreaterThanOrEqual(flow.y + flow.height);
    }
  }
});
