// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KpiGrid } from "../KpiGrid";
import type { DashboardKpiData } from "../types";

const data: DashboardKpiData = {
  valuation: { total: 123456, trendPct: 4, trendDirection: "up", vmiAmount: 100000, tradingAmount: 23456 },
  floorQueues: { pendingReceivingWrrs: 5, activePickLists: 3, pendingQcInspections: 2 },
  stockHealth: { lowStockCount: 7, heldLotsCount: 1, qcPassRatePct: 98 },
  financialSummary: { vmiDailyCbmRate: 4.5, vmiClientCount: 2, tradingMarginPct: 20, tradingMarginTargetPct: 20, pendingBillingAmount: 999, pendingInvoicesCount: 1 },
  inventoryPosition: { distinctItems: 8, totalPieces: 400, totalBoxes: 20, knownPalletEquivalent: 2, stockRows: 10, rowsMissingPalletFactor: 0 },
};

describe("KpiGrid", () => {
  it("does not render financial valuation or billing metrics on the operational dashboard", () => {
    render(<KpiGrid data={data} hasReceivingAccess hasPickListAccess />);

    expect(screen.queryByText(/valuation|billing|margin|receivable|storage rate/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/123,456|100,000|23,456|999/)).not.toBeInTheDocument();
  });

  it("omits receiving and pick-list counts and links when those capabilities are absent", () => {
    render(<KpiGrid data={data} />);

    expect(screen.queryByRole("link", { name: /receiving/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /pick lists/i })).not.toBeInTheDocument();
    expect(screen.queryByText("5")).not.toBeInTheDocument();
    expect(screen.queryByText("3")).not.toBeInTheDocument();
  });

  it("shows only the queues the caller can read", () => {
    render(<KpiGrid data={data} hasReceivingAccess />);

    expect(screen.getByRole("link", { name: /receiving/i })).toHaveTextContent("5");
    expect(screen.queryByRole("link", { name: /pick lists/i })).not.toBeInTheDocument();
  });
});
