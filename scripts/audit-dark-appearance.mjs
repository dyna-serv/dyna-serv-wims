import { readFile } from "node:fs/promises";
import path from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

// Exercise the compiled application stylesheet in Chromium without account data.
const file = path.resolve("app/globals.css");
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
  ]) {
    const measured = await ratio(selector);
    console.log(`${selector}: ${measured.toFixed(2)}:1`);
    assert.ok(measured >= minimum, `${selector} requires ${minimum}:1`);
  }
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
