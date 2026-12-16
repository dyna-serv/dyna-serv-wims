import "server-only";

import { createPageResolver } from "@/lib/auth/page-resolver";
import type { AuthorizationContext } from "@/lib/rbac/session";

export type AssistantTool =
  | "get_stock_levels"
  | "get_lot_detail"
  | "get_item_info"
  | "get_party_info"
  | "get_recent_transactions"
  | "get_low_stock_items"
  | "get_pending_items"
  | "get_analytics_summary";

export type AssistantPersona = "floor" | "supervisor" | "administrator" | "party";

export type AssistantAuthorization = {
  context: AuthorizationContext;
  persona: AssistantPersona;
  allowedTools: AssistantTool[];
};

const TOOL_GRANTS: Record<AssistantTool, readonly { resource: string; action: string; scope: "global" | "assigned_party" }[]> = {
  get_stock_levels: [{ resource: "inventory", action: "read", scope: "global" }, { resource: "lots", action: "read", scope: "assigned_party" }],
  get_lot_detail: [{ resource: "inventory", action: "read", scope: "global" }, { resource: "lots", action: "read", scope: "assigned_party" }],
  get_item_info: [{ resource: "items", action: "read", scope: "global" }, { resource: "items", action: "read", scope: "assigned_party" }],
  get_party_info: [
    { resource: "parties", action: "read", scope: "global" },
    { resource: "wrr_documents", action: "read", scope: "assigned_party" },
    { resource: "pick_list", action: "read", scope: "assigned_party" },
  ],
  get_recent_transactions: [{ resource: "inventory", action: "read", scope: "global" }],
  get_low_stock_items: [{ resource: "reporting", action: "read", scope: "global" }, { resource: "inventory", action: "read", scope: "global" }],
  get_pending_items: [
    { resource: "receiving", action: "view", scope: "global" },
    { resource: "pick_list", action: "read", scope: "global" },
    { resource: "inspection", action: "perform", scope: "global" },
    { resource: "inspection", action: "resolve", scope: "global" },
  ],
  get_analytics_summary: [{ resource: "reporting", action: "read", scope: "global" }, { resource: "reporting", action: "party_read", scope: "assigned_party" }],
};

function personaFor(context: AuthorizationContext): AssistantPersona {
  // Persona only affects presentation. It never grants or removes a capability.
  if (context.activeRoleKeys.includes("party_user")) return "party";
  if (context.activeRoleKeys.includes("warehouse_staff")) return "floor";
  if (context.activeRoleKeys.includes("supervisor")) return "supervisor";
  return "administrator";
}

function hasToolGrant(context: AuthorizationContext, tool: AssistantTool): boolean {
  const grants = TOOL_GRANTS[tool];
  return grants.some((required) => context.grants.some((grant) =>
    grant.resource === required.resource && grant.action === required.action && grant.scopeKind === required.scope,
  ));
}

/** Resolve identity, active grants, and party scopes from the current SSR session on every request. */
export async function resolveAssistantAuthorization(): Promise<AssistantAuthorization | null> {
  const resolver = await createPageResolver();
  const resolution = await resolver.getContext();
  if (resolution.kind !== "authorized") return null;
  return buildAssistantAuthorization(resolution.context);
}

/** Pure authorization projection used by the server request resolver and policy tests. */
export function buildAssistantAuthorization(context: AuthorizationContext): AssistantAuthorization {
  const allowedTools = (Object.keys(TOOL_GRANTS) as AssistantTool[]).filter((tool) => hasToolGrant(context, tool));
  // The current RLS contract grants party users direct lot visibility only for
  // VMI-owned stock. Do not offer lot tools to a Trading-only party session.
  const hasVmiPartyScope = context.partyScopes.some((scope) => scope.flowType === null || scope.flowType === "vmi");
  const visibleTools = !context.grants.some((grant) => grant.resource === "inventory" && grant.action === "read" && grant.scopeKind === "global")
    ? allowedTools.filter((tool) => !["get_stock_levels", "get_lot_detail"].includes(tool) || hasVmiPartyScope)
    : allowedTools;
  return {
    context,
    persona: personaFor(context),
    allowedTools: visibleTools,
  };
}

export const ASSISTANT_PAGE_CONTEXTS = [
  "dashboard", "reports", "receiving", "inventory", "outgoing", "pick_lists",
  "transfers", "inspection", "approvals", "enrollment", "billing_pricing",
  "documents", "portal", "settings", "profile", "other",
] as const;
export type AssistantPageContext = (typeof ASSISTANT_PAGE_CONTEXTS)[number];

export function isAssistantPageContext(value: unknown): value is AssistantPageContext {
  return typeof value === "string" && ASSISTANT_PAGE_CONTEXTS.includes(value as AssistantPageContext);
}

export function assistantPageContextFromPath(pathname: string): AssistantPageContext {
  if (pathname === "/") return "dashboard";
  if (pathname.startsWith("/reports")) return "reports";
  if (pathname.startsWith("/receiving")) return "receiving";
  if (pathname.startsWith("/inventory")) return "inventory";
  if (pathname.startsWith("/outgoing")) return "outgoing";
  if (pathname.startsWith("/pick-lists")) return "pick_lists";
  if (pathname.startsWith("/transfers")) return "transfers";
  if (pathname.startsWith("/inspection")) return "inspection";
  if (pathname.startsWith("/approvals")) return "approvals";
  if (pathname.startsWith("/enrollment") || pathname.startsWith("/master-data")) return "enrollment";
  if (pathname.startsWith("/billing-pricing")) return "billing_pricing";
  if (pathname.startsWith("/documents")) return "documents";
  if (pathname.startsWith("/portal")) return "portal";
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname.startsWith("/profile")) return "profile";
  return "other";
}
