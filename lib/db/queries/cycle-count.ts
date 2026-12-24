/* eslint-disable @typescript-eslint/no-explicit-any */
import { asc, desc, eq, sql } from "drizzle-orm";
import { cycleCountLines, cycleCountSessions } from "@/lib/db/schema/cycle_count";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { lots } from "@/lib/db/schema/lots";
import { pallets } from "@/lib/db/schema/pallets";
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
  lineCount: number;
  countedLineCount: number;
  totalVariance: number;
  varianceLineCount: number;
};

export type CycleCountLineRow = {
  id: string;
  sessionId: string;
  balanceId: string;
  itemId: string;
  itemCode: string;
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
    lineCount: cycleCountLines.id,
  }).from(cycleCountSessions)
    .innerJoin(locations, eq(locations.id, cycleCountSessions.locationId))
    .leftJoin(cycleCountLines, eq(cycleCountLines.sessionId, cycleCountSessions.id))
    .orderBy(desc(cycleCountSessions.createdAt));

  const grouped = new Map<string, CycleCountSessionRow>();
  for (const row of rows as Array<any>) {
    const existing = grouped.get(row.id) ?? {
      id: row.id, countNumber: row.countNumber, locationId: row.locationId, locationLabel: displayLocationLabel(row.locationLabel),
      status: row.status, snapshotAt: row.snapshotAt, createdAt: row.createdAt, createdByUserId: row.createdByUserId,
      lineCount: 0, countedLineCount: 0, totalVariance: 0, varianceLineCount: 0,
    };
    if (row.lineCount) existing.lineCount += 1;
    grouped.set(row.id, existing);
  }

  for (const session of grouped.values()) {
    const lines = await db.select({ status: cycleCountLines.status, variance: cycleCountLines.variance })
      .from(cycleCountLines).where(eq(cycleCountLines.sessionId, session.id));
    session.countedLineCount = lines.filter((line: any) => line.status !== "uncounted").length;
    const canReviewVariance = !["counting", "rejected"].includes(session.status);
    session.totalVariance = canReviewVariance ? lines.reduce((sum: number, line: any) => sum + Math.abs(Number(line.variance ?? 0)), 0) : 0;
    session.varianceLineCount = canReviewVariance ? lines.filter((line: any) => Number(line.variance ?? 0) !== 0).length : 0;
  }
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
  }).from(cycleCountSessions).innerJoin(locations, eq(locations.id, cycleCountSessions.locationId))
    .where(eq(cycleCountSessions.id, sessionId)).limit(1);
  if (!session) return null;

  const lines = await db.select({
    id: cycleCountLines.id,
    sessionId: cycleCountLines.sessionId,
    balanceId: cycleCountLines.balanceId,
    itemId: cycleCountLines.itemId,
    itemCode: items.code,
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
    spqSnapshot: cycleCountLines.spqSnapshot,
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
  const floorEntry = session.status === "counting" || session.status === "rejected";
  const countLines = (lines as CycleCountLineRow[]).map((line) => ({
    ...line,
    systemQty: floorEntry ? null : line.systemQty,
    systemCartons: floorEntry ? null : line.systemCartons,
    variance: floorEntry ? null : line.variance,
  }));
  return {
    session: { ...session, locationLabel: displayLocationLabel(session.locationLabel) },
    lines: countLines.map((line) => ({ ...line, locationLabel: displayLocationLabel(line.locationLabel) })),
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
