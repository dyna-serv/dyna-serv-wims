// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityCalendarWidget } from "../ActivityCalendarWidget";

const mocks = vi.hoisted(() => ({
  loadMonth: vi.fn(),
  connectivity: "online" as "online" | "offline" | "checking",
}));

vi.mock("@/lib/actions/dashboard-activity-calendar", () => ({
  loadDashboardActivityCalendar: mocks.loadMonth,
}));

vi.mock("@/lib/shell/use-connectivity", () => ({
  useConnectivityStatus: () => mocks.connectivity,
}));

describe("ActivityCalendarWidget", () => {
  beforeEach(() => {
    mocks.connectivity = "online";
    mocks.loadMonth.mockReset();
    mocks.loadMonth.mockResolvedValue({
      state: "ready",
      data: [{ date: todayKey(), count: 3, categories: [{ category: "receiving", count: 3 }] }],
      selectedDate: todayKey(),
    });
  });

  it("loads one historical Manila month and shows a count-only selected-day summary", async () => {
    render(<ActivityCalendarWidget />);

    expect((await screen.findAllByRole("button", { name: /3 recorded movements/i })).length).toBeGreaterThan(0);
    expect(mocks.loadMonth).toHaveBeenCalledWith(...currentManilaMonth());
    expect(screen.getByText("3 recorded inventory movements.")).toBeInTheDocument();
    expect(screen.queryByText(/WRR|Pick List|from /i)).not.toBeInTheDocument();
    const today = todayKey();
    const [year, month] = currentManilaMonth();
    const day = Number(today.slice(-2));
    if (day < new Date(Date.UTC(year, month, 0)).getUTCDate()) {
      const future = new Date(Date.UTC(year, month - 1, day + 1));
      const label = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(future);
      expect(screen.getAllByRole("button", { name: new RegExp(label) }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    }
  });

  it("loads the prior month on navigation and prevents future calendar months", async () => {
    mocks.loadMonth
      .mockResolvedValueOnce({ state: "ready", data: [{ date: todayKey(), count: 3, categories: [{ category: "receiving", count: 3 }] }], selectedDate: todayKey() })
      .mockResolvedValueOnce({ state: "empty", data: [], selectedDate: null });
    render(<ActivityCalendarWidget />);

    await screen.findByText("3 recorded inventory movements.");
    expect(screen.getByRole("button", { name: "Latest available month" })).toBeDisabled();
    const [year, month] = currentManilaMonth();
    const previous = new Date(Date.UTC(year, month - 2, 1));
    const previousLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(previous);
    const currentLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
    fireEvent.click(screen.getByRole("button", { name: `Previous month: ${previousLabel}` }));

    await waitFor(() => expect(mocks.loadMonth).toHaveBeenLastCalledWith(previous.getUTCFullYear(), previous.getUTCMonth() + 1));
    expect(screen.getByText(previousLabel)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Next month: ${currentLabel}` })).toBeEnabled();
    expect(screen.getAllByText("No recorded inventory movements were found for this month.").length).toBeGreaterThan(0);
  });

  it("does not request or present cached calendar data while offline", () => {
    mocks.connectivity = "offline";
    render(<ActivityCalendarWidget />);

    expect(screen.getByRole("alert")).toHaveTextContent(/You're offline.*unavailable/i);
    expect(mocks.loadMonth).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: /Days in/ })).not.toBeInTheDocument();
  });

  it("offers an explicit retry for a failed source and updates from the returned server result", async () => {
    mocks.loadMonth
      .mockResolvedValueOnce({ state: "unavailable", data: null, selectedDate: null })
      .mockResolvedValueOnce({ state: "ready", data: [{ date: todayKey(), count: 2, categories: [{ category: "receiving", count: 2 }] }], selectedDate: todayKey() });
    render(<ActivityCalendarWidget />);

    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect((await screen.findAllByRole("button", { name: /2 recorded movements/i })).length).toBeGreaterThan(0);
    expect(mocks.loadMonth).toHaveBeenCalledTimes(2);
  });
});

function currentManilaMonth(): [number, number] {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "numeric" }).formatToParts(new Date());
  return [Number(parts.find((part) => part.type === "year")?.value), Number(parts.find((part) => part.type === "month")?.value)];
}

function todayKey(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
