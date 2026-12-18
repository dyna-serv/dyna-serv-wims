import "server-only";

import { and, eq, gte, sql } from "drizzle-orm";
import { resolveAssistantAuthorization, type AssistantAuthorization, type AssistantPageContext } from "@/lib/ai/auth/assistant-context";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import type { db as Database } from "@/lib/db/client";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { pickLists } from "@/lib/db/schema/pick_lists";
import { tradingInvoiceLines } from "@/lib/db/schema/trading_pricing";
import {
  ASSISTANT_KNOWLEDGE,
  ASSISTANT_KNOWLEDGE_VERSION,
  canReadKnowledgeDocument,
  rankKnowledgeDocuments,
  inferAssistantAnalyticsTopic,
  type AssistantPageKey,
  type KnowledgeDocument,
} from "./knowledge";

export type AssistantKnowledgeSource = {
  title: string;
  excerpt: string;
  href: string;
  sourceType: "knowledge";
};

export type AssistantKnowledgeResult = {
  version: typeof ASSISTANT_KNOWLEDGE_VERSION;
  sources: AssistantKnowledgeSource[];
  snippets: string[];
};

export type { AssistantAnalyticsTopic } from "./knowledge";
export type AssistantAnalyticsFlow = "vmi" | "trading" | "supplies";
export type AssistantAnalyticsInput = {
  question: string;
  pageKey?: AssistantPageContext | AssistantPageKey;
  flowType?: AssistantAnalyticsFlow;
};
export type AssistantAnalyticsFact = {
  label: string;
  value: string | number;
  unit?: string;
  definition?: string;
};
export type AssistantAnalyticsResult = {
  status: "ok" | "unauthenticated" | "forbidden" | "unavailable";
  asOf?: string;
  scope?: string;
  sourceLabels: string[];
  facts: AssistantAnalyticsFact[];
};

const NO_ACCESS: AssistantAnalyticsResult = { status: "forbidden", sourceLabels: [], facts: [] };
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };

function mapPageKey(value?: AssistantAnalyticsInput["pageKey"]): AssistantPageKey | undefined {
  if (!value) return undefined;
  if (value === "billing_pricing") return "billing";
  if (value === "enrollment" || value === "imports") return "master_data";
  if (value === "pick_lists" || value === "transfers" || value === "inspection" || value === "outgoing" || value === "documents" || value === "settings" || value === "profile" || value === "other") return "general";
  return value as AssistantPageKey;
}

function hasGrant(auth: AssistantAuthorization, capability: string, scope?: "global" | "assigned_party"): boolean {
  const [resource, action] = capability.split(".");
  return auth.context.grants.some((grant) => grant.resource === resource && grant.action === action && (!scope || grant.scopeKind === scope));
}

function pageRoute(document: KnowledgeDocument): string {
  if (document.pageKeys.includes("reports")) return "/reports";
  if (document.pageKeys.includes("migration")) return "/migration";
  if (document.pageKeys.includes("approvals")) return "/approvals";
  if (document.pageKeys.includes("receiving")) return "/receiving";
  if (document.pageKeys.includes("inventory")) return "/inventory";
  if (document.pageKeys.includes("billing")) return "/billing-pricing";
  if (document.pageKeys.includes("master_data")) return "/enrollment";
  return "/";
}

function sourceFromDocument(document: KnowledgeDocument): AssistantKnowledgeSource {
  return {
    title: document.sourceLabel,
    excerpt: document.text,
    href: pageRoute(document),
    sourceType: "knowledge",
  };
}

async function resolveFreshAuthorization(provided: AssistantAuthorization): Promise<AssistantAuthorization | null> {
  const current = await resolveAssistantAuthorization();
  if (!current || current.context.userId !== provided.context.userId) return null;
  return current;
}

/**
 * Retrieves only approved explanatory documents. Authorization labels are
 * checked against a freshly resolved server context; no user records are in
 * this lexical corpus.
 */
export async function retrieveAssistantKnowledge(
  query: string,
  authContext: AssistantAuthorization,
  options: { pageKey?: AssistantPageContext | AssistantPageKey; limit?: number } = {},
): Promise<AssistantKnowledgeResult> {
  const current = await resolveFreshAuthorization(authContext);
  if (!current || !query.trim()) return { version: ASSISTANT_KNOWLEDGE_VERSION, sources: [], snippets: [] };
  const pageKey = mapPageKey(options.pageKey);
  const allowed = ASSISTANT_KNOWLEDGE.filter((document) => canReadKnowledgeDocument(document, current.context));
  const ranked = rankKnowledgeDocuments(query, allowed, pageKey, options.limit ?? 5);
  const sources = ranked.map(sourceFromDocument);
  return { version: ASSISTANT_KNOWLEDGE_VERSION, sources, snippets: ranked.map((document) => document.text) };
}

function reportReadScope(auth: AssistantAuthorization): "global" | "assigned_party" | null {
  if (hasGrant(auth, "reporting.read", "global")) return "global";
  if (hasGrant(auth, "reporting.party_read", "assigned_party")) return "assigned_party";
  return null;
}

function isPartyContext(auth: AssistantAuthorization): boolean {
  return hasGrant(auth, "reporting.party_read", "assigned_party") && !hasGrant(auth, "reporting.read", "global");
}

function scopeAllowsFlow(auth: AssistantAuthorization, flowType?: AssistantAnalyticsFlow): boolean {
  if (!flowType) return true;
  return auth.context.partyScopes.some((scope) => scope.flowType === null ? flowType !== "supplies" : scope.flowType === flowType);
}

function numberFrom(value: string | number | null | undefined): number {
  if (value == null) return 0;
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function unavailable(): AssistantAnalyticsResult {
  return { status: "unavailable", sourceLabels: [], facts: [] };
}

/**
 * Retrieve live dashboard/report facts using only the current authenticated
 * transaction-bound Drizzle client. This never calls default dashboard/report
 * loaders. Question text selects an allowlisted topic only; it cannot supply a
 * user, role, party, or authorization scope.
 */
export async function getAssistantDashboardReportContext(
  input: AssistantAnalyticsInput,
  authContext: AssistantAuthorization,
): Promise<AssistantAnalyticsResult> {
  const auth = await resolveFreshAuthorization(authContext);
  if (!auth) return { status: "unauthenticated", sourceLabels: [], facts: [] };
  const accessScope = reportReadScope(auth);
  const topic = inferAssistantAnalyticsTopic(input.question);
  const partyContext = isPartyContext(auth);
  if (!accessScope) return NO_ACCESS;
  if (partyContext && (!scopeAllowsFlow(auth, input.flowType) || input.flowType === "supplies")) return NO_ACCESS;
  if (input.flowType && !(["vmi", "trading", "supplies"] as string[]).includes(input.flowType)) return NO_ACCESS;
  if (topic === "financial" && !hasGrant(auth, "reporting.financial_read", "global")) return NO_ACCESS;
  if (topic === "activity" && !hasGrant(auth, "inventory.read", "global")) return NO_ACCESS;

  try {
    const rlsResult = await withRlsTransaction(RLS_DEPS, async (tx) => {
      const currentDb = tx.db as typeof Database;
      const asOf = new Date().toISOString();
      const sourceLabels: string[] = [];
      const facts: AssistantAnalyticsFact[] = [];

      if (topic === "party" || partyContext) {
        const base = currentDb.select({ status: pickLists.status, count: sql<number>`count(*)::int` })
          .from(pickLists)
          .groupBy(pickLists.status);
        const rows = input.flowType ? await base.where(eq(pickLists.flowType, input.flowType)) : await base;
        const ownPartyPickLists = rows.reduce((total, row) => total + numberFrom(row.count), 0);
        facts.push({ label: partyContext ? "Your authorized pick lists" : "Authorized pick lists", value: ownPartyPickLists, definition: "Count visible under current RLS and party/flow scopes." });
        for (const row of rows) facts.push({ label: `Pick lists: ${String(row.status)}`, value: numberFrom(row.count) });
        sourceLabels.push("Authorized pick list status projection");
      } else if (topic === "financial") {
        if (hasGrant(auth, "trading.margin_view", "global")) {
          const [row] = await currentDb.select({
            revenue: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * ${tradingInvoiceLines.sellPrice}), 0)::text`,
            margin: sql<string>`coalesce(sum(${tradingInvoiceLines.marginAmount}), 0)::text`,
          }).from(tradingInvoiceLines).where(eq(tradingInvoiceLines.direction, "sale"));
          facts.push({ label: "Trading sales revenue", value: numberFrom(row?.revenue), unit: "currency amount", definition: "Sum of finalized sale line quantity × sell price; source financial rows are RLS-gated." });
          facts.push({ label: "Trading gross margin", value: numberFrom(row?.margin), unit: "currency amount", definition: "Sum of the frozen margin amount on finalized sale lines." });
        } else {
          const [row] = await currentDb.select({
            revenue: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * ${tradingInvoiceLines.sellPrice}), 0)::text`,
          }).from(tradingInvoiceLines).where(eq(tradingInvoiceLines.direction, "sale"));
          facts.push({ label: "Trading sales revenue", value: numberFrom(row?.revenue), unit: "currency amount", definition: "Sum of finalized sale line quantity × sell price. Cost and margin fields are not selected." });
        }
        sourceLabels.push("RLS-gated Trading invoice summary");
      } else if (topic === "activity") {
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const predicates = [gte(inventoryTransactions.createdAt, sevenDaysAgo)];
        const selectedFlow = input.flowType;
        if (selectedFlow) predicates.push(eq(inventoryTransactions.flowType, selectedFlow));
        const [row] = await currentDb.select({ count: sql<number>`count(*)::int` })
          .from(inventoryTransactions)
          .where(and(...predicates));
        facts.push({ label: "Inventory transactions in the last 7 days", value: numberFrom(row?.count), definition: "Count from the immutable inventory transaction ledger; query runs under the current user's RLS session." });
        sourceLabels.push("Authorized inventory transaction aggregate");
      } else {
        const permittedVmiPartyIds = auth.context.partyScopes
          .filter((scope) => scope.flowType === null || scope.flowType === "vmi")
          .map((scope) => scope.partyId);
        if (partyContext && (input.flowType === "trading" || input.flowType === "supplies" || permittedVmiPartyIds.length === 0)) {
          return { asOf, sourceLabels, facts };
        }
        const conditions = [sql`l.status = 'available'::lot_status`];
        if (partyContext) conditions.push(sql`l.owner_party_id = ANY(${permittedVmiPartyIds}::uuid[])`);
        if (input.flowType) conditions.push(sql`l.flow_type = ${input.flowType}::flow_type`);
        if (partyContext) conditions.push(sql`l.flow_type = 'vmi'::flow_type`);
        const [row] = await currentDb.execute<{
          lot_count: number | string;
          qty_remaining: number | string;
          qty_committed: number | string;
          qty_available: number | string;
        }>(sql`
          SELECT count(DISTINCT l.id)::int AS lot_count,
            coalesce(sum(lit.qty_remaining), 0)::text AS qty_remaining,
            coalesce(sum(lit.qty_committed), 0)::text AS qty_committed,
            coalesce(sum(lit.qty_available), 0)::text AS qty_available
          FROM lots l
          JOIN lot_inventory_totals lit ON lit.lot_id = l.id
          WHERE ${and(...conditions)}
        `);
        facts.push({ label: "Lots in available status", value: numberFrom(row?.lot_count) });
        facts.push({ label: "qty_remaining", value: numberFrom(row?.qty_remaining), unit: "base units", definition: "Physical on-hand quantity from the canonical lot inventory totals view." });
        facts.push({ label: "qty_committed", value: numberFrom(row?.qty_committed), unit: "base units", definition: "Quantity reserved for active pick lists, from the canonical lot inventory totals view." });
        facts.push({ label: "qty_available", value: numberFrom(row?.qty_available), unit: "base units", definition: "Available quantity returned directly from the canonical lot_inventory_totals view." });
        if (numberFrom(row?.qty_available) === 0 && numberFrom(row?.qty_remaining) > 0) {
          facts.push({ label: "Availability explanation", value: "The remaining quantity is fully committed to active pick lists." });
        }
        sourceLabels.push("Canonical lot_inventory_totals projection with server-enforced party scope");
      }
      return { asOf, sourceLabels, facts };
    });

    if (rlsResult.kind === "unauthenticated") return { status: "unauthenticated", sourceLabels: [], facts: [] };
    return { status: "ok", scope: partyContext ? "assigned party and flow scope" : "global reporting scope", ...rlsResult.value };
  } catch (error) {
    console.error("[ai/retrieval] dashboard/report projection failed", error);
    return unavailable();
  }
}
