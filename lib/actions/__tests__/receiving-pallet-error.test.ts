import { describe, expect, it, vi } from "vitest";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";

vi.mock("@/app/(authenticated)/settings/security/actions", () => ({
  verifyFloorNetworkAccess: vi.fn(async () => ({ allowed: true })),
}));
vi.stubEnv("RECEIVING_SIMULATION_MODE", "true");

const resolver = {
  getContext: async () => ({
    kind: "authorized" as const,
    context: {
      userId: "11111111-1111-1111-1111-111111111111",
      profileStatus: "active" as const,
      activeRoleKeys: ["warehouse_staff"],
      grants: [{ resource: "receiving", action: "confirm", scopeKind: "global" as const }],
      partyScopes: [],
    },
  }),
};

describe("receiving pallet commit errors", () => {
  it("returns the workflow error without exposing a database exception", async () => {
    const { commitReceivingPalletDraft } = await import("../receiving-pallet-drafts");
    const { deps } = mockRlsDeps({}, undefined, async () => {
      throw new Error("database connection details must not reach the user");
    });

    const result = await commitReceivingPalletDraft(resolver, {
      draftId: "22222222-2222-2222-2222-222222222222",
      locationLabel: "A1-07",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
      presenceAttested: true,
    }, deps);

    expect(result).toEqual({ ok: false, code: "commit_failed" });
  });
});
