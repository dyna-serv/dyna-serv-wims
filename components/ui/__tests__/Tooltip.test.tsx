// @vitest-environment jsdom
//
// RED-step test for BoardUI slice 9 (toast + tooltip) — the tooltip half.
//
// Two things govern this component.
//
// 1. `boardui-component-mapping.md` line 26: Tooltip is free, but it "must not
//    be the only way to show required information on a floor screen". That is a
//    hard constraint, not a preference — a warehouseman on a handheld with
//    gloves has no hover, and a tooltip that only opens on hover is invisible to
//    them. So the tooltip is office-only progressive disclosure, and the guard
//    below is a source scan over `components/floor/`.
//
// 2. BoardUI's own tooltip (https://www.boardui.com/r/tooltip.json) is a
//    `react-aria-components` `TooltipTrigger` + `Tooltip` pair whose API shares
//    nothing with ours: no `content`, no `position`, and the trigger must be a
//    focusable react-aria component. Seventeen files import our `content` /
//    `position` shape. Slice 9 therefore takes BoardUI's *appearance* and keeps
//    our API — the same call slice 7 made for `Input`.

import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Tooltip } from "../Tooltip";

const ROOT = path.resolve(__dirname, "..", "..", "..");

/** `Tooltip.tsx` with its comments stripped: its C5 provenance header names
 *  the blur, the dark slate surface and the bare z-index that BoardUI's own
 *  copy carries and this one drops, so these scans read the code only. */
function tooltipSource(): string {
  return fs
    .readFileSync(path.join(ROOT, "components", "ui", "Tooltip.tsx"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

describe("Tooltip — the API the 17 call sites rely on", () => {
  it("renders its children without the tooltip until it is opened", () => {
    render(
      <Tooltip content="Average of the last 30 days">
        <button type="button">Throughput</button>
      </Tooltip>,
    );
    expect(screen.getByRole("button", { name: "Throughput" })).toBeTruthy();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens on hover and closes again", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Average of the last 30 days">
        <button type="button">Throughput</button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole("button", { name: "Throughput" }));
    expect(screen.getByRole("tooltip").textContent).toBe("Average of the last 30 days");
    await user.unhover(screen.getByRole("button", { name: "Throughput" }));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens on keyboard focus, so it is reachable without a pointer", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Average of the last 30 days">
        <button type="button">Throughput</button>
      </Tooltip>,
    );
    await user.tab();
    expect(screen.getByRole("tooltip")).toBeTruthy();
  });

  it("renders only the children when `content` is empty", () => {
    render(
      <Tooltip content="">
        <span>Bare</span>
      </Tooltip>,
    );
    expect(screen.getByText("Bare")).toBeTruthy();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it.each(["top", "bottom", "left", "right"] as const)("accepts position=%s", async (position) => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Copy" position={position}>
        <button type="button">{position}</button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole("button", { name: position }));
    expect(screen.getByRole("tooltip")).toBeTruthy();
  });

  it("still appends a caller's className to the wrapper", () => {
    const { container } = render(
      <Tooltip content="Copy" className="ml-1">
        <span>Wrapped</span>
      </Tooltip>,
    );
    expect(container.querySelector(".ml-1")).toBeTruthy();
  });

  it("describes its trigger for assistive technology", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Average of the last 30 days">
        <button type="button">Throughput</button>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "Throughput" });
    await user.hover(trigger);
    expect(trigger.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
  });

  it("dismisses on Escape while keeping the trigger focused", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Average of the last 30 days">
        <button type="button">Throughput</button>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "Throughput" });
    await user.tab();
    await waitFor(() => expect(screen.getByRole("tooltip")).toBeTruthy());

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("opens on touch activation without requiring hover", async () => {
    render(
      <Tooltip content="Average of the last 30 days">
        <button type="button">Throughput</button>
      </Tooltip>,
    );
    fireEvent.touchStart(screen.getByRole("button", { name: "Throughput" }));
    await waitFor(() => expect(screen.getByRole("tooltip")).toBeTruthy());
  });
});

describe("Tooltip — floor rules (ui-ux-design-plan.md §3, §10, §13)", () => {
  // Tooltips are office-only (Product Owner, 2026-12-12). That is a stronger
  // line than `boardui-component-mapping.md:26`'s "must not be the only way to
  // show required information on a floor screen", and an easier one to hold:
  // rather than auditing each tooltip for whether its copy is required, no
  // floor surface renders one at all. Asserted as an absence so a later
  // session cannot quietly reintroduce one.
  it("is never rendered on a floor screen", () => {
    const floorDir = path.join(ROOT, "components", "floor");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "__tests__") walk(full);
          continue;
        }
        if (!/\.tsx?$/.test(entry.name)) continue;
        if (/\bTooltip\b/.test(fs.readFileSync(full, "utf8"))) {
          offenders.push(path.relative(ROOT, full));
        }
      }
    };
    walk(floorDir);
    expect(offenders).toEqual([]);
  });

  it("carries no glass: no backdrop blur and no translucent surface", () => {
    const source = tooltipSource();
    expect(source).not.toMatch(/backdrop-blur/);
    expect(source).not.toMatch(/\bblur-/);
    expect(source).not.toMatch(/bg-\w[\w-]*\/\d/);
  });

  it("sits on the tooltip layer of the slice 9 ladder", () => {
    expect(tooltipSource()).toContain("z-(--z-tooltip)");
  });

  it("does not paint 12px text — the office minimum step is 14px", () => {
    expect(tooltipSource()).not.toMatch(/\btext-xs\b/);
    expect(tooltipSource()).not.toMatch(/text-\[1[0-3]px\]/);
  });

  it("stands transitions down under prefers-reduced-motion", () => {
    expect(tooltipSource()).toMatch(/motion-reduce:/);
  });

  it("paints with theme tokens, never a raw hex or a one-off slate colour", () => {
    const source = tooltipSource();
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/\b(?:bg|text|border)-slate-/);
  });
});
