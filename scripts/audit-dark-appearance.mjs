import { readFile } from "node:fs/promises";
import path from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

// Exercise the compiled application stylesheet in Chromium without account data.
const file = process.env.DARK_AUDIT_CSS ?? path.resolve("app/globals.css");
const css = (await postcss([tailwind()]).process(await readFile(file, "utf8"), { from: file })).css;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><html data-theme="dark"><head></head><body>
    <main data-surface="floor">
      <section class="bg-surface text-text-primary">
        <p id="body" class="text-text-primary">Confirm pallet placement</p>
        <p id="muted" class="text-text-grey">Location details</p>
        <a id="link" href="#" class="text-primary">Review location</a>
        <button id="action" class="bg-primary text-white">Confirm placement</button>
      </section>
      ${["success", "warning", "error", "info"].map((tone) =>
        `<div id="${tone}" data-ui-tone="${tone}" role="alert"><h4>Workflow status</h4><p>Review the record.</p></div>`
      ).join("")}
      <div class="bg-amber-50 text-amber-800" id="legacy"><span class="text-amber-800">Pending review</span></div>
      <div data-document-root class="bg-surface-white text-on-surface">
        <p id="paper-title" class="text-slate-900">Receiving record</p>
        <div class="bg-slate-100"><span id="paper-detail" class="text-slate-600">Record details</span></div>
      </div>
    </main>
    <main data-surface="office">
      <section id="metallic-card" class="bg-surface">
        <p id="metallic-body" class="text-text-primary">Inventory overview</p>
        <p id="metallic-secondary" class="text-text-secondary">Updated this shift</p>
        <a id="metallic-link" href="#">Open inventory</a>
      </section>
      <section id="metallic-input-shell" class="bg-surface">
        <input id="metallic-input" aria-label="Search inventory" value="Pallet 42" />
      </section>
      <nav id="sidebar" data-testid="desktop-sidebar" aria-label="Primary navigation"><a id="sidebar-active" aria-current="page">Master Inventory</a></nav>
      <svg id="warehouse-map" viewBox="0 0 10 10"><rect id="map-area" x="1" y="1" width="8" height="8" fill="#E2E8F0" stroke="#475569" /></svg>
      <div class="recharts-wrapper"><svg class="recharts-surface"><path id="chart-series" fill="#2E4094" stroke="#2E4094" /></svg></div>
    </main></body></html>`);
  await page.addStyleTag({ content: css });

  const ratio = async (selector) => page.locator(selector).evaluate((element) => {
    const parse = (value) => value.match(/[\d.]+/g).map(Number);
    const luminance = (rgb) => {
      const [r, g, b] = rgb.slice(0, 3).map((v) => {
        v /= 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const foreground = luminance(parse(getComputedStyle(element).color));
    let surface = element;
    let background;
    while (surface) {
      const color = parse(getComputedStyle(surface).backgroundColor);
      if (color.length === 3 || color[3] === 1) {
        background = luminance(color);
        break;
      }
      surface = surface.parentElement;
    }
    if (background === undefined) throw new Error("No opaque background");
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });

  for (const [selector, minimum] of [
    ["#body", 7], ["#muted", 7], ["#link", 7], ["#action", 4.5],
    ["#success h4", 4.5], ["#warning h4", 4.5], ["#error h4", 4.5],
    ["#info h4", 4.5], ["#legacy span", 4.5],
    ["#metallic-body", 7], ["#metallic-secondary", 7], ["#metallic-link", 4.5],
    ["#metallic-input", 7],
  ]) {
    const measured = await ratio(selector);
    console.log(`${selector}: ${measured.toFixed(2)}:1`);
    assert.ok(measured >= minimum, `${selector} requires ${minimum}:1`);
  }
  assert.match(await page.locator("#metallic-card").evaluate((el) => getComputedStyle(el).backgroundImage), /linear-gradient/);
  assert.equal(await page.locator("#sidebar").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(44, 44, 43)");
  assert.notEqual(await page.locator("#sidebar").evaluate((el) => getComputedStyle(el).boxShadow), "none");
  assert.ok(await ratio("#sidebar-active") >= 7);
  assert.equal(await page.locator("#map-area").evaluate((el) => getComputedStyle(el).fill), "rgb(65, 65, 63)");
  assert.equal(await page.locator("#map-area").evaluate((el) => getComputedStyle(el).stroke), "rgb(155, 167, 185)");
  assert.equal(await page.locator("#chart-series").evaluate((el) => getComputedStyle(el).fill), "rgb(147, 197, 253)");
  assert.equal(await page.locator("#chart-series").evaluate((el) => getComputedStyle(el).stroke), "rgb(147, 197, 253)");
  assert.equal(await page.locator("main[data-surface=\"floor\"] .bg-surface").evaluate((el) => getComputedStyle(el).backgroundImage), "none");
  assert.equal(await page.locator("#metallic-card").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(54, 54, 52)");
  await page.locator("#metallic-card").evaluate((el) => {
    el.style.setProperty("background-color", "#434342", "important");
    el.style.setProperty("background-image", "none", "important");
  });
  assert.ok(await ratio("#metallic-body") >= 7, "Primary card text should retain AAA contrast over the gradient highlight");
  assert.ok(await ratio("#metallic-secondary") >= 7, "Secondary card text should retain AAA contrast over the gradient highlight");
  assert.ok(await ratio("#metallic-link") >= 4.5, "Links should retain AA contrast over the gradient highlight");
  await page.locator("html").evaluate((el) => el.setAttribute("data-high-contrast", "true"));
  assert.ok(await ratio("#metallic-secondary") >= 7, "High-contrast text should retain AAA contrast");
  await page.locator("html").evaluate((el) => el.removeAttribute("data-high-contrast"));
  await page.keyboard.press("Tab");
  assert.equal(await page.locator("#link").evaluate((el) => getComputedStyle(el).outlineStyle), "solid");
  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(await page.locator("#link").evaluate((el) => getComputedStyle(el).outlineStyle), "solid");
  await page.emulateMedia({ forcedColors: "none", contrast: "more" });
  assert.ok(await ratio("#muted") >= 7);
  await page.emulateMedia({ media: "print" });
  assert.ok(await ratio("#paper-title") >= 7);
  assert.ok(await ratio("#paper-detail") >= 4.5);
  console.log("Dark appearance fixture passed.");
} finally {
  await browser.close();
}
