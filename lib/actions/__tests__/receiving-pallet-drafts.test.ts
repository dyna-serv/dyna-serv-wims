import { beforeAll, describe, expect, it, vi } from "vitest";
import { mockRlsDeps } from "@/lib/db/__tests__/helpers/mock-rls";

vi.mock("@/app/(authenticated)/settings/security/actions", () => ({
  verifyFloorNetworkAccess: vi.fn(async () => ({ allowed: true })),
}));

vi.stubEnv("RECEIVING_SIMULATION_MODE", "true");

const palletId = "PAL-20261215-000001";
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

describe("commitReceivingPalletDraft pallet QR verification", () => {
  let commitReceivingPalletDraft: typeof import("../receiving-pallet-drafts").commitReceivingPalletDraft;

  beforeAll(async () => {
    ({ commitReceivingPalletDraft } = await import("../receiving-pallet-drafts"));
  });

  it("requires a scanned pallet QR before opening a database transaction", async () => {
    const { deps } = mockRlsDeps({});

    const result = await commitReceivingPalletDraft(resolver, {
      draftId: "22222222-2222-2222-2222-222222222222",
      scannedPalletId: "",
      idempotencyKey: "33333333-3333-3333-3333-333333333333",
      placementConfirmed: true,
      verifiedAllocations: [],
    }, deps);

    expect(result).toEqual({ ok: false, code: "pallet_scan_required" });
    expect(deps.pool.connect).not.toHaveBeenCalled();
  });

  it("rejects a different pallet QR server-side before any placement write", async () => {
    const executedSql: string[] = [];
    const { deps, conn } = mockRlsDeps({}, undefined, async (statement) => {
      const query = statement as { sql?: string };
      const text = query.sql ?? "";
      executedSql.push(text);
      if (text.includes("rbac_internal.has_permission")) return [{ can_view: true, can_read_items: true }];
      if (text.includes("FROM public.receiving_pallet_drafts d JOIN public.wrr_documents")) {
        return [{ id: "22222222-2222-2222-2222-222222222222", wrr_id: "44444444-4444-4444-4444-444444444444", pallet_id: palletId, status: "staged" }];
      }
      return undefined;
    });

    const result = await commitReceivingPalletDraft(resolver, {
      draftId: "22222222-2222-2222-2222-222222222222",
      scannedPalletId: "PAL-WRONG",
      idempotencyKey: "33333333-3333-3333-3333-333333333333",
      placementConfirmed: true,
      verifiedAllocations: [{ draftContentId: "55555555-5555-5555-5555-555555555555", locationId: "66666666-6666-6666-6666-666666666666", locationLabel: "A-01", cartonCount: 1 }],
    }, deps);

    expect(result).toEqual({ ok: false, code: "pallet_scan_mismatch" });
    expect(executedSql.some((sql) => sql.startsWith("INSERT") || sql.startsWith("UPDATE"))).toBe(false);
    expect(conn.commit).toHaveBeenCalledOnce();
  });

  it("locks saved pallet allocations while a physical-fit request is pending", async () => {
    const { saveReceivingPalletDraftAllocations } = await import("../receiving-pallet-drafts");
    const { deps } = mockRlsDeps({}, undefined, async (statement) => {
      const text = (statement as { sql?: string }).sql ?? "";
      if (text.includes("FROM public.receiving_pallet_drafts WHERE id=$1 FOR UPDATE")) {
        return [{ id: "22222222-2222-2222-2222-222222222222", status: "staged", wrr_id: "44444444-4444-4444-4444-444444444444", pallet_id: palletId }];
      }
      if (text.includes("FROM public.approval_requests") && text.includes("receiving_physical_fit")) {
        return [{ id: "77777777-7777-7777-7777-777777777777" }];
      }
      return [];
    });

    const result = await saveReceivingPalletDraftAllocations(resolver, {
      draftId: "22222222-2222-2222-2222-222222222222",
      allocations: [{ draftContentId: "55555555-5555-5555-5555-555555555555", locationLabel: "A1-04", cartonCount: 1 }],
    }, deps);

    expect(result).toEqual({ ok: false, code: "approval_pending" });
  });
});
