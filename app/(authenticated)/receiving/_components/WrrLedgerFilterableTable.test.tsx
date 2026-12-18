// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WrrLedgerFilterableTable } from "./WrrLedgerFilterableTable";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
}));

describe("WrrLedgerFilterableTable", () => {
  it("keeps one search and the contextual filters inside the ledger header card", () => {
    render(<WrrLedgerFilterableTable rows={[]} total={0} filters={{}} />);

    expect(screen.getByRole("heading", { name: "Incoming Transaction Ledger" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Search item, WRR, CIPL, lot, or organization" })).toHaveAttribute("maxLength", "100");
    expect(screen.getByRole("combobox", { name: "Inventory model" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /month.*from/i })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /month.*to/i })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Quick search records…")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Filter ledger" })).not.toBeInTheDocument();
  });

  it("applies inventory-model changes to the server URL without an Apply button", () => {
    render(<WrrLedgerFilterableTable rows={[]} total={0} filters={{}} />);

    fireEvent.change(screen.getByRole("combobox", { name: "Inventory model" }), { target: { value: "vmi" } });

    expect(replace).toHaveBeenCalledWith("/receiving?tab=ledger&flow=vmi", { scroll: false });
  });
});
