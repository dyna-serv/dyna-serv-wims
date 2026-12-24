"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { db as defaultDb } from "@/lib/db/client";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { parties } from "@/lib/db/schema/parties";
import { itemCategories, items, itemOrganizationLinks } from "@/lib/db/schema/items";
import { parseMaterialImport, type MaterialImportRow } from "@/lib/enrollment/material-import";

const rlsDeps = { getAuthenticatedSession, pool: rlsPool };
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 1000;

export type BulkImportPreview = {
  partyId: string;
  rows: MaterialImportRow[];
  warnings: Array<{ rowNumber: number; message: string }>;
  categories: Array<{ id: string; name: string }>;
};

export type BulkImportState = {
  ok?: boolean;
  error?: string;
  imported?: number;
  warnings?: string[];
  preview?: BulkImportPreview;
};

type PreparedImport = { rows: MaterialImportRow[]; warnings: Array<{ rowNumber: number; message: string }>; categories: Array<{ id: string; name: string }> };

async function prepareImport(partyId: string, file: unknown): Promise<{ ok: true; prepared: PreparedImport } | { ok: false; error: string }> {
  if (!partyId) return { ok: false, error: "Select the material-origin organization first." };
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a CSV or Excel file first." };
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) return { ok: false, error: "Choose a CSV or Excel (.xlsx or .xls) file." };
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: "The materials file exceeds 10 MB. Choose a smaller file and try again." };

  const parsed = parseMaterialImport(Buffer.from(await file.arrayBuffer()));
  if (parsed.error) return { ok: false, error: parsed.error };
  if (parsed.rows.length === 0) return { ok: false, error: "No material rows were found." };
  if (parsed.rows.length > MAX_ROWS) return { ok: false, error: `The file contains more than ${MAX_ROWS} material rows. Split it into smaller files and try again.` };

  const checked = await withRlsTransaction(rlsDeps, async (tx) => {
    const database = tx.db as typeof defaultDb;
    const originRows = await database.select({ id: parties.id }).from(parties)
      .where(and(eq(parties.id, partyId), eq(parties.isActive, true))).limit(1);
    if (originRows.length !== 1) return { ok: false as const, error: "Choose an active Organization." };

    const normalizedCodes = parsed.rows.map((row) => row.code.trim().toLowerCase());
    const duplicateCodes = [...new Set(normalizedCodes.filter((code, index) => normalizedCodes.indexOf(code) !== index))];
    if (duplicateCodes.length > 0) return { ok: false as const, error: `Duplicate item codes in the file: ${duplicateCodes.slice(0, 8).join(", ")}${duplicateCodes.length > 8 ? "…" : ""}.` };
    const normalizedCustomerCodes = parsed.rows.flatMap((row) => row.customerItemCode ? [row.customerItemCode.trim().toLowerCase()] : []);
    const duplicateCustomerCodes = [...new Set(normalizedCustomerCodes.filter((code, index) => normalizedCustomerCodes.indexOf(code) !== index))];
    if (duplicateCustomerCodes.length > 0) return { ok: false as const, error: `Duplicate customer item codes in the file: ${duplicateCustomerCodes.slice(0, 8).join(", ")}${duplicateCustomerCodes.length > 8 ? "…" : ""}.` };
    const existing = await database.select({ code: items.code }).from(items).where(inArray(sql<string>`lower(${items.code})`, normalizedCodes));
    if (existing.length > 0) return { ok: false as const, error: `These item codes already exist: ${existing.slice(0, 8).map((row) => row.code).join(", ")}${existing.length > 8 ? "…" : ""}.` };
    if (normalizedCustomerCodes.length) {
      const customerMatches = await database.select({ code: items.customerItemCode }).from(items)
        .where(inArray(sql<string>`lower(${items.customerItemCode})`, normalizedCustomerCodes));
      if (customerMatches.length) return { ok: false as const, error: `These customer item codes already exist: ${customerMatches.slice(0, 8).map((row) => row.code).join(", ")}.` };
    }
    const categories = await database.select({ id: itemCategories.id, name: itemCategories.name }).from(itemCategories).orderBy(itemCategories.name).limit(500);
    return { ok: true as const, categories };
  });
  if (checked.kind === "unauthenticated") return { ok: false, error: "Your session is no longer authenticated." };
  if (!checked.value.ok) return checked.value;
  return { ok: true, prepared: { rows: parsed.rows, warnings: parsed.warnings, categories: checked.value.categories } };
}

export async function previewMaterialsImport(formData: FormData): Promise<BulkImportState> {
  try {
    const permission = await requirePermission(await createPageResolver(), "items.manage");
    if (permission.kind !== "authorized") return { error: "You do not have permission to enroll materials." };
    const partyId = String(formData.get("partyId") ?? "").trim();
    const prepared = await prepareImport(partyId, formData.get("file"));
    if (!prepared.ok) return { error: prepared.error };
    return { preview: { partyId, ...prepared.prepared } };
  } catch {
    return { error: "The materials file could not be reviewed. Check your connection and try again." };
  }
}

function categoryChoices(value: unknown): Record<number, string> | null {
  if (typeof value !== "string" || value.length > 64_000) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const choices: Record<number, string> = {};
    for (const [key, id] of Object.entries(parsed)) {
      const rowNumber = Number(key);
      if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
      choices[rowNumber] = id;
    }
    return choices;
  } catch {
    return null;
  }
}

export async function confirmMaterialsImport(formData: FormData): Promise<BulkImportState> {
  try {
    const permission = await requirePermission(await createPageResolver(), "items.manage");
    if (permission.kind !== "authorized") return { error: "You do not have permission to enroll materials." };
    const partyId = String(formData.get("partyId") ?? "").trim();
    const choices = categoryChoices(formData.get("categoryChoices"));
    if (!choices) return { error: "The reviewed category selections are invalid. Review the rows and try again." };
    const prepared = await prepareImport(partyId, formData.get("file"));
    if (!prepared.ok) return { error: prepared.error };
    const { rows, warnings, categories } = prepared.prepared;
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    const categoryByName = new Map(categories.map((category) => [category.name.trim().toLowerCase(), category.id]));
    const selectedByRow = new Map(Object.entries(choices).map(([row, id]) => [Number(row), categoryById.has(id) ? id : null]));
    if ([...selectedByRow.values()].some((id) => id === null)) return { error: "A selected category is no longer available. Refresh the category list and review again." };
    const values = rows.map((row) => ({
      code: row.code.trim(), rowNumber: row.rowNumber,
      categoryId: selectedByRow.get(row.rowNumber) ?? categoryByName.get((row.category?.trim() || "N/A").toLowerCase()),
      row,
    }));

    const result = await withRlsTransaction(rlsDeps, async (tx) => {
      const database = tx.db as typeof defaultDb;
      const originRows = await database.select({ id: parties.id }).from(parties)
        .where(and(eq(parties.id, partyId), eq(parties.isActive, true))).limit(1);
      if (originRows.length !== 1) return { ok: false as const, error: "Choose an active Organization." };
      const duplicateRows = await database.select({ code: items.code }).from(items).where(inArray(sql<string>`lower(${items.code})`, values.map((entry) => entry.code.toLowerCase())));
      if (duplicateRows.length > 0) return { ok: false as const, error: `These item codes already exist: ${duplicateRows.slice(0, 8).map((row) => row.code).join(", ")}${duplicateRows.length > 8 ? "…" : ""}.` };
      const missingCategoryNames = [...new Set(values.filter((entry) => !entry.categoryId).map((entry) => entry.row.category?.trim() || "N/A"))];
      for (const name of missingCategoryNames) {
        const [category] = await database.insert(itemCategories).values({ name }).returning({ id: itemCategories.id });
        for (const entry of values) {
          if (!entry.categoryId && (entry.row.category?.trim() || "N/A").toLowerCase() === name.toLowerCase()) entry.categoryId = category.id;
        }
      }
      const categoryIds = [...new Set(values.flatMap((entry) => entry.categoryId ? [entry.categoryId] : []))];
      if (categoryIds.length > 0) {
        const validCategories = await database.select({ id: itemCategories.id }).from(itemCategories).where(inArray(itemCategories.id, categoryIds));
        if (validCategories.length !== categoryIds.length) return { ok: false as const, error: "A selected category is no longer available. Refresh the category list and review again." };
      }
      for (let offset = 0; offset < values.length; offset += 100) {
        const chunk = values.slice(offset, offset + 100);
        const inserted = await database.insert(items).values(chunk.map(({ row, code, categoryId }) => ({
          code, name: row.name, description: row.description ?? undefined, barcode: code,
          customerItemCode: row.customerItemCode ?? undefined,
          itemType: "standard", categoryId,
          uom: "piece", currency: "USD", spq: row.spq,
          lengthCm: row.lengthCm ?? undefined, widthCm: row.widthCm ?? undefined,
          heightCm: row.heightCm ?? undefined, volumeCm3: row.volumeCm3 ?? undefined,
          volumeCbm: row.volumeCbm, boxesPerPallet: row.boxesPerPallet ?? undefined,
          minReorderLevel: 0, isPerishable: false, isActive: true,
        }))).returning({ id: items.id });
        await database.insert(itemOrganizationLinks).values(inserted.map(({ id }) => ({ itemId: id, partyId })));
      }
      return { ok: true as const, imported: rows.length };
    });
    if (result.kind === "unauthenticated") return { error: "Your session is no longer authenticated." };
    if (!result.value.ok) return { error: result.value.error };
    revalidatePath("/enrollment");
    revalidatePath("/master-data/items");
    return { ok: true, imported: result.value.imported, warnings: warnings.map((warning) => `Row ${warning.rowNumber}: ${warning.message}`) };
  } catch {
    return { error: "The materials could not be imported. Check your connection and try again." };
  }
}
