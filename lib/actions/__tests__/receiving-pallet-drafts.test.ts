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

  it("saves staged allocations without querying physical-fit approvals", async () => {
    const { saveReceivingPalletDraftAllocations } = await import("../receiving-pallet-drafts");
    const statements: string[] = [];
    const { deps } = mockRlsDeps({}, undefined, async (statement) => {
      const text = (statement as { sql?: string }).sql ?? "";
      statements.push(text);
      if (text.includes("FROM public.receiving_pallet_drafts WHERE id=$1 FOR UPDATE")) {
        return [{ id: "22222222-2222-2222-2222-222222222222", status: "staged", wrr_id: "44444444-4444-4444-4444-444444444444", pallet_id: palletId }];
      }
      if (text.includes("FROM public.receiving_pallet_draft_contents dc")) return [{ id: "55555555-5555-5555-5555-555555555555", wrr_item_id: "77777777-7777-4777-8777-777777777777", item_id: "88888888-8888-4888-8888-888888888888", lot_number: "99999", carton_count: 1, quantity: 1, spq_snapshot: 1, code: "MAT-A", unit_cbm: 0.13 }];
      if (text.includes("SELECT id,label,is_active,location_type,max_cbm_capacity FROM public.locations WHERE id=$1")) return [{ id: "66666666-6666-4666-8666-666666666666", label: "A07-1", is_active: true, location_type: "storage", max_cbm_capacity: 165 }];
      if (text.includes("SELECT max_cbm_capacity FROM public.locations")) return [{ max_cbm_capacity: 165 }];
      if (text.includes("AS cbm")) return [{ cbm: 0 }];
      return [];
    });

    const result = await saveReceivingPalletDraftAllocations(resolver, {
      draftId: "22222222-2222-2222-2222-222222222222",
      allocations: [{ draftContentId: "55555555-5555-5555-5555-555555555555", locationId: "66666666-6666-4666-8666-666666666666", cartonCount: 1 }],
    }, deps);

    expect(result).toMatchObject({ ok: true, allocations: [{ locationLabel: "A07-1", cartonCount: 1 }] });
    expect(statements.some((sql) => sql.includes("approval_requests") || sql.includes("receiving_fit_snapshot"))).toBe(false);
  });
});

describe("updateReceivingPalletDraft", () => {
  it("saves a Stage 1 IP number on the existing staged row and preserves pallet identity", async () => {
    const { updateReceivingPalletDraft } = await import("../receiving-pallet-drafts");
    const draftId = "22222222-2222-2222-2222-222222222222";
    const lineId = "55555555-5555-5555-5555-555555555555";
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    const { deps } = mockRlsDeps({}, undefined, async (statement) => {
      const query = statement as { sql?: string; params?: unknown[] };
      const text = query.sql ?? "";
      statements.push({ sql: text, params: query.params ?? [] });
      if (text.includes("FROM public.receiving_pallet_drafts d JOIN public.wrr_documents")) return [{ id: draftId, wrr_id: "44444444-4444-4444-4444-444444444444", pallet_id: palletId, status: "staged", wrr_status: "receiving_in_progress" }];
      if (text.includes("FROM public.receiving_pallet_draft_contents WHERE draft_id=$1 FOR UPDATE")) return [{ id: "88888888-8888-4888-8888-888888888888", wrr_item_id: lineId, item_id: "66666666-6666-4666-8666-666666666666", lot_number: "99999", carton_count: 2 }];
      if (text.includes("FROM public.wrr_items wi JOIN public.items i ON i.id=wi.item_id JOIN public.wrr_documents")) return [{ item_id: "66666666-6666-4666-8666-666666666666", lot_number: "99999", expected_carton_count: 10, expected_qty: 10000, committed_at: null, spq: 1000, is_active: true, default_supplier_party_id: "party", vendor_party_id: "party", length_cm: 30, width_cm: 30, height_cm: 20, boxes_per_pallet: 10, code: "MAT-A" }];
      if (text.includes("other_staged")) return [{ committed: 1, other_staged: 2 }];
      if (text.includes(" cbm,CASE")) return [{ cbm: 0.6, weight: null }];
      return [];
    });
    const result = await updateReceivingPalletDraft(resolver, { draftId, contents: [{ wrrItemId: lineId, itemId: "66666666-6666-4666-8666-666666666666", lotNumber: "99999", ipNumber: "  IP-123  ", cartonCount: 3 }] }, deps);
    expect(result).toEqual({ ok: true, palletId });
    expect(statements.some(({ sql, params }) => sql.startsWith("UPDATE public.receiving_pallet_draft_contents") && params[2] === "IP-123")).toBe(true);
    expect(statements.some(({ sql }) => sql.startsWith("DELETE FROM public.receiving_pallet_draft_allocations"))).toBe(true);
    expect(statements.some(({ sql }) => sql.startsWith("INSERT INTO public.receiving_pallet_drafts"))).toBe(false);
  });
});

describe("saveReceivingPalletDraftAllocations location IDs", () => {
  it("accepts a canonical location UUID for a 0.26 CBM allocation at a 165 CBM position", async () => {
    const { saveReceivingPalletDraftAllocations } = await import("../receiving-pallet-drafts");
    const draftId = "22222222-2222-2222-2222-222222222222";
    const contentId = "55555555-5555-5555-5555-555555555555";
    const locationId = "66666666-6666-4666-8666-666666666666";
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    const { deps } = mockRlsDeps({}, undefined, async (statement) => {
      const query = statement as { sql?: string; params?: unknown[] };
      const text = query.sql ?? "";
      statements.push({ sql: text, params: query.params ?? [] });
      if (text.includes("FROM public.receiving_pallet_drafts WHERE id=$1 FOR UPDATE")) return [{ id: draftId, status: "staged", wrr_id: "44444444-4444-4444-4444-444444444444", pallet_id: palletId }];
      if (text.includes("receiving_fit_snapshot")) return [];
      if (text.includes("FROM public.receiving_pallet_draft_contents dc")) return [{ id: contentId, wrr_item_id: "77777777-7777-4777-8777-777777777777", item_id: "88888888-8888-4888-8888-888888888888", lot_number: "99999", carton_count: 2, quantity: 2000, spq_snapshot: 1000, code: "MAT-A", unit_cbm: 0.13 }];
      if (text.includes("SELECT id,label,is_active,location_type,max_cbm_capacity FROM public.locations WHERE id=$1")) return [{ id: locationId, label: "A07-1", is_active: true, location_type: "storage", max_cbm_capacity: 165 }];
      if (text.includes("SELECT max_cbm_capacity FROM public.locations")) return [{ max_cbm_capacity: 165 }];
      if (text.includes("AS cbm")) return [{ cbm: 0 }];
      return [];
    });
    const result = await saveReceivingPalletDraftAllocations(resolver, { draftId, allocations: [{ draftContentId: contentId, locationId, cartonCount: 2 }] }, deps);
    expect(result).toMatchObject({ ok: true, allocations: [{ locationLabel: "A07-1", cartonCount: 2 }] });
    expect(statements.some((entry) => entry.sql.includes("WHERE id=$1") && entry.params.includes(locationId))).toBe(true);
    expect(statements.some((entry) => entry.sql.startsWith("INSERT INTO public.receiving_pallet_draft_allocations") && entry.params.includes(locationId))).toBe(true);
  });

  it("rejects free-text labels before opening a transaction", async () => {
    const { saveReceivingPalletDraftAllocations } = await import("../receiving-pallet-drafts");
    const { deps } = mockRlsDeps({});
    const result = await saveReceivingPalletDraftAllocations(resolver, {
      draftId: "22222222-2222-2222-2222-222222222222",
      allocations: [{ draftContentId: "55555555-5555-5555-5555-555555555555", locationId: "A07-1", cartonCount: 2 }],
    }, deps);
    expect(result).toEqual({ ok: false, code: "invalid_input" });
    expect(deps.pool.connect).not.toHaveBeenCalled();
  });
});
