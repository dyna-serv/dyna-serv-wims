export type MigrationSeverity = "blocking" | "warning";

export type MigrationInventoryModel = "vmi" | "trading" | "supplies";
export type MigrationImportType = "organizations" | "items" | "incoming" | "outgoing" | "opening_inventory" | "mixed";
export type MigrationSheetRole =
  | "master_data"
  | "opening_snapshot"
  | "incoming_history"
  | "outgoing_history"
  | "reconciliation_evidence"
  | "archive_only";
export type MigrationBoundary =
  | { kind: "snapshot_cutoff"; cutoffDate: string; historyAfterCutoff: boolean }
  | { kind: "movement_interval"; fromDate: string; throughDate: string }
  | { kind: "evidence_only" };

/** Workbook metadata returned by server-side discovery before any rows stage. */
export interface MigrationDiscoveredSheet {
  name: string;
  rowCount: number;
  headerRowNumber: number;
  headerCandidates: Array<{ rowNumber: number; values: string[] }>;
  headers: string[];
  sampleRows: Array<Record<string, string>>;
  /** Bounded distinct previews used for identity and ambiguous-column review. */
  distinctSampleValues?: Record<number, string[]>;
  mappingSuggestions: Array<{
    columnIndex: number;
    sourceHeader: string;
    canonicalField: string | null;
    confidence: "high" | "review" | "unmapped";
    reason: string;
  }>;
  detectedRole?: MigrationSheetRole;
  detectionNote?: string;
}

export interface MigrationProfileOption {
  key: string;
  version: string;
  label: string;
  supported: boolean;
  detectionNote?: string;
}

export interface MigrationDiscoveryResult {
  sourceFileName: string;
  sourcePath: string;
  profiles: MigrationProfileOption[];
  sheets: MigrationDiscoveredSheet[];
}

export interface MigrationColumnMapping {
  sourceHeader: string;
  /** Zero-based worksheet column index, required to distinguish duplicate headers. */
  sourceColumnIndex?: number;
  canonicalField: string;
  required: boolean;
}

/** Explicit operator-confirmed target/mapping for one sheet or sheet group. */
export interface MigrationSheetScopeInput {
  sheetNames: string[];
  headerRowNumber?: number;
  dataStartRowNumber?: number;
  dataEndRowNumber?: number | null;
  headerStructure?: string[];
  saveMappingTemplate?: boolean;
  importType: MigrationImportType;
  organizationPartyId: string | null;
  flowType: MigrationInventoryModel | null;
  profileRole: MigrationSheetRole;
  boundary: MigrationBoundary;
  columnMappings: MigrationColumnMapping[];
}

export interface StageMigrationInput {
  importType: MigrationImportType;
  sourcePath: string;
  sourceFileName: string;
  profileKey: string;
  profileVersion: string;
  scopes: MigrationSheetScopeInput[];
}

export interface MigrationScopeSummary {
  scopeId: string;
  importType: MigrationImportType;
  organizationPartyId: string | null;
  organizationName: string | null;
  flowType: MigrationInventoryModel | null;
  profileKey: string;
  profileVersion: string;
  sheetNames: string[];
  headerRowNumber: number | null;
  dataStartRowNumber: number | null;
  dataEndRowNumber: number | null;
  boundary: MigrationBoundary;
  openingCount: number;
  incomingCount: number;
  outgoingCount: number;
  masterDataCount: number;
  evidenceCount: number;
}

export interface MigrationReconciliationSummary {
  scopeId: string;
  status: "not_reconciled" | "reconciled" | "blocked";
  sourceRows: number;
  stagedRows: number;
  readyRows: number;
  evidenceOnlyRows: number;
  unresolvedRows: number;
  openingQuantity: number;
  incomingQuantity: number;
  outgoingQuantity: number;
  expectedEndingQuantity?: number;
  difference?: number;
}

export type MigrationReviewRowStatus = "ready" | "needs_review" | "evidence_only" | "excluded" | "committed";
export interface MigrationReviewRow {
  sourceRowId: string;
  sheetName: string;
  sourceRowNumber: number;
  scopeId: string;
  status: MigrationReviewRowStatus;
  sourceValues: Record<string, unknown>;
  normalizedValues: Record<string, unknown>;
}

export interface MigrationIssue {
  severity: MigrationSeverity;
  code: string;
  message: string;
  sheet?: string;
  row?: number;
}

export interface UbotPartyDraft {
  sourceRow: number;
  name: string;
  address1?: string;
  address2?: string;
  paymentTerms?: string;
  active: boolean;
  role: "supplier" | "customer" | "end_customer";
}

export interface UbotItemDraft {
  sourceRow: number;
  code: string;
  name: string;
  category?: string;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  spq?: number;
  boxesPerPallet?: number;
  volumeCm3?: number;
  volumeCbm?: number;
  spqMeter?: number;
}

export interface UbotLocationDraft {
  sourceRow: number;
  label: string;
  zone: string;
  rack: string;
  level: string;
  position: string;
  locationType: "receiving_bay" | "storage";
  maxCbmCapacity?: number;
}

export interface UbotOpeningBalanceDraft {
  sourceRow: number;
  locationLabel: string;
  itemCode: string;
  lotNumber: string;
  quantity: number;
  boxes?: number;
  ownerPartyName: string;
  flowType: "vmi";
}

export interface UbotRateDraft {
  sourceRow: number;
  partyName: string;
  chargeType: string;
  basis?: string;
  rate: number;
  currency: string;
  active: boolean;
  effectiveFrom?: string;
  effectiveTo?: string;
}

export interface UbotSourceRow {
  sheetName: string;
  sourceRowNumber: number;
  rowKey: string;
  phase: string;
  rawData: Record<string, unknown>;
  normalizedData: unknown;
}

export interface UbotMigrationDraft {
  profileKey: "ubot-vmi-v1";
  organizationName: "UBoT Incorporated Limited";
  flowType: "vmi";
  openingDate: string;
  parties: UbotPartyDraft[];
  items: UbotItemDraft[];
  locations: UbotLocationDraft[];
  openingBalances: UbotOpeningBalanceDraft[];
  rates: UbotRateDraft[];
  sourceRows: UbotSourceRow[];
  referenceSheets: string[];
  issues: MigrationIssue[];
}
