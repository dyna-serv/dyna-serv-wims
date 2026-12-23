import type { MigrationBoundary, MigrationInventoryModel, MigrationSheetRole, MigrationSheetScopeInput } from "./types";

export const migrationProfileRegistry = new Map([
  ["ubot-vmi-v1", { key: "ubot-vmi-v1", version: "1", supported: true }],
  ["generic-mapped-v1", { key: "generic-mapped-v1", version: "1", supported: true }],
]);

const roles = new Set<MigrationSheetRole>(["master_data", "opening_snapshot", "incoming_history", "outgoing_history", "reconciliation_evidence", "archive_only"]);
const models = new Set<MigrationInventoryModel>(["vmi", "trading", "supplies"]);

export function validateMigrationScopes(scopes: MigrationSheetScopeInput[], importType: MigrationSheetScopeInput["importType"] = "mixed"): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!scopes.length) errors.push("At least one sheet scope is required.");
  const seen = new Set<string>();
  for (const scope of scopes) {
    if (!scope.sheetNames.length) errors.push("Each scope requires at least one worksheet.");
    if (scope.importType !== importType) errors.push("Every worksheet must keep the selected import type.");
    const organizationImport = importType === "organizations" && ["master_data", "archive_only"].includes(scope.profileRole);
    if (!organizationImport && (!scope.organizationPartyId?.trim() || !scope.flowType || !models.has(scope.flowType))) errors.push("Choose a registered organization and inventory model for this worksheet.");
    if (!roles.has(scope.profileRole)) errors.push("Choose a supported import treatment.");
    if (importType === "organizations" && scope.profileRole !== "master_data" && scope.profileRole !== "archive_only") errors.push("Organization imports can include Organization rows or keep other worksheets for reference.");
    if (importType === "items" && scope.profileRole !== "master_data" && scope.profileRole !== "archive_only") errors.push("Item imports can include Item rows or keep other worksheets for reference.");
    if (importType === "incoming" && scope.profileRole !== "incoming_history" && scope.profileRole !== "archive_only") errors.push("Incoming imports can include receiving history or keep other worksheets for reference.");
    if (importType === "outgoing" && scope.profileRole !== "outgoing_history" && scope.profileRole !== "archive_only") errors.push("Outgoing imports can include dispatch history or keep other worksheets for reference.");
    if (importType === "opening_inventory" && scope.profileRole !== "opening_snapshot" && scope.profileRole !== "archive_only") errors.push("Opening Inventory imports can include opening stock or keep other worksheets for reference.");
    for (const name of scope.sheetNames) {
      const key = name.trim().toLowerCase();
      if (seen.has(key)) errors.push(`Sheet ${name} is assigned more than once.`);
      seen.add(key);
    }
    const hasCanonicalItemCode = scope.columnMappings.some((mapping) => mapping.required && mapping.canonicalField === "item_code");
    const hasTradingDsgcCode = scope.flowType === "trading" && scope.columnMappings.some((mapping) => mapping.canonicalField === "dsgc_item_number");
    if (importType !== "organizations" && scope.profileRole !== "archive_only" && scope.profileRole !== "reconciliation_evidence" && !hasCanonicalItemCode && !hasTradingDsgcCode) errors.push("Operational sheets require a WIMS item code mapping. Trading sheets can map the company DSGC part number.");
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

export function reconcileMigrationBoundary(snapshot: MigrationBoundary, history: MigrationBoundary): { ok: boolean; message?: string } {
  if (snapshot.kind === "snapshot_cutoff" && history.kind === "movement_interval") {
    const start = Date.parse(history.fromDate);
    const end = Date.parse(history.throughDate);
    const cutoff = Date.parse(snapshot.cutoffDate);
    if (![start, end, cutoff].every(Number.isFinite) || start > end) return { ok: false, message: "Invalid migration date boundary." };
    if (snapshot.historyAfterCutoff ? start <= cutoff : end > cutoff) return { ok: false, message: "Opening snapshot and history intervals overlap." };
  }
  return { ok: true };
}

export function migrationSourceIdentity(input: { sourceHash: string; sheetName: string; rowNumber: number; organizationPartyId: string; flowType: MigrationInventoryModel; profileKey: string; profileVersion: string }): string {
  return [input.sourceHash, input.sheetName, input.rowNumber, input.organizationPartyId, input.flowType, input.profileKey, input.profileVersion].join(":");
}
