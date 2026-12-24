// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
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
    wrrNumber: "WRR-2026-001",
  }],
};

describe("PalletInventoryRegister", () => {
  it("uses the shared table with searchable pallet fields and readable record values", () => {
    render(<PalletInventoryRegister pallets={[pallet]} />);

    expect(screen.getByRole("heading", { name: "Pallet monitoring" })).toBeInTheDocument();
    expect(screen.getAllByText(pallet.palletId).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Available").length).toBeGreaterThan(0);
    expect(screen.getAllByText("A01-1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("10", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("1 item/lot row").length).toBeGreaterThan(0);
    expect(screen.getByRole("combobox", { name: "Search pallets, contents, lots, WRRs, or locations" })).toBeInTheDocument();
    const openRecordLinks = screen.getAllByRole("link", { name: "Open record" });
    expect(openRecordLinks.length).toBeGreaterThan(0);
    expect(openRecordLinks[0]).toHaveAttribute("href", `/inventory/pallets/${encodeURIComponent(pallet.palletId)}`);
  });

  it("opens the manifest as a shared expandable row detail", () => {
    render(<PalletInventoryRegister pallets={[pallet]} />);

    fireEvent.click(screen.getAllByRole("button", { name: `View manifest for pallet ${pallet.palletId}` })[0]);

    expect(screen.getAllByRole("heading", { name: "Pallet manifest" }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Carrier Tape, S08 1000M").length).toBeGreaterThan(0);
    expect(screen.getAllByText("WRR WRR-2026-001", { exact: false }).length).toBeGreaterThan(0);
  });
});
