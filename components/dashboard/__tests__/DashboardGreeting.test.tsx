// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DashboardGreeting, formatDashboardGreeting } from "../DashboardGreeting";

describe("DashboardGreeting", () => {
  it("formats the greeting using the selected warehouse timezone", () => {
    const result = formatDashboardGreeting("Lauren", Date.parse("2026-12-20T01:30:00.000Z"));
    expect(result.greeting).toBe("Good morning, Lauren");
    expect(formatDashboardGreeting("Lauren", Date.parse("2026-12-20T01:30:00.000Z"), "UTC").greeting).toBe("Good morning, Lauren");
  });

  it("uses the time of day for the greeting and a safe fallback name", () => {
    const result = formatDashboardGreeting("  ", Date.parse("2026-12-20T10:00:00.000Z"));
    expect(result.greeting).toBe("Good evening, there");
  });

  it("renders the greeting and semantic date time", () => {
    render(<DashboardGreeting firstName="Lauren" initialTimestamp="2026-12-20T01:30:00.000Z" />);
    expect(screen.getByRole("heading", { name: "Good morning, Lauren" })).toBeInTheDocument();
    expect(screen.getByText(/Sunday, 20 December 2026 09:30 AM · Asia\/Manila/)).toBeInTheDocument();
  });
});
