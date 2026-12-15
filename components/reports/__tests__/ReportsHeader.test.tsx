// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportsHeader } from "../ReportsHeader";

afterEach(() => { cleanup(); vi.useRealTimers(); window.localStorage.clear(); });

describe("report period controls", () => {
  it("applies a Manila calendar preset with the current model and grouping", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T18:00:00Z"));
    const onApplyRange = vi.fn();
    render(<ReportsHeader range={{ from: "2026-11-16", to: "2026-12-15", interval: "weekly", flow: "vmi" }}
      accountId="account" onApplyRange={onApplyRange} canExport={false} canReadFinancial={false}
      onOpenReportBuilder={vi.fn()} onQuickGeneratePdf={vi.fn()} onExportRawData={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(onApplyRange).toHaveBeenCalledWith({ from: "2026-12-10", to: "2026-12-16", interval: "weekly", flow: "vmi" });
  });
});
