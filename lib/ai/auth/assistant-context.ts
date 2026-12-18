import "server-only";

import { createPageResolver } from "@/lib/auth/page-resolver";
import type { AuthorizationContext } from "@/lib/rbac/session";
export { ASSISTANT_PAGE_CONTEXTS, assistantPageContextFromPath, isAssistantPageContext } from "./assistant-page-context";
export type { AssistantPageContext } from "./assistant-page-context";

export type AssistantTool =
  | "get_stock_levels"
  | "get_lot_detail"
  | "get_item_info"
  | "get_party_info"
  | "get_recent_transactions"
  | "get_low_stock_items"
  | "get_pending_items"
  | "get_wrr_status"
  | "get_transfer_status"
  | "get_pick_list_status"
  | "get_inspection_status"
  | "get_document_status"
  | "get_location_status"
  | "get_my_access"
  | "get_approval_status"
  | "get_analytics_summary"
  | "get_vmi_billing_facts"
  | "get_trading_price_facts"
  | "get_migration_status"
  | "get_system_health";

export type AssistantPersona = "floor" | "supervisor" | "administrator";

export type AssistantAuthorization = {
  context: AuthorizationContext;
  persona: AssistantPersona;
  allowedTools: AssistantTool[];
};

export class AssistantAudienceForbiddenError extends Error {
  constructor() {
    super("The assistant is available to internal WIMS users only.");
    this.name = "AssistantAudienceForbiddenError";
  }
}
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
  get_wrr_status: [{ resource: "receiving", action: "view", scope: "global" }],
  get_transfer_status: [{ resource: "transfer", action: "view", scope: "global" }],
  get_pick_list_status: [{ resource: "pick_list", action: "read", scope: "global" }],
  get_inspection_status: [
    { resource: "transfer", action: "view", scope: "global" },
    { resource: "inspection", action: "perform", scope: "global" },
  ],
  get_document_status: [{ resource: "documents", action: "read", scope: "global" }],
  get_location_status: [{ resource: "locations", action: "read", scope: "global" }],
  // Internal users may inspect only their own effective grants from the
  // current server context; this does not reveal another user's assignments.
  get_my_access: [],
  get_approval_status: [
    { resource: "fifo_override", action: "request", scope: "global" },
    { resource: "fifo_override", action: "approve", scope: "global" },
  ],
  get_analytics_summary: [{ resource: "reporting", action: "read", scope: "global" }, { resource: "reporting", action: "party_read", scope: "assigned_party" }],
  get_vmi_billing_facts: [{ resource: "reporting", action: "financial_read", scope: "global" }],
  get_trading_price_facts: [
    { resource: "reporting", action: "financial_read", scope: "global" },
    { resource: "trading_policies", action: "read", scope: "global" },
  ],
  get_migration_status: [
    { resource: "parties", action: "manage", scope: "global" },
    { resource: "items", action: "manage", scope: "global" },
    { resource: "locations", action: "manage", scope: "global" },
  ],
  get_system_health: [{ resource: "diagnostics", action: "read", scope: "global" }],
};

function personaFor(context: AuthorizationContext): AssistantPersona {
  // Persona only affects presentation. It never grants or removes a capability.
  if (context.activeRoleKeys.includes("warehouse_staff")) return "floor";
  if (context.activeRoleKeys.includes("supervisor")) return "supervisor";
  return "administrator";
}

function hasToolGrant(context: AuthorizationContext, tool: AssistantTool): boolean {
  if (tool === "get_my_access") return true;
  if (tool === "get_trading_price_facts") {
    return ["reporting.financial_read", "trading_policies.read"].every((capability) => {
      const [resource, action] = capability.split(".");
      return context.grants.some((grant) => grant.resource === resource && grant.action === action && grant.scopeKind === "global");
    });
  }
  if (tool === "get_migration_status") {
    return context.activeRoleKeys.includes("administrator") &&
      ["parties.manage", "items.manage", "locations.manage"].every((capability) => {
        const [resource, action] = capability.split(".");
        return context.grants.some((grant) => grant.resource === resource && grant.action === action && grant.scopeKind === "global");
      });
  }
  if (tool === "get_system_health") {
    return context.grants.some((grant) => grant.resource === "diagnostics" && grant.action === "read" && grant.scopeKind === "global");
  }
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
  // The assistant is internal-only. Check the audience before deriving any
  // tools so party-only and mixed-role sessions cannot acquire a tool list.
  if (context.activeRoleKeys.includes("party_user")) throw new AssistantAudienceForbiddenError();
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
