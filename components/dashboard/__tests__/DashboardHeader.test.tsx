// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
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

  it("omits the legacy period switcher when widgets use their own filters", () => {
    render(<DashboardHeader dateHorizon="30D MTD" onDateHorizonChange={vi.fn()} showDateHorizon={false} />);
    expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  });
});
