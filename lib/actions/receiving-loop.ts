"use server";
// Receiving line loop — Phase 2 (line loop) and Phase 3 (putaway and positions).
//
// Traceability:
//   specs/07-incoming-receiving/amendment-receiving-line-loop.md R-RL-1..R-RL-10
//   specs/23-carton-level-traceability/amendment-scan-per-pallet.md R-SP-1..R-SP-3, R-SP-5..R-SP-7, R-SP-10, R-SP-11
//   specs/23-carton-level-traceability/amendment-one-pallet-per-position.md R-PP-2, R-PP-3, R-PP-5, R-PP-7
//   specs/23-carton-level-traceability/amendment-pallet-label-format.md R-PL-1..R-PL-3, R-PL-6, R-PL-7
//   specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md R-LG-2, R-LG-5..R-LG-7
//
// Capabilities (checked here from the session, then enforced again by RLS):
//   receiving.scan    — counting, split, discard, position scan, placement staging, reads
//   receiving.confirm — the single placement-confirmation commit
//
// Tier 2: every action here is ONLINE-ONLY. None is registered in
// lib/offline OFFLINE_POLICIES (only receiving_scan_observation,
// pick_list_scan_observation and inspection_observation are Tier 1), so
// isTierTwoOfflineAction() is true for all of them and they must never be
// wired into the offline queue.
//
// Model: staging is not inventory. Counted pallets live in receiving_pallet_scans
// (0081) with their lot group and (optionally) a staged position. One commit,
// confirmReceivingLinePlacement, creates lots, balances, ledger rows, carton
// records, pallets and inspection cases for the whole line, idempotently.

import { and, eq, isNull, sql } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { emitQuarantineAlert } from "@/lib/notifications/quarantine";
import { emitLowStockAlerts } from "@/lib/notifications/low-stock";
import { wrrDocuments, wrrItems, wrrItemPutawayAllocations } from "@/lib/db/schema/wrr";
import { items as itemCatalog } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { locations } from "@/lib/db/schema/locations";
import { inspectionCases } from "@/lib/db/schema/transfers";
import { inventoryUnits } from "@/lib/db/schema/inventory_units";
import { receivingDiscrepancies } from "@/lib/db/schema/receiving_discrepancies";
import { expiryAcknowledgements } from "@/lib/db/schema/expiry_acknowledgements";
import { pallets } from "@/lib/db/schema/pallets";
import { receivingLotGroups, receivingPalletScans, receivingLineCommits } from "@/lib/db/schema/receiving_loop";
import { evaluateExpiry, expiryReviewKey, validateExpiryAcknowledgement, type ExpiryAcknowledgementInput, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { deriveWrrUnitId } from "@/lib/barcode/wrr-unit";
import { cartonIdFromUnitId } from "@/lib/barcode/carton";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { boxesToPieces, exactCartonCount } from "@/lib/inventory/quantities";
import { validateLotGroups, type LotGroupInput } from "@/lib/receiving/commit-validation";
import { LOOP_SUCCESS, loopMessage, type LoopErrorCode } from "@/lib/receiving/loop-copy";
import {
  PALLET_ID_PATTERN,
  cleanLotNumber,
  fitsCapacity,
  isWholePositive,
  normalisePalletId,
  palletCbm,
  planSplit,
} from "@/lib/receiving/loop-rules";
import { createHash } from "node:crypto";

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
// Test/UAT-only switch that skips the warehouse-network check. It is ignored in
// production (NODE_ENV or VERCEL_ENV === "production"), so a stray env var there
// cannot disable the restriction.
const receivingSimulationMode =
  process.env.RECEIVING_SIMULATION_MODE === "true" &&
  process.env.NODE_ENV !== "production" &&
  process.env.VERCEL_ENV !== "production";

/* eslint-disable @typescript-eslint/no-explicit-any */
type DbLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
  delete: (...args: any[]) => any;
};
type Tx = { db?: unknown; execute(statement: unknown): Promise<unknown> };
type Row = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export type LoopFailure = {
  ok: false;
  code: LoopErrorCode;
  errors: string[];
  difference?: number;
  /** read_access_missing: the capability the caller lacks (data for the UI, not copy). */
  missing?: string;
  /** position_claimed: the other open WRR holding the position. */
  conflict?: { wrrNumber: string };
};
export type LoopDestination = "storage" | "inspection" | "missing";

export type LoopPalletView = {
  scanId: string;
  palletId: string;
  cartonCount: number;
  parentScanId: string | null;
  externalReference: string | null;
  locationId: string | null;
  locationLabel: string | null;
};
export type LoopLotGroupView = {
  id: string;
  lotNumber: string;
  destination: LoopDestination;
  cartonCount: number;
  pallets: LoopPalletView[];
};

/** Blind-count state: carries NO expected quantity (R-SP-10). */
export type ReceivingLineLoopState = {
  ok: true;
  line: { wrrItemId: string; itemId: string | null; spq: number | null; committed: boolean };
  lotGroups: LoopLotGroupView[];
  countedCartons: number;
  unplacedPallets: number;
};
export type GetReceivingLineLoopStateResult = ReceivingLineLoopState | LoopFailure;

export type Reconciliation = {
  expectedCartons: number;
  countedCartons: number;
  /** counted minus expected; negative is a shortage. */
  differenceCartons: number;
  missingCartons: number;
};
export type ReconcileReceivingLineResult = ({ ok: true } & Reconciliation) | LoopFailure;

export type ScanReceivingPalletResult =
  | { ok: true; replayed: boolean; message: string; pallet: LoopPalletView; lotGroup: { id: string; lotNumber: string; destination: LoopDestination; cartonCount: number }; reconciliation: Reconciliation }
  | LoopFailure;

export type DiscardReceivingPalletResult = { ok: true; message: string } | LoopFailure;
export type SplitReceivingPalletResult =
  | { ok: true; replayed: boolean; message: string; parent: LoopPalletView; children: LoopPalletView[] }
  | LoopFailure;

export type PositionView = {
  locationId: string;
  label: string | null;
  zone: string;
  locationType: string;
  maxCbmCapacity: number | null;
  occupiedByPalletId: string | null;
};
export type ResolveReceivingPositionResult = { ok: true; position: PositionView } | LoopFailure;
export type PlaceReceivingPalletResult =
  | { ok: true; message: string; placement: { scanId: string; palletId: string; locationId: string; locationLabel: string | null }; unplacedPallets: number }
  | LoopFailure;

export type ConfirmedLineSummary = {
  palletCount: number;
  cartonsReceived: number;
  cartonsMissing: number;
  lots: Array<{ lotId: string; lotNumber: string; destination: "storage" | "inspection"; cartons: number }>;
  inspectionCaseCount: number;
};
export type ConfirmReceivingLinePlacementResult =
  | { ok: true; replayed: boolean; message: string; summary: ConfirmedLineSummary }
  | LoopFailure;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function fail(code: LoopErrorCode, extra: { difference?: number; missing?: string; conflict?: { wrrNumber: string }; detail?: string } = {}): LoopFailure {
  const { detail, ...rest } = extra;
  return { ok: false, code, errors: [detail ? `${loopMessage(code)} ${detail}` : loopMessage(code)], ...rest };
}

/** Connection-level failures where the server may or may not have committed. */
function isAmbiguousOutcome(error: unknown): boolean {
  const e = error as { code?: unknown; cause?: unknown; message?: unknown };
  const root = (e?.cause ?? e) as { code?: unknown; message?: unknown };
  const code = String(root?.code ?? e?.code ?? "");
  if (/^(08|57P0[1-3]|53)/.test(code)) return true;
  if (/^(ECONNRESET|ECONNREFUSED|EPIPE|ETIMEDOUT|CONNECTION_(CLOSED|ENDED|DESTROYED)|CONNECT_TIMEOUT)$/.test(code)) return true;
  const msg = String(root?.message ?? e?.message ?? "").toLowerCase();
  return code === "" && /(connection (terminated|closed|ended)|socket hang up|timeout)/.test(msg);
}

function rowsOf(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as Row[]) : [];
}

/** Postgres error code and constraint, looking through Drizzle's wrapper. Never surfaces DETAIL. */
function pgError(error: unknown): { code?: string; constraint?: string; message: string } {
  const e = error as { code?: string; constraint_name?: string; constraint?: string; message?: string; cause?: unknown };
  const root = (e?.cause ?? e) as { code?: string; constraint_name?: string; constraint?: string; message?: string };
  return {
    code: root?.code ?? e?.code,
    constraint: root?.constraint_name ?? root?.constraint ?? e?.constraint_name ?? e?.constraint,
    message: String(root?.message ?? e?.message ?? ""),
  };
}

type LineCtx = {
  doc: { id: string; wrrNumber: string; status: string; flowType: "vmi" | "trading" | "supplies"; vendorPartyId: string; pezaNumber: string | null; commercialInvoiceNo: string | null; ipNumber: string | null };
  line: { id: string; itemId: string | null; expectedQty: number; committedAt: Date | null; unitCbm: number; manufactureDate: string | null; expiryDate: string | null };
  item: { spq: number | null; isPerishable: boolean; expiryPolicy: unknown; expiryPolicyVersion: unknown; scanMode: "pallet" | "carton"; isActive: boolean; defaultSupplierPartyId: string | null };
};

async function loadLine(db: DbLike, wrrId: string, wrrItemId: string): Promise<LineCtx | null> {
  const rows: Row[] = await db
    .select({
      docId: wrrDocuments.id,
      wrrNumber: wrrDocuments.wrrNumber,
      status: wrrDocuments.status,
      flowType: wrrDocuments.flowType,
      vendorPartyId: wrrDocuments.vendorPartyId,
      pezaNumber: wrrDocuments.pezaNumber,
      commercialInvoiceNo: wrrDocuments.commercialInvoiceNo,
      ipNumber: wrrDocuments.ipNumber,
      lineId: wrrItems.id,
      itemId: wrrItems.itemId,
      expectedQty: wrrItems.expectedQty,
      committedAt: wrrItems.committedAt,
      unitCbm: wrrItems.unitCbm,
      manufactureDate: wrrItems.manufactureDate,
      expiryDate: wrrItems.expiryDate,
      spq: itemCatalog.spq,
      isPerishable: itemCatalog.isPerishable,
      expiryPolicy: itemCatalog.expiryPolicy,
      expiryPolicyVersion: itemCatalog.expiryPolicyVersion,
      scanMode: itemCatalog.scanMode,
      isActive: itemCatalog.isActive,
      defaultSupplierPartyId: itemCatalog.defaultSupplierPartyId,
    })
    .from(wrrItems)
    .innerJoin(wrrDocuments, eq(wrrDocuments.id, wrrItems.wrrId))
    .leftJoin(itemCatalog, eq(itemCatalog.id, wrrItems.itemId))
    .where(and(eq(wrrItems.id, wrrItemId), eq(wrrItems.wrrId, wrrId)))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return {
    doc: { id: r.docId, wrrNumber: r.wrrNumber, status: r.status, flowType: r.flowType, vendorPartyId: r.vendorPartyId, pezaNumber: r.pezaNumber ?? null, commercialInvoiceNo: r.commercialInvoiceNo ?? null, ipNumber: r.ipNumber ?? null },
    line: { id: r.lineId, itemId: r.itemId ?? null, expectedQty: Number(r.expectedQty), committedAt: r.committedAt ?? null, unitCbm: Number(r.unitCbm), manufactureDate: r.manufactureDate ?? null, expiryDate: r.expiryDate ?? null },
    item: { spq: r.spq == null ? null : Number(r.spq), isPerishable: Boolean(r.isPerishable), expiryPolicy: r.expiryPolicy, expiryPolicyVersion: r.expiryPolicyVersion, scanMode: r.scanMode === "carton" ? "carton" : "pallet", isActive: Boolean(r.isActive), defaultSupplierPartyId: r.defaultSupplierPartyId ?? null },
  };
}

type LoopContext = { tx: Tx; db: DbLike; ctx: LineCtx; userId: string; spq: number; expectedCartons: number };

/**
 * Shared prelude: permission, network guard, RLS transaction, line row lock,
 * status/enrolment checks, and unexpected-error mapping. `body` receives a
 * fully validated context and returns the action result.
 */
async function runLineAction<T extends { ok: boolean }>(
  resolver: RequestAuthorizationResolver,
  capability: "receiving.scan" | "receiving.confirm",
  wrrId: unknown,
  wrrItemId: unknown,
  rlsDeps: RlsTransactionDeps,
  options: { allowCommitted?: boolean; needsLocations?: boolean },
  body: (c: LoopContext) => Promise<T | LoopFailure>,
  mapError?: (error: unknown) => LoopFailure | null,
): Promise<T | LoopFailure> {
  const perm = await requirePermission(resolver, capability);
  if (perm.kind !== "authorized") return fail("forbidden");
  if (typeof wrrId !== "string" || typeof wrrItemId !== "string" || !wrrId || !wrrItemId) return fail("invalid_input");
  if (!receivingSimulationMode) {
    const network = await verifyFloorNetworkAccess();
    if (!network.allowed) return fail("network_restricted");
  }
  const userId = perm.context.userId;
  try {
    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const rlsTx = tx as Tx;
      const db = rlsTx.db as DbLike;
      // The line, item (SPQ) and position reads are separately RLS-gated. Ask the
      // database (the same helper the policies use) so a role that can write but
      // not read gets a clear result instead of a misleading not_found/spq_invalid.
      const caps = rowsOf(await rlsTx.execute({
        sql: "SELECT rbac_internal.has_permission('receiving', 'view', 'global') AS view, rbac_internal.has_permission('items', 'read', 'global') AS items, rbac_internal.has_permission('locations', 'read', 'global') AS locations",
        params: [],
      }))[0] ?? {};
      if (!caps.view) return fail("read_access_missing", { missing: "receiving.view" });
      if (!caps.items) return fail("read_access_missing", { missing: "items.read" });
      if (options.needsLocations && !caps.locations) return fail("read_access_missing", { missing: "locations.read" });
      // Serialise every action on one line: counts, splits, placement and commit.
      await rlsTx.execute({ sql: "SELECT wi.id FROM wrr_items wi WHERE wi.id = $1 AND wi.wrr_id = $2 FOR UPDATE", params: [wrrItemId, wrrId] });
      const ctx = await loadLine(db, wrrId, wrrItemId);
      if (!ctx) return fail("not_found");
      if (!options.allowCommitted) {
        if (ctx.line.committedAt !== null) return fail("line_committed");
        if (ctx.doc.status !== "receiving_in_progress") return fail("invalid_status");
      }
      if (!ctx.line.itemId) return fail("item_not_enrolled");
      if (!ctx.item.isActive || ctx.item.defaultSupplierPartyId !== ctx.doc.vendorPartyId) return fail("item_not_enrolled");
      const spq = ctx.item.spq;
      const expectedCartons = spq && Number.isInteger(spq) && spq > 0 ? exactCartonCount(ctx.line.expectedQty, spq) : null;
      if (!spq || expectedCartons === null) return fail("spq_invalid");
      return body({ tx: rlsTx, db, ctx, userId, spq, expectedCartons });
    });
    if (result.kind === "unauthenticated") return fail("forbidden");
    return result.value;
  } catch (error) {
    const mapped = mapError?.(error);
    if (mapped) return mapped;
    const pg = pgError(error);
    console.error("Receiving line loop action failed", { code: pg.code, constraint: pg.constraint, message: pg.message });
    if (pg.code === "40001" || pg.code === "40P01") return fail("stale_state");
    if (capability === "receiving.confirm") {
      // A statement error means Postgres rolled the transaction back (known).
      // A lost connection may have happened before or after COMMIT (unknown).
      return fail(isAmbiguousOutcome(error) ? "commit_outcome_unknown" : "commit_failed");
    }
    return fail("action_failed");
  }
}

async function loadScans(db: DbLike, wrrItemId: string): Promise<Row[]> {
  return db
    .select({
      id: receivingPalletScans.id,
      lotGroupId: receivingPalletScans.lotGroupId,
      palletId: receivingPalletScans.palletId,
      externalReference: receivingPalletScans.externalReference,
      cartonCount: receivingPalletScans.cartonCount,
      parentScanId: receivingPalletScans.parentScanId,
      locationId: receivingPalletScans.locationId,
      createdAt: receivingPalletScans.createdAt,
      status: receivingPalletScans.status,
    })
    .from(receivingPalletScans)
    .where(and(eq(receivingPalletScans.wrrItemId, wrrItemId), eq(receivingPalletScans.status, "staged")))
    .orderBy(receivingPalletScans.createdAt);
}

async function loadGroups(db: DbLike, wrrItemId: string): Promise<Row[]> {
  return db.select().from(receivingLotGroups).where(eq(receivingLotGroups.wrrItemId, wrrItemId)).orderBy(receivingLotGroups.createdAt);
}

async function labelsFor(db: DbLike, ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const id of new Set(ids)) {
    const rows: Row[] = await db.select({ id: locations.id, label: locations.label }).from(locations).where(eq(locations.id, id)).limit(1);
    if (rows[0]) out.set(id, rows[0].label ?? null);
  }
  return out;
}

function toPalletView(scan: Row, labels: Map<string, string | null>): LoopPalletView {
  return {
    scanId: scan.id,
    palletId: scan.palletId,
    cartonCount: scan.cartonCount,
    parentScanId: scan.parentScanId ?? null,
    externalReference: scan.externalReference ?? null,
    locationId: scan.locationId ?? null,
    locationLabel: scan.locationId ? (labels.get(scan.locationId) ?? null) : null,
  };
}

async function issuePalletId(tx: Tx): Promise<string> {
  const rows = rowsOf(await tx.execute({ sql: "SELECT public.issue_pallet_id() AS id", params: [] }));
  const id = rows[0]?.id;
  if (typeof id !== "string" || !id) throw new Error("pallet_id_unavailable");
  return id;
}


const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Same normalisation as the pallets / receiving_pallet_scans unique indexes. */
function normalisedPalletIdSql(column: unknown) {
  return sql`lower(regexp_replace(${column}, '^[\\s\\u00a0]+|[\\s\\u00a0]+$', '', 'g'))`;
}

/**
 * Inserts a staged scan with a server-issued Pallet ID. A collision on the ID
 * (it should not happen, but a legacy or hand-inserted row could cause one) is
 * retried with a fresh ID inside a savepoint instead of failing the action.
 */
async function insertScanWithFreshId(tx: Tx, db: DbLike, values: Record<string, unknown>): Promise<Row> {
  for (let attempt = 0; attempt < 4; attempt++) {
    await tx.execute({ sql: "SAVEPOINT loop_scan_id", params: [] });
    try {
      const palletId = await issuePalletId(tx);
      const [row] = await db.insert(receivingPalletScans).values({ ...values, palletId }).returning();
      await tx.execute({ sql: "RELEASE SAVEPOINT loop_scan_id", params: [] });
      return row;
    } catch (error) {
      const pg = pgError(error);
      if (pg.code === "23505" && (pg.constraint ?? "").includes("pallet_id")) {
        await tx.execute({ sql: "ROLLBACK TO SAVEPOINT loop_scan_id", params: [] });
        await tx.execute({ sql: "RELEASE SAVEPOINT loop_scan_id", params: [] });
        continue;
      }
      throw error;
    }
  }
  throw new Error("pallet_id_collision_retries_exhausted");
}

async function syncGroupTotal(db: DbLike, groupId: string, spq: number, delta: number): Promise<void> {
  const rows: Row[] = await db.select({ cartonCount: receivingLotGroups.cartonCount }).from(receivingLotGroups).where(eq(receivingLotGroups.id, groupId)).limit(1);
  const next = (rows[0]?.cartonCount ?? 0) + delta;
  if (next <= 0) {
    await db.delete(receivingLotGroups).where(eq(receivingLotGroups.id, groupId));
    return;
  }
  await db.update(receivingLotGroups).set({ cartonCount: next, quantity: boxesToPieces(next, spq) }).where(eq(receivingLotGroups.id, groupId));
}

function reconciliationFrom(scans: Row[], groups: Row[], expectedCartons: number): Reconciliation {
  const dest = new Map(groups.map((g) => [g.id as string, g.destination as LoopDestination]));
  let counted = 0;
  let missing = 0;
  for (const s of scans) {
    counted += s.cartonCount;
    if (dest.get(s.lotGroupId) === "missing") missing += s.cartonCount;
  }
  return { expectedCartons, countedCartons: counted, differenceCartons: counted - expectedCartons, missingCartons: missing };
}

const DESTINATIONS: readonly string[] = ["storage", "inspection", "missing"];

// ---------------------------------------------------------------------------
// getReceivingLineLoopState  (receiving.scan)
// ---------------------------------------------------------------------------

/**
 * Blind-count read for one line: lot groups, counted pallets and placement
 * progress. It NEVER returns the expected quantity (R-SP-10); use
 * reconcileReceivingLine after at least one count has been submitted.
 */
export async function getReceivingLineLoopState(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<GetReceivingLineLoopStateResult> {
  const out = await runLineAction<ReceivingLineLoopState>(resolver, "receiving.scan", input?.wrrId, input?.wrrItemId, rlsDeps, { allowCommitted: true }, async ({ db, ctx, spq }) => {
    const groups = await loadGroups(db, ctx.line.id);
    const scans = await loadScans(db, ctx.line.id);
    const labels = await labelsFor(db, scans.map((s) => s.locationId).filter(Boolean));
    const lotGroups: LoopLotGroupView[] = groups.map((g) => ({
      id: g.id,
      lotNumber: g.lotNumber,
      destination: g.destination,
      cartonCount: g.cartonCount,
      pallets: scans.filter((s) => s.lotGroupId === g.id).map((s) => toPalletView(s, labels)),
    }));
    const groupDest = new Map(groups.map((g) => [g.id as string, g.destination as string]));
    return {
      ok: true as const,
      line: { wrrItemId: ctx.line.id, itemId: ctx.line.itemId, spq, committed: ctx.line.committedAt !== null },
      lotGroups,
      countedCartons: scans.reduce((n, s) => n + s.cartonCount, 0),
      unplacedPallets: scans.filter((s) => groupDest.get(s.lotGroupId) !== "missing" && !s.locationId).length,
    };
  });
  return out;
}

// ---------------------------------------------------------------------------
// reconcileReceivingLine  (receiving.scan) — only after a count exists
// ---------------------------------------------------------------------------

export async function reconcileReceivingLine(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ReconcileReceivingLineResult> {
  return runLineAction<{ ok: true } & Reconciliation>(resolver, "receiving.scan", input?.wrrId, input?.wrrItemId, rlsDeps, { allowCommitted: true }, async ({ db, ctx, expectedCartons }) => {
    const scans = await loadScans(db, ctx.line.id);
    if (scans.length === 0) return fail("count_required");
    const groups = await loadGroups(db, ctx.line.id);
    return { ok: true as const, ...reconciliationFrom(scans, groups, expectedCartons) };
  });
}

// ---------------------------------------------------------------------------
// scanReceivingPallet  (receiving.scan)
// ---------------------------------------------------------------------------

/**
 * Registers one pallet with its blind carton count against a lot group on the
 * line (the group is created on first use). Each pallet is scanned once.
 *
 * - The server issues every Pallet ID (DSGC-PLT-YYYYMMDD-NNNNNN, R-PL-1/2); the
 *   caller supplies `clientRequestId` (uuid, required) so a retried request
 *   returns the first result with `replayed: true` instead of a second pallet.
 * - A vendor or pre-printed label goes in `externalReference` (R-PL-6).
 * - `palletId` exists only to catch a pallet label that is scanned again: a
 *   system-format ID already counted or received returns `duplicate_pallet`
 *   (R-SP-2); any other value is `invalid_pallet_id` because clients never
 *   choose Pallet IDs.
 * - A count that would take the line over its expected cartons is rejected
 *   (`over_quantity`). The expected count appears only in the result AFTER the
 *   entry is stored (R-SP-10).
 */
export async function scanReceivingPallet(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string; lotNumber: string; destination: LoopDestination; cartonCount: number; clientRequestId?: string | null; palletId?: string | null; externalReference?: string | null },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ScanReceivingPalletResult> {
  const lotNumber = cleanLotNumber(input?.lotNumber);
  const requestedId = typeof input?.palletId === "string" && input.palletId.trim() ? normalisePalletId(input.palletId) : null;
  const requestId = typeof input?.clientRequestId === "string" && input.clientRequestId.trim() ? input.clientRequestId.trim().toLowerCase() : null;
  const external = typeof input?.externalReference === "string" && input.externalReference.trim() ? input.externalReference.trim().slice(0, 200) : null;
  // Validate cheap input before touching the database (still behind auth below).
  const preCheck = (): LoopFailure | null => {
    if (!lotNumber) return fail("invalid_lot_number");
    if (!DESTINATIONS.includes(input?.destination)) return fail("invalid_destination");
    if (!isWholePositive(input?.cartonCount)) return fail("invalid_count");
    if (requestedId) return PALLET_ID_PATTERN.test(requestedId) ? null : fail("invalid_pallet_id");
    if (!requestId) return fail("client_request_id_required");
    if (!UUID_RE.test(requestId)) return fail("client_request_id_required");
    return null;
  };

  return runLineAction<Extract<ScanReceivingPalletResult, { ok: true }>>(resolver, "receiving.scan", input?.wrrId, input?.wrrItemId, rlsDeps, {}, async ({ tx, db, ctx, userId, spq, expectedCartons }) => {
    const bad = preCheck();
    if (bad) return bad;
    const count = input.cartonCount;

    if (requestedId) {
      // A system-format ID is only ever issued by the server: if it exists the
      // pallet was already scanned (or received); otherwise it is not ours.
      const dupScan: Row[] = await db.select({ id: receivingPalletScans.id }).from(receivingPalletScans).where(sql`${normalisedPalletIdSql(receivingPalletScans.palletId)} = ${requestedId.toLowerCase()}`).limit(1);
      const dupPallet: Row[] = await db.select({ id: pallets.id }).from(pallets).where(sql`${normalisedPalletIdSql(pallets.palletId)} = ${requestedId.toLowerCase()}`).limit(1);
      return fail(dupScan.length > 0 || dupPallet.length > 0 ? "duplicate_pallet" : "invalid_pallet_id");
    }

    // Retry of an earlier request: return the first result.
    const prior: Row[] = await db.select().from(receivingPalletScans).where(and(eq(receivingPalletScans.wrrItemId, ctx.line.id), eq(receivingPalletScans.clientRequestId, requestId!))).limit(1);
    if (prior[0]) {
      const priorGroups = await loadGroups(db, ctx.line.id);
      const priorGroup = priorGroups.find((g) => g.id === prior[0].lotGroupId);
      const staged = await loadScans(db, ctx.line.id);
      const hasChildren = staged.some((x) => x.parentScanId === prior[0].id);
      if (!priorGroup || priorGroup.lotNumber !== lotNumber || priorGroup.destination !== input.destination || (!hasChildren && prior[0].parentScanId === null && prior[0].cartonCount !== count)) {
        return fail("idempotency_key_conflict");
      }
      const labels = await labelsFor(db, staged.map((x) => x.locationId).filter(Boolean));
      return {
        ok: true as const,
        replayed: true,
        message: LOOP_SUCCESS.palletCounted(prior[0].palletId),
        pallet: toPalletView(prior[0], labels),
        lotGroup: { id: priorGroup.id, lotNumber: priorGroup.lotNumber, destination: priorGroup.destination, cartonCount: priorGroup.cartonCount },
        reconciliation: reconciliationFrom(staged, priorGroups, expectedCartons),
      };
    }

    const scans = await loadScans(db, ctx.line.id);
    const counted = scans.reduce((n, s) => n + s.cartonCount, 0);
    if (counted + count > expectedCartons) return fail("over_quantity");

    // Find or create the lot group (one per line + lot number + destination).
    let groups = await loadGroups(db, ctx.line.id);
    let group = groups.find((g) => g.lotNumber === lotNumber && g.destination === input.destination);
    if (!group) {
      const [created] = await db
        .insert(receivingLotGroups)
        .values({ wrrItemId: ctx.line.id, lotNumber, cartonCount: count, quantity: boxesToPieces(count, spq), destination: input.destination, scanMode: ctx.item.scanMode, createdBy: userId })
        .returning();
      group = created;
    } else {
      await syncGroupTotal(db, group.id, spq, count);
    }

    const groupId: string = group!.id;
    const scan = await insertScanWithFreshId(tx, db, { wrrItemId: ctx.line.id, lotGroupId: groupId, externalReference: external, cartonCount: count, countedBy: userId, clientRequestId: requestId });

    groups = await loadGroups(db, ctx.line.id);
    const allScans = [...scans, scan];
    const g = groups.find((x) => x.id === groupId)!;
    return {
      ok: true as const,
      replayed: false,
      message: LOOP_SUCCESS.palletCounted(scan.palletId),
      pallet: toPalletView(scan, new Map()),
      lotGroup: { id: g.id, lotNumber: g.lotNumber, destination: g.destination, cartonCount: g.cartonCount },
      reconciliation: reconciliationFrom(allScans, groups, expectedCartons),
    };
  }, (error) => {
    const pg = pgError(error);
    // Scan-only holders cannot open a Missing group (receiving.confirm is required).
    if (pg.code === "42501") return fail("forbidden");
    if (pg.code === "23505" && (pg.constraint ?? "").includes("pallet_id")) return fail("duplicate_pallet");
    if (pg.code === "23505" && (pg.constraint ?? "").includes("client_request")) return fail("stale_state");
    if (pg.code === "23505" && (pg.constraint ?? "").includes("lot_destination")) return fail("stale_state");
    return null;
  });
}

// ---------------------------------------------------------------------------
// discardReceivingPalletScan  (receiving.scan)
// ---------------------------------------------------------------------------

/** Removes a staged pallet count (mis-scan). A child's cartons return to its parent. */
export async function discardReceivingPalletScan(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string; scanId: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<DiscardReceivingPalletResult> {
  return runLineAction<{ ok: true; message: string }>(resolver, "receiving.scan", input?.wrrId, input?.wrrItemId, rlsDeps, {}, async ({ db, ctx, spq }) => {
    if (typeof input.scanId !== "string" || !input.scanId) return fail("invalid_input");
    const scans = await loadScans(db, ctx.line.id);
    const scan = scans.find((s) => s.id === input.scanId);
    if (!scan) return fail("pallet_not_on_line");
    if (scans.some((s) => s.parentScanId === scan.id)) return fail("has_child_pallets");
    const parent = scan.parentScanId ? scans.find((s) => s.id === scan.parentScanId) : undefined;
    await db.delete(receivingPalletScans).where(eq(receivingPalletScans.id, scan.id));
    if (parent) {
      // Conservation: the child's cartons go back to the parent (same lot group).
      await db.update(receivingPalletScans).set({ cartonCount: parent.cartonCount + scan.cartonCount }).where(eq(receivingPalletScans.id, parent.id));
    } else {
      await syncGroupTotal(db, scan.lotGroupId, spq, -scan.cartonCount);
    }
    return { ok: true as const, message: LOOP_SUCCESS.palletRemoved(scan.palletId) };
  });
}

// ---------------------------------------------------------------------------
// splitReceivingPallet  (receiving.scan) — unwrap into child pallets
// ---------------------------------------------------------------------------

/**
 * Unwrap / split: the parent keeps `remainderCount` cartons and each child gets
 * its own new server-issued Pallet ID and count. children + remainder must equal
 * the parent's count (R-SP-11); otherwise nothing is written and
 * `split_count_mismatch` returns the signed `difference`. One transaction.
 * Children stay in the parent's lot group (same item, lot and destination, as
 * the pallets table requires for a parent link) and each is placed in its own
 * position later (R-PP-5). The parent must not be placed yet.
 *
 * `clientRequestId` (uuid, required) makes a retry safe: a repeat returns the
 * first split with `replayed: true` rather than `split_count_mismatch` (the
 * parent's count has already changed) or a second set of children.
 */
export async function splitReceivingPallet(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string; parentScanId: string; clientRequestId: string; children: Array<{ cartonCount: number; externalReference?: string | null }>; remainderCount: number },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<SplitReceivingPalletResult> {
  const requestId = typeof input?.clientRequestId === "string" && input.clientRequestId.trim() ? input.clientRequestId.trim().toLowerCase() : null;
  return runLineAction<Extract<SplitReceivingPalletResult, { ok: true }>>(resolver, "receiving.scan", input?.wrrId, input?.wrrItemId, rlsDeps, {}, async ({ tx, db, ctx, userId }) => {
    if (!requestId) return fail("client_request_id_required");
    if (!UUID_RE.test(requestId)) return fail("client_request_id_required");
    if (typeof input.parentScanId !== "string" || !Array.isArray(input.children)) return fail("invalid_input");

    // Retry of an earlier split: return it unchanged.
    const priorChildren: Row[] = await db
      .select()
      .from(receivingPalletScans)
      .where(and(eq(receivingPalletScans.wrrItemId, ctx.line.id), eq(receivingPalletScans.splitRequestId, requestId)))
      .orderBy(receivingPalletScans.splitOrdinal);
    if (priorChildren.length > 0) {
      const storedParent: Row[] = await db.select().from(receivingPalletScans).where(eq(receivingPalletScans.id, input.parentScanId)).limit(1);
      const sameShape =
        priorChildren[0].parentScanId === input.parentScanId &&
        priorChildren.length === input.children.length &&
        priorChildren.every((c, i) => c.cartonCount === input.children[i]?.cartonCount) &&
        storedParent[0]?.cartonCount === input.remainderCount;
      if (!sameShape) return fail("idempotency_key_conflict");
      const parentRows: Row[] = await db.select().from(receivingPalletScans).where(eq(receivingPalletScans.id, input.parentScanId)).limit(1);
      return {
        ok: true as const,
        replayed: true,
        message: LOOP_SUCCESS.palletSplit(priorChildren.length),
        parent: toPalletView(parentRows[0], new Map()),
        children: priorChildren.map((c) => toPalletView(c, new Map())),
      };
    }

    const scans = await loadScans(db, ctx.line.id);
    const parent = scans.find((s) => s.id === input.parentScanId);
    if (!parent) return fail("pallet_not_on_line");
    if (parent.locationId) return fail("split_after_placement");
    const plan = planSplit(parent.cartonCount, input.children.map((c) => c?.cartonCount), input.remainderCount);
    if (!plan.ok) return fail(plan.code, plan.difference === undefined ? {} : { difference: plan.difference });

    // counted_by is identity (immutable): the parent keeps its original counter.
    await db.update(receivingPalletScans).set({ cartonCount: plan.remainder }).where(eq(receivingPalletScans.id, parent.id));
    const created: Row[] = [];
    for (let i = 0; i < plan.childCounts.length; i++) {
      const ext = input.children[i]?.externalReference;
      created.push(await insertScanWithFreshId(tx, db, {
        wrrItemId: ctx.line.id,
        lotGroupId: parent.lotGroupId,
        externalReference: typeof ext === "string" && ext.trim() ? ext.trim().slice(0, 200) : null,
        cartonCount: plan.childCounts[i],
        parentScanId: parent.id,
        countedBy: userId,
        splitRequestId: requestId,
        splitOrdinal: i + 1,
      }));
    }
    return {
      ok: true as const,
      replayed: false,
      message: LOOP_SUCCESS.palletSplit(created.length),
      parent: toPalletView({ ...parent, cartonCount: plan.remainder }, new Map()),
      children: created.map((c) => toPalletView(c, new Map())),
    };
  });
}

// ---------------------------------------------------------------------------
// resolveReceivingPosition  (receiving.scan) — position scan
// ---------------------------------------------------------------------------

async function lookupPosition(db: DbLike, ref: { label?: string; locationId?: string }): Promise<Row | null> {
  let rows: Row[] = [];
  if (typeof ref?.locationId === "string" && ref.locationId) {
    rows = await db.select().from(locations).where(eq(locations.id, ref.locationId)).limit(1);
  } else if (typeof ref?.label === "string" && ref.label.trim()) {
    rows = await db.select().from(locations).where(sql`lower(${locations.label}) = lower(${ref.label.trim()})`).limit(1);
  }
  return rows[0] ?? null;
}

type Occupant = { palletId: string; kind: "pallet" | "staged"; wrrNumber?: string; lineId?: string };

/**
 * Who holds a storage position right now: an active pallet, or a staged claim
 * from an OPEN line (uncommitted line on a receiving_in_progress WRR). Claims
 * from `ignoreLineId` are skipped (the caller checks its own line separately);
 * `exceptScanId` skips one scan (re-placing the same pallet).
 */
async function findOccupant(db: DbLike, location: Row, opts: { exceptScanId?: string; ignoreLineId?: string } = {}): Promise<Occupant | null> {
  // Rack zone values are physical tags (A, FS, J, etc.); location_type is
  // authoritative for storage occupancy and the one-pallet rule.
  if (location.locationType !== "storage") return null;
  const active: Row[] = await db.select({ palletId: pallets.palletId }).from(pallets).where(and(eq(pallets.locationId, location.id), eq(pallets.status, "active"))).limit(1);
  if (active[0]) return { palletId: active[0].palletId, kind: "pallet" };
  const staged: Row[] = await db
    .select({ id: receivingPalletScans.id, palletId: receivingPalletScans.palletId, lineId: receivingPalletScans.wrrItemId, wrrNumber: wrrDocuments.wrrNumber })
    .from(receivingPalletScans)
    .innerJoin(wrrItems, eq(wrrItems.id, receivingPalletScans.wrrItemId))
    .innerJoin(wrrDocuments, eq(wrrDocuments.id, wrrItems.wrrId))
    .where(and(
      eq(receivingPalletScans.locationId, location.id),
      eq(receivingPalletScans.status, "staged"),
      isNull(wrrItems.committedAt),
      eq(wrrDocuments.status, "receiving_in_progress"),
    ));
  const other = staged.find((x) => x.id !== opts.exceptScanId && x.lineId !== opts.ignoreLineId);
  return other ? { palletId: other.palletId, kind: "staged", wrrNumber: other.wrrNumber, lineId: other.lineId } : null;
}

/** Serialise placements on one position for the rest of this transaction. */
async function lockPosition(tx: Tx, locationId: string): Promise<void> {
  await tx.execute({ sql: "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", params: [locationId] });
}

/**
 * Position scan: resolves a position by label (storage) or location id (for
 * inspection/receiving positions, which carry no label) and reports whether it
 * is empty and which pallet occupies it (R-PP-2, R-PP-3).
 */
export async function resolveReceivingPosition(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string; label?: string; locationId?: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ResolveReceivingPositionResult> {
  return runLineAction<{ ok: true; position: PositionView }>(resolver, "receiving.scan", input?.wrrId, input?.wrrItemId, rlsDeps, { needsLocations: true }, async ({ db }) => {
    const loc = await lookupPosition(db, input ?? {});
    if (!loc) return fail("position_not_found");
    if (!loc.isActive) return fail("position_inactive");
    return {
      ok: true as const,
      position: {
        locationId: loc.id,
        label: loc.label ?? null,
        zone: loc.zone,
        locationType: loc.locationType,
        maxCbmCapacity: loc.maxCbmCapacity == null ? null : Number(loc.maxCbmCapacity),
        occupiedByPalletId: (await findOccupant(db, loc))?.palletId ?? null,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// placeReceivingPallet  (receiving.scan) — position scan + pallet scan
// ---------------------------------------------------------------------------

/**
 * Stages a pallet's position on the open line: operator scans the position then
 * the pallet (R-SP-5). Writes NO inventory. Rejects an occupied storage position
 * (naming the pallet there), a wrong-type position, an inactive position, and a
 * pallet that does not fit one position's CBM capacity (R-PP-7). Re-placing the
 * same pallet moves its staged position. Each child pallet needs its own
 * position (R-PP-5) - an already-claimed position is rejected as occupied.
 */
export async function placeReceivingPallet(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string; palletId: string; label?: string; locationId?: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<PlaceReceivingPalletResult> {
  return runLineAction<Extract<PlaceReceivingPalletResult, { ok: true }>>(resolver, "receiving.scan", input?.wrrId, input?.wrrItemId, rlsDeps, { needsLocations: true }, async ({ tx, db, ctx, userId, spq }) => {
    if (typeof input.palletId !== "string" || !input.palletId.trim()) return fail("invalid_input");
    const wanted = normalisePalletId(input.palletId);
    const scans = await loadScans(db, ctx.line.id);
    const scan = scans.find((s) => normalisePalletId(s.palletId) === wanted);
    if (!scan) return fail("pallet_not_on_line");
    const groups = await loadGroups(db, ctx.line.id);
    const group = groups.find((g) => g.id === scan.lotGroupId);
    if (!group) return fail("stale_state");
    if (group.destination === "missing") return fail("missing_not_placeable");

    const loc = await lookupPosition(db, input);
    if (!loc) return fail("position_not_found");
    if (!loc.isActive) return fail("position_inactive");
    const typeOk = group.destination === "storage" ? loc.locationType === "storage" : loc.locationType === "inspection";
    if (!typeOk) return fail("position_wrong_type");
    // Serialise per position so two concurrent placements cannot both pass the check.
    await lockPosition(tx, loc.id);
    const holder = await findOccupant(db, loc, { exceptScanId: scan.id });
    if (holder) {
      // A claim from ANOTHER open line is reported as such (no database detail);
      // an active pallet, or another pallet on this line, is plain occupancy.
      if (holder.kind === "staged" && holder.lineId !== ctx.line.id) {
        return fail("position_claimed", { conflict: { wrrNumber: holder.wrrNumber ?? "" }, detail: holder.wrrNumber ? `It is held for ${holder.wrrNumber}.` : undefined });
      }
      return fail("position_occupied");
    }
    const cbm = palletCbm(scan.cartonCount, spq, ctx.line.unitCbm);
    if (!fitsCapacity(cbm, loc.maxCbmCapacity == null ? null : Number(loc.maxCbmCapacity))) return fail("over_capacity");

    // Re-scanning the pallet at its current position is a no-op (placed_by/at change only with the position).
    if (scan.locationId !== loc.id) {
      await db.update(receivingPalletScans).set({ locationId: loc.id, placedBy: userId, placedAt: new Date() }).where(eq(receivingPalletScans.id, scan.id));
    }
    const stillUnplaced = scans.filter((s) => s.id !== scan.id && !s.locationId && groups.find((g) => g.id === s.lotGroupId)?.destination !== "missing").length;
    return {
      ok: true as const,
      message: LOOP_SUCCESS.palletPlaced(scan.palletId, loc.label ?? "the position"),
      placement: { scanId: scan.id, palletId: scan.palletId, locationId: loc.id, locationLabel: loc.label ?? null },
      unplacedPallets: stillUnplaced,
    };
  });
}

// ---------------------------------------------------------------------------
// confirmReceivingLinePlacement  (receiving.confirm) — the single commit
// ---------------------------------------------------------------------------

async function reevaluateWrrCompletion(db: DbLike, wrrId: string, userId: string): Promise<void> {
  const all: Row[] = await db.select({ committedAt: wrrItems.committedAt }).from(wrrItems).where(eq(wrrItems.wrrId, wrrId));
  if (all.length > 0 && all.every((l) => l.committedAt !== null)) {
    await db
      .update(wrrDocuments)
      .set({ status: "confirmed", confirmedAt: new Date(), confirmedByUserId: userId, updatedAt: new Date() })
      .where(and(eq(wrrDocuments.id, wrrId), eq(wrrDocuments.status, "receiving_in_progress")));
  }
}

/**
 * Placement confirmation = the one commit for the line (R-RL-5, R-RL-6).
 *
 * All-or-nothing in one RLS transaction: one lot per Storage/Inspection group,
 * lot_location_balances and receiving transactions per (lot, position), one
 * inventory_units row per carton, one pallets row per counted pallet (parents
 * first), one inspection case per Inspection group, a discrepancy when fewer
 * cartons were received than expected. Missing groups create no stock.
 *
 * Idempotent: `idempotencyKey` is recorded in receiving_line_commits with the
 * result. A repeat for the same line (same or different key) returns the
 * original result with `replayed: true`; a key already used for another line is
 * rejected. If any pallet is unplaced or a position is no longer free, nothing
 * is written and the line stays open (R-RL-10).
 */
export async function confirmReceivingLinePlacement(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; wrrItemId: string; idempotencyKey: string; presenceAttested: boolean; expiryAcknowledgement?: ExpiryAcknowledgementInput },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ConfirmReceivingLinePlacementResult> {
  const key = typeof input?.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
  if (!key || key.length > 200) {
    const perm = await requirePermission(resolver, "receiving.confirm");
    return perm.kind !== "authorized" ? fail("forbidden") : fail("idempotency_key_required");
  }
  let quarantined = false;
  const result = await runLineAction<Extract<ConfirmReceivingLinePlacementResult, { ok: true }>>(resolver, "receiving.confirm", input?.wrrId, input?.wrrItemId, rlsDeps, { allowCommitted: true, needsLocations: true }, async ({ tx, db, ctx, userId, spq, expectedCartons }) => {
    // Idempotency: the first recorded result for this line is authoritative,
    // regardless of the WRR's current status (it may already be 'confirmed').
    const existing: Row[] = await db.select().from(receivingLineCommits).where(eq(receivingLineCommits.wrrItemId, ctx.line.id)).limit(1);
    if (existing[0]) {
      return { ok: true as const, replayed: true, message: LOOP_SUCCESS.lineAlreadyConfirmed, summary: existing[0].result as unknown as ConfirmedLineSummary };
    }
    const keyOwner: Row[] = await db.select({ wrrItemId: receivingLineCommits.wrrItemId }).from(receivingLineCommits).where(eq(receivingLineCommits.idempotencyKey, key)).limit(1);
    if (keyOwner[0]) return fail("idempotency_key_conflict");
    if (ctx.line.committedAt !== null) {
      // Committed by the legacy per-line command; nothing to replay.
      return fail("line_committed");
    }
    if (ctx.doc.status !== "receiving_in_progress") return fail("invalid_status");
    if (input.presenceAttested !== true) return fail("presence_attestation_required");

    const groups = await loadGroups(db, ctx.line.id);
    const scans = await loadScans(db, ctx.line.id);
    if (scans.length === 0) return fail("no_pallets");

    const groupInputs: LotGroupInput[] = groups.map((g) => ({ lotNumber: g.lotNumber, cartonCount: g.cartonCount, quantity: g.quantity, destination: g.destination }));
    const groupCheck = validateLotGroups(groupInputs, ctx.line.expectedQty);
    if (!groupCheck.ok) return fail("lot_groups_invalid");
    // Each group's stored carton count must equal the sum of its staged scans
    // (Missing groups included: their count is their Missing scans).
    const scanSumByGroup = new Map<string, number>();
    for (const sc of scans) scanSumByGroup.set(sc.lotGroupId, (scanSumByGroup.get(sc.lotGroupId) ?? 0) + sc.cartonCount);
    if (groups.some((g) => (scanSumByGroup.get(g.id) ?? 0) !== g.cartonCount)) return fail("lot_group_counts_mismatch");

    const destOf = new Map(groups.map((g) => [g.id as string, g.destination as LoopDestination]));
    const received = scans.filter((s) => destOf.get(s.lotGroupId) !== "missing");
    const receivedCartons = received.reduce((n, s) => n + s.cartonCount, 0);
    const countedCartons = scans.reduce((n, s) => n + s.cartonCount, 0);
    if (countedCartons > expectedCartons) return fail("over_quantity");
    if (received.some((s) => !s.locationId)) return fail("unplaced_pallets");
    // received.length === 0 is valid: every counted pallet is Missing, so the line
    // commits as an OS&D shortage (no lots, balances, units or pallets; a
    // discrepancy is recorded below), like the legacy commitWrrLine.

    // Re-verify every staged position right now (it may have changed since placement).
    const locById = new Map<string, Row>();
    for (const s of received) {
      if (locById.has(s.locationId)) continue;
      const rows: Row[] = await db.select().from(locations).where(eq(locations.id, s.locationId)).limit(1);
      if (!rows[0]) return fail("position_not_found");
      locById.set(s.locationId, rows[0]);
    }
    // Serialise with concurrent placements: lock every one-pallet position in a
    // stable order (no deadlocks), then check occupancy and other lines' claims.
    const storageIds = [...locById.values()].filter((l) => l.locationType === "storage").map((l) => l.id as string).sort();
    for (const id of storageIds) await lockPosition(tx, id);
    for (const s of received) {
      const loc = locById.get(s.locationId)!;
      const dest = destOf.get(s.lotGroupId);
      if (!loc.isActive) return fail("position_inactive");
      if (!(dest === "storage" ? loc.locationType === "storage" : loc.locationType === "inspection")) return fail("position_wrong_type");
      if (loc.locationType === "storage") {
        const holder = await findOccupant(db, loc, { ignoreLineId: ctx.line.id });
        if (holder?.kind === "pallet") return fail("position_occupied");
        if (holder?.kind === "staged") {
          return fail("position_claimed", { conflict: { wrrNumber: holder.wrrNumber ?? "" }, detail: holder.wrrNumber ? `It is held for ${holder.wrrNumber}.` : undefined });
        }
        if (received.filter((r) => r.locationId === loc.id).length > 1) return fail("position_occupied");
        if (!fitsCapacity(palletCbm(s.cartonCount, spq, ctx.line.unitCbm), loc.maxCbmCapacity == null ? null : Number(loc.maxCbmCapacity))) return fail("over_capacity");
      }
    }

    // Expiry (same policy as commitWrrLine): per Storage position.
    const storageByLocation = new Map<string, number>();
    for (const s of received) {
      if (destOf.get(s.lotGroupId) === "storage") storageByLocation.set(s.locationId, (storageByLocation.get(s.locationId) ?? 0) + s.cartonCount);
    }
    const expiryNow = new Date();
    const expiry = evaluateExpiry({ expiryDate: ctx.line.expiryDate, expiryPolicy: ctx.item.expiryPolicy as never, isPerishable: ctx.item.isPerishable, now: expiryNow });
    if (expiry.error === "expiry_date_required") return fail("expiry_date_required");
    if (expiry.error === "expiry_date_invalid") return fail("expiry_date_invalid");
    if (expiry.error) return fail("expiry_policy_unavailable");
    if (storageByLocation.size > 0 && !expiry.eligible) return fail("expiry_blocks_storage");
    const expiryLines: ExpiryReviewLine[] = expiry.requiresAcknowledgement
      ? [...storageByLocation.entries()].map(([locationId, qty]) => ({
          itemId: ctx.line.itemId!, lotId: ctx.line.id, locationId, qty: boxesToPieces(qty, spq), expiryDate: ctx.line.expiryDate,
          expiryPolicy: ctx.item.expiryPolicy as never, expiryPolicyVersion: ctx.item.expiryPolicyVersion as never,
        }))
      : [];
    if (expiryLines.length > 0 && !validateExpiryAcknowledgement(input.expiryAcknowledgement, expiryLines, expiryNow)) {
      return fail("expiry_acknowledgement_required");
    }

    // ---- Writes. Claim the line first; the unique line row (receiving_line_commits)
    // and the committed_at gate make a concurrent duplicate a no-op.
    const hasInspection = received.some((s) => destOf.get(s.lotGroupId) === "inspection");
    const claimed = await db
      .update(wrrItems)
      .set({ committedAt: new Date(), scannedQty: receivedCartons, disposition: hasInspection ? "inspect" : "store" })
      .where(and(eq(wrrItems.id, ctx.line.id), isNull(wrrItems.committedAt)))
      .returning({ id: wrrItems.id });
    if (claimed.length !== 1) return fail("stale_state");

    if (expiryLines.length > 0 && input.expiryAcknowledgement) {
      await db.insert(expiryAcknowledgements).values({
        stage: "receiving", sourceId: ctx.line.id, actorUserId: userId, reason: input.expiryAcknowledgement.reason.trim(), businessDate: expiry.businessDate,
        fingerprint: createHash("sha256").update(expiryReviewKey(expiryLines, expiryNow)).digest("hex"),
        lines: expiryLines.map((e) => ({ ...e, wrrItemId: ctx.line.id })),
      });
    }
    if (receivedCartons < expectedCartons) {
      await db.insert(receivingDiscrepancies).values({
        wrrId: ctx.doc.id, wrrItemId: ctx.line.id, expectedCartons, receivedCartons, missingCartons: expectedCartons - receivedCartons,
      }).onConflictDoUpdate({
        target: receivingDiscrepancies.wrrItemId,
        set: { expectedCartons, receivedCartons, missingCartons: expectedCartons - receivedCartons, updatedAt: new Date() },
      });
    }

    const summaryLots: ConfirmedLineSummary["lots"] = [];
    const lotIdByGroup = new Map<string, string>();
    let inspectionCaseCount = 0;
    for (const g of groups) {
      if (g.destination === "missing") continue;
      const status = g.destination === "inspection" ? "quarantined" : "available";
      const [lot] = await db.insert(lots).values({
        lotNumber: g.lotNumber, wrrItemId: ctx.line.id, itemId: ctx.line.itemId!, flowType: ctx.doc.flowType,
        spqSnapshot: spq,
        ownerPartyId: ctx.doc.flowType === "vmi" ? ctx.doc.vendorPartyId : null,
        pezaNumber: ctx.doc.pezaNumber, commercialInvoiceNo: ctx.doc.commercialInvoiceNo, ipNumber: ctx.doc.ipNumber,
        manufactureDate: ctx.line.manufactureDate, expiryDate: ctx.line.expiryDate, status,
      }).returning({ id: lots.id });
      lotIdByGroup.set(g.id, lot.id);
      summaryLots.push({ lotId: lot.id, lotNumber: g.lotNumber, destination: g.destination, cartons: g.cartonCount });

      const groupScans = received.filter((s) => s.lotGroupId === g.id);
      const perLocation = new Map<string, number>();
      for (const s of groupScans) perLocation.set(s.locationId, (perLocation.get(s.locationId) ?? 0) + s.cartonCount);
      for (const [locationId, cartons] of perLocation) {
        await db.insert(lotLocationBalances).values({ lotId: lot.id, locationId, qtyReceived: boxesToPieces(cartons, spq), qtyRemaining: boxesToPieces(cartons, spq), qtyCommitted: 0 });
        await db.insert(inventoryTransactions).values({
          transactionNumber: `RCV-${ctx.line.id.slice(0, 8)}-${lot.id.slice(0, 8)}-${locationId.slice(0, 8)}`,
          lotId: lot.id, itemId: ctx.line.itemId!, movementType: "receiving", toLocationId: locationId, qty: boxesToPieces(cartons, spq),
          flowType: ctx.doc.flowType, commercialInvoiceNo: ctx.doc.commercialInvoiceNo, wrrId: ctx.doc.id, performedByUserId: userId,
        });
        if (g.destination === "storage") {
          await db.insert(wrrItemPutawayAllocations).values({ wrrItemId: ctx.line.id, locationId, qty: cartons, createdByUserId: userId });
        }
      }
      if (g.destination === "inspection") {
        inspectionCaseCount += 1;
        quarantined = true;
        // One inspection case per lot group (R-RL-9, R-IN-1).
        await db.insert(inspectionCases).values({
          contextType: "inbound", sourceRefType: "wrr_item", sourceRefId: ctx.line.id, lotId: lot.id, itemId: ctx.line.itemId!,
          lotGroupId: g.id, partyId: ctx.doc.vendorPartyId, flowType: ctx.doc.flowType, status: "open", openedBy: userId,
        });
      }
    }

    // Carton records: one inventory_units row per received carton, line-wide index.
    let unitIndex = 1;
    const unitRows: Array<Record<string, unknown>> = [];
    for (const s of received) {
      for (let i = 0; i < s.cartonCount; i++) {
        const unitId = deriveWrrUnitId(ctx.line.id, unitIndex);
        unitRows.push({
          unitId, cartonId: cartonIdFromUnitId(unitId), unitIndex, wrrItemId: ctx.line.id, lotId: lotIdByGroup.get(s.lotGroupId)!,
          locationId: s.locationId, status: destOf.get(s.lotGroupId) === "inspection" ? "quarantined" : "available",
        });
        unitIndex += 1;
      }
    }
    if (unitRows.length > 0) await db.insert(inventoryUnits).values(unitRows);

    // Pallets, parents before children (the pallets guard needs an ACTIVE parent).
    const palletUuidByScan = new Map<string, string>();
    const pending = [...received];
    while (pending.length > 0) {
      const ready = pending.filter((s) => !s.parentScanId || palletUuidByScan.has(s.parentScanId));
      // Throw (not return) so the whole commit rolls back.
      if (ready.length === 0) throw new Error("pallet_parent_unresolved");
      for (const s of ready) {
        const g = groups.find((x) => x.id === s.lotGroupId)!;
        const [pallet] = await db.insert(pallets).values({
          palletId: s.palletId, itemId: ctx.line.itemId!, lotNumber: g.lotNumber, lotId: lotIdByGroup.get(s.lotGroupId)!, wrrItemId: ctx.line.id,
          cartonCount: s.cartonCount, parentPalletId: s.parentScanId ? palletUuidByScan.get(s.parentScanId)! : null,
          externalReference: s.externalReference ?? null, locationId: s.locationId,
        }).returning({ id: pallets.id });
        palletUuidByScan.set(s.id, pallet.id);
        await db.update(receivingPalletScans).set({ status: "committed", committedPalletUuid: pallet.id }).where(eq(receivingPalletScans.id, s.id));
        pending.splice(pending.indexOf(s), 1);
      }
    }
    // Missing pallets create no stock; mark them closed with no pallet row.
    for (const s of scans.filter((x) => destOf.get(x.lotGroupId) === "missing")) {
      await db.update(receivingPalletScans).set({ status: "committed" }).where(eq(receivingPalletScans.id, s.id));
    }

    const summary: ConfirmedLineSummary = {
      palletCount: received.length,
      cartonsReceived: receivedCartons,
      cartonsMissing: countedCartons - receivedCartons,
      lots: summaryLots,
      inspectionCaseCount,
    };
    await db.insert(receivingLineCommits).values({ wrrItemId: ctx.line.id, idempotencyKey: key, result: summary as unknown as Record<string, unknown>, committedBy: userId });
    await reevaluateWrrCompletion(db, ctx.doc.id, userId);
    void tx;
    return { ok: true as const, replayed: false, message: LOOP_SUCCESS.lineConfirmed(receivedCartons), summary };
  }, (error) => {
    const pg = pgError(error);
    if (pg.code === "23505") {
      const c = pg.constraint ?? "";
      if (c.includes("one_active_per_location")) return fail("position_occupied");
      if (c.includes("pallet_id")) return fail("duplicate_pallet");
      if (c.includes("receiving_line_commits")) return fail("idempotency_key_conflict");
    }
    const m = pg.message;
    if (m.includes("stock_expiry_blocked")) return fail("expiry_blocks_storage");
    if (m.includes("expiry_acknowledgement")) return fail("expiry_acknowledgement_required");
    return null;
  });

  if (result.ok && !result.replayed) {
    // Best effort: the line is already committed, so a notification failure must
    // not turn the confirmed result into an error. Logged server-side only.
    try {
      if (quarantined) await emitQuarantineAlert(input.wrrItemId, `WRR ${input.wrrId}`);
    } catch (error) {
      console.error("Quarantine alert failed after receiving line commit", { wrrItemId: input.wrrItemId, message: pgError(error).message });
    }
    try {
      await emitLowStockAlerts();
    } catch (error) {
      console.error("Low-stock alert failed after receiving line commit", { wrrItemId: input.wrrItemId, message: pgError(error).message });
    }
  }
  return result;
}
