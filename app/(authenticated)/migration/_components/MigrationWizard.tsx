"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type DragEvent } from "react";
import {
  approveMigration,
  commitMigration,
  correctMigrationSourceRow,
  discoverMigrationWorkbook,
  excludeUnresolvedMigrationRows,
  getMigrationOrganizationOptions,
  getMigrationReview,
  stageMigration,
} from "@/lib/actions/multi-scope-migration";
import {
  decideMigrationColumnMappingSuggestion,
  suggestMigrationColumnMappings,
  type MigrationColumnMappingSuggestion,
} from "@/lib/actions/import-ai-suggestions";
import type {
  MigrationBoundary,
  MigrationDiscoveryResult,
  MigrationInventoryModel,
  MigrationSheetRole,
  MigrationSheetScopeInput,
  MigrationScopeSummary,
} from "@/lib/migration/types";
import { createClient } from "@/lib/supabase/client";
import { MigrationPalletizeStep } from "./MigrationPalletizeStep";

const roles: Array<{ value: MigrationSheetRole; label: string }> = [
  { value: "master_data", label: "Materials, organizations, or locations" },
  { value: "opening_snapshot", label: "Opening inventory" },
  { value: "incoming_history", label: "Receiving" },
  { value: "outgoing_history", label: "Outgoing" },
  { value: "reconciliation_evidence", label: "Compare totals" },
  { value: "archive_only", label: "Keep for reference" },
];
const models: Array<{ value: MigrationInventoryModel; label: string }> = [
  { value: "vmi", label: "VMI" },
  { value: "trading", label: "Trading" },
  { value: "supplies", label: "Supplies" },
];
const fieldLabels: Record<string, string> = {
  item_code: "Internal item code", customer_item_code: "Customer item code",
  item_name: "Item name or description", category: "Category", party_code: "Organization code",
  party_name: "Organization name", party_role: "Organization type",
  quantity: "Quantity", movement_date: "Movement date", lot_number: "Lot or batch number",
  location: "Location", owner_party: "Stock owner", counterparty: "Customer or supplier",
  spq: "Units per box", uom: "Unit of measure", zone: "Zone", rack: "Rack",
  level: "Level", position: "Position", location_type: "Location type",
  max_cbm_capacity: "Location capacity", commercial_invoice_no: "Commercial invoice number",
  ar_reference_no: "Delivery receipt number", reference: "Document reference",
  price: "Unit price", volume_cbm: "Volume per box (CBM)", volume_cm3: "Volume (cm³)",
  length_cm: "Length (cm)", width_cm: "Width (cm)", height_cm: "Height (cm)",
  boxes_per_pallet: "Boxes per pallet", spq_meter: "Meters per roll",
};
const purposeLabels: Record<MigrationSheetRole, string> = {
  master_data: "Materials or organizations",
  opening_snapshot: "Opening inventory",
  incoming_history: "Receiving",
  outgoing_history: "Outgoing",
  reconciliation_evidence: "Compare totals",
  archive_only: "Keep for reference",
};
function headerCouldMatchField(header: string, field: string) {
  const value = header.toLocaleLowerCase();
  if (field === "item_code") return /item|material|product|part|sku|stock code/.test(value);
  if (field === "quantity") return /quantity|qty|balance|on hand|received|issued|shipped/.test(value);
  if (field === "movement_date") return /date|dated|posting|transaction/.test(value);
  if (field === "lot_number") return /lot|batch/.test(value);
  if (field === "location") return /location|rack|position|bin/.test(value);
  if (field === "counterparty" || field === "owner_party") return /customer|supplier|vendor|owner|party|organization|company/.test(value);
  if (field === "item_name") return /description|name/.test(value);
  return value.includes(field.replaceAll("_", " "));
}
type Organization = { id: string; name: string };
type ScopeDraft = {
  organizationPartyId: string;
  flowType: MigrationInventoryModel;
  profileRole: MigrationSheetRole;
  boundaryMode: "snapshot" | "interval";
  cutoffDate: string;
  endDate: string;
};
type ColumnOverride = Record<string, Record<number, string | null>>;
type FieldSource = Record<string, string>;
type ImportPanel = "review" | "palletize" | "confirm";
type MigrationReviewIssue = {
  severity: string;
  code: string;
  message: string;
  sheet?: string;
  row?: number;
};
type MigrationReviewSourceRow = {
  sourceRowId: string;
  sheetName: string;
  sourceRowNumber: number;
  raw: unknown;
  normalized: unknown;
  status: string;
  validationErrors?: unknown;
};
type MigrationReviewData = {
  scopes?: MigrationScopeSummary[];
  exceptions?: MigrationReviewIssue[];
  rows?: MigrationReviewSourceRow[];
  reconciliation?: Array<{
    scopeId: string;
    status: string;
    sourceRows: number;
    openingQuantity: number;
    incomingQuantity: number;
    outgoingQuantity: number;
  }>;
};
export function MigrationWizard() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [discovery, setDiscovery] = useState<MigrationDiscoveryResult | null>(
    null,
  );
  const [file, setFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [selectedBillingSheets, setSelectedBillingSheets] = useState<string[]>([]);
  const [columnOverrides, setColumnOverrides] = useState<ColumnOverride>({});
  const [fieldSources, setFieldSources] = useState<FieldSource>({});
  const [showAllSourceColumns, setShowAllSourceColumns] = useState(false);
  const [stageSheetSelections, setStageSheetSelections] = useState<Record<number, string[]>>({});
  const [profileKey, setProfileKey] = useState("");
  const [scopes, setScopes] = useState<Record<string, ScopeDraft>>({});
  const [aiMappingSuggestions, setAiMappingSuggestions] = useState<MigrationColumnMappingSuggestion[]>([]);
  const [aiMappingMessage, setAiMappingMessage] = useState("");
  const [aiMappingLoading, setAiMappingLoading] = useState(false);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [review, setReview] = useState<MigrationReviewData | null>(null);
  const [readyImportAcknowledged, setReadyImportAcknowledged] = useState(false);
  const [finalImportAcknowledged, setFinalImportAcknowledged] = useState(false);
  const [step, setStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [importPanel, setImportPanel] = useState<ImportPanel>("review");
  const [message, setMessage] = useState("");
  const [committed, setCommitted] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    void getMigrationOrganizationOptions().then((r) => {
      if (r.ok) setOrganizations(r.organizations);
      else setMessage(r.error);
    });
  }, []);
  const profile =
    discovery?.profiles.find((p) => p.key === profileKey) ??
    discovery?.profiles[0];

  function acceptWorkbook(candidate?: File) {
    if (!candidate) return;
    const extension = candidate.name.split(".").pop()?.toLowerCase();
    if (!extension || !["xlsx", "xls", "csv"].includes(extension)) {
      setFile(null);
      setDiscovery(null);
      setMessage("Choose an Excel workbook (.xlsx or .xls) or a CSV file.");
      return;
    }
    setFile(candidate);
    setDiscovery(null);
    setMessage("");
    setAiMappingSuggestions([]);
    setAiMappingMessage("");
    setBatchId(null);
    setReview(null);
    setCommitted(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleFileDragEnter(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  }

  function handleFileDragLeave(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDraggingFile(false);
    }
  }

  function handleFileDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    acceptWorkbook(event.dataTransfer.files?.[0]);
  }
  function updateColumnOverride(sheetName: string, columnIndex: number, field: string | null) {
    setColumnOverrides((current) => ({
      ...current,
      [sheetName]: { ...current[sheetName], [columnIndex]: field },
    }));
  }
  const activeScopes = useMemo(() => {
    if (!discovery) return [];
    const grouped = new Map<string, { draft: ScopeDraft; sheets: string[] }>();
    for (const sheet of discovery.sheets) {
      if (!selectedSheets.includes(sheet.name) && !selectedBillingSheets.includes(sheet.name)) continue;
      const draft = scopes[sheet.name];
      if (!draft) continue;
      const inferred = [
        ...sheet.mappingSuggestions.map(({ columnIndex, canonicalField }) => [columnIndex, columnOverrides[sheet.name]?.[columnIndex] ?? canonicalField]),
        ...aiMappingSuggestions.filter((suggestion) => suggestion.sheetName === sheet.name && suggestion.decisionStatus === "accepted").map(({ sourceColumnIndex, canonicalField }) => [sourceColumnIndex, canonicalField]),
      ];
      const key = `${draft.organizationPartyId}:${draft.flowType}:${draft.profileRole}:${draft.boundaryMode}:${draft.cutoffDate}:${draft.endDate}:${JSON.stringify(inferred)}`;
      const found = grouped.get(key) ?? { draft, sheets: [] };
      found.sheets.push(sheet.name);
      grouped.set(key, found);
    }
    return [...grouped.values()];
  }, [aiMappingSuggestions, columnOverrides, discovery, scopes, selectedBillingSheets, selectedSheets]);

  function discover() {
    if (!file) return;
    startTransition(async () => {
      setMessage("");
      try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `migration/${crypto.randomUUID()}/${safeName}`;
        const upload = await createClient()
          .storage.from("migration-source-files")
          .upload(path, file, { upsert: false });
        if (upload.error)
          throw new Error("The workbook could not be uploaded. Try again.");
        const response = await discoverMigrationWorkbook({
          sourcePath: path,
          sourceFileName: file.name,
        });
        if (!response.ok) {
          setMessage(response.error);
          return;
        }
        setDiscovery(response.discovery);
        setAiMappingSuggestions([]);
        setAiMappingMessage("");
        setProfileKey(response.discovery.profiles[0]?.key ?? "");
        setScopes(
          Object.fromEntries(
            response.discovery.sheets.map((sheet) => [
              sheet.name,
              {
                organizationPartyId: organizations.length === 1 ? organizations[0].id : "",
                flowType: "vmi",
                profileRole: sheet.detectedRole ?? "archive_only",
                boundaryMode: sheet.detectedRole === "incoming_history" || sheet.detectedRole === "outgoing_history" ? "interval" : "snapshot",
                cutoffDate: "",
                endDate: "",
              },
            ]),
          ),
        );
        setColumnOverrides({});
        setSelectedSheets([]);
        setSelectedBillingSheets([]);
        const preferredCandidates: Record<string, string[]> = {};
        for (const sheet of response.discovery.sheets) {
          for (const suggestion of sheet.mappingSuggestions) {
            if (!suggestion.canonicalField || suggestion.confidence !== "high") continue;
            const key = `${suggestion.canonicalField}`;
            (preferredCandidates[key] ??= []).push(`${sheet.name}::${suggestion.columnIndex}`);
          }
        }
        setFieldSources(Object.fromEntries(Object.entries(preferredCandidates).filter(([, values]) => values.length === 1).map(([field, values]) => [field, values[0]])));
        setShowAllSourceColumns(false);
        setStageSheetSelections({
          0: response.discovery.sheets.filter((sheet) => sheet.mappingSuggestions.some((item) => ["party_name", "party_code", "party_role", "owner_party", "counterparty"].includes(item.canonicalField ?? "")) || /customer|client|supplier|vendor|organization|organisation|party/i.test(sheet.name)).map((sheet) => sheet.name),
          1: response.discovery.sheets.filter((sheet) => sheet.mappingSuggestions.some((item) => ["item_code", "customer_item_code", "item_name", "category", "spq", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm"].includes(item.canonicalField ?? "")) || /item|material|product|catalog/i.test(sheet.name)).map((sheet) => sheet.name),
          2: response.discovery.sheets.filter((sheet) => ["opening_snapshot", "incoming_history", "outgoing_history"].includes(sheet.detectedRole ?? "") || sheet.mappingSuggestions.some((item) => ["quantity", "lot_number", "movement_date", "location"].includes(item.canonicalField ?? "")) || /inventory|receiv|dispatch|movement/i.test(sheet.name)).map((sheet) => sheet.name),
          3: response.discovery.sheets.filter((sheet) => /rate|billing|soa|cbm ledger|storage ledger/i.test(sheet.name) || sheet.mappingSuggestions.some((item) => item.canonicalField === "price")).map((sheet) => sheet.name),
        });
        setStep(0);
        setImportPanel("review");
      } catch (error) {
        setMessage(
          error instanceof Error
            ? error.message
            : "Workbook discovery is unavailable. Try again.",
        );
      }
    });
  }
  function updateScope(sheetName: string, patch: Partial<ScopeDraft>) {
    setScopes((current) => ({
      ...current,
      [sheetName]: { ...current[sheetName], ...patch },
    }));
  }
  function requestAiMappings() {
    if (!discovery) return;
    startTransition(async () => {
      setAiMappingLoading(true);
      setAiMappingMessage("Checking unclear headers with AI. Workbook rows and cell values are not sent.");
      try {
        const response = await suggestMigrationColumnMappings({ sourcePath: discovery.sourcePath, sourceFileName: discovery.sourceFileName });
        if (!response.ok) {
          setAiMappingMessage(response.error);
          return;
        }
        setAiMappingSuggestions(response.suggestions);
        setAiMappingMessage(response.suggestions.length ? `${response.suggestions.length} AI mapping suggestion${response.suggestions.length === 1 ? "" : "s"} ready for review.` : "No additional confident column mappings were found.");
      } catch {
        setAiMappingMessage("AI mapping is unavailable. Continue with the deterministic mappings.");
      } finally {
        setAiMappingLoading(false);
      }
    });
  }
  function decideAiMapping(suggestion: MigrationColumnMappingSuggestion, decision: "accepted" | "rejected") {
    startTransition(async () => {
      setAiMappingMessage(decision === "accepted" ? "Saving the accepted mapping suggestion…" : "Saving the rejected mapping suggestion…");
      const response = await decideMigrationColumnMappingSuggestion({ suggestionId: suggestion.id, decision });
      if (!response.ok) {
        setAiMappingMessage(response.error);
        return;
      }
      setAiMappingSuggestions((current) => current.map((item) => item.id === suggestion.id ? { ...item, decisionStatus: decision } : item));
      setAiMappingMessage(decision === "accepted" ? "AI suggestion accepted. It will still be checked during staging." : "AI suggestion rejected. The source column will remain available as evidence.");
    });
  }
  function mapSheet() {
    if (!discovery || !profile) return;
    const mappingsForSheet = (name: string) => {
      const sheet = discovery.sheets.find((candidate) => candidate.name === name);
      if (!sheet) return [];
      return sheet.mappingSuggestions.flatMap((suggestion) => {
        const override = columnOverrides[name]?.[suggestion.columnIndex];
        const acceptedAi = aiMappingSuggestions.find((candidate) =>
          candidate.sheetName === name && candidate.sourceColumnIndex === suggestion.columnIndex && candidate.decisionStatus === "accepted");
        const canonicalField = Object.prototype.hasOwnProperty.call(columnOverrides[name] ?? {}, suggestion.columnIndex)
          ? override
          : suggestion.canonicalField ?? acceptedAi?.canonicalField ?? null;
        return canonicalField ? [{
          sourceHeader: suggestion.sourceHeader,
          sourceColumnIndex: suggestion.columnIndex,
          canonicalField,
          required: ["item_code", "quantity", "movement_date", "lot_number", "location"].includes(canonicalField),
        }] : [];
      });
    };
    const inputs: MigrationSheetScopeInput[] = activeScopes.map(
      ({ draft, sheets }) => ({
        sheetNames: sheets,
        organizationPartyId: draft.organizationPartyId,
        flowType: draft.flowType,
        profileRole: draft.profileRole,
        boundary:
          draft.profileRole === "opening_snapshot" ||
          draft.profileRole === "incoming_history" ||
          draft.profileRole === "outgoing_history"
            ? draft.boundaryMode === "interval"
              ? {
                  kind: "movement_interval",
                  fromDate: draft.cutoffDate,
                  throughDate: draft.endDate,
                }
              : {
                  kind: "snapshot_cutoff",
                  cutoffDate: draft.cutoffDate,
                  historyAfterCutoff: true,
                }
            : ({ kind: "evidence_only" } as MigrationBoundary),
        columnMappings: sheets.flatMap(mappingsForSheet),
      }),
    );
    const mappingConflict = activeScopes.some(({ sheets }) => sheets.some((name) => {
      const targets = mappingsForSheet(name).map((mapping) => mapping.canonicalField);
      return new Set(targets).size !== targets.length;
    }));
    if (mappingConflict) {
      setMessage("Two source columns are mapped to the same WIMS field. Review the column checks and keep one match for each field.");
      return;
    }
    startTransition(async () => {
      const response = await stageMigration({
        sourcePath: discovery.sourcePath,
        sourceFileName: discovery.sourceFileName,
        profileKey: profile.key,
        profileVersion: profile.version,
        scopes: inputs,
      });
      if (!response.ok) {
        setMessage(response.error);
        return;
      }
      setBatchId(response.batchId);
      setReview(response);
      setStep(4);
      setImportPanel("review");
      setMessage("");
    });
  }
  async function reloadReview() {
    if (!batchId) return;
    const r = await getMigrationReview(batchId);
    if (r.ok) setReview(r);
    else setMessage(r.error);
  }
  function correctRow(sourceRowId: string, field: string, value: string) {
    if (!batchId) return;
    startTransition(async () => {
      const result = await correctMigrationSourceRow({ batchId, sourceRowId, field, value });
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setMessage("The correction was saved and checked again.");
      setReadyImportAcknowledged(false);
      setFinalImportAcknowledged(false);
      await reloadReview();
    });
  }
  function continueWithReadyRows() {
    if (!batchId) return;
    const unresolved = review?.rows?.filter((row) => row.status === "needs_review") ?? [];
    if (!unresolved.length) {
      setImportPanel(hasOpening ? "palletize" : "confirm");
      return;
    }
    startTransition(async () => {
      const result = await excludeUnresolvedMigrationRows(batchId, "Operator chose to import ready records; unresolved rows remain attached to this batch for later review.");
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setMessage(`${result.excludedRows} unresolved row${result.excludedRows === 1 ? " was" : "s were"} kept out of this import. You can review the source data in this batch later.`);
      await reloadReview();
      setImportPanel(hasOpening ? "palletize" : "confirm");
    });
  }
  function approveAndCommit() {
    if (!batchId) return;
    startTransition(async () => {
      const approved = await approveMigration(batchId);
      if (!approved.ok) {
        setMessage(approved.error);
        return;
      }
      const result = await commitMigration(batchId);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setCommitted(true);
      setMessage(
        `Import complete: ${result.committedRows} records added and ${result.evidenceRows} rows kept for reference. Historical movements did not change current stock.`,
      );
    });
  }
  const stepLabels = ["Organization Detection", "Material Identification", "Inventory & Movements", "Billing Data", "Review & Import"];
  const summaries = review?.scopes ?? [];
  const hasOpening = summaries.some((scope) => scope.openingCount > 0);
  const currentStep = step;
  const candidateSheets = (stage: number) => {
    if (!discovery) return [];
    const fieldsByStage = [
      new Set(["party_code", "party_name", "party_role", "owner_party", "counterparty"]),
      new Set(["item_code", "customer_item_code", "item_name", "category", "spq", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm"]),
      new Set(["quantity", "lot_number", "movement_date", "location", "owner_party", "counterparty"]),
      new Set(["price", "reference", "commercial_invoice_no", "ar_reference_no"]),
      new Set<string>(),
    ];
    const fieldSet = fieldsByStage[stage] ?? new Set<string>();
    const matchedSheets = discovery.sheets.filter((sheet) => {
      const mapped = sheet.mappingSuggestions.some((item) => item.canonicalField && fieldSet.has(item.canonicalField));
      const name = sheet.name.toLowerCase();
      if (stage === 0) return mapped || /customer|client|supplier|vendor|organization|organisation|party|account/.test(name);
      if (stage === 1) return mapped || /item|material|product|code|catalog/.test(name);
      if (stage === 2) return mapped || ["opening_snapshot", "incoming_history", "outgoing_history"].includes(sheet.detectedRole ?? "") || /inventory|\bin\b|\bout\b|receiv|dispatch|movement/.test(name);
      if (stage === 3) return mapped || /rate|billing|soa|cbm ledger|storage ledger/.test(name);
      return true;
    });
    return [...matchedSheets, ...discovery.sheets.filter((sheet) => !matchedSheets.includes(sheet))];
  };
  const stageFields: string[][] = [
    ["party_name", "party_code", "party_role", "owner_party", "counterparty"],
    ["item_code", "customer_item_code", "item_name", "category", "spq", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm"],
    ["item_code", "quantity", "lot_number", "movement_date", "location", "owner_party", "counterparty"],
    ["price", "reference", "commercial_invoice_no", "ar_reference_no"],
  ];
  const requiredFieldSets = [
    new Set(["party_name"]),
    new Set(["item_code", "item_name"]),
    new Set(["item_code", "quantity", "lot_number", "movement_date", "location"]),
  ];

  const fieldCandidates = (field: string) => (discovery?.sheets ?? []).filter((sheet) => !(stageSheetSelections[step]?.length) || stageSheetSelections[step].includes(sheet.name)).flatMap((sheet) =>
    sheet.mappingSuggestions.filter((suggestion) => suggestion.canonicalField === field || (showAllSourceColumns && suggestion.sourceHeader)).map((suggestion) => ({
      key: `${sheet.name}::${suggestion.columnIndex}`,
      sheet,
      suggestion,
      detected: suggestion.canonicalField === field,
    })),
  ).filter((candidate) => candidate.detected || showAllSourceColumns || headerCouldMatchField(candidate.suggestion.sourceHeader, field));

  function applyFieldSource(field: string, sourceKey: string) {
    if (!discovery) return;
    setFieldSources((current) => ({ ...current, [field]: sourceKey }));
    const [sheetName, columnText] = sourceKey.split("::");
    const columnIndex = Number(columnText);
    if (!sheetName || !Number.isInteger(columnIndex)) return;
    setStageSheetSelections((current) => ({ ...current, [step]: [...new Set([...(current[step] ?? []), sheetName])] }));
    setColumnOverrides((current) => {
      const next: ColumnOverride = { ...current };
      for (const [index, mappedField] of Object.entries(next[sheetName] ?? {})) if (mappedField === field) next[sheetName][Number(index)] = null;
      next[sheetName] = { ...next[sheetName], [columnIndex]: field };
      return next;
    });
  }

  return (
    <div className="space-y-5">
      <nav
        aria-label="Migration progress"
        className="rounded-xl border border-outline-variant/50 bg-surface-white p-4"
      >
        <ol className="grid grid-cols-5 gap-1 sm:gap-2" aria-label={`Step ${step + 1} of 5: ${stepLabels[step]}`}>
          {stepLabels.map((label, i) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => { if (i < currentStep && !batchId) setStep(i as 0 | 1 | 2 | 3 | 4); }}
                aria-label={`Step ${i + 1}: ${label}${i < currentStep ? ", completed" : i === currentStep ? ", current" : ", upcoming"}`}
                aria-current={currentStep === i ? "step" : undefined}
                disabled={i > currentStep || (Boolean(batchId) && i < currentStep)}
                className={`min-h-11 w-full rounded-lg px-1 font-label text-[10px] font-semibold leading-tight sm:px-2 sm:text-label ${currentStep === i ? "bg-brand-blue text-white" : i < currentStep ? "text-status-available" : "text-text-grey disabled:opacity-50"}`}
              >
                <span className="sm:hidden">{i < currentStep ? "✓" : i + 1}</span><span className="hidden sm:inline">{i < currentStep ? "✓ " : `${i + 1}. `}{label}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <nav
        aria-label="Breadcrumb"
        className="font-body text-body-sm text-text-grey"
      >
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <span>Data Migration</span>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page">
            {batchId ? `Batch ${batchId.slice(0, 8)}` : "New migration"}
          </li>
        </ol>
      </nav>
      {message && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-outline-variant p-3 font-body text-body-sm text-on-surface"
        >
          {message}
        </p>
      )}
      {!discovery && (
        <section
          className="space-y-5 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-6"
          aria-labelledby="migration-upload"
        >
          <div>
            <h2
              id="migration-upload"
              className="font-heading text-title-md font-semibold text-on-surface"
            >
              Upload workbook
            </h2>
            <p className="mt-1 font-body text-body-sm text-text-grey">
              Add the complete workbook once. WIMS will check its sheets for you.
            </p>
          </div>
          <div>
            <label
              htmlFor="migration-file"
              className="block font-label text-label font-semibold text-on-surface"
            >
              File
            </label>
            <div
              onDragEnter={handleFileDragEnter}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={handleFileDragLeave}
              onDrop={handleFileDrop}
              className={`mt-2 rounded-xl border-2 border-dashed p-5 text-center transition-colors sm:p-7 ${isDraggingFile ? "border-brand-blue bg-brand-blue/5" : "border-outline-variant bg-surface-white"}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                className="mx-auto h-8 w-8 text-brand-blue"
              >
                <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v5h14v-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <p className="mt-2 font-body text-body-sm font-semibold text-on-surface" aria-live="polite">
                {file ? file.name : isDraggingFile ? "Drop the workbook to select it" : "Drag a workbook here"}
              </p>
              <p id="migration-file-help" className="mt-1 font-body text-body-sm text-text-grey">
                {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · Ready to read` : "Excel (.xlsx, .xls) or CSV"}
              </p>
              <input
                ref={fileInputRef}
                id="migration-file"
                type="file"
                accept=".xlsx,.xls,.csv"
                aria-describedby="migration-file-help"
                onChange={(event) => acceptWorkbook(event.target.files?.[0])}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold text-on-surface hover:bg-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2"
              >
                {file ? "Choose a different file" : "Browse files"}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={discover}
            disabled={!file || pending}
            className="min-h-11 rounded-lg bg-brand-blue px-5 font-label text-label font-semibold text-white disabled:opacity-50"
          >
            {pending ? "Finding sheets…" : "Detect sheets"}
          </button>
        </section>
      )}
      {discovery && step < 4 && (
        <section className="space-y-3 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-5">
          <header className="flex flex-wrap items-end justify-between gap-2">
            <div><h2 className="font-heading text-title-md font-semibold">{stepLabels[step]}</h2><p className="mt-1 font-body text-body-sm text-text-grey">{discovery.sourceFileName} · {discovery.sheets.length} sheets checked</p></div>
            <span className="font-body text-body-sm text-text-grey">{step + 1} of 5</span>
          </header>
          <details open className="rounded-lg border border-outline-variant">
            <summary className="cursor-pointer px-3 py-2 font-label text-label font-semibold">Detected sheets <span className="font-body font-normal text-text-grey">· {discovery.sheets.length}</span></summary>
            <div className="divide-y divide-outline-variant border-t border-outline-variant">
              {discovery.sheets.map((sheet) => {
                const selected = stageSheetSelections[step]?.includes(sheet.name) ?? false;
                const role = sheet.detectedRole ? purposeLabels[sheet.detectedRole] : sheet.name;
                return <div key={`${step}:${sheet.name}`} className="px-3 py-2">
                  <label className="flex min-h-10 cursor-pointer items-center gap-3"><input type="checkbox" checked={selected} onChange={(event) => setStageSheetSelections((current) => ({ ...current, [step]: event.target.checked ? [...new Set([...(current[step] ?? []), sheet.name])] : (current[step] ?? []).filter((name) => name !== sheet.name) }))} className="h-5 w-5 accent-brand-blue" /><span className="min-w-0 flex-1"><span className="block truncate font-label text-label font-semibold">{sheet.name}</span><span className="font-body text-xs text-text-grey">{role} · {sheet.rowCount} rows · {sheet.mappingSuggestions.length} columns</span></span><span className="font-body text-xs text-text-grey">{selected ? "Columns shown" : sheet.detectedRole ? "Detected" : "Review"}</span></label>
                  {selected && <div className="mt-2 space-y-2 border-l-2 border-brand-blue/30 pl-3">{sheet.mappingSuggestions.map((suggestion) => { const currentField = Object.prototype.hasOwnProperty.call(columnOverrides[sheet.name] ?? {}, suggestion.columnIndex) ? columnOverrides[sheet.name]?.[suggestion.columnIndex] ?? "" : suggestion.canonicalField ?? ""; const examples = sheet.distinctSampleValues?.[suggestion.columnIndex] ?? sheet.sampleRows.map((row) => row[suggestion.sourceHeader] ?? "").filter(Boolean); const fields = stageFields[step] ?? []; return <div key={`${sheet.name}:${suggestion.columnIndex}`} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(180px,1fr)] sm:items-center"><p className="min-w-0 truncate font-body text-body-sm"><span className="font-semibold">{suggestion.sourceHeader || `Column ${suggestion.columnIndex + 1}`}</span><span className="block truncate text-xs text-text-grey">{examples.slice(0, 4).join(" · ") || suggestion.reason || "No sample values"}</span></p><select aria-label={`${sheet.name} column ${suggestion.sourceHeader} maps to`} value={currentField} onChange={(event) => updateColumnOverride(sheet.name, suggestion.columnIndex, event.target.value || null)} className="min-h-9 w-full rounded-lg border border-outline bg-white px-2 font-body text-body-sm"><option value="">Keep source / no WIMS field</option>{fields.map((field) => <option key={field} value={field}>{fieldLabels[field] ?? field}</option>)}</select></div>; })}{sheet.mappingSuggestions.length === 0 && <p className="font-body text-body-sm text-text-grey">No columns were detected in this sheet.</p>}</div>}
                </div>;
              })}
            </div>
          </details>
          {step < 3 && <div className="divide-y divide-outline-variant rounded-lg border border-outline-variant">
            {(stageFields[step] ?? []).map((field) => {
              const candidates = fieldCandidates(field);
              const explicitSource = candidates.find((candidate) => candidate.key === fieldSources[field]);
              const highConfidenceCandidates = candidates.filter((candidate) => candidate.detected && candidate.suggestion.confidence === "high");
              const detectedSource = explicitSource ?? (highConfidenceCandidates.length === 1 ? highConfidenceCandidates[0] : undefined);
              const selectedKey = detectedSource?.key ?? "";
              const selected = detectedSource ?? candidates[0];
              const required = requiredFieldSets[step]?.has(field) ?? false;
              const missing = required && (!detectedSource || !detectedSource.detected);
              const samples = selected?.sheet.distinctSampleValues?.[selected.suggestion.columnIndex] ?? selected?.sheet.sampleRows.map((row) => row[selected.suggestion.sourceHeader] ?? "").filter(Boolean) ?? [];
              return <div key={field} className={`grid gap-2 p-3 sm:grid-cols-[minmax(130px,0.8fr)_minmax(0,1.5fr)_minmax(180px,1fr)] sm:items-center ${missing ? "bg-warning/5" : ""}`}>
                <div><p className="font-label text-label font-semibold text-on-surface">{fieldLabels[field] ?? field}</p><p className={`font-body text-xs ${missing ? "text-warning" : "text-status-available"}`}>{missing ? "Needs a source" : detectedSource ? "Detected automatically" : "Optional · not detected"}</p></div>
                {selected ? <div className="min-w-0"><p className="truncate font-body text-body-sm">{selected.sheet.name} → {selected.suggestion.sourceHeader}</p><p className="truncate font-body text-xs text-text-grey">{samples.slice(0, 5).join(" · ") || "No sample values"}</p></div> : <p className="font-body text-body-sm text-warning">No likely source found</p>}
                <label className="block"><span className="sr-only">Source for {fieldLabels[field] ?? field}</span><select value={selectedKey} onChange={(event) => applyFieldSource(field, event.target.value)} className="min-h-10 w-full rounded-lg border border-outline bg-white px-2 font-body text-body-sm"><option value="">Select a source column</option>{candidates.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.sheet.name} · {candidate.suggestion.sourceHeader}{candidate.detected ? " · detected" : ""}</option>)}</select></label>
              </div>;
            })}
          </div>}
          {step === 0 && <div className="rounded-lg border border-outline-variant p-3"><h3 className="font-label text-label font-semibold">Organizations by source sheet</h3><div className="mt-2 space-y-2">{discovery.sheets.filter((sheet) => sheet.mappingSuggestions.some((item) => ["party_name", "party_code"].includes(item.canonicalField ?? ""))).map((sheet) => { const draft = scopes[sheet.name]; if (!draft) return null; const found = sheet.mappingSuggestions.find((item) => ["party_name", "party_code"].includes(item.canonicalField ?? "")); return <div key={sheet.name} className="grid gap-2 sm:grid-cols-[1fr_1fr]"><p className="self-center font-body text-body-sm">{sheet.name} · {found?.sourceHeader} · {(sheet.distinctSampleValues?.[found?.columnIndex ?? -1] ?? []).slice(0, 4).join(" · ")}</p><select aria-label={`Organization for ${sheet.name}`} value={draft.organizationPartyId} onChange={(event) => updateScope(sheet.name, { organizationPartyId: event.target.value })} className="min-h-10 rounded-lg border border-outline bg-white px-2 font-body text-body-sm"><option value="">Choose organization if known</option>{organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}</select></div>; })}</div></div>}
          {step === 3 && <div className="rounded-lg border border-outline-variant p-3"><h3 className="font-label text-label font-semibold">Billing references found</h3><p className="mt-1 font-body text-body-sm text-text-grey">Optional · rates and calculated totals stay with the source and never create stock movements.</p><ul className="mt-2 space-y-1 font-body text-body-sm">{discovery.sheets.filter((sheet) => /rate|billing|soa|cbm ledger|storage ledger/i.test(sheet.name) || sheet.mappingSuggestions.some((item) => item.canonicalField === "price")).map((sheet) => <li key={sheet.name}>{sheet.name} · {sheet.rowCount} rows · reference only</li>)}</ul>{!discovery.sheets.some((sheet) => /rate|billing|soa|cbm ledger|storage ledger/i.test(sheet.name) || sheet.mappingSuggestions.some((item) => item.canonicalField === "price")) && <p className="mt-2 font-body text-body-sm text-text-grey">No billing references detected.</p>}</div>}
          {step === 2 && discovery.sheets.some((sheet) => /\binventory\b/i.test(sheet.name)) && discovery.sheets.some((sheet) => /^(in|out)$/i.test(sheet.name.trim()) || ["incoming_history", "outgoing_history"].includes(sheet.detectedRole ?? "")) && <p role="note" className="rounded-lg border border-warning/40 bg-warning/5 p-3 font-body text-body-sm">Inventory may be a total of the IN/OUT sheets. The import checks date ranges and overlap before stock is committed.</p>}
          {(step === 1 || step === 2) && organizations.length > 1 && <div className="rounded-lg border border-outline-variant p-3"><h3 className="font-label text-label font-semibold">Organization for each source sheet</h3><div className="mt-2 space-y-2">{discovery.sheets.filter((sheet) => step === 1 ? sheet.mappingSuggestions.some((item) => ["item_code", "customer_item_code", "item_name"].includes(item.canonicalField ?? "")) : ["opening_snapshot", "incoming_history", "outgoing_history"].includes(sheet.detectedRole ?? "") || sheet.mappingSuggestions.some((item) => ["quantity", "movement_date", "location"].includes(item.canonicalField ?? ""))).map((sheet) => { const draft = scopes[sheet.name]; if (!draft) return null; return <div key={sheet.name} className="grid gap-2 sm:grid-cols-[1fr_1fr]"><p className="self-center font-body text-body-sm">{sheet.name} · {sheet.rowCount} rows</p><select aria-label={`Organization for ${sheet.name}`} value={draft.organizationPartyId} onChange={(event) => updateScope(sheet.name, { organizationPartyId: event.target.value })} className="min-h-10 rounded-lg border border-outline bg-white px-2 font-body text-body-sm"><option value="">Choose organization</option>{organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}</select></div>; })}</div></div>}
          {step === 2 && <details className="rounded-lg border border-outline-variant p-3"><summary className="cursor-pointer font-label text-label font-semibold">Advanced Mapping</summary><div className="mt-3 space-y-3"><label className="flex items-center gap-2 font-body text-body-sm"><input type="checkbox" checked={showAllSourceColumns} onChange={(event) => setShowAllSourceColumns(event.target.checked)} className="h-4 w-4 accent-brand-blue" />View all source columns in field selectors</label><div className="flex flex-wrap gap-2"><button type="button" onClick={requestAiMappings} disabled={pending || aiMappingLoading} className="min-h-10 rounded-lg border border-outline px-3 font-label text-label font-semibold">{aiMappingLoading ? "Checking headers…" : "Suggest unclear columns"}</button>{aiMappingMessage && <span role="status" className="self-center font-body text-body-sm text-text-grey">{aiMappingMessage}</span>}</div>{[...new Set(discovery.sheets.filter((sheet) => sheet.detectedRole && sheet.detectedRole !== "archive_only").map((sheet) => sheet.name))].map((name) => { const draft = scopes[name]; if (!draft) return null; return <fieldset key={name} className="rounded-lg bg-surface-grey p-3"><legend className="px-1 font-label text-label font-semibold">{name}</legend><label className="block font-label text-label font-semibold">Data purpose<select value={draft.profileRole} onChange={(event) => updateScope(name, { profileRole: event.target.value as MigrationSheetRole, boundaryMode: ["incoming_history", "outgoing_history"].includes(event.target.value) ? "interval" : "snapshot" })} className="mt-1 min-h-10 w-full rounded-lg border border-outline bg-white px-2 font-body font-normal">{roles.map((role) => <option key={role.value} value={role.value}>{purposeLabels[role.value]}</option>)}</select></label><label className="mt-2 block font-label text-label font-semibold">Stock type<select value={draft.flowType} onChange={(event) => updateScope(name, { flowType: event.target.value as MigrationInventoryModel })} className="mt-1 min-h-10 w-full rounded-lg border border-outline bg-white px-2 font-body font-normal">{models.map((model) => <option key={model.value} value={model.value}>{model.label}</option>)}</select></label>{["opening_snapshot", "incoming_history", "outgoing_history"].includes(draft.profileRole) && <div className="mt-2 grid gap-2 sm:grid-cols-2"><label>From / stock date<input type="date" value={draft.cutoffDate} onChange={(event) => updateScope(name, { cutoffDate: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-outline bg-white px-2" /></label>{draft.boundaryMode === "interval" && <label>Through<input type="date" value={draft.endDate} onChange={(event) => updateScope(name, { endDate: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-outline bg-white px-2" /></label>}</div>}</fieldset>; })}</div></details>}
          <div className="flex justify-between gap-2"><button type="button" onClick={() => setStep(Math.max(0, step - 1) as 0 | 1 | 2 | 3)} disabled={step === 0 || Boolean(batchId)} className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold disabled:opacity-50">Back</button><button type="button" onClick={() => { if (step < 3) { const names = stageSheetSelections[step] ?? []; setSelectedSheets([...new Set(Object.values(stageSheetSelections).flat())]); for (const name of names) { const detected = discovery.sheets.find((sheet) => sheet.name === name)?.detectedRole; updateScope(name, { profileRole: step < 2 ? "master_data" : detected && detected !== "archive_only" ? detected : "opening_snapshot" }); } setStep((step + 1) as 0 | 1 | 2 | 3 | 4); } else { const billing = stageSheetSelections[3] ?? []; setSelectedBillingSheets(billing); for (const name of billing) updateScope(name, { profileRole: "reconciliation_evidence" }); mapSheet(); } }} disabled={pending || (step === 3 && (!activeScopes.length || activeScopes.some(({ draft }) => !draft.organizationPartyId || (["opening_snapshot", "incoming_history", "outgoing_history"].includes(draft.profileRole) && (!draft.cutoffDate || (draft.boundaryMode === "interval" && (!draft.endDate || draft.endDate < draft.cutoffDate)))))))} className="min-h-11 rounded-lg bg-brand-blue px-5 font-label text-label font-semibold text-white disabled:opacity-50">{pending ? "Checking workbook…" : step === 3 ? "Review records" : "Continue"}</button></div>
        </section>
      )}
      {discovery && step === 4 && importPanel === "review" && (
        <section className="space-y-4 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-6">
          <div>
            <h2 className="font-heading text-title-md font-semibold">Review & Import</h2>
            <p className="mt-1 font-body text-body-sm text-text-grey">Review missing details, duplicates, and errors. Corrections are checked before import.</p>
          </div>
          {(() => {
            const rows = review?.rows ?? [];
            const readyCount = rows.filter((row) => row.status === "ready").length;
            const unmatchedCount = rows.filter((row) => Array.isArray(row.validationErrors) && row.validationErrors.some((item) => String(item).includes("unmatched_material"))).length;
            const invalidLocationCount = rows.filter((row) => Array.isArray(row.validationErrors) && row.validationErrors.some((item) => String(item).includes("invalid_location"))).length;
            const missingCount = rows.filter((row) => row.status === "needs_review" && !(Array.isArray(row.validationErrors) && row.validationErrors.some((item) => ["duplicate_source_record", "unmatched_material", "invalid_location"].some((code) => String(item).includes(code))))).length;
            const duplicateCount = rows.filter((row) => Array.isArray(row.validationErrors) && row.validationErrors.some((item) => String(item).includes("duplicate_source_record"))).length;
            const errorCount = review?.exceptions?.filter((issue) => issue.severity === "blocking").length ?? 0;
            const referenceCount = rows.filter((row) => row.status === "evidence_only" || row.status === "excluded").length;
            const unresolvedCount = rows.filter((row) => row.status === "needs_review").length;
            return (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
                  {[["Ready", readyCount], ["Missing fields", missingCount], ["Duplicates", duplicateCount], ["Unmatched materials", unmatchedCount], ["Invalid locations", invalidLocationCount], ["Other conflicts", errorCount], ["Kept out", referenceCount]].map(([label, count]) => (
                    <div key={String(label)} className="rounded-lg border border-outline-variant p-3">
                      <p className="font-body text-body-sm text-text-grey">{label}</p>
                      <p className="mt-1 font-heading text-title-sm font-semibold text-on-surface">{count}</p>
                    </div>
                  ))}
                </div>
                {review?.exceptions?.filter((issue) => issue.severity === "blocking").map((issue, index) => <p key={`${issue.code}-${index}`} role="alert" className="rounded-lg border border-error/30 bg-error/5 p-3 font-body text-body-sm text-error">{issue.message}</p>)}
                <div className="space-y-2">
                  {rows.slice(0, 200).map((row) => {
                    const normalized = row.normalized && typeof row.normalized === "object" ? row.normalized as Record<string, unknown> : {};
                    const errors = Array.isArray(row.validationErrors) ? row.validationErrors.map(String) : [];
                    const editableFields = Object.keys(fieldLabels).filter((field) => errors.some((error) => error === field || (field === "item_code" && error.includes("unmatched_material")) || (field === "location" && error.includes("invalid_location")) || error.toLowerCase().startsWith(`${field.replaceAll("_", " ")} must`) || error.toLowerCase().startsWith(`${field} must`)));
                    const duplicate = errors.includes("duplicate_source_record");
                    const label = row.status === "ready" ? "Ready" : row.status === "excluded" ? "Kept out of this import" : row.status === "evidence_only" ? "Kept for reference" : duplicate ? "Possible duplicate" : "Needs information";
                    return (
                      <details key={row.sourceRowId} className="rounded-lg border border-outline-variant p-3">
                        <summary className="cursor-pointer list-none font-label text-label font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue">
                          <span className="flex flex-wrap items-center justify-between gap-2"><span>{row.sheetName} · row {row.sourceRowNumber}</span><span className="rounded-full bg-surface-grey px-2 py-1 font-body text-body-sm">{label}</span></span>
                        </summary>
                        {row.status === "needs_review" && (
                          <div className="mt-3 space-y-3">
                            {duplicate && <p className="rounded-lg border border-warning/40 bg-warning/5 p-3 font-body text-body-sm">This row may repeat another row. Check the source details, then correct it or leave it out of this import.</p>}
                            {editableFields.map((field) => (
                              <form key={field} onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); correctRow(row.sourceRowId, field, String(data.get("value") ?? "")); }} className="grid gap-2 rounded-lg bg-surface-grey p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                                <label className="block font-label text-label font-semibold">{fieldLabels[field] ?? field}
                                  <input name="value" type={field === "movement_date" ? "date" : ["quantity", "spq", "max_cbm_capacity", "price", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter"].includes(field) ? "number" : "text"} step={field === "quantity" || field === "spq" || field === "boxes_per_pallet" ? "1" : "any"} defaultValue={String(normalized[field] ?? "")} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal" />
                                </label>
                                <button type="submit" disabled={pending} className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold text-on-surface disabled:opacity-50">Save correction</button>
                              </form>
                            ))}
                            {errors.length > 0 && <ul className="list-inside list-disc font-body text-body-sm text-text-grey">{errors.map((error) => <li key={error}>{error === "duplicate_source_record" ? "Possible duplicate record" : error.includes("unmatched_material") ? "No exact WIMS material match. Correct the internal item code or leave this row out." : error.includes("invalid_location") ? "No exact warehouse location match. Correct the location or leave this row out." : fieldLabels[error] ? `Add ${fieldLabels[error].toLowerCase()}` : error}</li>)}</ul>}
                          </div>
                        )}
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <details className="rounded-lg bg-surface-grey p-3"><summary className="cursor-pointer font-label text-label font-semibold">Source row</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(row.raw, null, 2)}</pre></details>
                          <details className="rounded-lg bg-surface-grey p-3"><summary className="cursor-pointer font-label text-label font-semibold">Values for WIMS</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(normalized, null, 2)}</pre></details>
                        </div>
                      </details>
                    );
                  })}
                </div>
                {(review?.reconciliation ?? []).some((scope) => scope.status === "blocked") && <p className="rounded-lg border border-error/30 bg-error/5 p-3 font-body text-body-sm text-error">Opening stock and movement records need non-overlapping dates before they can be imported.</p>}
                {unresolvedCount > 0 && <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-warning/40 bg-warning/5 p-3 font-body text-body-sm"><input type="checkbox" checked={readyImportAcknowledged} onChange={(event) => setReadyImportAcknowledged(event.target.checked)} className="mt-1 h-5 w-5 accent-brand-blue" /><span>I understand {unresolvedCount} row{unresolvedCount === 1 ? " will" : "s will"} be kept out. They will remain in this batch for later review.</span></label>}
                <button type="button" onClick={continueWithReadyRows} disabled={pending || (unresolvedCount > 0 && !readyImportAcknowledged)} className="min-h-12 w-full rounded-lg bg-brand-blue px-5 font-label text-label font-semibold text-white disabled:opacity-50">{pending ? "Saving review…" : unresolvedCount > 0 ? "Import ready records" : "Continue to Import"}</button>
              </>
            );
          })()}
        </section>
      )}
      {importPanel === "palletize" && hasOpening && step === 4 && batchId && (
        <MigrationPalletizeStep
          batchId={batchId}
          onBack={() => setImportPanel("review")}
          onContinue={() => setImportPanel("confirm")}
          onMessage={setMessage}
        />
      )}
      {step === 4 && importPanel === "confirm" && (
        <section className="space-y-4 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-6">
          <h2 className="font-heading text-title-md font-semibold">
            Import selected records
          </h2>
          <p className="font-body text-body-sm text-text-grey">
            Check the selected data and record counts before importing.
          </p>
          <div className="rounded-lg border border-outline-variant bg-surface-grey p-3 font-body text-body-sm">
            <p>Ready to import: {review?.rows?.filter((row) => row.status === "ready").length ?? 0}</p>
            <p>Kept out or for reference: {review?.rows?.filter((row) => row.status === "excluded" || row.status === "evidence_only").length ?? 0}</p>
          </div>
          <div className="space-y-2">
            {discovery?.sheets.filter((sheet) => selectedSheets.includes(sheet.name) || selectedBillingSheets.includes(sheet.name)).map((sheet) => {
              const draft = scopes[sheet.name];
              const scope = review?.scopes?.find((candidate) =>
                candidate.sheetNames.includes(sheet.name),
              );
              const rows =
                review?.rows?.filter((row) => row.sheetName === sheet.name) ??
                [];
              const boundary =
                draft?.profileRole === "incoming_history" ||
                draft?.profileRole === "outgoing_history" ||
                draft?.profileRole === "opening_snapshot"
                  ? draft.boundaryMode === "interval"
                    ? `Dates covered: ${draft.cutoffDate} through ${draft.endDate}`
                    : `Opening stock date: ${draft.cutoffDate}`
                  : "Kept for reference";
              return (
                <details
                  key={sheet.name}
                  className="rounded-lg border border-outline-variant p-3"
                >
                  <summary className="cursor-pointer font-label text-label font-semibold">
                    {sheet.name} · {purposeLabels[draft?.profileRole ?? "archive_only"]}
                  </summary>
                  <p className="mt-2 font-body text-body-sm">
                    Organization:{" "}
                    {organizations.find(
                      (org) => org.id === draft?.organizationPartyId,
                    )?.name ?? "Not selected"}
                  </p>
                  <p className="font-body text-body-sm">
                    Stock type: {draft?.flowType.toUpperCase()}
                  </p>
                  <p className="font-body text-body-sm">{boundary}</p>
                  <p className="font-body text-body-sm">
                    Rows: {rows.length}; ready{" "}
                    {rows.filter((row) => row.status === "ready").length};
                    kept for reference{" "}
                    {
                      rows.filter((row) => row.status === "evidence_only")
                        .length
                    }
                    .{" "}
                    {scope
                      ? `${scope.incomingCount} incoming · ${scope.outgoingCount} outgoing · ${scope.openingCount} opening · ${scope.masterDataCount} master data.`
                      : ""}
                  </p>
                </details>
              );
            })}
          </div>
          <div className="rounded-lg border border-warning/40 p-3" role="note">
            <p className="font-body text-body-sm">
              Historical receiving and outgoing records stay out of active work
              queues. Opening stock imports after physical counts and pallet
              manifests reconcile.
            </p>
          </div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-outline-variant p-3 font-body text-body-sm"><input type="checkbox" checked={finalImportAcknowledged} onChange={(event) => setFinalImportAcknowledged(event.target.checked)} className="mt-1 h-5 w-5 accent-brand-blue" /><span>I confirm this import and understand which records will be kept out or for reference.</span></label>
          <button
            type="button"
            onClick={() => setImportPanel(hasOpening ? "palletize" : "review")}
            className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold"
          >
            Back to review
          </button>
          <button
            type="button"
            onClick={approveAndCommit}
            disabled={
              pending ||
              committed ||
              !finalImportAcknowledged ||
              Boolean(
                review?.exceptions?.some((e) => e.severity === "blocking"),
              )
            }
            className="min-h-12 w-full rounded-lg bg-brand-blue px-5 font-label text-label font-semibold text-white disabled:opacity-50"
          >
            {committed
              ? "Migration committed"
              : pending
                ? "Committing…"
                : "Import selected records"}
          </button>
        </section>
      )}
    </div>
  );
}
