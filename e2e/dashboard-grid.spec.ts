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
  await page.setViewportSize({ width: 1600, height: 1200 });
  for (const width of [500, 900, 1300]) {
    await page.setContent(`
      <style>${css}</style>
      <div class="dashboard" style="width:${width}px">
        <div class="widgetGrid">
          <div class="widget" style="--grid-x:1;--grid-y:1;--grid-w:8;--grid-h:6">Flow</div>
          <div class="widget" style="--grid-x:9;--grid-y:1;--grid-w:4;--grid-h:6">Occupancy</div>
          <div class="widget" style="--grid-x:1;--grid-y:7;--grid-w:12;--grid-h:3">Activity</div>
        </div>
      </div>
    `);
    const [flow, occupancy, activity] = await page.locator(".widget").evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
    if (width < 1120) {
      expect(flow.width).toBe(width);
      expect(occupancy.width).toBe(width);
      expect(occupancy.y).toBeGreaterThan(flow.y);
      expect(activity.y).toBeGreaterThan(occupancy.y);
    } else {
      expect(flow.width).toBeGreaterThan(800);
      expect(occupancy.width).toBeGreaterThan(400);
      expect(occupancy.x).toBeGreaterThan(flow.x + flow.width);
      expect(occupancy.y).toBe(flow.y);
      expect(occupancy.height).toBe(flow.height);
      expect(activity.y).toBeGreaterThanOrEqual(flow.y + flow.height);
    }
  }
});
