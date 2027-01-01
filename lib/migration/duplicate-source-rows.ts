import type { MigrationSheetRole } from "./types";

export type DuplicateCheckRow = {
  sheetName: string;
  sourceRowNumber: number;
  organizationPartyId: string | null;
  flowType: string | null;
  profileRole: MigrationSheetRole;
  normalizedData: Record<string, unknown>;
};

/** Same business keys in different organization/model scopes are independent. */
export function findDuplicateSourceRows(rows: DuplicateCheckRow[]): Set<string> {
  const duplicates = new Set<string>();
  const firstByIdentity = new Map<string, string>();
  for (const row of rows) {
    const values = row.normalizedData;
    const value = (...fields: string[]) => fields.map((field) => String(values[field] ?? "").trim().toLocaleLowerCase()).join("|");
    const isParty = row.profileRole === "master_data" && Boolean(values.party_code);
    const scope = isParty ? "" : `${row.organizationPartyId ?? ""}|${row.flowType ?? ""}|`;
    const record = row.profileRole === "master_data"
      ? values.party_code ? `party|${value("party_code")}` : values.item_code ? `item|${value("item_code")}` : ""
      : row.profileRole === "opening_snapshot"
        ? `opening|${value("item_code", "lot_number", "location")}`
        : row.profileRole === "incoming_history" || row.profileRole === "outgoing_history"
          ? `movement|${row.profileRole}|${value("movement_date", "item_code", "lot_number", "location", "counterparty", "quantity", "reference", "commercial_invoice_no", "ar_reference_no")}`
          : "";
    if (!record || record.endsWith("||")) continue;
    const identity = `${scope}${record}`;
    const sourceKey = `${row.sheetName}:${row.sourceRowNumber}`;
    if (firstByIdentity.has(identity)) duplicates.add(sourceKey);
    else firstByIdentity.set(identity, sourceKey);
  }
  return duplicates;
}
