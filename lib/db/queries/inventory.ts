// Live Stock View query and read-only FIFO/FEFO allocation preview.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §5
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md R3

import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { items, itemCategories, itemOrganizationLinks } from "@/lib/db/schema/items";
import { parties } from "@/lib/db/schema/parties";
import { locations } from "@/lib/db/schema/locations";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { lots } from "@/lib/db/schema/lots";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { wrrDocuments, wrrItems } from "@/lib/db/schema/wrr";
import { pickLists } from "@/lib/db/schema/pick_lists";
import { userProfiles } from "@/lib/db/schema/rbac";
import { allocate, type AllocationResult } from "@/lib/withdrawal/allocation";
import { piecesToBoxes, piecesToPalletEquivalent } from "@/lib/inventory/quantities";
import { displayLocationLabel } from "@/lib/location-map/label";

const defaultSupplierParties = alias(parties, "default_supplier_parties");
const itemOrganizationParties = alias(parties, "item_organization_parties");
const parentCategories = alias(itemCategories, "parent_categories");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DbLike = { select: (...args: any[]) => any };

export type StockViewRow = {
  palletSources?: Array<{ palletId: string; availableCartons: number }>;
  balanceId?: string;
  allocationVersion?: number;
  itemId: string;
  itemCode: string;
  itemName: string;
  description?: string | null;
  supplierItemCode?: string | null;
  customerItemCode?: string | null;
  wrrCustomerItemCode?: string | null;
  dsgcItemNumber?: string | null;
  categoryName?: string | null;
  subcategoryName?: string | null;
  inventoryModel?: string | null;
  customerName?: string | null;
  organizationName?: string | null;
  organizationId?: string | null;
  defaultSupplierPartyId: string | null;
  uom: string;
  spq: number;
  spqMeter?: string | number | null;
  isPerishable: boolean;
  expiryPolicy?: "block_release" | "allow_with_acknowledgement";
  expiryPolicyVersion?: number;
  flowType: "vmi" | "trading" | "supplies";
  lotId: string;
  migrationBatchId?: string | null;
  lotNumber: string;
  lotStatus: string;
  manufactureDate?: string | null;
  expiryDate: string | null;
  receivedAt: Date;
  locationId: string;
  locationLabel: string;
  qtyRemaining: number;
  qtyCommitted: number;
  qtyReceived?: number;
  volumeCbm?: string | number;
  boxesPerPallet?: number | null;
};

export type StockAllocationPreview =
  | { ok: true; strategy: "FIFO" | "FEFO"; lines: Array<{ lotId: string; locationId: string; qtyAllocated: number }> }
  | { ok: false; strategy: "FIFO" | "FEFO"; error: "insufficient_stock" };

/**
 * Reads only uncommitted, pickable stock. The availability predicate is kept
 * at the database boundary; `buildStockAllocationPreview` re-applies the
 * domain gate so a stale or broader caller cannot allocate held stock.
 */
export async function listStockView(db: DbLike, options: { includePalletSources?: boolean } = {}): Promise<StockViewRow[]> {
  const rows = (await db
    .select({
      ...(options.includePalletSources ? {
        // Preview the same physical cartons and ordering used by Stage 1.
        // All contents in this balance inherit the original receipt from lots.
        palletSources: sql<StockViewRow["palletSources"]>`(
          SELECT coalesce(jsonb_agg(jsonb_build_object(
            'palletId', source.pallet_id, 'availableCartons', source.available_cartons
          ) ORDER BY source.created_at, source.pallet_id), '[]'::jsonb)
          FROM (
            SELECT p.id AS pallet_uuid, p.pallet_id, p.created_at,
              sum(greatest(pla.carton_count
                - coalesce((
                    SELECT sum(m.cartons_removed)
                    FROM public.pallet_allocation_movements m
                    WHERE m.pallet_content_id = pc.id AND m.location_id = pla.location_id
                  ), 0)
                - coalesce((
                    SELECT sum(greatest(0, a.cartons_reserved - a.cartons_picked - a.cartons_released))
                    FROM public.pallet_pick_allocations a
                    WHERE a.pallet_content_id = pc.id AND a.source_location_id = pla.location_id
                      AND a.status IN ('reserved','picked','short')
                  ), 0), 0))::int AS available_cartons
            FROM public.pallet_location_allocations pla
            JOIN public.pallet_contents pc ON pc.id = pla.pallet_content_id
            JOIN public.pallets p ON p.id = pla.pallet_uuid
            WHERE pc.lot_id = ${lots.id} AND pc.item_id = ${items.id}
              AND pla.location_id = ${locations.id} AND p.status = 'active'
              AND pc.spq_snapshot = ${items.spq}
            GROUP BY p.id, p.pallet_id, p.created_at
            UNION ALL
            SELECT p.id AS pallet_uuid, p.pallet_id, p.created_at,
              sum(pc.remaining_carton_count - coalesce((
                SELECT sum(greatest(0, a.cartons_reserved - a.cartons_picked - a.cartons_released))
                FROM public.pallet_pick_allocations a
                WHERE a.pallet_content_id = pc.id AND a.status IN ('reserved','picked','short')
              ), 0))::int AS available_cartons
            FROM public.pallet_contents pc JOIN public.pallets p ON p.id = pc.pallet_id
            WHERE pc.lot_id = ${lots.id} AND pc.item_id = ${items.id}
              AND p.location_id = ${locations.id} AND p.status = 'active'
              AND NOT EXISTS (
                SELECT 1 FROM public.pallet_location_allocations pla
                WHERE pla.pallet_uuid = p.id
              )
              AND pc.spq_snapshot = ${items.spq}
            GROUP BY p.id, p.pallet_id, p.created_at
          ) source WHERE source.available_cartons > 0
        )`,
      } : {}),
      balanceId: lotLocationBalances.id,
      allocationVersion: lotLocationBalances.version,
      itemId: items.id,
      itemCode: items.code,
      itemName: items.name,
      description: items.description,
      supplierItemCode: items.supplierItemCode,
      customerItemCode: items.customerItemCode,
      wrrCustomerItemCode: wrrItems.customerItemCode,
      dsgcItemNumber: items.dsgcItemNumber,
      categoryName: sql<string | null>`COALESCE(${parentCategories.name}, ${itemCategories.name})`,
      subcategoryName: sql<string | null>`CASE WHEN ${itemCategories.parentId} IS NOT NULL THEN ${itemCategories.name} ELSE NULL END`,
      inventoryModel: sql<string>`UPPER(${lots.flowType}::text)`,
      customerName: parties.name,
      // Lot ownership remains authoritative; canonical item enrollment covers
      // legacy lots that were received before lot owners were recorded.
      organizationName: sql<string | null>`COALESCE(${parties.name}, ${itemOrganizationParties.name}, ${defaultSupplierParties.name})`,
      organizationId: sql<string | null>`COALESCE(${lots.ownerPartyId}, ${items.defaultSupplierPartyId})`,
      defaultSupplierPartyId: items.defaultSupplierPartyId,
      uom: items.uom,
      spq: items.spq,
      spqMeter: items.spqMeter,
      isPerishable: items.isPerishable,
      expiryPolicy: items.expiryPolicy,
      expiryPolicyVersion: items.expiryPolicyVersion,
      lotId: lots.id,
      migrationBatchId: lots.migrationBatchId,
      flowType: lots.flowType,
      lotNumber: lots.lotNumber,
      lotStatus: sql<string>`CASE WHEN ${lots.status} = 'staged' AND ${lots.migrationBatchId} IS NOT NULL THEN 'palletization_pending' ELSE ${lots.status}::text END`,
      // Lots are authoritative after receiving. Fall back to the originating
      // WRR line for older receipts created before lot-date copying was wired.
      manufactureDate: sql<string | null>`COALESCE(${lots.manufactureDate}, ${wrrItems.manufactureDate})`,
      expiryDate: lots.expiryDate,
      receivedAt: lots.createdAt,
      locationId: locations.id,
      locationLabel: locations.label,
      qtyRemaining: lotLocationBalances.qtyRemaining,
      qtyCommitted: lotLocationBalances.qtyCommitted,
      qtyReceived: lotLocationBalances.qtyReceived,
      volumeCbm: items.volumeCbm,
      boxesPerPallet: items.boxesPerPallet,
    })
    .from(lotLocationBalances)
    .innerJoin(lots, eq(lotLocationBalances.lotId, lots.id))
    .leftJoin(wrrItems, eq(lots.wrrItemId, wrrItems.id))
    .innerJoin(items, eq(lots.itemId, items.id))
    .leftJoin(itemOrganizationLinks, and(
      eq(itemOrganizationLinks.itemId, items.id),
      eq(itemOrganizationLinks.partyId, items.defaultSupplierPartyId),
    ))
    .innerJoin(locations, eq(lotLocationBalances.locationId, locations.id))
    .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
    .leftJoin(parentCategories, eq(itemCategories.parentId, parentCategories.id))
    .leftJoin(parties, eq(lots.ownerPartyId, parties.id))
    .leftJoin(itemOrganizationParties, eq(itemOrganizationLinks.partyId, itemOrganizationParties.id))
    .leftJoin(defaultSupplierParties, eq(items.defaultSupplierPartyId, defaultSupplierParties.id))
    .where(and(
      gt(lotLocationBalances.qtyRemaining, 0),
      eq(locations.isActive, true),
      eq(locations.locationType, "storage"),
    ))
    .orderBy(
      asc(items.code),
      asc(lots.expiryDate),
      asc(lots.createdAt),
      asc(lotLocationBalances.id),
    )) as StockViewRow[];
  return rows.map((row) => ({ ...row, locationLabel: displayLocationLabel(row.locationLabel) ?? row.locationLabel }));
}

export type InventoryPositionSummary = {
  distinctItems: number;
  totalPieces: number;
  totalBoxes: number;
  knownPalletEquivalent: number;
  stockRows: number;
  rowsMissingPalletFactor: number;
};

/**
 * One authoritative summary for current pickable stock. The balance columns
 * are base-unit quantities; packaging is derived from the item's SPQ and
 * pallet factor. A missing pallet factor is reported instead of guessed.
 */
export async function getInventoryPositionSummary(
  db: DbLike,
): Promise<InventoryPositionSummary> {
  const rows = await listStockView(db);
  const pickableRows = rows.filter((row) => row.lotStatus === "available");
  const itemIds = new Set(pickableRows.map((row) => row.itemId));
  let totalPieces = 0;
  let totalBoxes = 0;
  let knownPalletEquivalent = 0;
  let rowsMissingPalletFactor = 0;

  for (const row of pickableRows) {
    const availablePieces = Math.max(0, row.qtyRemaining - row.qtyCommitted);
    totalPieces += availablePieces;
    const boxes = piecesToBoxes(availablePieces, row.spq);
    totalBoxes += boxes;
    const palletEquivalent = piecesToPalletEquivalent(
      availablePieces,
      row.spq,
      row.boxesPerPallet,
    );
    if (palletEquivalent === null) rowsMissingPalletFactor += 1;
    else knownPalletEquivalent += palletEquivalent;
  }

  return {
    distinctItems: itemIds.size,
    totalPieces,
    totalBoxes,
    knownPalletEquivalent,
    stockRows: pickableRows.length,
    rowsMissingPalletFactor,
  };
}

export type PartyVmiInventoryRow = {
  id: string;
  itemCode: string;
  itemName: string;
  categoryName: string | null;
  lotNumber: string;
  locationLabel: string;
  qtyOnHand: number;
  spq: number;
  boxesOnHand: number;
  lotStatus: string;
};

/**
 * Party Portal — VMI inventory-position read, scoped to the caller's own
 * party.
 *
 * Traceability: specs/22-parties-portal/design.md §5, tasks.md Task 3 —
 * "Build the scoped lot_location_balances read joined to parent lots,
 * using exactly the can_access_party_resource('lot_location_balances',
 * 'read', lots.owner_party_id, 'vmi') RLS pattern." `flow_type = 'vmi'`
 * and `owner_party_id = partyId` are both applied here at the query-shape
 * level; the caller MUST have already authorized `reporting.read` scoped
 * to this exact partyId via requirePermission before invoking this.
 *
 * Never selects buying_price, selling_price, default_supplier_party_id, or
 * min_reorder_level (requirements.md R2), and never queries
 * inventory_transactions (requirements.md R2.4).
 */
export async function listPartyVmiInventory(
  db: DbLike,
  partyId: string,
  opts: { location?: string; category?: string } = {},
): Promise<PartyVmiInventoryRow[]> {
  const rows = (await db
    .select({
      id: lotLocationBalances.id,
      itemCode: items.code,
      itemName: items.name,
      categoryName: itemCategories.name,
      lotNumber: lots.lotNumber,
      locationLabel: locations.label,
      qtyOnHand: lotLocationBalances.qtyRemaining,
      spq: items.spq,
      boxesOnHand: sql<number>`${lotLocationBalances.qtyRemaining}::numeric / NULLIF(${items.spq}, 0)`,
      lotStatus: lots.status,
    })
    .from(lotLocationBalances)
    .innerJoin(lots, eq(lotLocationBalances.lotId, lots.id))
    .innerJoin(items, eq(lots.itemId, items.id))
    .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
    .innerJoin(locations, eq(lotLocationBalances.locationId, locations.id))
    .where(
      and(
        eq(lots.flowType, "vmi"),
        eq(lots.ownerPartyId, partyId),
        opts.location ? eq(locations.label, opts.location) : undefined,
        opts.category ? eq(itemCategories.name, opts.category) : undefined,
      ),
    )
    .orderBy(asc(items.code), asc(lots.lotNumber))) as PartyVmiInventoryRow[];
  return rows.map((row) => ({ ...row, locationLabel: displayLocationLabel(row.locationLabel) ?? row.locationLabel }));
}

/**
 * Derives the standard allocation plan for one item without reserving stock.
 * Commitment must always re-query and revalidate this plan inside its own
 * transaction; this helper is intentionally a preview only.
 */
export function buildStockAllocationPreview(
  rows: StockViewRow[],
  itemId: string,
  requestedQty: number,
): StockAllocationPreview {
  const itemRows = rows.filter((row) => row.itemId === itemId);
  const isPerishable = itemRows[0]?.isPerishable ?? false;
  const strategy = isPerishable ? "FEFO" : "FIFO";
  const result: AllocationResult = allocate(
    itemRows.map((row) => ({
      lotId: row.lotId,
      lotNumber: row.lotNumber,
      locationId: row.locationId,
      locationLabel: row.locationLabel,
      lotStatus: row.lotStatus,
      qtyRemaining: row.qtyRemaining,
      qtyCommitted: row.qtyCommitted,
      receivedAt: row.receivedAt,
      expiryDate: row.expiryDate ? new Date(`${row.expiryDate}T00:00:00.000Z`) : null,
      expiryPolicy: row.expiryPolicy,
    })),
    requestedQty,
    isPerishable,
    itemRows[0]?.spq,
  );

  return result.ok
    ? { ok: true, strategy, lines: result.lines }
    : { ok: false, strategy, error: "insufficient_stock" };
}

export type ItemMovementRow = {
  id: string;
  transactionNumber: string;
  movementType: string;
  qty: number;
  flowType: string;
  lotNumber: string;
  fromLocationLabel: string | null;
  toLocationLabel: string | null;
  wrrNumber: string | null;
  commercialInvoiceNo: string | null;
  pickListNumber: string | null;
  arReferenceNo: string | null;
  performedByUserName: string | null;
  performedByUserId: string;
  createdAt: Date;
};

/**
 * Retrieves the complete movement and audit transaction ledger for a specific item.
 */
export async function getItemMovementHistory(
  db: DbLike,
  itemId: string,
): Promise<ItemMovementRow[]> {
  const fromLocations = alias(locations, "from_locations");
  const toLocations = alias(locations, "to_locations");

  const rows = (await db
    .select({
      id: inventoryTransactions.id,
      transactionNumber: inventoryTransactions.transactionNumber,
      movementType: inventoryTransactions.movementType,
      qty: inventoryTransactions.qty,
      flowType: inventoryTransactions.flowType,
      lotNumber: lots.lotNumber,
      fromLocationLabel: fromLocations.label,
      toLocationLabel: toLocations.label,
      wrrNumber: wrrDocuments.wrrNumber,
      commercialInvoiceNo: inventoryTransactions.commercialInvoiceNo,
      pickListNumber: pickLists.pickListNumber,
      arReferenceNo: inventoryTransactions.arReferenceNo,
      performedByUserName: userProfiles.displayName,
      performedByUserId: inventoryTransactions.performedByUserId,
      createdAt: inventoryTransactions.createdAt,
    })
    .from(inventoryTransactions)
    .innerJoin(lots, eq(inventoryTransactions.lotId, lots.id))
    .leftJoin(fromLocations, eq(inventoryTransactions.fromLocationId, fromLocations.id))
    .leftJoin(toLocations, eq(inventoryTransactions.toLocationId, toLocations.id))
    .leftJoin(wrrDocuments, eq(inventoryTransactions.wrrId, wrrDocuments.id))
    .leftJoin(pickLists, eq(inventoryTransactions.pickListId, pickLists.id))
    .leftJoin(userProfiles, eq(inventoryTransactions.performedByUserId, userProfiles.id))
    .where(eq(inventoryTransactions.itemId, itemId))
    .orderBy(desc(inventoryTransactions.createdAt))) as ItemMovementRow[];
  return rows.map((row) => ({
    ...row,
    fromLocationLabel: displayLocationLabel(row.fromLocationLabel),
    toLocationLabel: displayLocationLabel(row.toLocationLabel),
  }));
}
