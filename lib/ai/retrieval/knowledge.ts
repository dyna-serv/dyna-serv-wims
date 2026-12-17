import type { AuthorizationContext } from "@/lib/rbac/session";

export const ASSISTANT_KNOWLEDGE_VERSION = "wims-knowledge-2026-12-17" as const;

export type AssistantPageKey =
  | "dashboard"
  | "reports"
  | "analytics"
  | "migration"
  | "receiving"
  | "inventory"
  | "master_data"
  | "approvals"
  | "billing"
  | "portal"
  | "general";

export type KnowledgeDocument = {
  id: string;
  title: string;
  text: string;
  sourceLabel: string;
  sourcePath: string;
  audience: "all" | "internal" | "party";
  requiredCapabilities: readonly string[];
  pageKeys: readonly AssistantPageKey[];
  version: string;
};

const ALL_PAGES: readonly AssistantPageKey[] = [
  "dashboard", "reports", "analytics", "migration", "receiving", "inventory",
  "master_data", "approvals", "billing", "portal", "general",
];
const REPORT_PAGES: readonly AssistantPageKey[] = ["dashboard", "reports", "analytics"];

/**
 * Approved explanatory material only. Live operational records are never
 * embedded in this corpus; they must come from the RLS-bound projections.
 */
export const ASSISTANT_KNOWLEDGE: readonly KnowledgeDocument[] = [
  {
    id: "wims-assistant-scope",
    title: "What the WIMS assistant can do",
    text: "The WIMS assistant explains approved help content and summarizes records the current signed-in user is authorized to access. It cannot approve work, change inventory, commit an import, or perform other business actions. Continue in the owning page for consequential work.",
    sourceLabel: "AI Chatbot design — read-only boundary",
    sourcePath: "specs/15-ai-chatbot/design.md",
    audience: "all",
    requiredCapabilities: [],
    pageKeys: ALL_PAGES,
    version: ASSISTANT_KNOWLEDGE_VERSION,
  },
  {
    id: "assistant-service-troubleshooting",
    title: "Troubleshooting assistant errors",
    text: "For assistant problems, first confirm the page is online and retry only after any stated wait. A WIMS assistant request limit is enforced by the application. An OpenRouter free-quota message means the provider account limit was reached. A free-provider-capacity message means the selected shared free model provider is temporarily busy. A generic provider error does not confirm which upstream cause occurred. Share the visible error and its correlation ID with a WIMS administrator so they can check sanitized Vercel runtime logs. Never share an API key, password, or access token. The assistant cannot query hidden runtime logs unless an authorized source provides them.",
    sourceLabel: "AI service troubleshooting guidance",
    sourcePath: "specs/15-ai-chatbot/design.md#selectable-work-modes-amendment-2026-12-17",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ALL_PAGES,
    version: ASSISTANT_KNOWLEDGE_VERSION,
  },
  {
    id: "dashboard-kpi-definitions",
    title: "Dashboard and reports KPI definitions",
    text: "The approved operational KPI set includes Total Receipts (MTD), Total Dispatches (MTD), Total Lots In Stock, Total Committed Qty, Low Stock Items Count, and Pending Inspections Count. These are reporting definitions; live values must be retrieved from current authorized data and include an as-of time. Financial results are separate and require reporting.financial_read.",
    sourceLabel: "Reporting & Analytics design — KPI definitions",
    sourcePath: "specs/16-reporting-and-analytics/design.md",
    audience: "internal",
    requiredCapabilities: ["reporting.read"],
    pageKeys: REPORT_PAGES,
    version: ASSISTANT_KNOWLEDGE_VERSION,
  },
  {
    id: "dashboard-party-analytics",
    title: "Party analytics scope",
    text: "Party analytics are limited to the signed-in party's assigned organization and permitted VMI or Trading flow. The assistant cannot compare unrelated parties or expose internal cost, margin, or restricted warehouse records. Availability and values are determined by current authorization and the source query, not by conversation text.",
    sourceLabel: "Reporting & Analytics design — party scope",
    sourcePath: "specs/16-reporting-and-analytics/design.md#6-authorization-and-data-security",
    audience: "party",
    requiredCapabilities: ["reporting.party_read"],
    pageKeys: REPORT_PAGES,
    version: ASSISTANT_KNOWLEDGE_VERSION,
  },
  {
    id: "financial-visibility",
    title: "Financial reporting access",
    text: "Trading revenue, cost, profit, margin, and price references require the specific financial reporting permission. Fields the user cannot access are removed from the answer source projection rather than returned as blank values. A financial summary must cite its authorized report source and as-of time.",
    sourceLabel: "RBAC design — financial reporting boundary",
    sourcePath: "specs/02-rbac-roles/design.md#3-capability-catalog",
    audience: "internal",
    requiredCapabilities: ["reporting.financial_read"],
    pageKeys: REPORT_PAGES,
    version: ASSISTANT_KNOWLEDGE_VERSION,
  },
  {
    id: "migration-review-help",
    title: "Import and migration review",
    text: "Imports are staged and validated before canonical records are written. The AI may explain deterministic validation issues and suggest mappings from a server-provided candidate set. A person reviews suggestions and the reconciliation report. The AI cannot accept a suggestion, resolve a blocking issue, approve a batch, or commit an import.",
    sourceLabel: "Data Migration & Seeding design — review and commit",
    sourcePath: "specs/24-data-migration-and-seeding/design.md",
    audience: "internal",
    requiredCapabilities: ["parties.manage", "items.manage", "locations.manage"],
    pageKeys: ["migration", "master_data"],
    version: ASSISTANT_KNOWLEDGE_VERSION,
  },
  {
    id: "floor-guidance",
    title: "Floor workflow guidance",
    text: "Floor work is scan-first and mobile-first. During an active scan loop, the assistant stays closed and does not take scanner focus or cover the next required action. Use the owning workflow for scan confirmation and physical inventory changes.",
    sourceLabel: "UI/UX Design Plan — floor workflow principles",
    sourcePath: "specs/00-steering/ui-ux-design-plan.md#3-core-experience-principles",
    audience: "all",
    requiredCapabilities: [],
    pageKeys: ["inventory", "receiving", "approvals", "general"],
    version: ASSISTANT_KNOWLEDGE_VERSION,
  },
];

function hasCapability(context: AuthorizationContext, capability: string): boolean {
  const [resource, action] = capability.split(".");
  return context.grants.some((grant) => grant.resource === resource && grant.action === action);
}

function audienceAllowed(document: KnowledgeDocument, context: AuthorizationContext): boolean {
  const hasGlobalReporting = context.grants.some((grant) => grant.resource === "reporting" && grant.action === "read" && grant.scopeKind === "global");
  const hasPartyReporting = context.grants.some((grant) => grant.resource === "reporting" && grant.action === "party_read" && grant.scopeKind === "assigned_party");
  if (document.audience === "party") return hasPartyReporting;
  if (document.audience === "internal") return hasGlobalReporting || !hasPartyReporting;
  return true;
}

export function canReadKnowledgeDocument(document: KnowledgeDocument, context: AuthorizationContext): boolean {
  return audienceAllowed(document, context) && document.requiredCapabilities.every((capability) => {
    const [resource, action] = capability.split(".");
    if (action === "read" && resource === "reporting") {
      return context.grants.some((grant) => grant.resource === resource && grant.action === action && grant.scopeKind === "global");
    }
    if (action === "party_read" && resource === "reporting") {
      return context.grants.some((grant) => grant.resource === resource && grant.action === action && grant.scopeKind === "assigned_party");
    }
    return hasCapability(context, capability);
  });
}

function tokenize(text: string): string[] {
  return text.toLocaleLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) ?? [];
}

/** Lexical retrieval over approved help/metric documents; no live records. */
export function rankKnowledgeDocuments(
  query: string,
  documents: readonly KnowledgeDocument[],
  pageKey?: AssistantPageKey,
  limit = 5,
): KnowledgeDocument[] {
  const queryTerms = [...new Set(tokenize(query))];
  if (queryTerms.length === 0) return [];
  return documents
    .map((document) => {
      const titleTerms = tokenize(document.title);
      const bodyTerms = tokenize(document.text);
      const titleHits = queryTerms.filter((term) => titleTerms.includes(term)).length;
      const bodyHits = queryTerms.filter((term) => bodyTerms.includes(term)).length;
      const pageBoost = pageKey && document.pageKeys.includes(pageKey) ? 2 : 0;
      return { document, score: titleHits * 3 + bodyHits + pageBoost };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.document.id.localeCompare(b.document.id))
    .slice(0, Math.max(0, Math.min(10, limit)))
    .map(({ document }) => document);
}

export type AssistantAnalyticsTopic = "overview" | "inventory" | "activity" | "financial" | "party";

/** Selects one fixed analytics topic; it never supplies query text or scope. */
export function inferAssistantAnalyticsTopic(question: string): AssistantAnalyticsTopic {
  const normalized = question.toLocaleLowerCase();
  if (/\b(revenue|cost|margin|profit|price|financial|valuation|billing)\b/.test(normalized)) return "financial";
  if (/\b(my organization|my party|my orders|my pick|my account|party|organization analytics)\b/.test(normalized)) return "party";
  if (/\b(transaction|movement|activity|receipts|dispatches|received|dispatched)\b/.test(normalized)) return "activity";
  if (/\b(inventory|stock|quantity|qty|qty_(remaining|committed|available)|lot|committed|remaining|available|low stock)\b/.test(normalized)) return "inventory";
  return "overview";
}
