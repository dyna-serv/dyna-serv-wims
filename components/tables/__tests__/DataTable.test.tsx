// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import React from "react";
import { MasterInventoryTable, type MasterInventoryRow } from "../MasterInventoryTable";
import { TransactionLedgerTable, type TransactionLedgerRow } from "../TransactionLedgerTable";
import { OrganizationsEnrollmentTable } from "../OrganizationsEnrollmentTable";
import type { PartyListRow } from "@/lib/db/queries/parties";
import { customFilterFns, DataTable } from "../DataTable";

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();
  return {
    ...actual,
    usePathname: () => "/enrollment",
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  };
});

const mockInventoryData: MasterInventoryRow[] = [
  {
    id: "item-1",
    itemCode: "TRD-PUMP-01",
    itemName: "Hydraulic Pump 500W",
    inventoryModel: "Trading",
    categoryName: "Mechanical",
    subcategoryName: "Pumps",
    status: "In-Stock",
    totalStock: 500,
    availableStock: 450,
    uom: "Piece",
    primaryLocation: "A-01",
  },
  {
    id: "item-2",
    itemCode: "VMI-VALVE-02",
    itemName: "Solenoid Valve 24V",
    inventoryModel: "VMI",
    categoryName: "Mechanical",
    subcategoryName: "Valves",
    status: "Low Stock",
    totalStock: 50,
    availableStock: 30,
    uom: "Piece",
    primaryLocation: "B-02",
  },
  {
    id: "item-3",
    itemCode: "TRD-ELEC-01",
    itemName: "Optical Sensor Pro",
    inventoryModel: "Trading",
    categoryName: "Electrical",
    subcategoryName: "Sensors",
    status: "Out of Stock",
    totalStock: 0,
    availableStock: 0,
    uom: "Piece",
    primaryLocation: "C-01",
  },
];

const mockLedgerData: TransactionLedgerRow[] = [
  {
    id: "tx-1",
    timestamp: "2026-08-20T10:00:00Z",
    transactionType: "Receiving",
    referenceDocument: "WRR-2026-0891",
    inventoryModel: "Trading",
    actorName: "John Doe",
    hasVariance: false,
    expectedQty: 100,
    actualQty: 100,
    uom: "Piece",
    locationLabel: "A-01",
  },
  {
    id: "tx-2",
    timestamp: "2026-08-21T14:30:00Z",
    transactionType: "Dispatch",
    referenceDocument: "PL-2026-0042",
    inventoryModel: "VMI",
    actorName: "Jane Smith",
    hasVariance: true,
    expectedQty: 50,
    actualQty: 48,
    uom: "Piece",
    locationLabel: "B-02",
  },
];

const mockOrganizationData: PartyListRow[] = [
  {
    id: "org-1",
    code: "ORG-001",
    name: "Supplier One",
    contactPerson: null,
    email: "supplier@example.com",
    isActive: true,
    createdAt: new Date("2026-01-01"),
    roles: ["supplier"],
  },
];

describe("MasterInventoryTable & Universal DataTable", () => {
  it("filters multi-valued cells when any selected value matches", () => {
    const row = {
      getValue: () => ["supplier", "end_customer"],
    } as unknown as Parameters<typeof customFilterFns.multiSelect>[0];

    expect(customFilterFns.multiSelect(row, "roles", ["supplier"], () => {})).toBe(true);
    expect(customFilterFns.multiSelect(row, "roles", ["customer"], () => {})).toBe(false);
  });

  it("renders table headers with Google Sheets-style filter trigger buttons", () => {
    render(<MasterInventoryTable data={mockInventoryData} />);
    expect(screen.getAllByText("Item Code")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Item Name")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Organization")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Model")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Category")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Subcategory")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Status")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Total Stock")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Available")[0]).toBeInTheDocument();
  });

  it("renders rows and filters by text search on Item Code", async () => {
    render(<MasterInventoryTable data={mockInventoryData} />);
    expect(screen.getAllByText("TRD-PUMP-01")[0]).toBeInTheDocument();
    expect(screen.getAllByText("VMI-VALVE-02")[0]).toBeInTheDocument();

    // Open filter for Item Code
    const filterBtn = screen.getByRole("button", { name: /Filter by Item Code/i });
    fireEvent.click(filterBtn);

    // Search for "VALVE"
    const input = screen.getByPlaceholderText(/Search Item Code/i);
    fireEvent.change(input, { target: { value: "VALVE" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(screen.getAllByText("VMI-VALVE-02")[0]).toBeInTheDocument();
    expect(screen.queryAllByText("TRD-PUMP-01")).toHaveLength(0);
  });

  it("renders category and subcategory columns with item code priority", () => {
    render(<MasterInventoryTable data={mockInventoryData} />);
    expect(screen.getAllByText("Mechanical")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Pumps")[0]).toBeInTheDocument();
    expect(screen.getAllByText("TRD-PUMP-01")[0]).toBeInTheDocument();
  });

  it("renders the Business Roles filter trigger for array-valued roles", async () => {
    render(<OrganizationsEnrollmentTable data={mockOrganizationData} />);

    const filterButton = screen.getByRole("button", { name: /Filter by Business Roles/i });
    expect(filterButton).toBeInTheDocument();

    fireEvent.click(filterButton);
    await waitFor(() => {
      expect(screen.getAllByText("Supplier").length).toBeGreaterThan(1);
      expect(screen.getByText("Vendor")).toBeInTheDocument();
    });
  });
});

describe("TransactionLedgerTable", () => {
  it("renders transaction ledger records and variance exception indicators", () => {
    render(<TransactionLedgerTable data={mockLedgerData} />);
    expect(screen.getAllByText("WRR-2026-0891")[0]).toBeInTheDocument();
    expect(screen.getAllByText("PL-2026-0042")[0]).toBeInTheDocument();
    expect(screen.getAllByText(/0 Match/i)[0]).toBeInTheDocument();
  });
});

describe("DataTable empty states", () => {
  const columns = [{ accessorKey: "name", header: "Name" }];

  it("distinguishes an empty source from a filtered result", () => {
    const { rerender } = render(
      <DataTable
        columns={columns}
        data={[]}
        enableGlobalSearch={false}
        emptyMessage="No warehouse records are available yet."
      />,
    );

    expect(screen.getAllByTestId("data-table-empty-state")).toHaveLength(2);
    for (const state of screen.getAllByTestId("data-table-empty-state")) {
      expect(state).toHaveTextContent("No warehouse records are available yet.");
      expect(state).toHaveAttribute("data-empty-reason", "no-data");
    }

    rerender(
      <DataTable
        columns={columns}
        data={[{ name: "Receiving" }]}
        emptyMessage="No warehouse records are available yet."
      />,
    );
    fireEvent.change(screen.getByPlaceholderText("Quick search records…"), {
      target: { value: "dispatch" },
    });

    expect(screen.getAllByTestId("data-table-empty-state")).toHaveLength(2);
    for (const state of screen.getAllByTestId("data-table-empty-state")) {
      expect(state).toHaveTextContent("No records match the current filters.");
      expect(state).toHaveAttribute("data-empty-reason", "no-match");
    }
  });

  it("renders an unavailable read distinctly from an empty source", () => {
    render(
      <DataTable
        columns={columns}
        data={[]}
        unavailable
        unavailableMessage="Inventory data is unavailable right now."
      />,
    );

    for (const state of screen.getAllByTestId("data-table-empty-state")) {
      expect(state).toHaveTextContent("Inventory data is unavailable right now.");
      expect(state).toHaveAttribute("data-empty-reason", "unavailable");
      expect(state).toHaveAttribute("role", "alert");
    }
  });
});

describe("DataTable row navigation", () => {
  it("navigates from the row surface and keeps interactive cell controls separate", () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={[
          { accessorKey: "name", header: "Name" },
          { id: "control", header: "Control", cell: () => <button type="button">Row action</button> },
        ]}
        data={[{ id: "pick-1", name: "PL-001" }]}
        onRowClick={onRowClick}
      />,
    );
    const row = screen.getAllByText("PL-001")[0].closest("tr");
    expect(row).not.toBeNull();
    fireEvent.click(row!);
    expect(onRowClick).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Row action" }));
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });
});

describe("DataTable header toolbar placement", () => {
  it("keeps search, grouping, and page actions together below the title when requested", () => {
    render(
      <DataTable
        columns={[{ accessorKey: "name", header: "Name" }]}
        data={[]}
        title="Catalog"
        enableGlobalSearch
        enableGrouping
        headerToolbarPlacement="below-title"
        actions={<button type="button">New record</button>}
      />,
    );

    const toolbar = screen.getByRole("button", { name: "New record" }).closest("div.border-t");
    expect(toolbar).toContainElement(screen.getByRole("combobox", { name: "Search records" }));
    expect(toolbar).toContainElement(screen.getByRole("button", { name: "Group" }));
  });
});

describe("DataTable contextual column help", () => {
  it("keeps a term tooltip beside the column label and outside the sort button", () => {
    render(
      <DataTable
        columns={[
          {
            accessorKey: "spq",
            header: "SPQ",
            meta: {
              helpTerm: "SPQ",
              helpContent: "Standard Pack Quantity: the units in one box.",
            },
          },
        ]}
        data={[{ spq: 10 }]}
        enableGlobalSearch={false}
        enablePagination={false}
      />,
    );

    const table = screen.getByRole("table", { name: "Data table records" });
    const header = within(table).getByRole("columnheader", { name: /SPQ/i });
    const helpButton = within(header).getByRole("button", { name: "What does SPQ mean?" });
    const sortButton = within(header).getAllByRole("button").find((button) => button !== helpButton);

    expect(sortButton).toBeDefined();
    expect(sortButton).not.toContainElement(helpButton);
    expect(helpButton.parentElement).toHaveClass("business-term-help");
  });
});

describe("DataTable row disclosure", () => {
  it("expands from the full row and ignores clicks on nested controls", () => {
    render(
      <DataTable
        columns={[
          { accessorKey: "name", header: "Name" },
          { id: "control", header: "Control", cell: () => <button type="button">Row action</button> },
        ]}
        data={[{ name: "Pallet 1" }]}
        enableGlobalSearch={false}
        expandOnRowClick
        renderRowSubComponent={({ row }) => <div>Details for {row.original.name}</div>}
      />,
    );

    const table = screen.getByRole("table");
    const row = within(table).getByText("Pallet 1").closest("tr");
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(within(row!).getByRole("button", { name: "Row action" }));
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(within(row!).getByText("Pallet 1"));
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(within(table).getByText("Details for Pallet 1")).toBeInTheDocument();
  });
});
