// @vitest-environment jsdom
//
// RED-step test for BoardUI slice 9 (toast + tooltip) — the toast half.
//
// There is no shared toast on `v1`. `WarehouseReportsHub.tsx` and
// `OperationsDashboard.tsx` each hand-roll one with `useState` plus inline
// markup, and the two copies have already drifted apart. Slice 9 replaces both
// with one region built from BoardUI's free `toast` + `notification` registry
// items.
//
// What this holds:
//   - the store behaves (show, replace by id, dismiss, limit);
//   - the card is announced to assistive technology, errors as alerts;
//   - the dismiss control is a real touch target, not the 11px underlined
//     "Dismiss" text link both hand-rolled copies use;
//   - the copy follows `error-message-writing-guide.md`;
//   - no glass, no raw hex, nothing under 16px, and the region sits on the
//     slice 9 stacking ladder.

import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast, Toaster } from "../Toast";

const ROOT = path.resolve(__dirname, "..", "..", "..", "..");

function read(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

/** The same file with its comments stripped: each copied BoardUI file carries
 *  a C5 provenance header naming the blur and the bare z-index it drops. */
function code(relativePath: string): string {
  return read(relativePath)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

beforeEach(() => {
  toast.clear();
});

afterEach(() => {
  toast.clear();
});

describe("Toast — the store", () => {
  it("shows nothing until something is raised", () => {
    render(<Toaster />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("raises a success toast that names the record and the next action", async () => {
    render(<Toaster />);
    act(() => {
      toast.success("Report generated for WRR-1042.", { description: "Open it from Documents." });
    });
    expect((await screen.findByRole("status")).textContent).toContain("Report generated for WRR-1042.");
    expect(screen.getByText("Open it from Documents.")).toBeTruthy();
  });

  it("announces an error as an alert, not as a polite status", async () => {
    render(<Toaster />);
    act(() => {
      toast.error("The report could not be generated. Try again.");
    });
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("replaces a toast raised again under the same id instead of stacking a duplicate", async () => {
    render(<Toaster />);
    act(() => {
      toast("Generating the report…", { id: "report", duration: Infinity });
    });
    await screen.findByText("Generating the report…");
    act(() => {
      toast.update("report", { title: "Report generated for WRR-1042.", status: "success" });
    });
    await waitFor(() => expect(screen.queryByText("Generating the report…")).toBeNull());
    expect(screen.getByText("Report generated for WRR-1042.")).toBeTruthy();
  });

  it("holds no more than the stack limit on screen at once", async () => {
    render(<Toaster limit={3} />);
    act(() => {
      for (let i = 1; i <= 5; i += 1) toast.success(`Report ${i} generated.`, { duration: Infinity });
    });
    await waitFor(() => expect(screen.getAllByRole("status").length).toBe(3));
    expect(screen.queryByText("Report 1 generated.")).toBeNull();
    expect(screen.getByText("Report 5 generated.")).toBeTruthy();
  });

  it("a second Toaster renders nothing, so a nested layout never doubles a toast", async () => {
    render(
      <>
        <Toaster />
        <Toaster />
      </>,
    );
    act(() => {
      toast.success("Report generated for WRR-1042.");
    });
    await waitFor(() => expect(screen.getAllByRole("status").length).toBe(1));
  });
});

describe("Toast — dismissal", () => {
  it("gives the close control a 44px square touch target, not an 11px text link", async () => {
    render(<Toaster />);
    act(() => {
      toast.success("Report generated for WRR-1042.");
    });
    const close = await screen.findByRole("button", { name: /dismiss/i });
    expect(close.className).toContain("min-h-office-control");
    expect(close.className).toContain("min-w-office-control");
  });

  it("dismisses on press and calls back once it has left", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(<Toaster />);
    act(() => {
      toast.success("Report generated for WRR-1042.", { onDismiss });
    });
    await user.click(await screen.findByRole("button", { name: /dismiss/i }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("a toast that carries an action never removes itself under the user", async () => {
    render(<Toaster />);
    act(() => {
      toast.error("The document could not be generated. Retry generating it.", {
        actions: [{ label: "Retry", onClick: () => {} }],
      });
    });
    const card = await screen.findByRole("alert");
    expect(card.getAttribute("data-auto-dismiss")).toBe("false");
  });
});

describe("Toast — copy (error-message-writing-guide.md)", () => {
  it("refuses a vague success statement", () => {
    for (const vague of ["Success", "Done", "Everything is complete", "OK"]) {
      expect(() => toast.success(vague)).toThrow(/error-message-writing-guide/);
    }
  });

  it("accepts a statement that names what completed", () => {
    expect(() => toast.success("Receiving confirmed for WRR-1042.")).not.toThrow();
  });

  it("the replaced screens no longer hand-roll a toast", () => {
    for (const file of [
      "components/reports/WarehouseReportsHub.tsx",
      "components/dashboard/OperationsDashboard.tsx",
    ]) {
      const source = read(file);
      expect(source).not.toMatch(/border-emerald-200 bg-emerald-50/);
      expect(source).not.toMatch(/border-rose-200 bg-rose-50/);
      expect(source).toMatch(/from "@\/components\/ui\/boardui\/Toast"/);
    }
  });
});

describe("Toast — floor rules (ui-ux-design-plan.md §3, §10, §13)", () => {
  const sources = [
    "components/ui/boardui/Toast.tsx",
    "components/ui/boardui/Notification.tsx",
  ];

  it.each(sources)("%s carries no glass", (file) => {
    const source = code(file);
    expect(source).not.toMatch(/backdrop-blur/);
    expect(source).not.toMatch(/\bblur-/);
    expect(source).not.toMatch(/blur\(/);
  });

  it.each(sources)("%s uses no raw hex", (file) => {
    expect(code(file)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it.each(sources)("%s paints no text below 16px", (file) => {
    const source = code(file);
    expect(source).not.toMatch(/\btext-(?:xs|\[1[0-5]px\])\b/);
  });

  it("the region sits on the toast layer of the slice 9 ladder", () => {
    expect(read("components/ui/boardui/Notification.tsx")).toContain("z-(--z-toast)");
  });

});

/**
 * Toasts are office-only (Product Owner, 2026-12-12). A floor screen confirms
 * work inline, on the screen that did it — a transient overlay that counts
 * itself down is the wrong carrier for something a warehouseman on a handheld
 * must act on, and they may be holding a carton when it leaves.
 *
 * These assert an *absence*, on purpose: the pressure to "just show a toast"
 * on the floor will come back, and a comment would not stop it.
 */
describe("Toast — office only", () => {
  const walk = (dir: string, visit: (file: string, source: string) => void) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "__tests__" && entry.name !== "node_modules") walk(full, visit);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name)) continue;
      visit(path.relative(ROOT, full).replace(/\\/g, "/"), fs.readFileSync(full, "utf8"));
    }
  };

  it("no floor component raises a toast or mounts the region", () => {
    const offenders: string[] = [];
    walk(path.join(ROOT, "components", "floor"), (file, source) => {
      if (/boardui\/Toast|<Toaster\b/.test(source)) offenders.push(file);
    });
    expect(offenders).toEqual([]);
  });

  it("the region is mounted only where the office screens that raise toasts live", () => {
    // A region in a shared layout would also mount on every floor route, since
    // floor is a per-component surface on `v1` and not a route group of its
    // own. The Toaster's single-owner rule means several office mounts still
    // draw one stack. Add a screen here only once it is an office screen.
    const allowed = new Set([
      "components/reports/WarehouseReportsHub.tsx",
      "components/dashboard/OperationsDashboard.tsx",
      "components/ui/boardui/Toast.tsx",
      "app/(authenticated)/master-data/layout.tsx",
      "app/(authenticated)/documents/layout.tsx",
    ]);
    const mounts: string[] = [];
    for (const dir of ["components", "app"]) {
      walk(path.join(ROOT, dir), (file, source) => {
        if (/<Toaster\b/.test(source) && !allowed.has(file)) mounts.push(file);
      });
    }
    expect(mounts).toEqual([]);
  });
});
