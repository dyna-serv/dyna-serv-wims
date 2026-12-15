import { describe, expect, it } from "vitest";
import { getProductivityAccess } from "@/lib/dashboard/productivity-access";

describe("daily productivity R1/R6/R10 — source authorization", () => {
  it("denies every source without its own capability", () => {
    expect(getProductivityAccess([])).toEqual({
      approvals: false, inspections: false, discrepancies: false, picks: false,
      receiving: false, outgoing: false, lowStock: false, aging: false,
      stockCounts: false, occupancy: false,
    });
  });

  it("does not let reporting access reveal workflow queues or stock counts", () => {
    expect(getProductivityAccess(["reporting.read"])).toEqual({
      approvals: false, inspections: false, discrepancies: false, picks: false,
      receiving: false, outgoing: false, lowStock: false, aging: false,
      stockCounts: false, occupancy: false,
    });
  });

  it("requires inventory, item and location access for warehouse metrics", () => {
    const stock = getProductivityAccess(["reporting.read", "inventory.read", "items.read"]);
    expect(stock.lowStock).toBe(false);
    expect(stock.aging).toBe(true);
    expect(getProductivityAccess(["reporting.read", "inventory.read", "items.read", "pick_list.read"]).lowStock).toBe(true);
    expect(stock.occupancy).toBe(false);
    expect(getProductivityAccess(["reporting.read", "inventory.read", "items.read", "locations.read"]).occupancy).toBe(true);
  });

  it("uses the independent inspection and stock-count destination permissions", () => {
    const independent = getProductivityAccess(["inspection.perform", "cycle_count.view"]);
    expect(independent.inspections).toBe(true);
    expect(independent.stockCounts).toBe(true);
    expect(independent.picks).toBe(false);
    const access = getProductivityAccess(["inspection.perform", "cycle_count.view", "pick_list.read"]);
    expect(access.inspections).toBe(true);
    expect(access.stockCounts).toBe(true);
    expect(access.picks).toBe(true);
    expect(access.outgoing).toBe(true);
    expect(access.receiving).toBe(false);
  });

  it("uses workflow-specific approval and receiving permissions", () => {
    const access = getProductivityAccess(["fifo_override.approve", "receiving.view"]);
    expect(access.approvals).toBe(true);
    expect(access.discrepancies).toBe(true);
    expect(access.receiving).toBe(true);
    expect(access.picks).toBe(false);
  });
});
