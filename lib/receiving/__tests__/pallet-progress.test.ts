import { describe, expect, it } from "vitest";
import { countUngroupedCartons, summarizeReceivingCartons } from "../pallet-progress";

describe("receiving pallet progress", () => {
  it("counts cartons that still need to be assigned to a saved pallet", () => {
    expect(countUngroupedCartons([
      { id: "line-a", expected: 10 },
      { id: "line-b", expected: 5 },
    ], new Map([["line-a", 10], ["line-b", 2]]))).toBe(3);
  });

  it("does not return negative ungrouped cartons when allocations exceed expected", () => {
    expect(countUngroupedCartons([
      { id: "line-a", expected: 3 },
    ], new Map([["line-a", 4]]))).toBe(0);
  });

  it("keeps fully allocated staged pallets resumable and out of committed totals", () => {
    expect(summarizeReceivingCartons([
      { expected: 12, committed: 0, staged: 12, committedAtLine: false },
    ], 2, 0)).toEqual({
      expected: 12,
      committed: 0,
      staged: 12,
      unallocated: 0,
      complete: false,
    });
  });

  it("marks receiving complete only after all valid lines are committed and no drafts remain", () => {
    expect(summarizeReceivingCartons([
      { expected: 12, committed: 12, staged: 0, committedAtLine: true },
      { expected: 8, committed: 8, staged: 0, committedAtLine: true },
    ], 0, 0)).toEqual({
      expected: 20,
      committed: 20,
      staged: 0,
      unallocated: 0,
      complete: true,
    });
  });

  it("does not call a WRR complete when line data is invalid or cartons remain unallocated", () => {
    expect(summarizeReceivingCartons([
      { expected: 20, committed: 10, staged: 5, committedAtLine: false },
    ], 1, 0).complete).toBe(false);
    expect(summarizeReceivingCartons([
      { expected: 20, committed: 20, staged: 0, committedAtLine: true },
    ], 0, 1).complete).toBe(false);
  });
});
