"use server";

import { and, eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { db as defaultDb } from "@/lib/db/client";
import { aiImportSuggestions } from "@/lib/db/schema/migrations";
import { wrrDocuments } from "@/lib/db/schema/wrr";
import { callOpenRouter } from "@/lib/ai/provider/openrouter";
import { buildImportColumnMappingMessages, IMPORT_COLUMN_MAPPING_VERSION, parseImportColumnSuggestions, type ImportSourceColumn } from "@/lib/ai/import-column-mapping";
import type { CiplImportOptions, CiplParseResult } from "@/lib/parsers/cipl-parser";

const rlsDeps = { getAuthenticatedSession, pool: rlsPool };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fields = {
  cipl: [
    { key: "itemCode", label: "Item code" }, { key: "customerItemCode", label: "Customer item code" },
    { key: "description", label: "Item description" }, { key: "lotNumber", label: "Lot or batch number" },
    { key: "mfgDate", label: "Manufacturing date" }, { key: "expiryDate", label: "Expiry date" },
    { key: "cbm", label: "Cubic volume" }, { key: "spq", label: "Units per carton" },
    { key: "noOfPackages", label: "Number of cartons or packages" }, { key: "expectedQty", label: "Expected quantity" },
    { key: "uom", label: "Unit of measure" }, { key: "remarks", label: "Remarks" },
  ],
  dra: [
    { key: "itemCode", label: "Item code" }, { key: "customerItemCode", label: "Customer item code" },
    { key: "itemDescription", label: "Item description" }, { key: "requestedQty", label: "Requested quantity" },
    { key: "packageCount", label: "Boxes or cartons" }, { key: "spq", label: "Units per box" },
    { key: "uom", label: "Unit of measure" }, { key: "remarks", label: "Remarks" },
  ],
} as const;

export type ImportColumnMappingSuggestion = {
  id: string; field: string; fieldLabel: string; columnIndex: number; columnLabel: string;
  confidence: "high" | "medium" | "low"; explanation: string;
};

export async function reparseCiplImportWithMappings(wrrId: string, file: File, options: CiplImportOptions): Promise<
  { ok: true; parseResult: CiplParseResult } | { ok: false; error: string }
> {
  if (!uuidPattern.test(wrrId) || !(file instanceof File) || file.size < 1 || file.size > 10 * 1024 * 1024 || !/\.(xlsx|xls|csv)$/i.test(file.name)) {
    return { ok: false, error: "The reviewed spreadsheet could not be re-read. Choose a CIPL Excel or CSV file under 10 MB." };
  }
  const permission = await requirePermission(await createPageResolver(), "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, error: "You do not have permission to review CIPL columns." };
  const found = await withRlsTransaction(rlsDeps, async (tx) => {
    const database = tx.db as typeof defaultDb;
    const [document] = await database.select({ id: wrrDocuments.id }).from(wrrDocuments).where(eq(wrrDocuments.id, wrrId)).limit(1);
    return Boolean(document);
  });
  if (found.kind !== "ok" || !found.value) return { ok: false, error: "This receiving record is unavailable. Reopen the WRR and review the file again." };
  const allowedKeys = new Set<string>(fields.cipl.map((field) => field.key));
  if (!options || typeof options !== "object" || (options.sheetName !== undefined && (typeof options.sheetName !== "string" || options.sheetName.length > 255))
    || (options.headerRowIndex !== undefined && (!Number.isInteger(options.headerRowIndex) || options.headerRowIndex < 0 || options.headerRowIndex > 9999))
    || (options.columnMap !== undefined && (!options.columnMap || typeof options.columnMap !== "object" || Array.isArray(options.columnMap)
      || Object.entries(options.columnMap).some(([key, index]) => !allowedKeys.has(key) || !Number.isInteger(index) || index < 0 || index > 1023)))) {
    return { ok: false, error: "The column mapping is invalid. Review the worksheet and selected columns." };
  }
  const indexes = Object.values(options.columnMap ?? {});
  if (indexes.length !== new Set(indexes).size) {
    const fieldsByIndex = new Map<number, string[]>();
    for (const [field, index] of Object.entries(options.columnMap ?? {})) {
      fieldsByIndex.set(index, [...(fieldsByIndex.get(index) ?? []), field]);
    }
    const duplicates = [...fieldsByIndex.values()].filter((mappedFields) => mappedFields.length > 1);
    const onlyExpectedUbotDuplicate = duplicates.length === 1 && duplicates[0].length === 2 &&
      duplicates[0].includes("itemCode") && duplicates[0].includes("customerItemCode");
    if (!onlyExpectedUbotDuplicate) return { ok: false, error: "The column mapping is invalid. Select a different source column for each field." };
  }
  try {
    const { parseCiplDocument } = await import("@/lib/parsers/cipl-parser");
    return { ok: true, parseResult: await parseCiplDocument(Buffer.from(await file.arrayBuffer()), file.name, options) };
  } catch {
    return { ok: false, error: "The spreadsheet could not be re-read with these mappings. Review the source columns and try again." };
  }
}

export async function suggestImportColumnMappings(input: { kind: "cipl" | "dra"; sourceRecordId: string; columns: unknown; deterministicMap?: unknown }): Promise<
  { ok: true; sourceRecordId: string; suggestions: ImportColumnMappingSuggestion[] } | { ok: false; error: string }
> {
  if (!input || (input.kind !== "cipl" && input.kind !== "dra") || !uuidPattern.test(input.sourceRecordId) || !Array.isArray(input.columns) || input.columns.length < 1 || input.columns.length > 80) {
    return { ok: false, error: "The spreadsheet headers could not be reviewed. Continue with the detected mappings or adjust them manually." };
  }
  const columns: ImportSourceColumn[] = [];
  const seen = new Set<number>();
  for (const raw of input.columns) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "The spreadsheet headers could not be reviewed. Continue with the detected mappings or adjust them manually." };
    const row = raw as Record<string, unknown>;
    if (!Number.isInteger(row.index) || (row.index as number) < 0 || (row.index as number) > 1023 || seen.has(row.index as number) || typeof row.label !== "string" || row.label.length > 120) {
      return { ok: false, error: "The spreadsheet headers could not be reviewed. Continue with the detected mappings or adjust them manually." };
    }
    seen.add(row.index as number); columns.push({ index: row.index as number, label: row.label.trim() });
  }
  const permission = await requirePermission(await createPageResolver(), input.kind === "cipl" ? "receiving.confirm" : "pick_list.generate");
  if (permission.kind !== "authorized") return { ok: false, error: `You do not have permission to request ${input.kind.toUpperCase()} column suggestions.` };
  if (input.kind === "cipl") {
    const found = await withRlsTransaction(rlsDeps, async (tx) => {
      const database = tx.db as typeof defaultDb;
      const [document] = await database.select({ id: wrrDocuments.id }).from(wrrDocuments).where(eq(wrrDocuments.id, input.sourceRecordId)).limit(1);
      return Boolean(document);
    });
    if (found.kind !== "ok" || !found.value) return { ok: false, error: "This receiving record is unavailable. Continue with manual column review." };
  }
  const allowedKeys = new Set<string>(fields[input.kind].map((field) => field.key));
  const deterministicMap: Record<string, number> = {};
  if (input.deterministicMap !== undefined) {
    if (!input.deterministicMap || typeof input.deterministicMap !== "object" || Array.isArray(input.deterministicMap)) return { ok: false, error: "The detected column mappings are invalid. Continue with manual column review." };
    for (const [field, index] of Object.entries(input.deterministicMap)) {
      if (!allowedKeys.has(field) || !Number.isInteger(index) || !seen.has(index as number)) return { ok: false, error: "The detected column mappings are invalid. Continue with manual column review." };
      deterministicMap[field] = index as number;
    }
    const fieldsByIndex = new Map<number, string[]>();
    for (const [field, index] of Object.entries(deterministicMap)) {
      fieldsByIndex.set(index, [...(fieldsByIndex.get(index) ?? []), field]);
    }
    const duplicates = [...fieldsByIndex.values()].filter((mappedFields) => mappedFields.length > 1);
    const onlyExpectedUbotDuplicate = duplicates.length === 1 &&
      input.kind === "cipl" &&
      duplicates[0].length === 2 &&
      duplicates[0].includes("itemCode") &&
      duplicates[0].includes("customerItemCode");
    if (duplicates.length > 0 && !onlyExpectedUbotDuplicate) {
      return { ok: false, error: "The detected column mappings are invalid. Continue with manual column review." };
    }
  }
  try {
    const session = await getAuthenticatedSession();
    if (!session) return { ok: false, error: "Your session is no longer authenticated." };
    const allowedFields = fields[input.kind];
    const response = await callOpenRouter({ purpose: "import_review", userId: session.userId,
      messages: buildImportColumnMappingMessages({ kind: input.kind, fields: [...allowedFields], columns, deterministicMap }), maxTokens: 900 });
    const parsed = parseImportColumnSuggestions(response.text, [...allowedFields], columns, deterministicMap);
    const saved = await withRlsTransaction(rlsDeps, async (tx, actor) => {
      const database = tx.db as typeof defaultDb;
      if (!parsed.length) return [];
      return database.insert(aiImportSuggestions).values(parsed.map((suggestion) => ({
        sourceType: input.kind, sourceRecordId: input.sourceRecordId, requestedByUserId: actor.userId,
        suggestionType: "column_mapping", targetKey: suggestion.field,
        candidateIds: [String(suggestion.columnIndex)],
        sourceRowRef: { columnIndex: suggestion.columnIndex, columnLabel: columns.find((column) => column.index === suggestion.columnIndex)?.label ?? "" },
        suggestedValue: { columnIndex: suggestion.columnIndex, confidence: suggestion.confidence },
        safeExplanation: suggestion.explanation, modelId: response.model, providerId: "openrouter",
        schemaVersion: IMPORT_COLUMN_MAPPING_VERSION, providerRequestId: response.requestId,
      }))).returning({ id: aiImportSuggestions.id, targetKey: aiImportSuggestions.targetKey, suggestedValue: aiImportSuggestions.suggestedValue, sourceRowRef: aiImportSuggestions.sourceRowRef, safeExplanation: aiImportSuggestions.safeExplanation });
    });
    if (saved.kind !== "ok") return { ok: false, error: "Your session is no longer authenticated." };
    const labelByKey = new Map<string, string>(allowedFields.map((field) => [field.key, field.label]));
    return { ok: true, sourceRecordId: input.sourceRecordId, suggestions: saved.value.flatMap((row) => {
      const value = row.suggestedValue as { columnIndex?: unknown; confidence?: unknown };
      const ref = row.sourceRowRef as { columnLabel?: unknown };
      const fieldLabel = labelByKey.get(row.targetKey);
      if (!fieldLabel || !Number.isInteger(value.columnIndex) || (value.confidence !== "high" && value.confidence !== "medium" && value.confidence !== "low")) return [];
      return [{ id: row.id, field: row.targetKey, fieldLabel, columnIndex: value.columnIndex as number,
        columnLabel: typeof ref.columnLabel === "string" ? ref.columnLabel : "", confidence: value.confidence, explanation: row.safeExplanation }];
    }) };
  } catch {
    return { ok: false, error: "AI column suggestions are unavailable. Continue with the detected mappings or review columns manually." };
  }
}

export async function decideImportColumnMapping(input: { suggestionId: string; decision: "accepted" | "rejected" }): Promise<
  { ok: true; field?: string; columnIndex?: number } | { ok: false; error: string }
> {
  if (!input || !uuidPattern.test(input.suggestionId) || (input.decision !== "accepted" && input.decision !== "rejected")) return { ok: false, error: "This column suggestion is invalid. Review the column manually." };
  const resolver = await createPageResolver();
  const [ciplPermission, draPermission] = await Promise.all([requirePermission(resolver, "receiving.confirm"), requirePermission(resolver, "pick_list.generate")]);
  const outcome = await withRlsTransaction(rlsDeps, async (tx, actor) => {
    const database = tx.db as typeof defaultDb;
    const [suggestion] = await database.select().from(aiImportSuggestions).where(and(
      eq(aiImportSuggestions.id, input.suggestionId), eq(aiImportSuggestions.requestedByUserId, actor.userId),
      eq(aiImportSuggestions.decisionStatus, "pending"), eq(aiImportSuggestions.suggestionType, "column_mapping"),
    )).limit(1);
    if (!suggestion || (suggestion.sourceType !== "cipl" && suggestion.sourceType !== "dra")) return { ok: false as const };
    const sourceType = suggestion.sourceType;
    if ((sourceType === "cipl" && ciplPermission.kind !== "authorized") || (sourceType === "dra" && draPermission.kind !== "authorized")) return { ok: false as const };
    if (!fields[sourceType].some((field) => field.key === suggestion.targetKey)) return { ok: false as const };
    const value = suggestion.suggestedValue as { columnIndex?: unknown };
    const index = value?.columnIndex;
    if (!Number.isInteger(index) || !(suggestion.candidateIds as string[]).includes(String(index))) return { ok: false as const };
    const updated = await database.update(aiImportSuggestions).set({ decisionStatus: input.decision, decidedByUserId: actor.userId, decidedAt: new Date() }).where(and(
      eq(aiImportSuggestions.id, input.suggestionId), eq(aiImportSuggestions.decisionStatus, "pending"),
    )).returning({ id: aiImportSuggestions.id });
    return updated.length ? { ok: true as const, field: suggestion.targetKey, columnIndex: index as number } : { ok: false as const };
  });
  if (outcome.kind !== "ok" || !outcome.value.ok) return { ok: false, error: "This column suggestion could not be saved. Review the column manually." };
  return input.decision === "accepted" ? { ok: true, field: outcome.value.field, columnIndex: outcome.value.columnIndex } : { ok: true };
}
