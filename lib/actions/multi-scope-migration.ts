"use server";

import { createHash } from "node:crypto";
import { and, count, desc, eq, ilike, inArray, isNull, like, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { createItem } from "@/lib/actions/items";
import { createLocation } from "@/lib/actions/locations";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { db as defaultDb } from "@/lib/db/client";
import {
  parties,
  partyRoles,
  partyFlowRelationships,
} from "@/lib/db/schema/parties";
import { items, itemCategories } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { locations } from "@/lib/db/schema/locations";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { userProfiles } from "@/lib/db/schema/rbac";
import {
  migrationBatches,
  migrationExceptions,
  migrationSheetScopes,
  migrationSourceRows,
} from "@/lib/db/schema/migrations";
import { createClient } from "@/lib/supabase/server";
import { parseMappedWorkbook } from "@/lib/migration/generic-workbook-adapter";
import { detectSheetRole, inspectSheetMatrix } from "@/lib/migration/workbook-structure";
import type {
  MigrationDiscoveryResult,
  MigrationImportType,
  MigrationInventoryModel,
  MigrationColumnMapping,
  MigrationProfileOption,
  StageMigrationInput,
  MigrationScopeSummary,
  MigrationReconciliationSummary,
  MigrationSheetRole,
  MigrationSheetScopeInput,
} from "@/lib/migration/types";
import {
  resolveHistoricalRow,
  type HistoricalRowResolved,
} from "@/lib/migration/historical-row-resolution";
import {
  commitOpeningPallets,
  getOpeningPalletPlan,
} from "@/lib/actions/opening-stock-palletization";
import { reconcileMigrationBoundary, validateMigrationScopes } from "@/lib/migration/multi-scope-contract";
import * as XLSX from "xlsx";

const deps = { getAuthenticatedSession, pool: rlsPool };
class OpeningStockCommitError extends Error {}
type CommitMigrationValue =
  | { ok: true; committedRows: number; evidenceRows: number }
  | { ok: false; error: string };
const bucket = "migration-source-files";
const profileOptions: MigrationProfileOption[] = [
  {
    key: "generic-mapped-v1",
    version: "1",
    label: "Generic mapped workbook",
    supported: true,
  },
  {
    key: "ubot-vmi-v1",
    version: "1",
    label: "UBoT VMI workbook",
    supported: false,
    detectionNote: "The existing UBoT commit flow remains separate.",
  },
];

async function authorized() {
  const resolver = await createPageResolver();
  const [partyPermission, itemPermission, locationPermission] =
    await Promise.all([
      requirePermission(resolver, "parties.manage"),
      requirePermission(resolver, "items.manage"),
      requirePermission(resolver, "locations.manage"),
    ]);
  if (
    partyPermission.kind !== "authorized" ||
    itemPermission.kind !== "authorized" ||
    locationPermission.kind !== "authorized" ||
    !partyPermission.context.activeRoleKeys.includes("administrator")
  )
    return null;
  return partyPermission.context.userId;
}

export async function getMigrationOrganizationOptions(): Promise<
  | { ok: true; organizations: { id: string; name: string }[] }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to run a data migration.",
    };
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    return db
      .select({ id: parties.id, name: parties.name })
      .from(parties)
      .where(eq(parties.isActive, true))
      .orderBy(parties.name);
  });
  return result.kind === "ok"
    ? { ok: true, organizations: result.value }
    : { ok: false, error: "Your session is no longer authenticated." };
}

export async function findMigrationMappingTemplate(input: {
  importType: Exclude<MigrationImportType, "mixed">;
  organizationPartyId: string | null;
  flowType: MigrationInventoryModel | null;
  sheetName: string;
  headerStructure: string[];
}): Promise<{ ok: true; template: { fileName: string; mappings: MigrationColumnMapping[] } | null } | { ok: false; error: string }> {
  if (!(await authorized())) return { ok: false, error: "You do not have permission to use migration mapping templates." };
  if (!input.sheetName.trim() || input.headerStructure.length === 0 || input.headerStructure.length > 500) return { ok: false, error: "The worksheet header structure is not available for template matching." };
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    const headerArray = sql`ARRAY[${sql.join(input.headerStructure.map((header) => sql`${header}`), sql`, `)}]::text[]`;
    const [match] = await db.select({ fileName: migrationBatches.sourceFileName, columnMappings: migrationSheetScopes.columnMappings })
      .from(migrationSheetScopes)
      .innerJoin(migrationBatches, eq(migrationSheetScopes.batchId, migrationBatches.id))
      .where(and(
        eq(migrationSheetScopes.importType, input.importType),
        eq(migrationSheetScopes.saveMappingTemplate, true),
        input.organizationPartyId ? eq(migrationSheetScopes.organizationPartyId, input.organizationPartyId) : isNull(migrationSheetScopes.organizationPartyId),
        input.flowType ? eq(migrationSheetScopes.flowType, input.flowType) : isNull(migrationSheetScopes.flowType),
        sql`${migrationSheetScopes.headerStructure} = ${headerArray}`,
        sql`${input.sheetName} = ANY(${migrationSheetScopes.sheetNames})`,
      ))
      .orderBy(desc(migrationSheetScopes.createdAt))
      .limit(1);
    return match ? { fileName: match.fileName, mappings: match.columnMappings as MigrationColumnMapping[] } : null;
  });
  if (result.kind !== "ok") return { ok: false, error: "Saved mapping templates could not be loaded. Continue with the suggested mappings." };
  return { ok: true, template: result.value };
}

export async function enrollMigrationMaterial(input: {
  batchId: string;
  sourceRowId: string;
  code: string;
  name: string;
  uom: "piece" | "roll" | "meter";
  spq: number;
  volumeCbm: string;
  categoryName?: string;
  customerItemCode?: string;
  supplierItemCode?: string;
  dsgcItemNumber?: string;
  spqMeter?: string;
}): Promise<{ ok: true; itemId: string } | { ok: false; error: string }> {
  if (!(await authorized())) return { ok: false, error: "You do not have permission to enroll a material from this import." };
  const context = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    const [row] = await db.select({ status: migrationSourceRows.status, role: migrationSourceRows.phase, organizationPartyId: migrationSheetScopes.organizationPartyId, flowType: migrationSheetScopes.flowType })
      .from(migrationSourceRows)
      .innerJoin(migrationSheetScopes, eq(migrationSourceRows.scopeId, migrationSheetScopes.id))
      .where(and(eq(migrationSourceRows.id, input.sourceRowId), eq(migrationSourceRows.batchId, input.batchId)))
      .limit(1);
    return row ?? null;
  });
  if (context.kind !== "ok" || !context.value || context.value.status !== "needs_review" || !["opening_snapshot", "incoming_history", "outgoing_history"].includes(context.value.role) || !context.value.organizationPartyId || !context.value.flowType) return { ok: false, error: "This row is no longer available for material enrollment. Refresh the migration review." };
  const code = input.code.trim();
  const name = input.name.trim();
  const volumeCbm = Number(input.volumeCbm);
  if (!code || code.length > 100 || !name || name.length > 255 || !Number.isSafeInteger(input.spq) || input.spq < 1 || !Number.isFinite(volumeCbm) || volumeCbm <= 0) return { ok: false, error: "Enter a valid item code, name, positive SPQ, and positive volume in cubic metres." };
  const categoryName = input.categoryName?.trim();
  if (categoryName && categoryName.length > 100) return { ok: false, error: "Category names can contain up to 100 characters." };
  const flowType = context.value.flowType;
  const categoryResult = categoryName ? await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    const [existing] = await db.select({ id: itemCategories.id }).from(itemCategories).where(and(sql`lower(${itemCategories.name}) = lower(${categoryName})`, eq(itemCategories.flowType, flowType))).limit(1);
    if (existing) return existing.id;
    const [createdCategory] = await db.insert(itemCategories).values({ name: categoryName, flowType }).returning({ id: itemCategories.id });
    return createdCategory?.id ?? null;
  }) : null;
  if (categoryName && (categoryResult?.kind !== "ok" || !categoryResult.value)) return { ok: false, error: "The category could not be enrolled for this inventory model. Refresh and try again." };
  const created = await createItem(await createPageResolver(), {
    code,
    name,
    barcode: code,
    customerItemCode: input.customerItemCode?.trim() || null,
    supplierItemCode: input.supplierItemCode?.trim() || null,
    dsgcItemNumber: input.dsgcItemNumber?.trim() || null,
    uom: input.uom,
    currency: "USD",
    spq: input.spq,
    spqMeter: input.uom === "roll" ? input.spqMeter?.trim() || null : null,
    volumeCbm: volumeCbm.toFixed(4),
    categoryId: categoryResult?.kind === "ok" ? categoryResult.value : null,
    defaultSupplierPartyId: context.value.organizationPartyId,
    itemType: "standard",
    minReorderLevel: 0,
    isActive: true,
  });
  if (!created.ok) return { ok: false, error: "fieldErrors" in created ? Object.values(created.fieldErrors).join(" ") : created.error };
  revalidatePath("/master-data/items");
  return { ok: true, itemId: created.data.id };
}

export async function enrollMigrationLocation(input: {
  batchId: string;
  sourceRowId: string;
  zone: string;
  rack: string;
  level: string;
  position: string;
  locationType: "storage" | "receiving_bay" | "inspection" | "picking" | "dispatch";
  maxCbmCapacity: string;
}): Promise<{ ok: true; label: string } | { ok: false; error: string }> {
  if (!(await authorized())) return { ok: false, error: "You do not have permission to enroll a location from this import." };
  const context = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    const [row] = await db.select({ status: migrationSourceRows.status, role: migrationSourceRows.phase, locationMapped: migrationSheetScopes.columnMappings })
      .from(migrationSourceRows).innerJoin(migrationSheetScopes, eq(migrationSourceRows.scopeId, migrationSheetScopes.id))
      .where(and(eq(migrationSourceRows.id, input.sourceRowId), eq(migrationSourceRows.batchId, input.batchId))).limit(1);
    return row ?? null;
  });
  if (context.kind !== "ok" || !context.value || context.value.status !== "needs_review" || !["opening_snapshot", "incoming_history", "outgoing_history"].includes(context.value.role)) return { ok: false, error: "This row is no longer available for location enrollment. Refresh the migration review." };
  const hasLocationField = Array.isArray(context.value.locationMapped) && context.value.locationMapped.some((mapping) => mapping && typeof mapping === "object" && "canonicalField" in mapping && mapping.canonicalField === "location");
  if (!hasLocationField) return { ok: false, error: "Map a source location column before enrolling a location from this row." };
  const created = await createLocation(await createPageResolver(), { zone: input.zone, rack: input.rack, level: input.level, position: input.position, locationType: input.locationType, maxCbmCapacity: input.locationType === "storage" ? input.maxCbmCapacity : null, isActive: true });
  if (!created.ok) return { ok: false, error: "fieldErrors" in created ? Object.values(created.fieldErrors).join(" ") : created.error };
  revalidatePath("/master-data/locations");
  return { ok: true, label: created.data.label ?? "" };
}

export async function listMigrationHistory(input: { query?: string; page?: number; pageSize?: number } = {}) {
  if (!(await authorized())) return { ok: false as const, error: "You do not have permission to view migration history." };
  const pageSize = Math.min(50, Math.max(1, input.pageSize ?? 10));
  const page = Math.max(1, input.page ?? 1);
  const search = input.query?.trim();
  const where = search ? or(ilike(migrationBatches.sourceFileName, `%${search}%`), ilike(migrationBatches.organizationName, `%${search}%`), sql`EXISTS (SELECT 1 FROM migration_sheet_scopes history_scope JOIN parties history_party ON history_party.id = history_scope.organization_party_id WHERE history_scope.batch_id = ${migrationBatches.id} AND history_party.name ILIKE ${`%${search}%`})`) : undefined;
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    const [total] = await db.select({ value: count() }).from(migrationBatches).where(where);
    const batches = await db.select({ id: migrationBatches.id, type: migrationBatches.importType, fileName: migrationBatches.sourceFileName, organizationName: migrationBatches.organizationName, importedBy: userProfiles.displayName, rows: sql<number>`(SELECT count(*) FROM migration_source_rows WHERE batch_id = ${migrationBatches.id})`, imported: sql<number>`(SELECT count(*) FROM migration_source_rows WHERE batch_id = ${migrationBatches.id} AND status = 'committed')`, skipped: sql<number>`(SELECT count(*) FROM migration_source_rows WHERE batch_id = ${migrationBatches.id} AND status IN ('excluded', 'evidence_only'))`, status: migrationBatches.status, createdAt: migrationBatches.createdAt }).from(migrationBatches).leftJoin(userProfiles, eq(migrationBatches.uploadedByUserId, userProfiles.id)).where(where).orderBy(desc(migrationBatches.createdAt)).limit(pageSize).offset((page - 1) * pageSize);
    const history = [];
    for (const batch of batches) {
      const organizations = await db.selectDistinct({ name: parties.name }).from(migrationSheetScopes).innerJoin(parties, eq(migrationSheetScopes.organizationPartyId, parties.id)).where(eq(migrationSheetScopes.batchId, batch.id));
      const scopes = await db.select({ sheetNames: migrationSheetScopes.sheetNames }).from(migrationSheetScopes).where(eq(migrationSheetScopes.batchId, batch.id));
      const [transactionRefs] = await db.select({ value: count() }).from(inventoryTransactions).where(eq(inventoryTransactions.migrationBatchId, batch.id));
      const [lotRefs] = await db.select({ value: count() }).from(lots).where(eq(lots.migrationBatchId, batch.id));
      const typeLabels: Record<string, string> = { organizations: "Organizations", items: "Items", incoming: "Incoming (IN)", outgoing: "Outgoing (OUT)", opening_inventory: "Opening Inventory", mixed: "Multiple types" };
      const imported = Number(batch.imported);
      const transactionCount = Number(transactionRefs?.value ?? 0);
      const lotCount = Number(lotRefs?.value ?? 0);
      const rollbackReview = batch.status !== "committed"
        ? "Not committed; no canonical rollback is available."
        : imported === 0
          ? "No canonical records were imported."
          : batch.type === "organizations" || batch.type === "items"
            ? "Blocked: master-data dependencies need manual review."
            : transactionCount || lotCount
              ? `Blocked: ${transactionCount} inventory transaction(s) and ${lotCount} lot(s) reference this batch.`
              : "Eligible for manual review; rollback is not available here.";
      history.push({ id: batch.id, type: typeLabels[batch.type] ?? "Migration", organization: batch.organizationName ?? organizations.map((org) => org.name).join(", "), worksheets: scopes.flatMap((scope) => scope.sheetNames), fileName: batch.fileName, rows: Number(batch.rows), imported, skipped: Number(batch.skipped), status: batch.status, createdAt: batch.createdAt.toISOString(), importedBy: batch.importedBy ?? "Unavailable user", rollbackReview });
    }
    return { history, total: Number(total?.value ?? 0) };
  });
  if (result.kind !== "ok") return { ok: false as const, error: "Migration history could not be loaded. Refresh and try again." };
  return { ok: true as const, ...result.value, page, pageSize, totalPages: Math.ceil(result.value.total / pageSize) };
}

export async function discoverMigrationWorkbook(input: {
  sourcePath: string;
  sourceFileName: string;
  headerRowOverrides?: Record<string, number>;
}): Promise<
  | { ok: true; discovery: MigrationDiscoveryResult }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to run a data migration.",
    };
  if (!input.sourcePath || !/\.(xlsx|xls|csv)$/i.test(input.sourceFileName))
    return { ok: false, error: "Choose an Excel or CSV workbook to continue." };
  const supabase = await createClient();
  const downloaded = await supabase.storage
    .from(bucket)
    .download(input.sourcePath);
  if (downloaded.error || !downloaded.data)
    return {
      ok: false,
      error: "The uploaded workbook could not be read. Upload it again.",
    };
  try {
    const buffer = Buffer.from(await downloaded.data.arrayBuffer());
    const workbook = XLSX.read(buffer, {
      type: "buffer",
      cellDates: false,
      raw: true,
    });
    const sheets = workbook.SheetNames.map((name) => {
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[name],
        { header: 1, defval: "", raw: true },
      );
      const structure = inspectSheetMatrix(name, matrix, input.headerRowOverrides?.[name]);
      return {
        name,
        ...structure,
        detectedRole: detectSheetRole(name, structure.headers),
        detectionNote: structure.rowCount === 0
          ? "No readable header or data rows were found in this sheet. Check the selected sheet or workbook export."
          : structure.mappingSuggestions.length
          ? `Found the header row and suggested ${structure.mappingSuggestions.length} column mapping${structure.mappingSuggestions.length === 1 ? "" : "s"}. Review the suggestions before staging.`
          : "Header row detected. Review the source columns and choose the fields they represent.",
      };
    });
    return {
      ok: true,
      discovery: {
        sourceFileName: input.sourceFileName,
        sourcePath: input.sourcePath,
        profiles: profileOptions,
        sheets,
      },
    };
  } catch {
    return {
      ok: false,
      error:
        "The workbook format could not be read. Check the file and upload it again.",
    };
  }
}

type ActionIssue = {
  severity: "blocking" | "warning";
  code: string;
  message: string;
  sheet?: string;
  row?: number;
};

function migrationMissingFields(role: MigrationSheetRole, flowType: MigrationSheetScopeInput["flowType"], values: Record<string, unknown>) {
  if (role === "master_data") {
    if ("party_name" in values) return ["party_code", "party_name", "party_role"].filter((field) => String(values[field] ?? "").trim() === "");
    if ("item_code" in values) return [
      ...["item_code", "item_name"].filter((field) => String(values[field] ?? "").trim() === ""),
      ...(Number(values.volume_cbm) > 0 || Number(values.volume_cm3) > 0 || [values.length_cm, values.width_cm, values.height_cm].every((value) => Number(value) > 0) ? [] : ["volume_cbm"]),
    ];
    if ("location" in values) {
      const fields = ["location", "zone", "location_type"];
      if (String(values.location_type ?? "storage").trim() === "storage") fields.push("max_cbm_capacity");
      return fields.filter((field) => String(values[field] ?? "").trim() === "");
    }
    return ["party_name, item_code, or location"];
  }
  const required = ["item_code", "quantity", "lot_number", "location"];
  required.push("movement_date");
  if (flowType === "vmi") required.push("owner_party");
  if (role === "incoming_history" || role === "outgoing_history") required.push("counterparty");
  return required.filter((field) => String(values[field] ?? "").trim() === "");
}

function migrationValueIssues(role: MigrationSheetRole, values: Record<string, unknown>) {
  const issues: string[] = [];
  if (role !== "master_data" && role !== "archive_only" && role !== "reconciliation_evidence") {
    if (values.quantity !== undefined && values.quantity !== null && values.quantity !== "") {
      const quantity = Number(values.quantity);
      if (!Number.isSafeInteger(quantity) || quantity <= 0) issues.push("quantity must be a positive whole number");
    }
    if (values.movement_date !== undefined && values.movement_date !== null && values.movement_date !== "") {
      const date = String(values.movement_date);
      const parsed = new Date(`${date}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) issues.push("movement date must be a valid calendar date");
    }
  }
  if (String(values.item_code ?? "").length > 100) issues.push("internal item code exceeds 100 characters");
  return issues;
}

export async function stageMigration(input: StageMigrationInput): Promise<
  | {
      ok: true;
      batchId: string;
      status: string;
      scopes: MigrationScopeSummary[];
      reconciliation: MigrationReconciliationSummary[];
      exceptions: ActionIssue[];
    }
  | { ok: false; error: string }
> {
  const userId = await authorized();
  if (!userId)
    return {
      ok: false,
      error: "You do not have permission to stage a data migration.",
    };
  if (input.profileKey !== "generic-mapped-v1")
    return {
      ok: false,
      error:
        "This adapter profile is not available in the multi-organization migration flow yet.",
    };
  if (!new Set<string>(["organizations", "items", "incoming", "outgoing", "opening_inventory"]).has(input.importType)) return { ok: false, error: "Choose one supported import type before staging this workbook." };
  const roleByType = { organizations: "master_data", items: "master_data", incoming: "incoming_history", outgoing: "outgoing_history", opening_inventory: "opening_snapshot", mixed: "" } as const;
  const expectedRole = roleByType[input.importType];
  if (!expectedRole) return { ok: false, error: "Choose a supported import type before staging this workbook." };
  const allowedFields: Record<Exclude<MigrationImportType, "mixed">, Set<string>> = {
    organizations: new Set(["party_code", "party_name", "party_role"]),
    items: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "spq", "uom", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter"]),
    incoming: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "quantity", "movement_date", "lot_number", "location", "owner_party", "counterparty", "uom", "reference", "commercial_invoice_no", "ar_reference_no"]),
    outgoing: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "quantity", "movement_date", "lot_number", "location", "owner_party", "counterparty", "uom", "reference", "commercial_invoice_no", "ar_reference_no"]),
    opening_inventory: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "quantity", "movement_date", "lot_number", "location", "owner_party", "uom"]),
  };
  if (input.scopes.some((scope) => (scope.profileRole !== expectedRole && scope.profileRole !== "archive_only") || scope.importType !== input.importType || scope.columnMappings.some((mapping) => !allowedFields[input.importType as Exclude<MigrationImportType, "mixed">].has(mapping.canonicalField)))) return { ok: false, error: "This workbook contains a worksheet or field outside the selected import type. Keep unrelated worksheets for reference and review the mappings." };
  const scopeValidation = validateMigrationScopes(input.scopes, input.importType);
  if (!scopeValidation.ok) return { ok: false, error: scopeValidation.errors.join(" ") };
  const openingScopes = input.scopes.filter((scope) => scope.profileRole === "opening_snapshot");
  const movementScopes = input.scopes.filter((scope) => scope.profileRole === "incoming_history" || scope.profileRole === "outgoing_history");
  for (let leftIndex = 0; leftIndex < openingScopes.length; leftIndex += 1) {
    for (let rightIndex = leftIndex; rightIndex < openingScopes.length; rightIndex += 1) {
      const left = openingScopes[leftIndex];
      const right = openingScopes[rightIndex];
      if (left.organizationPartyId !== right.organizationPartyId || left.flowType !== right.flowType) continue;
      const sourceNames = new Set([...left.sheetNames, ...right.sheetNames]);
      if (sourceNames.size > 1) {
        return { ok: false, error: "More than one opening inventory sheet is selected for the same organization and stock type. Choose one stock source or keep the other sheet for reference." };
      }
    }
  }
  for (const opening of openingScopes) {
    for (const history of movementScopes) {
      if (opening.organizationPartyId !== history.organizationPartyId || opening.flowType !== history.flowType) continue;
      const boundaryResult = reconcileMigrationBoundary(opening.boundary, history.boundary);
      if (!boundaryResult.ok) {
        return { ok: false, error: "Opening stock and movement dates overlap for the same organization and stock type. Change the opening stock date or the movement dates before continuing." };
      }
    }
  }
  const supabase = await createClient();
  const downloaded = await supabase.storage
    .from(bucket)
    .download(input.sourcePath);
  if (downloaded.error || !downloaded.data)
    return {
      ok: false,
      error: "The uploaded workbook could not be read. Upload it again.",
    };
  const buffer = Buffer.from(await downloaded.data.arrayBuffer());
  const mapped = parseMappedWorkbook(buffer, {
    profileKey: input.profileKey,
    profileVersion: input.profileVersion,
    scopes: input.scopes,
  });
  if (!mapped.ok) return { ok: false, error: mapped.errors.join(" ") };

  const rowRequirements = (row: (typeof mapped.rows)[number]) => migrationMissingFields(row.profileRole, row.flowType, row.normalizedData);
  // Customer-facing codes remain separate. This catalog has no customer-scoped
  // alias relation, so resolving one globally could attach stock to the wrong item.
  const preparedRows = mapped.rows;
  const cutoffBySheet = new Map(input.scopes.flatMap((scope) => scope.boundary.kind === "snapshot_cutoff" ? scope.sheetNames.map((name) => [name, scope.boundary.kind === "snapshot_cutoff" ? scope.boundary.cutoffDate : ""] as const) : []));
  const sourceBoundaryIssues = (row: (typeof preparedRows)[number]) => {
    const cutoff = cutoffBySheet.get(row.sheetName);
    return row.profileRole === "opening_snapshot" && cutoff && String(row.normalizedData.movement_date ?? "") > cutoff
      ? ["receiving_date_after_cutoff"]
      : [];
  };
  const operationRows = preparedRows.filter((row) => ["opening_snapshot", "incoming_history", "outgoing_history"].includes(row.profileRole));
  const itemCodeCandidates = [...new Set([
    ...operationRows.map((row) => String(row.normalizedData.item_code ?? "").trim().toLocaleLowerCase()).filter(Boolean),
    ...preparedRows.filter((row) => row.profileRole === "master_data" && "item_code" in row.normalizedData && rowRequirements(row).length === 0).map((row) => String(row.normalizedData.item_code ?? "").trim().toLocaleLowerCase()).filter(Boolean),
  ])];
  const locationCandidates = [...new Set([
    ...operationRows.map((row) => String(row.normalizedData.location ?? "").trim().toLocaleLowerCase()).filter(Boolean),
    ...preparedRows.filter((row) => row.profileRole === "master_data" && "location" in row.normalizedData && rowRequirements(row).length === 0).map((row) => String(row.normalizedData.location ?? "").trim().toLocaleLowerCase()).filter(Boolean),
  ])];
  const knownItemCodes = new Set(preparedRows.filter((row) => row.profileRole === "master_data" && "item_code" in row.normalizedData && rowRequirements(row).length === 0).map((row) => String(row.normalizedData.item_code ?? "").trim().toLocaleLowerCase()));
  const knownLocationLabels = new Set(preparedRows.filter((row) => row.profileRole === "master_data" && "location" in row.normalizedData && rowRequirements(row).length === 0).map((row) => String(row.normalizedData.location ?? "").trim().toLocaleLowerCase()));
  if (itemCodeCandidates.length) {
    const values = sql.join(itemCodeCandidates.map((code) => sql`${code}`), sql`, `);
    const matches = await defaultDb.select({ code: items.code }).from(items).where(sql`lower(${items.code}) IN (${values})`);
    for (const item of matches) knownItemCodes.add(item.code.trim().toLocaleLowerCase());
  }
  if (locationCandidates.length) {
    const values = sql.join(locationCandidates.map((label) => sql`${label}`), sql`, `);
    const matches = await defaultDb.select({ label: locations.label }).from(locations).where(sql`lower(${locations.label}) IN (${values})`);
    for (const location of matches) if (location.label) knownLocationLabels.add(location.label.trim().toLocaleLowerCase());
  }
  const rowReferenceIssues = (row: (typeof preparedRows)[number]) => {
    if (!["opening_snapshot", "incoming_history", "outgoing_history"].includes(row.profileRole)) return [] as string[];
    const itemCode = String(row.normalizedData.item_code ?? "").trim();
    const location = String(row.normalizedData.location ?? "").trim();
    return [
      ...(itemCode && !knownItemCodes.has(itemCode.toLocaleLowerCase()) ? ["unmatched_material"] : []),
      ...(location && !knownLocationLabels.has(location.toLocaleLowerCase()) ? ["invalid_location"] : []),
    ];
  };
  const duplicateSourceRows = new Set<string>();
  const firstByIdentity = new Map<string, string>();
  for (const row of preparedRows) {
    const values = row.normalizedData;
    const value = (...fields: string[]) => fields.map((field) => String(values[field] ?? "").trim().toLocaleLowerCase()).join("|");
    const identity = row.profileRole === "master_data"
      ? values.party_code ? `party|${value("party_code")}` : values.item_code ? `item|${value("item_code")}` : ""
      : row.profileRole === "opening_snapshot"
        ? `opening|${value("item_code", "lot_number", "location")}`
        : row.profileRole === "incoming_history" || row.profileRole === "outgoing_history"
          ? `movement|${row.profileRole}|${value("movement_date", "item_code", "lot_number", "location", "counterparty", "quantity", "reference", "commercial_invoice_no", "ar_reference_no")}`
          : "";
    if (!identity || identity.endsWith("||")) continue;
    const prior = firstByIdentity.get(identity);
    if (prior) duplicateSourceRows.add(`${row.sheetName}:${row.sourceRowNumber}`);
    else firstByIdentity.set(identity, `${row.sheetName}:${row.sourceRowNumber}`);
  }
  const operationalRoles = new Set([
    "master_data",
    "opening_snapshot",
    "incoming_history",
    "outgoing_history",
  ]);
  const rows = preparedRows.map((row) => ({
    ...row,
    status:
      row.status === "ready" &&
      operationalRoles.has(row.profileRole) &&
      rowRequirements(row).length === 0 &&
      migrationValueIssues(row.profileRole, row.normalizedData).length === 0 &&
      rowReferenceIssues(row).length === 0 &&
      sourceBoundaryIssues(row).length === 0 &&
      !duplicateSourceRows.has(`${row.sheetName}:${row.sourceRowNumber}`)
        ? ("ready" as const)
        : row.status === "evidence_only"
          ? ("evidence_only" as const)
          : ("needs_review" as const),
  }));
  const batchId = crypto.randomUUID();
  const hash = createHash("sha256").update(buffer).digest("hex");
  const issues: ActionIssue[] = rows.flatMap((row) => [
    ...rowRequirements(row).map((field) => ({
      severity: "warning" as const,
      code: "incomplete_row_evidence",
      message: `Required field '${field}' is blank. The source row is retained as evidence and has no canonical transaction effect.`,
      sheet: row.sheetName,
      row: row.sourceRowNumber,
    })),
    ...migrationValueIssues(row.profileRole, row.normalizedData).map((detail) => ({
      severity: "blocking" as const,
      code: "invalid_source_value",
      message: `This row cannot be imported because ${detail}. Correct the value or keep the row out of this import.`,
      sheet: row.sheetName,
      row: row.sourceRowNumber,
    })),
    ...rowReferenceIssues(row).map((code) => ({
      severity: "warning" as const,
      code,
      message: code === "unmatched_material"
        ? `No exact WIMS material match was found for item code '${String(row.normalizedData.item_code ?? "")}'. Correct the internal item code or keep this row out.`
        : `No exact warehouse location match was found for '${String(row.normalizedData.location ?? "")}'. Correct the location or keep this row out.`,
      sheet: row.sheetName,
      row: row.sourceRowNumber,
    })),
    ...sourceBoundaryIssues(row).map((code) => ({ severity: "warning" as const, code, message: "The original receiving date is after the opening inventory cut-off. Correct the date or keep this row out of the import.", sheet: row.sheetName, row: row.sourceRowNumber })),
    ...(duplicateSourceRows.has(`${row.sheetName}:${row.sourceRowNumber}`) ? [{
      severity: "warning" as const,
      code: "duplicate_source_record",
      message: "This row matches an earlier organization, item, opening balance, or movement row. Review it before import.",
      sheet: row.sheetName,
      row: row.sourceRowNumber,
    }] : []),
  ]);
  const result = await withRlsTransaction(deps, async (tx, session) => {
    const db = tx.db as typeof defaultDb;
    const existing = await db
      .select({ id: migrationBatches.id })
      .from(migrationBatches)
      .where(
        and(
          eq(migrationBatches.sourceFileHash, hash),
          eq(migrationBatches.profileKey, input.profileKey),
          eq(migrationBatches.importType, input.importType),
        ),
      )
      .limit(1);
    if (existing.length)
      return {
        ok: false as const,
        error:
          "This workbook has already been staged for this profile. Open its existing batch to review it.",
      };
    await db.insert(migrationBatches).values({
      id: batchId,
      importType: input.importType,
      profileKey: input.profileKey,
      sourceFileName: input.sourceFileName,
      sourceFileHash: hash,
      sourceFileUrl: input.sourcePath,
      status: "staged",
      uploadedByUserId: session.userId,
    });
    const scopeIds = new Map<string, string>();
    for (const scope of input.scopes) {
      const boundary = scope.boundary;
      const strategy =
        boundary.kind === "evidence_only"
          ? "evidence_only"
          : boundary.kind === "movement_interval"
            ? "replay_interval"
            : "snapshot_then_movements";
      const start =
        boundary.kind === "movement_interval"
          ? boundary.fromDate
          : boundary.kind === "snapshot_cutoff"
            ? boundary.cutoffDate
            : null;
      const end =
        boundary.kind === "movement_interval" ? boundary.throughDate : null;
      const [inserted] = await db
        .insert(migrationSheetScopes)
        .values({
          batchId,
          importType: scope.importType,
          organizationPartyId: scope.organizationPartyId,
          flowType: scope.flowType,
          profileKey: input.profileKey,
          profileVersion: input.profileVersion,
          profileRole: scope.profileRole,
          sheetNames: scope.sheetNames,
          headerRowNumber: scope.headerRowNumber ?? null,
          dataStartRowNumber: scope.dataStartRowNumber ?? null,
          dataEndRowNumber: scope.dataEndRowNumber ?? null,
          headerStructure: scope.headerStructure ?? null,
          saveMappingTemplate: scope.saveMappingTemplate ?? false,
          columnMappings: scope.columnMappings,
          dateBoundaryStrategy: strategy,
          boundaryStartDate: start,
          boundaryEndDate: end,
        })
        .returning({ id: migrationSheetScopes.id });
      for (const name of scope.sheetNames) scopeIds.set(name, inserted.id);
    }
    const insertedRows: Array<{
      id: string;
      sheetName: string;
      sourceRowNumber: number;
    }> = [];
    for (const row of rows) {
      const [inserted] = await db
        .insert(migrationSourceRows)
        .values({
          batchId,
          scopeId: scopeIds.get(row.sheetName),
          sheetName: row.sheetName,
          sourceRowNumber: row.sourceRowNumber,
          rowKey: `${row.sheetName}:${row.sourceRowNumber}`,
          phase: row.profileRole,
          status: row.status,
          rawData: row.sourceData,
          normalizedData: row.normalizedData,
          validationErrors: [
            ...rowRequirements(row),
            ...migrationValueIssues(row.profileRole, row.normalizedData),
            ...rowReferenceIssues(row),
            ...(duplicateSourceRows.has(`${row.sheetName}:${row.sourceRowNumber}`) ? ["duplicate_source_record"] : []),
          ].length ? [
            ...rowRequirements(row),
            ...migrationValueIssues(row.profileRole, row.normalizedData),
            ...rowReferenceIssues(row),
            ...(duplicateSourceRows.has(`${row.sheetName}:${row.sourceRowNumber}`) ? ["duplicate_source_record"] : []),
          ] : null,
        })
        .returning({
          id: migrationSourceRows.id,
          sheetName: migrationSourceRows.sheetName,
          sourceRowNumber: migrationSourceRows.sourceRowNumber,
        });
      insertedRows.push(inserted);
    }
    if (issues.length)
      await db.insert(migrationExceptions).values(
        issues.map((issue) => ({
          batchId,
          sourceRowId: insertedRows.find(
            (row) =>
              row.sheetName === issue.sheet &&
              row.sourceRowNumber === issue.row,
          )?.id,
          severity: issue.severity,
          code: issue.code,
          message: issue.message,
        })),
      );
    return { ok: true as const };
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  if (!result.value.ok) return result.value;
  const stagedReview = await getMigrationReview(batchId);
  if (!stagedReview.ok) return stagedReview;
  return {
    ok: true,
    batchId,
    status: "staged",
    scopes: stagedReview.scopes,
    reconciliation: stagedReview.reconciliation,
    exceptions: issues,
  };
}

export async function getMigrationReview(batchId: string): Promise<
  | {
      ok: true;
      batchId: string;
      status: string;
      scopes: MigrationScopeSummary[];
      reconciliation: MigrationReconciliationSummary[];
      exceptions: ActionIssue[];
      rows: {
        sourceRowId: string;
        sheetName: string;
        sourceRowNumber: number;
        raw: unknown;
        normalized: unknown;
        status: string;
        validationErrors: unknown;
      }[];
    }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to view migration review details.",
    };
  const result = await withRlsTransaction(deps, async (tx) => {
    const db = tx.db as typeof defaultDb;
    const [batch] = await db
      .select({ status: migrationBatches.status })
      .from(migrationBatches)
      .where(eq(migrationBatches.id, batchId))
      .limit(1);
    if (!batch) return null;
    const rows = await db
      .select({
        sourceRowId: migrationSourceRows.id,
        sheetName: migrationSourceRows.sheetName,
        sourceRowNumber: migrationSourceRows.sourceRowNumber,
        raw: migrationSourceRows.rawData,
        normalized: migrationSourceRows.normalizedData,
        status: migrationSourceRows.status,
        validationErrors: migrationSourceRows.validationErrors,
      })
      .from(migrationSourceRows)
      .where(eq(migrationSourceRows.batchId, batchId))
      .orderBy(
        migrationSourceRows.sheetName,
        migrationSourceRows.sourceRowNumber,
      );
    const scopeRows = await db
      .select({
        id: migrationSheetScopes.id,
        importType: migrationSheetScopes.importType,
        organizationPartyId: migrationSheetScopes.organizationPartyId,
        organizationName: parties.name,
        flowType: migrationSheetScopes.flowType,
        profileKey: migrationSheetScopes.profileKey,
        profileVersion: migrationSheetScopes.profileVersion,
        profileRole: migrationSheetScopes.profileRole,
        sheetNames: migrationSheetScopes.sheetNames,
        headerRowNumber: migrationSheetScopes.headerRowNumber,
        dataStartRowNumber: migrationSheetScopes.dataStartRowNumber,
        dataEndRowNumber: migrationSheetScopes.dataEndRowNumber,
        strategy: migrationSheetScopes.dateBoundaryStrategy,
        startDate: migrationSheetScopes.boundaryStartDate,
        endDate: migrationSheetScopes.boundaryEndDate,
      })
      .from(migrationSheetScopes)
      .leftJoin(
        parties,
        eq(migrationSheetScopes.organizationPartyId, parties.id),
      )
      .where(eq(migrationSheetScopes.batchId, batchId));
    const exceptions = await db
      .select({
        severity: migrationExceptions.severity,
        code: migrationExceptions.code,
        message: migrationExceptions.message,
        sheet: migrationSourceRows.sheetName,
        row: migrationSourceRows.sourceRowNumber,
      })
      .from(migrationExceptions)
      .leftJoin(
        migrationSourceRows,
        eq(migrationExceptions.sourceRowId, migrationSourceRows.id),
      )
      .where(
        and(
          eq(migrationExceptions.batchId, batchId),
          eq(migrationExceptions.resolutionStatus, "open"),
        ),
      );
    const scopes: MigrationScopeSummary[] = scopeRows.map((scope) => {
      const scopedRows = rows.filter((row) =>
        scope.sheetNames.includes(row.sheetName),
      );
      const boundary =
        scope.strategy === "evidence_only"
          ? { kind: "evidence_only" as const }
          : scope.strategy === "replay_interval"
            ? {
                kind: "movement_interval" as const,
                fromDate: scope.startDate ?? "",
                throughDate: scope.endDate ?? "",
              }
            : {
                kind: "snapshot_cutoff" as const,
                cutoffDate: scope.startDate ?? "",
                historyAfterCutoff: true,
              };
      return {
        scopeId: scope.id,
        importType: scope.importType as MigrationImportType,
        organizationPartyId: scope.organizationPartyId,
        organizationName: scope.organizationName,
        flowType: scope.flowType,
        profileKey: scope.profileKey,
        profileVersion: scope.profileVersion,
        sheetNames: scope.sheetNames,
        headerRowNumber: scope.headerRowNumber,
        dataStartRowNumber: scope.dataStartRowNumber,
        dataEndRowNumber: scope.dataEndRowNumber,
        boundary,
        openingCount:
          scope.profileRole === "opening_snapshot" ? scopedRows.filter((row) => row.status === "ready").length : 0,
        incomingCount:
          scope.profileRole === "incoming_history" ? scopedRows.filter((row) => row.status === "ready").length : 0,
        outgoingCount:
          scope.profileRole === "outgoing_history" ? scopedRows.filter((row) => row.status === "ready").length : 0,
        masterDataCount:
          scope.profileRole === "master_data" ? scopedRows.filter((row) => row.status === "ready").length : 0,
        evidenceCount: scopedRows.filter(
          (row) => row.status === "evidence_only" || row.status === "excluded",
        ).length,
      };
    });
    const reconciliation: MigrationReconciliationSummary[] = scopeRows.map(
      (scope) => {
        const scopedRows = rows.filter((row) =>
          scope.sheetNames.includes(row.sheetName),
        );
        const evidenceOnlyRows = scopedRows.filter(
          (row) => row.status === "evidence_only",
        ).length;
        const unresolvedRows = scopedRows.filter(
          (row) => row.status === "needs_review",
        ).length;
        const quantityFor = (role: string) =>
          scopedRows
            .filter(() => scope.profileRole === role)
            .reduce((sum, row) => {
              const quantity = Number(
                (row.normalized as Record<string, unknown> | null)?.quantity ??
                  0,
              );
              return Number.isSafeInteger(quantity) && quantity > 0
                ? sum + quantity
                : sum;
            }, 0);
        return {
          scopeId: scope.id,
          status: "not_reconciled",
          sourceRows: scopedRows.length,
          stagedRows: scopedRows.length,
          readyRows: scopedRows.filter((row) => row.status === "ready").length,
          evidenceOnlyRows,
          unresolvedRows,
          openingQuantity: quantityFor("opening_snapshot"),
          incomingQuantity: quantityFor("incoming_history"),
          outgoingQuantity: quantityFor("outgoing_history"),
        };
      },
    );
    return {
      batch,
      rows,
      scopes,
      reconciliation,
      exceptions: exceptions.map((issue) => ({
        severity:
          issue.severity === "blocking"
            ? ("blocking" as const)
            : ("warning" as const),
        code: issue.code,
        message: issue.message,
        sheet: issue.sheet ?? undefined,
        row: issue.row ?? undefined,
      })),
    };
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  if (!result.value)
    return { ok: false, error: "The migration batch could not be found." };
  return {
    ok: true,
    batchId,
    status: result.value.batch.status,
    scopes: result.value.scopes,
    reconciliation: result.value.reconciliation,
    exceptions: result.value.exceptions,
    rows: result.value.rows,
  };
}

export async function excludeUnresolvedMigrationRows(
  batchId: string,
  reason: string,
): Promise<{ ok: true; excludedRows: number } | { ok: false; error: string }> {
  const userId = await authorized();
  if (!userId) return { ok: false, error: "You do not have permission to prepare a migration import." };
  const note = reason.trim();
  if (!note || note.length > 500) return { ok: false, error: "Add a short reason for leaving unresolved rows out of this import." };
  const result = await withRlsTransaction(deps, async (tx, session) => {
    const db = tx.db as typeof defaultDb;
    const [batch] = await db.select({ status: migrationBatches.status }).from(migrationBatches).where(eq(migrationBatches.id, batchId)).limit(1).for("update");
    if (!batch || batch.status !== "staged") return { ok: false as const, error: "This batch is no longer available for changes. Refresh the migration and review its current status." };
    const blockers = await db.select({ id: migrationExceptions.id }).from(migrationExceptions).where(and(eq(migrationExceptions.batchId, batchId), eq(migrationExceptions.severity, "blocking"), eq(migrationExceptions.resolutionStatus, "open"))).limit(1);
    if (blockers.length) return { ok: false as const, error: "Correct the invalid quantity or date before importing ready records. Safety and reconciliation errors cannot be skipped." };
    const rows = await db.select({ id: migrationSourceRows.id, sheetName: migrationSourceRows.sheetName, sourceRowNumber: migrationSourceRows.sourceRowNumber }).from(migrationSourceRows).where(and(eq(migrationSourceRows.batchId, batchId), eq(migrationSourceRows.status, "needs_review")));
    for (const row of rows) {
      await db.update(migrationSourceRows).set({ status: "excluded" }).where(and(eq(migrationSourceRows.id, row.id), eq(migrationSourceRows.batchId, batchId), eq(migrationSourceRows.status, "needs_review")));
      const updated = await db.update(migrationExceptions).set({ resolutionStatus: "excluded", resolutionCategory: "ready_records_only", resolutionNote: note, resolvedByUserId: session.userId, resolvedAt: new Date() }).where(and(eq(migrationExceptions.batchId, batchId), eq(migrationExceptions.sourceRowId, row.id), eq(migrationExceptions.resolutionStatus, "open"))).returning({ id: migrationExceptions.id });
      if (!updated.length) {
        await db.insert(migrationExceptions).values({ batchId, sourceRowId: row.id, severity: "warning", code: "ready_records_only_exclusion", message: `Row ${row.sourceRowNumber} on ${row.sheetName} was left out of this import.`, resolutionStatus: "excluded", resolutionCategory: "ready_records_only", resolutionNote: note, resolvedByUserId: session.userId, resolvedAt: new Date() });
      }
    }
    return { ok: true as const, excludedRows: rows.length };
  });
  if (result.kind === "unauthenticated") return { ok: false, error: "Your session is no longer authenticated." };
  return result.value;
}

export async function correctMigrationSourceRow(input: {
  batchId: string;
  sourceRowId: string;
  field: string;
  value: string;
}): Promise<{ ok: true; status: string; normalized: Record<string, unknown> } | { ok: false; error: string }> {
  const userId = await authorized();
  if (!userId) return { ok: false, error: "You do not have permission to correct migration data." };
  const allowedFields = new Set([
    "item_code", "customer_item_code", "supplier_item_code", "dsgc_item_number", "item_name", "party_code", "party_name", "party_role",
    "quantity", "movement_date", "lot_number", "location", "owner_party", "counterparty",
    "spq", "uom", "zone", "rack", "level", "position", "location_type", "max_cbm_capacity",
    "commercial_invoice_no", "ar_reference_no", "reference", "price", "volume_cbm", "volume_cm3",
    "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter",
  ]);
  if (!allowedFields.has(input.field)) return { ok: false, error: "Choose a supported field for this correction." };
  if (input.value.length > 500) return { ok: false, error: "This value is too long. Shorten it and try again." };
  let correctedValue: unknown = input.value.trim();
  const numberFields = new Set(["quantity", "spq", "max_cbm_capacity", "price", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter"]);
  if (numberFields.has(input.field)) {
    const number = Number(String(correctedValue).replaceAll(",", ""));
    if (!String(correctedValue) || !Number.isFinite(number)) return { ok: false, error: "Enter a valid number for this field." };
    correctedValue = number;
  }
  if (input.field === "movement_date") {
    const date = String(correctedValue);
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return { ok: false, error: "Enter a valid date in year-month-day format." };
  }
  const result = await withRlsTransaction(deps, async (tx, session) => {
    const db = tx.db as typeof defaultDb;
    const [batch] = await db.select({ status: migrationBatches.status }).from(migrationBatches).where(eq(migrationBatches.id, input.batchId)).limit(1).for("update");
    if (!batch || batch.status !== "staged") return { ok: false as const, error: "This batch is no longer open for corrections. Refresh the migration and review its current status." };
    const [row] = await db.select({ id: migrationSourceRows.id, status: migrationSourceRows.status, phase: migrationSourceRows.phase, scopeId: migrationSourceRows.scopeId, normalizedData: migrationSourceRows.normalizedData, validationErrors: migrationSourceRows.validationErrors }).from(migrationSourceRows).where(and(eq(migrationSourceRows.id, input.sourceRowId), eq(migrationSourceRows.batchId, input.batchId))).limit(1).for("update");
    if (!row || (row.status !== "needs_review" && row.status !== "ready")) return { ok: false as const, error: "This row is not available for correction. Refresh the review and try again." };
    if (row.phase === "archive_only" || row.phase === "reconciliation_evidence") return { ok: false as const, error: "Reference-only rows cannot be changed for operational import." };
    const [scope] = row.scopeId ? await db.select({ flowType: migrationSheetScopes.flowType, cutoffDate: migrationSheetScopes.boundaryStartDate }).from(migrationSheetScopes).where(eq(migrationSheetScopes.id, row.scopeId)).limit(1) : [];
    if (!scope) return { ok: false as const, error: "The row's stock type could not be confirmed. Refresh the batch and review its scope." };
    const before = (row.normalizedData ?? {}) as Record<string, unknown>;
    const normalized = { ...before, [input.field]: correctedValue };
    const missing = migrationMissingFields(row.phase as MigrationSheetRole, scope.flowType, normalized);
    const invalid = migrationValueIssues(row.phase as MigrationSheetRole, normalized);
    const boundaryIssues = row.phase === "opening_snapshot" && scope.cutoffDate && String(normalized.movement_date ?? "") > scope.cutoffDate ? ["receiving_date_after_cutoff"] : [];
    const referenceIssues: string[] = [];
    if (["opening_snapshot", "incoming_history", "outgoing_history"].includes(row.phase)) {
      const masterRows = await db.select({ normalizedData: migrationSourceRows.normalizedData }).from(migrationSourceRows).where(and(eq(migrationSourceRows.batchId, input.batchId), eq(migrationSourceRows.phase, "master_data")));
      const validMasters = masterRows.map((candidate) => (candidate.normalizedData ?? {}) as Record<string, unknown>).filter((values) => migrationMissingFields("master_data", scope.flowType, values).length === 0 && migrationValueIssues("master_data", values).length === 0);
      const correctedItemCode = String(normalized.item_code ?? "").trim();
      const correctedLocation = String(normalized.location ?? "").trim();
      if (correctedItemCode) {
        const existing = await db.select({ code: items.code }).from(items).where(sql`lower(${items.code}) = lower(${correctedItemCode})`).limit(1);
        const inBatch = validMasters.some((values) => String(values.item_code ?? "").trim().toLocaleLowerCase() === correctedItemCode.toLocaleLowerCase());
        if (!existing.length && !inBatch) referenceIssues.push("unmatched_material");
      }
      if (correctedLocation) {
        const existing = await db.select({ label: locations.label }).from(locations).where(sql`lower(${locations.label}) = lower(${correctedLocation})`).limit(1);
        const inBatch = validMasters.some((values) => String(values.location ?? "").trim().toLocaleLowerCase() === correctedLocation.toLocaleLowerCase());
        if (!existing.length && !inBatch) referenceIssues.push("invalid_location");
      }
    }
    const priorValidation = Array.isArray(row.validationErrors) ? row.validationErrors.map(String) : [];
    const duplicate = priorValidation.includes("duplicate_source_record");
    const status = missing.length || invalid.length || referenceIssues.length || boundaryIssues.length || duplicate ? "needs_review" : "ready";
    const validationErrors = [...missing, ...invalid, ...referenceIssues, ...boundaryIssues, ...(duplicate ? ["duplicate_source_record"] : [])];
    await db.update(migrationSourceRows).set({ normalizedData: normalized, status, validationErrors: validationErrors.length ? validationErrors : null }).where(and(eq(migrationSourceRows.id, input.sourceRowId), eq(migrationSourceRows.batchId, input.batchId)));
    const openExceptions = await db.select({ id: migrationExceptions.id, code: migrationExceptions.code, message: migrationExceptions.message }).from(migrationExceptions).where(and(eq(migrationExceptions.batchId, input.batchId), eq(migrationExceptions.sourceRowId, input.sourceRowId), eq(migrationExceptions.resolutionStatus, "open")));
    const changedAt = new Date();
    for (const exception of openExceptions) {
      const matchesField = exception.code === "incomplete_row_evidence" && exception.message.includes(`'${input.field}'`);
      const resolvedInvalid = exception.code === "invalid_source_value" && invalid.length === 0;
      const resolvedReference = (exception.code === "unmatched_material" && !referenceIssues.includes("unmatched_material")) || (exception.code === "invalid_location" && !referenceIssues.includes("invalid_location"));
      const resolvedBoundary = exception.code === "receiving_date_after_cutoff" && !boundaryIssues.includes("receiving_date_after_cutoff");
      if (matchesField || resolvedInvalid || resolvedReference || resolvedBoundary) {
        await db.update(migrationExceptions).set({ resolutionStatus: "resolved", resolutionCategory: "inline_correction", resolutionNote: `Corrected ${input.field} in Check Data. Original source value is retained.`, resolvedByUserId: session.userId, resolvedAt: changedAt }).where(eq(migrationExceptions.id, exception.id));
      }
    }
    await db.insert(migrationExceptions).values({ batchId: input.batchId, sourceRowId: input.sourceRowId, severity: "warning", code: "inline_correction", message: `A value was corrected for ${input.field}.`, resolutionStatus: "resolved", resolutionCategory: "inline_correction", resolutionNote: JSON.stringify({ field: input.field, before: before[input.field] ?? null, after: correctedValue }), resolvedByUserId: session.userId, resolvedAt: changedAt });
    return { ok: true as const, status, normalized };
  });
  if (result.kind === "unauthenticated") return { ok: false, error: "Your session is no longer authenticated." };
  if (result.value.ok) revalidatePath("/migration");
  return result.value;
}

export async function approveMigration(
  batchId: string,
): Promise<{ ok: true; batchId: string } | { ok: false; error: string }> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to approve a data migration.",
    };
  const review = await getMigrationReview(batchId);
  if (!review.ok) return review;
  if (review.exceptions.some((issue) => issue.severity === "blocking"))
    return {
      ok: false,
      error: "Resolve all blocking migration issues before approval.",
    };
  if (
    review.rows.some(
      (row) => row.status !== "evidence_only" && row.status !== "ready" && row.status !== "excluded",
    )
  )
    return {
      ok: false,
      error: "Resolve every row with missing required facts before approval.",
    };
  if (review.scopes.some((scope) => scope.openingCount > 0)) {
    const openingPlan = await getOpeningPalletPlan(batchId);
    if (!openingPlan.ok) return openingPlan;
    if (openingPlan.unresolved.length || openingPlan.rows.some((row) =>
      !row.countAttested || row.countedQuantity === null ||
      (row.countedQuantity !== row.bookQuantity && !row.varianceResolutionNote?.trim())
    ))
      return {
        ok: false,
        error:
          "Confirm the physical count for every opening balance and record a reason for each variance before approval. Pallet building can happen after migration.",
      };
  }
  const result = await withRlsTransaction(deps, async (tx, session) => {
    const db = tx.db as typeof defaultDb;
    const [batch] = await db
      .select({ status: migrationBatches.status })
      .from(migrationBatches)
      .where(eq(migrationBatches.id, batchId))
      .limit(1);
    if (!batch || batch.status !== "staged") return false;
    await db
      .update(migrationBatches)
      .set({
        status: "approved",
        approvedByUserId: session.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(migrationBatches.id, batchId),
          eq(migrationBatches.status, "staged"),
        ),
      );
    return true;
  });
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  return result.value
    ? { ok: true, batchId }
    : {
        ok: false,
        error:
          "Only a staged batch with no unresolved blocking issues can be approved.",
      };
}

export async function commitMigration(
  batchId: string,
): Promise<
  | { ok: true; batchId: string; committedRows: number; evidenceRows: number }
  | { ok: false; error: string }
> {
  if (!(await authorized()))
    return {
      ok: false,
      error: "You do not have permission to commit a data migration.",
    };
  let result:
    { kind: "unauthenticated" } | { kind: "ok"; value: CommitMigrationValue };
  try {
    result = await withRlsTransaction<CommitMigrationValue>(
      deps,
      async (tx, session) => {
        const db = tx.db as typeof defaultDb;
        const [batch] = await db
          .select({ status: migrationBatches.status })
          .from(migrationBatches)
          .where(eq(migrationBatches.id, batchId))
          .limit(1);
        if (!batch)
          return {
            ok: false as const,
            error: "The migration batch could not be found.",
          };
        if (batch.status === "committed")
          return { ok: true as const, committedRows: 0, evidenceRows: 0 };
        if (batch.status !== "approved")
          return {
            ok: false as const,
            error: "Approve the reviewed migration batch before committing it.",
          };
        const rows = await db
          .select({
            id: migrationSourceRows.id,
            scopeId: migrationSourceRows.scopeId,
            sheetName: migrationSourceRows.sheetName,
            sourceRowNumber: migrationSourceRows.sourceRowNumber,
            rowKey: migrationSourceRows.rowKey,
            phase: migrationSourceRows.phase,
            status: migrationSourceRows.status,
            rawData: migrationSourceRows.rawData,
            normalizedData: migrationSourceRows.normalizedData,
          })
          .from(migrationSourceRows)
          .where(eq(migrationSourceRows.batchId, batchId))
          .orderBy(
            migrationSourceRows.sheetName,
            migrationSourceRows.sourceRowNumber,
          );
        const scopeIds = [
          ...new Set(
            rows
              .map((row) => row.scopeId)
              .filter((id): id is string => Boolean(id)),
          ),
        ];
        const scopeRows = scopeIds.length
          ? await db
              .select({
                id: migrationSheetScopes.id,
                flowType: migrationSheetScopes.flowType,
                organizationPartyId: migrationSheetScopes.organizationPartyId,
                profileRole: migrationSheetScopes.profileRole,
                strategy: migrationSheetScopes.dateBoundaryStrategy,
                startDate: migrationSheetScopes.boundaryStartDate,
                endDate: migrationSheetScopes.boundaryEndDate,
              })
              .from(migrationSheetScopes)
              .where(inArray(migrationSheetScopes.id, scopeIds))
          : [];
        const scopeMap = new Map(scopeRows.map((scope) => [scope.id, scope]));
        let openingCommit: Awaited<
          ReturnType<typeof commitOpeningPallets>
        > | null = null;
        const resolvedRows: Array<{
          sourceRowId: string;
          transactionNumber: string;
          sourcePerformerStatus: "unknown" | "not_supplied";
          value: HistoricalRowResolved;
        }> = [];
        const evidenceRows: Array<{
          id: string;
          sheet: string;
          row: number;
          message: string;
        }> = [];
        let masterDataRowsCommitted = 0;
        const commitOrder = [...rows].sort(
          (left, right) =>
            Number(right.phase === "master_data") -
            Number(left.phase === "master_data"),
        );
        for (const row of commitOrder) {
          // Master data must exist before opening balances resolve items, owners,
          // lots, and locations. Commit the physical snapshot at this boundary,
          // before replaying historical movements.
          if (openingCommit === null && row.phase !== "master_data") {
            openingCommit = await commitOpeningPallets(
              tx,
              batchId,
              session.userId,
            );
            if (!openingCommit.ok)
              throw new OpeningStockCommitError(openingCommit.error);
          }
          if (row.status === "evidence_only") continue;
          if (row.status !== "ready" || !row.scopeId) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "The row is missing a confirmed scope and remains source evidence.",
            });
            continue;
          }
          const scope = scopeMap.get(row.scopeId);
          if (!scope || scope.profileRole !== row.phase) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message: "The confirmed sheet scope could not be verified.",
            });
            continue;
          }
          if (scope.profileRole === "master_data") {
            const values = (row.normalizedData ?? {}) as Record<
              string,
              unknown
            >;
            if ("party_name" in values) {
              const code = String(values.party_code ?? "").trim();
              const name = String(values.party_name ?? "").trim();
              const role = String(values.party_role ?? "").trim();
              const validRoles = [
                "supplier",
                "customer",
                "end_customer",
                "internal_supplies",
              ];
              const roleMatchesModel = scope.flowType === null ||
                (role === "supplier" && scope.flowType === "trading") ||
                ((role === "customer" || role === "end_customer") &&
                  (scope.flowType === "trading" || scope.flowType === "vmi")) ||
                (role === "internal_supplies" && scope.flowType === "supplies");
              if (
                !code ||
                code.length > 50 ||
                !name ||
                name.length > 255 ||
                !validRoles.includes(role) ||
                !roleMatchesModel
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "Party master data needs a valid unique code, name, role, and compatible inventory model.",
                });
                continue;
              }
              const partyMatches = await db
                .select({
                  id: parties.id,
                  code: parties.code,
                  name: parties.name,
                })
                .from(parties)
                .where(sql`lower(${parties.code}) = lower(${code})`);
              if (
                partyMatches.length > 1 ||
                (partyMatches[0] &&
                  partyMatches[0].name.trim().toLocaleLowerCase() !==
                    name.toLocaleLowerCase())
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "The party code matches a different canonical party. Review this source row.",
                });
                continue;
              }
              const partyId = partyMatches[0]?.id;
              let canonicalPartyId = partyId;
              if (!canonicalPartyId) {
                const [inserted] = await db
                  .insert(parties)
                  .values({ code, name, isActive: true })
                  .returning({ id: parties.id });
                if (!inserted)
                  throw new Error(
                    "Party insert returned no canonical party ID.",
                  );
                canonicalPartyId = inserted.id;
              }
              const typedRole = role as
                "supplier" | "customer" | "end_customer" | "internal_supplies";
              await db
                .insert(partyRoles)
                .values({ partyId: canonicalPartyId, role: typedRole })
                .onConflictDoNothing();
              const relationship =
                typedRole === "supplier"
                  ? "trading_supplier"
                  : typedRole === "internal_supplies"
                    ? null
                    : scope.flowType === "vmi"
                      ? "vmi_customer"
                      : scope.flowType === "trading" ? "trading_customer" : null;
              if (relationship)
                await db
                  .insert(partyFlowRelationships)
                  .values({
                    partyId: canonicalPartyId,
                    relationship,
                    isActive: true,
                  })
                  .onConflictDoNothing();
              masterDataRowsCommitted += 1;
              continue;
            }
            if ("item_code" in values) {
              if (!scope.flowType || !scope.organizationPartyId) {
                evidenceRows.push({ id: row.id, sheet: row.sheetName, row: row.sourceRowNumber, message: "This item row needs a confirmed organization and inventory model." });
                continue;
              }
              const code = String(values.item_code ?? "").trim();
              const name = String(values.item_name ?? "").trim();
              const uom = String(values.uom ?? "piece").trim() || "piece";
              const dimension = (field: string) => String(values[field] ?? "").trim() ? Number(values[field]) : null;
              const lengthCm = dimension("length_cm");
              const widthCm = dimension("width_cm");
              const heightCm = dimension("height_cm");
              const volumeCm3 = dimension("volume_cm3") ?? (lengthCm !== null && widthCm !== null && heightCm !== null ? lengthCm * widthCm * heightCm : null);
              const suppliedVolumeCbm = Number(values.volume_cbm);
              const volumeCbm = suppliedVolumeCbm > 0 ? suppliedVolumeCbm : volumeCm3 === null ? 0 : volumeCm3 / 1_000_000;
              const spq =
                values.spq === undefined || String(values.spq).trim() === ""
                  ? 1
                  : Number(values.spq);
              const boxesPerPallet = dimension("boxes_per_pallet");
              const spqMeter = dimension("spq_meter");
              const categoryName = String(values.category ?? "").trim();
              if (
                !code ||
                code.length > 100 ||
                !name ||
                name.length > 255 ||
                uom.length > 50 ||
                !Number.isFinite(volumeCbm) ||
                volumeCbm <= 0 ||
                !Number.isSafeInteger(spq) ||
                spq <= 0 ||
                [lengthCm, widthCm, heightCm, volumeCm3, boxesPerPallet, spqMeter].some((value) => value !== null && (!Number.isFinite(value) || value <= 0)) ||
                (boxesPerPallet !== null && !Number.isSafeInteger(boxesPerPallet))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "Item master data needs a valid item code, name, unit of measure, and positive volume in cubic metres.",
                });
                continue;
              }
              const categoryMatches = categoryName
                ? await db.select({ id: itemCategories.id }).from(itemCategories).where(and(eq(itemCategories.name, categoryName), eq(itemCategories.flowType, scope.flowType))).limit(1)
                : [];
              let categoryId = categoryMatches[0]?.id ?? null;
              const itemMatches = await db
                .select({
                  id: items.id,
                  name: items.name,
                  supplierItemCode: items.supplierItemCode,
                  customerItemCode: items.customerItemCode,
                  dsgcItemNumber: items.dsgcItemNumber,
                  uom: items.uom,
                  volumeCbm: items.volumeCbm,
                  spq: items.spq,
                  categoryId: items.categoryId,
                  spqMeter: items.spqMeter,
                  lengthCm: items.lengthCm,
                  widthCm: items.widthCm,
                  heightCm: items.heightCm,
                  volumeCm3: items.volumeCm3,
                  boxesPerPallet: items.boxesPerPallet,
                })
                .from(items)
                .where(sql`lower(${items.code}) = lower(${code})`);
              if (
                itemMatches.length > 1 ||
                (itemMatches[0] &&
                  (itemMatches[0].name.trim().toLocaleLowerCase() !==
                    name.toLocaleLowerCase() ||
                    (String(values.supplier_item_code ?? "").trim() && String(itemMatches[0].supplierItemCode ?? "").trim().toLocaleLowerCase() !== String(values.supplier_item_code).trim().toLocaleLowerCase()) ||
                    (String(values.customer_item_code ?? "").trim() && String(itemMatches[0].customerItemCode ?? "").trim().toLocaleLowerCase() !== String(values.customer_item_code).trim().toLocaleLowerCase()) ||
                    (String(values.dsgc_item_number ?? (scope.flowType === "trading" ? code : "")).trim() && String(itemMatches[0].dsgcItemNumber ?? "").trim().toLocaleLowerCase() !== String(values.dsgc_item_number ?? (scope.flowType === "trading" ? code : "")).trim().toLocaleLowerCase()) ||
                    itemMatches[0].uom.trim().toLocaleLowerCase() !==
                      uom.toLocaleLowerCase() ||
                    Number(itemMatches[0].volumeCbm) !== volumeCbm ||
                    Number(itemMatches[0].spq) !== spq ||
                    (categoryName && categoryId !== itemMatches[0].categoryId) ||
                    (spqMeter !== null && Number(itemMatches[0].spqMeter ?? 0) !== spqMeter) ||
                    (lengthCm !== null && Number(itemMatches[0].lengthCm ?? 0) !== lengthCm) ||
                    (widthCm !== null && Number(itemMatches[0].widthCm ?? 0) !== widthCm) ||
                    (heightCm !== null && Number(itemMatches[0].heightCm ?? 0) !== heightCm) ||
                    (volumeCm3 !== null && Number(itemMatches[0].volumeCm3 ?? 0) !== volumeCm3) ||
                    (boxesPerPallet !== null && Number(itemMatches[0].boxesPerPallet ?? 0) !== boxesPerPallet)))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "The item code matches a different canonical item, unit, or volume. Review this source row.",
                });
                continue;
              }
          if (!itemMatches.length) {
                const barcodeMatches = await db
                  .select({ id: items.id })
                  .from(items)
                  .where(eq(items.barcode, code))
                  .limit(1);
                if (barcodeMatches.length) {
                  evidenceRows.push({
                    id: row.id,
                    sheet: row.sheetName,
                    row: row.sourceRowNumber,
                    message:
                      "The item code is already used as another item's barcode. Review this source row.",
                  });
                  continue;
                }
                if (categoryName && !categoryId) {
                  const [insertedCategory] = await db.insert(itemCategories).values({ name: categoryName, flowType: scope.flowType }).returning({ id: itemCategories.id });
                  categoryId = insertedCategory?.id ?? null;
                }
                await db.insert(items).values({
                  code,
                  name,
                  supplierItemCode: String(values.supplier_item_code ?? "").trim() || null,
                  customerItemCode: String(values.customer_item_code ?? "").trim() || null,
                  dsgcItemNumber: String(values.dsgc_item_number ?? (scope.flowType === "trading" ? code : "")).trim() || null,
                  barcode: code,
                  uom,
                  itemType: "standard",
                  currency: "USD",
                  spq,
                  volumeCbm: volumeCbm.toFixed(4),
                  ...(categoryId ? { categoryId } : {}),
                  ...(spqMeter !== null ? { spqMeter: spqMeter.toFixed(2) } : {}),
                  ...(lengthCm !== null ? { lengthCm: lengthCm.toFixed(2) } : {}),
                  ...(widthCm !== null ? { widthCm: widthCm.toFixed(2) } : {}),
                  ...(heightCm !== null ? { heightCm: heightCm.toFixed(2) } : {}),
                  ...(volumeCm3 !== null ? { volumeCm3: volumeCm3.toFixed(2) } : {}),
                  ...(boxesPerPallet !== null ? { boxesPerPallet } : {}),
                  isActive: true,
                });
              }
              masterDataRowsCommitted += 1;
              continue;
            }
            if ("location" in values) {
              const label = String(values.location ?? "").trim();
              const zone = String(values.zone ?? "").trim();
              const rack = String(values.rack ?? "").trim() || null;
              const level = String(values.level ?? "").trim() || null;
              const position = String(values.position ?? "").trim() || null;
              const locationType = String(
                values.location_type ?? "storage",
              ).trim();
              const capacity = String(values.max_cbm_capacity ?? "").trim();
              if (
                !label ||
                label.length > 100 ||
                !zone ||
                zone.length > 50 ||
                ![
                  "receiving_bay",
                  "inspection",
                  "storage",
                  "picking",
                  "dispatch",
                ].includes(locationType) ||
                (locationType === "storage" &&
                  (!Number.isFinite(Number(capacity)) || Number(capacity) <= 0))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "Location master data needs a valid label, zone, location type, and positive capacity for storage locations.",
                });
                continue;
              }
              const locationMatches = await db
                .select({
                  id: locations.id,
                  zone: locations.zone,
                  rack: locations.rack,
                  level: locations.level,
                  position: locations.position,
                  locationType: locations.locationType,
                })
                .from(locations)
                .where(sql`lower(${locations.label}) = lower(${label})`);
              if (
                locationMatches.length > 1 ||
                (locationMatches[0] &&
                  (locationMatches[0].zone !== zone ||
                    locationMatches[0].rack !== rack ||
                    locationMatches[0].level !== level ||
                    locationMatches[0].position !== position ||
                    locationMatches[0].locationType !== locationType))
              ) {
                evidenceRows.push({
                  id: row.id,
                  sheet: row.sheetName,
                  row: row.sourceRowNumber,
                  message:
                    "The location label matches different canonical location details. Review this source row.",
                });
                continue;
              }
              if (!locationMatches.length)
                await db.insert(locations).values({
                  label,
                  zone,
                  rack,
                  level,
                  position,
                  locationType: locationType as
                    | "receiving_bay"
                    | "inspection"
                    | "storage"
                    | "picking"
                    | "dispatch",
                  maxCbmCapacity: capacity ? Number(capacity).toFixed(4) : null,
                  isActive: true,
                });
              masterDataRowsCommitted += 1;
              continue;
            }
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "Choose an explicit party, item, or location field mapping for this master data sheet.",
            });
            continue;
          }
          if (scope.profileRole === "opening_snapshot") continue;
          if (
            scope.profileRole !== "incoming_history" &&
            scope.profileRole !== "outgoing_history"
          ) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message: `The ${scope.profileRole} sheet role has no canonical transaction contract.`,
            });
            continue;
          }
          if (!scope.flowType || !scope.organizationPartyId) {
            evidenceRows.push({ id: row.id, sheet: row.sheetName, row: row.sourceRowNumber, message: "This stock or movement row needs a confirmed organization and inventory model." });
            continue;
          }
          const values = (row.normalizedData ?? {}) as Record<string, unknown>;
          const code = String(values.item_code ?? "").trim();
          const lotNumber = String(values.lot_number ?? "").trim();
          const locationLabel = String(values.location ?? "").trim();
          const ownerName = String(values.owner_party ?? "").trim();
          const counterpartyName = String(values.counterparty ?? "").trim();
          const [itemRows, locationRows, ownerRows] = await Promise.all([
            code
              ? db
                  .select({ id: items.id, code: items.code })
                  .from(items)
                  .where(sql`lower(${items.code}) = lower(${code})`)
              : Promise.resolve([]),
            locationLabel
              ? db
                  .select({ id: locations.id, label: locations.label })
                  .from(locations)
                  .where(
                    sql`lower(${locations.label}) = lower(${locationLabel})`,
                  )
              : Promise.resolve([]),
            ownerName
              ? db
                  .select({ id: parties.id, name: parties.name, code: parties.code })
                  .from(parties)
                  .where(sql`lower(${parties.name}) = lower(${ownerName}) OR lower(${parties.code}) = lower(${ownerName})`)
              : Promise.resolve([]),
          ]);
          const itemId = itemRows.length === 1 ? itemRows[0].id : null;
          const [lotRows, counterpartyRows] = await Promise.all([
            itemId && lotNumber
              ? db
                  .select({
                    id: lots.id,
                    lotNumber: lots.lotNumber,
                    itemId: lots.itemId,
                    flowType: lots.flowType,
                    ownerPartyId: lots.ownerPartyId,
                  })
                  .from(lots)
                  .where(
                    and(
                      eq(lots.itemId, itemId),
                      eq(lots.flowType, scope.flowType),
                      sql`lower(${lots.lotNumber}) = lower(${lotNumber})`,
                    ),
                  )
              : Promise.resolve([]),
            counterpartyName
              ? db
                  .selectDistinct({ id: parties.id, name: parties.name, code: parties.code })
                  .from(parties)
                  .innerJoin(partyRoles, eq(partyRoles.partyId, parties.id))
                  .where(
                    and(
                      sql`(lower(${parties.name}) = lower(${counterpartyName}) OR lower(${parties.code}) = lower(${counterpartyName}))`,
                      scope.profileRole === "incoming_history"
                        ? eq(partyRoles.role, "supplier")
                        : scope.flowType === "supplies"
                          ? eq(partyRoles.role, "internal_supplies")
                          : inArray(partyRoles.role, [
                              "customer",
                              "end_customer",
                            ]),
                    ),
                  )
              : Promise.resolve([]),
          ]);
          const resolved = resolveHistoricalRow(
            {
              profileRole: scope.profileRole as MigrationSheetRole,
              flowType: scope.flowType,
              values,
            },
            {
              items: itemRows.map((value) => ({ id: value.id, value })),
              lots: lotRows.map((value) => ({ id: value.id, value })),
              locations: locationRows.map((value) => ({
                id: value.id,
                value: { label: value.label ?? "" },
              })),
              owners: ownerRows.map((value) => ({ id: value.id, value })),
              counterparties: counterpartyRows.map((value) => ({
                id: value.id,
                value,
              })),
            },
          );
          if (!resolved.ok) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message: resolved.problems
                .map((problem) => problem.message)
                .join(" "),
            });
            continue;
          }
          const movementDate = resolved.value.movementDate;
          if (
            scope.strategy === "snapshot_then_movements" &&
            scope.startDate &&
            movementDate <= scope.startDate
          ) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "This movement is on or before the opening snapshot cutoff and remains evidence to prevent overlap.",
            });
            continue;
          }
          if (
            scope.strategy === "replay_interval" &&
            scope.startDate &&
            scope.endDate &&
            (movementDate < scope.startDate || movementDate > scope.endDate)
          ) {
            evidenceRows.push({
              id: row.id,
              sheet: row.sheetName,
              row: row.sourceRowNumber,
              message:
                "This movement falls outside the confirmed interval and remains evidence.",
            });
            continue;
          }
          const rowKey =
            row.rowKey ?? `${row.sheetName}:${row.sourceRowNumber}`;
          const transactionNumber = `MIG-${createHash("sha256").update(`${batchId}:${row.scopeId}:${rowKey}`).digest("hex").slice(0, 20).toUpperCase()}`;
          const raw = (row.rawData ?? {}) as Record<string, unknown>;
          const sourceHasPerformer = Object.entries(raw).some(
            ([key, value]) =>
              /perform|operator|actor|handled\s*by|user/i.test(key) &&
              String(value ?? "").trim() !== "",
          );
          resolvedRows.push({
            sourceRowId: row.id,
            transactionNumber,
            sourcePerformerStatus: sourceHasPerformer
              ? "unknown"
              : "not_supplied",
            value: resolved.value,
          });
        }
        if (openingCommit === null) {
          openingCommit = await commitOpeningPallets(
            tx,
            batchId,
            session.userId,
          );
          if (!openingCommit.ok)
            throw new OpeningStockCommitError(openingCommit.error);
        }
        for (const resolved of resolvedRows) {
          const value = resolved.value;
          await db.insert(inventoryTransactions).values({
            transactionNumber: resolved.transactionNumber,
            lotId: value.lotId,
            itemId: value.itemId,
            movementType: value.movementType,
            fromLocationId:
              value.movementType === "pick" ? value.locationId : null,
            toLocationId:
              value.movementType === "receiving" ? value.locationId : null,
            qty: value.quantity,
            flowType: value.flowType,
            commercialInvoiceNo: value.movementType === "receiving" ? value.commercialInvoiceNo : null,
            arReferenceNo: value.movementType === "pick" ? value.arReferenceNo : null,
            originType: "historical_import",
            migrationBatchId: batchId,
            migrationSourceRowId: resolved.sourceRowId,
            recordedByUserId: session.userId,
            sourcePerformerStatus: resolved.sourcePerformerStatus,
            counterpartyPartyId: value.counterpartyPartyId,
            affectsCurrentStock: false,
            occurredAt: new Date(`${value.movementDate}T00:00:00.000Z`),
          });
        }
        for (const evidence of evidenceRows) {
          await db
            .update(migrationSourceRows)
            .set({
              status: "evidence_only",
              validationErrors: [evidence.message],
            })
            .where(eq(migrationSourceRows.id, evidence.id));
          await db.insert(migrationExceptions).values({
            batchId,
            sourceRowId: evidence.id,
            severity: "warning",
            code: "retained_as_evidence",
            message: `${evidence.message} (${evidence.sheet} row ${evidence.row})`,
          });
        }
        await db
          .update(migrationSourceRows)
          .set({ status: "committed" })
          .where(
            and(
              eq(migrationSourceRows.batchId, batchId),
              eq(migrationSourceRows.status, "ready"),
            ),
          );
        await db
          .update(migrationBatches)
          .set({
            status: "committed",
            committedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(migrationBatches.id, batchId),
              eq(migrationBatches.status, "approved"),
            ),
          );
        return {
          ok: true as const,
          committedRows:
            resolvedRows.length +
            masterDataRowsCommitted +
            openingCommit.openingRows,
          evidenceRows:
            rows.length -
            resolvedRows.length -
            masterDataRowsCommitted -
            openingCommit.openingRows,
        };
      },
    );
  } catch (error) {
    if (error instanceof OpeningStockCommitError) {
      console.error("Opening stock migration commit failed", error);
      return { ok: false, error: "Opening stock could not be committed. Review the pallet and location details, then try again." };
    }
    throw error;
  }
  if (result.kind === "unauthenticated")
    return { ok: false, error: "Your session is no longer authenticated." };
  if (!result.value.ok) return result.value;
  revalidatePath("/inventory");
  revalidatePath("/master-data/parties");
  revalidatePath("/master-data/locations");
  return {
    ok: true,
    batchId,
    committedRows: result.value.committedRows,
    evidenceRows: result.value.evidenceRows,
  };
}
