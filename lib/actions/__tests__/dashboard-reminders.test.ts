import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPersonalReminder } from "@/lib/actions/dashboard-reminders";

const mocks = vi.hoisted(() => ({
  values: vi.fn(),
  returning: vi.fn(),
  insert: vi.fn(),
  transaction: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/get-authenticated-session", () => ({
  getAuthenticatedSession: vi.fn(async () => ({ userId: "authenticated-owner" })),
}));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));
vi.mock("@/lib/db/rls-transaction", () => ({
  withRlsTransaction: mocks.transaction,
}));

describe("personal reminder server action ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.returning.mockResolvedValue([{
      id: "reminder-1",
      userId: "authenticated-owner",
      title: "Check aisle labels",
      dueDate: null,
      priority: null,
      isComplete: false,
    }]);
    mocks.values.mockReturnValue({ returning: mocks.returning });
    mocks.insert.mockReturnValue({ values: mocks.values });
    mocks.transaction.mockImplementation(async (_deps, callback) => ({
      kind: "ok",
      value: await callback({ db: { insert: mocks.insert } }, { userId: "authenticated-owner" }),
    }));
  });

  it("derives owner from the authenticated session and ignores/rejects a forged owner field", async () => {
    const result = await createPersonalReminder({
      title: "Check aisle labels",
      userId: "another-user",
    } as never);

    expect(mocks.values).toHaveBeenCalledTimes(1);
    const inserted = mocks.values.mock.calls[0]![0];
    expect(inserted.userId).toBe("authenticated-owner");
    expect(inserted.userId).not.toBe("another-user");
    expect(inserted).not.toHaveProperty("ownerId", "another-user");
    expect(result).toMatchObject({ ok: true });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/");
  });

  it("does not run any workflow command when creating a personal reminder", async () => {
    await createPersonalReminder({ title: "Check aisle labels" });

    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });
});
