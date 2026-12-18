import "server-only";

import { desc, eq, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { palletContents, parties, wrrDocuments, wrrItems } from "@/lib/db/schema";
import type { ToolResult } from "./operational-tools";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const TOOL = "get_wrr_status" as const;
const MAX_WRRS = 5;
const MAX_LINES = 100;

type WrrFact = {
  wrrNumber: string;
  flow: string;
  status: string;
  vendorPartyName: string | null;
  expectedQty: number;
  committedToStorageQty: number;
  itemCode: string | null;
  customerItemCode: string | null;
  lotNumber: string | null;
  uom: string;
  disposition: string;
};

/** ToolResult-compatible result for the not-yet-registered WRR adapter. */
export type WrrStatusResult = Omit<ToolResult, "tool" | "facts"> & {
  tool: typeof TOOL;
  facts: WrrFact[];
  truncated?: boolean;
};

function canViewReceiving(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) =>
    grant.resource === "receiving" && grant.action === "view" && grant.scopeKind === "global",
  );
}

/**
 * Read-only, bounded WRR projection for internal staff with receiving.view.
 * committedToStorageQty sums immutable pallet manifest quantities; it is not
 * a total of every arrived, damaged, rejected, or unresolved quantity.
 */
export async function getWrrStatus(
  auth: AssistantAuthorization,
  input: { wrrNumber?: string } = {},
): Promise<WrrStatusResult> {
  const asOf = new Date().toISOString();
  const unavailable = (): WrrStatusResult => ({
    tool: TOOL,
    status: "not_available",
    asOf,
    facts: [],
    sourceLabel: "Incoming shipment details",
  });
  if (!canViewReceiving(auth)) return unavailable();

  const exactNumber = input.wrrNumber?.trim();
  if (input.wrrNumber !== undefined && (!exactNumber || exactNumber.length > 50)) return unavailable();

  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes) ||
    !canViewReceiving(freshAuth)) {
    throw new Error("Assistant authorization changed during this request.");
  }

  const result = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    const db = tx.db as AppDb;
    const headers = await db.select({
      id: wrrDocuments.id,
      wrrNumber: wrrDocuments.wrrNumber,
      flow: wrrDocuments.flowType,
      status: wrrDocuments.status,
      vendorPartyName: parties.name,
    })
      .from(wrrDocuments)
      .leftJoin(parties, eq(wrrDocuments.vendorPartyId, parties.id))
      .where(exactNumber ? eq(wrrDocuments.wrrNumber, exactNumber) : undefined)
      .orderBy(desc(wrrDocuments.createdAt))
      .limit(exactNumber ? 1 : MAX_WRRS);

    if (headers.length === 0) return [] as WrrFact[];
    const lines = await db.select({
      wrrItemId: wrrItems.id,
      wrrId: wrrItems.wrrId,
      expectedQty: wrrItems.expectedQty,
      itemCode: wrrItems.itemCode,
      customerItemCode: wrrItems.customerItemCode,
      lotNumber: wrrItems.lotNumber,
      uom: wrrItems.uom,
      disposition: wrrItems.disposition,
    })
      .from(wrrItems)
      .where(inArray(wrrItems.wrrId, headers.map((header) => header.id)))
      .orderBy(wrrItems.createdAt)
      .limit(MAX_LINES + 1);

    const committed = lines.length
      ? await db.select({
          wrrItemId: palletContents.wrrItemId,
          committedToStorageQty: sql<number>`coalesce(sum(${palletContents.quantity}), 0)::int`,
        }).from(palletContents)
          .where(inArray(palletContents.wrrItemId, lines.map((line) => line.wrrItemId)))
          .groupBy(palletContents.wrrItemId)
      : [];
    const committedByLine = new Map(committed.map((row) => [row.wrrItemId, row.committedToStorageQty]));

    return headers.flatMap((header) => lines
      .filter((line) => line.wrrId === header.id)
      .map((line) => ({
        wrrNumber: header.wrrNumber,
        flow: header.flow,
        status: header.status,
        vendorPartyName: header.vendorPartyName,
        expectedQty: line.expectedQty,
        committedToStorageQty: committedByLine.get(line.wrrItemId) ?? 0,
        itemCode: line.itemCode,
        customerItemCode: line.customerItemCode,
        lotNumber: line.lotNumber,
        uom: line.uom,
        disposition: line.disposition,
      })));
  });

  if (result.kind !== "ok") return unavailable();
  return {
    tool: TOOL,
    status: result.value.length ? "grounded" : "no_match",
    asOf,
    facts: result.value.slice(0, MAX_LINES),
    sourceLabel: "Incoming shipment details",
    truncated: result.value.length > MAX_LINES,
  };
}
