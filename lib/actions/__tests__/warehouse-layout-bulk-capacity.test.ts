import { beforeEach, describe, expect, it, vi } from "vitest";
import { bulkConfigureWarehouseStoragePositions } from "../warehouse-layout";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), revalidate: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/get-authenticated-session", () => ({ getAuthenticatedSession: vi.fn() }));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));
vi.mock("@/lib/db/rls-transaction", () => ({ withRlsTransaction: mocks.transaction }));

describe("bulk Storage capacity action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (_deps, callback) => ({ kind: "ok", value: await callback({
      db: { execute: vi.fn().mockResolvedValue([{ result: { version: 8, updatedCount: 2, skippedOverrides: 1 } }]) },
    }, { userId: "manager" }) }));
  });

  it("commits a partial field change and invalidates location consumers", async () => {
    const result = await bulkConfigureWarehouseStoragePositions({ expectedVersion: 7, rackIds: ["11111111-1111-4111-8111-111111111111"],
      levels: [], onlyEmpty: false, changes: { heightCm: 165 }, replaceOverrides: false, recalculateCbm: false });
    expect(result).toMatchObject({ ok: true, version: 8, updatedCount: 2, skippedOverrides: 1 });
    expect(mocks.revalidate).toHaveBeenCalledWith("/enrollment");
    expect(mocks.revalidate).toHaveBeenCalledWith("/receiving/[wrrId]/receive", "page");
  });

  it("requires all three dimensions when CBM recalculation is requested", async () => {
    const result = await bulkConfigureWarehouseStoragePositions({ expectedVersion: 7, rackIds: ["11111111-1111-4111-8111-111111111111"],
      levels: [], onlyEmpty: false, changes: { heightCm: 165 }, replaceOverrides: false, recalculateCbm: true });
    expect(result).toMatchObject({ ok: false, error: "Enter length, width, and height to recalculate CBM." });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("reports physical or occupancy guard failures without partial-success wording", async () => {
    mocks.transaction.mockRejectedValue({ code: "23514" });
    const result = await bulkConfigureWarehouseStoragePositions({ expectedVersion: 7, rackIds: ["11111111-1111-4111-8111-111111111111"],
      levels: [], onlyEmpty: false, changes: { maxCbm: 10 }, replaceOverrides: false, recalculateCbm: false });
    expect(result).toMatchObject({ ok: false, error: "One or more positions would violate current pallet capacity or fit. No changes were saved." });
  });
});
