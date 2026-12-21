// @vitest-environment jsdom
//
// The movement tab's "Today" preset, its date filter and its daily grouping key
// are three separate expressions that must all agree. They are only correct if
// every one of them resolves the day in the *facility* zone, which is what
// `formatDateKey` does. Before the date/time sweep they disagreed: the filter
// bucketed by UTC while the preset read the viewer's browser locale, so at
// 00:30 Manila a UTC-set browser matched nothing.
//
// Traceability: specs/00-steering/date-time-sweep-remaining-2026-12-11.md §6.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ItemMovementRow } from "@/lib/db/queries/inventory";
import { DEFAULT_FORMAT_PREFERENCES, formatDateKey } from "@/lib/user-settings/format";
import { FormatSettingsProvider } from "@/components/global/FormatSettingsProvider";
import type { GroupedItem } from "../_components/StockViewFilterableRegister";
import { StockViewFilterableRegister } from "../_components/StockViewFilterableRegister";
import { ItemDetailModal } from "../_components/ItemDetailModal";

// Facility zone is Asia/Manila (UTC+8), the provider default this test renders
// under. "Now" is 2027-01-02 00:30 Manila — still 2027-01-01 in UTC.
const NOW = new Date("2027-01-01T16:30:00Z");
// 2027-01-02 01:00 Manila: today in the warehouse.
const TODAY_IN_MANILA = new Date("2027-01-01T17:00:00Z");
// 2027-01-01 18:00 Manila: yesterday in the warehouse, but the same UTC day as
// "now" — a UTC-bucketed filter wrongly keeps this one.
const YESTERDAY_IN_MANILA = new Date("2027-01-01T10:00:00Z");

const movement = (id: string, createdAt: Date, transactionNumber: string): ItemMovementRow => ({
  id,
  transactionNumber,
  movementType: "receive",
  qty: 100,
  flowType: "trading",
  lotNumber: `LOT-${id}`,
  fromLocationLabel: null,
  toLocationLabel: "A-01-01",
  wrrNumber: "WRR-0001",
  commercialInvoiceNo: null,
  pickListNumber: null,
  arReferenceNo: null,
  performedByUserName: "Floor Operator",
  performedByUserId: "11111111-2222-3333-4444-555555555555",
  createdAt,
});

const MOVEMENTS = [
  movement("today", TODAY_IN_MANILA, "TXN-TODAY"),
  movement("yesterday", YESTERDAY_IN_MANILA, "TXN-YESTERDAY"),
];

vi.mock("../_components/LotQrViewer", () => ({
  LotQrViewer: () => null,
}));

vi.mock("../_actions", () => ({
  getItemAuditDetailAction: vi.fn(async () => ({
    ok: true,
    item: {
      code: "ITM-0001",
      barcode: null,
      customerItemCode: null,
      supplierItemCode: null,
      dsgcItemNumber: null,
      uom: "PCS",
      spq: 10,
      currency: "USD",
      buyingPrice: null,
      sellingPrice: null,
      isActive: true,
      createdAt: new Date("2026-06-01T02:00:00Z"),
      updatedAt: new Date("2026-06-02T02:00:00Z"),
    },
    movements: MOVEMENTS,
  })),
}));

const groupedItem: GroupedItem = {
  itemId: "item-1",
  itemCode: "ITM-0001",
  itemName: "Hydraulic Seal Kit",
  organizationName: "Summit Industrial Supply",
  categoryName: "Spares",
  subcategoryName: null,
  inventoryModel: "TRADING",
  uom: "PCS",
  isPerishable: false,
  flowType: "trading",
  organizationId: "organization-1",
  availableQty: 200,
  codes: "ITM-0001",
  lotNumbers: "LOT-today",
  locationLabels: "A-01-01",
  customerName: null,
  totalIn: 200,
  totalOut: 0,
  spq: 10,
  boxesOnHand: 20,
  totalQty: 200,
  cbmOccupied: 1.5,
  lots: [],
};

async function openMovementsTab() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<ItemDetailModal isOpen onClose={() => {}} groupedItem={groupedItem} />);

  await waitFor(() => {
    expect(screen.getByRole("button", { name: /movement history & audit \(2\)/i })).toBeInTheDocument();
  });
  await user.click(screen.getByRole("button", { name: /movement history & audit \(2\)/i }));
  return user;
}

describe("ItemDetailModal — movement date filter", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sets the Today preset to the facility-zone date key", async () => {
    const user = await openMovementsTab();

    await user.click(screen.getByRole("button", { name: "Today" }));

    const input = screen.getByLabelText("Filter by specific date") as HTMLInputElement;
    expect(input.value).toBe(formatDateKey(NOW, DEFAULT_FORMAT_PREFERENCES));
    expect(input.value).toBe("2027-01-02");
  });

  it("keeps the movements the warehouse made today and drops the rest", async () => {
    const user = await openMovementsTab();

    // Unfiltered: both movements are listed.
    expect(screen.getAllByText("TXN-TODAY").length).toBeGreaterThan(0);
    expect(screen.getAllByText("TXN-YESTERDAY").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Today" }));

    // 01:00 Manila on 2 January is today; 18:00 Manila on 1 January is not,
    // even though both fall on 2027-01-01 in UTC.
    expect(screen.getAllByText("TXN-TODAY").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("TXN-YESTERDAY")).toHaveLength(0);
    expect(
      screen.queryByText(/No inventory movements match the selected date/i),
    ).not.toBeInTheDocument();
  });

  it("groups the day under the same key the filter uses", async () => {
    const user = await openMovementsTab();

    await user.click(screen.getByRole("button", { name: "Today" }));

    // Daily Trail header, rendered with formatDateLong in the facility zone.
    expect(screen.getByText("Saturday, 2 January 2027")).toBeInTheDocument();
  });
});

describe("ItemDetailModal — contextual movement help", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("explains the movement ledger, filtered delta, and table columns at their labels", async () => {
    const user = await openMovementsTab();
    const movementTab = screen.getByRole("button", { name: /movement history & audit \(2\)/i });
    const movementHelp = screen.getByRole("button", { name: "What does Movement History & Audit mean?" });

    expect(movementTab).toBeInTheDocument();
    await user.hover(movementHelp);
    expect(movementHelp).toHaveAttribute("aria-describedby");
    expect(screen.getByRole("tooltip")).toHaveTextContent("account and settings changes appear in Settings audit logs");

    const dailyTable = screen.getAllByRole("table", { name: "Daily movement ledger" })[0];
    const movementTypeHelp = within(dailyTable).getByRole("button", { name: "What does Movement Type mean?" });
    await user.hover(movementTypeHelp);
    expect(screen.getByRole("tooltip")).toHaveTextContent("The inventory operation recorded for an entry");

    const deltaHelp = screen.getByRole("button", { name: "What does Net Range Delta mean?" });
    await user.hover(deltaHelp);
    expect(screen.getByRole("tooltip")).toHaveTextContent("The signed stock change from matching receiving, putaway, picking, and dispatch movements");
    expect(screen.getByText("Net Range Delta")).toBeInTheDocument();
  });
});

describe("Master Inventory register — contextual column help", () => {
  it("removes the detached glossary and attaches definitions to their table labels", () => {
    render(
      <FormatSettingsProvider preferences={DEFAULT_FORMAT_PREFERENCES}>
        <StockViewFilterableRegister items={[]} />
      </FormatSettingsProvider>,
    );

    expect(screen.queryByText("Inventory terms:")).not.toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Master Inventory Register" });
    const spqHeader = within(table).getByRole("columnheader", { name: /SPQ/i });
    expect(within(spqHeader).getByRole("button", { name: "What does SPQ mean?" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: /CBM/i })).toBeInTheDocument();
  });
});
