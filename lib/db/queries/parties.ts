// Party list and detail query helpers.
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §7 (Search, list, and detail)
//   specs/06-party-and-item-enrollment/tasks.md §3

import { and, eq, ilike, or, desc, sql, inArray, isNull, gte, lte, exists } from "drizzle-orm";
import { parties, partyRoles, partyRbeClassifications, partyFlowRelationships } from "@/lib/db/schema";
import { partyRoleEnum } from "@/lib/db/schema/enums";
import { textFilterPattern } from "@/lib/table-filter-values";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DbLike = { select: (...args: any[]) => any };

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type PartyListRow = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  email: string | null;
  isActive: boolean;
  createdAt: Date;
  roles?: string[];
};

export type PartyRoleRow = {
  id: string;
  role: string;
  createdAt: Date;
};

export type PartyFlowRelationshipRow = {
  id: string;
  relationship: string;
  isActive: boolean;
  createdAt: Date;
};

export type PartyDetail = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  address1: string | null;
  address2: string | null;
  paymentTerms: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  roles: PartyRoleRow[];
  flowRelationships: PartyFlowRelationshipRow[];
  rbeClassifications: string[];
};

export type ListResult<T> = {
  rows: T[];
  total: number;
};

export type ListPartiesOpts = {
  search?: string | null;
  limit?: number;
  offset?: number;
  filters?: Array<{ id: string; value: unknown }>;
};

/**
 * Returns the complete organization directory used by cross-master-data
 * filters. This intentionally is not paginated: callers use it to keep
 * organization selectors aligned with the full Organizations tab, including
 * organizations that do not currently own stock at a mapped location.
 *
 * Callers must gate by parties.read before invoking.
 */
export async function listPartyOrganizationNames(db: DbLike): Promise<string[]> {
  const rows = await db
    .select({ name: parties.name, role: partyRoles.role })
    .from(parties)
    .leftJoin(partyRoles, eq(partyRoles.partyId, parties.id))
    .orderBy(parties.name);

  const rolesByName = new Map<string, Set<string>>();
  for (const row of rows as Array<{ name: string | null; role: string | null }>) {
    const name = row.name?.trim();
    if (!name) continue;
    const roles = rolesByName.get(name) ?? new Set<string>();
    if (row.role) roles.add(row.role);
    rolesByName.set(name, roles);
  }

  return Array.from(
    rolesByName.entries(),
  )
    // End Customers are recipients, not warehouse stock owners. Hybrid
    // organizations remain available when they also hold a warehouse-side
    // role such as supplier, customer, or internal supplies.
    .filter(([, roles]) => roles.size === 0 || [...roles].some((role) => role !== "end_customer"))
    .map(([name]) => name)
    .sort((left, right) => left.localeCompare(right));
}

/** Business roles currently present in the organization directory. */
export async function listPartyRoleValues(db: DbLike): Promise<string[]> {
  const rows = await db
    .select({ role: partyRoles.role })
    .from(partyRoles)
    .orderBy(partyRoles.role);
  return [...new Set((rows as Array<{ role: string }>).map(({ role }) => role))];
}

/** Active organizations that may be selected as an outbound recipient. */
export async function listActiveEndCustomers(db: DbLike): Promise<Array<Pick<PartyListRow, "id" | "code" | "name">>> {
  const rows = await db
    .select({ id: parties.id, code: parties.code, name: parties.name })
    .from(parties)
    .innerJoin(partyRoles, eq(partyRoles.partyId, parties.id))
    .where(and(eq(parties.isActive, true), eq(partyRoles.role, "end_customer")))
    .orderBy(parties.name);
  return rows as Array<Pick<PartyListRow, "id" | "code" | "name">>;
}

export type FlowPartyOption = {
  id: string;
  code: string;
  name: string;
  relationship: "vmi_customer" | "trading_customer" | "trading_supplier" | "customer";
};

/** Active direct-customer relationships for flow-aware outbound selectors. */
export async function listActiveCustomerFlowParties(db: DbLike): Promise<FlowPartyOption[]> {
  const rows = await db
    .select({
      id: parties.id,
      code: parties.code,
      name: parties.name,
      relationship: partyFlowRelationships.relationship,
    })
    .from(parties)
    .innerJoin(partyRoles, eq(partyRoles.partyId, parties.id))
    .leftJoin(partyFlowRelationships, eq(partyFlowRelationships.partyId, parties.id))
    .where(and(
      eq(parties.isActive, true),
      eq(partyRoles.role, "customer"),
      or(isNull(partyFlowRelationships.id), eq(partyFlowRelationships.isActive, true)),
    ))
    .orderBy(parties.name);
  const deduped = new Map<string, FlowPartyOption>();
  for (const row of rows as Array<{ id: string; code: string; name: string; relationship: string | null }>) {
    const relationship = row.relationship === "vmi_customer" || row.relationship === "trading_customer"
      ? row.relationship
      : "customer";
    const key = `${row.id}:${relationship}`;
    if (!deduped.has(key)) deduped.set(key, { ...row, relationship });
  }
  return [...deduped.values()];
}

// ---------------------------------------------------------------------------
// listParties
// ---------------------------------------------------------------------------

/**
 * Returns a paginated list of parties, optionally filtered by a search string
 * matched against `code` and `name` (case-insensitive). Ordered by created_at DESC.
 *
 * RLS gate is applied at the data-access layer (PostgreSQL). This function
 * does not re-check application-layer capabilities — callers must gate before
 * invoking (parties.read minimum).
 */
export async function listParties(
  db: DbLike,
  opts: ListPartiesOpts = {},
): Promise<ListResult<PartyListRow>> {
  const limit = opts.limit ?? 25;
  const offset = opts.offset ?? 0;
  const search = opts.search?.trim() ?? null;

  const conditions = search ? [or(
    ilike(parties.code, `%${search}%`),
    ilike(parties.name, `%${search}%`),
    ilike(parties.contactPerson, `%${search}%`),
  )!] : [];
  for (const filter of opts.filters ?? []) {
    const values = Array.isArray(filter.value) ? filter.value.filter((value): value is string => typeof value === "string") : [];
    if (filter.id === "code" || filter.id === "name" || filter.id === "email") {
      const pattern = textFilterPattern(filter.value);
      const column = filter.id === "code" ? parties.code : filter.id === "name" ? parties.name : parties.email;
      if (pattern) conditions.push(ilike(column, pattern));
    } else if (filter.id === "roles" && values.length) {
      const roleValues = [...new Set(values.map((value) => value === "vendor" ? "supplier" : value))]
        .filter((value): value is typeof partyRoleEnum.enumValues[number] => partyRoleEnum.enumValues.includes(value as typeof partyRoleEnum.enumValues[number]));
      if (!roleValues.length) continue;
      conditions.push(exists(db.select({ partyId: partyRoles.partyId }).from(partyRoles).where(and(
        eq(partyRoles.partyId, parties.id),
        inArray(partyRoles.role, roleValues),
      ))));
    } else if (filter.id === "isActive" && typeof filter.value === "boolean") {
      conditions.push(eq(parties.isActive, filter.value));
    } else if (filter.id === "createdAt" && Array.isArray(filter.value)) {
      const [from, to] = filter.value;
      if (typeof from === "string" && from) conditions.push(gte(parties.createdAt, new Date(`${from}T00:00:00.000Z`)));
      if (typeof to === "string" && to) conditions.push(lte(parties.createdAt, new Date(`${to}T23:59:59.999Z`)));
    }
  }
  const whereClause = conditions.length ? and(...conditions) : undefined;

  const [rawRows, countRows] = await Promise.all([
    db.select({
      id: parties.id,
      code: parties.code,
      name: parties.name,
      contactPerson: parties.contactPerson,
      email: parties.email,
      isActive: parties.isActive,
      createdAt: parties.createdAt,
    })
    .from(parties)
    .where(whereClause)
    .orderBy(desc(parties.createdAt))
    .limit(limit)
    .offset(offset),
    db.select({ count: sql<string>`count(*)` })
      .from(parties)
      .where(whereClause),
  ]);
  const [countRow] = countRows;

  const partyIds = (rawRows as Array<{ id: string }>).map((r) => r.id);
  const rolesByParty = new Map<string, string[]>();

  if (partyIds.length > 0) {
    try {
      const roleRows = await db
        .select({
          partyId: partyRoles.partyId,
          role: partyRoles.role,
        })
        .from(partyRoles)
        .where(inArray(partyRoles.partyId, partyIds));

      for (const r of (roleRows as Array<{ partyId: string; role: string }>)) {
        const list = rolesByParty.get(r.partyId) ?? [];
        list.push(r.role);
        rolesByParty.set(r.partyId, list);
      }
    } catch {
      // Graceful fallback if party_roles table is unavailable
    }
  }

  const rows = (rawRows as Array<Omit<PartyListRow, "roles">>).map((row) => ({
    ...row,
    roles: rolesByParty.get(row.id) ?? [],
  })) as PartyListRow[];

  return {
    rows,
    total: Number(countRow?.count ?? 0),
  };
}

// ---------------------------------------------------------------------------
// getPartyWithRoles
// ---------------------------------------------------------------------------

/**
 * Returns a single party with all its party_roles rows, or null if not found.
 * Callers must gate by parties.read before invoking.
 */
export async function getPartyWithRoles(
  db: DbLike,
  id: string,
  requireComplete = false,
): Promise<PartyDetail | null> {
  const partyRows = await db
    .select({
      id: parties.id,
      code: parties.code,
      name: parties.name,
      contactPerson: parties.contactPerson,
      email: parties.email,
      phone: parties.phone,
      taxId: parties.taxId,
      address1: parties.address1,
      address2: parties.address2,
      paymentTerms: parties.paymentTerms,
      notes: parties.notes,
      isActive: parties.isActive,
      createdAt: parties.createdAt,
      updatedAt: parties.updatedAt,
    })
    .from(parties)
    .where(eq(parties.id, id))
    .limit(1);

  const party = partyRows[0] as PartyDetail | undefined;
  if (!party) return null;

  // The organization record is still useful when optional relationship
  // tables are unavailable during a staggered deployment. Treat these
  // supporting reads as best-effort instead of failing the entire detail page.
  let roleRows: PartyRoleRow[] = [];
  try {
    roleRows = (await db
      .select({
        id: partyRoles.id,
        role: partyRoles.role,
        createdAt: partyRoles.createdAt,
      })
      .from(partyRoles)
      .where(eq(partyRoles.partyId, id))
      .orderBy(partyRoles.role)) as PartyRoleRow[];
  } catch (error) {
    if (requireComplete) throw error;
    // Role data is optional for rendering the organization identity.
  }

  let rbeRows: Array<{ classification: string }> = [];
  try {
    rbeRows = (await db
      .select({ classification: partyRbeClassifications.classification })
      .from(partyRbeClassifications)
      .where(eq(partyRbeClassifications.partyId, id))
      .orderBy(partyRbeClassifications.classification)) as Array<{ classification: string }>;
  } catch (error) {
    if (requireComplete) throw error;
    // RBE classifications are optional for rendering the organization detail.
  }

  let flowRelationshipRows: PartyFlowRelationshipRow[] = [];
  try {
    flowRelationshipRows = (await db
      .select({
        id: partyFlowRelationships.id,
        relationship: partyFlowRelationships.relationship,
        isActive: partyFlowRelationships.isActive,
        createdAt: partyFlowRelationships.createdAt,
      })
      .from(partyFlowRelationships)
      .where(eq(partyFlowRelationships.partyId, id))
      .orderBy(partyFlowRelationships.relationship)) as PartyFlowRelationshipRow[];
  } catch (error) {
    if (requireComplete) throw error;
    // Relationship data is optional during staggered deployment.
  }

  return {
    ...party,
    roles: roleRows,
    flowRelationships: flowRelationshipRows,
    rbeClassifications: rbeRows.map((row) => row.classification.toUpperCase()),
  };
}

// ---------------------------------------------------------------------------
// Serialization & Code Suggestion Helpers
// ---------------------------------------------------------------------------

/**
 * Returns all active party organization codes for collision prevention and next-serial calculation.
 */
export async function getAllPartyCodes(db: DbLike): Promise<string[]> {
  const rows = await db
    .select({ code: parties.code })
    .from(parties);

  return (rows as Array<{ code: string }>).map((r) => r.code);
}

export const PARTY_ROLE_CODE_PREFIXES: Record<string, string[]> = {
  supplier: ["SUPPLIER", "SUP"],
  customer: ["CUSTOMER", "CUST"],
  end_customer: ["ENDCUST", "END_CUST", "ECUST"],
  internal_supplies: ["WH", "WAREHOUSE"],
};

const CANONICAL_ROLE_ORDER = [
  "supplier",
  "customer",
  "end_customer",
  "internal_supplies",
];

const ROLE_SHORT_TAGS: Record<string, string> = {
  supplier: "SUP",
  customer: "CUST",
  end_customer: "ENDCUST",
  internal_supplies: "WH",
};

const ROLE_FULL_TAGS: Record<string, string> = {
  supplier: "SUPPLIER",
  customer: "CUSTOMER",
  end_customer: "ENDCUST",
  internal_supplies: "WH",
};

/**
 * Computes the next serialized organization code for a given business role or set of roles.
 * - Single role: SUPPLIER-001, CUSTOMER-001, ENDCUST-001, WH-001, etc.
 * - Multi role: SUP-CUST-001, SUP-ENDCUST-001, CUST-WH-001, etc.
 * - No role / empty: ORG-001
 */
export function computeNextPartyCode(
  roles: string | string[] = [],
  existingCodes: string[] = []
): string {
  const roleList = (Array.isArray(roles) ? roles : [roles])
    .filter(Boolean)
    .map((r) => r.trim().toLowerCase());

  let primaryPrefix = "ORG";
  let searchPrefixes: string[] = ["ORG", "PTY"];

  if (roleList.length === 1) {
    const singleRole = roleList[0];
    searchPrefixes = PARTY_ROLE_CODE_PREFIXES[singleRole] || [singleRole.toUpperCase()];
    primaryPrefix = searchPrefixes[0];
  } else if (roleList.length > 1) {
    const sortedRoles = [...new Set(roleList)].sort((a, b) => {
      const idxA = CANONICAL_ROLE_ORDER.indexOf(a);
      const idxB = CANONICAL_ROLE_ORDER.indexOf(b);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });

    primaryPrefix = sortedRoles.map((r) => ROLE_SHORT_TAGS[r] || r.toUpperCase()).join("-");

    const fullTagCombined = sortedRoles.map((r) => ROLE_FULL_TAGS[r] || r.toUpperCase()).join("-");
    const underscoreShort = sortedRoles.map((r) => ROLE_SHORT_TAGS[r] || r.toUpperCase()).join("_");
    const underscoreFull = sortedRoles.map((r) => ROLE_FULL_TAGS[r] || r.toUpperCase()).join("_");

    searchPrefixes = Array.from(
      new Set([primaryPrefix, fullTagCombined, underscoreShort, underscoreFull])
    );
  }

  let maxNum = 0;
  for (const code of existingCodes) {
    if (!code) continue;
    const trimmed = code.trim();
    for (const p of searchPrefixes) {
      const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`^${escaped}-(\\d+)$`, "i");
      const match = trimmed.match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }
  }

  const nextNum = maxNum + 1;
  return `${primaryPrefix}-${String(nextNum).padStart(3, "0")}`;
}
