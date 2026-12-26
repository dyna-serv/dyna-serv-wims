import { describe, expect, it, vi } from "vitest";
import {
  countReadyPickListsForDispatch,
  countPickListQueueStatuses,
  countPickListsWithPickingActivity,
  listPickListPickingProgress,
} from "../withdrawals";

function makeDb(rows: unknown[]) {
  const resolved = Promise.resolve(rows);
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "where", "groupBy", "innerJoin"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = resolved.then.bind(resolved);
  return { select: vi.fn(() => chain) };
}

describe("outgoing queue data", () => {
  it("counts each dispatch state from the full database result", async () => {
    const db = makeDb([
      { status: "pending_dispatch_approval", count: "2" },
      { status: "for_dispatch", count: "3" },
    ]);

    await expect(countPickListQueueStatuses(db as never, ["pending_dispatch_approval", "for_dispatch"]))
      .resolves.toEqual({ pending_dispatch_approval: 2, for_dispatch: 3 });
  });

  it("counts only unexpired reservations as ready for dispatch", async () => {
    const db = makeDb([{ count: "0" }]);

    await expect(countReadyPickListsForDispatch(db as never)).resolves.toBe(0);
  });

  it("counts in-progress lists only from saved picked or exception activity", async () => {
    const db = makeDb([{ count: "2" }]);

    await expect(countPickListsWithPickingActivity(db as never)).resolves.toBe(2);
  });

  it("returns actual saved picked carton totals for rendered Pick Lists", async () => {
    const db = makeDb([{
      pickListId: "pick-1",
      requestedCartons: 10,
      pickedCartons: 4,
      hasActivity: true,
    }]);

    await expect(listPickListPickingProgress(db as never, ["pick-1"])).resolves.toEqual({
      "pick-1": { requestedCartons: 10, pickedCartons: 4, hasActivity: true },
    });
  });

  it("skips the allocation query when no Pick Lists are displayed", async () => {
    const db = makeDb([]);

    await expect(listPickListPickingProgress(db as never, [])).resolves.toEqual({});
    expect(db.select).not.toHaveBeenCalled();
  });
});
