import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildAssistantAuthorization } from "../assistant-context";
import type { AuthorizationContext } from "@/lib/rbac/session";

function context(overrides: Partial<AuthorizationContext> = {}): AuthorizationContext {
  return {
    userId: "user-1",
    profileStatus: "active",
    activeRoleKeys: ["warehouse_staff"],
    grants: [{ resource: "inventory", action: "read", scopeKind: "global" }],
    partyScopes: [],
    ...overrides,
  };
}

describe("assistant authorization projection", () => {
  it("derives floor persona and tools from the server role/grant set", () => {
    const auth = buildAssistantAuthorization(context());
    expect(auth.persona).toBe("floor");
    expect(auth.allowedTools).toContain("get_stock_levels");
    expect(auth.allowedTools).not.toContain("get_analytics_summary");
  });

  it("limits party lot tools to VMI party scopes and omits cross-party transaction access", () => {
    const auth = buildAssistantAuthorization(context({
      activeRoleKeys: ["party_user"],
      grants: [
        { resource: "reporting", action: "party_read", scopeKind: "assigned_party" },
        { resource: "lots", action: "read", scopeKind: "assigned_party" },
        { resource: "lot_location_balances", action: "read", scopeKind: "assigned_party" },
        { resource: "wrr_documents", action: "read", scopeKind: "assigned_party" },
      ],
      partyScopes: [{ partyId: "own-party", flowType: "vmi" }],
    }));
    expect(auth.persona).toBe("party");
    expect(auth.allowedTools).toContain("get_stock_levels");
    expect(auth.allowedTools).toContain("get_party_info");
    expect(auth.allowedTools).not.toContain("get_recent_transactions");
  });

  it("does not offer party lot access for Trading-only assignments", () => {
    const auth = buildAssistantAuthorization(context({
      activeRoleKeys: ["party_user"],
      grants: [
        { resource: "lots", action: "read", scopeKind: "assigned_party" },
        { resource: "lot_location_balances", action: "read", scopeKind: "assigned_party" },
      ],
      partyScopes: [{ partyId: "own-party", flowType: "trading" }],
    }));
    expect(auth.allowedTools).not.toContain("get_stock_levels");
    expect(auth.allowedTools).not.toContain("get_lot_detail");
  });

  it("keeps additive global grants available to a multi-role user", () => {
    const auth = buildAssistantAuthorization(context({
      activeRoleKeys: ["party_user", "supervisor"],
      grants: [
        { resource: "reporting", action: "read", scopeKind: "global" },
        { resource: "reporting", action: "party_read", scopeKind: "assigned_party" },
        { resource: "inventory", action: "read", scopeKind: "global" },
      ],
      partyScopes: [{ partyId: "own-party", flowType: "vmi" }],
    }));
    expect(auth.allowedTools).toContain("get_analytics_summary");
    expect(auth.allowedTools).toContain("get_stock_levels");
  });
});
