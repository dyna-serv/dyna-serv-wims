import * as XLSX from "xlsx";
import type { MigrationSheetScopeInput } from "./types";
import { inspectSheetMatrix } from "./workbook-structure";

export type MappedWorkbookRow = {
  sheetName: string;
  sourceRowNumber: number;
  organizationPartyId: string | null;
  flowType: MigrationSheetScopeInput["flowType"];
  profileRole: MigrationSheetScopeInput["profileRole"];
  status: "ready" | "evidence_only" | "needs_review";
  sourceData: Record<string, unknown>;
  normalizedData: Record<string, unknown>;
};

export type MappedWorkbookResult =
  | { ok: true; rows: MappedWorkbookRow[] }
  | { ok: false; errors: string[] };

function cellText(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function normalizeMappedValue(value: unknown, canonicalField: string): unknown {
  const numberFields = new Set(["quantity", "spq", "max_cbm_capacity", "price", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter"]);
  if (numberFields.has(canonicalField)) {
    const text = cellText(value).replaceAll(",", "");
    if (!text) return "";
    const number = Number(text);
    return Number.isFinite(number) ? number : value;
  }
  if (canonicalField !== "movement_date") return value;
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) return `${String(parsed.y).padStart(4, "0")}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
  }
  return cellText(value);
}

export function parseMappedWorkbook(
  buffer: Buffer,
  input: { profileKey: string; profileVersion: string; scopes: MigrationSheetScopeInput[] },
): MappedWorkbookResult {
  if (!input.profileKey.trim() || !input.profileVersion.trim()) return { ok: false, errors: ["A profile key and version are required."] };
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false, raw: true });
  const errors: string[] = [];
  const rows: MappedWorkbookRow[] = [];
  const assignedSheets = new Set<string>();

  for (const scope of input.scopes) {
    const organizationImport = scope.importType === "organizations" && ["master_data", "archive_only"].includes(scope.profileRole);
    if ((!organizationImport && (!scope.organizationPartyId || !scope.flowType)) || !scope.profileRole || scope.sheetNames.length === 0) {
      errors.push("Each sheet scope requires an organization, inventory model, profile role, and at least one sheet.");
      continue;
    }
    for (const name of scope.sheetNames) {
      if (assignedSheets.has(name)) {
        errors.push(`Sheet '${name}' is assigned to more than one scope.`);
        continue;
      }
      assignedSheets.add(name);
      const sheet = workbook.Sheets[name];
      if (!sheet) {
        errors.push(`Mapped sheet '${name}' was not found in the workbook.`);
        continue;
      }
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: true });
      const structure = inspectSheetMatrix(name, matrix, scope.headerRowNumber);
      const headers = structure.headers;
      if (headers.length === 0 || structure.rowCount === 0) {
        errors.push(`Sheet '${name}' has no readable header and data rows. Choose a populated sheet or check the workbook export.`);
        continue;
      }
      const headerIndex = structure.headerRowNumber - 1;
      const dataStartIndex = Math.max(headerIndex + 1, (scope.dataStartRowNumber ?? headerIndex + 2) - 1);
      const dataEndIndex = scope.dataEndRowNumber ? Math.min(matrix.length - 1, scope.dataEndRowNumber - 1) : matrix.length - 1;
      if (dataStartIndex > dataEndIndex) {
        errors.push(`Sheet '${name}' has an invalid starting and ending row range.`);
        continue;
      }
      const mappedIndexes = new Map<number, Set<string>>();
      const usedCanonical = new Set<string>();
      for (const mapping of scope.columnMappings) {
        const matches = mapping.sourceColumnIndex !== undefined
          ? headers[mapping.sourceColumnIndex] === mapping.sourceHeader ? [mapping.sourceColumnIndex] : []
          : headers.flatMap((header, index) => header === mapping.sourceHeader ? [index] : []);
        if (matches.length !== 1 || usedCanonical.has(mapping.canonicalField)) {
          errors.push(`Sheet '${name}' has an ambiguous or duplicate mapping for '${mapping.sourceHeader}' → '${mapping.canonicalField}'.`);
          continue;
        }
        const targetFields = mappedIndexes.get(matches[0]) ?? new Set<string>();
        targetFields.add(mapping.canonicalField);
        mappedIndexes.set(matches[0], targetFields);
        usedCanonical.add(mapping.canonicalField);
      }
      for (const mapping of scope.columnMappings.filter((item) => item.required)) {
        const present = mapping.sourceColumnIndex !== undefined
          ? headers[mapping.sourceColumnIndex] === mapping.sourceHeader
          : headers.includes(mapping.sourceHeader);
        if (!present) errors.push(`Sheet '${name}' is missing required mapped column '${mapping.sourceHeader}'.`);
      }
      if (scope.profileRole !== "reconciliation_evidence" && scope.profileRole !== "archive_only") {
        const mappedFields = new Set(scope.columnMappings.map((mapping) => mapping.canonicalField));
        const requiredFields = scope.profileRole === "master_data"
          ? mappedFields.has("party_name") ? ["party_name", "party_code", "party_role"]
          : mappedFields.has("item_code") || mappedFields.has("dsgc_item_number") ? [
            ...(scope.flowType === "trading" && mappedFields.has("dsgc_item_number") && !mappedFields.has("item_code") ? ["dsgc_item_number"] : ["item_code"]),
            "item_name", "volume_cbm",
          ]
              : mappedFields.has("location") ? ["location", "zone", "location_type"] : []
          : [
            ...(scope.flowType === "trading" && mappedFields.has("dsgc_item_number") && !mappedFields.has("item_code") ? ["dsgc_item_number"] : ["item_code"]),
            "quantity",
          ];
        for (const field of requiredFields) {
          if (!usedCanonical.has(field)) errors.push(`Sheet '${name}' must explicitly map required field '${field}'.`);
        }
      }
      if (errors.some((message) => message.includes(`Sheet '${name}'`))) continue;

      for (let index = dataStartIndex; index <= dataEndIndex; index += 1) {
        const values = matrix[index] ?? [];
        if (!values.some((value) => cellText(value) !== "")) continue;
        const sourceData = Object.fromEntries(headers.map((header, column) => {
          const duplicatesBefore = headers.slice(0, column).filter((candidate) => candidate === header).length;
          const sourceKey = duplicatesBefore === 0 ? header : `${header} [column ${column + 1}]`;
          return [sourceKey || `Column ${column + 1}`, values[column] ?? ""];
        }));
        const normalizedData: Record<string, unknown> = {};
        for (const [column, canonicalFields] of mappedIndexes) {
          for (const canonicalField of canonicalFields) normalizedData[canonicalField] = normalizeMappedValue(values[column] ?? "", canonicalField);
        }
        if (scope.flowType === "trading" && !cellText(normalizedData.item_code) && cellText(normalizedData.dsgc_item_number)) {
          normalizedData.item_code = normalizedData.dsgc_item_number;
        }
        rows.push({
          sheetName: name,
          sourceRowNumber: index + 1,
          organizationPartyId: scope.organizationPartyId,
          flowType: scope.flowType,
          profileRole: scope.profileRole,
          status: scope.profileRole === "reconciliation_evidence" || scope.profileRole === "archive_only" ? "evidence_only" : "ready",
          sourceData,
          normalizedData,
        });
      }
    }
  }
  // Unselected sheets remain available in the immutable source workbook but
  // are deliberately not turned into staged rows or canonical records.
  return errors.length > 0 ? { ok: false, errors } : { ok: true, rows };
}
