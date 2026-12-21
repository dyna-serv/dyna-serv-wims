import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPersonalReminder } from "@/lib/actions/dashboard-reminders";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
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
    mocks.execute.mockResolvedValue([{
      id: "reminder-1",
      title: "Check aisle labels",
      dueDate: null,
      priority: null,
      isComplete: false,
    }]);
    mocks.transaction.mockImplementation(async (_deps, callback) => ({
      kind: "ok",
      value: await callback({ db: { execute: mocks.execute } }, { userId: "authenticated-owner" }),
    }));
  });

  it("uses the authenticated owner in the granted-column insert and ignores a forged owner field", async () => {
    const result = await createPersonalReminder({
      title: "Check aisle labels",
      userId: "another-user",
    } as never);

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const statement = mocks.execute.mock.calls[0]![0];
    expect(statement.queryChunks).toBeDefined();
    expect(JSON.stringify(statement.queryChunks)).toContain("authenticated-owner");
    expect(JSON.stringify(statement.queryChunks)).not.toContain("another-user");
    expect(result).toMatchObject({ ok: true });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/");
  });

  it("does not run any workflow command when creating a personal reminder", async () => {
    await createPersonalReminder({ title: "Check aisle labels" });

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });
});
