import type { AssistantAuthorization } from "@/lib/ai/auth/assistant-context";

export type TradingPriceFact = {
  party: string;
  itemCode: string;
  item: string;
  sellPrice: string;
  currency: string;
  buyCost?: string;
  marginType?: string;
  marginValue?: string;
};

type TradingRow = Pick<TradingPriceFact, "party" | "itemCode" | "item" | "sellPrice" | "currency"> & {
  buyCost?: string;
  marginType?: string;
  marginValue?: string;
};

export function hasFinancialAdapterAccess(auth: AssistantAuthorization, domain: "vmi" | "trading"): boolean {
  const has = (resource: string, action: string) => auth.context.grants.some((grant) =>
    grant.resource === resource && grant.action === action && grant.scopeKind === "global");
  return has("reporting", "financial_read") && (domain === "vmi" || has("trading_policies", "read"));
}

export function projectTradingPriceFact(row: TradingRow, canSeeMargin: boolean): TradingPriceFact {
  return {
    party: row.party,
    itemCode: row.itemCode,
    item: row.item,
    sellPrice: String(row.sellPrice),
    currency: row.currency,
    ...(canSeeMargin && row.buyCost !== undefined
      ? { buyCost: String(row.buyCost), marginType: row.marginType, marginValue: row.marginValue === undefined ? undefined : String(row.marginValue) }
      : {}),
  };
}
