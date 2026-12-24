import { asc, desc, eq, ilike, or, inArray } from "drizzle-orm";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents, palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { items } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { locations } from "@/lib/db/schema/locations";
import { wrrDocuments, wrrItems } from "@/lib/db/schema/wrr";
import { userProfiles } from "@/lib/db/schema/rbac";
import { displayLocationLabel } from "@/lib/location-map/label";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbLike = { select: (...args: any[]) => any };

export type PalletInventoryRow = {
  id: string;
  palletId: string;
  status: string;
  cartonCount: number;
  parentPalletId: string | null;
  locationId: string | null;
  locationLabel: string | null;
  locationZone: string | null;
  createdAt: Date;
  contents: Array<{ itemId: string; itemCode: string; itemName: string; lotId: string; lotNumber: string; quantity: number; cartonCount: number; wrrNumber: string | null }>;
};

export async function listPalletInventory(db: DbLike, search = ""): Promise<PalletInventoryRow[]> {
  const term = search.trim();
  let candidateIds: string[] | null = null;
  if (term) {
    const matches = await db.select({ id: pallets.id }).from(pallets)
      .leftJoin(locations, eq(locations.id, pallets.locationId))
      .leftJoin(palletContents, eq(palletContents.palletId, pallets.id))
      .leftJoin(items, eq(items.id, palletContents.itemId))
      .leftJoin(lots, eq(lots.id, palletContents.lotId))
      .leftJoin(wrrItems, eq(wrrItems.id, palletContents.wrrItemId))
      .leftJoin(wrrDocuments, eq(wrrDocuments.id, wrrItems.wrrId))
      .where(or(ilike(pallets.palletId, `%${term}%`), ilike(locations.label, `%${term}%`), ilike(items.customerItemCode, `%${term}%`), ilike(items.code, `%${term}%`), ilike(items.name, `%${term}%`), ilike(lots.lotNumber, `%${term}%`), ilike(wrrDocuments.wrrNumber, `%${term}%`)));
    const uniqueIds = [...new Set<string>((matches as Array<{ id: string }>).map((row) => row.id))];
    candidateIds = uniqueIds;
    if (uniqueIds.length === 0) return [];
  }
  const palletRows = await db.select({
    id: pallets.id, palletId: pallets.palletId, status: pallets.status,
    cartonCount: pallets.cartonCount, parentPalletId: pallets.parentPalletId,
    locationId: pallets.locationId, locationLabel: locations.label,
    locationZone: pallets.locationZone, createdAt: pallets.createdAt,
  }).from(pallets).leftJoin(locations, eq(locations.id, pallets.locationId))
    .where(candidateIds ? inArray(pallets.id, candidateIds) : undefined)
    .orderBy(desc(pallets.createdAt)).limit(300);

  const contentRows = await db.select({
    palletUuid: pallets.id, itemId: items.id, itemCode: items.customerItemCode,
    internalCode: items.code, itemName: items.name, lotId: lots.id, lotNumber: lots.lotNumber,
    quantity: palletContents.remainingQuantity, cartonCount: palletContents.remainingCartonCount,
    wrrNumber: wrrDocuments.wrrNumber,
  }).from(palletContents).innerJoin(pallets, eq(pallets.id, palletContents.palletId))
    .innerJoin(items, eq(items.id, palletContents.itemId)).innerJoin(lots, eq(lots.id, palletContents.lotId))
    .leftJoin(wrrItems, eq(wrrItems.id, palletContents.wrrItemId)).leftJoin(wrrDocuments, eq(wrrDocuments.id, wrrItems.wrrId))
    .where(inArray(pallets.id, palletRows.map((row: { id: string }) => row.id)))
    .orderBy(asc(items.customerItemCode), asc(lots.createdAt));

  const contentsByPallet = new Map<string, PalletInventoryRow["contents"]>();
  for (const row of contentRows) {
    const entry = contentsByPallet.get(row.palletUuid) ?? [];
    entry.push({ itemId: row.itemId, itemCode: row.itemCode || row.internalCode, itemName: row.itemName, lotId: row.lotId, lotNumber: row.lotNumber, quantity: row.quantity, cartonCount: row.cartonCount, wrrNumber: row.wrrNumber });
    contentsByPallet.set(row.palletUuid, entry);
  }
  return palletRows.map((row: Omit<PalletInventoryRow, "contents">) => ({ ...row, locationLabel: displayLocationLabel(row.locationLabel), contents: contentsByPallet.get(row.id) ?? [] }));
}

export async function getPalletInventoryDetail(db: DbLike, palletId: string): Promise<{
  id: string; palletId: string; status: string; cartonCount: number; parentPalletId: string | null;
  locationId: string | null; locationLabel: string | null; locationZone: string | null; createdAt: Date;
  contents: PalletInventoryRow["contents"];
  events: Array<{ eventType: string; eventData: Record<string, unknown>; actorUserId: string; actorName: string | null; createdAt: Date }>;
} | null> {
  const rows = await db.select({ id: pallets.id }).from(pallets).where(eq(pallets.palletId, palletId)).limit(1);
  if (!rows[0]) return null;
  const [palletRows, contentRows, events] = await Promise.all([
    db.select({ id: pallets.id, palletId: pallets.palletId, status: pallets.status, cartonCount: pallets.cartonCount, parentId: pallets.parentPalletId, locationId: pallets.locationId, locationLabel: locations.label, locationZone: pallets.locationZone, createdAt: pallets.createdAt }).from(pallets).leftJoin(locations, eq(locations.id, pallets.locationId)).where(eq(pallets.id, rows[0].id)).limit(1),
    db.select({ palletUuid: pallets.id, itemId: items.id, itemCode: items.customerItemCode, internalCode: items.code, itemName: items.name, lotId: lots.id, lotNumber: lots.lotNumber, quantity: palletContents.remainingQuantity, cartonCount: palletContents.remainingCartonCount, wrrNumber: wrrDocuments.wrrNumber }).from(palletContents).innerJoin(pallets, eq(pallets.id, palletContents.palletId)).innerJoin(items, eq(items.id, palletContents.itemId)).innerJoin(lots, eq(lots.id, palletContents.lotId)).leftJoin(wrrItems, eq(wrrItems.id, palletContents.wrrItemId)).leftJoin(wrrDocuments, eq(wrrDocuments.id, wrrItems.wrrId)).where(eq(pallets.id, rows[0].id)).orderBy(asc(items.customerItemCode), asc(lots.createdAt)),
    db.select({ eventType: palletEvents.eventType, eventData: palletEvents.eventData, actorUserId: palletEvents.actorUserId, actorName: userProfiles.displayName, createdAt: palletEvents.createdAt }).from(palletEvents).leftJoin(userProfiles, eq(userProfiles.id, palletEvents.actorUserId)).where(eq(palletEvents.palletId, rows[0].id)).orderBy(desc(palletEvents.createdAt)).limit(100) as Promise<Array<{ eventType: string; eventData: Record<string, unknown>; actorUserId: string; actorName: string | null; createdAt: Date }>>,
  ]);
  const row = palletRows[0];
  if (!row) return null;
  const contents = contentRows.map((c: { itemId: string; itemCode: string | null; internalCode: string; itemName: string; lotId: string; lotNumber: string; quantity: number; cartonCount: number; wrrNumber: string | null }) => ({ itemId: c.itemId, itemCode: c.itemCode || c.internalCode, itemName: c.itemName, lotId: c.lotId, lotNumber: c.lotNumber, quantity: c.quantity, cartonCount: c.cartonCount, wrrNumber: c.wrrNumber }));
  const parent = row.parentId ? await db.select({ palletId: pallets.palletId }).from(pallets).where(eq(pallets.id, row.parentId)).limit(1) : [];
  return { ...row, locationLabel: displayLocationLabel(row.locationLabel), parentPalletId: parent[0]?.palletId ?? null, contents, events };
}
