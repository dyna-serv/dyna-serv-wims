// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StockViewFilterableRegister, type GroupedItem } from "../StockViewFilterableRegister";

vi.mock("@/components/global/FormatSettingsProvider", () => ({
  useFormatSettings: () => ({ formatCalendarDate: (value: Date) => String(value) }),
}));
vi.mock("../LotQrViewer", () => ({ LotQrViewer: () => null }));
vi.mock("../ItemDetailModal", () => ({ ItemDetailModal: () => null }));
vi.mock("@/components/tables/DataTable", () => ({
  DataTable: ({ columns, data, isRowExpanded, renderRowSubComponent }: {
    columns: { id?: string; cell: (info: { row: { original: GroupedItem } }) => React.ReactNode }[];
    data: GroupedItem[];
    isRowExpanded?: (row: { original: GroupedItem }) => boolean;
    renderRowSubComponent?: (args: { row: { original: GroupedItem } }) => React.ReactNode;
  }) => (
    <div>
      {data.map((item) => (
        <div key={item.itemId}>
          {columns.find((column) => column.id === "lotsAndLocations")?.cell({ row: { original: item } })}
          {isRowExpanded?.({ original: item }) && renderRowSubComponent?.({ row: { original: item } })}
        </div>
      ))}
    </div>
  ),
}));

function item(itemId: string, lotCount: number): GroupedItem {
  return {
    itemId, itemCode: itemId, itemName: itemId, categoryName: null, subcategoryName: null,
    inventoryModel: "TRADING", uom: "PCS", isPerishable: false, flowType: "trading",
    organizationId: null, availableQty: 0, codes: "", lotNumbers: "", locationLabels: "",
    customerName: null, totalIn: 0, totalOut: 0, spq: 1, boxesOnHand: 0, totalQty: 0,
    cbmOccupied: 0,
    lots: Array.from({ length: lotCount }, (_, index) => ({
      lotId: String(index), lotNumber: String(index), lotStatus: "available",
      manufactureDate: null, expiryDate: null, receivedAt: "2026-01-01",
      locationLabels: ["A"], availableQty: 0, onHandQty: 0, committedQty: 0,
      expiryBlockedQty: 0, expiryAcknowledgementRequiredQty: 0, qualityUnavailableQty: 0, priority: 0,
    })),
  };
}

describe("stock register lot and location pills", () => {
  it("keeps the same width for different counts and exposes expansion state", () => {
    render(<StockViewFilterableRegister items={[item("A", 1), item("B", 12)]} />);
    const first = screen.getByRole("button", { name: "Show lots and locations for A, 1 lot across 1 location" });
    const second = screen.getByRole("button", { name: "Show lots and locations for B, 12 lots across 1 location" });
    expect(first.className).toContain("w-44");
    expect(second.className).toContain("w-44");
    fireEvent.click(first);
    expect(screen.getByRole("button", { name: "Hide lots and locations for A, 1 lot across 1 location" }).getAttribute("aria-expanded")).toBe("true");
    expect(second.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps large counts compact while exposing the full count", () => {
    render(<StockViewFilterableRegister items={[item("A", 1200)]} />);
    const pill = screen.getByRole("button", { name: "Show lots and locations for A, 1200 lots across 1 location" });
    expect(pill.textContent).toContain("1.2K Lots");
    expect(pill.getAttribute("title")).toBe("View 1200 lot(s) across 1 location(s)");
  });

  it("keeps the lot disclosure focused on stock details without pallet UI", () => {
    const stock = item("A", 1);
    stock.lots[0].onHandQty = 3;
    stock.lots[0].locationLabels = ["A1-01", "A1-02"];
    render(<StockViewFilterableRegister items={[stock]} />);

    fireEvent.click(screen.getByRole("button", { name: "Show lots and locations for A, 1 lot across 2 locations" }));
    fireEvent.click(screen.getByText("0").closest("summary")!);
    expect(screen.getByText("Manufactured:")).toBeInTheDocument();
    expect(screen.getByText("On hand:")).toBeInTheDocument();
    expect(screen.queryByText(/No pallet ID/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pallets ·/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/DSGC-PLT/)).not.toBeInTheDocument();
  });

  it("keeps balance and location visible for legacy stock", () => {
    const stock = item("A", 1);
    stock.lots[0].onHandQty = 7500;
    stock.lots[0].locationLabels = ["C3-03"];
    render(<StockViewFilterableRegister items={[stock]} />);

    fireEvent.click(screen.getByRole("button", { name: "Show lots and locations for A, 1 lot across 1 location" }));
    fireEvent.click(screen.getByText("0").closest("summary")!);
    expect(screen.getByText("7,500 PCS")).toBeInTheDocument();
    expect(screen.getByText("C3-03")).toBeInTheDocument();
    expect(screen.queryByText(/Unassigned to pallet/i)).not.toBeInTheDocument();
  });
});
