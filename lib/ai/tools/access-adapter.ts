import "server-only";

import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import type { AssistantFact, ToolResult } from "./operational-tools";

const TOOL = "get_my_access" as const;
const MAX_GRANTS = 60;

export type MyAccessResult = Omit<ToolResult, "tool" | "facts"> & {
  tool: typeof TOOL;
  facts: AssistantFact[];
  truncated?: boolean;
};

/**
 * Explain only the signed-in internal caller's current effective role/grant
 * union. No user ID, other-user role, or party identifier is returned.
 */
export async function getMyAccess(auth: AssistantAuthorization): Promise<MyAccessResult> {
  const asOf = new Date().toISOString();
  const fresh = await resolveAssistantAuthorization();
  if (!fresh || fresh.context.userId !== auth.context.userId ||
    JSON.stringify(fresh.context.activeRoleKeys) !== JSON.stringify(auth.context.activeRoleKeys) ||
    JSON.stringify(fresh.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(fresh.context.partyScopes) !== JSON.stringify(auth.context.partyScopes)) {
    throw new Error("Assistant authorization changed during this request.");
  }

  const roles = [...fresh.context.activeRoleKeys].sort();
  const grants = [...fresh.context.grants]
    .map((grant) => `${grant.resource}.${grant.action} (${grant.scopeKind})`)
    .sort();
  const visibleGrants = grants.slice(0, MAX_GRANTS);
  const facts: AssistantFact[] = [
    { currentActiveRoles: roles.join(", ") || "none" },
    { permissionModel: "The listed capabilities are the additive union of your current active roles." },
    ...visibleGrants.map((capability) => ({ effectiveCapability: capability })),
  ];
  return {
    tool: TOOL,
    status: "grounded",
    asOf,
    facts,
    sourceLabel: "Your current WIMS permissions",
    truncated: grants.length > MAX_GRANTS,
  };
}
