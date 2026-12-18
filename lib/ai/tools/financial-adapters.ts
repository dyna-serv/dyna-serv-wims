import "server-only";

import { and, desc, eq, gte, isNull, lt } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { parties, items, vmiBillingPeriods, tradingPolicies } from "@/lib/db/schema";
import { hasFinancialAdapterAccess, projectTradingPriceFact } from "./financial-projections";
import type { TradingPriceFact } from "./financial-projections";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const MAX_FACTS = 10;

type FinancialResult<T> = {
  status: "grounded" | "no_match" | "not_available";
  asOf: string;
  facts: T[];
  sourceLabel: string;
};

export type VmiBillingFact = {
  party: string;
  period: string;
  status: string;
  billingTotalUsd: string;
  closingBalanceUsd: string;
};

async function runAsFreshUser<T>(auth: AssistantAuthorization, domain: "vmi" | "trading", query: (db: AppDb) => Promise<T>): Promise<T> {
  const fresh = await resolveAssistantAuthorization();
  if (!fresh || fresh.context.userId !== auth.context.userId ||
    JSON.stringify(fresh.context.grants) !== JSON.stringify(auth.context.grants) ||
    !hasFinancialAdapterAccess(fresh, domain)) throw new Error("Assistant authorization changed during this request.");
  const result = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    return query(tx.db as AppDb);
  });
  if (result.kind !== "ok") throw new Error("Assistant session unavailable.");
  return result.value;
}

/** Read-only, bounded VMI billing facts. RLS remains bound to the current user's session. */
export async function getVmiBillingFacts(
  auth: AssistantAuthorization,
  input: { partyCode?: string; period?: string } = {},
): Promise<FinancialResult<VmiBillingFact>> {
  const unavailable: FinancialResult<VmiBillingFact> = { status: "not_available", asOf: new Date().toISOString(), facts: [], sourceLabel: "VMI billing records" };
  if (!hasFinancialAdapterAccess(auth, "vmi")) return unavailable;
  const partyCode = input.partyCode?.trim().slice(0, 50);
  const period = input.period?.trim().slice(0, 7);
  if (input.period !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period ?? "")) return unavailable;
  const rows = await runAsFreshUser(auth, "vmi", async (db) => {
    const conditions = [partyCode ? eq(parties.code, partyCode) : undefined,
      period ? gte(vmiBillingPeriods.periodStartDate, `${period}-01`) : undefined,
      period ? lt(vmiBillingPeriods.periodStartDate, `${Number(period.slice(0, 4)) + (period.slice(5) === "12" ? 1 : 0)}-${period.slice(5) === "12" ? "01" : String(Number(period.slice(5)) + 1).padStart(2, "0")}-01`) : undefined];
    return db.select({ party: parties.name, period: vmiBillingPeriods.periodNumber, status: vmiBillingPeriods.status,
      billingTotalUsd: vmiBillingPeriods.billingStatementTotalUsd, closingBalanceUsd: vmiBillingPeriods.soaClosingBalanceUsd })
      .from(vmiBillingPeriods).innerJoin(parties, eq(parties.id, vmiBillingPeriods.partyId))
      .where(and(...conditions)).orderBy(desc(vmiBillingPeriods.createdAt)).limit(MAX_FACTS);
  });
  const facts = rows.map((row) => ({ party: row.party, period: row.period, status: row.status,
    billingTotalUsd: String(row.billingTotalUsd), closingBalanceUsd: String(row.closingBalanceUsd) }));
  return { status: facts.length ? "grounded" : "no_match", asOf: new Date().toISOString(), facts, sourceLabel: "VMI billing periods" };
}

/** Read-only live Trading rate-card facts; cost/margin fields need the explicit margin capability too. */
export async function getTradingPriceFacts(
  auth: AssistantAuthorization,
  input: { partyCode?: string; itemCode?: string } = {},
): Promise<FinancialResult<TradingPriceFact>> {
  const unavailable: FinancialResult<TradingPriceFact> = { status: "not_available", asOf: new Date().toISOString(), facts: [], sourceLabel: "Trading pricing records" };
  if (!hasFinancialAdapterAccess(auth, "trading")) return unavailable;
  const partyCode = input.partyCode?.trim().slice(0, 50);
  const itemCode = input.itemCode?.trim().slice(0, 50);
  const canSeeMargin = auth.context.grants.some((grant) => grant.resource === "trading_prices" && grant.action === "read_internal" && grant.scopeKind === "global");
  const facts = await runAsFreshUser(auth, "trading", async (db) => {
    const where = and(eq(tradingPolicies.isActive, true), isNull(tradingPolicies.effectiveTo),
      partyCode ? eq(parties.code, partyCode) : undefined, itemCode ? eq(items.code, itemCode) : undefined);
    if (canSeeMargin) {
      const rows = await db.select({ party: parties.name, itemCode: items.code, item: items.name,
        sellPrice: tradingPolicies.sellPrice, currency: tradingPolicies.sellCurrency,
        buyCost: tradingPolicies.buyCost, marginType: tradingPolicies.marginType, marginValue: tradingPolicies.marginValue })
        .from(tradingPolicies).innerJoin(parties, eq(parties.id, tradingPolicies.partyId)).innerJoin(items, eq(items.id, tradingPolicies.itemId))
        .where(where).orderBy(items.code).limit(MAX_FACTS);
      return rows.map((row) => projectTradingPriceFact({ party: row.party, itemCode: row.itemCode, item: row.item,
        sellPrice: row.sellPrice, currency: row.currency, buyCost: row.buyCost, marginType: row.marginType, marginValue: row.marginValue }, true));
    }
    const rows = await db.select({ party: parties.name, itemCode: items.code, item: items.name,
      sellPrice: tradingPolicies.sellPrice, currency: tradingPolicies.sellCurrency })
      .from(tradingPolicies).innerJoin(parties, eq(parties.id, tradingPolicies.partyId)).innerJoin(items, eq(items.id, tradingPolicies.itemId))
      .where(where).orderBy(items.code).limit(MAX_FACTS);
    return rows.map((row) => projectTradingPriceFact(row, false));
  });
  return { status: facts.length ? "grounded" : "no_match", asOf: new Date().toISOString(), facts, sourceLabel: "Current Trading rate cards" };
}
