// RED-step test for BoardUI slice 9 (toast + tooltip) — the stacking order.
//
// Why this test exists
// --------------------
// Slice 4 found the clash and left it: `menu-styles.ts` claims `z-110` clears
// the modal layer. Slice 9 adds two more floating layers (tooltip, toast), so the order is
// settled here as named tokens rather than as magic numbers spread across
// files, and this test is what holds it.
//
// The ladder, lowest first:
//
//   --z-shell    40   app chrome: header, sidebar, floor bottom tab bar
//   --z-modal   100   modal and drawer surfaces, and their backdrops
//   --z-menu    110   dropdown and select panels
//   --z-tooltip 120   tooltips (above a menu, because a menu row can carry one)
//   --z-toast   130   the toast region (never covered by anything)
//
// Like `menu-tokens.test.ts`, this asserts on the CSS the browser actually
// sees, compiled by the real Tailwind v4 pipeline, not on the text of the
// stylesheet.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, beforeAll } from "vitest";

const ROOT = path.resolve(__dirname, "..", "..", "..", "..");

const LAYERS = ["shell", "modal", "menu", "tooltip", "toast"] as const;

const PROBE_CANDIDATES = LAYERS.map((layer) => `z-(--z-${layer})`);

let css = "";

function themeValue(name: string): string {
  const match = css.match(new RegExp(`${name}\\s*:\\s*([^;]+);`));
  if (!match) throw new Error(`theme variable ${name} is not declared in the compiled CSS`);
  return match[1].trim();
}

function read(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

/**
 * The same file with its comments removed. Every copied BoardUI file carries a
 * C5 provenance header that names what it deviates from — including the bare
 * `z-110` / `z-130` the ladder replaces — so these scans look at the code only.
 */
function code(relativePath: string): string {
  return read(relativePath)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

describe("BoardUI slice 9 — the floating-layer stacking order", () => {
  beforeAll(() => {
    css = execFileSync(
      process.execPath,
      [path.join(ROOT, "scripts", "compile-app-css.mjs"), PROBE_CANDIDATES.join(" ")],
      { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
  }, 120_000);

  describe("the tokens exist and are ordered", () => {
    it.each(LAYERS)("--z-%s is declared", (layer) => {
      expect(() => themeValue(`--z-${layer}`)).not.toThrow();
    });

    it("the ladder ascends strictly: shell < modal < menu < tooltip < toast", () => {
      const values = LAYERS.map((layer) => Number(themeValue(`--z-${layer}`)));
      expect(values.every((value) => Number.isFinite(value))).toBe(true);
      for (let i = 1; i < values.length; i += 1) {
        expect(values[i]).toBeGreaterThan(values[i - 1]);
      }
    });

    it("a tooltip opened from a menu row paints over that menu", () => {
      expect(Number(themeValue("--z-tooltip"))).toBeGreaterThan(Number(themeValue("--z-menu")));
    });

    it("the toast region is the top layer — nothing in the app covers it", () => {
      const toast = Number(themeValue("--z-toast"));
      for (const layer of LAYERS) {
        if (layer === "toast") continue;
        expect(toast).toBeGreaterThan(Number(themeValue(`--z-${layer}`)));
      }
    });
  });

  describe("the floating surfaces name the tokens instead of a number", () => {
    it.each([
      ["components/ui/boardui/menu-styles.ts", "menu"],
      ["components/ui/boardui/Notification.tsx", "toast"],
      ["components/ui/Tooltip.tsx", "tooltip"],
      ["components/ui/Modal.tsx", "modal"],
    ])("%s uses z-(--z-%s)", (file, layer) => {
      expect(read(file)).toContain(`z-(--z-${layer})`);
    });

    it.each([
      "components/ui/boardui/menu-styles.ts",
      "components/ui/boardui/Toast.tsx",
      "components/ui/boardui/Notification.tsx",
      "components/ui/Tooltip.tsx",
    ])("%s carries no bare numeric z-index utility", (file) => {
      // `z-10` on a child inside an already-stacked surface is still a magic
      // number at a floating layer: the whole point of the ladder is that a
      // reader never has to guess which number wins.
      const bare = code(file).match(/\bz-(?:\[)?-?\d+\]?/g) ?? [];
      expect(bare).toEqual([]);
    });

  });
});
