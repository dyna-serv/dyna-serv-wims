// WRR document query helpers.
//
// Traceability:
//   specs/07-incoming-receiving/requirements.md R2.5 — floor flow shows WRR,
//     expected lines, scanned quantities, remaining quantities, exceptions.
//   specs/07-incoming-receiving/requirements.md R3.1 — scan matched against
//     WRR's expected item/line.
//   specs/07-incoming-receiving/design.md §4 — state model and command boundaries.
//   specs/07-incoming-receiving/design.md §5.1 — expected line fields.
//   specs/07-incoming-receiving/design.md §5.2 — scan-line state and discrepancy.

import { eq, asc, desc, sql, and, or, gte, lte, ilike, inArray } from "drizzle-orm";
import { wrrDocuments, wrrItems, wrrItemPutawayAllocations, wrrInspectionLogs } from "@/lib/db/schema/wrr";
import { locations } from "@/lib/db/schema/locations";
import { displayLocationLabel } from "@/lib/location-map/label";
// Aliased: getWrrDocument's own `items` local (the mapped WrrItemRow[]
// result) would otherwise shadow this schema table within the same
// function scope.
import { items as itemsTable } from "@/lib/db/schema/items";
// Aliased for the same shadowing reason as itemsTable above — this file's
// `parties` local (vendor name/code on the returned document) would
// otherwise collide with the schema table.
import { parties as partiesTable } from "@/lib/db/schema/parties";
import { userProfiles } from "@/lib/db/schema/rbac";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { textFilterPattern } from "@/lib/table-filter-values";
import { lots } from "@/lib/db/schema/lots";
import { alias } from "drizzle-orm/pg-core";
import { receivingLotGroups } from "@/lib/db/schema/receiving_loop";
import { exactCartonCount } from "@/lib/inventory/quantities";
import { dashboardDateRangeStart, type DashboardWidgetFilters } from "@/lib/dashboard/filters";

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DbLike = { select: (...args: any[]) => any };

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type WrrDocumentRow = {
  id: string;
  wrrNumber: string;
  status: string;
  flowType: string;
  vendorPartyId: string;
  // Resolved vendor party name via join — null if vendor party not found (edge case).
  vendorPartyName: string | null;
  commercialInvoiceNo?: string | null;
  stagedByUserId: string;
  createdAt: Date;
  confirmedAt: Date | null;
};

// Extended header fields consumed by getWrrDocument's print-contract callers
// (design.md §5.3: commercial invoice/CIPL, PEZA/IP/MAWB numbers, resolved
// vendor party name+code) — kept out of WrrDocumentRow/listWrrDocuments'
// select on purpose, since the queue/ledger list views never render these.
export type WrrDocumentDetailFields = {
  commercialInvoiceNo: string | null;
  ciplFileUrl: string | null;
  pezaNumber: string | null;
  ipNumber: string | null;
  mawbMblNumber: string | null;
  vendorPartyName: string | null;
  vendorPartyCode: string | null;
  // Resolved via join on user_profiles — null if the staging user's profile
  // row is missing (edge case), never the raw stagedByUserId as a fallback.
  stagedByDisplayName: string | null;
};

export type WrrItemRow = {
  id: string;
  wrrId: string;
  lotNumber: string;
  ipNumber?: string | null;
  cartonCount: number;
  expectedCartonCount: number | null;
  expectedQty: number;
  scannedQty: number;
  disposition: string;
  itemId: string | null;
  // The item's human-readable Dyna-Serv Item Code (items.code) — resolved
  // via a join on wrr_items.item_id. Null when the line's item is not yet
  // enrolled, matching the itemId nullability pattern above.
  itemCode: string | null;
  /** Canonical enrolled barcode used by the offline floor matcher. */
  itemBarcode?: string | null;
  // items.name — resolved via the same join as itemCode above. Required by
  // design.md §5.3's printed per-line field contract ("item name/description").
  itemName: string | null;
  supplierItemCode: string | null;
  customerItemCode: string | null;
  manufactureDate: string | null;
  expiryDate: string | null;
  expiryPolicy?: "block_release" | "allow_with_acknowledgement";
  expiryPolicyVersion?: number;
  isPerishable?: boolean;
  remarks: string | null;
  // wrr_items.uom — not resolved via a join, a native column on this table.
  uom: string;
  unitCbm: number;
  spq: number;
  putawayLocationId: string | null;
  committedAt: Date | null;
};

export type WrrDocumentWithItems = WrrDocumentRow &
  WrrDocumentDetailFields & {
    items: WrrItemRow[];
  };

// ---------------------------------------------------------------------------
// Internal raw join row type for getWrrDocument
// ---------------------------------------------------------------------------

type RawJoinRow = {
  id: string;
  wrrNumber: string;
  status: string;
  flowType: string;
  vendorPartyId: string;
  stagedByUserId: string;
  createdAt: Date;
  confirmedAt: Date | null;
  commercialInvoiceNo: string | null;
  ciplFileUrl: string | null;
  pezaNumber: string | null;
  ipNumber: string | null;
  mawbMblNumber: string | null;
  vendorPartyName: string | null;
  vendorPartyCode: string | null;
  stagedByDisplayName: string | null;
  // Prefixed item fields — null when left join finds no matching wrr_items row
  itemRowId: string | null;
  itemWrrId: string | null;
  itemLotNumber: string | null;
  itemIpNumber?: string | null;
  itemExpectedQty: number | null;
  itemExpectedCartonCount: number | null;
  itemScannedQty: number | null;
  itemDisposition: string | null;
  itemItemId: string | null;
  itemItemCode: string | null;
  itemItemBarcode?: string | null;
  itemItemName: string | null;
  itemSupplierItemCode: string | null;
  itemCustomerItemCode: string | null;
  itemManufactureDate: string | null;
  itemExpiryDate: string | null;
  itemExpiryPolicy?: "block_release" | "allow_with_acknowledgement";
  itemExpiryPolicyVersion?: number;
  itemIsPerishable?: boolean;
  itemRemarks: string | null;
  itemUom: string | null;
  itemUnitCbm: string | number | null;
  itemSpq: number | null;
  itemPutawayLocationId: string | null;
  itemCommittedAt: Date | null;
};

// ---------------------------------------------------------------------------
// listWrrDocuments
// ---------------------------------------------------------------------------

/**
 * Returns paginated wrr_documents rows, optionally filtered by status.
 * Orders oldest-first for the floor queue unless newestFirst is requested by
 * the WRR history tab, whose paged first page must include recent creations.
 * Returns { rows, total } where total is the unpaginated count.
 *
 * The total is returned by the same query using COUNT(*) OVER (). Keeping the
 * page rows and count in one round trip matters on the Supabase transaction
 * pooler: issuing two concurrent requests here can contend for a short-lived
 * serverless connection and make the receiving queue appear to time out.
 *
 * Authorization is enforced at the call site — not re-checked here.
 */
export async function listWrrDocuments(
  db: DbLike,
  opts: {
    limit: number;
    offset: number;
    status?: string;
    newestFirst?: boolean;
    search?: string;
    filters?: Array<{ id: string; value: unknown }>;
    sorting?: { id: string; desc: boolean };
  },
): Promise<{ rows: WrrDocumentRow[]; total: number }> {
  // Left-join to parties to resolve the human-readable vendor name for the
  // list-view display. getWrrDocument uses the same join for the detail view.
  // COUNT(*) OVER () preserves the unpaginated total without a second query.
  const dataBase = db
    .select({
      id: wrrDocuments.id,
      wrrNumber: wrrDocuments.wrrNumber,
      status: wrrDocuments.status,
      flowType: wrrDocuments.flowType,
      vendorPartyId: wrrDocuments.vendorPartyId,
      vendorPartyName: partiesTable.name,
      commercialInvoiceNo: wrrDocuments.commercialInvoiceNo,
      stagedByUserId: wrrDocuments.stagedByUserId,
      createdAt: wrrDocuments.createdAt,
      confirmedAt: wrrDocuments.confirmedAt,
      totalCount: sql<string>`count(*) over ()`,
    })
    .from(wrrDocuments)
    .leftJoin(partiesTable, eq(partiesTable.id, wrrDocuments.vendorPartyId));

  const conditions = [];
  if (opts.status) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    conditions.push(eq(wrrDocuments.status, opts.status as any));
  }
  const search = opts.search?.trim().slice(0, 100);
  if (search) conditions.push(or(ilike(wrrDocuments.wrrNumber, `%${search}%`), ilike(partiesTable.name, `%${search}%`))!);
  for (const filter of opts.filters ?? []) {
    const values = Array.isArray(filter.value) ? filter.value.filter((value): value is string => typeof value === "string") : [];
    if (filter.id === "status" && typeof filter.value === "string" && filter.value !== "all") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      conditions.push(eq(wrrDocuments.status, filter.value as any));
    } else if (filter.id === "status" && values.length) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      conditions.push(inArray(wrrDocuments.status, values as any));
    } else if (filter.id === "flowType" && values.length) {
      conditions.push(inArray(wrrDocuments.flowType, values as Array<"vmi" | "trading" | "supplies">));
    } else if (filter.id === "wrrNumber" || filter.id === "vendorPartyName") {
      const pattern = textFilterPattern(filter.value);
      if (pattern) conditions.push(ilike(filter.id === "wrrNumber" ? wrrDocuments.wrrNumber : partiesTable.name, pattern));
    } else if (filter.id === "createdAt" && Array.isArray(filter.value)) {
      const [from, to] = filter.value;
      if (typeof from === "string" && from) conditions.push(gte(wrrDocuments.createdAt, new Date(`${from}T00:00:00.000Z`)));
      if (typeof to === "string" && to) conditions.push(lte(wrrDocuments.createdAt, new Date(`${to}T23:59:59.999Z`)));
    }
  }
  const whereExpr = conditions.length ? and(...conditions) : undefined;
  const sortColumns = {
    wrrNumber: wrrDocuments.wrrNumber,
    flowType: wrrDocuments.flowType,
    status: wrrDocuments.status,
    vendorPartyName: partiesTable.name,
    createdAt: wrrDocuments.createdAt,
  } as const;
  const sortColumn = opts.sorting && opts.sorting.id in sortColumns
    ? sortColumns[opts.sorting.id as keyof typeof sortColumns]
    : wrrDocuments.createdAt;
  const resultRows = await dataBase
    .where(whereExpr)
    .orderBy(
      opts.sorting ? opts.sorting.desc ? desc(sortColumn) : asc(sortColumn) : opts.newestFirst ? desc(sortColumn) : asc(sortColumn),
      opts.newestFirst ? desc(wrrDocuments.id) : asc(wrrDocuments.id),
    )
    .limit(opts.limit)
    .offset(opts.offset);
  const rows = resultRows as Array<WrrDocumentRow & { totalCount: string | number }>;
  return {
    rows: rows as WrrDocumentRow[],
    total: rows.length > 0 ? Number(rows[0].totalCount) : 0,
  };
}

// ---------------------------------------------------------------------------
// listRecentWrrDocuments
//
// Genuinely-recent WRR documents (createdAt DESC), for "Recent Activity"
// feeds. listWrrDocuments above orders ASC (oldest-first, work-queue
// prioritization) so it cannot be reused for a recency-sorted feed —
// see specs/00-steering/ui-ux-design-plan.md data-honesty fix
// (design-system-auditor finding, 2026-08-16).
//
// Authorization is enforced at the call site — not re-checked here.
// ---------------------------------------------------------------------------

export async function listRecentWrrDocuments(
  db: DbLike,
  opts: Pick<DashboardWidgetFilters, "dateRange" | "timeZone" | "organizationId" | "inventoryModel" | "recordLimit" | "sortOrder"> & { limit?: number },
): Promise<WrrDocumentRow[]> {
  const filters = [];
  const dateStart = dashboardDateRangeStart(opts.dateRange, new Date(), opts.timeZone);
  if (dateStart) filters.push(gte(wrrDocuments.createdAt, dateStart));
  if (opts.organizationId) filters.push(eq(wrrDocuments.vendorPartyId, opts.organizationId));
  if (opts.inventoryModel && opts.inventoryModel !== "all") filters.push(eq(wrrDocuments.flowType, opts.inventoryModel));
  const limit = Math.max(1, Math.min(50, opts.recordLimit ?? opts.limit ?? 5));
  return (await db
    .select({
      id: wrrDocuments.id,
      wrrNumber: wrrDocuments.wrrNumber,
      status: wrrDocuments.status,
      flowType: wrrDocuments.flowType,
      vendorPartyId: wrrDocuments.vendorPartyId,
      vendorPartyName: partiesTable.name,
      stagedByUserId: wrrDocuments.stagedByUserId,
      createdAt: wrrDocuments.createdAt,
      confirmedAt: wrrDocuments.confirmedAt,
    })
    .from(wrrDocuments)
    .leftJoin(partiesTable, eq(partiesTable.id, wrrDocuments.vendorPartyId))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(opts.sortOrder === "oldest" ? asc(wrrDocuments.createdAt) : desc(wrrDocuments.createdAt))
    .limit(limit)) as WrrDocumentRow[];
}

/** Resolve an exact WRR number for the receiving queue's quick-jump control. */
export async function findWrrDocumentByNumber(
  db: DbLike,
  wrrNumber: string,
): Promise<{ id: string; status: string } | null> {
  const rows = (await db
    .select({ id: wrrDocuments.id, status: wrrDocuments.status })
    .from(wrrDocuments)
    .where(eq(wrrDocuments.wrrNumber, wrrNumber.trim()))
    .limit(1)) as Array<{ id: string; status: string }>;

  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// getWrrDocument
// ---------------------------------------------------------------------------

/**
 * Fetches one wrr_document by id, left-joined to its wrr_items.
 * Returns null if no document matches the id.
 * Returns { ...docFields, items: [] } when the document exists but has no
 * wrr_items rows (the left join returns one row with null item fields).
 */
export async function getWrrDocument(
  db: DbLike,
  wrrId: string,
): Promise<WrrDocumentWithItems | null> {
  const joinedRows = (await db
    .select({
      // Document fields
      id: wrrDocuments.id,
      wrrNumber: wrrDocuments.wrrNumber,
      status: wrrDocuments.status,
      flowType: wrrDocuments.flowType,
      vendorPartyId: wrrDocuments.vendorPartyId,
      stagedByUserId: wrrDocuments.stagedByUserId,
      createdAt: wrrDocuments.createdAt,
      confirmedAt: wrrDocuments.confirmedAt,
      // design.md §5.3 print-contract header fields.
      commercialInvoiceNo: wrrDocuments.commercialInvoiceNo,
      ciplFileUrl: wrrDocuments.ciplFileUrl,
      pezaNumber: wrrDocuments.pezaNumber,
      ipNumber: wrrDocuments.ipNumber,
      mawbMblNumber: wrrDocuments.mawbMblNumber,
      vendorPartyName: partiesTable.name,
      vendorPartyCode: partiesTable.code,
      stagedByDisplayName: userProfiles.displayName,
      // Item fields — aliased with "item" prefix to avoid collision
      itemRowId: wrrItems.id,
      itemWrrId: wrrItems.wrrId,
      // Prefer the CIPL/pre-alert lot expectation. Actual receiving lot groups
      // are a fallback for legacy lines with no source lot.
      itemLotNumber: sql<string | null>`coalesce(
        ${wrrItems.lotNumber},
        (
          select string_agg(distinct rlg.lot_number, ', ' order by rlg.lot_number)
          from ${receivingLotGroups} rlg
          where rlg.wrr_item_id = ${wrrItems.id}
        )
      )`,
      itemIpNumber: wrrItems.ipNumber,
      itemExpectedQty: wrrItems.expectedQty,
      itemExpectedCartonCount: wrrItems.expectedCartonCount,
      itemScannedQty: wrrItems.scannedQty,
      itemDisposition: wrrItems.disposition,
      itemItemId: wrrItems.itemId,
      itemItemCode: itemsTable.code,
      itemItemBarcode: itemsTable.barcode,
      itemItemName: itemsTable.name,
      itemSupplierItemCode: wrrItems.itemCode,
      itemCustomerItemCode: wrrItems.customerItemCode,
      itemManufactureDate: wrrItems.manufactureDate,
      itemExpiryDate: wrrItems.expiryDate,
      itemExpiryPolicy: itemsTable.expiryPolicy,
      itemExpiryPolicyVersion: itemsTable.expiryPolicyVersion,
      itemIsPerishable: itemsTable.isPerishable,
      itemRemarks: wrrItems.remarks,
      itemUom: wrrItems.uom,
      itemUnitCbm: wrrItems.unitCbm,
      itemSpq: itemsTable.spq,
      itemPutawayLocationId: wrrItems.putawayLocationId,
      itemCommittedAt: wrrItems.committedAt,
    })
    .from(wrrDocuments)
    .where(eq(wrrDocuments.id, wrrId))
    .leftJoin(partiesTable, eq(partiesTable.id, wrrDocuments.vendorPartyId))
    .leftJoin(userProfiles, eq(userProfiles.id, wrrDocuments.stagedByUserId))
    .leftJoin(wrrItems, eq(wrrItems.wrrId, wrrDocuments.id))
    .leftJoin(itemsTable, eq(itemsTable.id, wrrItems.itemId))) as RawJoinRow[];

  if (joinedRows.length === 0) return null;

  const first = joinedRows[0];

  // Collect item rows — filter out the null-item left-join row when the
  // document has no wrr_items yet. itemWrrId is the discriminator: it is
  // non-null exactly when a matching wrr_items row exists.
  const items: WrrItemRow[] = joinedRows
    .filter((row) => row.itemWrrId != null)
    .map((row) => ({
      id: row.itemRowId!,
      wrrId: row.itemWrrId!,
      lotNumber: row.itemLotNumber ?? "",
      ipNumber: row.itemIpNumber ?? null,
      expectedQty: Number(row.itemExpectedQty ?? 0),
      cartonCount: row.itemExpectedCartonCount == null
        ? (exactCartonCount(Number(row.itemExpectedQty ?? 0), row.itemSpq == null ? undefined : Number(row.itemSpq)) ?? 0)
        : Number(row.itemExpectedCartonCount),
      expectedCartonCount: row.itemExpectedCartonCount == null ? null : Number(row.itemExpectedCartonCount),
      scannedQty: Number(row.itemScannedQty ?? 0),
      disposition: row.itemDisposition ?? "store",
      itemId: row.itemItemId,
      itemCode: row.itemItemCode ?? row.itemSupplierItemCode,
      itemBarcode: row.itemItemBarcode ?? row.itemItemCode ?? row.itemSupplierItemCode,
      itemName: row.itemItemName ?? row.itemSupplierItemCode,
      supplierItemCode: row.itemSupplierItemCode,
      customerItemCode: row.itemCustomerItemCode,
      manufactureDate: row.itemManufactureDate,
      expiryDate: row.itemExpiryDate,
      expiryPolicy: row.itemExpiryPolicy,
      expiryPolicyVersion: row.itemExpiryPolicyVersion,
      isPerishable: row.itemIsPerishable,
      remarks: row.itemRemarks,
      uom: row.itemUom ?? "",
      unitCbm: Number(row.itemUnitCbm ?? 0),
      spq: Number(row.itemSpq ?? 0) > 0 ? Number(row.itemSpq) : 0,
      putawayLocationId: row.itemPutawayLocationId,
      committedAt: row.itemCommittedAt,
    }));

  return {
    id: first.id,
    wrrNumber: first.wrrNumber,
    status: first.status,
    flowType: first.flowType,
    commercialInvoiceNo: first.commercialInvoiceNo,
    ciplFileUrl: first.ciplFileUrl,
    pezaNumber: first.pezaNumber,
    ipNumber: first.ipNumber,
    mawbMblNumber: first.mawbMblNumber,
    vendorPartyName: first.vendorPartyName,
    vendorPartyCode: first.vendorPartyCode,
    vendorPartyId: first.vendorPartyId,
    stagedByUserId: first.stagedByUserId,
    stagedByDisplayName: first.stagedByDisplayName,
    createdAt: first.createdAt,
    confirmedAt: first.confirmedAt,
    items,
  };
}

export type WrrPutawayAllocationRow = {
  id: string;
  wrrItemId: string;
  itemCode: string | null;
  itemName?: string | null;
  lotNumber: string;
  locationId: string;
  locationLabel: string;
  locationType: string;
  qty: number;
  spq: number;
  uom: string;
};

export async function getWrrPutawayAllocations(
  db: DbLike,
  wrrId: string
): Promise<WrrPutawayAllocationRow[]> {
  try {
    const rows = (await db
      .select({
        id: wrrItemPutawayAllocations.id,
        wrrItemId: wrrItemPutawayAllocations.wrrItemId,
        itemCode: itemsTable.code,
        itemName: itemsTable.name,
        lotNumber: sql<string>`coalesce(
          (
            select string_agg(distinct rlg.lot_number, ', ' order by rlg.lot_number)
            from ${receivingLotGroups} rlg
            where rlg.wrr_item_id = ${wrrItems.id}
          ),
          ${wrrItems.lotNumber},
          ''
        )`,
        locationId: wrrItemPutawayAllocations.locationId,
        locationLabel: locations.label,
        locationType: locations.locationType,
        qty: wrrItemPutawayAllocations.qty,
        spq: itemsTable.spq,
        uom: wrrItems.uom,
      })
      .from(wrrItemPutawayAllocations)
      .innerJoin(wrrItems, eq(wrrItems.id, wrrItemPutawayAllocations.wrrItemId))
      .innerJoin(locations, eq(locations.id, wrrItemPutawayAllocations.locationId))
      .leftJoin(itemsTable, eq(itemsTable.id, wrrItems.itemId))
      .where(eq(wrrItems.wrrId, wrrId))
      .orderBy(asc(locations.label))) as WrrPutawayAllocationRow[];
    return rows.map((row) => ({ ...row, locationLabel: displayLocationLabel(row.locationLabel) ?? row.locationLabel }));
  } catch {
    return [];
  }
}

export type IncomingLedgerRow = {
  lotId: string;
  transactionId: string;
  transactionNumber: string;
  movementType: string;
  createdAt: Date;
  itemCode: string;
  itemName: string;
  customerItemCode: string | null;
  lotNumber: string;
  ipNumber: string | null;
  qty: number;
  uom: string | null;
  flowType: string;
  locationLabel: string | null;
  wrrNumber: string | null;
  wrrId: string | null;
  organizationName: string | null;
  organizationCode: string | null;
  ciplReference: string | null;
  performedByName: string | null;
  conformance: string | null;
};

export type IncomingLedgerFilters = {
  from?: string;
  to?: string;
  flow?: "vmi" | "trading" | "supplies";
  q?: string;
  limit?: number;
  offset?: number;
  sorting?: { id: string; desc: boolean };
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Validate URL-supplied ledger filters before they reach the query builder. */
export function normalizeIncomingLedgerFilters(input: IncomingLedgerFilters) {
  const from = input.from?.trim();
  const to = input.to?.trim();
  if ((from && !DATE_ONLY.test(from)) || (to && !DATE_ONLY.test(to))) return null;
  const fromDate = from ? new Date(`${from}T00:00:00.000Z`) : undefined;
  const toDate = to ? new Date(`${to}T23:59:59.999Z`) : undefined;
  if ((fromDate && Number.isNaN(fromDate.getTime())) || (toDate && Number.isNaN(toDate.getTime()))) return null;
  if ((from && fromDate?.toISOString().slice(0, 10) !== from) || (to && toDate?.toISOString().slice(0, 10) !== to)) return null;
  if (fromDate && toDate && fromDate > toDate) return null;
  const allowedFlows = ["vmi", "trading", "supplies"] as const;
  if (input.flow && !allowedFlows.includes(input.flow)) return null;
  return {
    fromDate,
    toDate,
    flow: input.flow,
    q: input.q?.trim().slice(0, 100) || undefined,
    limit: Number.isInteger(input.limit) ? Math.max(1, Math.min(input.limit!, 100)) : 50,
    offset: Number.isInteger(input.offset) ? Math.min(1_000_000, Math.max(0, input.offset!)) : 0,
  };
}

/** Read-only incoming inventory transaction ledger. */
export async function listIncomingLedger(
  db: DbLike,
  input: IncomingLedgerFilters = {},
): Promise<{ rows: IncomingLedgerRow[]; total: number } | null> {
  const filters = normalizeIncomingLedgerFilters(input);
  if (!filters) return null;

  const sourceWrr = alias(wrrDocuments, "incoming_source_wrr");
  const sourceWrrItem = alias(wrrItems, "incoming_source_wrr_item");
  const conditions = [inArray(inventoryTransactions.movementType, ["receiving", "putaway"])];
  if (filters.fromDate) conditions.push(gte(inventoryTransactions.createdAt, filters.fromDate));
  if (filters.toDate) conditions.push(lte(inventoryTransactions.createdAt, filters.toDate));
  if (filters.flow) conditions.push(eq(inventoryTransactions.flowType, filters.flow));
  if (filters.q) {
    const pattern = `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(or(
      ilike(itemsTable.code, pattern),
      ilike(itemsTable.name, pattern),
      ilike(sourceWrrItem.customerItemCode, pattern),
      ilike(lots.lotNumber, pattern),
      ilike(wrrDocuments.wrrNumber, pattern),
      ilike(wrrDocuments.commercialInvoiceNo, pattern),
      ilike(sourceWrr.wrrNumber, pattern),
      ilike(sourceWrr.commercialInvoiceNo, pattern),
      ilike(partiesTable.name, pattern),
      ilike(partiesTable.code, pattern),
    )!);
  }
  const where = and(...conditions);
  const sortColumns = {
    transactionNumber: inventoryTransactions.transactionNumber,
    movementType: inventoryTransactions.movementType,
    createdAt: inventoryTransactions.createdAt,
    itemCode: itemsTable.code,
    itemName: itemsTable.name,
    customerItemCode: sourceWrrItem.customerItemCode,
    lotNumber: lots.lotNumber,
    ipNumber: lots.ipNumber,
    qty: inventoryTransactions.qty,
    locationLabel: locations.label,
    wrrNumber: wrrDocuments.wrrNumber,
    organizationName: partiesTable.name,
  } as const;
  const sortColumn = input.sorting && input.sorting.id in sortColumns
    ? sortColumns[input.sorting.id as keyof typeof sortColumns]
    : inventoryTransactions.createdAt;
  const order = input.sorting
    ? input.sorting.desc ? desc(sortColumn) : asc(sortColumn)
    : desc(inventoryTransactions.createdAt);
  const raw = await db
    .select({
      transactionId: inventoryTransactions.id,
      transactionNumber: inventoryTransactions.transactionNumber,
      movementType: inventoryTransactions.movementType,
      createdAt: inventoryTransactions.createdAt,
      itemCode: itemsTable.code,
      itemName: itemsTable.name,
      customerItemCode: sourceWrrItem.customerItemCode,
      lotId: lots.id,
      lotNumber: lots.lotNumber,
      ipNumber: lots.ipNumber,
      qty: inventoryTransactions.qty,
      uom: sourceWrrItem.uom,
      flowType: inventoryTransactions.flowType,
      locationLabel: locations.label,
      wrrNumber: sql<string | null>`coalesce(${wrrDocuments.wrrNumber}, ${sourceWrr.wrrNumber})`,
      wrrId: sql<string | null>`coalesce(${wrrDocuments.id}, ${sourceWrr.id})`,
      organizationName: partiesTable.name,
      organizationCode: partiesTable.code,
      ciplReference: sql<string | null>`coalesce(${inventoryTransactions.commercialInvoiceNo}, ${wrrDocuments.commercialInvoiceNo}, ${sourceWrr.commercialInvoiceNo})`,
      performedByName: userProfiles.displayName,
      conformance: sql<string | null>`(
        select string_agg(distinct wil.conformance_status::text, ', ' order by wil.conformance_status::text)
        from ${wrrInspectionLogs} wil
        where wil.wrr_item_id = ${sourceWrrItem.id}
          or wil.wrr_id = coalesce(${wrrDocuments.id}, ${sourceWrr.id})
      )`,
    })
    .from(inventoryTransactions)
    .innerJoin(itemsTable, eq(itemsTable.id, inventoryTransactions.itemId))
    .innerJoin(lots, eq(lots.id, inventoryTransactions.lotId))
    .leftJoin(locations, eq(locations.id, inventoryTransactions.toLocationId))
    .leftJoin(wrrDocuments, eq(wrrDocuments.id, inventoryTransactions.wrrId))
    .leftJoin(sourceWrrItem, eq(sourceWrrItem.id, lots.wrrItemId))
    .leftJoin(sourceWrr, eq(sourceWrr.id, sourceWrrItem.wrrId))
    .leftJoin(partiesTable, eq(partiesTable.id, sql`coalesce(${wrrDocuments.vendorPartyId}, ${sourceWrr.vendorPartyId})`))
    .leftJoin(userProfiles, eq(userProfiles.id, inventoryTransactions.performedByUserId))
    .where(where)
    .orderBy(order, desc(inventoryTransactions.id))
    .limit(filters.limit)
    .offset(filters.offset) as IncomingLedgerRow[];
  const countRows = await db
    .select({ count: sql<string>`count(*)` })
    .from(inventoryTransactions)
    .innerJoin(itemsTable, eq(itemsTable.id, inventoryTransactions.itemId))
    .innerJoin(lots, eq(lots.id, inventoryTransactions.lotId))
    .leftJoin(wrrDocuments, eq(wrrDocuments.id, inventoryTransactions.wrrId))
    .leftJoin(sourceWrrItem, eq(sourceWrrItem.id, lots.wrrItemId))
    .leftJoin(sourceWrr, eq(sourceWrr.id, sourceWrrItem.wrrId))
    .leftJoin(partiesTable, eq(partiesTable.id, sql`coalesce(${wrrDocuments.vendorPartyId}, ${sourceWrr.vendorPartyId})`))
    .where(where) as Array<{ count: string | number }>;
  return { rows: raw.map((row) => ({ ...row, locationLabel: displayLocationLabel(row.locationLabel) })), total: Number(countRows[0]?.count ?? 0) };
}
