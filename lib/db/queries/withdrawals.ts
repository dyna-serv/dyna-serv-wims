// lib/db/queries/withdrawals.ts
//
// Pick-list and outgoing-ledger query helpers.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R5.3 — on success system SHALL reserve selected quantities and expose
//             the operational pick_list to the floor workflow.
//     R9.1 — Outgoing Ledger SHALL be a filtered view of inventory_transactions,
//             primarily movement_type = 'pick'.
//     R9.2 — ledger SHALL show authorized date/time, item code, description,
//             lot, location, quantity/UOM, pick list, destination/party, flow
//             type, dispatching user, and document references.
//     R9.3 — ledger SHALL support date, party/destination, flow, item/code,
//             lot, and pick-list filters subject to authorization.
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §9
//     Column list added 2026-08-08; v1 excludes transfer rows.
//
// v1 resolution (tasks.md 2026-08-08): transfer rows are excluded from the
// Outgoing Ledger — only movement_type = 'pick' rows are included.

import { eq, asc, desc, sql, and, gte, lte, ne, ilike, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { textFilterPattern } from "@/lib/table-filter-values";
import { items, itemCategories } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { locations } from "@/lib/db/schema/locations";
import { parties } from "@/lib/db/schema/parties";
import { inventoryUnits } from "@/lib/db/schema/inventory_units";
import { inventoryCommitments } from "@/lib/db/schema/commitments";
import { userProfiles } from "@/lib/db/schema/rbac";
import { displayLocationLabel } from "@/lib/location-map/label";
import { wrrItems } from "@/lib/db/schema/wrr";
import { expiryAcknowledgements } from "@/lib/db/schema/expiry_acknowledgements";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { palletPickAllocations, outboundPalletManifests, outboundPalletManifestLines, outboundPalletManifestSources, outboundPalletObservations, outboundPalletDiscrepancies } from "@/lib/db/schema/pallet-pick-canonical";
import { dashboardDateRangeStart, type DashboardWidgetFilters } from "@/lib/dashboard/filters";

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy. Uses named method properties (not an index signature) so
// that PostgresJsDatabase, which has no index signature, is assignable here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DbLike = { select: (...args: any[]) => any };

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type PickListRow = {
  id: string;
  pickListNumber: string;
  status: string;
  customerPartyId: string;
  customerPartyName?: string | null;
  endCustomerPartyId: string;
  endCustomerPartyName?: string | null;
  flowType: string;
  createdAt: Date;
  hasApproval?: boolean;
  dispatchReservationActive?: boolean;
  deliveryReceiptPath?: string | null;
  deliveryReceiptStatus?: string;
  deliveryReceiptUploadedAt?: Date | null;
  deletedAt?: Date | null;
  pausedAt?: Date | null;
  pausedByUserId?: string | null;
  pauseReason?: string | null;
  pausedPhase?: string | null;
  pauseProgress?: Record<string, unknown> | null;
};

export type PickListItemRow = {
  id: string;
  itemId: string;
  itemCode: string;
  itemBarcode: string | null;
  customerItemCode: string | null;
  itemDescription: string | null;
  lotId: string;
  lotNumber: string;
  locationId: string;
  locationLabel: string;
  qty: number;
  spq: number;
  spqMeter?: string | number | null;
  numberOfBoxes: number;
  manufactureDate?: string | null;
  expiryDate?: string | null;
  expiryPolicy?: "block_release" | "allow_with_acknowledgement";
  expiryPolicyVersion?: number;
  lotStatus?: string;
  isPerishable?: boolean;
  unitPrice: string | null;
  currency: string;
};

export async function getPalletPickBoard(db: DbLike, pickListId: string) {
  const rows: Array<Record<string, unknown>> = await db.select({
    allocationId: palletPickAllocations.id,
    pickListItemId: palletPickAllocations.pickListItemId,
    demandQty: pickListItems.qty,
    customerItemCode: pickListItems.customerItemCode,
    internalItemCode: palletPickAllocations.itemCodeSnapshot,
    itemId: palletPickAllocations.itemId,
    itemName: items.description,
    categoryName: itemCategories.name,
    lotId: palletPickAllocations.lotId,
    lotNumber: palletPickAllocations.lotNumberSnapshot,
    locationId: palletPickAllocations.sourceLocationId,
    locationLabel: palletPickAllocations.locationLabelSnapshot,
    palletId: palletPickAllocations.sourcePalletIdSnapshot,
    allocatedQty: palletPickAllocations.quantityReserved,
    cartons: palletPickAllocations.cartonsReserved,
    spq: palletPickAllocations.spqSnapshot,
    pickedCartons: palletPickAllocations.cartonsPicked,
    pickedUnits: palletPickAllocations.quantityPicked,
    releasedCartons: palletPickAllocations.cartonsReleased,
    pickedQty: palletPickAllocations.quantityPicked,
    status: palletPickAllocations.status,
    originalCartons: palletContents.cartonCount,
    sourceRemaining: palletContents.remainingCartonCount,
    fifoDate: lots.createdAt,
  }).from(palletPickAllocations)
    .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
    .innerJoin(items, eq(items.id, palletPickAllocations.itemId))
    .leftJoin(itemCategories, eq(itemCategories.id, items.categoryId))
    .innerJoin(lots, eq(lots.id, palletPickAllocations.lotId))
    .innerJoin(locations, eq(locations.id, palletPickAllocations.sourceLocationId))
    .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
    .innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
    .where(eq(pickListItems.pickListId, pickListId))
    .orderBy(asc(items.id), asc(lots.createdAt), asc(locations.label), asc(pallets.palletId));
  const rankByItemLot = new Map<string, number>();
  const nextRankByItem = new Map<string, number>();
  return rows.map((row: Record<string, unknown>) => {
    const itemId = String(row.itemId);
    const lotId = String(row.lotId);
    const rankKey = `${itemId}:${lotId}`;
    if (!rankByItemLot.has(rankKey)) {
      const nextRank = (nextRankByItem.get(itemId) ?? 0) + 1;
      rankByItemLot.set(rankKey, nextRank);
      nextRankByItem.set(itemId, nextRank);
    }
    return ({
    allocationId: String(row.allocationId), pickListItemId: String(row.pickListItemId), demandQty: Number(row.demandQty), customerItemCode: String(row.customerItemCode ?? "Customer item code pending"),
    internalItemCode: String(row.internalItemCode ?? ""), itemName: String(row.itemName ?? ""), categoryName: String(row.categoryName ?? ""), spq: Number(row.spq ?? 1), fifoRank: rankByItemLot.get(rankKey)!, lotId, lotNumber: String(row.lotNumber),
    locationId: String(row.locationId), locationLabel: displayLocationLabel(String(row.locationLabel)) ?? String(row.locationLabel), palletId: String(row.palletId),
    allocatedCartons: Number(row.cartons), allocatedUnits: Number(row.allocatedQty),
    pickedCartons: Number(row.pickedCartons ?? 0),
    pickedUnits: Number(row.pickedQty ?? 0),
    releasedCartons: Number(row.releasedCartons ?? 0),
    sourceOriginalCartons: Number(row.originalCartons), sourceRemainingCartons: Number(row.sourceRemaining), status: String(row.status),
    });
  });
}

export async function getSourcePalletContents(db: DbLike, sourcePalletIds: string[]) {
  if (!sourcePalletIds.length) return [];
  const rows: Array<Record<string, unknown>> = await db.select({
    palletId: pallets.palletId,
    itemId: items.id,
    internalItemCode: items.code,
    customerItemCode: items.customerItemCode,
    itemName: items.description,
    categoryName: itemCategories.name,
    lotNumber: lots.lotNumber,
    locationLabel: locations.label,
    cartonsAtReceipt: palletContents.cartonCount,
    originalUnits: palletContents.quantity,
    remainingCartons: palletContents.remainingCartonCount,
    remainingUnits: palletContents.remainingQuantity,
    spq: palletContents.spqSnapshot,
  }).from(palletContents)
    .innerJoin(pallets, eq(pallets.id, palletContents.palletId))
    .innerJoin(items, eq(items.id, palletContents.itemId))
    .leftJoin(itemCategories, eq(itemCategories.id, items.categoryId))
    .innerJoin(lots, eq(lots.id, palletContents.lotId))
    .leftJoin(locations, eq(locations.id, pallets.locationId))
    .where(inArray(pallets.palletId, sourcePalletIds))
    .orderBy(asc(pallets.palletId), asc(items.code), asc(lots.lotNumber));
  return rows.map((row) => ({
    palletId: String(row.palletId), itemId: String(row.itemId), internalItemCode: String(row.internalItemCode ?? ""),
    customerItemCode: String(row.customerItemCode ?? ""), itemName: String(row.itemName ?? ""), categoryName: String(row.categoryName ?? ""),
    lotNumber: String(row.lotNumber ?? ""), locationLabel: row.locationLabel ? (displayLocationLabel(String(row.locationLabel)) ?? String(row.locationLabel)) : "Location unavailable",
    cartonsAtReceipt: Number(row.cartonsAtReceipt), originalUnits: Number(row.originalUnits), remainingCartons: Number(row.remainingCartons),
    remainingUnits: Number(row.remainingUnits), spq: Number(row.spq),
  }));
}

export async function getOutboundPalletBoard(db: DbLike, pickListId: string) {
  type OutboundSource = { manifestLineId: string; manifestSourceId: string; allocationId: string; sourcePalletId: string; palletContentId: string; sourceLocationId: string; sourcePalletLabel: string; sourceLocationLabel: string; cartons: number; discrepancyId?: string; discrepancyStatus?: string; discrepancyCondition?: string; expectedCartons?: number; observedCartons?: number | null; goodCartons?: number | null; pickedCartons?: number | null; damagedCartons?: number | null; missingCartons?: number | null; physicalDispositionAppliedAt?: Date | null; approvalRequestId?: string | null; discrepancyVersion?: number };
  type OutboundRow = { id: string; customerItemCode: string; itemCode: string; itemName: string; lotNumber: string; sourceLocation: string; sourcePalletId: string; cartonCount: number; quantity: number; state: "expected" | "matched" | "missing" | "extra"; observedCartons?: number | null; observationState?: "pending" | "matched" | "mismatch"; sources: OutboundSource[] };
  type OutboundGroup = { palletId: string; status: "waiting" | "verified" | "mismatch"; manifest: OutboundRow[] };
  const rows: Array<Record<string, unknown>> = await db.select({
    manifestId: outboundPalletManifests.id, palletId: pallets.palletId, status: outboundPalletManifests.status,
    rowId: outboundPalletManifestLines.id, customerItemCode: pickListItems.customerItemCode, itemCode: outboundPalletManifestLines.itemCodeSnapshot, itemName: items.description,
    lotNumber: outboundPalletManifestLines.lotNumberSnapshot, sourceLocation: palletPickAllocations.locationLabelSnapshot,
    sourcePalletId: palletPickAllocations.sourcePalletIdSnapshot, cartons: outboundPalletManifestLines.cartonsExpected,
    quantity: outboundPalletManifestLines.quantityExpected, expectedQuantity: outboundPalletManifestLines.quantityExpected,
    itemId: outboundPalletManifestLines.itemId, lotId: outboundPalletManifestLines.lotId,
    manifestSourceId: outboundPalletManifestSources.id, allocationId: palletPickAllocations.id,
    sourcePalletUuid: palletPickAllocations.sourcePalletId, palletContentId: palletPickAllocations.palletContentId,
    sourceLocationId: palletPickAllocations.sourceLocationId, sourceCartons: outboundPalletManifestSources.cartons,
    discrepancyId: outboundPalletDiscrepancies.id, discrepancyStatus: outboundPalletDiscrepancies.status,
    discrepancyCondition: outboundPalletDiscrepancies.condition, discrepancyExpectedCartons: outboundPalletDiscrepancies.expectedCartons,
    discrepancyObservedCartons: outboundPalletDiscrepancies.observedCartons, approvalRequestId: outboundPalletDiscrepancies.approvalRequestId,
    discrepancyGoodCartons: outboundPalletDiscrepancies.goodCartons, discrepancyPickedCartons: outboundPalletDiscrepancies.pickedCartons,
    discrepancyDamagedCartons: outboundPalletDiscrepancies.damagedCartons, discrepancyMissingCartons: outboundPalletDiscrepancies.missingCartons,
    physicalDispositionAppliedAt: outboundPalletDiscrepancies.physicalDispositionAppliedAt,
    discrepancyVersion: outboundPalletDiscrepancies.version,
    observedCartons: outboundPalletObservations.cartonsObserved, observedQuantity: outboundPalletObservations.quantityObserved,
    observationCondition: outboundPalletObservations.condition,
  }).from(outboundPalletManifests)
    .innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
    .leftJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.manifestId, outboundPalletManifests.id))
    .leftJoin(pickListItems, eq(pickListItems.id, outboundPalletManifestLines.pickListItemId))
    .leftJoin(items, eq(items.id, outboundPalletManifestLines.itemId))
    .leftJoin(lots, eq(lots.id, outboundPalletManifestLines.lotId))
    .leftJoin(outboundPalletManifestSources, eq(outboundPalletManifestSources.manifestLineId, outboundPalletManifestLines.id))
    .leftJoin(palletPickAllocations, eq(palletPickAllocations.id, outboundPalletManifestSources.palletPickAllocationId))
    .leftJoin(outboundPalletDiscrepancies, and(eq(outboundPalletDiscrepancies.manifestSourceId, outboundPalletManifestSources.id), ne(outboundPalletDiscrepancies.status, "resolved")))
    .leftJoin(outboundPalletObservations, and(eq(outboundPalletObservations.manifestId, outboundPalletManifests.id), eq(outboundPalletObservations.itemId, outboundPalletManifestLines.itemId), eq(outboundPalletObservations.lotId, outboundPalletManifestLines.lotId)))
    .where(and(eq(outboundPalletManifests.pickListId, pickListId), ne(outboundPalletManifests.status, "void")))
    .orderBy(asc(outboundPalletManifests.createdAt), asc(pickListItems.customerItemCode));
  const groups = new Map<string, OutboundGroup>();
  const itemLotRows = new Map<string, { group: OutboundGroup; row: OutboundRow; itemId: string; lotId: string; seenLineIds: Set<string>; observedCartons: number | null; observedQuantity: number | null; condition: string | null }>();
  for (const row of rows as Array<Record<string, unknown>>) {
    const id = String(row.manifestId);
    const group = groups.get(id) ?? { palletId: String(row.palletId), status: row.status === "verified" ? "verified" : "waiting", manifest: [] };
    if (row.rowId) {
      const hasObservation = row.observedCartons !== null && row.observedCartons !== undefined;
      const itemId = String(row.itemId);
      const lotId = String(row.lotId);
      const itemLotKey = `${id}:${itemId}:${lotId}`;
      const current = itemLotRows.get(itemLotKey);
      if (current) {
        const lineId = String(row.rowId);
        if (!current.seenLineIds.has(lineId)) {
          current.row.cartonCount += Number(row.cartons);
          current.row.quantity += Number(row.quantity);
          current.seenLineIds.add(lineId);
        }
      } else {
        itemLotRows.set(itemLotKey, { group, itemId, lotId, seenLineIds: new Set([String(row.rowId)]), observedCartons: hasObservation ? Number(row.observedCartons) : null, observedQuantity: hasObservation ? Number(row.observedQuantity) : null, condition: hasObservation ? String(row.observationCondition) : null, row: { id: String(row.rowId), customerItemCode: String(row.customerItemCode ?? "Customer item code pending"), itemCode: String(row.itemCode ?? ""), itemName: String(row.itemName ?? ""), lotNumber: String(row.lotNumber ?? ""), sourceLocation: String(row.sourceLocation ?? ""), sourcePalletId: String(row.sourcePalletId ?? ""), cartonCount: Number(row.cartons), quantity: Number(row.quantity), state: "expected", observedCartons: null, observationState: "pending", sources: [] } });
      }
      const currentEntry = itemLotRows.get(itemLotKey)!;
      if (row.manifestSourceId && !currentEntry.row.sources.some((source) => source.manifestSourceId === String(row.manifestSourceId))) {
        currentEntry.row.sources.push({ manifestLineId: String(row.rowId), manifestSourceId: String(row.manifestSourceId), allocationId: String(row.allocationId), sourcePalletId: String(row.sourcePalletUuid), palletContentId: String(row.palletContentId), sourceLocationId: String(row.sourceLocationId), sourcePalletLabel: String(row.sourcePalletId ?? ""), sourceLocationLabel: displayLocationLabel(String(row.sourceLocation ?? "")) ?? String(row.sourceLocation ?? ""), cartons: Number(row.sourceCartons), discrepancyId: row.discrepancyId ? String(row.discrepancyId) : undefined, discrepancyStatus: row.discrepancyStatus ? String(row.discrepancyStatus) : undefined, discrepancyCondition: row.discrepancyCondition ? String(row.discrepancyCondition) : undefined, expectedCartons: row.discrepancyExpectedCartons === null || row.discrepancyExpectedCartons === undefined ? undefined : Number(row.discrepancyExpectedCartons), observedCartons: row.discrepancyObservedCartons === null || row.discrepancyObservedCartons === undefined ? null : Number(row.discrepancyObservedCartons), goodCartons: row.discrepancyGoodCartons === null || row.discrepancyGoodCartons === undefined ? null : Number(row.discrepancyGoodCartons), pickedCartons: row.discrepancyPickedCartons === null || row.discrepancyPickedCartons === undefined ? null : Number(row.discrepancyPickedCartons), damagedCartons: row.discrepancyDamagedCartons === null || row.discrepancyDamagedCartons === undefined ? null : Number(row.discrepancyDamagedCartons), missingCartons: row.discrepancyMissingCartons === null || row.discrepancyMissingCartons === undefined ? null : Number(row.discrepancyMissingCartons), physicalDispositionAppliedAt: row.physicalDispositionAppliedAt ? new Date(String(row.physicalDispositionAppliedAt)) : null, approvalRequestId: row.approvalRequestId ? String(row.approvalRequestId) : null, discrepancyVersion: Number(row.discrepancyVersion ?? 0) });
      }
    }
    groups.set(id, group);
  }
  for (const entry of itemLotRows.values()) {
    const matched = entry.observedCartons !== null && entry.observedCartons === entry.row.cartonCount && entry.observedQuantity === entry.row.quantity && entry.condition === "good";
    const mismatch = entry.observedCartons !== null && !matched;
    if (mismatch) entry.group.status = "mismatch";
    entry.row.observedCartons = entry.observedCartons;
    entry.row.observationState = entry.observedCartons === null ? "pending" : matched ? "matched" : "mismatch";
    entry.row.state = entry.observedCartons === null ? "expected" : matched ? "matched" : entry.condition === "extra" ? "extra" : "missing";
    entry.group.manifest.push(entry.row);
  }
  return [...groups.values()];
}

export type PickUnitSelectionRow = {
  pickListItemId: string;
  unitId: string;
  unitIndex: number;
  locationId: string;
  status: string;
};

export type PickUnitCandidateRow = {
  pickListItemId: string;
  unitId: string;
  unitIndex: number;
  locationId: string;
};

export type OutgoingLedgerRow = {
  transactionId: string;
  createdAt: Date;
  transactionNumber: string;
  itemCode: string;
  itemName: string;
  lotNumber: string;
  qty: number;
  fromLocationLabel: string;
  pickListNumber: string | null;
  customerPartyName: string | null;
  endCustomerPartyName: string | null;
  performedByUserId: string;
  performedByDisplayName?: string | null;
  pickListId: string | null;
  deliveryReceiptPath?: string | null;
  deliveryReceiptUrl?: string | null;
  deliveryReceiptStatus?: string;
  deliveryReceiptUploadedAt?: Date | null;
};

// ---------------------------------------------------------------------------
// listPickLists
//
// Returns paginated pick_lists rows, optionally filtered by status.
// Orders by createdAt ASC (oldest first).
// Returns { rows, total } where total is the unpaginated count.
//
// Authorization is enforced at the call site — not re-checked here.
// ---------------------------------------------------------------------------

export async function listPickLists(
  db: DbLike,
  opts: {
    limit: number;
    offset: number;
    status?: string | string[];
    archived?: boolean;
    deleted?: boolean;
    search?: string;
    filters?: Array<{ id: string; value: unknown }>;
    sorting?: { id: string; desc: boolean };
  },
): Promise<{ rows: PickListRow[]; total: number }> {
  const endCustomerParties = alias(parties, "pick_list_end_customer_parties");
  const dataBase = db
    .select({
      id: pickLists.id,
      pickListNumber: pickLists.pickListNumber,
      status: pickLists.status,
      customerPartyId: pickLists.customerPartyId,
      customerPartyName: parties.name,
      endCustomerPartyId: pickLists.endCustomerPartyId,
      endCustomerPartyName: endCustomerParties.name,
      flowType: pickLists.flowType,
      createdAt: pickLists.createdAt,
      hasApproval: sql<boolean>`EXISTS (SELECT 1 FROM ${approvalRequests} review WHERE review.target_resource_type = 'pick_lists' AND review.target_resource_id = ${pickLists.id})`,
      dispatchReservationActive: sql<boolean>`EXISTS (
        SELECT 1 FROM ${inventoryCommitments}
        WHERE ${inventoryCommitments.pickListId} = ${pickLists.id}
          AND ${inventoryCommitments.status} = 'active'
          AND (${inventoryCommitments.expiresAt} IS NULL OR ${inventoryCommitments.expiresAt} > now())
      )`,
      pausedAt: pickLists.pausedAt,
      pausedByUserId: pickLists.pausedByUserId,
      pauseReason: pickLists.pauseReason,
      pausedPhase: pickLists.pausedPhase,
      pauseProgress: pickLists.pauseProgress,
      deletedAt: pickLists.deletedAt,
    })
    .from(pickLists)
    .leftJoin(parties, eq(parties.id, pickLists.customerPartyId))
    .leftJoin(endCustomerParties, eq(endCustomerParties.id, pickLists.endCustomerPartyId));

  const countBase = db
    .select({ count: sql<string>`count(*)` })
    .from(pickLists)
    .leftJoin(parties, eq(parties.id, pickLists.customerPartyId))
    .leftJoin(endCustomerParties, eq(endCustomerParties.id, pickLists.endCustomerPartyId));

  const statusValues = Array.isArray(opts.status) ? opts.status : opts.status ? [opts.status] : [];
  const statusFilter = statusValues.length
    ? inArray(pickLists.status, statusValues as Array<"allocated" | "for_picking" | "pending_dispatch_approval" | "for_dispatch" | "picked" | "dispatched" | "cancelled">)
    : undefined;
  const lifecycleFilter = opts.deleted
    ? sql`${pickLists.deletedAt} IS NOT NULL`
    : opts.archived
      ? and(sql`${pickLists.deletedAt} IS NULL`, inArray(pickLists.status, ["dispatched", "cancelled"]))
      : opts.status
        ? sql`${pickLists.deletedAt} IS NULL`
        : and(sql`${pickLists.deletedAt} IS NULL`, eq(pickLists.status, "allocated"));
  const conditions = [lifecycleFilter, statusFilter];
  const search = opts.search?.trim();
  if (search) conditions.push(or(
    ilike(pickLists.pickListNumber, `%${search}%`),
    ilike(parties.name, `%${search}%`),
    ilike(endCustomerParties.name, `%${search}%`),
  ));
  for (const filter of opts.filters ?? []) {
    const values = Array.isArray(filter.value) ? filter.value.filter((value): value is string => typeof value === "string") : [];
    if (filter.id === "status" && values.length) conditions.push(inArray(pickLists.status, values as Array<"allocated" | "for_picking" | "pending_dispatch_approval" | "for_dispatch" | "picked" | "dispatched" | "cancelled">));
    else if (filter.id === "flowType" && values.length) conditions.push(inArray(pickLists.flowType, values as Array<"vmi" | "trading" | "supplies">));
    else if (filter.id === "pickListNumber" || filter.id === "recipient") {
      const pattern = textFilterPattern(filter.value);
      if (pattern) conditions.push(filter.id === "pickListNumber"
        ? ilike(pickLists.pickListNumber, pattern)
        : or(ilike(parties.name, pattern), ilike(endCustomerParties.name, pattern))!);
    }
  }
  const whereExpr = and(...conditions);
  const sortColumns = {
    date: pickLists.createdAt,
    pickListNumber: pickLists.pickListNumber,
    status: pickLists.status,
    flowType: pickLists.flowType,
    recipient: endCustomerParties.name,
    createdAt: pickLists.createdAt,
  } as const;
  const sortColumn = opts.sorting && opts.sorting.id in sortColumns
    ? sortColumns[opts.sorting.id as keyof typeof sortColumns]
    : pickLists.createdAt;
  const order = opts.sorting
    ? opts.sorting.desc ? desc(sortColumn) : asc(sortColumn)
    : asc(sortColumn);

  const [rows, countResult] = await Promise.all([
    dataBase.where(whereExpr).orderBy(order, asc(pickLists.id)).limit(opts.limit).offset(opts.offset),
    countBase.where(whereExpr),
  ]);

  return { rows: rows as PickListRow[], total: Number((countResult as Array<{ count: string }>)[0]?.count ?? 0) };
}

export type PickListPickingProgress = {
  requestedCartons: number;
  pickedCartons: number;
  hasActivity: boolean;
};

/** Counts live queue states from the full, RLS-scoped Pick List table. */
export async function countPickListQueueStatuses(
  db: DbLike,
  statuses: string[],
): Promise<Record<string, number>> {
  if (statuses.length === 0) return {};
  const rows = await db.select({ status: pickLists.status, count: sql<string>`count(*)` })
    .from(pickLists)
    .where(and(sql`${pickLists.deletedAt} IS NULL`, inArray(pickLists.status, statuses as Array<"for_picking" | "pending_dispatch_approval" | "for_dispatch">)))
    .groupBy(pickLists.status) as Array<{ status: string; count: string | number }>;
  return Object.fromEntries(rows.map((row) => [row.status, Number(row.count ?? 0)]));
}

/** Counts only approved dispatch requests whose stock reservation is still active. */
export async function countReadyPickListsForDispatch(db: DbLike): Promise<number> {
  const [row] = await db.select({ count: sql<string>`count(*)` })
    .from(pickLists)
    .where(and(
      eq(pickLists.status, "for_dispatch"),
      sql`${pickLists.deletedAt} IS NULL`,
      sql`EXISTS (
        SELECT 1 FROM ${inventoryCommitments}
        WHERE ${inventoryCommitments.pickListId} = ${pickLists.id}
          AND ${inventoryCommitments.status} = 'active'
          AND (${inventoryCommitments.expiresAt} IS NULL OR ${inventoryCommitments.expiresAt} > now())
      )`,
    ));
  return Number(row?.count ?? 0);
}

/** Number of approved picking lists with actual saved allocation activity. */
export async function countPickListsWithPickingActivity(db: DbLike): Promise<number> {
  const [row] = await db.select({ count: sql<string>`count(DISTINCT ${pickListItems.pickListId})` })
    .from(palletPickAllocations)
    .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
    .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
    .where(and(
      eq(pickLists.status, "for_picking"),
      sql`${pickLists.deletedAt} IS NULL`,
      sql`(${palletPickAllocations.cartonsPicked} > 0 OR ${palletPickAllocations.status} IN ('partially_picked', 'picked', 'short'))`,
    ));
  return Number(row?.count ?? 0);
}

/** Returns saved carton progress for rows currently rendered in a queue. */
export async function listPickListPickingProgress(
  db: DbLike,
  pickListIds: string[],
): Promise<Record<string, PickListPickingProgress>> {
  if (pickListIds.length === 0) return {};
  const rows = await db.select({
    pickListId: pickListItems.pickListId,
    requestedCartons: sql<number>`COALESCE(sum(${palletPickAllocations.cartonsReserved}), 0)::int`,
    pickedCartons: sql<number>`COALESCE(sum(${palletPickAllocations.cartonsPicked}), 0)::int`,
    hasActivity: sql<boolean>`bool_or(${palletPickAllocations.cartonsPicked} > 0 OR ${palletPickAllocations.status} IN ('partially_picked', 'picked', 'short'))`,
  }).from(palletPickAllocations)
    .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
    .where(inArray(pickListItems.pickListId, pickListIds))
    .groupBy(pickListItems.pickListId) as Array<{
      pickListId: string;
      requestedCartons: number;
      pickedCartons: number;
      hasActivity: boolean;
    }>;
  return Object.fromEntries(rows.map((row) => [row.pickListId, {
    requestedCartons: Number(row.requestedCartons ?? 0),
    pickedCartons: Number(row.pickedCartons ?? 0),
    hasActivity: row.hasActivity === true,
  }]));
}

// ---------------------------------------------------------------------------
// listRecentPickLists
//
// Genuinely-recent pick lists (createdAt DESC), for "Recent Activity" feeds.
// listPickLists above orders ASC (oldest-first, work-queue prioritization)
// so it cannot be reused for a recency-sorted feed — see
// specs/00-steering/ui-ux-design-plan.md data-honesty fix
// (design-system-auditor finding, 2026-08-16).
//
// Authorization is enforced at the call site — not re-checked here.
// ---------------------------------------------------------------------------

export async function listRecentPickLists(
  db: DbLike,
  opts: Pick<DashboardWidgetFilters, "dateRange" | "timeZone" | "locationId" | "organizationId" | "inventoryModel" | "recordLimit" | "sortOrder"> & { limit?: number },
): Promise<PickListRow[]> {
  const endCustomerParties = alias(parties, "recent_pick_list_end_customer_parties");
  const filters = [];
  const dateStart = dashboardDateRangeStart(opts.dateRange, new Date(), opts.timeZone);
  if (dateStart) filters.push(gte(pickLists.createdAt, dateStart));
  if (opts.organizationId) filters.push(eq(pickLists.customerPartyId, opts.organizationId));
  if (opts.inventoryModel && opts.inventoryModel !== "all") filters.push(eq(pickLists.flowType, opts.inventoryModel));
  if (opts.locationId) filters.push(sql`${pickLists.id} in (select ${pickListItems.pickListId} from ${pickListItems} where ${pickListItems.locationId} = ${opts.locationId})`);
  const limit = Math.max(1, Math.min(50, opts.recordLimit ?? opts.limit ?? 5));
  return (await db
    .select({
      id: pickLists.id,
      pickListNumber: pickLists.pickListNumber,
      status: pickLists.status,
      customerPartyId: pickLists.customerPartyId,
      customerPartyName: parties.name,
      endCustomerPartyId: pickLists.endCustomerPartyId,
      endCustomerPartyName: endCustomerParties.name,
      flowType: pickLists.flowType,
      createdAt: pickLists.createdAt,
    })
    .from(pickLists)
    .leftJoin(parties, eq(parties.id, pickLists.customerPartyId))
    .leftJoin(endCustomerParties, eq(endCustomerParties.id, pickLists.endCustomerPartyId))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(opts.sortOrder === "oldest" ? asc(pickLists.createdAt) : desc(pickLists.createdAt))
    .limit(limit)) as PickListRow[];
}

// ---------------------------------------------------------------------------
// listPartyPickLists
//
// Party Portal — pick_lists read scoped to the caller's own party.
//
// Traceability: specs/22-parties-portal/design.md §6, tasks.md Task 4 —
// "Build the pick_lists read filtered to customer_party_id, using
// can_access_party_resource('pick_list', 'read', customer_party_id,
// flow_type)." The caller MUST have already authorized `pick_list.read`
// scoped to this exact partyId/flowType via requirePermission before
// invoking this; this function applies the customer_party_id filter at the
// query-shape level as the data-access-side half of that same boundary.
//
// itemsCount is derived from a count of pick_list_items — never a live
// join to lots (requirements.md R3.3: snapshot fields only).
// ---------------------------------------------------------------------------

export type PartyPickListRow = {
  id: string;
  pickListNumber: string;
  status: string;
  createdAt: Date;
  itemsCount: number;
};

export async function listPartyPickLists(
  db: DbLike,
  customerPartyId: string,
): Promise<PartyPickListRow[]> {
  const rows = (await db
    .select({
      id: pickLists.id,
      pickListNumber: pickLists.pickListNumber,
      status: pickLists.status,
      createdAt: pickLists.createdAt,
      itemsCount: sql<string>`count(${pickListItems.id})`,
    })
    .from(pickLists)
    .leftJoin(pickListItems, eq(pickListItems.pickListId, pickLists.id))
    .where(eq(pickLists.customerPartyId, customerPartyId))
    .groupBy(pickLists.id)
    .orderBy(desc(pickLists.createdAt))) as Array<{
    id: string;
    pickListNumber: string;
    status: string;
    createdAt: Date;
    itemsCount: string;
  }>;

  return rows.map((row) => ({
    ...row,
    itemsCount: Number(row.itemsCount),
  }));
}

// ---------------------------------------------------------------------------
// getPickList
//
// Fetches one pick_list by id.
// Returns null if no pick list matches the id.
// Authorization is enforced at the call site — not re-checked here.
// ---------------------------------------------------------------------------

export async function getPickList(
  db: DbLike,
  pickListId: string,
): Promise<PickListRow | null> {
  const endCustomerParties = alias(parties, "pick_list_detail_end_customer_parties");
  const rows = (await db
    .select({
      id: pickLists.id,
      pickListNumber: pickLists.pickListNumber,
      status: pickLists.status,
      customerPartyId: pickLists.customerPartyId,
      customerPartyName: parties.name,
      endCustomerPartyId: pickLists.endCustomerPartyId,
      endCustomerPartyName: endCustomerParties.name,
      flowType: pickLists.flowType,
      createdAt: pickLists.createdAt,
    })
    .from(pickLists)
    .leftJoin(parties, eq(parties.id, pickLists.customerPartyId))
    .leftJoin(endCustomerParties, eq(endCustomerParties.id, pickLists.endCustomerPartyId))
    .where(eq(pickLists.id, pickListId))
    .limit(1)) as PickListRow[];

  return rows.length > 0 ? rows[0] : null;
}

// ---------------------------------------------------------------------------
// getPickListItems
//
// Fetches the committed line items for one pick_list, ordered by createdAt
// ASC (insertion order from Stage 1 commitWithdrawal). Used by the Stage 1
// pick-execution floor screen and the Stage 2 dispatch confirmation screen
// as the real data source for line items — replaces prior hardcoded mocks.
//
// Authorization is enforced at the call site — not re-checked here.
// ---------------------------------------------------------------------------

export async function getPickListItems(
  db: DbLike,
  pickListId: string,
): Promise<PickListItemRow[]> {
  const rows = (await db
    .select({
      id: pickListItems.id,
      itemId: pickListItems.itemId,
      itemCode: pickListItems.itemCode,
      itemBarcode: items.barcode,
      customerItemCode: pickListItems.customerItemCode,
      itemDescription: pickListItems.itemDescription,
      lotId: pickListItems.lotId,
      lotNumber: pickListItems.lotNumber,
      locationId: pickListItems.locationId,
      locationLabel: pickListItems.locationLabel,
      qty: pickListItems.qty,
      spq: pickListItems.spq,
      spqMeter: items.spqMeter,
      numberOfBoxes: pickListItems.numberOfBoxes,
      // Preserve dates for legacy receipts whose lot row is blank by reading
      // the dates originally declared on the linked WRR line.
      manufactureDate: sql<string | null>`COALESCE(${lots.manufactureDate}, ${wrrItems.manufactureDate})`,
      expiryDate: lots.expiryDate,
      expiryPolicy: items.expiryPolicy,
      expiryPolicyVersion: items.expiryPolicyVersion,
      lotStatus: lots.status,
      isPerishable: items.isPerishable,
      unitPrice: pickListItems.unitPrice,
      currency: items.currency,
    })
    .from(pickListItems)
    .leftJoin(items, eq(items.id, pickListItems.itemId))
    .leftJoin(lots, eq(lots.id, pickListItems.lotId))
    .leftJoin(wrrItems, eq(lots.wrrItemId, wrrItems.id))
    .where(eq(pickListItems.pickListId, pickListId))
    .orderBy(asc(pickListItems.createdAt))) as PickListItemRow[];

  return rows.map((row) => ({ ...row, locationLabel: displayLocationLabel(row.locationLabel) ?? row.locationLabel }));
}

export async function getExpiryAcknowledgementLines(
  db: DbLike, pickListId: string, stage: "generation" | "dispatch",
): Promise<unknown[]> {
  const rows = await db.select({ lines: expiryAcknowledgements.lines })
    .from(expiryAcknowledgements)
    .where(and(eq(expiryAcknowledgements.sourceId, pickListId), eq(expiryAcknowledgements.stage, stage))) as Array<{ lines: unknown }>;
  return rows.flatMap((row) => Array.isArray(row.lines) ? row.lines : []);
}

/** Physical boxes already selected for a pick list, grouped by their exact line. */
export async function getPickUnitSelections(
  db: DbLike,
  pickListId: string,
): Promise<PickUnitSelectionRow[]> {
  return (await db
    .select({
      pickListItemId: inventoryUnits.pickListItemId,
      unitId: inventoryUnits.unitId,
      unitIndex: inventoryUnits.unitIndex,
      locationId: inventoryUnits.locationId,
      status: inventoryUnits.status,
    })
    .from(inventoryUnits)
    .innerJoin(pickListItems, eq(pickListItems.id, inventoryUnits.pickListItemId))
    .where(eq(pickListItems.pickListId, pickListId))
    .orderBy(asc(inventoryUnits.unitIndex))) as PickUnitSelectionRow[];
}

/** Available physical boxes for each committed line, grouped by exact source location. */
export async function getPickUnitCandidates(
  db: DbLike,
  pickListId: string,
): Promise<PickUnitCandidateRow[]> {
  return (await db
    .select({
      pickListItemId: pickListItems.id,
      unitId: inventoryUnits.unitId,
      unitIndex: inventoryUnits.unitIndex,
      locationId: inventoryUnits.locationId,
    })
    .from(inventoryUnits)
    .innerJoin(
      pickListItems,
      and(
        eq(pickListItems.lotId, inventoryUnits.lotId),
        eq(pickListItems.locationId, inventoryUnits.locationId),
      ),
    )
    .where(and(
      eq(pickListItems.pickListId, pickListId),
      eq(inventoryUnits.status, "available"),
    ))
    .orderBy(asc(inventoryUnits.unitIndex))) as PickUnitCandidateRow[];
}

// ---------------------------------------------------------------------------
// listOutgoingLedger
//
// Returns paginated outgoing ledger rows filtered to movement_type = 'pick'.
// v1: transfer rows are excluded (design.md §9, tasks.md 2026-08-08 resolution).
//
// In production this query would join items, lots, locations, pick_lists,
// and parties tables to resolve human-readable codes and names per design.md
// §9 column list. The column selection is kept minimal here and will be
// expanded in the 10/ledger delivery as those joins are finalized.
//
// Authorization is enforced at the call site — not re-checked here.
// ---------------------------------------------------------------------------

export type LedgerDateRange = { startDate: Date; endDate: Date };
export type DeliveryReceiptStatus = "missing" | "uploaded";

// R9.3: "ledger SHALL support date... filters" — v1 shipped without it;
// added 2026-08-19 (user request: date-range filter on read-only pages).
function buildPickLedgerFilter(dateRange?: LedgerDateRange, deliveryReceiptStatus?: DeliveryReceiptStatus) {
  const pickFilter = eq(inventoryTransactions.movementType, "pick");
  let filter = dateRange ? and(
    pickFilter,
    gte(inventoryTransactions.createdAt, dateRange.startDate),
    lte(inventoryTransactions.createdAt, dateRange.endDate),
  ) : pickFilter;
  if (deliveryReceiptStatus === "uploaded") filter = and(filter, sql`${pickLists.deliveryReceiptPath} IS NOT NULL`);
  if (deliveryReceiptStatus === "missing") filter = and(filter, sql`${pickLists.deliveryReceiptPath} IS NULL`);
  return filter;
}

export async function listOutgoingLedger(
  db: DbLike,
  opts: { limit: number; offset: number; dateRange?: LedgerDateRange; deliveryReceiptStatus?: DeliveryReceiptStatus },
): Promise<{ rows: OutgoingLedgerRow[]; total: number }> {
  const endCustomerParties = alias(parties, "outgoing_end_customer_parties");
  // movement_type = 'pick' filter — required by R9.1 and verified by the
  // test suite (where() call is expected on the data chain).
  const pickFilter = buildPickLedgerFilter(opts.dateRange, opts.deliveryReceiptStatus);

  const rows = (await db
    .select({
      transactionId: inventoryTransactions.id,
      createdAt: inventoryTransactions.createdAt,
      transactionNumber: inventoryTransactions.transactionNumber,
      itemCode: items.code,
      itemName: items.name,
      lotNumber: lots.lotNumber,
      qty: inventoryTransactions.qty,
      fromLocationLabel: locations.label,
      pickListNumber: pickLists.pickListNumber,
      customerPartyName: parties.name,
      endCustomerPartyName: endCustomerParties.name,
      performedByUserId: inventoryTransactions.performedByUserId,
      performedByDisplayName: userProfiles.displayName,
      pickListId: inventoryTransactions.pickListId,
      deliveryReceiptPath: pickLists.deliveryReceiptPath,
      deliveryReceiptStatus: pickLists.deliveryReceiptStatus,
      deliveryReceiptUploadedAt: pickLists.deliveryReceiptUploadedAt,
    })
    .from(inventoryTransactions)
    .innerJoin(items, eq(items.id, inventoryTransactions.itemId))
    .innerJoin(lots, eq(lots.id, inventoryTransactions.lotId))
    .leftJoin(locations, eq(locations.id, inventoryTransactions.fromLocationId))
    .leftJoin(pickLists, eq(pickLists.id, inventoryTransactions.pickListId))
    .leftJoin(parties, eq(parties.id, pickLists.customerPartyId))
    .leftJoin(endCustomerParties, eq(endCustomerParties.id, pickLists.endCustomerPartyId))
    .leftJoin(userProfiles, eq(userProfiles.id, inventoryTransactions.performedByUserId))
    .where(pickFilter)
    .orderBy(asc(inventoryTransactions.createdAt))
    .limit(opts.limit)
    .offset(opts.offset)) as OutgoingLedgerRow[];

  const countResult = (await db
    .select({ count: sql<string>`count(*)` })
    .from(inventoryTransactions)
    .where(pickFilter)) as Array<{ count: string }>;

  return { rows: rows.map((row) => ({ ...row, fromLocationLabel: displayLocationLabel(row.fromLocationLabel) ?? row.fromLocationLabel })), total: Number(countResult[0]?.count ?? 0) };
}

export type OutgoingLedgerSummary = {
  totalQty: number;
  totalTransactions: number;
  byFlowType: { vmi: number; trading: number; supplies: number };
};

// Overview cards data source (2026-08-19 user request: "each incoming and
// outgoing ledger... should have an overview card at the top, just simple
// data analytics like how much went in or out, or how many what inventory
// model"). Respects the same date-range filter as the ledger rows above.
export async function getOutgoingLedgerSummary(
  db: DbLike,
  dateRange?: LedgerDateRange,
): Promise<OutgoingLedgerSummary> {
  const pickFilter = buildPickLedgerFilter(dateRange);

  const rows = (await db
    .select({
      flowType: inventoryTransactions.flowType,
      totalQty: sql<string>`coalesce(sum(${inventoryTransactions.qty}), 0)`,
      count: sql<string>`count(*)`,
    })
    .from(inventoryTransactions)
    .where(pickFilter)
    .groupBy(inventoryTransactions.flowType)) as Array<{
    flowType: string;
    totalQty: string;
    count: string;
  }>;

  const byFlowType = { vmi: 0, trading: 0, supplies: 0 };
  let totalQty = 0;
  let totalTransactions = 0;
  for (const row of rows) {
    const qty = Number(row.totalQty);
    const count = Number(row.count);
    if (row.flowType === "vmi" || row.flowType === "trading" || row.flowType === "supplies") {
      byFlowType[row.flowType] = qty;
    }
    totalQty += qty;
    totalTransactions += count;
  }

  return { totalQty, totalTransactions, byFlowType };
}
