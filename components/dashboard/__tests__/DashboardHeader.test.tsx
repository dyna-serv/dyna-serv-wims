// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DashboardHeader } from "../DashboardHeader";

describe("DashboardHeader layout", () => {
  it("shows a compact page heading and lets toolbar controls wrap", () => {
    const { container } = render(
      <DashboardHeader
        dateHorizon="30D MTD"
        onDateHorizonChange={vi.fn()}
        onRefresh={vi.fn()}
        onGenerateReport={vi.fn()}
        canCustomize
        onEdit={vi.fn()}
      />,
    );

    const header = container.querySelector("header");
    expect(header).toBeTruthy();
    expect(header).toHaveClass("min-w-0");
    expect(screen.getByRole("heading", { level: 1, name: "Warehouse overview" })).toBeInTheDocument();
    expect(header?.innerHTML).toContain("flex-wrap");
    expect(header?.innerHTML).not.toContain("lg:flex-nowrap");
    expect(header?.innerHTML).toContain("text-[18px]");
    expect(header?.innerHTML).not.toContain("sm:text-");
  });

  it("keeps the chart date range separate and groups secondary actions in one menu", async () => {
    const user = userEvent.setup();
    const { container } = render(<DashboardHeader dateHorizon="30D MTD" onDateHorizonChange={vi.fn()} canCustomize onEdit={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Chart date range 30D MTD/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Filters/i })).not.toBeInTheDocument();
    expect(screen.getByText("Actions")).toBeInTheDocument();
    const actionsDisclosure = container.querySelector("details");
    expect(actionsDisclosure).not.toHaveAttribute("open");
    await user.click(screen.getByText("Actions"));
    expect(actionsDisclosure).toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export report (PDF)" })).toBeInTheDocument();
  });

  it("omits the date filter when the caller disables it", async () => {
    const user = userEvent.setup();
    render(<DashboardHeader dateHorizon="30D MTD" onDateHorizonChange={vi.fn()} showDateHorizon={false} />);
    expect(screen.queryByRole("button", { name: /Chart date range/i })).not.toBeInTheDocument();
    await user.click(screen.getByText("Actions"));
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  });
});
