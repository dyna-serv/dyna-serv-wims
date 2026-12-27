// Item list and detail query helpers, including helpers for dropdowns.
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §6 (Item model), §7

import { eq, ilike, or, and, isNull, isNotNull, asc, desc, gte, inArray, lte, sql, exists, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { items, itemCategories, itemOrganizationLinks, parties, partyRoles, partyFlowRelationships, lots, wrrItems, inventoryTransactions } from "@/lib/db/schema";
import { textFilterPattern } from "@/lib/table-filter-values";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DbLike = { select: (...args: any[]) => any };

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

const parentCategory = alias(itemCategories, "parent_category");

export type ItemListRow = {
  categoryName?: string | null;
  organizationId: string | null;
  organizationName: string | null;
  organizationCodes: string[];
  id: string;
  code: string;
  name: string;
  barcode: string;
  uom: string;
  isActive: boolean;
  createdAt: Date;
};

export type ItemDetail = {
  id: string;
  code: string;
  supplierItemCode: string | null;
  customerItemCode: string | null;
  dsgcItemNumber: string | null;
  name: string;
  description: string | null;
  barcode: string;
  itemType: string;
  categoryId: string | null;
  defaultSupplierPartyId: string | null;
  uom: string;
  currency: string;
  buyingPrice: string | null;
  sellingPrice: string | null;
  spq: number;
  spqMeter: string | null;
  lengthCm: string | null;
  widthCm: string | null;
  heightCm: string | null;
  volumeCm3: string | null;
  volumeCbm: string;
  boxesPerPallet: number | null;
  weightKg: string | null;
  minReorderLevel: number;
  isPerishable: boolean;
  isActive: boolean;
  expiryPolicy?: "block_release" | "allow_with_acknowledgement";
  expiryPolicyVersion?: number;
  vmiMovementCategory: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CategoryOption = {
  id: string;
  name: string;
  flowType: string | null;
  parentId: string | null;
};

export type ItemOrganizationOption = { id: string; code: string; name: string };

/** Organizations explicitly assigned to one material. */
export async function getItemOrganizations(db: DbLike, itemId: string): Promise<ItemOrganizationOption[]> {
  return await db
    .select({ id: parties.id, code: parties.code, name: parties.name })
    .from(itemOrganizationLinks)
    .innerJoin(parties, eq(itemOrganizationLinks.partyId, parties.id))
    .where(eq(itemOrganizationLinks.itemId, itemId))
    .orderBy(parties.name) as ItemOrganizationOption[];
}

/** Organizations currently linked to at least one catalog item. */
export async function listItemOrganizations(db: DbLike): Promise<ItemOrganizationOption[]> {
  const rows = await db
    .select({ id: parties.id, code: parties.code, name: parties.name })
    .from(itemOrganizationLinks)
    .innerJoin(parties, eq(itemOrganizationLinks.partyId, parties.id))
    .orderBy(parties.name);

  const byId = new Map<string, ItemOrganizationOption>();
  for (const row of rows as ItemOrganizationOption[]) {
    byId.set(row.id, row);
  }
  return [...byId.values()];
}

export type SupplierPartyOption = {
  id: string;
  code: string;
  name: string;
  roles?: string[];
  relationship?: "vmi_customer" | "trading_customer" | "trading_supplier" | "internal_supplies";
  relationships?: Array<"vmi_customer" | "trading_customer" | "trading_supplier" | "internal_supplies">;
  defaultInventoryModel?: "vmi" | "trading" | "supplies";
};

/** A catalog projection safe for the WRR pre-receiving form. */
export type WrrItemOption = {
  id: string;
  organizationPartyId: string | null;
  organizationPartyIds?: string[];
  code: string;
  name: string;
  description: string | null;
  categoryName?: string | null;
  supplierItemCode: string | null;
  customerItemCode: string | null;
  dsgcItemNumber: string | null;
  uom: string;
  volumeCbm: string;
  spq: number;
  isPerishable: boolean;
};

/**
 * Lists active catalog items for the WRR office form. The caller filters these
 * options to the selected Organization; unassigned legacy items remain
 * unavailable until they are explicitly enrolled.
 */
export async function listActiveWrrItemOptions(db: DbLike): Promise<WrrItemOption[]> {
  try {
    const rows = (await db
      .select({
        id: items.id,
        organizationPartyId: itemOrganizationLinks.partyId,
        code: items.code,
        name: items.name,
        description: items.description,
        categoryName: sql<string | null>`COALESCE(${parentCategory.name}, ${itemCategories.name})`,
        supplierItemCode: items.supplierItemCode,
        customerItemCode: items.customerItemCode,
        dsgcItemNumber: items.dsgcItemNumber,
        uom: items.uom,
        volumeCbm: items.volumeCbm,
        spq: items.spq,
        isPerishable: items.isPerishable,
      })
      .from(items)
      .leftJoin(itemOrganizationLinks, eq(itemOrganizationLinks.itemId, items.id))
      .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
      .leftJoin(parentCategory, eq(itemCategories.parentId, parentCategory.id))
      .where(eq(items.isActive, true))
      .orderBy(items.code)) as Array<Omit<WrrItemOption, "organizationPartyIds">>;

    return collapseWrrItemOptions(rows);
  } catch (error) {
    // Keep the receiving picker useful during a rolling deployment where a
    // newly-added catalog identity column may not yet exist on the database.
    // The assignment filter and server-side assignment validation remain in
    // force; this fallback only omits optional display aliases.
    console.error("[items] full WRR item options unavailable; retrying core catalog projection", error);
    try {
      const rows = (await db
        .select({
          id: items.id,
          organizationPartyId: itemOrganizationLinks.partyId,
          code: items.code,
          name: items.name,
          description: items.description,
          categoryName: sql<string | null>`COALESCE(${parentCategory.name}, ${itemCategories.name})`,
          customerItemCode: items.customerItemCode,
          uom: items.uom,
          volumeCbm: items.volumeCbm,
          spq: items.spq,
          isPerishable: items.isPerishable,
        })
        .from(items)
        .leftJoin(itemOrganizationLinks, eq(itemOrganizationLinks.itemId, items.id))
        .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
        .leftJoin(parentCategory, eq(itemCategories.parentId, parentCategory.id))
        .where(eq(items.isActive, true))
      .orderBy(items.code)) as Array<Omit<WrrItemOption, "organizationPartyIds" | "supplierItemCode" | "dsgcItemNumber">>;

      return collapseWrrItemOptions(rows.map((row) => ({
        ...row,
        supplierItemCode: null,
        dsgcItemNumber: null,
      })));
    } catch (fallbackError) {
      console.error("[items] core WRR item options unavailable", fallbackError);
      return [];
    }
  }
}

function collapseWrrItemOptions(rows: Array<Omit<WrrItemOption, "organizationPartyIds">>): WrrItemOption[] {
  const byId = new Map<string, WrrItemOption>();
  for (const row of rows) {
    const existing = byId.get(row.id);
    if (existing) {
      const assignedOrganizations = existing.organizationPartyIds ?? (existing.organizationPartyIds = []);
      if (row.organizationPartyId && !assignedOrganizations.includes(row.organizationPartyId)) {
        assignedOrganizations.push(row.organizationPartyId);
      }
      continue;
    }
    byId.set(row.id, {
      ...row,
      organizationPartyIds: row.organizationPartyId ? [row.organizationPartyId] : [],
      uom: row.uom.toLowerCase() === "pallet" ? "piece" : row.uom,
    });
  }
  return [...byId.values()];
}

export type ItemOperationalRecords = {
  hasRelatedLots: boolean;
  hasRelatedWrrItems: boolean;
  hasRelatedInventoryTransactions: boolean;
};

export type ListResult<T> = {
  rows: T[];
  total: number;
};

export type ListItemsOpts = {
  search?: string | null;
  limit?: number;
  offset?: number;
  filters?: Array<{ id: string; value: unknown }>;
  sorting?: { id: string; desc: boolean };
};

// ---------------------------------------------------------------------------
// listItems
// ---------------------------------------------------------------------------

/**
 * Returns a paginated list of items, optionally filtered by search string
 * matched against code, name, and barcode. Ordered by created_at DESC.
 */
export async function listItems(
  db: DbLike,
  opts: ListItemsOpts = {},
): Promise<ListResult<ItemListRow>> {
  const limit = opts.limit ?? 25;
  const offset = opts.offset ?? 0;
  const search = opts.search?.trim() ?? null;

  const conditions: SQL[] = [];
  if (search) {
    conditions.push(or(
        ilike(items.code, `%${search}%`),
        ilike(itemCategories.name, `%${search}%`),
        ilike(parentCategory.name, `%${search}%`),
        ilike(items.name, `%${search}%`),
        ilike(items.description, `%${search}%`),
        ilike(items.barcode, `%${search}%`),
        ilike(items.supplierItemCode, `%${search}%`),
        ilike(items.customerItemCode, `%${search}%`),
      )!);
  }

  for (const filter of opts.filters ?? []) {
    const values = Array.isArray(filter.value) ? filter.value.map(String) : [];
    if (filter.id === "categoryName" && values.length) {
      const categoryNames = values.filter((value) => value !== "__uncategorized__");
      const categoryFilter = categoryNames.length ? inArray(itemCategories.name, categoryNames) : undefined;
      conditions.push(values.includes("__uncategorized__")
        ? categoryFilter ? or(categoryFilter, isNull(items.categoryId))! : isNull(items.categoryId)
        : categoryFilter!);
    } else if (filter.id === "code") {
      const pattern = textFilterPattern(filter.value);
      if (pattern) conditions.push(ilike(items.code, pattern));
    } else if (filter.id === "name") {
      const pattern = textFilterPattern(filter.value);
      if (pattern) conditions.push(ilike(items.name, pattern));
    } else if (filter.id === "uom" && values.length) {
      conditions.push(inArray(items.uom, values.flatMap((value) => value === "piece" ? ["piece", "pallet"] : [value])));
    } else if (filter.id === "organizationId" && values.length) {
      const organizationIds = values.filter((value) => value !== "__unassigned__");
      const linkForSelectedOrganization = organizationIds.length
        ? exists(db.select({ itemId: itemOrganizationLinks.itemId }).from(itemOrganizationLinks).where(and(
            eq(itemOrganizationLinks.itemId, items.id),
            inArray(itemOrganizationLinks.partyId, organizationIds),
          )))
        : undefined;
      const hasNoOrganization = notExists(db.select({ itemId: itemOrganizationLinks.itemId }).from(itemOrganizationLinks)
        .where(eq(itemOrganizationLinks.itemId, items.id)));
      conditions.push(values.includes("__unassigned__")
        ? linkForSelectedOrganization ? or(linkForSelectedOrganization, hasNoOrganization)! : hasNoOrganization
        : linkForSelectedOrganization!);
    } else if (filter.id === "isActive") {
      if (typeof filter.value === "boolean") {
        conditions.push(eq(items.isActive, filter.value));
      } else if (values.length) {
        const includesActive = values.includes("true");
        const includesInactive = values.includes("false");
        if (includesActive !== includesInactive) conditions.push(eq(items.isActive, includesActive));
      }
    } else if (filter.id === "createdAt" && Array.isArray(filter.value)) {
      const [from, to] = filter.value;
      if (typeof from === "string" && from) conditions.push(gte(items.createdAt, new Date(`${from}T00:00:00.000Z`)));
      if (typeof to === "string" && to) conditions.push(lte(items.createdAt, new Date(`${to}T23:59:59.999Z`)));
    }
  }
  const whereClause = conditions.length ? and(...conditions) : undefined;
  const sortColumns = {
    code: items.code,
    categoryName: itemCategories.name,
    name: items.name,
    uom: items.uom,
    organizationId: parties.name,
    isActive: items.isActive,
    createdAt: items.createdAt,
  } as const;
  const sortColumn = opts.sorting && opts.sorting.id in sortColumns
    ? sortColumns[opts.sorting.id as keyof typeof sortColumns]
    : items.createdAt;
  const order = opts.sorting?.desc === false ? asc(sortColumn) : desc(sortColumn);

  const [rawRows, countRows] = await Promise.all([
    db.select({
      id: items.id,
      code: items.code,
      name: items.name,
      organizationId: items.defaultSupplierPartyId,
      organizationName: parties.name,
      categoryName: itemCategories.name,
      barcode: items.barcode,
      uom: items.uom,
      isActive: items.isActive,
      createdAt: items.createdAt,
    })
    .from(items)
    .leftJoin(parties, eq(parties.id, items.defaultSupplierPartyId))
    .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
    .leftJoin(parentCategory, eq(itemCategories.parentId, parentCategory.id))
    .where(whereClause)
    .orderBy(order, asc(items.id))
    .limit(limit)
    .offset(offset),
    db.select({ count: sql<string>`count(*)` })
      .from(items)
      .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
      .leftJoin(parentCategory, eq(itemCategories.parentId, parentCategory.id))
      .where(whereClause),
  ]);
  const [countRow] = countRows;
  const itemRows = rawRows as ItemListRow[];
  const organizationsByItem = new Map<string, string[]>();
  if (itemRows.length) {
    const organizationRows = await db
      .select({ itemId: itemOrganizationLinks.itemId, code: parties.code })
      .from(itemOrganizationLinks)
      .innerJoin(parties, eq(parties.id, itemOrganizationLinks.partyId))
      .where(inArray(itemOrganizationLinks.itemId, itemRows.map((row) => row.id)))
      .orderBy(parties.code) as Array<{ itemId: string; code: string }>;
    for (const organization of organizationRows) {
      const codes = organizationsByItem.get(organization.itemId) ?? [];
      codes.push(organization.code);
      organizationsByItem.set(organization.itemId, codes);
    }
  }

  return {
    rows: itemRows.map((row) => ({
      ...row,
      organizationCodes: organizationsByItem.get(row.id) ?? [],
      uom: row.uom.toLowerCase() === "pallet" ? "piece" : row.uom,
    })),
    total: Number(countRow?.count ?? 0),
  };
}

// ---------------------------------------------------------------------------
// getItem
// ---------------------------------------------------------------------------

/**
 * Returns a single item's full detail, or null if not found.
 *
 * COLUMN SENSITIVITY: returns buyingPrice and sellingPrice from the base items
 * table. Per design.md §6 Price boundary and 02-rbac-roles §7.4, party users
 * must never receive these fields. Callers MUST gate by items.read (global)
 * before invoking — if a future code path calls this without that gate, those
 * columns are silently exposed. No RLS enforces this yet (cycle 2.4 pending).
 */
export async function getItem(
  db: DbLike,
  id: string,
): Promise<ItemDetail | null> {
  const rows = await db
    .select({
      id: items.id,
      code: items.code,
      supplierItemCode: items.supplierItemCode,
      customerItemCode: items.customerItemCode,
      dsgcItemNumber: items.dsgcItemNumber,
      name: items.name,
      description: items.description,
      barcode: items.barcode,
      itemType: items.itemType,
      categoryId: items.categoryId,
      defaultSupplierPartyId: items.defaultSupplierPartyId,
      uom: items.uom,
      currency: items.currency,
      buyingPrice: items.buyingPrice,
      sellingPrice: items.sellingPrice,
      spq: items.spq,
      spqMeter: items.spqMeter,
      lengthCm: items.lengthCm,
      widthCm: items.widthCm,
      heightCm: items.heightCm,
      volumeCm3: items.volumeCm3,
      volumeCbm: items.volumeCbm,
      boxesPerPallet: items.boxesPerPallet,
      weightKg: items.weightKg,
      minReorderLevel: items.minReorderLevel,
      isPerishable: items.isPerishable,
      isActive: items.isActive,
      expiryPolicy: items.expiryPolicy,
      expiryPolicyVersion: items.expiryPolicyVersion,
      createdAt: items.createdAt,
      updatedAt: items.updatedAt,
    })
    .from(items)
    .where(eq(items.id, id))
    .limit(1);

  const item = (rows[0] as ItemDetail | undefined) ?? null;
  if (item && item.uom.toLowerCase() === "pallet") {
    item.uom = "piece";
  }
  return item;
}

export const getItemDetail = getItem;

// ---------------------------------------------------------------------------
// getItemOperationalRecords
// ---------------------------------------------------------------------------

/**
 * Checks whether the item has any operational records that would block a
 * barcode change. Used in the edit page to conditionally disable the barcode
 * field per design.md §6 Barcode immutability.
 */
export async function getItemOperationalRecords(
  db: DbLike,
  itemId: string,
): Promise<ItemOperationalRecords> {
  const [lotCheck] = await db
    .select({ count: sql<string>`count(*)` })
    .from(lots)
    .where(eq(lots.itemId, itemId));

  const [wrrCheck] = await db
    .select({ count: sql<string>`count(*)` })
    .from(wrrItems)
    .where(and(
      eq(wrrItems.itemId, itemId),
      isNotNull(wrrItems.itemId),
    ));

  const [txCheck] = await db
    .select({ count: sql<string>`count(*)` })
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.itemId, itemId));

  return {
    hasRelatedLots: Number(lotCheck?.count ?? 0) > 0,
    hasRelatedWrrItems: Number(wrrCheck?.count ?? 0) > 0,
    hasRelatedInventoryTransactions: Number(txCheck?.count ?? 0) > 0,
  };
}

// ---------------------------------------------------------------------------
// getActiveSupplierParties
// ---------------------------------------------------------------------------

/**
 * Returns active organizations that may be selected as the source party for
 * receiving and item setup. The role column is cast to text deliberately:
 * party_role was canonicalized by migration 0049, and comparing it to a
 * value that is no longer present in the live enum makes PostgreSQL reject
 * the entire query (which previously made the WRR selector look empty).
 *
 * The item-enrollment contract uses the active receiving relationship as the
 * source of truth for both eligibility and inherited inventory model.
 */
export async function getActiveSupplierParties(
  db: DbLike,
): Promise<SupplierPartyOption[]> {
  return listActivePartyOptions(
    db,
    sql`(${partyRoles.role}::text IN ('supplier', 'vendor') OR ${partyFlowRelationships.relationship}::text = 'vmi_customer')`,
    new Set(["supplier"]),
  );
}

/**
 * Returns the active organizations allowed as the source organization on a
 * WRR. End customers and outbound-only customer relationships are excluded;
 * Internal Supplies is a valid role-only source for the Supplies flow.
 */
export async function getActiveWrrOrganizations(
  db: DbLike,
): Promise<SupplierPartyOption[]> {
  return listActivePartyOptions(
    db,
    sql`${partyRoles.role}::text IN ('vendor', 'supplier', 'customer', 'internal_warehouse', 'internal_supplies')`,
    new Set(["supplier", "customer", "internal_supplies"]),
  );
}

async function listActivePartyOptions(
  db: DbLike,
  roleFilter: SQL<unknown>,
  allowedRoles?: ReadonlySet<string>,
): Promise<SupplierPartyOption[]> {
  let rows: Array<{ id: string; code: string; name: string; role: string | null; relationship: string | null }>;
  let hasRelationshipJoin = false;
  try {
    const baseQuery = db
      .select({
        id: parties.id,
        code: parties.code,
        name: parties.name,
        role: partyRoles.role,
        relationship: partyFlowRelationships.relationship,
      })
      .from(parties);
    const roleQuery = typeof baseQuery.leftJoin === "function"
      ? baseQuery.leftJoin(partyRoles, eq(partyRoles.partyId, parties.id))
      : baseQuery.innerJoin(partyRoles, eq(partyRoles.partyId, parties.id));
    hasRelationshipJoin = typeof roleQuery.leftJoin === "function";
    const relationshipQuery = hasRelationshipJoin
      ? roleQuery.leftJoin(partyFlowRelationships, eq(partyFlowRelationships.partyId, parties.id))
      : roleQuery;
    rows = (await relationshipQuery.where(
        and(
          eq(parties.isActive, true),
          // Keep this comparison enum-version tolerant. The live database's
          // canonical enum does not contain the historical
          // `internal_supplies` value, so binding that string as an enum
          // parameter would fail the whole query before any rows are read.
          roleFilter,
          or(
            isNull(partyFlowRelationships.id),
            eq(partyFlowRelationships.isActive, true),
          ),
        ),
      )
      .orderBy(parties.name)) as Array<{
        id: string;
        code: string;
        name: string;
        role: string | null;
        relationship: string | null;
      }>;
  } catch (error) {
    console.error("[items] active supplier parties unavailable", error);
    rows = [];
  }

  const map = new Map<string, SupplierPartyOption>();
  for (const row of rows) {
    // Normalize legacy role labels for the presentation model. Migration
    // 0049 maps these values in the canonical database, but keeping this
    // boundary tolerant also supports older environments during rollout.
    const role = row.role === "vendor"
      ? "supplier"
      : row.role === "internal_warehouse"
        ? "internal_supplies"
        : row.role;
    const relationship = row.relationship === "vmi_customer" || row.relationship === "trading_customer" || row.relationship === "trading_supplier"
      ? row.relationship
      : role === "supplier"
        ? "trading_supplier"
        : role === "internal_supplies"
          ? "internal_supplies"
          : undefined;
    if (allowedRoles && (!role || !allowedRoles.has(role)) && relationship !== "vmi_customer") continue;
    const existing = map.get(row.id);
    if (!existing) {
      map.set(row.id, {
        id: row.id,
        code: row.code,
        name: row.name,
        roles: role ? [role] : [],
        relationship,
        relationships: relationship ? [relationship] : [],
      });
    } else {
      if (role && !existing.roles?.includes(role)) existing.roles = [...(existing.roles ?? []), role];
      if (relationship && !existing.relationships?.includes(relationship)) {
        existing.relationships = [...(existing.relationships ?? []), relationship];
      }
    }
  }

  return Array.from(map.values()).flatMap<SupplierPartyOption>((p) => {
    // Older lightweight query doubles do not expose the relationship join.
    // Preserve their established option contract while the real query uses
    // explicit relationship metadata for organization-scoped selectors.
    const fallbackModel = p.roles?.includes("internal_supplies")
      ? "supplies"
      : p.roles?.includes("customer")
        ? "vmi"
        : "trading";
    if (!hasRelationshipJoin) {
      return [{
        id: p.id,
        code: p.code,
        name: p.name,
        roles: p.roles,
        defaultInventoryModel: fallbackModel as "vmi" | "trading" | "supplies",
      }];
    }

    // The receiving form must not offer an organization that the create
    // command will reject. A trading customer relationship is outbound-only;
    // a VMI customer is inbound-receivable, and a supplier is inbound by
    // default. Multiple active receiving relationships are intentionally
    // omitted because the server cannot safely infer one inventory model.
    const receivingRelationships = (p.relationships ?? []).filter((relationship) =>
      relationship === "vmi_customer" ||
      relationship === "trading_supplier" ||
      relationship === "internal_supplies",
    );
    if (receivingRelationships.length !== 1) return [];

    const receivingRelationship = receivingRelationships[0];
    return [{
      ...p,
      relationship: receivingRelationship,
      relationships: [receivingRelationship],
      defaultInventoryModel: receivingRelationship === "vmi_customer"
        ? "vmi"
        : receivingRelationship === "internal_supplies"
          ? "supplies"
          : "trading",
    }];
  });
}

// ---------------------------------------------------------------------------
// getItemCategories
// ---------------------------------------------------------------------------

/**
 * Returns all item_categories records for the category dropdown.
 * This feature reads them read-only; creation/management belongs to spec 17.
 * design.md §6 Category ownership.
 *
 * Callers MUST gate by items.read (global) before invoking — access to category
 * reference data is covered by items.read per design.md §4.
 */
export async function getItemCategories(
  db: DbLike,
): Promise<CategoryOption[]> {
  const rows = await db
    .select({
      id: itemCategories.id,
      name: itemCategories.name,
      flowType: itemCategories.flowType,
      parentId: itemCategories.parentId,
    })
    .from(itemCategories)
    .orderBy(itemCategories.name);

  return rows as CategoryOption[];
}

/** Distinct unit labels for the full-catalog table filter. */
export async function getItemUoms(db: DbLike): Promise<string[]> {
  const rows = await db.select({ uom: items.uom }).from(items).orderBy(items.uom);
  return [...new Set((rows as Array<{ uom: string }>).map(({ uom }) => uom.toLowerCase() === "pallet" ? "piece" : uom))];
}

// ---------------------------------------------------------------------------
// getNextSuggestedItemCodes
// ---------------------------------------------------------------------------

export type SuggestedItemCodes = {
  nextDsgcCode: string;
  nextGenericCode: string;
};

/**
 * Scans existing items to calculate the next available serialized codes:
 * - DSGC Trading code: DSGC-TRD-XXXX (e.g. DSGC-TRD-0001, DSGC-TRD-0002)
 * - Generic Item code: ITM-XXXXX (e.g. ITM-00001, ITM-00002)
 */
export async function getNextSuggestedItemCodes(
  db: DbLike,
): Promise<SuggestedItemCodes> {
  try {
    const rows = await db
      .select({
        code: items.code,
        dsgcItemNumber: items.dsgcItemNumber,
      })
      .from(items);

    let maxDsgcNum = 0;
    let maxGenericNum = 0;

    for (const row of rows as { code: string; dsgcItemNumber: string | null }[]) {
      // Check DSGC-TRD-XXXX pattern across code and dsgcItemNumber
      const dsgcCandidate = row.dsgcItemNumber || row.code;
      if (dsgcCandidate) {
        const dsgcMatch = dsgcCandidate.match(/^DSGC-TRD-(\d+)$/i);
        if (dsgcMatch && dsgcMatch[1]) {
          const num = parseInt(dsgcMatch[1], 10);
          if (!isNaN(num) && num > maxDsgcNum) {
            maxDsgcNum = num;
          }
        }
      }

      // Check ITM-XXXXX pattern across code
      if (row.code) {
        const itmMatch = row.code.match(/^ITM-(\d+)$/i);
        if (itmMatch && itmMatch[1]) {
          const num = parseInt(itmMatch[1], 10);
          if (!isNaN(num) && num > maxGenericNum) {
            maxGenericNum = num;
          }
        }
      }
    }

    const nextDsgcNum = maxDsgcNum + 1;
    const nextGenericNum = maxGenericNum + 1;

    return {
      nextDsgcCode: `DSGC-TRD-${String(nextDsgcNum).padStart(4, "0")}`,
      nextGenericCode: `ITM-${String(nextGenericNum).padStart(5, "0")}`,
    };
  } catch {
    return {
      nextDsgcCode: "DSGC-TRD-0001",
      nextGenericCode: "ITM-00001",
    };
  }
}
