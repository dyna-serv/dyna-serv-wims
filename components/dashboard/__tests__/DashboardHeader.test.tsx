// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DashboardHeader } from "../DashboardHeader";

describe("DashboardHeader layout", () => {
  it("shows the toolbar without a dashboard heading and uses a fixed type size", () => {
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
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(header?.innerHTML).toContain("flex-wrap");
    expect(header?.innerHTML).not.toContain("lg:flex-nowrap");
    expect(header?.innerHTML).toContain("text-[14px]");
    expect(header?.innerHTML).not.toContain("sm:text-");
  });
});
