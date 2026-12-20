// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ReportWorkspace } from "../ReportWorkspace";
import { reportWorkspaceStorageKey } from "@/lib/reports/workspace";

afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("report workspace", () => {
  it("saves keyboard layout changes and restores them for the account", async () => {
    const panels = { overview: <p>Overview data</p>, throughput: <p>Movement data</p>, conformance: <p>Conformance data</p> };
    const view = render(<ReportWorkspace accountId="account-a" canReadFinancial={false} panels={panels} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize reports" }));
    fireEvent.change(screen.getByLabelText("Selected panel"), { target: { value: "throughput" } });
    fireEvent.click(screen.getByRole("button", { name: "Wider" }));
    fireEvent.click(screen.getByRole("button", { name: "Save layout" }));
    const saved = JSON.parse(window.localStorage.getItem(reportWorkspaceStorageKey("account-a"))!);
    expect(saved.find((panel: { key: string }) => panel.key === "throughput").w).toBe(9);
    view.unmount();
    render(<ReportWorkspace accountId="account-a" canReadFinancial={false} panels={panels} />);
    await waitFor(() => expect(screen.getByText("Movement data")).toBeInTheDocument());
  });

  it("hides financial panels after permission is revoked", async () => {
    const panels = { overview: <p>Overview data</p>, vmi: <p>Financial data</p> };
    const view = render(<ReportWorkspace accountId="account-a" canReadFinancial panels={panels} />);
    await waitFor(() => expect(screen.getByText("Financial data")).toBeInTheDocument());
    view.rerender(<ReportWorkspace accountId="account-a" canReadFinancial={false} panels={panels} />);
    await waitFor(() => expect(screen.queryByText("Financial data")).not.toBeInTheDocument());
  });

  it("links to visible panels only", () => {
    render(<ReportWorkspace accountId="account" canReadFinancial={false}
      panels={{ overview: <p>Overview data</p>, throughput: <p>Movement data</p>, vmi: <p>Financial data</p> }} />);
    const overviewLink = screen.getByRole("link", { name: "Overview" });
    expect(overviewLink).toHaveAttribute("aria-current", "location");
    expect(overviewLink).toHaveClass("rounded-none", "border-b-2");
    expect(screen.getByRole("link", { name: "Movement throughput" })).toHaveAttribute("href", "#report-panel-throughput");
    expect(screen.queryByRole("link", { name: "VMI billing" })).not.toBeInTheDocument();
  });
});
