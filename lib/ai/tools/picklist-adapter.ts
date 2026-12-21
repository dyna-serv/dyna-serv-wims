import "server-only";

import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { pickListItems, pickLists } from "@/lib/db/schema/pick_lists";
import type { ToolResult } from "./operational-tools";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const TOOL = "get_pick_list_status" as const;
const MAX_LISTS = 5;
const MAX_LINES_PER_LIST = 20;

export type PickListFact = {
  pickListNumber: string;
  status: string;
  flow: string;
  createdAt: string;
  itemCode: string;
  customerItemCode: string | null;
  lotNumber: string;
  qty: number;
};

export type PickListStatusResult = Omit<ToolResult, "tool" | "facts"> & {
  tool: typeof TOOL;
  facts: PickListFact[];
  truncated?: boolean;
};

function canReadPickLists(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) =>
    grant.resource === "pick_list" && grant.action === "read" && grant.scopeKind === "global",
  );
}

/** Read-only, bounded pick-list projection. User-bound RLS remains authoritative. */
export async function getPickListStatus(
  auth: AssistantAuthorization,
  input: { pickListNumber?: string } = {},
): Promise<PickListStatusResult> {
  const asOf = new Date().toISOString();
  const unavailable = (): PickListStatusResult => ({
    tool: TOOL,
    status: "not_available",
    asOf,
    facts: [],
    sourceLabel: "Pick Lists",
  });
  if (!canReadPickLists(auth)) return unavailable();

  const pickListNumber = input.pickListNumber?.trim();
  if (input.pickListNumber !== undefined && (!pickListNumber || pickListNumber.length > 50)) return unavailable();
  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes) ||
    !canReadPickLists(freshAuth)) {
    throw new Error("Assistant authorization changed during this request.");
  }

  const queryResult = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    const db = tx.db as AppDb;
    const headers = await db.select({
      id: pickLists.id,
      pickListNumber: pickLists.pickListNumber,
      status: pickLists.status,
      flow: pickLists.flowType,
      createdAt: pickLists.createdAt,
    }).from(pickLists)
      .where(pickListNumber ? eq(pickLists.pickListNumber, pickListNumber) : undefined)
      .orderBy(desc(pickLists.createdAt))
      .limit(pickListNumber ? 1 : MAX_LISTS);
    if (!headers.length) return [] as PickListFact[];

    const lines = await db.select({
      pickListId: pickListItems.pickListId,
      itemCode: pickListItems.itemCode,
      customerItemCode: pickListItems.customerItemCode,
      lotNumber: pickListItems.lotNumber,
      qty: pickListItems.qty,
    }).from(pickListItems)
      .where(and(inArray(pickListItems.pickListId, headers.map((header) => header.id)), isNull(pickListItems.supersededAt)))
      .orderBy(pickListItems.createdAt)
      .limit(MAX_LISTS * MAX_LINES_PER_LIST + 1);
    return headers.flatMap((header) => lines
      .filter((line) => line.pickListId === header.id)
      .map((line) => ({
        pickListNumber: header.pickListNumber,
        status: header.status,
        flow: header.flow,
        createdAt: header.createdAt.toISOString(),
        itemCode: line.itemCode,
        customerItemCode: line.customerItemCode,
        lotNumber: line.lotNumber,
        qty: line.qty,
      })));
  });
  if (queryResult.kind !== "ok") return unavailable();
  return {
    tool: TOOL,
    status: queryResult.value.length ? "grounded" : "no_match",
    asOf,
    facts: queryResult.value.slice(0, MAX_LISTS * MAX_LINES_PER_LIST),
    sourceLabel: "Pick Lists",
    truncated: queryResult.value.length > MAX_LISTS * MAX_LINES_PER_LIST,
  };
}
