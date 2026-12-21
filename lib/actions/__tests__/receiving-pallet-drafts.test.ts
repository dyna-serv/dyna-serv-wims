import { beforeAll, describe, expect, it, vi } from "vitest";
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

describe("pallet receiving command input validation", () => {
  it("requires a destination and explicit physical-presence attestation before commit", async () => {
    const { commitReceivingPalletDraft } = await import("../receiving-pallet-drafts");
    const { deps } = mockRlsDeps({});

    const result = await commitReceivingPalletDraft(resolver, {
      draftId: "22222222-2222-2222-2222-222222222222",
      locationLabel: "",
      idempotencyKey: "33333333-3333-3333-3333-333333333333",
      presenceAttested: false,
    }, deps);

    expect(result).toEqual({ ok: false, code: "invalid_input" });
    expect(deps.pool.connect).not.toHaveBeenCalled();
  });

  it("rejects an empty pallet manifest before opening a database transaction", async () => {
    const { saveReceivingPalletDraft } = await import("../receiving-pallet-drafts");
    const { deps } = mockRlsDeps({});

    const result = await saveReceivingPalletDraft(resolver, {
      wrrId: "44444444-4444-4444-4444-444444444444",
      clientRequestId: "55555555-5555-4555-8555-555555555555",
      contents: [],
    }, deps);

    expect(result).toEqual({ ok: false, code: "invalid_input" });
    expect(deps.pool.connect).not.toHaveBeenCalled();
  });
});
