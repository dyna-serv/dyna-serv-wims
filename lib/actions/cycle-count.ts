"use server";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { and, eq, gt, sql } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { cycleCountEvents, cycleCountLines, cycleCountSessions } from "@/lib/db/schema/cycle_count";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { lots } from "@/lib/db/schema/lots";
import { inventoryTransactions } from "@/lib/db/schema/transactions";

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };

type DbLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
  execute: (...args: any[]) => Promise<any>;
};

function resultRows(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  const rows = (value as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [];
}

type Result = { ok: true; sessionId?: string; countNumber?: string } | { ok: false; reason: string; sessionId?: string };

const POSTGRES_INTEGER_MAX = 2_147_483_647;

class CycleCountPostAbort extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "CycleCountPostAbort";
  }
}

function countNumber(): string {
  return `CC-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export async function createCycleCount(
  resolver: RequestAuthorizationResolver,
  locationId: string,
  idempotencyKey: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<Result> {
  const perm = await requirePermission(resolver, "cycle_count.create");
  if (perm.kind !== "authorized" || !locationId || !idempotencyKey) return { ok: false, reason: "forbidden" };
  const locationReadPerm = await requirePermission(resolver, "locations.read");
  if (locationReadPerm.kind !== "authorized" || locationReadPerm.context.userId !== perm.context.userId) {
    return { ok: false, reason: "forbidden" };
  }

  const userId = perm.context.userId;
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const existing = await db.select({ id: cycleCountSessions.id, countNumber: cycleCountSessions.countNumber })
      .from(cycleCountSessions).where(eq(cycleCountSessions.idempotencyKey, idempotencyKey)).limit(1);
    if (existing[0]) return { ok: true as const, sessionId: existing[0].id, countNumber: existing[0].countNumber };

    // Serialize creation per location without requesting UPDATE privileges on
    // the location row. The partial unique index below remains the database
    // backstop if another writer bypasses this action.
    await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${locationId}::text, 0))`);
    const location = await db.select({ id: locations.id }).from(locations)
      .where(and(eq(locations.id, locationId), eq(locations.isActive, true))).limit(1);
    if (!location[0]) return { ok: false as const, reason: "location_not_found" };
    const activeSession = await db.select({ id: cycleCountSessions.id }).from(cycleCountSessions)
      .where(and(eq(cycleCountSessions.locationId, locationId), sql`${cycleCountSessions.status} IN ('counting','submitted','rejected')`)).limit(1);
    if (activeSession[0]) return { ok: false as const, reason: "active_count_exists", sessionId: activeSession[0].id };

    const stockRows = await db.select({
      balanceId: lotLocationBalances.id,
      itemId: items.id,
      lotId: lots.id,
      locationId: locations.id,
      systemQty: lotLocationBalances.qtyRemaining,
      balanceVersion: lotLocationBalances.version,
      spq: items.spq,
    }).from(lotLocationBalances)
      .innerJoin(lots, eq(lots.id, lotLocationBalances.lotId))
      .innerJoin(items, eq(items.id, lots.itemId))
      .innerJoin(locations, eq(locations.id, lotLocationBalances.locationId))
      .where(and(eq(lotLocationBalances.locationId, locationId), gt(lotLocationBalances.qtyRemaining, 0)));
    if (stockRows.length === 0) return { ok: false as const, reason: "no_stock_at_location" };

    const [session] = await db.insert(cycleCountSessions).values({
      countNumber: countNumber(), locationId, createdByUserId: userId, idempotencyKey,
    }).returning({ id: cycleCountSessions.id, countNumber: cycleCountSessions.countNumber });
    const allocationRows = resultRows(await db.execute(sql`
      WITH removed AS (
        SELECT pallet_content_id, location_id, sum(cartons)::int cartons
        FROM (
          SELECT pallet_content_id, location_id, cartons_removed AS cartons FROM public.pallet_allocation_movements
          UNION ALL
          SELECT source_pallet_content_id, source_location_id, carton_count FROM public.inbound_pallet_disposition_movements
        ) movement_rows GROUP BY pallet_content_id, location_id
      ), counted AS (
        SELECT pallet_location_allocation_id, sum(cartons_delta)::int cartons
        FROM public.pallet_count_adjustments GROUP BY pallet_location_allocation_id
      )
      SELECT pla.id allocation_id, pla.pallet_uuid pallet_uuid, p.pallet_id,
        pla.pallet_content_id, pla.lot_id, pla.location_id, pla.spq_snapshot,
        pla.carton_count - coalesce(r.cartons,0) + coalesce(c.cartons,0) cartons,
        pla.quantity - coalesce(r.cartons,0) * pla.spq_snapshot + coalesce(c.cartons,0) * pla.spq_snapshot quantity
      FROM public.pallet_location_allocations pla
      JOIN public.pallets p ON p.id=pla.pallet_uuid AND p.status='active' AND p.handling_unit_type='pallet'
      LEFT JOIN removed r ON r.pallet_content_id=pla.pallet_content_id AND r.location_id=pla.location_id
      LEFT JOIN counted c ON c.pallet_location_allocation_id=pla.id
      WHERE pla.location_id=${locationId}
      ORDER BY pla.id
    `));
    const rowsByBalance = new Map<string, Array<Record<string, unknown>>>();
    for (const row of allocationRows) {
      const balance = stockRows.find((candidate: any) => candidate.lotId === row.lot_id && candidate.locationId === row.location_id);
      if (Number(row.cartons) < 0 || Number(row.quantity) < 0) return { ok: false as const, reason: "pallet_stock_invalid" };
      if (!balance) continue;
      const list = rowsByBalance.get(balance.balanceId) ?? [];
      list.push(row);
      rowsByBalance.set(balance.balanceId, list);
    }
    const countLines = [] as Array<Record<string, unknown>>;
    for (const balance of stockRows as Array<any>) {
      const allocations = rowsByBalance.get(balance.balanceId) ?? [];
      const palletUnits = allocations.reduce((sum, row) => sum + Number(row.quantity), 0);
      if (palletUnits > Number(balance.systemQty)) return { ok: false as const, reason: "pallet_stock_exceeds_balance" };
      for (const row of allocations) countLines.push({
        sessionId: session.id, balanceId: balance.balanceId, itemId: balance.itemId, lotId: balance.lotId,
        locationId: balance.locationId, systemQty: Number(row.quantity), balanceVersion: Number(balance.balanceVersion),
        lineKind: "pallet", sourcePalletId: String(row.pallet_uuid), palletLocationAllocationId: String(row.allocation_id),
        palletContentId: String(row.pallet_content_id), systemCartons: Number(row.cartons), spqSnapshot: Number(row.spq_snapshot),
      });
      const looseQty = Number(balance.systemQty) - palletUnits;
      if (looseQty > 0) countLines.push({
        sessionId: session.id, balanceId: balance.balanceId, itemId: balance.itemId, lotId: balance.lotId,
        locationId: balance.locationId, systemQty: looseQty, balanceVersion: Number(balance.balanceVersion), lineKind: "loose",
        spqSnapshot: Number(balance.spq),
      });
    }
    if (countLines.length > 0) await db.insert(cycleCountLines).values(countLines as any);
    return { ok: true as const, sessionId: session.id, countNumber: session.countNumber };
  });
  return result.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : result.value;
}

export async function recordCycleCount(
  resolver: RequestAuthorizationResolver,
  sessionId: string,
  lineId: string,
  countedQty: number,
  note?: string,
  zeroConfirmed = false,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  countedCartons?: number,
): Promise<Result> {
  const perm = await requirePermission(resolver, "cycle_count.count");
  if (perm.kind !== "authorized" || !Number.isSafeInteger(countedQty) || countedQty < 0) return { ok: false, reason: "invalid_count" };
  if (countedQty > POSTGRES_INTEGER_MAX) return { ok: false, reason: "count_exceeds_limit" };
  if (countedQty === 0 && !zeroConfirmed) return { ok: false, reason: "zero_confirmation_required" };
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const [session] = await db.select({ status: cycleCountSessions.status }).from(cycleCountSessions).where(eq(cycleCountSessions.id, sessionId)).for("update").limit(1);
    const [line] = await db.select({ id: cycleCountLines.id, itemId: cycleCountLines.itemId, systemQty: cycleCountLines.systemQty, lineKind: cycleCountLines.lineKind, spqSnapshot: cycleCountLines.spqSnapshot }).from(cycleCountLines)
      .where(and(eq(cycleCountLines.id, lineId), eq(cycleCountLines.sessionId, sessionId))).limit(1);
    if (!session || !line) return { ok: false as const, reason: "not_found" };
    if (session.status !== "counting" && session.status !== "rejected") return { ok: false as const, reason: "invalid_status" };
    const [item] = line.lineKind === "loose" && countedCartons !== undefined && line.spqSnapshot == null
      ? await db.select({ spq: items.spq }).from(items).where(eq(items.id, line.itemId)).limit(1)
      : [];
    const spq = Number(line.spqSnapshot ?? item?.spq ?? 1);
    if (line.lineKind === "loose" && countedCartons !== undefined && (!Number.isSafeInteger(countedCartons) || countedCartons < 0 || countedQty >= spq)) {
      return { ok: false as const, reason: "invalid_count" };
    }
    const physicalQty = line.lineKind === "pallet" ? countedQty * Number(line.spqSnapshot)
      : countedCartons === undefined ? countedQty : countedCartons * spq + countedQty;
    if (!Number.isSafeInteger(physicalQty) || physicalQty > POSTGRES_INTEGER_MAX) return { ok: false as const, reason: "count_exceeds_limit" };
    const variance = physicalQty - Number(line.systemQty);
    if (variance > 0 && !note?.trim()) return { ok: false as const, reason: "surplus_explanation_required", sessionId };
    await db.update(cycleCountLines).set({ countedQty: physicalQty, countedCartons: line.lineKind === "pallet" || countedCartons !== undefined ? (line.lineKind === "pallet" ? countedQty : countedCartons) : null, variance, status: "counted", countedByUserId: perm.context.userId, countedAt: new Date(), updatedAt: new Date() })
      .where(eq(cycleCountLines.id, lineId));
    await db.insert(cycleCountEvents).values({ sessionId, lineId, eventType: "counted", countedQty: physicalQty, note: note?.trim() || null, actorUserId: perm.context.userId });
    return { ok: true as const };
  });
  return result.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : result.value;
}

export async function submitCycleCount(resolver: RequestAuthorizationResolver, sessionId: string, missingLinesConfirmed = false, rlsDeps: RlsTransactionDeps = defaultRlsDeps): Promise<Result> {
  const perm = await requirePermission(resolver, "cycle_count.count");
  if (perm.kind !== "authorized") return { ok: false, reason: "forbidden" };
  if (!missingLinesConfirmed) return { ok: false, reason: "missing_lines_confirmation_required", sessionId };
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const [session] = await db.select({ status: cycleCountSessions.status }).from(cycleCountSessions).where(eq(cycleCountSessions.id, sessionId)).for("update").limit(1);
    const openLines = await db.select({ id: cycleCountLines.id }).from(cycleCountLines).where(and(eq(cycleCountLines.sessionId, sessionId), eq(cycleCountLines.status, "uncounted")));
    if (!session) return { ok: false as const, reason: "not_found" };
    if (session.status !== "counting" && session.status !== "rejected" || openLines.length > 0) return { ok: false as const, reason: openLines.length > 0 ? "uncounted_lines" : "invalid_status" };
    await db.update(cycleCountSessions).set({ status: "submitted", submittedByUserId: perm.context.userId, version: sql`${cycleCountSessions.version} + 1`, updatedAt: new Date() }).where(and(eq(cycleCountSessions.id, sessionId)));
    await db.insert(cycleCountEvents).values({ sessionId, eventType: "submitted", note: "Count submitted for Supervisor review.", actorUserId: perm.context.userId });
    return { ok: true as const };
  });
  return result.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : result.value;
}

export async function requestCycleCountRecount(
  resolver: RequestAuthorizationResolver,
  sessionId: string,
  lineId: string,
  reason: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<Result> {
  const perm = await requirePermission(resolver, "cycle_count.review");
  if (perm.kind !== "authorized" || !reason.trim()) return { ok: false, reason: "recount_reason_required" };
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const [session] = await db.select({ status: cycleCountSessions.status }).from(cycleCountSessions).where(eq(cycleCountSessions.id, sessionId)).for("update").limit(1);
    const [line] = await db.select({ id: cycleCountLines.id }).from(cycleCountLines)
      .where(and(eq(cycleCountLines.id, lineId), eq(cycleCountLines.sessionId, sessionId))).limit(1);
    if (!session || !line) return { ok: false as const, reason: "not_found" };
    if (session.status !== "submitted") return { ok: false as const, reason: "invalid_status" };
    await db.update(cycleCountLines).set({ countedQty: null, countedCartons: null, variance: null, status: "uncounted", countedByUserId: null, countedAt: null, updatedAt: new Date() })
      .where(eq(cycleCountLines.id, lineId));
    await db.update(cycleCountSessions).set({ status: "rejected", rejectionReason: reason.trim().slice(0, 1000), version: sql`${cycleCountSessions.version} + 1`, updatedAt: new Date() })
      .where(and(eq(cycleCountSessions.id, sessionId), eq(cycleCountSessions.status, "submitted")));
    await db.insert(cycleCountEvents).values({ sessionId, lineId, eventType: "recount_requested", note: reason.trim().slice(0, 1000), actorUserId: perm.context.userId });
    return { ok: true as const, sessionId };
  });
  return result.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : result.value;
}

export async function approveCycleCount(resolver: RequestAuthorizationResolver, sessionId: string, rlsDeps: RlsTransactionDeps = defaultRlsDeps): Promise<Result> {
  const perm = await requirePermission(resolver, "cycle_count.review");
  if (perm.kind !== "authorized") return { ok: false, reason: "forbidden" };
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const [session] = await db.select({ status: cycleCountSessions.status, createdByUserId: cycleCountSessions.createdByUserId }).from(cycleCountSessions).where(eq(cycleCountSessions.id, sessionId)).limit(1);
    if (!session) return { ok: false as const, reason: "not_found" };
    if (session.createdByUserId === perm.context.userId) return { ok: false as const, reason: "self_approval" };
    if (session.status !== "submitted") return { ok: false as const, reason: "invalid_status" };
    await db.update(cycleCountSessions).set({ status: "approved", approvedByUserId: perm.context.userId, version: sql`${cycleCountSessions.version} + 1`, updatedAt: new Date() }).where(and(eq(cycleCountSessions.id, sessionId), eq(cycleCountSessions.status, "submitted")));
    return { ok: true as const };
  });
  return result.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : result.value;
}

export async function rejectCycleCount(resolver: RequestAuthorizationResolver, sessionId: string, reason: string, rlsDeps: RlsTransactionDeps = defaultRlsDeps): Promise<Result> {
  const perm = await requirePermission(resolver, "cycle_count.review");
  if (perm.kind !== "authorized") return { ok: false, reason: "forbidden" };
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const [session] = await db.select({ status: cycleCountSessions.status }).from(cycleCountSessions).where(eq(cycleCountSessions.id, sessionId)).limit(1);
    if (!session) return { ok: false as const, reason: "not_found" };
    if (session.status !== "submitted") return { ok: false as const, reason: "invalid_status" };
    const rejectionReason = reason.trim().slice(0, 1000) || "Recount required.";
    await db.update(cycleCountSessions).set({ status: "rejected", rejectionReason, version: sql`${cycleCountSessions.version} + 1`, updatedAt: new Date() }).where(and(eq(cycleCountSessions.id, sessionId), eq(cycleCountSessions.status, "submitted")));
    await db.insert(cycleCountEvents).values({ sessionId, eventType: "rejected", note: rejectionReason, actorUserId: perm.context.userId });
    return { ok: true as const };
  });
  return result.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : result.value;
}

export async function postCycleCount(resolver: RequestAuthorizationResolver, sessionId: string, rlsDeps: RlsTransactionDeps = defaultRlsDeps): Promise<Result> {
  const perm = await requirePermission(resolver, "cycle_count.post");
  if (perm.kind !== "authorized") return { ok: false, reason: "forbidden" };
  let result;
  try {
    result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const [session] = await db.select({ status: cycleCountSessions.status, countNumber: cycleCountSessions.countNumber }).from(cycleCountSessions).where(eq(cycleCountSessions.id, sessionId)).for("update").limit(1);
    const lines = await db.select().from(cycleCountLines).where(eq(cycleCountLines.sessionId, sessionId));
    if (!session) return { ok: false as const, reason: "not_found" };
    if (session.status === "posted") return { ok: true as const };
    if (session.status !== "approved") return { ok: false as const, reason: "invalid_status" };
    const groups = new Map<string, any[]>();
    for (const line of (lines as any[]).sort((a, b) => String(a.balanceId).localeCompare(String(b.balanceId))
      || String(a.palletLocationAllocationId ?? "").localeCompare(String(b.palletLocationAllocationId ?? "")))) {
      const group = groups.get(line.balanceId) ?? [];
      group.push(line);
      groups.set(line.balanceId, group);
    }
    for (const [balanceId, balanceLines] of groups) {
      const [balance] = await db.select({ qtyRemaining: lotLocationBalances.qtyRemaining, qtyCommitted: lotLocationBalances.qtyCommitted, version: lotLocationBalances.version })
        .from(lotLocationBalances).where(eq(lotLocationBalances.id, balanceId)).for("update").limit(1);
      if (!balance || balanceLines.some((line) => Number(balance.version) !== Number(line.balanceVersion))) throw new CycleCountPostAbort("stale_snapshot");
      if (balanceLines.some((line) => line.countedQty == null)) throw new CycleCountPostAbort("uncounted_lines");
      const variance = balanceLines.reduce((sum, line) => sum + Number(line.variance ?? 0), 0);
      if (Number(balance.qtyRemaining) + variance < Number(balance.qtyCommitted)) throw new CycleCountPostAbort("below_committed");

      for (const line of balanceLines.filter((row) => row.lineKind === "pallet")) {
        const [allocation] = resultRows(await db.execute(sql`
          SELECT pla.carton_count - COALESCE(m.removed,0) + COALESCE(c.adjusted,0) AS current_cartons,
            pla.spq_snapshot, pla.pallet_uuid, pla.pallet_content_id, pla.location_id
          FROM public.pallet_location_allocations pla
          LEFT JOIN (SELECT pallet_content_id, location_id, sum(cartons)::int removed FROM (
            SELECT pallet_content_id, location_id, cartons_removed AS cartons FROM public.pallet_allocation_movements
            UNION ALL
            SELECT source_pallet_content_id, source_location_id, carton_count FROM public.inbound_pallet_disposition_movements
          ) movement_rows GROUP BY pallet_content_id, location_id) m
            ON m.pallet_content_id=pla.pallet_content_id AND m.location_id=pla.location_id
          LEFT JOIN (SELECT pallet_location_allocation_id, sum(cartons_delta)::int adjusted
            FROM public.pallet_count_adjustments GROUP BY pallet_location_allocation_id) c
            ON c.pallet_location_allocation_id=pla.id
          WHERE pla.id=${line.palletLocationAllocationId} FOR UPDATE OF pla
        `));
        if (!allocation || Number(allocation.current_cartons) !== Number(line.systemCartons)
          || Number(allocation.spq_snapshot) !== Number(line.spqSnapshot)
          || String(allocation.pallet_uuid) !== String(line.sourcePalletId)
          || String(allocation.pallet_content_id) !== String(line.palletContentId)
          || String(allocation.location_id) !== String(line.locationId)) throw new CycleCountPostAbort("stale_pallet_snapshot");
        const [reservation] = resultRows(await db.execute(sql`
          SELECT COALESCE(sum(GREATEST(pa.cartons_reserved - pa.cartons_released,0)),0)::int AS reserved_cartons
          FROM public.pallet_pick_allocations pa
          WHERE pa.pallet_content_id=${line.palletContentId} AND pa.source_location_id=${line.locationId}
            AND pa.status IN ('reserved','picked','short')
        `));
        if (Number(line.countedCartons) < Number(reservation?.reserved_cartons ?? 0)) throw new CycleCountPostAbort("below_committed");
        const cartonsDelta = Number(line.countedCartons) - Number(line.systemCartons);
        if (cartonsDelta !== 0) await db.execute(sql`
          INSERT INTO public.pallet_count_adjustments
            (cycle_count_line_id,cycle_count_session_id,pallet_location_allocation_id,pallet_content_id,pallet_id,location_id,cartons_delta,quantity_delta,spq_snapshot,actor_user_id)
          VALUES (${line.id},${sessionId},${line.palletLocationAllocationId},${line.palletContentId},${line.sourcePalletId},${line.locationId},${cartonsDelta},${Number(line.variance)},${Number(line.spqSnapshot)},${perm.context.userId})
        `);
      }

      const updatedBalance = await db.update(lotLocationBalances).set({ qtyRemaining: sql`${lotLocationBalances.qtyRemaining} + ${variance}`, version: sql`${lotLocationBalances.version} + 1`, updatedAt: new Date() }).where(and(eq(lotLocationBalances.id, balanceId), eq(lotLocationBalances.version, balance.version))).returning({ id: lotLocationBalances.id });
      if (!updatedBalance[0]) throw new CycleCountPostAbort("stale_snapshot");
      if (variance !== 0) {
        const firstLine = balanceLines[0];
        const [lot] = await db.select({ flowType: lots.flowType }).from(lots).where(eq(lots.id, firstLine.lotId)).limit(1);
        const suffix = String([...groups.keys()].indexOf(balanceId) + 1).padStart(4, "0");
        await db.insert(inventoryTransactions).values({ transactionNumber: `${session.countNumber}-${suffix}`, lotId: firstLine.lotId, itemId: firstLine.itemId, movementType: "inventory_reconciliation", fromLocationId: variance < 0 ? firstLine.locationId : null, toLocationId: variance > 0 ? firstLine.locationId : null, qty: Math.abs(variance), flowType: lot.flowType, cycleCountSessionId: sessionId, performedByUserId: perm.context.userId });
      }
      await db.update(cycleCountLines).set({ status: "posted", updatedAt: new Date() })
        .where(and(eq(cycleCountLines.sessionId, sessionId), eq(cycleCountLines.balanceId, balanceId)));
    }
    await db.update(cycleCountSessions).set({ status: "posted", postedByUserId: perm.context.userId, version: sql`${cycleCountSessions.version} + 1`, updatedAt: new Date() }).where(and(eq(cycleCountSessions.id, sessionId), eq(cycleCountSessions.status, "approved")));
    return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof CycleCountPostAbort) return { ok: false, reason: error.reason };
    throw error;
  }
  return result.kind === "unauthenticated" ? { ok: false, reason: "forbidden" } : result.value;
}

/* eslint-enable @typescript-eslint/no-explicit-any */
