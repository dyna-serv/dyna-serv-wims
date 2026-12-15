/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfPreviewModal } from "../PdfPreviewModal";
import { CustomReportBuilderModal } from "../CustomReportBuilderModal";
import { WarehouseReportsHub } from "../WarehouseReportsHub";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

describe("reports modal smoke render", () => {
  afterEach(() => cleanup());

  it("renders the PDF preview when opened", () => {
    expect(() => render(<PdfPreviewModal isOpen onClose={vi.fn()} />)).not.toThrow();
  });

  it("renders the custom report builder when opened", () => {
    expect(() => render(<CustomReportBuilderModal isOpen onClose={vi.fn()} onBuildComplete={vi.fn()} />)).not.toThrow();
  });

    it("opens the authorized inventory PDF from the reports hub", () => {
      const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<WarehouseReportsHub accountId="test" canExport canReadFinancial />);
    fireEvent.click(screen.getByRole("button", { name: /Inventory PDF/i }));
      expect(open).toHaveBeenCalledWith("/api/dashboard/inventory-pdf", "_blank", "noopener,noreferrer");
      open.mockRestore();
  });

    it("runs the available inventory template using the live PDF endpoint", () => {
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      render(<WarehouseReportsHub accountId="test" canReadFinancial canExport />);
    fireEvent.click(screen.getAllByRole("button", { name: /^Run$/i })[0]);
      expect(open).toHaveBeenCalledWith("/api/dashboard/inventory-pdf", "_blank", "noopener,noreferrer");
      open.mockRestore();
  });

  it("opens the custom report builder from the reports hub", () => {
    render(<WarehouseReportsHub accountId="test" canReadFinancial vmiBillingRows={[{
      id: "1",
      clientName: "Org",
      clientCode: "ORG-1",
      cbmThresholdType: "minimum_billable",
      cbmThresholdCbm: 100,
      occupiedCbm: 50,
      contractedRatePerCbmDay: 0.5,
      mtdAccruedStorage: 20,
      unbilledDays: 3,
      billingStatus: "Ready to Invoice",
      currentPeriodNumber: null,
      currentPeriodTotalUsd: null,
      soaBalanceUsd: null,
      dailyLedgerRows: [],
      contactPerson: "Ops",
      currency: "USD",
    }]} />);
    fireEvent.click(screen.getByRole("button", { name: /Custom report/i }));
    const dialog = screen.getByRole("dialog", { name: /Executive Custom Report Builder/i });
    expect(dialog).toBeInTheDocument();
    // The responsive preview renders both table and stacked-card values; jsdom
    // doesn't apply the CSS breakpoint that hides one of those presentations.
    expect(within(dialog).getAllByText("Org").length).toBeGreaterThan(0);
  });

  it("renders the reports hub with live-shaped datasets", () => {
    expect(() => render(
      <WarehouseReportsHub
        kpis={{ valuationTotal: 100, vmiAccruedStorage: 20, tradingGrossRevenue: 80, tradingMarginPct: 25, tradingCogs: 60, otifRatePct: 98, activeLotsCount: 3 }}
        vmiBillingRows={[{ id: "1", clientName: "Org", clientCode: "ORG-1", cbmThresholdType: "minimum_billable", cbmThresholdCbm: 100, occupiedCbm: 50, contractedRatePerCbmDay: 0.5, mtdAccruedStorage: 20, unbilledDays: 3, billingStatus: "Ready to Invoice", currentPeriodNumber: null, currentPeriodTotalUsd: null, soaBalanceUsd: null, dailyLedgerRows: [], contactPerson: "Ops", currency: "USD" }]}
        tradingMargin={{ marginHistory: [{ period: "Oct 2026", grossRevenue: 80, cogs: 60, marginPct: 25, targetMarginPct: 20 }], categoryBreakdown: [{ category: "General", unitsSold: 4, grossRevenue: 80, cogs: 60, netMargin: 20, marginPct: 25, deltaVsSlaPct: 5 }] }}
        throughput={[{ label: "Oct 01", inboundQty: 4, outboundQty: 2, vmiQty: 2, tradingQty: 2 }]}
        deliverySla={[{ period: "Oct 2026", conformanceRate: 98 }]}
        archiveItems={[{ id: "1", reportName: "RPT-1.pdf", category: "Operations", dateRangeCovered: "2026-10-01", generatedBy: { name: "System", role: "Admin" }, generatedAt: "2026-10-01 10:00", fileSizeFormatted: "1 KB", format: "PDF", status: "Ready" }]}
        heatmap={[[{
          binRow: "A1-01",
          day: 1,
          isWeekend: false,
          pickActivityCount: 3,
          inventoryAgingDays: 2,
          varianceRatePct: 0,
          auditRecord: {
            binId: "bin-1",
            date: "2026-10-01",
            dayNumber: 1,
            monthName: "Oct",
            year: 2026,
            metricType: "pickActivity",
            metricValue: 3,
            metricFormatted: "3 picks",
            status: "normal",
            activities: [],
          },
        }]]}
        canReadFinancial
      />
    )).not.toThrow();
  });

  it("edits and saves the report layout", () => {
    render(<WarehouseReportsHub accountId="test" />);
    fireEvent.click(screen.getByRole("button", { name: /Customize reports/i }));
    fireEvent.click(screen.getByRole("button", { name: /Remove/i }));
    fireEvent.click(screen.getByRole("button", { name: /Save layout/i }));
    expect(screen.getByText(/report layout saved in this browser/i)).toBeInTheDocument();
  });
});
