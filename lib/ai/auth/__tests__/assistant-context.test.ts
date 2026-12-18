import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { AssistantAudienceForbiddenError, buildAssistantAuthorization } from "../assistant-context";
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

  it("denies party-role sessions before deriving any assistant tools", () => {
    expect(() => buildAssistantAuthorization(context({
      activeRoleKeys: ["party_user"],
      grants: [
        { resource: "reporting", action: "party_read", scopeKind: "assigned_party" },
        { resource: "lots", action: "read", scopeKind: "assigned_party" },
        { resource: "lot_location_balances", action: "read", scopeKind: "assigned_party" },
        { resource: "wrr_documents", action: "read", scopeKind: "assigned_party" },
      ],
      partyScopes: [{ partyId: "own-party", flowType: "vmi" }],
    }))).toThrow(AssistantAudienceForbiddenError);
  });

  it("denies mixed staff and party assignments too", () => {
    expect(() => buildAssistantAuthorization(context({
      activeRoleKeys: ["supervisor", "party_user"],
      grants: [
        { resource: "reporting", action: "read", scopeKind: "global" },
        { resource: "inventory", action: "read", scopeKind: "global" },
      ],
    }))).toThrow(AssistantAudienceForbiddenError);
  });

  it("keeps additive internal grants available to a multi-role user", () => {
    const auth = buildAssistantAuthorization(context({
      activeRoleKeys: ["warehouse_staff", "supervisor"],
      grants: [
        { resource: "reporting", action: "read", scopeKind: "global" },
        { resource: "inventory", action: "read", scopeKind: "global" },
      ],
    }));
    expect(auth.allowedTools).toContain("get_analytics_summary");
    expect(auth.allowedTools).toContain("get_stock_levels");
  });

  it("builds the union of system-wide adapters from current grants", () => {
    const auth = buildAssistantAuthorization(context({
      activeRoleKeys: ["warehouse_staff", "supervisor"],
      grants: [
        { resource: "receiving", action: "view", scopeKind: "global" },
        { resource: "transfer", action: "view", scopeKind: "global" },
        { resource: "inspection", action: "perform", scopeKind: "global" },
        { resource: "pick_list", action: "read", scopeKind: "global" },
        { resource: "documents", action: "read", scopeKind: "global" },
        { resource: "locations", action: "read", scopeKind: "global" },
      ],
    }));
    expect(auth.allowedTools).toEqual(expect.arrayContaining([
      "get_wrr_status",
      "get_transfer_status",
      "get_inspection_status",
      "get_pick_list_status",
      "get_document_status",
      "get_location_status",
      "get_my_access",
    ]));
    expect(auth.allowedTools).not.toContain("get_approval_status");
  });

  it("keeps billing and Trading tools behind their financial grant union", () => {
    const financial = buildAssistantAuthorization(context({ grants: [
      { resource: "reporting", action: "financial_read", scopeKind: "global" },
    ] }));
    expect(financial.allowedTools).toContain("get_vmi_billing_facts");
    expect(financial.allowedTools).not.toContain("get_trading_price_facts");
    const trading = buildAssistantAuthorization(context({ grants: [
      { resource: "reporting", action: "financial_read", scopeKind: "global" },
      { resource: "trading_policies", action: "read", scopeKind: "global" },
    ] }));
    expect(trading.allowedTools).toContain("get_trading_price_facts");
  });
});
