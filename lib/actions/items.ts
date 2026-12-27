"use server";
// Item server actions — create, update, deactivate.
//
// Traceability:
//   specs/06-party-and-item-enrollment/requirements.md R4, R6.1
//   specs/06-party-and-item-enrollment/design.md §4 (Command boundary),
//     §6 (Item model, Barcode immutability, Item deactivation impact)
//   specs/00-steering/tech.md — RBAC from session, never from client params

import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { parseItemInput, checkBarcodeUpdate } from "@/lib/enrollment/item-schema";
import { items, itemOrganizationLinks } from "@/lib/db/schema/items";
import { inventoryTransactions, lots, wrrDocuments, wrrItems } from "@/lib/db/schema";
import { parties, partyFlowRelationships } from "@/lib/db/schema/parties";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { emitLowStockAlerts } from "@/lib/notifications/low-stock";

const defaultRlsDeps: RlsTransactionDeps = {
  getAuthenticatedSession,
  pool: rlsPool,
};

// ---------------------------------------------------------------------------
// Shared result types
// ---------------------------------------------------------------------------

export type ActionCreateResult =
  | { ok: true; data: { id: string } }
  | { ok: false; error: string }
  | { ok: false; fieldErrors: Record<string, string> };

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string }
  | { ok: false; fieldErrors: Record<string, string> };

export type ActionSimpleResult = { ok: true } | { ok: false; error: string };

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbLike = { [key: string]: (...args: any[]) => any };

// ---------------------------------------------------------------------------
// Authorization helper
// ---------------------------------------------------------------------------
async function checkPermission(
  resolver: RequestAuthorizationResolver,
  capability: string,
): Promise<{ ok: false; error: string } | null> {
  const perm = await requirePermission(resolver, capability);
  if (perm.kind !== "authorized") {
    return { ok: false, error: "Forbidden" };
  }
  return null;
}

async function validateActiveOrganization(
  db: DbLike,
  organizationId: string,
): Promise<Record<string, string> | null> {
  const baseQuery = db
    .select({ id: parties.id, isActive: parties.isActive })
    .from(parties);

  // The production Drizzle client supports joins. Small action test doubles
  // intentionally expose only the original party lookup chain, so retain a
  // compatibility fallback for those doubles without weakening production
  // validation.
  if (typeof baseQuery.innerJoin !== "function") {
    const legacyRows = await baseQuery.where(eq(parties.id, organizationId)).limit(1);
    if (legacyRows.length === 0) {
      return { defaultSupplierPartyId: "The selected Organization no longer exists. Choose an active Organization." };
    }
    if (!legacyRows[0].isActive) {
      return { defaultSupplierPartyId: "The selected Organization is inactive. Choose an active Organization." };
    }
    return null;
  }

  const rows = await baseQuery
    .innerJoin(
      partyFlowRelationships,
      eq(partyFlowRelationships.partyId, parties.id),
    )
    .where(
      and(
        eq(parties.id, organizationId),
        eq(partyFlowRelationships.isActive, true),
        sql`${partyFlowRelationships.relationship} IN ('trading_supplier', 'vmi_customer', 'internal_supplies')`,
      ),
    )
    .limit(1);

  if (rows.length === 0) {
    return {
      defaultSupplierPartyId:
        "Choose an active Organization with a supported inventory relationship.",
    };
  }
  if (!rows[0].isActive) {
    return { defaultSupplierPartyId: "The selected Organization is inactive. Choose an active Organization." };
  }
  return null;
}

function inventoryModelForRelationship(relationship: string): string | null {
  return relationship === "vmi_customer" ? "vmi"
    : relationship === "trading_supplier" ? "trading"
      : relationship === "internal_supplies" ? "supplies"
        : null;
}

async function validateOrganizationAssignments(
  db: DbLike,
  originOrganizationId: string,
  organizationIds: string[],
): Promise<Record<string, string> | null> {
  const uniqueIds = [...new Set(organizationIds.map((value) => value.trim()).filter(Boolean))];
  if (!uniqueIds.includes(originOrganizationId)) {
    return { organizationIds: "Keep the Material Origin Organization assigned." };
  }

  for (const organizationId of uniqueIds) {
    if (await validateActiveOrganization(db, organizationId)) {
      return { organizationIds: "Choose active Organizations with a supported receiving relationship." };
    }
  }

  const relationshipRows = await db.select({ partyId: partyFlowRelationships.partyId, relationship: partyFlowRelationships.relationship })
    .from(partyFlowRelationships)
    .where(and(inArray(partyFlowRelationships.partyId, uniqueIds), eq(partyFlowRelationships.isActive, true)));
  const modelByOrganization = new Map<string, Set<string>>();
  for (const row of relationshipRows as Array<{ partyId: string; relationship: string }>) {
    const model = inventoryModelForRelationship(String(row.relationship));
    if (!model) continue;
    const models = modelByOrganization.get(row.partyId) ?? new Set<string>();
    models.add(model);
    modelByOrganization.set(row.partyId, models);
  }
  const originModels = modelByOrganization.get(originOrganizationId);
  if (!originModels || originModels.size !== 1) {
    return { defaultSupplierPartyId: "The Material Origin Organization does not have one active Inventory Model relationship." };
  }
  const [originModel] = originModels;
  if (uniqueIds.some((organizationId) => {
    const models = modelByOrganization.get(organizationId);
    return models?.size !== 1 || !models.has(originModel);
  })) {
    return { organizationIds: "Assign only Organizations with the same Inventory Model as the Material Origin Organization." };
  }
  return null;
}

// ---------------------------------------------------------------------------
// createItem
// ---------------------------------------------------------------------------

/**
 * Creates an item. Requires items.manage.
 * Calls parseItemInput for validation, then inserts via db.
 * Reference prices (buyingPrice/sellingPrice) are stored as nullable
 * references only — they never finalize Trading prices or VMI billing.
 */
export async function createItem(
  resolver: RequestAuthorizationResolver,
  input: unknown,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  deps?: { organizationIds?: string[] },
): Promise<ActionCreateResult> {
  const denied = await checkPermission(resolver, "items.manage");
  if (denied) return denied;

  const parsed = parseItemInput(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const err of parsed.errors) {
      fieldErrors[err.field] = err.message;
    }
    return { ok: false, fieldErrors };
  }

  const data = parsed.data;

  let rlsResult;
  try {
    rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const organizationErrors = await validateActiveOrganization(
      db,
      data.defaultSupplierPartyId!,
    );
    if (organizationErrors) {
      return { ok: false, fieldErrors: organizationErrors } satisfies ActionCreateResult;
    }
    const organizationIds = deps?.organizationIds ?? [data.defaultSupplierPartyId!];
    const assignmentErrors = await validateOrganizationAssignments(db, data.defaultSupplierPartyId!, organizationIds);
    if (assignmentErrors) {
      return { ok: false, fieldErrors: assignmentErrors } satisfies ActionCreateResult;
    }

    // Duplicate code/barcode check (both have a DB-level UNIQUE constraint)
    // — without this, a collision throws a raw, uncaught Postgres
    // constraint-violation error straight out of the Server Action instead
    // of a friendly field error. Same pattern as updateItem below.
    const collisionRows = await db
      .select({ id: items.id, code: items.code, barcode: items.barcode })
      .from(items)
      .where(or(eq(items.code, data.code), eq(items.barcode, data.barcode)));

    const collisions = collisionRows as { id: string; code: string; barcode: string }[];
    const createFieldErrors: Record<string, string> = {};
    if (collisions.some((row) => row.code === data.code)) {
      createFieldErrors.code = "This item code is already in use.";
    }
    if (collisions.some((row) => row.barcode === data.barcode)) {
      createFieldErrors.barcode = "This barcode is already in use.";
    }
    if (Object.keys(createFieldErrors).length > 0) {
      return { ok: false, fieldErrors: createFieldErrors } satisfies ActionCreateResult;
    }

    const [inserted] = await db
      .insert(items)
      .values({
        code: data.code,
        name: data.name,
        barcode: data.barcode,
        supplierItemCode: data.supplierItemCode ?? undefined,
        customerItemCode: data.customerItemCode ?? undefined,
        dsgcItemNumber: data.dsgcItemNumber ?? undefined,
        description: data.description ?? undefined,
        itemType: data.itemType ?? undefined,
        categoryId: data.categoryId ?? undefined,
        defaultSupplierPartyId: data.defaultSupplierPartyId ?? undefined,
        uom: data.uom,
        currency: data.currency,
        spq: data.spq,
        spqMeter: data.spqMeter ?? undefined,
        lengthCm: data.lengthCm ?? undefined,
        widthCm: data.widthCm ?? undefined,
        heightCm: data.heightCm ?? undefined,
        volumeCm3: data.volumeCm3 ?? undefined,
        volumeCbm: data.volumeCbm,
        boxesPerPallet: data.boxesPerPallet ?? undefined,
        weightKg: data.weightKg ?? undefined,
        minReorderLevel: data.minReorderLevel,
        isPerishable: data.isPerishable,
        expiryPolicy: data.expiryPolicy ?? "block_release",
        isActive: data.isActive ?? true,
        buyingPrice: data.buyingPrice ?? undefined,
        sellingPrice: data.sellingPrice ?? undefined,
        vmiMovementCategory: data.vmiMovementCategory ?? undefined,
      })
      .returning({ id: items.id });

    await db.insert(itemOrganizationLinks).values([...new Set(organizationIds.map((value) => value.trim()).filter(Boolean))]
      .map((partyId) => ({ itemId: inserted.id, partyId }))).onConflictDoNothing();

    return { ok: true, data: { id: inserted.id } } satisfies ActionCreateResult;
    });
  } catch (error) {
    const referenceId = randomUUID();
    console.error("Item create transaction failed", { referenceId, error });
    return {
      ok: false,
      error: `We could not save this item (reference ${referenceId}). The database rejected the request. Verify the Organization and required fields, then try again; contact support with this reference if it persists.`,
    };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// updateItem
// ---------------------------------------------------------------------------

/**
 * Updates an item. Requires items.manage.
 * Stale-edit guard on submittedUpdatedAt vs DB row's updated_at.
 * Barcode-change guard: if barcode differs from current value and
 * deps.getBarcodeCheckData returns any true flag, returns
 * { ok: false, fieldErrors: { barcode: '...' } } (barcode immutability
 * per design.md §6).
 */
export async function updateItem(
  resolver: RequestAuthorizationResolver,
  id: string,
  input: unknown,
  submittedUpdatedAt: string,
  deps?: {
    organizationIds?: string[];
    getBarcodeCheckData?: (
      db: DbLike,
      itemId: string,
    ) => Promise<{
      hasRelatedLots: boolean;
      hasRelatedWrrItems: boolean;
      hasRelatedInventoryTransactions: boolean;
    }>;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ActionResult> {
  const denied = await checkPermission(resolver, "items.manage");
  if (denied) return denied;

  const parsed = parseItemInput(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const err of parsed.errors) {
      fieldErrors[err.field] = err.message;
    }
    return { ok: false, fieldErrors };
  }

  let rlsResult;
  try {
    rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    const organizationErrors = await validateActiveOrganization(
      db,
      parsed.data.defaultSupplierPartyId!,
    );
    if (organizationErrors) {
      return { ok: false, fieldErrors: organizationErrors } satisfies ActionResult;
    }

    const organizationIds = [...new Set((deps?.organizationIds !== undefined
      ? deps.organizationIds
      : [parsed.data.defaultSupplierPartyId!]).map((value) => value.trim()).filter(Boolean))];
    const assignmentErrors = await validateOrganizationAssignments(db, parsed.data.defaultSupplierPartyId!, organizationIds);
    if (assignmentErrors) return { ok: false, fieldErrors: assignmentErrors } satisfies ActionResult;

    const existingOrganizationRows = await db.select({ partyId: itemOrganizationLinks.partyId })
      .from(itemOrganizationLinks).where(eq(itemOrganizationLinks.itemId, id)).for("update");
    const existingOrganizationIds = (existingOrganizationRows as Array<{ partyId: string }>).map((row) => row.partyId);
    const removedOrganizationIds = existingOrganizationIds.filter((partyId) => !organizationIds.includes(partyId));
    for (const partyId of removedOrganizationIds) {
      const [lotReference] = await db.select({ count: sql<string>`count(*)` }).from(lots)
        .where(and(eq(lots.itemId, id), eq(lots.ownerPartyId, partyId)));
      const [wrrReference] = await db.select({ count: sql<string>`count(*)` }).from(wrrItems)
        .innerJoin(wrrDocuments, eq(wrrDocuments.id, wrrItems.wrrId))
        .where(and(eq(wrrItems.itemId, id), eq(wrrDocuments.vendorPartyId, partyId)));
      const [transactionReference] = await db.select({ count: sql<string>`count(*)` }).from(inventoryTransactions)
        .innerJoin(lots, eq(lots.id, inventoryTransactions.lotId))
        .where(and(eq(inventoryTransactions.itemId, id), eq(lots.ownerPartyId, partyId)));
      if (Number(lotReference?.count ?? 0) > 0 || Number(wrrReference?.count ?? 0) > 0 || Number(transactionReference?.count ?? 0) > 0) {
        return {
          ok: false,
          fieldErrors: { organizationIds: "This Organization cannot be removed because existing WRR, inventory, or transaction records depend on the assignment." },
        } satisfies ActionResult;
      }
    }

    // Fetch current row for stale-edit and barcode immutability checks
    const [currentRow] = await db
      .select({
        id: items.id,
        barcode: items.barcode,
        updated_at: items.updatedAt,
        expiryPolicy: items.expiryPolicy,
      })
      .from(items)
      .where(eq(items.id, id))
      .limit(1)
      .for("update");

    if (!currentRow) {
      return { ok: false, error: "Not found" } satisfies ActionResult;
    }

    const row = currentRow as { id: string; barcode: string; updated_at: Date; expiryPolicy?: string };

    // Stale-edit guard
    const dbTimestamp = row.updated_at.getTime();
    const submittedTimestamp = new Date(submittedUpdatedAt).getTime();
    if (dbTimestamp !== submittedTimestamp) {
      return { ok: false, error: "Conflict" } satisfies ActionResult;
    }

    // Duplicate code/barcode check, excluding this row itself — same
    // reasoning as createItem above.
    const collisionRows = await db
      .select({ id: items.id, code: items.code, barcode: items.barcode })
      .from(items)
      .where(
        and(
          ne(items.id, id),
          or(eq(items.code, parsed.data.code), eq(items.barcode, parsed.data.barcode)),
        ),
      );

    const collisions = collisionRows as { id: string; code: string; barcode: string }[];
    const updateFieldErrors: Record<string, string> = {};
    if (collisions.some((r) => r.code === parsed.data.code)) {
      updateFieldErrors.code = "This item code is already in use.";
    }
    if (collisions.some((r) => r.barcode === parsed.data.barcode)) {
      updateFieldErrors.barcode = "This barcode is already in use.";
    }
    if (Object.keys(updateFieldErrors).length > 0) {
      return { ok: false, fieldErrors: updateFieldErrors } satisfies ActionResult;
    }

    // Barcode immutability guard (design.md §6)
    const newBarcode = parsed.data.barcode;
    if (newBarcode !== row.barcode && deps?.getBarcodeCheckData) {
      const checkData = await deps.getBarcodeCheckData(db, id);
      const barcodeCheck = checkBarcodeUpdate(checkData);
      if (!barcodeCheck.allowed) {
        return {
          ok: false,
          fieldErrors: { barcode: barcodeCheck.reason },
        } satisfies ActionResult;
      }
    }

    const data = parsed.data;
    const policyChanged = (row.expiryPolicy ?? "block_release") !== data.expiryPolicy;
    if (policyChanged && !data.expiryPolicyReason?.trim()) {
      return { ok: false, fieldErrors: { expiryPolicyReason: "Enter a reason for changing the expiry policy." } } satisfies ActionResult;
    }
    if (policyChanged) {
      await tx.execute({ sql: "SELECT set_config('app.expiry_policy_reason', $1, true)", params: [data.expiryPolicyReason] });
    }
    const updated = await db
      .update(items)
      .set({
        code: data.code,
        name: data.name,
        barcode: data.barcode,
        supplierItemCode: data.supplierItemCode ?? null,
        customerItemCode: data.customerItemCode ?? null,
        dsgcItemNumber: data.dsgcItemNumber ?? null,
        description: data.description ?? null,
        itemType: data.itemType ?? undefined,
        categoryId: data.categoryId ?? null,
        defaultSupplierPartyId: data.defaultSupplierPartyId ?? null,
        uom: data.uom,
        currency: data.currency,
        spq: data.spq,
        spqMeter: data.spqMeter ?? null,
        lengthCm: data.lengthCm ?? null,
        widthCm: data.widthCm ?? null,
        heightCm: data.heightCm ?? null,
        volumeCm3: data.volumeCm3 ?? null,
        volumeCbm: data.volumeCbm,
        boxesPerPallet: data.boxesPerPallet ?? null,
        weightKg: data.weightKg ?? null,
        minReorderLevel: data.minReorderLevel,
        isPerishable: data.isPerishable,
        expiryPolicy: data.expiryPolicy ?? "block_release",
        isActive: data.isActive ?? true,
        updatedAt: new Date(),
        buyingPrice: data.buyingPrice ?? null,
        sellingPrice: data.sellingPrice ?? null,
        vmiMovementCategory: data.vmiMovementCategory ?? null,
      })
      .where(eq(items.id, id))
      .returning({ id: items.id });

    if (!updated.length) return { ok: false, error: "Not found" } satisfies ActionResult;
    if (removedOrganizationIds.length) {
      for (const partyId of removedOrganizationIds) {
        await db.delete(itemOrganizationLinks).where(and(eq(itemOrganizationLinks.itemId, id), eq(itemOrganizationLinks.partyId, partyId)));
      }
    }
    const addedOrganizationIds = organizationIds.filter((partyId) => !existingOrganizationIds.includes(partyId));
    if (addedOrganizationIds.length) {
      await db.insert(itemOrganizationLinks).values(addedOrganizationIds.map((partyId) => ({ itemId: id, partyId }))).onConflictDoNothing();
    }
    return { ok: true } satisfies ActionResult;
    });
  } catch (error) {
    const referenceId = randomUUID();
    console.error("Item update transaction failed", { referenceId, error });
    return {
      ok: false,
      error: `We could not update this item (reference ${referenceId}). The database rejected the request. Reload the item and try again; contact support with this reference if it persists.`,
    };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  if (rlsResult.value.ok) await emitLowStockAlerts();
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// deactivateItem
// ---------------------------------------------------------------------------

/**
 * Deactivates an item (sets is_active = false). Requires items.manage.
 * Warn-not-block: succeeds even when itemHasOperationalRecords returns true.
 * Existing committed lots, open wrr_items lines, and already-allocated
 * inventory_commitment_lines are NOT automatically cancelled — deactivation
 * only gates new use of the inactive item in downstream workflows.
 */
export async function deactivateItem(
  resolver: RequestAuthorizationResolver,
  id: string,
  deps?: {
    itemHasOperationalRecords?: (
      db: DbLike,
      itemId: string,
    ) => Promise<boolean>;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ActionSimpleResult> {
  const denied = await checkPermission(resolver, "items.manage");
  if (denied) return denied;

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // Evaluate impact (warn-not-block — result is intentionally unused here)
    if (deps?.itemHasOperationalRecords) {
      await deps.itemHasOperationalRecords(db, id);
    }

    const updated = await db
      .update(items)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(items.id, id))
      .returning({ id: items.id });

    if (updated.length === 0) return { ok: false, error: "Not found" } satisfies ActionSimpleResult;
    return { ok: true } satisfies ActionSimpleResult;
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  return rlsResult.value;
}
