// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { CustomizableDashboard } from "../CustomizableDashboard";
import { DEFAULT_DASHBOARD_CONFIGURATION, type DashboardConfiguration } from "@/lib/dashboard/config";
import { upgradeDashboardWorkspace } from "@/lib/dashboard/workspace";
import type { DashboardKpiData } from "../types";
import { saveDashboardConfiguration } from "@/lib/actions/dashboard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/dashboard", () => ({
  saveDashboardConfiguration: vi.fn(),
  resetDashboardConfiguration: vi.fn(),
}));

vi.mock("../FlowMovementChart", () => ({
  FlowMovementChart: ({ format, title, initialData }: { format: string; title: string; initialData?: { all?: Array<{ inbound: number }> } }) => <div data-testid="flow-chart" data-format={format} data-title={title} data-inbound={initialData?.all?.reduce((sum, row) => sum + row.inbound, 0)}>Flow chart</div>,
}));

vi.mock("../LocationOccupancyChart", () => ({
  LocationOccupancyChart: ({ format, title }: { format: string; title: string }) => <div data-testid="occupancy-chart" data-format={format} data-title={title}>Occupancy chart</div>,
}));

vi.mock("../DeliveryPerformanceChart", () => ({
  DeliveryPerformanceChart: ({ title }: { title: string }) => <div data-testid="delivery-chart" data-title={title}>Delivery chart</div>,
}));

vi.mock("@/components/analytics/WeeklyTrendChart", () => ({
  WeeklyTrendChart: () => <div data-testid="weekly-outgoing-chart">Outgoing quantity and CBM</div>,
}));

vi.mock("../DashboardGridEditor", () => ({
  DashboardGridEditor: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const kpis: DashboardKpiData = {
  valuation: { total: 0, trendPct: 0, trendDirection: "flat", vmiAmount: 0, tradingAmount: 0 },
  floorQueues: { pendingReceivingWrrs: 0, activePickLists: 0, pendingQcInspections: 0 },
  stockHealth: { lowStockCount: 2, heldLotsCount: 1, qcPassRatePct: 100 },
  financialSummary: { vmiDailyCbmRate: 0, vmiClientCount: 0, tradingMarginPct: 0, tradingMarginTargetPct: 0, pendingBillingAmount: 0, pendingInvoicesCount: 0 },
  inventoryPosition: { distinctItems: 0, totalPieces: 0, totalBoxes: 0, knownPalletEquivalent: 0, stockRows: 0, rowsMissingPalletFactor: 0 },
};

function renderDashboard(
  canCustomize: boolean,
  access = { hasReceivingAccess: true, hasPickListAccess: true, hasReportingAccess: true },
) {
  return render(
    <CustomizableDashboard
      configuration={DEFAULT_DASHBOARD_CONFIGURATION}
      updatedAt={null}
      canCustomize={canCustomize}
      {...access}
      openWrrs={3}
      openPickLists={2}
      kpis={kpis}
      flowData={{ all: [], vmi: [], trading: [], supplies: [] }}
      occupancyData={[]}
      deliveryPerformance={{ chartData: [], miniMetrics: { avgLeadTimeHours: 0, firstAttemptDeliveryRatePct: 0, freightDamageClaimsPct: 0, slaTargetPct: 95 } }}
      recentActivity={[]}
      weeklyTrendData={[{ period: "Dec 14", qty: 5, cbm: 1 }]}
      monthlyOutgoingQty={5420}
    />,
  );
}

describe("CustomizableDashboard", () => {
  it("keeps layout and saved-view controls inside Edit Dashboard mode", async () => {
    const user = userEvent.setup();
    render(
      <CustomizableDashboard
        configuration={DEFAULT_DASHBOARD_CONFIGURATION}
        workspace={upgradeDashboardWorkspace(DEFAULT_DASHBOARD_CONFIGURATION)}
        updatedAt={null}
        canCustomize
        hasReceivingAccess
        hasPickListAccess
        hasReportingAccess
        openWrrs={3}
        openPickLists={2}
        kpis={kpis}
        recentActivity={[]}
      />,
    );
    expect(screen.queryByRole("region", { name: "Dashboard workspace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Warehouse search" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    expect(screen.getByRole("region", { name: "Dashboard workspace" })).toBeInTheDocument();
  });

  it("keeps Current Work and Calendar while avoiding duplicated Needs Attention items", async () => {
    const { container, rerender } = renderDashboard(false);
    expect(container.querySelector('[data-widget-key="work-queue"]')).toBeInTheDocument();
    expect(container.querySelector('[data-widget-key="activity-calendar"]')).toBeInTheDocument();
    expect(container.querySelector('[data-widget-key="actionable-alerts"]')).not.toBeInTheDocument();

    const customized = {
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: DEFAULT_DASHBOARD_CONFIGURATION.widgets.map((widget, index) => index === 0
        ? { ...widget, layout: { ...widget.layout, x: 1 } }
        : widget),
    };
    rerender(<CustomizableDashboard configuration={customized} updatedAt={null} canCustomize={false}
      hasReceivingAccess hasPickListAccess hasReportingAccess openWrrs={0} openPickLists={0} recentActivity={[]} />);
    await waitFor(() => expect(container.querySelector('[data-widget-key="actionable-alerts"]')).not.toBeInTheDocument());
    expect(container.querySelector('[data-widget-key="work-queue"]')).toBeInTheDocument();
  });

  it("renders only the server-provided quick links", () => {
    const configuration = {
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [{ instanceId: "quick-1", widgetKey: "quick-access" as const, displayTitle: "Quick Access", layout: { x: 0, y: 0, w: 12, h: 5 }, settings: {} }],
    };
    render(<CustomizableDashboard configuration={configuration} updatedAt={null} canCustomize={false}
      hasReceivingAccess hasPickListAccess hasReportingAccess openWrrs={0} openPickLists={0} recentActivity={[]}
      quickLinks={[{ label: "Receiving", href: "/receiving" }, { label: "Approvals", href: "/approvals" }]} />);
    expect(screen.getByRole("navigation", { name: "Dashboard quick access" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Receiving" })).toHaveAttribute("href", "/receiving");
    expect(screen.getByRole("link", { name: "Approvals" })).toHaveAttribute("href", "/approvals");
    expect(screen.queryByRole("link", { name: /outgoing/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /inventory/i })).not.toBeInTheDocument();
  });

  it("moves a widget to the top while retaining valid side-by-side sizes", async () => {
    const user = userEvent.setup();
    const configuration = {
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [
        { instanceId: "first", widgetKey: "announcement" as const, displayTitle: "First", layout: { x: 0, y: 0, w: 6, h: 3 }, settings: {} },
        { instanceId: "second", widgetKey: "announcement" as const, displayTitle: "Second", layout: { x: 6, y: 0, w: 6, h: 3 }, settings: {} },
        { instanceId: "third", widgetKey: "announcement" as const, displayTitle: "Third", layout: { x: 0, y: 3, w: 6, h: 3 }, settings: {} },
      ],
    };
    vi.mocked(saveDashboardConfiguration).mockResolvedValue({ ok: false, error: "unavailable" });
    render(<CustomizableDashboard configuration={configuration} updatedAt={null} canCustomize
      hasReceivingAccess hasPickListAccess hasReportingAccess openWrrs={0} openPickLists={0} recentActivity={[]} />);
    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "More options for Third" }));
    await user.click(screen.getByText("Move to top"));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    const saved = vi.mocked(saveDashboardConfiguration).mock.lastCall?.[0] as DashboardConfiguration | undefined;
    expect(saved?.widgets.find((widget) => widget.instanceId === "third")?.layout).toEqual({ x: 0, y: 0, w: 6, h: 3 });
    expect(saved?.widgets.find((widget) => widget.instanceId === "first")?.layout).toEqual({ x: 6, y: 0, w: 6, h: 3 });
  });

  it("keeps the edit draft open and reports an error when the server rejects a save", async () => {
    const user = userEvent.setup();
    vi.mocked(saveDashboardConfiguration).mockResolvedValue({ ok: false, error: "unavailable" });
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Dashboard changes could not be saved.");
    expect(screen.getByText("Edit Mode")).toBeInTheDocument();
  });

  it("exits edit mode and confirms the update after the server accepts a save", async () => {
    const user = userEvent.setup();
    vi.mocked(saveDashboardConfiguration).mockResolvedValue({
      ok: true,
      configuration: DEFAULT_DASHBOARD_CONFIGURATION,
      updatedAt: "2026-12-14T00:00:00.000Z",
    });
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(await screen.findByText("Dashboard changes saved. The updated layout is now shown.")).toBeInTheDocument();
    expect(screen.queryByText("Edit Mode")).not.toBeInTheDocument();
  });

  it("renders the saved view without edit controls for unauthorized users", () => {
    renderDashboard(false);

    expect(screen.queryByRole("heading", { name: "Operations Dashboard" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit Dashboard" })).not.toBeInTheDocument();
    expect(screen.getByText("Low stock")).toBeInTheDocument();
    expect(screen.getByTestId("weekly-outgoing-chart")).toBeInTheDocument();
    expect(screen.getByText("5,420")).toBeInTheDocument();
  });

  it("opens edit mode and exposes capability-filtered widget controls", async () => {
    const user = userEvent.setup();
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));

    expect(screen.getByText("Edit Mode")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/format$/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/title$/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Settings for Inventory Overview" })).toBeInTheDocument();
  });

  it("changes a chart widget's rendered format when the user selects a new format", async () => {
    const user = userEvent.setup();
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Settings for Inventory Overview" }));
    fireEvent.change(screen.getByLabelText("Inventory Overview format"), { target: { value: "line" } });

    expect(screen.getByTestId("flow-chart")).toHaveAttribute("data-format", "line");
  });

  it("renders stock health in the selected table format", async () => {
    const user = userEvent.setup();
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Settings for Inventory Health & Operations" }));
    fireEvent.change(screen.getByLabelText("Inventory Health & Operations format"), { target: { value: "table" } });
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Low stock" })).toBeInTheDocument();
  });

  it("applies a saved title to its chart widget", async () => {
    const user = userEvent.setup();
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Settings for Inventory Overview" }));
    fireEvent.change(screen.getByLabelText("Inventory Overview title"), { target: { value: "Outbound and Inbound" } });

    expect(screen.getByTestId("flow-chart")).toHaveAttribute("data-title", "Outbound and Inbound");
  });

  it("applies a saved title to the delivery chart", async () => {
    const user = userEvent.setup();
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Settings for Delivery Conformance" }));
    fireEvent.change(screen.getByLabelText("Delivery Conformance title"), { target: { value: "Delivery Service" } });

    expect(screen.getByTestId("delivery-chart")).toHaveAttribute("data-title", "Delivery Service");
  });

  it("saves widget filters in the configuration payload", async () => {
    const user = userEvent.setup();
    vi.mocked(saveDashboardConfiguration).mockResolvedValue({
      ok: true,
      configuration: DEFAULT_DASHBOARD_CONFIGURATION,
      updatedAt: "2026-12-15T00:00:00.000Z",
    });
    renderDashboard(true);

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Settings for Inventory Overview" }));
    fireEvent.change(screen.getByLabelText("Inventory Overview Date range"), { target: { value: "90d" } });
    await user.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(await screen.findByText("Dashboard changes saved. The updated layout is now shown.")).toBeInTheDocument();
    expect(vi.mocked(saveDashboardConfiguration)).toHaveBeenCalledWith(
      expect.objectContaining({
        widgets: expect.arrayContaining([
          expect.objectContaining({ instanceId: "movement-trend-1", settings: expect.objectContaining({ dateRange: "90d" }) }),
        ]),
      }),
      null,
    );
  });

  it("renders separate loader results for duplicate widget instances", () => {
    const configuration = {
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [
        { instanceId: "movement-7d", widgetKey: "movement-trend" as const, displayTitle: "Recent movement", layout: { x: 0, y: 0, w: 6, h: 6 }, settings: { dateRange: "7d" } },
        { instanceId: "movement-90d", widgetKey: "movement-trend" as const, displayTitle: "Quarter movement", layout: { x: 6, y: 0, w: 6, h: 6 }, settings: { dateRange: "90d" } },
      ],
    };
    render(<CustomizableDashboard
      configuration={configuration}
      updatedAt={null}
      canCustomize={false}
      hasReceivingAccess
      hasPickListAccess
      hasReportingAccess
      openWrrs={0}
      openPickLists={0}
      recentActivity={[]}
      widgetData={{
        "movement-7d": { flowData: { all: [{ month: "Dec", inbound: 4, outbound: 0, flowType: "all" }] } },
        "movement-90d": { flowData: { all: [{ month: "Dec", inbound: 18, outbound: 0, flowType: "all" }] } },
      }}
    />);

    expect(screen.getAllByTestId("flow-chart").map((chart) => chart.getAttribute("data-inbound"))).toEqual(["4", "18"]);
  });

  it("shows failed activity reads as unavailable instead of an empty result", () => {
    render(<CustomizableDashboard
      configuration={DEFAULT_DASHBOARD_CONFIGURATION}
      updatedAt={null}
      canCustomize={false}
      hasReceivingAccess
      hasPickListAccess
      hasReportingAccess
      openWrrs={0}
      openPickLists={0}
      recentActivity={[]}
      unavailableWidgets={{ recentActivity: true }}
    />);

    expect(screen.getByText(/Recent activity is unavailable right now/)).toBeInTheDocument();
    expect(screen.queryByText("No recent warehouse activity was found.")).not.toBeInTheDocument();
  });

  it("offers only widgets covered by the current role capabilities", async () => {
    const user = userEvent.setup();
    renderDashboard(true, { hasReceivingAccess: true, hasPickListAccess: false, hasReportingAccess: false });

    await user.click(screen.getByRole("button", { name: "Edit Dashboard" }));
    await user.click(screen.getByText("Add Widget"));

    expect(screen.getByRole("button", { name: "Receiving Volume" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stock Health Summary" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pick List Summary" })).not.toBeInTheDocument();
  });
});
