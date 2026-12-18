import "server-only";

import { and, desc, eq, gte, ilike, inArray, lt, sql } from "drizzle-orm";
import { alias, integer, pgView, uuid } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { resolveAssistantAuthorization, type AssistantAuthorization, type AssistantTool } from "@/lib/ai/auth/assistant-context";
import { getMyAccess } from "@/lib/ai/tools/access-adapter";
import { getApprovalStatus } from "@/lib/ai/tools/approval-adapter";
import { getDocumentStatus } from "@/lib/ai/tools/documents-adapter";
import { getInspectionStatus } from "@/lib/ai/tools/inspection-adapter";
import { getLocationStatus } from "@/lib/ai/tools/location-adapter";
import { getPickListStatus } from "@/lib/ai/tools/picklist-adapter";
import { getTransferStatus } from "@/lib/ai/tools/transfer-adapter";
import { getWrrStatus } from "@/lib/ai/tools/wrr-adapter";
import { getTradingPriceFacts, getVmiBillingFacts } from "@/lib/ai/tools/financial-adapters";
import { getSystemHealth } from "@/lib/ai/tools/system-health-adapter";
import { classifyFeatureAssistantIntents } from "@/lib/ai/tools/assistant-intents";
import { items, lots, lotLocationBalances, locations, parties, partyRoles, inventoryTransactions, wrrDocuments, wrrInspectionLogs, pickLists, migrationBatches, migrationSourceRows, migrationExceptions } from "@/lib/db/schema";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const lotInventoryTotals = pgView("lot_inventory_totals", {
  lotId: uuid("lot_id"),
  qtyReceived: integer("qty_received"),
  qtyRemaining: integer("qty_remaining"),
  qtyCommitted: integer("qty_committed"),
  qtyAvailable: integer("qty_available"),
}).existing();
const fromLocationTable = alias(locations, "from_location");
const toLocationTable = alias(locations, "to_location");

export type AssistantFact = Record<string, string | number | null>;
export type ToolResult = {
  tool: AssistantTool;
  status: "grounded" | "no_match" | "not_available";
  asOf: string;
  facts: AssistantFact[];
  sourceLabel: string;
  truncated?: boolean;
};

function hasGrant(auth: AssistantAuthorization, resource: string, action: string, scopeKind: "global" | "assigned_party" = "global") {
  return auth.context.grants.some((grant) => grant.resource === resource && grant.action === action && grant.scopeKind === scopeKind);
}

function partyIdsForFlow(auth: AssistantAuthorization, flowType?: "vmi" | "trading" | "supplies") {
  return auth.context.partyScopes
    .filter((scope) => flowType === undefined || scope.flowType === null || scope.flowType === flowType)
    .map((scope) => scope.partyId);
}

function isPartyDataOnly(auth: AssistantAuthorization): boolean {
  return !hasGrant(auth, "inventory", "read") && auth.context.partyScopes.length > 0;
}

function allowedForTool(auth: AssistantAuthorization, tool: AssistantTool): boolean {
  switch (tool) {
    case "get_stock_levels":
    case "get_lot_detail":
      return hasGrant(auth, "inventory", "read") || (hasGrant(auth, "lots", "read", "assigned_party") && hasGrant(auth, "lot_location_balances", "read", "assigned_party"));
    case "get_item_info":
      return hasGrant(auth, "items", "read") || hasGrant(auth, "pick_list", "read", "assigned_party") || hasGrant(auth, "wrr_documents", "read", "assigned_party");
    case "get_party_info":
      return hasGrant(auth, "parties", "read") || auth.context.partyScopes.length > 0;
    case "get_recent_transactions":
      return hasGrant(auth, "inventory", "read");
    case "get_low_stock_items":
      return hasGrant(auth, "reporting", "read") || hasGrant(auth, "inventory", "read");
    case "get_pending_items":
      return ["receiving.view", "pick_list.read", "inspection.perform", "inspection.resolve"].some((cap) => {
        const [resource, action] = cap.split(".");
        return hasGrant(auth, resource, action);
      }) || hasGrant(auth, "pick_list", "read", "assigned_party") || hasGrant(auth, "wrr_documents", "read", "assigned_party");
    case "get_wrr_status":
      return hasGrant(auth, "receiving", "view");
    case "get_transfer_status":
      return hasGrant(auth, "transfer", "view");
    case "get_pick_list_status":
      return hasGrant(auth, "pick_list", "read");
    case "get_inspection_status":
      return hasGrant(auth, "transfer", "view") || hasGrant(auth, "inspection", "perform");
    case "get_document_status":
      return hasGrant(auth, "documents", "read");
    case "get_location_status":
      return hasGrant(auth, "locations", "read");
    case "get_my_access":
      return true;
    case "get_approval_status":
      return hasGrant(auth, "fifo_override", "request") || hasGrant(auth, "fifo_override", "approve");
    case "get_analytics_summary":
      return hasGrant(auth, "reporting", "read");
    case "get_vmi_billing_facts":
      return hasGrant(auth, "reporting", "financial_read");
    case "get_trading_price_facts":
      return hasGrant(auth, "reporting", "financial_read") && hasGrant(auth, "trading_policies", "read");
    case "get_migration_status":
      return auth.context.activeRoleKeys.includes("administrator") &&
        hasGrant(auth, "parties", "manage") && hasGrant(auth, "items", "manage") && hasGrant(auth, "locations", "manage");
    case "get_system_health":
      return hasGrant(auth, "diagnostics", "read");
  }
}

async function runRls<T>(auth: AssistantAuthorization, query: (db: AppDb) => Promise<T>): Promise<T> {
  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes)) {
    throw new Error("Assistant authorization changed during this request.");
  }
  const result = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId) throw new Error("Assistant session changed.");
    if (!tx.db) throw new Error("RLS database client unavailable.");
    return query(tx.db as AppDb);
  });
  if (result.kind !== "ok") throw new Error("Assistant session unavailable.");
  return result.value;
}

function result(tool: AssistantTool, rows: AssistantFact[], sourceLabel: string): ToolResult {
  return { tool, status: rows.length ? "grounded" : "no_match", asOf: new Date().toISOString(), facts: rows, sourceLabel };
}

const normalizeCode = (value?: string) => value?.trim().slice(0, 100);
const validFlow = (flow?: string): flow is "vmi" | "trading" | "supplies" => flow === "vmi" || flow === "trading" || flow === "supplies";

export async function getStockLevels(auth: AssistantAuthorization, input: { itemCode?: string; partyCode?: string; flowType?: string; locationCode?: string } = {}): Promise<ToolResult> {
  const tool: AssistantTool = "get_stock_levels";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool)) return result(tool, [], "Inventory");
  const itemCode = normalizeCode(input.itemCode);
  const partyCode = normalizeCode(input.partyCode);
  const flow = validFlow(input.flowType) ? input.flowType : undefined;
  const partyScoped = isPartyDataOnly(auth);
  const scopedPartyIds = partyScoped ? partyIdsForFlow(auth, flow) : [];
  if (partyScoped && scopedPartyIds.length === 0) return result(tool, [], "Inventory");
  const rows = await runRls(auth, (db) => db
    .select({
      itemCode: items.code,
      itemName: items.name,
      partyName: parties.name,
      flowType: lots.flowType,
      qtyRemaining: sql<number>`sum(${lotInventoryTotals.qtyRemaining})::int`,
      qtyCommitted: sql<number>`sum(${lotInventoryTotals.qtyCommitted})::int`,
      qtyAvailable: sql<number>`sum(${lotInventoryTotals.qtyAvailable})::int`,
      lotCount: sql<number>`count(distinct ${lots.id})::int`,
    })
    .from(lotInventoryTotals)
    .innerJoin(lots, eq(lotInventoryTotals.lotId, lots.id))
    .innerJoin(items, eq(lots.itemId, items.id))
    .leftJoin(parties, eq(lots.ownerPartyId, parties.id))
    .where(and(
      itemCode ? ilike(items.code, itemCode) : undefined,
      partyCode ? ilike(parties.code, partyCode) : undefined,
      flow ? eq(lots.flowType, flow) : undefined,
      scopedPartyIds.length ? inArray(lots.ownerPartyId, scopedPartyIds) : undefined,
      input.locationCode ? sql`exists (select 1 from public.lot_location_balances lb join public.locations loc on loc.id = lb.location_id where lb.lot_id = ${lots.id} and (loc.label ilike ${`%${input.locationCode.trim().slice(0, 100)}%`} or loc.zone ilike ${`%${input.locationCode.trim().slice(0, 100)}%`}))` : undefined,
    ))
    .groupBy(items.code, items.name, parties.name, lots.flowType)
    .limit(20));
  return result(tool, rows.map((row) => ({ itemCode: row.itemCode, itemName: row.itemName, partyName: row.partyName, flowType: row.flowType, qty_remaining: Number(row.qtyRemaining), qty_committed: Number(row.qtyCommitted), qty_available: Number(row.qtyAvailable), lotCount: Number(row.lotCount) })), "Master Inventory");
}

export async function getLotDetail(auth: AssistantAuthorization, lotNumber: string): Promise<ToolResult> {
  const tool: AssistantTool = "get_lot_detail";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool)) return result(tool, [], "Master Inventory");
  const safeLotNumber = lotNumber.trim().slice(0, 100);
  const scopedPartyIds = isPartyDataOnly(auth) ? partyIdsForFlow(auth, "vmi") : [];
  const rows = await runRls(auth, (db) => db.select({
    lotNumber: lots.lotNumber, itemCode: items.code, status: lots.status, expiryDate: lots.expiryDate,
    flowType: lots.flowType, location: locations.label,
    qtyRemaining: lotLocationBalances.qtyRemaining, qtyCommitted: lotLocationBalances.qtyCommitted,
    totalQtyRemaining: lotInventoryTotals.qtyRemaining,
    totalQtyCommitted: lotInventoryTotals.qtyCommitted,
    totalQtyAvailable: lotInventoryTotals.qtyAvailable,
    ownerPartyId: lots.ownerPartyId,
  }).from(lots)
    .innerJoin(lotInventoryTotals, eq(lotInventoryTotals.lotId, lots.id))
    .innerJoin(items, eq(lots.itemId, items.id))
    .innerJoin(lotLocationBalances, eq(lotLocationBalances.lotId, lots.id))
    .innerJoin(locations, eq(lotLocationBalances.locationId, locations.id))
    .where(and(eq(lots.lotNumber, safeLotNumber), scopedPartyIds.length ? inArray(lots.ownerPartyId, scopedPartyIds) : undefined))
    .limit(25));
  const facts: AssistantFact[] = rows.length ? [
    {
      lotNumber: rows[0].lotNumber,
      itemCode: rows[0].itemCode,
      status: rows[0].status,
      expiryDate: rows[0].expiryDate,
      flowType: rows[0].flowType,
      qty_remaining: rows[0].totalQtyRemaining,
      qty_committed: rows[0].totalQtyCommitted,
      qty_available: rows[0].totalQtyAvailable,
    },
    ...rows.map((row) => ({ location: row.location, qty_remaining: row.qtyRemaining, qty_committed: row.qtyCommitted })),
  ] : [];
  return result(tool, facts, "Master Inventory");
}

export async function getItemInfo(auth: AssistantAuthorization, itemCode: string): Promise<ToolResult> {
  const tool: AssistantTool = "get_item_info";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool)) return result(tool, [], "Item Enrollment");
  const code = normalizeCode(itemCode) ?? "";
  const partyScoped = !hasGrant(auth, "items", "read") && (hasGrant(auth, "pick_list", "read", "assigned_party") || hasGrant(auth, "wrr_documents", "read", "assigned_party"));
  const rows = partyScoped
    ? await runRls(auth, async (db) => {
        const raw = await db.execute(sql`select code, name, barcode, uom, volume_cbm, is_perishable from public.party_visible_items where code = ${code} limit 1`);
        return (raw as unknown as { rows: Array<{ code: string; name: string; barcode: string; uom: string; volume_cbm: string; is_perishable: boolean }> }).rows ?? [];
      })
    : await runRls(auth, (db) => db.select({ code: items.code, name: items.name, barcode: items.barcode, uom: items.uom, volumeCbm: items.volumeCbm, isPerishable: items.isPerishable, minReorderLevel: items.minReorderLevel })
      .from(items).where(eq(items.code, code)).limit(1));
  return result(tool, rows.map((row) => ({
    code: row.code,
    name: row.name,
    barcode: row.barcode,
    uom: row.uom,
    volumeCbm: Number("volumeCbm" in row ? row.volumeCbm : row.volume_cbm),
    isPerishable: ("isPerishable" in row ? row.isPerishable : row.is_perishable) ? "yes" : "no",
    ...(!partyScoped && "minReorderLevel" in row ? { minReorderLevel: row.minReorderLevel } : {}),
  })), "Item Enrollment");
}

export async function getPartyInfo(auth: AssistantAuthorization, partyCode?: string): Promise<ToolResult> {
  const tool: AssistantTool = "get_party_info";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool)) return result(tool, [], "Organizations");
  const ownPartyIds = !hasGrant(auth, "parties", "read") ? auth.context.partyScopes.map((scope) => scope.partyId) : [];
  const code = normalizeCode(partyCode);
  const rows = await runRls(auth, (db) => db.select({ id: parties.id, code: parties.code, name: parties.name, role: partyRoles.role })
    .from(parties).leftJoin(partyRoles, eq(partyRoles.partyId, parties.id))
    .where(and(code ? ilike(parties.code, code) : undefined, ownPartyIds.length ? inArray(parties.id, ownPartyIds) : undefined))
    .limit(20));
  return result(tool, rows.map(({ id: _id, ...row }) => row), "Organizations");
}

export async function getRecentTransactions(auth: AssistantAuthorization, input: { itemCode?: string; partyCode?: string; days?: number; limit?: number } = {}): Promise<ToolResult> {
  const tool: AssistantTool = "get_recent_transactions";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool)) return result(tool, [], "Inventory activity");
  const days = Math.max(1, Math.min(90, Math.floor(input.days ?? 30)));
  const maxRows = Math.max(1, Math.min(20, Math.floor(input.limit ?? 10)));
  const rows = await runRls(auth, (db) => db.select({
    itemCode: items.code, movementType: inventoryTransactions.movementType, qty: inventoryTransactions.qty,
    flowType: inventoryTransactions.flowType, occurredAt: inventoryTransactions.createdAt,
    fromLocation: fromLocationTable.label, toLocation: toLocationTable.label,
    partyName: parties.name,
  }).from(inventoryTransactions)
    .innerJoin(items, eq(inventoryTransactions.itemId, items.id))
    .innerJoin(lots, eq(inventoryTransactions.lotId, lots.id))
    .leftJoin(parties, eq(lots.ownerPartyId, parties.id))
    .leftJoin(fromLocationTable, eq(inventoryTransactions.fromLocationId, fromLocationTable.id))
    .leftJoin(toLocationTable, eq(inventoryTransactions.toLocationId, toLocationTable.id))
    .where(and(
      input.itemCode ? ilike(items.code, normalizeCode(input.itemCode)!) : undefined,
      input.partyCode ? ilike(parties.code, normalizeCode(input.partyCode)!) : undefined,
      gte(inventoryTransactions.createdAt, new Date(Date.now() - days * 86_400_000)),
    ))
    .orderBy(desc(inventoryTransactions.createdAt)).limit(maxRows));
  return result(tool, rows.map((row) => ({ itemCode: row.itemCode, movementType: row.movementType, quantity: row.qty, flowType: row.flowType, occurredAt: row.occurredAt.toISOString(), fromLocation: row.fromLocation, toLocation: row.toLocation, partyName: row.partyName })), "Inventory activity");
}

export async function getLowStockItems(auth: AssistantAuthorization, flowType?: string): Promise<ToolResult> {
  const tool: AssistantTool = "get_low_stock_items";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool) || isPartyDataOnly(auth)) return result(tool, [], "Low stock report");
  const flow = validFlow(flowType) ? flowType : undefined;
  const rows = await runRls(auth, (db) => db.select({
    itemCode: items.code, itemName: items.name, flowType: lots.flowType,
    qtyAvailable: sql<number>`sum(${lotInventoryTotals.qtyAvailable})::int`,
    minReorderLevel: items.minReorderLevel,
  }).from(lotInventoryTotals)
    .innerJoin(lots, eq(lotInventoryTotals.lotId, lots.id))
    .innerJoin(items, eq(lots.itemId, items.id))
    .where(and(flow ? eq(lots.flowType, flow) : undefined))
    .groupBy(items.code, items.name, lots.flowType, items.minReorderLevel)
    .having(lt(sql`sum(${lotInventoryTotals.qtyAvailable})`, items.minReorderLevel))
    .limit(30));
  return result(tool, rows.map((row) => ({ itemCode: row.itemCode, itemName: row.itemName, flowType: row.flowType, qty_available: Number(row.qtyAvailable), minReorderLevel: row.minReorderLevel })), "Low stock report");
}

export async function getPendingItems(auth: AssistantAuthorization, type?: "wrr" | "pick_list" | "inspection"): Promise<ToolResult> {
  const tool: AssistantTool = "get_pending_items";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool)) return result(tool, [], "Work queues");
  const facts: AssistantFact[] = [];
  const include = (wanted: "wrr" | "pick_list" | "inspection") => !type || type === wanted;
  if (include("wrr") && (hasGrant(auth, "receiving", "view") || hasGrant(auth, "wrr_documents", "read", "assigned_party"))) {
    const rows = await runRls(auth, (db) => db.select({ number: wrrDocuments.wrrNumber, status: wrrDocuments.status, createdAt: wrrDocuments.createdAt, flowType: wrrDocuments.flowType })
      .from(wrrDocuments).where(inArray(wrrDocuments.status, ["staged_pending_arrival", "receiving_in_progress"])).orderBy(desc(wrrDocuments.createdAt)).limit(20));
    facts.push(...rows.map((row) => ({ type: "wrr", reference: row.number, status: row.status, flowType: row.flowType, createdAt: row.createdAt.toISOString() })));
  }
  if (include("pick_list") && (hasGrant(auth, "pick_list", "read") || hasGrant(auth, "pick_list", "read", "assigned_party"))) {
    const rows = await runRls(auth, (db) => db.select({ number: pickLists.pickListNumber, status: pickLists.status, createdAt: pickLists.createdAt, flowType: pickLists.flowType })
      .from(pickLists).where(eq(pickLists.status, "allocated")).orderBy(desc(pickLists.createdAt)).limit(20));
    facts.push(...rows.map((row) => ({ type: "pick_list", reference: row.number, status: row.status, flowType: row.flowType, createdAt: row.createdAt.toISOString() })));
  }
  if (include("inspection") && (hasGrant(auth, "inspection", "perform") || hasGrant(auth, "inspection", "resolve"))) {
    const rows = await runRls(auth, (db) => db.select({ itemCode: items.code, status: wrrInspectionLogs.conformanceStatus, createdAt: wrrInspectionLogs.createdAt })
      .from(wrrInspectionLogs).innerJoin(items, eq(wrrInspectionLogs.itemId, items.id))
      .where(eq(wrrInspectionLogs.conformanceStatus, "pending")).orderBy(desc(wrrInspectionLogs.createdAt)).limit(20));
    facts.push(...rows.map((row) => ({ type: "inspection", itemCode: row.itemCode, status: row.status, createdAt: row.createdAt.toISOString() })));
  }
  return result(tool, facts.slice(0, 30), "Work queues");
}

export async function getMigrationStatus(auth: AssistantAuthorization): Promise<ToolResult> {
  const tool: AssistantTool = "get_migration_status";
  if (!auth.allowedTools.includes(tool) || !allowedForTool(auth, tool)) return result(tool, [], "UBoT migration batches");
  const facts = await runRls(auth, async (db) => {
    const batches = await db.select({ id: migrationBatches.id, status: migrationBatches.status, flowType: migrationBatches.flowType, openingDate: migrationBatches.openingDate })
      .from(migrationBatches).orderBy(desc(migrationBatches.createdAt)).limit(10);
    if (!batches.length) return [];
    const batchIds = batches.map((batch) => batch.id);
    const [rowCounts, exceptionCounts] = await Promise.all([
      db.select({ batchId: migrationSourceRows.batchId, count: sql<number>`count(*)::int` }).from(migrationSourceRows)
        .where(inArray(migrationSourceRows.batchId, batchIds)).groupBy(migrationSourceRows.batchId),
      db.select({ batchId: migrationExceptions.batchId, severity: migrationExceptions.severity, resolutionStatus: migrationExceptions.resolutionStatus, count: sql<number>`count(*)::int` })
        .from(migrationExceptions).where(inArray(migrationExceptions.batchId, batchIds))
        .groupBy(migrationExceptions.batchId, migrationExceptions.severity, migrationExceptions.resolutionStatus),
    ]);
    const rowsByBatch = new Map(rowCounts.map((row) => [row.batchId, Number(row.count)]));
    const exceptionsByBatch = new Map<string, { blocking: number; warning: number; open: number }>();
    for (const row of exceptionCounts) {
      const counts = exceptionsByBatch.get(row.batchId) ?? { blocking: 0, warning: 0, open: 0 };
      const count = Number(row.count);
      if (row.severity === "blocking") counts.blocking += count;
      if (row.severity === "warning") counts.warning += count;
      if (row.resolutionStatus === "open") counts.open += count;
      exceptionsByBatch.set(row.batchId, counts);
    }
    return batches.map((batch) => {
      const exceptions = exceptionsByBatch.get(batch.id) ?? { blocking: 0, warning: 0, open: 0 };
      return { status: batch.status, flowType: batch.flowType, openingDate: batch.openingDate,
        sourceRowCount: rowsByBatch.get(batch.id) ?? 0, blockingExceptionCount: exceptions.blocking,
        warningExceptionCount: exceptions.warning, openExceptionCount: exceptions.open };
    });
  });
  return result(tool, facts, "UBoT migration batches");
}

export async function selectOperationalTools(question: string, auth: AssistantAuthorization): Promise<ToolResult[]> {
  const q = question.toLowerCase();
  const code = question.match(/\b(?:item|code|part(?:\s*number)?)\s*[:#-]?\s*([a-z0-9][a-z0-9._/-]{1,49})\b/i)?.[1];
  const lot = question.match(/\blot\s*[:#-]?\s*([a-z0-9][a-z0-9._/-]{1,49})\b/i)?.[1];
  const party = question.match(/\b(?:party|organization|organisation|customer)\s*[:#-]?\s*([a-z0-9][a-z0-9._/-]{1,49})\b/i)?.[1];
  const results: ToolResult[] = [];
  for (const intent of classifyFeatureAssistantIntents(question, auth.allowedTools)) {
    switch (intent.tool) {
      case "get_my_access": results.push(await getMyAccess(auth)); break;
      case "get_wrr_status": results.push(await getWrrStatus(auth, { wrrNumber: intent.wrrNumber })); break;
      case "get_pick_list_status": results.push(await getPickListStatus(auth, { pickListNumber: intent.pickListNumber })); break;
      case "get_approval_status": results.push(await getApprovalStatus(auth)); break;
      case "get_transfer_status": results.push(await getTransferStatus(auth, { reference: intent.reference })); break;
      case "get_inspection_status": results.push(await getInspectionStatus(auth)); break;
      case "get_document_status": results.push(await getDocumentStatus(auth)); break;
      case "get_location_status": results.push(await getLocationStatus(auth, { label: intent.label })); break;
      case "get_vmi_billing_facts": {
        const value = await getVmiBillingFacts(auth);
        results.push({ tool: intent.tool, ...value });
        break;
      }
      case "get_trading_price_facts": {
        const value = await getTradingPriceFacts(auth);
        results.push({ tool: intent.tool, ...value });
        break;
      }
      case "get_migration_status": results.push(await getMigrationStatus(auth)); break;
      case "get_system_health": {
        const health = await getSystemHealth(auth);
        results.push({
          tool: intent.tool,
          status: health.status === "grounded" ? "grounded" : "not_available",
          asOf: health.asOf,
          facts: health.facts.map((fact) => ({
            service: fact.serviceKey,
            status: fact.status,
            finding: fact.findingCode,
            observedAt: fact.observedAt,
            latencyMs: fact.latencyMs ?? null,
          })),
          sourceLabel: health.sourceLabel,
        });
        break;
      }
    }
  }
  if (/low\s*stock|reorder|below.*level/.test(q) && auth.allowedTools.includes("get_low_stock_items")) results.push(await getLowStockItems(auth));
  if (/pending|open queue|awaiting|work queue/.test(q) && auth.allowedTools.includes("get_pending_items")) results.push(await getPendingItems(auth));
  if (/transaction|movement|recent activity|history/.test(q) && auth.allowedTools.includes("get_recent_transactions")) results.push(await getRecentTransactions(auth, { itemCode: code }));
  if (lot && auth.allowedTools.includes("get_lot_detail")) results.push(await getLotDetail(auth, lot));
  if (party && auth.allowedTools.includes("get_party_info")) results.push(await getPartyInfo(auth, party));
  if (code && auth.allowedTools.includes("get_item_info")) results.push(await getItemInfo(auth, code));
  if ((/quantity|qty|inventory|stock|available|committed|remaining/.test(q) || (code && !results.length)) && auth.allowedTools.includes("get_stock_levels")) results.push(await getStockLevels(auth, { itemCode: code }));
  return results;
}
