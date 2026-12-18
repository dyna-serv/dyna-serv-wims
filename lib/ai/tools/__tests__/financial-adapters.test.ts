import { describe, expect, it } from "vitest";
import { hasFinancialAdapterAccess, projectTradingPriceFact } from "../financial-projections";
import type { AssistantAuthorization } from "@/lib/ai/auth/assistant-context";

function auth(grants: Array<{ resource: string; action: string }>): AssistantAuthorization {
  return { context: { userId: "user-1", grants: grants.map((grant) => ({ ...grant, scopeKind: "global" })) } } as unknown as AssistantAuthorization;
}

describe("financial assistant adapters", () => {
  it("requires reporting.financial_read for VMI and Trading financial facts", () => {
    const noFinancialGrant = auth([{ resource: "trading_policies", action: "read" }]);
    expect(hasFinancialAdapterAccess(noFinancialGrant, "vmi")).toBe(false);
    expect(hasFinancialAdapterAccess(noFinancialGrant, "trading")).toBe(false);
  });

  it("also requires the existing Trading rate-card read capability", () => {
    const financialOnly = auth([{ resource: "reporting", action: "financial_read" }]);
    expect(hasFinancialAdapterAccess(financialOnly, "vmi")).toBe(true);
    expect(hasFinancialAdapterAccess(financialOnly, "trading")).toBe(false);
  });

  it("omits internal cost and margin fields without trading.margin_view and preserves decimal strings", () => {
    const row = {
      party: "Acme", itemCode: "ITEM-1", item: "Widget", sellPrice: "123456789.1234", currency: "PHP",
      buyCost: "123456788.1000", marginType: "percentage", marginValue: "0.8300",
    };
    expect(projectTradingPriceFact(row, false)).toEqual({
      party: "Acme", itemCode: "ITEM-1", item: "Widget", sellPrice: "123456789.1234", currency: "PHP",
    });
    expect(projectTradingPriceFact(row, true)).toEqual({ ...row });
  });
});
