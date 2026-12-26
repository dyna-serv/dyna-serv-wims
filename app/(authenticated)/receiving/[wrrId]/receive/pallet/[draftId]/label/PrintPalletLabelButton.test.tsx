// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrintPalletLabelButton, PrintSinglePalletLabelButton } from "./PrintPalletLabelButton";

afterEach(() => {
  delete document.body.dataset.palletLabelPrintMode;
  document.querySelectorAll<HTMLElement>(".pallet-label-print-card").forEach((card) => delete card.dataset.printTarget);
  vi.restoreAllMocks();
});

describe("pallet label printing", () => {
  it("prints all location labels together", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<><article className="pallet-label-print-card" data-pallet-label-key="draft-a:A01-1" /><article className="pallet-label-print-card" data-pallet-label-key="draft-a:B02-2" /><PrintPalletLabelButton labelCount={2} /></>);

    fireEvent.click(screen.getByRole("button", { name: "Print all 2 labels" }));

    expect(document.body.dataset.palletLabelPrintMode).toBe("all");
    expect(document.querySelectorAll('[data-print-target="false"]')).toHaveLength(2);
    expect(print).toHaveBeenCalledOnce();
  });

  it("targets one location label for individual printing", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<><article className="pallet-label-print-card" data-pallet-label-key="draft-a:A01-1" /><article className="pallet-label-print-card" data-pallet-label-key="draft-a:B02-2" /><PrintSinglePalletLabelButton labelKey="draft-a:B02-2" locationLabel="B02-2" /></>);

    fireEvent.click(screen.getByRole("button", { name: "Print label for B02-2" }));

    expect(document.body.dataset.palletLabelPrintMode).toBe("single");
    expect(document.querySelector('[data-pallet-label-key="draft-a:B02-2"]')).toHaveAttribute("data-print-target", "true");
    expect(document.querySelector('[data-pallet-label-key="draft-a:A01-1"]')).toHaveAttribute("data-print-target", "false");
    expect(print).toHaveBeenCalledOnce();
  });
});
