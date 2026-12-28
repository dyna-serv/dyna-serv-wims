import { asc, desc, eq, ilike, or, inArray, sql } from "drizzle-orm";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents, palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { items } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { locations } from "@/lib/db/schema/locations";
import { wrrDocuments, wrrItems } from "@/lib/db/schema/wrr";
import { userProfiles } from "@/lib/db/schema/rbac";
import { palletPickAllocations } from "@/lib/db/schema/pallet-pick-canonical";
import { pickListItems, pickLists } from "@/lib/db/schema/pick_lists";
import { inventoryUnits } from "@/lib/db/schema/inventory_units";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { palletLocationAllocations } from "@/lib/db/schema/pallet_allocations";
import { displayLocationLabel } from "@/lib/location-map/label";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbLike = { select: (...args: any[]) => any; execute: (query: string | import("drizzle-orm").SQLWrapper) => Promise<unknown> };

function rowsOf<T extends Record<string, unknown>>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as T[] : [];
}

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
  contents: Array<{ itemId: string; itemCode: string; itemName: string; lotId: string; lotNumber: string; quantity: number; cartonCount: number; totalCartons: number; availableCartons: number; pickedCartons: number; shippedCartons: number; reservedCartons: number; heldCartons: number; needsReview: boolean; wrrNumber: string | null; locations: Array<{ label: string; cartons: number }> }>;
};

type PickQuantity = { palletContentId: string; status: string; pickListStatus?: string; ledgerConfirmed?: boolean; cartonsReserved: number; cartonsPicked: number; cartonsReleased: number };

export function summarizePalletPickQuantities(rows: PickQuantity[]) {
  const byContent = new Map<string, { reserved: number; pendingHold: number; picked: number; shipped: number; needsReview: boolean }>();
  for (const row of rows) {
    const entry = byContent.get(row.palletContentId) ?? { reserved: 0, pendingHold: 0, picked: 0, shipped: 0, needsReview: false };
    if (row.status === "dispatched") {
      if (row.ledgerConfirmed !== false) entry.shipped += row.cartonsPicked;
      else entry.needsReview = true;
    }
    else if (row.status !== "voided") {
      entry.picked += row.cartonsPicked;
      const unpicked = Math.max(0, row.cartonsReserved - row.cartonsPicked - row.cartonsReleased);
      if (row.pickListStatus === "allocated") entry.pendingHold += unpicked;
      else entry.reserved += unpicked;
    }
    byContent.set(row.palletContentId, entry);
  }
  return byContent;
}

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

  if (palletRows.length === 0) return [];
  const relationRows = rowsOf<{ has_dispositions?: boolean | string; has_adjustments?: boolean | string }>(await db.execute(sql`
    SELECT
      to_regclass('public.inbound_pallet_disposition_movements') IS NOT NULL AS has_dispositions,
      to_regclass('public.pallet_count_adjustments') IS NOT NULL AS has_adjustments
  `));
  const hasDispositions = relationRows[0]?.has_dispositions === true || relationRows[0]?.has_dispositions === "t";
  const hasAdjustments = relationRows[0]?.has_adjustments === true || relationRows[0]?.has_adjustments === "t";
  const movementRows = hasDispositions
    ? sql`SELECT pallet_content_id, location_id, cartons_removed FROM public.pallet_allocation_movements
          UNION ALL SELECT source_pallet_content_id, source_location_id, carton_count FROM public.inbound_pallet_disposition_movements`
    : sql`SELECT pallet_content_id, location_id, cartons_removed FROM public.pallet_allocation_movements`;
  const adjustmentRows = hasAdjustments
    ? sql`SELECT pallet_location_allocation_id, sum(cartons_delta)::int AS cartons_delta
          FROM public.pallet_count_adjustments GROUP BY pallet_location_allocation_id`
    : sql`SELECT NULL::uuid AS pallet_location_allocation_id, 0::int AS cartons_delta WHERE false`;
  const committedLocations = rowsOf<{ pallet_uuid: string; pallet_content_id: string; label: string | null; cartons: number | string }>(await db.execute(sql`
    WITH movement_totals AS (
      SELECT pallet_content_id, location_id, sum(cartons_removed)::int AS cartons_removed
      FROM (${movementRows}) movements GROUP BY pallet_content_id, location_id
    ), count_adjustments AS (${adjustmentRows})
    SELECT pla.pallet_uuid, pla.pallet_content_id, l.label,
      GREATEST(pla.carton_count - COALESCE(mt.cartons_removed, 0) + COALESCE(ca.cartons_delta, 0), 0)::int AS cartons
    FROM public.pallet_location_allocations pla
    JOIN public.locations l ON l.id = pla.location_id
    LEFT JOIN movement_totals mt ON mt.pallet_content_id = pla.pallet_content_id AND mt.location_id = pla.location_id
    LEFT JOIN count_adjustments ca ON ca.pallet_location_allocation_id = pla.id
    WHERE pla.pallet_uuid IN (${sql.join(palletRows.map((row: { id: string }) => sql`${row.id}`), sql`, `)})
      AND pla.carton_count - COALESCE(mt.cartons_removed, 0) + COALESCE(ca.cartons_delta, 0) > 0
    ORDER BY l.label
  `)).map((row) => ({
    palletUuid: row.pallet_uuid,
    contentId: row.pallet_content_id,
    label: row.label,
    cartons: Number(row.cartons),
  }));
  const committedLabelsByPallet = new Map<string, string[]>();
  const committedLocationsByContent = new Map<string, Array<{ label: string; cartons: number }>>();
  for (const allocation of committedLocations) {
    if (!allocation.label) continue;
    const labels = committedLabelsByPallet.get(allocation.palletUuid) ?? [];
    const displayLabel = displayLocationLabel(allocation.label) ?? allocation.label;
    if (!labels.includes(displayLabel)) labels.push(displayLabel);
    committedLabelsByPallet.set(allocation.palletUuid, labels);
    const contentLocations = committedLocationsByContent.get(allocation.contentId) ?? [];
    contentLocations.push({ label: displayLabel, cartons: allocation.cartons });
    committedLocationsByContent.set(allocation.contentId, contentLocations);
  }
  const contentRows = await db.select({
    contentId: palletContents.id, palletUuid: pallets.id, itemId: items.id, itemCode: items.customerItemCode,
    internalCode: items.code, itemName: items.name, lotId: lots.id, lotNumber: lots.lotNumber,
    quantity: palletContents.remainingQuantity, cartonCount: palletContents.remainingCartonCount, totalCartons: palletContents.cartonCount,
    wrrNumber: wrrDocuments.wrrNumber,
  }).from(palletContents).innerJoin(pallets, eq(pallets.id, palletContents.palletId))
    .innerJoin(items, eq(items.id, palletContents.itemId)).innerJoin(lots, eq(lots.id, palletContents.lotId))
    .leftJoin(wrrItems, eq(wrrItems.id, palletContents.wrrItemId)).leftJoin(wrrDocuments, eq(wrrDocuments.id, wrrItems.wrrId))
    .where(inArray(pallets.id, palletRows.map((row: { id: string }) => row.id)))
    .orderBy(asc(items.customerItemCode), asc(lots.createdAt));

  const allocationRows: PickQuantity[] = await db.select({ palletContentId: palletPickAllocations.palletContentId,
    status: palletPickAllocations.status, pickListStatus: pickLists.status,
    ledgerConfirmed: sql<boolean>`EXISTS (SELECT 1 FROM ${inventoryTransactions} movement WHERE movement.pick_list_id = ${pickLists.id} AND movement.item_id = ${palletPickAllocations.itemId} AND movement.lot_id = ${palletPickAllocations.lotId} AND movement.movement_type = 'pick')`,
    cartonsReserved: palletPickAllocations.cartonsReserved,
    cartonsPicked: palletPickAllocations.cartonsPicked, cartonsReleased: palletPickAllocations.cartonsReleased })
    .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
    .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
    .where(inArray(palletPickAllocations.sourcePalletId, palletRows.map((row: { id: string }) => row.id)));
  const picks = summarizePalletPickQuantities(allocationRows);
  const holdRows: Array<{ palletUuid: string; lotId: string; cartons: number }> = await db.select({
    palletUuid: inventoryUnits.palletRef, lotId: inventoryUnits.lotId,
    cartons: sql<number>`count(*)::int`,
  }).from(inventoryUnits).where(sql`${inventoryUnits.palletRef} IN (${sql.join(palletRows.map((row: { id: string }) => sql`${row.id}`), sql`, `)}) AND ${inventoryUnits.status} = 'quarantined'`)
    .groupBy(inventoryUnits.palletRef, inventoryUnits.lotId);
  const held = new Map(holdRows.map((row) => [`${row.palletUuid}:${row.lotId}`, Number(row.cartons)]));

  const contentsByPallet = new Map<string, PalletInventoryRow["contents"]>();
  for (const row of contentRows) {
    const entry = contentsByPallet.get(row.palletUuid) ?? [];
    const movement = picks.get(row.contentId) ?? { reserved: 0, pendingHold: 0, picked: 0, shipped: 0, needsReview: false };
    const shippedCartons = movement.shipped;
    const heldCartons = movement.pendingHold + (held.get(`${row.palletUuid}:${row.lotId}`) ?? 0);
    const unallocated = row.cartonCount - movement.reserved - heldCartons;
    const needsReview = movement.needsReview || unallocated < 0 || row.totalCartons < row.cartonCount + movement.picked + shippedCartons;
    entry.push({ itemId: row.itemId, itemCode: row.itemCode || row.internalCode, itemName: row.itemName, lotId: row.lotId, lotNumber: row.lotNumber, quantity: row.quantity, cartonCount: row.cartonCount, totalCartons: row.totalCartons, availableCartons: Math.max(0, unallocated), pickedCartons: movement.picked, shippedCartons, reservedCartons: movement.reserved, heldCartons, needsReview, wrrNumber: row.wrrNumber, locations: committedLocationsByContent.get(row.contentId) ?? [] });
    contentsByPallet.set(row.palletUuid, entry);
  }
  return palletRows.map((row: Omit<PalletInventoryRow, "contents">) => {
    const allocatedLabels = committedLabelsByPallet.get(row.id) ?? [];
    const locationLabel = allocatedLabels.length > 0
      ? allocatedLabels.join(" · ")
      : displayLocationLabel(row.locationLabel);
    return { ...row, locationLabel, contents: contentsByPallet.get(row.id) ?? [] };
  })
    .filter((row: PalletInventoryRow) => term || row.contents.length === 0 || row.contents.some((content) => content.cartonCount > 0 || content.pickedCartons > 0 || content.shippedCartons < content.totalCartons));
}

export async function getPalletInventoryDetail(db: DbLike, palletId: string): Promise<{
  id: string; palletId: string; status: string; cartonCount: number; parentPalletId: string | null;
  locationId: string | null; locationLabel: string | null; locationZone: string | null; createdAt: Date;
  contents: PalletInventoryRow["contents"];
  events: Array<{ eventType: string; eventData: Record<string, unknown>; actorUserId: string; actorName: string | null; createdAt: Date }>;
} | null> {
  const rows = await db.select({ id: pallets.id }).from(pallets).where(eq(pallets.palletId, palletId)).limit(1);
  if (!rows[0]) return null;
  const [palletRows, inventoryRows, events] = await Promise.all([
    db.select({ id: pallets.id, palletId: pallets.palletId, status: pallets.status, cartonCount: pallets.cartonCount, parentId: pallets.parentPalletId, locationId: pallets.locationId, locationLabel: locations.label, locationZone: pallets.locationZone, createdAt: pallets.createdAt }).from(pallets).leftJoin(locations, eq(locations.id, pallets.locationId)).where(eq(pallets.id, rows[0].id)).limit(1),
    listPalletInventory(db, palletId),
    db.select({ eventType: palletEvents.eventType, eventData: palletEvents.eventData, actorUserId: palletEvents.actorUserId, actorName: userProfiles.displayName, createdAt: palletEvents.createdAt }).from(palletEvents).leftJoin(userProfiles, eq(userProfiles.id, palletEvents.actorUserId)).where(eq(palletEvents.palletId, rows[0].id)).orderBy(desc(palletEvents.createdAt)).limit(100) as Promise<Array<{ eventType: string; eventData: Record<string, unknown>; actorUserId: string; actorName: string | null; createdAt: Date }>>,
  ]);
  const row = palletRows[0];
  if (!row) return null;
  const contents = inventoryRows.find((entry) => entry.id === row.id)?.contents ?? [];
  const parent = row.parentId ? await db.select({ palletId: pallets.palletId }).from(pallets).where(eq(pallets.id, row.parentId)).limit(1) : [];
  return { ...row, locationLabel: displayLocationLabel(row.locationLabel), parentPalletId: parent[0]?.palletId ?? null, contents, events };
}
