import { sql, type SQL } from "drizzle-orm";
import { requirePermission } from "@/lib/rbac/guard";
import type { AuthSession, RequestAuthorizationResolver } from "@/lib/rbac/session";
import { getProductivityAccess } from "./productivity-access";
import { getProductivityPeriodBounds, getProductivityShiftBounds, type ProductivityPeriod, type ProductivityShiftRange } from "./productivity-periods";

export type ProductivitySource<T> = {
  state: "ready" | "empty" | "unavailable" | "forbidden";
  data: T | null;
};
export type ProductivityLink = { id: string; label: string; href: string };
export type ProductivityQueue = { items: ProductivityLink[]; total: number };
export type ProductivityComparison = { current: number; previous: number };
export type ProductivityStockCount = ProductivityLink & { counted: number; total: number };
export type ProductivityZone = { zone: string; usedCbm: number; capacityCbm: number };
export type ProductivityAgeBucket = { label: string; lotCount: number };
export type ProductivityWidgetKey = "work-queue" | "shift-summary" | "actionable-alerts" | "period-comparison" | "inventory-aging" | "inspection-queue" | "stock-count-progress" | "location-occupancy";

/** A failed source stays distinct from an authorized source with no records. */
export async function productivitySource<T>(allowed: boolean, load: () => Promise<T>, isEmpty: (data: T) => boolean): Promise<ProductivitySource<T>> {
  if (!allowed) return { state: "forbidden", data: null };
  try {
    const data = await load();
    return { state: isEmpty(data) ? "empty" : "ready", data };
  } catch (error) {
    console.error("[dashboard productivity] source unavailable", error);
    return { state: "unavailable", data: null };
  }
}

type Row = Record<string, unknown>;
const numeric = (value: unknown) => Number(value ?? 0);
const capabilities = ["fifo_override.approve", "inspection.perform", "pick_list.read", "pick_list.execute", "dispatch.execute", "receiving.view", "reporting.read", "inventory.read", "items.read", "locations.read", "cycle_count.view"] as const;

async function readRows(query: SQL, userId: string, getSession: () => Promise<AuthSession | null>): Promise<Row[]> {
  const [{ withRlsTransaction }, { rlsPool }] = await Promise.all([
    import("@/lib/db/rls-transaction"), import("@/lib/db/rls-pool"),
  ]);
  const result = await withRlsTransaction({ pool: rlsPool, getAuthenticatedSession: getSession }, async (tx, session) => {
    if (session.userId !== userId || !tx.db) throw new Error("Dashboard session changed.");
    const scoped = tx.db as { execute(query: SQL): Promise<Row[]> };
    return scoped.execute(query);
  });
  if (result.kind !== "ok") throw new Error("Dashboard session unavailable.");
  return result.value;
}

function queue(rows: Row[], kind: "approval" | "inspection" | "discrepancy" | "pick", canPick: boolean, canDispatch: boolean): ProductivityQueue {
  return {
    total: numeric(rows[0]?.total),
    items: rows.map((row) => {
      const id = String(row.id);
      const label = String(row.label);
      const href = kind === "approval" ? `/approvals/${id}` : kind === "inspection" ? `/inspection/${id}`
        : kind === "discrepancy" ? `/receiving/${String(row.wrr_id)}`
        : (row.status === "allocated" || row.status === "for_picking") && canPick ? `/pick-lists/${id}/pick`
        : row.status === "for_dispatch" && canDispatch ? `/pick-lists/${id}/dispatch` : `/pick-lists/${id}/print`;
      return { id, label, href };
    }),
  };
}

/** Office-only caller supplies a request-local resolver. Every read runs with the caller's RLS claims. */
export async function getDashboardProductivity(resolver: RequestAuthorizationResolver, period: ProductivityPeriod, now = new Date(), shiftRange?: ProductivityShiftRange, requested?: readonly string[]) {
  const bounds = getProductivityPeriodBounds(period, now);
  const shiftBounds = shiftRange ? getProductivityShiftBounds(shiftRange, now) : { start: bounds.currentStart, end: bounds.currentEnd };
  const resolution = await resolver.getContext();
  const grants = resolution.kind === "authorized" ? await Promise.all(capabilities.map(async (capability) => ({
    capability, allowed: (await requirePermission(resolver, capability)).kind === "authorized",
  }))) : [];
  const access = getProductivityAccess(grants.filter((grant) => grant.allowed).map((grant) => grant.capability));
  const canPick = grants.some((grant) => grant.capability === "pick_list.execute" && grant.allowed);
  const canDispatch = grants.some((grant) => grant.capability === "dispatch.execute" && grant.allowed);
  const userId = resolution.kind === "authorized" ? resolution.context.userId : "";
  let sessionPromise: Promise<AuthSession | null> | undefined;
  const getSession = () => sessionPromise ??= import("@/lib/auth/get-authenticated-session").then((module) => module.getAuthenticatedSession());
  const read = (query: SQL) => readRows(query, userId, getSession);
  const nowIso = now.toISOString();
  const current = bounds.currentStart.toISOString();
  const previous = bounds.previousStart.toISOString();
  const previousEnd = bounds.previousEnd.toISOString();
  const end = bounds.currentEnd.toISOString();
  const wanted = (key: ProductivityWidgetKey) => requested === undefined || requested.includes(key);
  const queueWanted = wanted("work-queue") || wanted("shift-summary");
  const comparisonWanted = wanted("period-comparison") || (wanted("shift-summary") && !shiftRange);
  const skipped = <T>(): Promise<ProductivitySource<T>> => Promise.resolve({ state: "unavailable", data: null });
  const loadQueue = (allowed: boolean, query: SQL, kind: Parameters<typeof queue>[1]) =>
    productivitySource(allowed, async () => queue(await read(query), kind, canPick, canDispatch), (data) => data.total === 0);
  const loadComparison = (allowed: boolean, query: SQL) => productivitySource(allowed, async (): Promise<ProductivityComparison> => {
    const [row] = await read(query);
    return { current: numeric(row?.current_count), previous: numeric(row?.previous_count) };
  }, (data) => data.current === 0 && data.previous === 0);

  // Each source has its own transaction, so one database failure cannot poison the others.
  // Keep concurrent connections bounded for the Supabase transaction pooler.
  const jobs = [
    () => !queueWanted ? skipped<ProductivityQueue>() : loadQueue(access.approvals, sql`
      SELECT id, request_number AS label, count(*) OVER () AS total FROM approval_requests
      WHERE approval_type = 'fifo_override' AND status = 'pending' AND deleted_at IS NULL
        AND requester_user_id <> ${userId}::uuid AND expiry_at > ${nowIso}::timestamptz
      ORDER BY expiry_at, created_at LIMIT 8`, "approval"),
    () => !(queueWanted || wanted("inspection-queue")) ? skipped<ProductivityQueue>() : loadQueue(access.inspections, sql`
      SELECT id, 'Inspection ' || left(id::text, 8) AS label, count(*) OVER () AS total
      FROM inspection_cases WHERE status = 'open' ORDER BY opened_at, id LIMIT 8`, "inspection"),
    () => !(queueWanted || wanted("actionable-alerts")) ? skipped<ProductivityQueue>() : loadQueue(access.discrepancies, sql`
      SELECT d.id, w.id AS wrr_id, w.wrr_number AS label, count(*) OVER () AS total
      FROM receiving_discrepancies d JOIN wrr_documents w ON w.id = d.wrr_id
      WHERE d.status = 'open' ORDER BY d.created_at, d.id LIMIT 8`, "discrepancy"),
    () => !queueWanted ? skipped<ProductivityQueue>() : loadQueue(access.picks, sql`
      SELECT id, pick_list_number AS label, status, count(*) OVER () AS total FROM pick_lists
      WHERE status IN ('allocated', 'picked') AND deleted_at IS NULL ORDER BY created_at, id LIMIT 8`, "pick"),
    () => !wanted("actionable-alerts") ? skipped<ProductivityLink[]>() : productivitySource(access.lowStock, async (): Promise<ProductivityLink[]> => {
      const rows = await read(sql`
        SELECT i.id, i.code, i.name FROM items i
        LEFT JOIN lots l ON l.item_id = i.id LEFT JOIN lot_inventory_totals lit ON lit.lot_id = l.id
        WHERE i.min_reorder_level > 0
        GROUP BY i.id, i.code, i.name, i.min_reorder_level
        HAVING coalesce(sum(CASE WHEN l.status = 'available' THEN lit.qty_available ELSE 0 END), 0) < i.min_reorder_level
        ORDER BY coalesce(sum(CASE WHEN l.status = 'available' THEN lit.qty_available ELSE 0 END), 0), i.code LIMIT 8`);
      return rows.map((row) => ({ id: String(row.id), label: `${row.code} · ${row.name}`, href: `/inventory?tab=stock-view&q=${encodeURIComponent(String(row.code))}` }));
    }, (data) => data.length === 0),
    () => !wanted("actionable-alerts") ? skipped<ProductivityLink[]>() : productivitySource(access.approvals, async (): Promise<ProductivityLink[]> => {
      const rows = await read(sql`
        SELECT id, request_number AS label FROM approval_requests WHERE approval_type = 'fifo_override'
          AND status = 'pending' AND deleted_at IS NULL AND requester_user_id <> ${userId}::uuid
          AND expiry_at <= ${nowIso}::timestamptz ORDER BY expiry_at, id LIMIT 8`);
      return rows.map((row) => ({ id: String(row.id), label: String(row.label), href: `/approvals/${row.id}` }));
    }, (data) => data.length === 0),
    () => !comparisonWanted ? skipped<ProductivityComparison>() : loadComparison(access.receiving, sql`
      SELECT count(*) FILTER (WHERE confirmed_at >= (${current}::timestamptz AT TIME ZONE 'UTC') AND confirmed_at < (${end}::timestamptz AT TIME ZONE 'UTC')) AS current_count,
        count(*) FILTER (WHERE confirmed_at >= (${previous}::timestamptz AT TIME ZONE 'UTC') AND confirmed_at < (${previousEnd}::timestamptz AT TIME ZONE 'UTC')) AS previous_count
      FROM wrr_documents WHERE status = 'confirmed' AND confirmed_at >= (${previous}::timestamptz AT TIME ZONE 'UTC')`),
    () => !comparisonWanted ? skipped<ProductivityComparison>() : loadComparison(access.outgoing, sql`
      SELECT count(*) FILTER (WHERE completed_at >= (${current}::timestamptz AT TIME ZONE 'UTC') AND completed_at < (${end}::timestamptz AT TIME ZONE 'UTC')) AS current_count,
        count(*) FILTER (WHERE completed_at >= (${previous}::timestamptz AT TIME ZONE 'UTC') AND completed_at < (${previousEnd}::timestamptz AT TIME ZONE 'UTC')) AS previous_count
      FROM inventory_commitments c JOIN pick_lists p ON p.id = c.pick_list_id
      WHERE c.status = 'executed' AND p.status = 'dispatched' AND c.completed_at >= (${previous}::timestamptz AT TIME ZONE 'UTC')`),
    () => !wanted("inventory-aging") ? skipped<ProductivityAgeBucket[]>() : productivitySource(access.aging, async (): Promise<ProductivityAgeBucket[]> => {
      const rows = await read(sql`
        WITH first_receipt AS (
          SELECT l.lot_number, min(t.created_at) AS received_at FROM inventory_transactions t
          JOIN lots l ON l.id = t.lot_id WHERE t.movement_type = 'receiving' GROUP BY l.lot_number
        ), ages AS (
          SELECT l.id, floor(extract(epoch FROM ((${nowIso}::timestamptz AT TIME ZONE 'UTC') - r.received_at)) / 86400) AS days
          FROM lots l JOIN lot_inventory_totals t ON t.lot_id = l.id AND t.qty_remaining > 0
          LEFT JOIN first_receipt r ON r.lot_number = l.lot_number
        ) SELECT CASE WHEN days IS NULL OR days < 0 THEN 'Unknown' WHEN days <= 30 THEN '0–30 days'
          WHEN days <= 60 THEN '31–60 days' WHEN days <= 90 THEN '61–90 days' ELSE '91+ days' END AS label,
          count(*) AS lot_count FROM ages GROUP BY 1`);
      return rows.map((row) => ({ label: String(row.label), lotCount: numeric(row.lot_count) }));
    }, (data) => data.length === 0),
    () => !wanted("stock-count-progress") ? skipped<ProductivityStockCount[]>() : productivitySource(access.stockCounts, async (): Promise<ProductivityStockCount[]> => {
      const rows = await read(sql`
        SELECT s.id, s.count_number, count(l.id) FILTER (WHERE l.status <> 'uncounted') AS counted, count(l.id) AS total
        FROM cycle_count_sessions s LEFT JOIN cycle_count_lines l ON l.session_id = s.id
        WHERE s.status IN ('counting', 'submitted', 'rejected') GROUP BY s.id, s.count_number, s.created_at
        ORDER BY s.created_at DESC, s.id LIMIT 8`);
      return rows.map((row) => ({ id: String(row.id), label: String(row.count_number), href: `/inventory?tab=stock-count&count=${row.id}`, counted: numeric(row.counted), total: numeric(row.total) }));
    }, (data) => data.length === 0),
    () => !wanted("location-occupancy") ? skipped<ProductivityZone[]>() : productivitySource(access.occupancy, async (): Promise<ProductivityZone[]> => {
      const rows = await read(sql`
        WITH used AS (SELECT b.location_id, sum(CASE WHEN i.spq > 0 THEN b.qty_remaining::numeric / i.spq * i.volume_cbm ELSE 0 END) AS cbm,
          count(*) FILTER (WHERE b.qty_remaining > 0 AND (i.spq <= 0 OR i.volume_cbm IS NULL)) AS missing
          FROM lot_location_balances b JOIN lots l ON l.id = b.lot_id JOIN items i ON i.id = l.item_id GROUP BY b.location_id)
        SELECT loc.zone, coalesce(sum(used.cbm), 0) AS used, coalesce(sum(loc.max_cbm_capacity), 0) AS capacity,
          coalesce(sum(used.missing), 0) AS missing
        FROM locations loc LEFT JOIN used ON used.location_id = loc.id WHERE loc.is_active AND loc.location_type = 'storage'
        GROUP BY loc.zone ORDER BY loc.zone LIMIT 100`);
      if (rows.some((row) => numeric(row.missing) > 0)) throw new Error("Location volume is missing for some stock.");
      return rows.map((row) => ({ zone: String(row.zone), usedCbm: numeric(row.used), capacityCbm: numeric(row.capacity) }));
    }, (data) => data.length === 0),
  ] as const;
  const results: unknown[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < jobs.length) {
      const index = next++;
      results[index] = await jobs[index]();
    }
  }));
  const [approvals, inspections, discrepancies, picks] = results.slice(0, 4) as ProductivitySource<ProductivityQueue>[];
  const [lowStock, overdueApprovals] = results.slice(4, 6) as ProductivitySource<ProductivityLink[]>[];
  const [receiving, outgoing] = results.slice(6, 8) as ProductivitySource<ProductivityComparison>[];
  const [aging, stockCounts, occupancy] = results.slice(8) as [ProductivitySource<ProductivityAgeBucket[]>, ProductivitySource<ProductivityStockCount[]>, ProductivitySource<ProductivityZone[]>];
  const currentCount = (source: ProductivitySource<ProductivityComparison>): ProductivitySource<number> => ({ state: source.state, data: source.data?.current ?? null });
  const shiftCount = (allowed: boolean, query: SQL) => productivitySource(allowed, async () => {
    const [row] = await read(query);
    return numeric(row?.count);
  }, (count) => count === 0);
  const invalidShift = (allowed: boolean): ProductivitySource<number> => ({ state: allowed ? "unavailable" : "forbidden", data: null });
  let shiftReceiving: ProductivitySource<number>;
  let shiftOutgoing: ProductivitySource<number>;
  if (!wanted("shift-summary")) {
    shiftReceiving = { state: "unavailable", data: null };
    shiftOutgoing = { state: "unavailable", data: null };
  } else if (!shiftBounds) {
    shiftReceiving = invalidShift(access.receiving);
    shiftOutgoing = invalidShift(access.outgoing);
  } else if (!shiftRange) {
    shiftReceiving = currentCount(receiving);
    shiftOutgoing = currentCount(outgoing);
  } else {
    const start = shiftBounds.start.toISOString();
    const shiftEnd = shiftBounds.end.toISOString();
    [shiftReceiving, shiftOutgoing] = await Promise.all([
      shiftCount(access.receiving, sql`SELECT count(*) AS count FROM wrr_documents WHERE status = 'confirmed'
        AND confirmed_at >= (${start}::timestamptz AT TIME ZONE 'UTC') AND confirmed_at < (${shiftEnd}::timestamptz AT TIME ZONE 'UTC')`),
      shiftCount(access.outgoing, sql`SELECT count(*) AS count FROM inventory_commitments c JOIN pick_lists p ON p.id = c.pick_list_id
        WHERE c.status = 'executed' AND p.status = 'dispatched' AND c.completed_at >= (${start}::timestamptz AT TIME ZONE 'UTC')
          AND c.completed_at < (${shiftEnd}::timestamptz AT TIME ZONE 'UTC')`),
    ]);
  }
  return {
    bounds,
    shiftBounds,
    queue: { approvals, inspections, discrepancies, picks },
    alerts: { lowStock, overdueApprovals },
    summary: { receiving: shiftReceiving, outgoing: shiftOutgoing, unresolved: {
      approvals: approvals.data?.total ?? null, inspections: inspections.data?.total ?? null,
      discrepancies: discrepancies.data?.total ?? null, picks: picks.data?.total ?? null,
    } },
    comparison: { receiving, outgoing },
    warehouse: { aging, stockCounts, occupancy },
  };
}

export type DashboardProductivity = Awaited<ReturnType<typeof getDashboardProductivity>>;
