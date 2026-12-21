/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfPreviewModal } from "../PdfPreviewModal";
import { CustomReportBuilderModal } from "../CustomReportBuilderModal";
import { WarehouseReportsHub } from "../WarehouseReportsHub";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

describe("reports modal smoke render", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders the PDF preview when opened", () => {
    expect(() => render(
      <PdfPreviewModal
        isOpen
        onClose={vi.fn()}
        reportTitle="Inventory report"
        reportRefNumber="RPT-1"
        previewUrl="/api/documents/report-1/download?inline=1"
        downloadUrl="/api/documents/report-1/download"
      />,
    )).not.toThrow();
  });

  it("renders the custom report builder when opened", () => {
    expect(() => render(<CustomReportBuilderModal isOpen onClose={vi.fn()} onBuildComplete={vi.fn()} />)).not.toThrow();
  });

    it("downloads the authorized inventory PDF from the reports hub", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Blob(["pdf"]), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }));
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:inventory-pdf");
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    render(<WarehouseReportsHub accountId="test" canExport canReadFinancial />);
    fireEvent.click(screen.getByRole("button", { name: /Inventory PDF/i }));
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/dashboard/inventory-pdf"));
      await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
      fetchMock.mockRestore();
      click.mockRestore();
  });

    it("runs the available inventory template using the live PDF endpoint", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Blob(["pdf"]), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }));
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:inventory-pdf");
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
      render(<WarehouseReportsHub accountId="test" canReadFinancial canExport />);
    fireEvent.click(screen.getAllByRole("button", { name: /^Run$/i })[0]);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/dashboard/inventory-pdf"));
      await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
      fetchMock.mockRestore();
      click.mockRestore();
  });

  it("surfaces PDF generation failures in the reports page", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Forbidden", { status: 403 }));
    render(<WarehouseReportsHub accountId="test" canReadFinancial canExport />);
    fireEvent.click(screen.getByRole("button", { name: /Inventory PDF/i }));
    await vi.waitFor(() => expect(screen.getByText(/do not have access to generate this report PDF/i)).toBeInTheDocument());
    fetchMock.mockRestore();
  });

  it("does not advertise custom report generation without a real generation action", () => {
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
    expect(screen.queryByRole("button", { name: /Custom report/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /Executive Custom Report Builder/i })).not.toBeInTheDocument();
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
