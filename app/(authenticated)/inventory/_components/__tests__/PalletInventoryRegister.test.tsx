// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PalletInventoryRegister } from "../PalletInventoryRegister";
import type { PalletInventoryRow } from "@/lib/db/queries/pallet-inventory";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("@/components/inventory/PalletCompositionIllustration", () => ({
  PalletCompositionIllustration: () => <div aria-label="Pallet composition illustration" />,
}));

const pallet: PalletInventoryRow = {
  id: "pallet-row-1",
  palletId: "DSGC-PLT-20261216-000002",
  status: "active",
  cartonCount: 10,
  parentPalletId: null,
  locationId: "location-1",
  locationLabel: "A01-1",
  locationZone: "A",
  createdAt: new Date("2026-12-16T15:22:53.000Z"),
  contents: [{
    itemId: "item-1",
    itemCode: "1010230242-2",
    itemName: "Carrier Tape, S08 1000M",
    lotId: "lot-1",
    lotNumber: "1234569",
    quantity: 10,
    cartonCount: 10,
    totalCartons: 12,
    availableCartons: 7,
    pickedCartons: 2,
    shippedCartons: 0,
    reservedCartons: 1,
    heldCartons: 2,
    needsReview: false,
    wrrNumber: "WRR-2026-001",
    locations: [{ label: "A01-1", cartons: 10 }],
  }],
};

describe("PalletInventoryRegister", () => {
  it("uses a compact date-first table without Contents or Actions columns", () => {
    render(<PalletInventoryRegister pallets={[pallet]} />);

    expect(screen.getByRole("heading", { name: "Pallet monitoring" })).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText(pallet.palletId)).toBeInTheDocument();
    expect(within(table).getByText("Active")).toBeInTheDocument();
    expect(within(table).getByText("A01-1")).toBeInTheDocument();
    expect(within(table).getAllByText("10", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getByRole("combobox", { name: "Search pallets, contents, lots, WRRs, or locations" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Actions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Contents" })).not.toBeInTheDocument();
    expect(within(table).getByText("12/16/26")).toBeInTheDocument();
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent?.trim())).toEqual([
      expect.stringContaining("Date"),
      expect.stringContaining("Pallet ID"),
      expect.stringContaining("Status"),
      expect.stringContaining("Location"),
      expect.stringContaining("Cartons"),
      expect.stringContaining("Units"),
    ]);
    const dateHeader = screen.getByRole("columnheader", { name: "Date" });
    expect(dateHeader).toHaveAttribute("aria-sort", "none");
    fireEvent.click(screen.getByRole("button", { name: "Date" }));
    expect(screen.getByRole("columnheader", { name: "Date" })).toHaveAttribute("aria-sort", "descending");
    const row = within(table).getByText("12/16/26").closest("tr");
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "Filter by Date" }));
    expect(row).toHaveAttribute("aria-expanded", "false");
  });

  it("opens compact quantities and an in-place QR modal from the expanded row", () => {
    render(<PalletInventoryRegister pallets={[pallet]} />);

    const table = screen.getByRole("table");
    const dateCell = within(table).getByText("12/16/26");
    const row = dateCell.closest("tr");
    expect(row).toBeInTheDocument();
    fireEvent.click(row!);

    expect(within(table).getByText("Carrier Tape, S08 1000M")).toBeInTheDocument();
    expect(within(table).getByText(/WRR-2026-001/)).toBeInTheDocument();
    expect(within(table).getAllByText("Picked").length).toBeGreaterThan(0);
    expect(within(table).getAllByText((_, element) => element?.tagName === "P" && element.textContent?.includes("7 available") === true).length).toBeGreaterThan(0);
    expect(within(table).getAllByText(/A01-1/).length).toBeGreaterThan(1);
    expect(within(table).getAllByText("Reserved").length).toBeGreaterThan(0);
    expect(within(table).getByText("2 cartons quarantined")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "View QR" })[0]);
    expect(screen.getByRole("dialog", { name: "Pallet QR" })).toHaveTextContent(pallet.palletId);
    expect(screen.getByRole("button", { name: "Print" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Pallet QR" }));
    expect(screen.queryByRole("dialog", { name: "Pallet QR" })).not.toBeInTheDocument();
  });

  it("totals partial mixed-item quantities in the expanded pallet details", () => {
    const mixed = { ...pallet, contents: [pallet.contents[0], {
      ...pallet.contents[0], itemId: "item-2", lotId: "lot-2", itemCode: "MIX-2", lotNumber: "LOT-2",
      totalCartons: 4, cartonCount: 2, availableCartons: 1, reservedCartons: 0, pickedCartons: 1, shippedCartons: 2, heldCartons: 1, needsReview: false,
    }] };
    render(<PalletInventoryRegister pallets={[mixed]} />);
    fireEvent.click(within(screen.getByRole("table")).getByText("12/16/26").closest("tr")!);
    expect(screen.getAllByText("MIX-2 · Lot LOT-2").length).toBeGreaterThan(0);
    expect(screen.getAllByText((_, element) => element?.tagName === "P" && element.textContent?.includes("1 available") === true).length).toBeGreaterThan(0);
    expect(screen.getAllByText((_, element) => element?.tagName === "P" && element.textContent?.includes("2 shipped") === true).length).toBeGreaterThan(0);
  });

  it("keeps item, lot, and WRR search working without a visible Contents column", () => {
    render(<PalletInventoryRegister pallets={[pallet]} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Search pallets, contents, lots, WRRs, or locations" }), {
      target: { value: "WRR-2026-001" },
    });
    expect(within(screen.getByRole("table")).getByText(pallet.palletId)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Search pallets, contents, lots, WRRs, or locations" }), {
      target: { value: "no-match" },
    });
    expect(screen.getAllByText("No records match the current filters.")).toHaveLength(2);
  });

  it("shortens multi-location labels to the first location and additional count", () => {
    render(<PalletInventoryRegister pallets={[{ ...pallet, locationLabel: "A01-4, A01-5" }]} />);
    expect(screen.getAllByText("A01-4 +1").length).toBeGreaterThan(0);
  });

  it("shows every recorded location inside expanded details", () => {
    render(<PalletInventoryRegister pallets={[{ ...pallet, locationLabel: "A01-4, A01-5" }]} />);
    const table = screen.getByRole("table");
    fireEvent.click(within(table).getByText("12/16/26").closest("tr")!);
    expect(within(table).getAllByText(/A01-4, A01-5/).length).toBeGreaterThan(0);
  });
});
