/* eslint-disable @typescript-eslint/no-explicit-any */
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { cycleCountEvents, cycleCountLines, cycleCountSessions } from "@/lib/db/schema/cycle_count";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { lots } from "@/lib/db/schema/lots";
import { pallets } from "@/lib/db/schema/pallets";
import { userProfiles } from "@/lib/db/schema/rbac";
import { displayLocationLabel } from "@/lib/location-map/label";

export type DbLike = { select: (...args: any[]) => any; execute: (...args: any[]) => any };

export type CycleCountSessionRow = {
  id: string;
  countNumber: string;
  locationId: string;
  locationLabel: string | null;
  status: string;
  snapshotAt: Date;
  createdAt: Date;
  createdByUserId: string;
  countedByName: string | null;
  lineCount: number;
  countedLineCount: number;
  totalVariance: number;
  varianceLineCount: number;
  palletCount: number;
  details: Array<{ palletId: string | null; itemCode: string; itemName: string; lotNumber: string; lineKind: string; systemCartons: number | null; countedCartons: number | null; systemQty: number; countedQty: number | null; variance: number | null }>;
};

export type CycleCountLineRow = {
  id: string;
  sessionId: string;
  balanceId: string;
  itemId: string;
  itemCode: string;
  customerItemCode: string | null;
  itemName: string;
  itemDescription: string | null;
  uom: string;
  lotId: string;
  lotNumber: string;
  locationId: string;
  locationLabel: string | null;
  lineKind: string;
  palletId: string | null;
  systemCartons: number | null;
  countedCartons: number | null;
  spqSnapshot: number | null;
  systemQty: number | null;
  countedQty: number | null;
  variance: number | null;
  status: string;
};

export async function listCycleCountSessions(db: DbLike): Promise<CycleCountSessionRow[]> {
  const rows = await db.select({
    id: cycleCountSessions.id,
    countNumber: cycleCountSessions.countNumber,
    locationId: cycleCountSessions.locationId,
    locationLabel: locations.label,
    status: cycleCountSessions.status,
    snapshotAt: cycleCountSessions.snapshotAt,
    createdAt: cycleCountSessions.createdAt,
    createdByUserId: cycleCountSessions.createdByUserId,
    countedByName: userProfiles.displayName,
    lineCount: cycleCountLines.id,
  }).from(cycleCountSessions)
    .innerJoin(locations, eq(locations.id, cycleCountSessions.locationId))
    .leftJoin(userProfiles, eq(userProfiles.id, cycleCountSessions.createdByUserId))
    .leftJoin(cycleCountLines, eq(cycleCountLines.sessionId, cycleCountSessions.id))
    .orderBy(desc(cycleCountSessions.createdAt));

  const grouped = new Map<string, CycleCountSessionRow>();
  for (const row of rows as Array<any>) {
    const existing = grouped.get(row.id) ?? {
      id: row.id, countNumber: row.countNumber, locationId: row.locationId, locationLabel: displayLocationLabel(row.locationLabel),
      status: row.status, snapshotAt: row.snapshotAt, createdAt: row.createdAt, createdByUserId: row.createdByUserId,
      countedByName: row.countedByName,
      lineCount: 0, countedLineCount: 0, totalVariance: 0, varianceLineCount: 0, palletCount: 0, details: [],
    };
    if (row.lineCount) existing.lineCount += 1;
    grouped.set(row.id, existing);
  }

  for (const session of grouped.values()) {
    const lines = await db.select({ status: cycleCountLines.status, variance: cycleCountLines.variance })
      .from(cycleCountLines).where(eq(cycleCountLines.sessionId, session.id));
    session.countedLineCount = lines.filter((line: any) => line.status !== "uncounted").length;
    const palletLines = await db.select({ palletId: cycleCountLines.sourcePalletId }).from(cycleCountLines).where(eq(cycleCountLines.sessionId, session.id));
    session.palletCount = new Set(palletLines.map((line: any) => line.palletId).filter(Boolean)).size;
    const canReviewVariance = !["counting", "rejected"].includes(session.status);
    session.totalVariance = canReviewVariance ? lines.reduce((sum: number, line: any) => sum + Math.abs(Number(line.variance ?? 0)), 0) : 0;
    session.varianceLineCount = canReviewVariance ? lines.filter((line: any) => Number(line.variance ?? 0) !== 0).length : 0;
  }
  const sessionIds = [...grouped.keys()];
  const detailRows = sessionIds.length === 0 ? [] : await db.select({
    sessionId: cycleCountLines.sessionId,
    palletId: pallets.palletId,
    itemCode: items.code,
    itemName: items.name,
    lotNumber: lots.lotNumber,
    lineKind: cycleCountLines.lineKind,
    systemCartons: cycleCountLines.systemCartons,
    countedCartons: cycleCountLines.countedCartons,
    systemQty: cycleCountLines.systemQty,
    countedQty: cycleCountLines.countedQty,
    variance: cycleCountLines.variance,
  }).from(cycleCountLines).innerJoin(items, eq(items.id, cycleCountLines.itemId))
    .innerJoin(lots, eq(lots.id, cycleCountLines.lotId)).leftJoin(pallets, eq(pallets.id, cycleCountLines.sourcePalletId))
    .where(inArray(cycleCountLines.sessionId, sessionIds)).orderBy(asc(items.code), asc(lots.lotNumber));
  for (const row of detailRows as Array<any>) grouped.get(row.sessionId)?.details.push(row);
  return [...grouped.values()];
}

export async function getCycleCountSession(db: DbLike, sessionId: string) {
  const [session] = await db.select({
    id: cycleCountSessions.id,
    countNumber: cycleCountSessions.countNumber,
    locationId: cycleCountSessions.locationId,
    locationLabel: locations.label,
    status: cycleCountSessions.status,
    snapshotAt: cycleCountSessions.snapshotAt,
    createdByUserId: cycleCountSessions.createdByUserId,
    counterName: userProfiles.displayName,
  }).from(cycleCountSessions).innerJoin(locations, eq(locations.id, cycleCountSessions.locationId))
    .leftJoin(userProfiles, eq(userProfiles.id, cycleCountSessions.createdByUserId))
    .where(eq(cycleCountSessions.id, sessionId)).limit(1);
  if (!session) return null;

  const lines = await db.select({
    id: cycleCountLines.id,
    sessionId: cycleCountLines.sessionId,
    balanceId: cycleCountLines.balanceId,
    itemId: cycleCountLines.itemId,
    itemCode: items.code,
    customerItemCode: items.customerItemCode,
    itemName: items.name,
    itemDescription: items.description,
    uom: items.uom,
    lotId: cycleCountLines.lotId,
    lotNumber: lots.lotNumber,
    locationId: cycleCountLines.locationId,
    locationLabel: locations.label,
    lineKind: cycleCountLines.lineKind,
    palletId: pallets.palletId,
    systemCartons: cycleCountLines.systemCartons,
    countedCartons: cycleCountLines.countedCartons,
    spqSnapshot: sql<number | null>`coalesce(${cycleCountLines.spqSnapshot}, ${items.spq})`,
    systemQty: cycleCountLines.systemQty,
    countedQty: cycleCountLines.countedQty,
    variance: cycleCountLines.variance,
    status: cycleCountLines.status,
  }).from(cycleCountLines)
    .innerJoin(items, eq(items.id, cycleCountLines.itemId))
    .innerJoin(lots, eq(lots.id, cycleCountLines.lotId))
    .innerJoin(locations, eq(locations.id, cycleCountLines.locationId))
    .leftJoin(pallets, eq(pallets.id, cycleCountLines.sourcePalletId))
    .where(eq(cycleCountLines.sessionId, sessionId)).orderBy(asc(items.code), asc(lots.lotNumber), asc(pallets.palletId));
  const events = await db.select({ eventType: cycleCountEvents.eventType, rawValue: cycleCountEvents.rawValue, note: cycleCountEvents.note, createdAt: cycleCountEvents.createdAt })
    .from(cycleCountEvents).where(eq(cycleCountEvents.sessionId, sessionId)).orderBy(desc(cycleCountEvents.createdAt));
  return {
    session: { ...session, locationLabel: displayLocationLabel(session.locationLabel) },
    lines: (lines as CycleCountLineRow[]).map((line) => ({ ...line, locationLabel: displayLocationLabel(line.locationLabel) })),
    events,
  };
}

export async function listCountLocations(db: DbLike) {
  const rows = await db.select({
    id: locations.id,
    label: locations.label,
    zone: locations.zone,
    rack: locations.rack,
    level: locations.level,
    position: locations.position,
    stockLineCount: sql<number>`coalesce((select count(*)::int from ${lotLocationBalances} where ${lotLocationBalances.locationId} = ${locations.id} and ${lotLocationBalances.qtyRemaining} > 0), 0)`,
    activeSessionCount: sql<number>`coalesce((select count(*)::int from ${cycleCountSessions} where ${cycleCountSessions.locationId} = ${locations.id} and ${cycleCountSessions.status} in ('counting', 'submitted', 'rejected')), 0)`,
    activeSessionId: sql<string | null>`(select ${cycleCountSessions.id} from ${cycleCountSessions} where ${cycleCountSessions.locationId} = ${locations.id} and ${cycleCountSessions.status} in ('counting', 'submitted', 'rejected') order by ${cycleCountSessions.createdAt} desc limit 1)`,
    lastCountAt: sql<Date | null>`(select max(${cycleCountSessions.createdAt}) from ${cycleCountSessions} where ${cycleCountSessions.locationId} = ${locations.id})`,
    recordedCartons: sql<number>`coalesce((select sum(${lotLocationBalances.qtyRemaining}::numeric / nullif(${items.spq}, 0)) from ${lotLocationBalances} inner join ${lots} on ${lots.id} = ${lotLocationBalances.lotId} inner join ${items} on ${items.id} = ${lots.itemId} where ${lotLocationBalances.locationId} = ${locations.id} and ${lotLocationBalances.qtyRemaining} > 0), 0)`,
    activePalletCount: sql<number>`coalesce((select count(distinct pla.pallet_uuid)::int from public.pallet_location_allocations pla join public.pallets p on p.id = pla.pallet_uuid and p.status = 'active' and p.handling_unit_type = 'pallet' left join (select pallet_content_id, location_id, sum(cartons)::int cartons from (select pallet_content_id, location_id, cartons_removed AS cartons from public.pallet_allocation_movements union all select source_pallet_content_id, source_location_id, carton_count from public.inbound_pallet_disposition_movements) pallet_moves group by pallet_content_id, location_id) pm on pm.pallet_content_id = pla.pallet_content_id and pm.location_id = pla.location_id left join (select pallet_location_allocation_id, sum(cartons_delta)::int cartons from public.pallet_count_adjustments group by pallet_location_allocation_id) ca on ca.pallet_location_allocation_id = pla.id where pla.location_id = ${locations.id} and pla.carton_count - coalesce(pm.cartons, 0) + coalesce(ca.cartons, 0) > 0), 0)`,
  })
    .from(locations)
    .where(eq(locations.isActive, true))
    .orderBy(asc(locations.zone), asc(locations.label)) as Array<{
      id: string;
      label: string | null;
      zone: string;
      rack: string | null;
      level: string | null;
      position: string | null;
      stockLineCount: number;
      activeSessionCount: number;
      activeSessionId: string | null;
      lastCountAt: Date | null;
      recordedCartons: number;
      activePalletCount: number;
    }>;
  return rows.map((row) => ({ ...row, label: displayLocationLabel(row.label) }));
}

export async function listCountableBalances(db: DbLike, locationId: string) {
  return db.select({
    balanceId: lotLocationBalances.id,
    itemId: items.id,
    itemCode: items.code,
    itemName: items.name,
    lotId: lots.id,
    lotNumber: lots.lotNumber,
    systemQty: lotLocationBalances.qtyRemaining,
    committedQty: lotLocationBalances.qtyCommitted,
  }).from(lotLocationBalances).innerJoin(lots, eq(lots.id, lotLocationBalances.lotId))
    .innerJoin(items, eq(items.id, lots.itemId)).where(eq(lotLocationBalances.locationId, locationId));
}

/* eslint-enable @typescript-eslint/no-explicit-any */
