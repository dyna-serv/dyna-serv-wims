import { describe, expect, it } from "vitest";
import { summarizeReceivingCartons } from "../pallet-progress";

describe("receiving pallet progress", () => {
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
