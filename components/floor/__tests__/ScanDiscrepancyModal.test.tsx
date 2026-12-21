// @vitest-environment jsdom
// Traceability: ui-ux-design-plan.md §3, §13 floor rules (solid surfaces, >=16px text, 64/56px actions, focus ring).
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { ScanDiscrepancyModal } from "@/components/floor/ScanDiscrepancyModal";
import { assertFloorRules } from "./floor-rules";

const renderModal = (reason = "unknown_item") =>
  render(
    <ScanDiscrepancyModal isOpen onClose={() => {}} scannedBarcode="123" reason={reason} contextType="receiving" contextRef="WRR-1" />,
  );

describe("ScanDiscrepancyModal floor rules", () => {
  it("keeps keyboard focus inside the dialog and returns to scanning on Escape", () => {
    const onClose = vi.fn();
    render(<><input id="scan-flow-input" /><ScanDiscrepancyModal isOpen onClose={onClose} contextType="receiving" /></>);
    const close = screen.getByRole("button", { name: "Close modal" });
    const back = screen.getByRole("button", { name: "Back to scanning" });
    expect(back).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(back).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.getElementById("scan-flow-input")).toHaveFocus();
  });

  it.each(["unknown_item", "no_match", "duplicate", "unknown_error"])(
    "reason %s: no backdrop-/hover:/translucency, no small text, focus rings, aria-hidden icons",
    (reason) => {
      const { container } = renderModal(reason);
      assertFloorRules(container);
      expect(container.innerHTML).not.toMatch(/backdrop-|hover:/);
      expect(container.innerHTML).not.toMatch(/\bbg-\S+\/\d+/);
    },
  );

  it("renders nothing when closed", () => {
    const { container } = render(
      <ScanDiscrepancyModal isOpen={false} onClose={() => {}} contextType="receiving" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("overlay is solid bg-secondary and panel is bg-surface", () => {
    const { container } = renderModal();
    const overlay = container.firstElementChild as HTMLElement;
    expect(overlay.className.split(/\s+/)).toContain("bg-secondary");
    const panel = overlay.firstElementChild as HTMLElement;
    expect(panel.className.split(/\s+/)).toContain("bg-surface");
  });

  it("primary 'Back to scanning' is min-h-16 w-full; every other button is min-h-14", () => {
    renderModal();
    const primary = screen.getByRole("button", { name: /back to scanning/i });
    const cls = primary.className.split(/\s+/);
    expect(cls).toContain("min-h-16");
    expect(cls).toContain("w-full");
    for (const b of screen.getAllByRole("button")) {
      if (b === primary) continue;
      expect(b.className.split(/\s+/)).toContain("min-h-14");
    }
    for (const a of document.querySelectorAll("a")) {
      expect(a.className.split(/\s+/)).toContain("min-h-14");
      expect(a.className).toContain("focus-visible:ring-2");
    }
  });

  it("every interactive control (button and link) has a visible focus ring", () => {
    renderModal();
    for (const el of document.querySelectorAll("button, a")) {
      expect(el.className).toContain("focus-visible:ring-2");
    }
  });

  it("root is a floor surface dialog with no animate-in/fade-in", () => {
    const { container } = renderModal();
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute("data-surface", "floor");
    expect(root).toHaveAttribute("role", "dialog");
    expect(container.innerHTML).not.toMatch(/animate-in|fade-in/);
  });

  it("primary has ScanLine icon, text 'Back to scanning', and takes initial focus", () => {
    renderModal();
    const primary = screen.getByRole("button", { name: /back to scanning/i });
    expect(primary).toHaveFocus();
    expect(primary.querySelector("svg")!.getAttribute("class")).toMatch(/scan-line/);
    expect(primary.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("three labelled parts: What happened, Why, Next action", () => {
    renderModal();
    for (const l of ["What happened", "Why", "Next action"]) expect(screen.getByText(l)).toBeInTheDocument();
  });

  it("Back to scanning and the close button call onClose, then focus #scan-flow-input", () => {
    const onClose = vi.fn();
    const input = document.createElement("input");
    input.id = "scan-flow-input";
    document.body.appendChild(input);
    render(<ScanDiscrepancyModal isOpen onClose={onClose} reason="unknown_item" contextType="receiving" />);
    fireEvent.click(screen.getByRole("button", { name: /back to scanning/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(input).toHaveFocus();
    input.blur();
    fireEvent.click(screen.getByRole("button", { name: /close modal/i }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(input).toHaveFocus();
    input.remove();
  });

  it("Escape calls onClose and refocuses the scan input", () => {
    const onClose = vi.fn();
    const input = document.createElement("input");
    input.id = "scan-flow-input";
    document.body.appendChild(input);
    render(<ScanDiscrepancyModal isOpen onClose={onClose} reason="unknown_item" contextType="receiving" />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(input).toHaveFocus();
    input.remove();
  });

  it("dismiss works with no #scan-flow-input in the DOM", () => {
    const onClose = vi.fn();
    render(<ScanDiscrepancyModal isOpen onClose={onClose} reason="unknown_item" contextType="receiving" />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("reason wording", () => {
    const { unmount } = renderModal("unknown_item");
    expect(screen.getByText("This barcode isn't a registered item.")).toBeInTheDocument();
    unmount();
    const r2 = renderModal("fully_scanned");
    expect(screen.getByText("This line has already reached its expected carton quantity.")).toBeInTheDocument();
    r2.unmount();
  });

  it("unrecognised reason code shows generic copy and never the raw code", () => {
    const { container } = renderModal("zz_internal_code_42");
    expect(screen.getByText("The scanned barcode could not be processed.")).toBeInTheDocument();
    expect(container.textContent).not.toContain("zz_internal_code_42");
  });

  it("no reason's copy mentions 'server'", () => {
    for (const reason of [
      "expiry_acknowledgement_required", "expiry_review_stale", "unknown_item", "no_match", "duplicate",
      "over_quantity", "fully_scanned", "stale_scan", "invalid_barcode", "flow_type_mismatch",
      "pick_not_completed", "invalid_status", "wrong_item", "wrong_lot", "offline", "offline_blocked", "other",
    ]) {
      const { container, unmount } = renderModal(reason);
      expect(container.textContent, reason).not.toMatch(/server/i);
      unmount();
    }
  });

  const iconClass = (reason: string) => {
    const { container, unmount } = renderModal(reason);
    const svg = container.querySelector("h3")!.closest("div.flex")!.parentElement!.querySelector("svg")!;
    const c = svg.getAttribute("class") ?? "";
    unmount();
    return c;
  };

  it.each([
    ["wrong_item", /lucide-circle-x|lucide-x-circle/],
    ["wrong_lot", /lucide-circle-x|lucide-x-circle/],
    ["no_match", /lucide-circle-x|lucide-x-circle/],
    ["duplicate", /lucide-circle-x|lucide-x-circle/],
    ["duplicate_unit_scan", /lucide-circle-x|lucide-x-circle/],
    ["unknown_item", /lucide-ban/],
    ["pick_not_completed", /lucide-ban/],
    ["invalid_status", /lucide-ban/],
    ["offline", /lucide-cloud-off/],
    ["offline_blocked", /lucide-cloud-off/],
    ["stale_scan", /lucide-triangle-alert|lucide-alert-triangle/],
    ["something_else", /lucide-triangle-alert|lucide-alert-triangle/],
  ])("reason %s uses the specified icon", (reason, re) => {
    expect(iconClass(reason)).toMatch(re);
  });
});
