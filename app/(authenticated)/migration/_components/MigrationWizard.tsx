"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { ArrowLeft } from "@/components/ui/icons";
import {
  approveMigration,
  commitMigration,
  correctMigrationSourceRow,
  discoverMigrationWorkbook,
  excludeUnresolvedMigrationRows,
  enrollMigrationMaterial,
  enrollMigrationLocation,
  findMigrationMappingTemplate,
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
  MigrationImportType,
  MigrationInventoryModel,
  MigrationSheetRole,
  MigrationSheetScopeInput,
  MigrationScopeSummary,
} from "@/lib/migration/types";
import { userFacingError } from "@/lib/ui/user-messages";
import { FileImportDialog } from "@/components/ui/FileImportDialog";
import { createClient } from "@/lib/supabase/client";
import { MigrationPalletizeStep } from "./MigrationPalletizeStep";
import { modelAwareMappingField } from "@/lib/migration/workbook-structure";

const models: Array<{ value: MigrationInventoryModel; label: string }> = [
  { value: "vmi", label: "VMI" },
  { value: "trading", label: "Trading" },
  { value: "supplies", label: "Supplies" },
];
const fieldLabels: Record<string, string> = {
  item_code: "WIMS item code", customer_item_code: "Customer Item Code",
  supplier_item_code: "Supplier item code", dsgc_item_number: "DSGC item number (optional)",
  item_name: "Item name or description", category: "Category", party_code: "Organization code",
  party_name: "Organization name", party_role: "Organization type",
  quantity: "Quantity", movement_date: "Original receiving / transaction date", lot_number: "Lot or batch number",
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
  const value = header.toLocaleLowerCase().replaceAll("-", " ");
  if (field === "supplier_item_code") return /supplier|vendor/.test(value) && /item|part|material|product|code|number|no\b/.test(value) || /item|part|material|product/.test(value) && /code|number|no\b/.test(value);
  if (field === "dsgc_item_number") return /dsgc|internal|company/.test(value) && /item|part|code|number|no\b/.test(value) || /supplier|vendor/.test(value) && /item|part|code|number|no\b/.test(value) || /item|part|material|product/.test(value) && /code|number|no\b/.test(value);
  if (field === "customer_item_code") return /end.?customer|buyer|customer/.test(value) && /item|part|material|product|code|number|no\b/.test(value);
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
  selected: boolean;
  organizationPartyId: string;
  flowType: MigrationInventoryModel | "";
  profileRole: MigrationSheetRole | "";
  boundaryMode: "snapshot" | "interval";
  cutoffDate: string;
  endDate: string;
  dataStartRow: string;
  dataEndRow: string;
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
type EnrollmentDraft = { sourceRowId: string; code: string; name: string; category: string; uom: "piece" | "roll" | "meter"; spq: string; volumeCbm: string; customerItemCode: string; supplierItemCode: string; dsgcItemNumber: string; spqMeter: string };
type LocationEnrollmentDraft = { sourceRowId: string; zone: string; rack: string; level: string; position: string; locationType: "storage" | "receiving_bay" | "inspection" | "picking" | "dispatch"; maxCbmCapacity: string };
export function MigrationWizard({ importType }: { importType: MigrationImportType }) {
  const router = useRouter();
  const importTypeRole = ({ organizations: "master_data", items: "master_data", incoming: "incoming_history", outgoing: "outgoing_history", opening_inventory: "opening_snapshot", mixed: "archive_only" } as const)[importType];
  const importTypeTitle = ({ organizations: "Organizations", items: "Items", incoming: "Incoming (IN)", outgoing: "Outgoing (OUT)", opening_inventory: "Opening Inventory", mixed: "Migration" } as const)[importType];
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [discovery, setDiscovery] = useState<MigrationDiscoveryResult | null>(
    null,
  );
  const [file, setFile] = useState<File | null>(null);
  const [columnOverrides, setColumnOverrides] = useState<ColumnOverride>({});
  const [fieldSources, setFieldSources] = useState<FieldSource>({});
  const [showAllSourceColumns, setShowAllSourceColumns] = useState(false);
  const [profileKey, setProfileKey] = useState("");
  const [scopes, setScopes] = useState<Record<string, ScopeDraft>>({});
  const [aiMappingSuggestions, setAiMappingSuggestions] = useState<MigrationColumnMappingSuggestion[]>([]);
  const [aiMappingMessage, setAiMappingMessage] = useState("");
  const [aiMappingLoading, setAiMappingLoading] = useState(false);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [review, setReview] = useState<MigrationReviewData | null>(null);
  const [readyImportAcknowledged, setReadyImportAcknowledged] = useState(false);
  const [finalImportAcknowledged, setFinalImportAcknowledged] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<"all" | "ready" | "duplicates" | "needs_review">("all");
  const [reviewPage, setReviewPage] = useState(1);
  const [templateSuggestions, setTemplateSuggestions] = useState<Record<string, { fileName: string; mappings: MigrationSheetScopeInput["columnMappings"] }>>({});
  const [saveMappingTemplate, setSaveMappingTemplate] = useState(false);
  const [enrollmentDraft, setEnrollmentDraft] = useState<EnrollmentDraft | null>(null);
  const [locationEnrollmentDraft, setLocationEnrollmentDraft] = useState<LocationEnrollmentDraft | null>(null);
  const [step, setStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [importPanel, setImportPanel] = useState<ImportPanel>("review");
  const [message, setMessage] = useState("");
  const [passwordExpired, setPasswordExpired] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [pending, startTransition] = useTransition();

  function wizardUrl(nextStep: 0 | 1) {
    const params = new URLSearchParams({ type: importType, wizard: nextStep === 0 ? "worksheet" : "mapping" });
    return `/migration/new?${params.toString()}`;
  }
  function moveToWizardStep(nextStep: 0 | 1, mode: "push" | "replace") {
    setStep(nextStep);
    router[mode](wizardUrl(nextStep), { scroll: false });
  }

  useEffect(() => {
    const syncWizardStep = () => {
      const params = new URLSearchParams(window.location.search);
      if (params.get("type") !== importType) return;
      if (batchId) {
        router.replace(`/migration/new?type=${encodeURIComponent(importType)}&wizard=review`, { scroll: false });
        return;
      }
      const wizardStep = params.get("wizard");
      if (wizardStep === "worksheet") setStep(0);
      if (wizardStep === "mapping") setStep(1);
    };
    window.addEventListener("popstate", syncWizardStep);
    return () => window.removeEventListener("popstate", syncWizardStep);
  }, [batchId, importType, router]);

  useEffect(() => {
    void getMigrationOrganizationOptions().then((r) => {
      if (r.ok) setOrganizations(r.organizations);
      else setMessage(userFacingError(r.error, "Migration review could not be loaded. Refresh and try again."));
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
      setPasswordExpired(false);
      setMessage("Choose an Excel workbook (.xlsx or .xls) or a CSV file.");
      return;
    }
    setFile(candidate);
    setDiscovery(null);
    setMessage("");
    setPasswordExpired(false);
    setAiMappingSuggestions([]);
    setAiMappingMessage("");
    setBatchId(null);
    setReview(null);
    setCommitted(false);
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
      const draft = scopes[sheet.name];
      if (!draft?.selected) continue;
      const inferred = [
        ...sheet.mappingSuggestions.map(({ columnIndex, sourceHeader, canonicalField }) => [columnIndex, columnOverrides[sheet.name]?.[columnIndex] ?? (draft.flowType ? modelAwareMappingField(sourceHeader, draft.flowType) ?? canonicalField : canonicalField)]),
        ...aiMappingSuggestions.filter((suggestion) => suggestion.sheetName === sheet.name && suggestion.decisionStatus === "accepted").map(({ sourceColumnIndex, canonicalField }) => [sourceColumnIndex, canonicalField]),
      ];
      const key = `${draft.organizationPartyId}:${draft.flowType}:${draft.profileRole}:${draft.boundaryMode}:${draft.cutoffDate}:${draft.endDate}:${sheet.headerRowNumber}:${draft.dataStartRow}:${draft.dataEndRow}:${JSON.stringify(inferred)}`;
      const found = grouped.get(key) ?? { draft, sheets: [] };
      found.sheets.push(sheet.name);
      grouped.set(key, found);
    }
    return [...grouped.values()];
  }, [aiMappingSuggestions, columnOverrides, discovery, scopes]);

  function discover() {
    if (!file) return;
    startTransition(async () => {
      setMessage("");
      setPasswordExpired(false);
      try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `migration/${crypto.randomUUID()}/${safeName}`;
        const supabase = createClient();
        const expiryCheck = await supabase.rpc("password_expiry_status");
        const expiryStatus = expiryCheck.data as { expired?: boolean } | null;
        if (!expiryCheck.error && expiryStatus?.expired) {
          setPasswordExpired(true);
          setMessage("Your password has expired. Change it in Profile before uploading a workbook.");
          return;
        }
        const upload = await supabase
          .storage.from("migration-source-files")
          .upload(path, file, { upsert: false });
        if (upload.error) {
          console.error("[migration] source workbook upload failed", {
            bucket: "migration-source-files",
            fileName: file.name,
            status: upload.error.statusCode,
            errorName: upload.error.name,
            message: upload.error.message,
          });
          setMessage("Storage rejected the workbook upload. Refresh your sign-in and try again. If the problem continues, contact an administrator.");
          return;
        }
        const response = await discoverMigrationWorkbook({
          sourcePath: path,
          sourceFileName: file.name,
        });
        if (!response.ok) {
          setMessage(userFacingError(response.error, "The workbook could not be staged. Review the file and try again."));
          return;
        }
        const isCsv = /\.csv$/i.test(file.name);
        setDiscovery(response.discovery);
        setAiMappingSuggestions([]);
        setAiMappingMessage("");
        setProfileKey(response.discovery.profiles[0]?.key ?? "");
        setScopes(
          Object.fromEntries(
            response.discovery.sheets.map((sheet) => [
              sheet.name,
              {
                selected: isCsv || sheet.detectedRole === ({ organizations: "master_data", items: "master_data", incoming: "incoming_history", outgoing: "outgoing_history", opening_inventory: "opening_snapshot", mixed: "archive_only" } as const)[importType],
                organizationPartyId: "",
                flowType: "",
                profileRole: ({ organizations: "master_data", items: "master_data", incoming: "incoming_history", outgoing: "outgoing_history", opening_inventory: "opening_snapshot", mixed: "archive_only" } as const)[importType],
                boundaryMode: "snapshot",
                cutoffDate: "",
                endDate: "",
                dataStartRow: String(sheet.headerRowNumber + 1),
                dataEndRow: "",
              },
            ]),
          ),
        );
        setColumnOverrides({});
        setFieldSources({});
        setShowAllSourceColumns(false);
        moveToWizardStep(0, "replace");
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
  function updateHeaderRow(sheetName: string, rowNumber: number) {
    if (!discovery) return;
    const headerRowOverrides = Object.fromEntries(discovery.sheets.map((sheet) => [sheet.name, sheet.name === sheetName ? rowNumber : sheet.headerRowNumber]));
    startTransition(async () => {
      const response = await discoverMigrationWorkbook({ sourcePath: discovery.sourcePath, sourceFileName: discovery.sourceFileName, headerRowOverrides });
      if (!response.ok) {
        setMessage(userFacingError(response.error, "The selected header row could not be read. Choose another row or upload the workbook again."));
        return;
      }
      setDiscovery(response.discovery);
      setColumnOverrides({});
      setFieldSources({});
      setAiMappingSuggestions([]);
      setAiMappingMessage("");
      updateScope(sheetName, { dataStartRow: String(rowNumber + 1), dataEndRow: "" });
      setMessage("");
    });
  }
  function requestAiMappings() {
    if (!discovery) return;
    startTransition(async () => {
      setAiMappingLoading(true);
      setAiMappingMessage("Checking unclear headers with AI. Workbook rows and cell values are not sent.");
      try {
        const response = await suggestMigrationColumnMappings({
          sourcePath: discovery.sourcePath,
          sourceFileName: discovery.sourceFileName,
          sheetRoles: discovery.sheets.map((sheet) => ({
            sheetName: sheet.name,
            profileRole: scopes[sheet.name]?.profileRole ?? "",
            flowType: scopes[sheet.name]?.flowType ?? "",
          })),
        });
        if (!response.ok) {
          setAiMappingMessage(userFacingError(response.error, "AI column suggestions could not be saved. Continue with manual mapping."));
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
        setAiMappingMessage(userFacingError(response.error, "AI column suggestions could not be loaded. Continue with manual mapping."));
        return;
      }
      setAiMappingSuggestions((current) => current.map((item) => item.id === suggestion.id ? { ...item, decisionStatus: decision } : item));
      setAiMappingMessage(decision === "accepted" ? "AI suggestion accepted. It will still be checked during staging." : "AI suggestion rejected. The source column will remain available as evidence.");
    });
  }
  function mapSheet() {
    if (!discovery || !profile) return;
    const incomplete = activeScopes.find(({ draft }) =>
      (importType !== "organizations" && (!draft.organizationPartyId || !draft.flowType)) || !draft.profileRole ||
      (["opening_snapshot", "incoming_history", "outgoing_history"].includes(draft.profileRole) &&
        (!draft.cutoffDate || (draft.boundaryMode === "interval" && (!draft.endDate || draft.endDate < draft.cutoffDate)))),
    );
    if (incomplete) {
      setMessage("Complete the organization, inventory model, treatment, and required dates for every sheet before reviewing mappings.");
      return;
    }
    const mappingsForSheet = (name: string) => {
      const sheet = discovery.sheets.find((candidate) => candidate.name === name);
      const draft = scopes[name];
      if (!sheet) return [];
      return sheet.mappingSuggestions.flatMap((suggestion) => {
        const override = columnOverrides[name]?.[suggestion.columnIndex];
        const acceptedAi = aiMappingSuggestions.find((candidate) =>
          candidate.sheetName === name && candidate.sourceColumnIndex === suggestion.columnIndex && candidate.decisionStatus === "accepted");
        const canonicalField = Object.prototype.hasOwnProperty.call(columnOverrides[name] ?? {}, suggestion.columnIndex)
          ? override
          : ((suggestion.confidence === "high" || (draft?.flowType && modelAwareMappingField(suggestion.sourceHeader, draft.flowType)))
            ? (draft?.flowType ? modelAwareMappingField(suggestion.sourceHeader, draft.flowType) ?? suggestion.canonicalField : suggestion.canonicalField)
            : null) ?? acceptedAi?.canonicalField ?? null;
        const fieldsForType: Record<MigrationImportType, Set<string>> = {
          organizations: new Set(["party_code", "party_name", "party_role"]),
          items: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "spq", "uom", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter"]),
          incoming: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "quantity", "movement_date", "lot_number", "location", "owner_party", "counterparty", "uom", "reference", "commercial_invoice_no", "ar_reference_no"]),
          outgoing: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "quantity", "movement_date", "lot_number", "location", "owner_party", "counterparty", "uom", "reference", "commercial_invoice_no", "ar_reference_no"]),
          opening_inventory: new Set(["item_code", "dsgc_item_number", "customer_item_code", "supplier_item_code", "item_name", "category", "quantity", "lot_number", "location", "owner_party", "uom"]),
          mixed: new Set(Object.keys(fieldLabels)),
        };
        if (canonicalField && !fieldsForType[importType].has(canonicalField)) return [];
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
        headerRowNumber: discovery.sheets.find((sheet) => sheet.name === sheets[0])?.headerRowNumber,
        dataStartRowNumber: Number(draft.dataStartRow),
        dataEndRowNumber: draft.dataEndRow ? Number(draft.dataEndRow) : null,
        headerStructure: discovery.sheets.find((sheet) => sheet.name === sheets[0])?.headers,
        saveMappingTemplate: saveMappingTemplate && sheets.length === 1,
        importType: importType as Exclude<MigrationImportType, "mixed">,
        organizationPartyId: importType === "organizations" ? null : draft.organizationPartyId,
        flowType: importType === "organizations" ? null : draft.flowType as MigrationInventoryModel,
        profileRole: draft.profileRole as MigrationSheetRole,
        boundary:
          ["opening_snapshot", "incoming_history", "outgoing_history"].includes(draft.profileRole)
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
        importType,
        scopes: inputs,
      });
      if (!response.ok) {
        setMessage(userFacingError(response.error, "The migration review could not be loaded. Refresh and try again."));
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
    else setMessage(userFacingError(r.error, "Migration review could not be loaded. Refresh and try again."));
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
  function submitMaterialEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enrollmentDraft || !batchId) return;
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    startTransition(async () => {
      const created = await enrollMigrationMaterial({
        batchId,
        sourceRowId: enrollmentDraft.sourceRowId,
        code,
        name: String(form.get("name") ?? ""),
        categoryName: String(form.get("category") ?? ""),
        uom: String(form.get("uom") ?? "piece") as "piece" | "roll" | "meter",
        spq: Number(form.get("spq")),
        volumeCbm: String(form.get("volumeCbm") ?? ""),
        customerItemCode: String(form.get("customerItemCode") ?? ""),
        supplierItemCode: String(form.get("supplierItemCode") ?? ""),
        dsgcItemNumber: String(form.get("dsgcItemNumber") ?? ""),
        spqMeter: String(form.get("spqMeter") ?? ""),
      });
      if (!created.ok) {
        setMessage(created.error);
        return;
      }
      const corrected = await correctMigrationSourceRow({ batchId, sourceRowId: enrollmentDraft.sourceRowId, field: "item_code", value: code });
      if (!corrected.ok) {
        setMessage(`Material ${code} was enrolled. The source row still needs review: ${corrected.error}`);
        return;
      }
      setEnrollmentDraft(null);
      setMessage(`Material ${code} was enrolled and linked to the source row.`);
      await reloadReview();
    });
  }
  function submitLocationEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!locationEnrollmentDraft || !batchId) return;
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      const created = await enrollMigrationLocation({
        batchId,
        sourceRowId: locationEnrollmentDraft.sourceRowId,
        zone: String(form.get("zone") ?? ""),
        rack: String(form.get("rack") ?? ""),
        level: String(form.get("level") ?? ""),
        position: String(form.get("position") ?? ""),
        locationType: String(form.get("locationType") ?? "storage") as LocationEnrollmentDraft["locationType"],
        maxCbmCapacity: String(form.get("maxCbmCapacity") ?? ""),
      });
      if (!created.ok) {
        setMessage(created.error);
        return;
      }
      const corrected = await correctMigrationSourceRow({ batchId, sourceRowId: locationEnrollmentDraft.sourceRowId, field: "location", value: created.label });
      if (!corrected.ok) {
        setLocationEnrollmentDraft(null);
        setMessage(`Location ${created.label} was enrolled. The source row still needs review: ${corrected.error}`);
        return;
      }
      setLocationEnrollmentDraft(null);
      setMessage(`Location ${created.label} was enrolled and linked to the source row.`);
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
        setMessage(userFacingError(approved.error, "The migration could not be approved. Review the migration and try again."));
        return;
      }
      const result = await commitMigration(batchId);
      if (!result.ok) {
        setMessage(userFacingError(result.error, "The migration could not be committed. Review the migration and try again."));
        return;
      }
      setCommitted(true);
      setMessage(
        `Migration committed: ${result.committedRows} records added and ${result.evidenceRows} rows kept for reference. ${hasOpening ? "Opening stock is visible with palletization pending; build its pallets before pallet-based operations." : "No opening stock was included."} Historical movements did not change current stock.`,
      );
    });
  }
  function downloadExceptionReport(rows: MigrationReviewSourceRow[]) {
    const exceptions = rows.filter((row) => row.status === "needs_review" || row.status === "excluded");
    const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [
      ["Worksheet", "Source row", "Status", "Issues", "Source values", "WIMS values"].map(quote).join(","),
      ...exceptions.map((row) => [row.sheetName, row.sourceRowNumber, row.status, Array.isArray(row.validationErrors) ? row.validationErrors.join("; ") : "", JSON.stringify(row.raw), JSON.stringify(row.normalized)].map(quote).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `migration-exceptions-${batchId?.slice(0, 8) ?? "draft"}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  const stepLabels = ["Upload File", discovery && /\.csv$/i.test(discovery.sourceFileName) ? "File Settings" : "Select Worksheet", "Column Mapping", "Preview & Validation", "Confirm Import"];
  const summaries = review?.scopes ?? [];
  const hasOpening = summaries.some((scope) => scope.openingCount > 0);
  const confirmedQuantityTotal = (review?.rows ?? []).filter((row) => row.status === "ready").reduce((total, row) => {
    const normalized = row.normalized && typeof row.normalized === "object" ? row.normalized as Record<string, unknown> : {};
    const quantity = Number(normalized.quantity ?? 0);
    return total + (Number.isFinite(quantity) ? quantity : 0);
  }, 0);
  const selectedSheets = discovery?.sheets.filter((sheet) => scopes[sheet.name]?.selected) ?? [];
  useEffect(() => {
    if (step !== 1 || !discovery || !selectedSheets.length) return;
    setTemplateSuggestions({});
    let active = true;
    void Promise.all(selectedSheets.map(async (sheet) => {
      const draft = scopes[sheet.name];
      const response = await findMigrationMappingTemplate({
        importType: importType as Exclude<MigrationImportType, "mixed">,
        organizationPartyId: importType === "organizations" ? null : draft?.organizationPartyId || null,
        flowType: importType === "organizations" ? null : (draft?.flowType as MigrationInventoryModel | "") || null,
        sheetName: sheet.name,
        headerStructure: sheet.headers,
      });
      return [sheet.name, response.ok ? response.template : null] as const;
    })).then((results) => {
      if (!active) return;
      setTemplateSuggestions(Object.fromEntries(results.filter((entry): entry is readonly [string, { fileName: string; mappings: MigrationSheetScopeInput["columnMappings"] }] => Boolean(entry[1]))));
    });
    return () => { active = false; };
  }, [discovery, importType, scopes, step]);
  const scopeSetupComplete = selectedSheets.length > 0 && selectedSheets.every((sheet) => {
    const draft = scopes[sheet.name];
    return Boolean(draft?.profileRole) &&
      (importType === "organizations" || Boolean(draft?.organizationPartyId && draft?.flowType)) &&
      Number(draft?.dataStartRow) > sheet.headerRowNumber && (!draft?.dataEndRow || Number(draft.dataEndRow) >= Number(draft.dataStartRow)) &&
      (!draft || !["opening_snapshot", "incoming_history", "outgoing_history"].includes(draft.profileRole) ||
        Boolean(draft.cutoffDate && (draft.boundaryMode !== "interval" || (draft.endDate && draft.endDate >= draft.cutoffDate))));
  });
  const currentStep = !discovery ? 0 : batchId ? (importPanel === "confirm" ? 4 : 3) : step === 0 ? 1 : 2;
  const candidateSheets = (stage: number) => {
    if (!discovery) return [];
    if (stage === 1) return discovery.sheets.filter((sheet) => scopes[sheet.name]?.selected);
    const fieldsByStage = [
      new Set(["party_code", "party_name", "party_role", "owner_party", "counterparty"]),
      new Set(["item_code", "customer_item_code", "supplier_item_code", "dsgc_item_number", "item_name", "category", "spq", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm"]),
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
  const itemIdentityFields = ["item_code", "customer_item_code", "supplier_item_code", "dsgc_item_number", "item_name", "category"];
  const stageFields: string[][] = importType === "organizations" ? [[], ["party_name", "party_code", "party_role"]]
    : importType === "items" ? [[], [...itemIdentityFields, "spq", "uom", "volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter"]]
    : importType === "incoming" || importType === "outgoing" ? [[], [...itemIdentityFields, "quantity", "lot_number", "movement_date", "location", "owner_party", "counterparty", "reference", "commercial_invoice_no", "ar_reference_no"]]
    : importType === "opening_inventory" ? [[], [...itemIdentityFields, "quantity", "lot_number", "movement_date", "location", "owner_party"]]
    : [[], ["party_name", "party_code", "party_role", ...itemIdentityFields, "spq", "volume_cbm", "quantity", "lot_number", "movement_date", "location", "owner_party", "counterparty", "price", "reference"]];
  const fieldCandidates = (field: string) => (discovery?.sheets.filter((sheet) => scopes[sheet.name]?.selected) ?? []).flatMap((sheet) => sheet.mappingSuggestions.flatMap((suggestion) => {
    const model = scopes[sheet.name]?.flowType;
    const modelAwareField = model ? modelAwareMappingField(suggestion.sourceHeader, model) : null;
    const manuallyMappedField = columnOverrides[sheet.name]?.[suggestion.columnIndex];
    const hasManualMapping = Object.prototype.hasOwnProperty.call(columnOverrides[sheet.name] ?? {}, suggestion.columnIndex);
    const effectiveField = hasManualMapping ? manuallyMappedField : modelAwareField ?? suggestion.canonicalField;
    const modelResolved = Boolean(modelAwareField);
    const relevant = modelResolved ? effectiveField === field : effectiveField === field || showAllSourceColumns || headerCouldMatchField(suggestion.sourceHeader, field);
    if (!relevant) return [];
    return [{
      key: `${sheet.name}::${suggestion.columnIndex}`,
      sheet,
      suggestion: { ...suggestion, canonicalField: effectiveField },
      detected: effectiveField === field && (hasManualMapping || suggestion.confidence === "high" || modelResolved),
    }];
  }));
  const requiredForImportType = (field: string) => {
    if (importType === "organizations") return ["party_name", "party_code", "party_role"].includes(field);
    if (importType === "items") {
      return ["item_code", "item_name", "volume_cbm"].includes(field);
    }
    if (field === "item_code" || field === "quantity" || ["lot_number", "location"].includes(field)) return true;
    return ["incoming", "outgoing", "opening_inventory"].includes(importType) && field === "movement_date";
  };
  const missingRequiredMappings = (stageFields[1] ?? []).filter((field) => {
    if (!requiredForImportType(field)) return false;
    return !fieldSources[`1:${field}`] && !fieldCandidates(field).some((candidate) => candidate.detected);
  });

  function applyFieldSource(field: string, sourceKey: string) {
    if (!discovery) return;
    setFieldSources((current) => ({ ...current, [`${step}:${field}`]: sourceKey }));
    const [sheetName, columnText] = sourceKey.split("::");
    const columnIndex = Number(columnText);
    if (!sheetName || !Number.isInteger(columnIndex)) return;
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
        <ol className="grid grid-cols-5 gap-1 sm:gap-2" aria-label={`Step ${currentStep + 1} of 5: ${stepLabels[currentStep]}`}>
          {stepLabels.map((label, i) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => { if (!batchId && i === 0) { setDiscovery(null); setStep(0); } else if (!batchId && i === 1) setStep(0); else if (!batchId && i === 2) setStep(1); }}
                aria-label={`Step ${i + 1}: ${label}${i < currentStep ? ", completed" : i === currentStep ? ", current" : ", upcoming"}`}
                aria-current={currentStep === i ? "step" : undefined}
                disabled={(Boolean(batchId) && i < currentStep) || (!batchId && i > currentStep) || (!batchId && i > 2)}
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
          <Link href="/migration" className="font-semibold text-brand-blue underline underline-offset-2">Data Migration</Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page">
            {batchId ? `Batch ${batchId.slice(0, 8)}` : `Import ${importTypeTitle}`}
          </li>
        </ol>
      </nav>
      {message && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-outline-variant p-3 font-body text-body-sm text-on-surface"
        >
          <p>{message}</p>
          {passwordExpired && <Link href="/profile" className="mt-2 inline-flex min-h-10 items-center font-label font-semibold text-brand-blue underline">Open Profile to change your password</Link>}
        </div>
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
          <div className="space-y-2">
            <label className="block font-label text-label font-semibold text-on-surface">File</label>
            <FileImportDialog
              triggerLabel={file ? "Choose a different file" : "Choose workbook"}
              title="Upload migration workbook"
              description="Choose or drop an Excel workbook or CSV file. WIMS will check the workbook sheets before migration review."
              accept=".xlsx,.xls,.csv"
              fileTypes="Excel (.xlsx, .xls) · CSV"
              onFile={acceptWorkbook}
              triggerClassName="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-blue px-4 font-label text-label font-semibold text-white hover:bg-brand-blue/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue"
            />
            {file && <p className="break-all font-body text-body-sm text-text-grey" aria-live="polite">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB · Ready to read</p>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Link href="/migration" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
              <ArrowLeft size={18} aria-hidden="true" /> Back to Data Migration
            </Link>
            <button
              type="button"
              onClick={discover}
              disabled={!file || pending}
              className="min-h-12 rounded-xl bg-brand-blue px-5 font-label text-body-md font-semibold text-white hover:bg-brand-blue/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-50"
            >
              {pending ? "Finding sheets…" : "Detect sheets"}
            </button>
          </div>
        </section>
      )}
      {discovery && step < 4 && (
        <section className="space-y-3 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-5">
          <header className="flex flex-wrap items-end justify-between gap-2">
            <div><h2 className="font-heading text-title-md font-semibold">{stepLabels[step + 1]}</h2><p className="mt-1 font-body text-body-sm text-text-grey">{discovery.sourceFileName} · {discovery.sheets.length} sheets checked</p></div>
            <span className="font-body text-body-sm text-text-grey">{step + 2} of 5</span>
          </header>
          {step === 0 ? (
            <div className="space-y-3">
              <p className="font-body text-body-sm text-text-grey">Import type: <strong>{importTypeTitle}</strong>. Select only the worksheet you want to import. Workbook contents cannot choose an organization or inventory model for you.</p>
              <p className="font-body text-xs text-text-grey">Opening stock uses a cutoff date. Receiving and outgoing history use a from and through date.</p>
              <div className="space-y-3">
                {discovery.sheets.map((sheet) => {
                  const draft = scopes[sheet.name];
                  if (!draft) return null;
                  return (
                    <section key={sheet.name} className="rounded-lg border border-outline-variant p-3 sm:p-4">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                        {discovery.sourceFileName.toLowerCase().endsWith(".csv") ? <span className="font-label text-label font-semibold">CSV worksheet · {sheet.name}</span> : <label className="flex items-center gap-2 font-label text-label font-semibold"><input type="checkbox" checked={draft.selected} onChange={(event) => updateScope(sheet.name, { selected: event.target.checked })} className="h-4 w-4 accent-brand-blue" />{sheet.name}</label>}
                        <span className="font-body text-body-sm text-text-grey">{sheet.rowCount.toLocaleString()} rows · {sheet.headers.length} columns · header row {sheet.headerRowNumber || "not detected"}</span>
                      </div>
                      <p className="mb-3 font-body text-body-sm text-text-grey">{sheet.detectionNote}</p>
                      {draft.selected && sheet.sampleRows.length > 0 && <div className="mb-3 overflow-x-auto rounded-lg border border-outline-variant"><table className="w-full min-w-[480px] text-left"><thead className="bg-surface-grey/50"><tr>{sheet.headers.slice(0, 6).map((header, index) => <th key={`${index}-${header}`} className="px-2 py-2 font-label text-label font-semibold">{header}</th>)}</tr></thead><tbody><tr>{sheet.headers.slice(0, 6).map((header, index) => <td key={`${index}-${header}`} className="max-w-48 truncate px-2 py-2 font-body text-body-sm" title={sheet.sampleRows[0]?.[header]}>{sheet.sampleRows[0]?.[header] || "—"}</td>)}</tr></tbody></table></div>}
                      {draft.selected && <label className="mb-3 block max-w-lg font-label text-label font-semibold">Header row
                        <select value={sheet.headerRowNumber} disabled={pending} onChange={(event) => updateHeaderRow(sheet.name, Number(event.target.value))} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal">
                          {sheet.headerCandidates.map((candidate) => <option key={candidate.rowNumber} value={candidate.rowNumber}>Row {candidate.rowNumber}: {candidate.values.filter(Boolean).join(" · ").slice(0, 100) || "Blank row"}</option>)}
                        </select>
                      </label>}
                      {draft.selected && <div className="mb-3 grid max-w-lg gap-3 sm:grid-cols-2">
                        <label className="block font-label text-label font-semibold">First data row<input type="number" min={sheet.headerRowNumber + 1} value={draft.dataStartRow} onChange={(event) => updateScope(sheet.name, { dataStartRow: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal" /></label>
                        <label className="block font-label text-label font-semibold">Last data row · optional<input type="number" min={draft.dataStartRow} value={draft.dataEndRow} onChange={(event) => updateScope(sheet.name, { dataEndRow: event.target.value })} placeholder="End of worksheet" className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal" /></label>
                      </div>}
                      <div className={`grid gap-3 ${importType === "organizations" ? "sm:grid-cols-1" : "sm:grid-cols-3"}`}>
                        {importType !== "organizations" && <label className="block font-label text-label font-semibold">Organization
                          <select value={draft.organizationPartyId} onChange={(event) => updateScope(sheet.name, { organizationPartyId: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal">
                            <option value="">Choose organization</option>
                            {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
                          </select>
                        </label>}
                        {importType !== "organizations" && <label className="block font-label text-label font-semibold">Inventory model
                          <select value={draft.flowType} onChange={(event) => updateScope(sheet.name, { flowType: event.target.value as MigrationInventoryModel | "" })} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal">
                            <option value="">Choose model</option>
                            {models.map((model) => <option key={model.value} value={model.value}>{model.label}</option>)}
                          </select>
                        </label>}
                        <div className="font-label text-label font-semibold">Import treatment<p className="mt-1 min-h-11 rounded-lg border border-outline-variant bg-surface-grey/40 px-3 py-2 font-body font-normal">{purposeLabels[importTypeRole]}</p></div>
                      </div>
                      {draft.profileRole && ["opening_snapshot", "incoming_history", "outgoing_history"].includes(draft.profileRole) && <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_1fr]">
                        <label className="block font-label text-label font-semibold">Date boundary
                          <select value={draft.boundaryMode} onChange={(event) => updateScope(sheet.name, { boundaryMode: event.target.value as "snapshot" | "interval", cutoffDate: "", endDate: "" })} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal">
                            <option value="snapshot">Opening snapshot at cutoff</option>
                            <option value="interval">Movement interval</option>
                          </select>
                        </label>
                        <label className="block font-label text-label font-semibold">{draft.boundaryMode === "interval" ? "From date" : "Cutoff date"}<input type="date" value={draft.cutoffDate} onChange={(event) => updateScope(sheet.name, { cutoffDate: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal" /></label>
                        {draft.boundaryMode === "interval" && <label className="block font-label text-label font-semibold">Through date<input type="date" value={draft.endDate} onChange={(event) => updateScope(sheet.name, { endDate: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal" /></label>}
                      </div>}
                    </section>
                  );
                })}
              </div>
            </div>
          ) : (
          <>
          {step > 0 && <details className="rounded-lg border border-outline-variant">
            <summary className="cursor-pointer px-3 py-2 font-label text-label font-semibold">Sheets in this migration <span className="font-body font-normal text-text-grey">· {discovery.sheets.length}</span></summary>
            <ul className="divide-y divide-outline-variant border-t border-outline-variant">
              {discovery.sheets.map((sheet) => {
                const scope = scopes[sheet.name];
                return <li key={sheet.name} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2">
                  <span className="font-label text-label font-semibold">{sheet.name}</span>
                  <span className="font-body text-xs text-text-grey">{scope?.profileRole ? purposeLabels[scope.profileRole] : "Treatment not set"} · {scope?.flowType?.toUpperCase() || "Model not set"} · {sheet.rowCount} rows</span>
                </li>;
              })}
            </ul>
          </details>}
          {step === 1 && <div className="space-y-3">
            {Object.entries(templateSuggestions).map(([sheetName, template]) => <section key={sheetName} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-grey/40 p-3"><div><h3 className="font-label text-label font-semibold">Saved mapping matches {sheetName}</h3><p className="font-body text-body-sm text-text-grey">Reviewed from {template.fileName}. Exact worksheet headers match; review every applied field.</p></div><button type="button" onClick={() => { setColumnOverrides((current) => ({ ...current, [sheetName]: Object.fromEntries(template.mappings.flatMap((mapping) => mapping.sourceColumnIndex === undefined ? [] : [[mapping.sourceColumnIndex, mapping.canonicalField]])) })); setFieldSources((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith("1:")))); }} className="min-h-10 rounded-lg border border-outline bg-white px-3 font-label text-label font-semibold">Apply template</button></section>)}
            <label className="flex min-h-10 items-center gap-2 rounded-lg border border-outline-variant p-3 font-body text-body-sm"><input type="checkbox" checked={saveMappingTemplate} onChange={(event) => setSaveMappingTemplate(event.target.checked)} className="h-4 w-4 accent-brand-blue" />Save this reviewed mapping for matching organization, type, worksheet, and headers (one worksheet at a time)</label>
            <div className={`rounded-lg border p-3 font-body text-body-sm ${missingRequiredMappings.length ? "border-warning/50 bg-warning/5" : "border-status-available/40 bg-status-available/5"}`}>
              <p className="font-label font-semibold">{missingRequiredMappings.length} required field{missingRequiredMappings.length === 1 ? "" : "s"} unmapped</p>
              {missingRequiredMappings.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{missingRequiredMappings.map((field) => <button key={field} type="button" onClick={() => { const target = document.getElementById(`migration-field-${field}`); target?.scrollIntoView({ behavior: "smooth", block: "center" }); target?.focus(); }} className="min-h-9 rounded-full border border-warning/40 bg-white px-3 font-semibold text-warning">{fieldLabels[field] ?? field}</button>)}</div>}
            </div>
            <div className="divide-y divide-outline-variant rounded-lg border border-outline-variant">
            {(stageFields[step] ?? []).map((field) => {
              const candidates = fieldCandidates(field);
              const required = requiredForImportType(field);
              if (candidates.length === 0 && !required) return null;
              const explicitSource = candidates.find((candidate) => candidate.key === fieldSources[`${step}:${field}`]);
              const highConfidenceCandidates = candidates.filter((candidate) => candidate.detected && candidate.suggestion.confidence === "high");
              const detectedSource = explicitSource ?? (highConfidenceCandidates.length === 1 ? highConfidenceCandidates[0] : undefined);
              const selectedKey = detectedSource?.key ?? "";
              const selected = detectedSource ?? candidates[0];
              const missing = required && !detectedSource;
              const samples = selected?.sheet.distinctSampleValues?.[selected.suggestion.columnIndex] ?? selected?.sheet.sampleRows.map((row) => row[selected.suggestion.sourceHeader] ?? "").filter(Boolean) ?? [];
              return <div id={`migration-field-${field}`} key={field} className={`grid gap-2 p-3 sm:grid-cols-[minmax(130px,0.8fr)_minmax(0,1.5fr)_minmax(180px,1fr)] sm:items-center ${missing ? "bg-warning/5" : ""}`}>
                <div><p className="font-label text-label font-semibold text-on-surface">{fieldLabels[field] ?? field}{required ? " *" : ""}</p><p className={`font-body text-xs ${missing ? "text-warning" : "text-status-available"}`}>{missing ? "Needs a source" : detectedSource?.detected ? "Detected automatically" : detectedSource ? "Selected for review" : "Optional · not detected"}</p></div>
                {selected ? <div className="min-w-0"><p className="truncate font-body text-body-sm">{selected.sheet.name} → {selected.suggestion.sourceHeader}</p><p className="truncate font-body text-xs text-text-grey">{samples.slice(0, 5).join(" · ") || "No sample values"}</p></div> : <p className="font-body text-body-sm text-warning">No likely source found</p>}
                <label className="block"><span className="sr-only">Source for {fieldLabels[field] ?? field}</span><select value={selectedKey} onChange={(event) => applyFieldSource(field, event.target.value)} className="min-h-10 w-full rounded-lg border border-outline bg-white px-2 font-body text-body-sm"><option value="">Select a source column</option>{candidates.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.sheet.name} · {candidate.suggestion.sourceHeader}{candidate.detected ? " · detected" : ""}</option>)}</select></label>
              </div>;
            })}
            </div>
          </div>}
          {step === 2 && discovery.sheets.some((sheet) => scopes[sheet.name]?.profileRole === "opening_snapshot" && /inventory/i.test(sheet.name)) && discovery.sheets.some((sheet) => ["incoming_history", "outgoing_history"].includes(scopes[sheet.name]?.profileRole ?? "") && /^(in|out)$/i.test(sheet.name.trim())) && <p role="note" className="rounded-lg border border-warning/40 bg-warning/5 p-3 font-body text-body-sm">Inventory may be a total of the IN/OUT sheets. The import checks date ranges and overlap before stock is committed.</p>}
                    {step === 1 && <p className="rounded-lg border border-outline-variant bg-surface-grey/40 p-3 font-body text-body-sm text-text-grey">Map the WIMS primary item code explicitly. Customer Item Code, Supplier Item Code, and the optional DSGC item number are separate references; none is inferred from another.</p>}
          {step === 1 && <section className="rounded-lg border border-outline-variant p-3"><h3 className="font-label text-label font-semibold">Unclear columns</h3><p className="mt-1 font-body text-body-sm text-text-grey">Review the suggested source columns. Required fields that need attention are highlighted; optional columns may remain unmapped.</p><label className="mt-2 flex min-h-10 items-center gap-2 font-body text-body-sm"><input type="checkbox" checked={showAllSourceColumns} onChange={(event) => setShowAllSourceColumns(event.target.checked)} className="h-4 w-4 accent-brand-blue" />Show all source columns in field selectors</label><div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" onClick={requestAiMappings} disabled={pending || aiMappingLoading} className="min-h-10 rounded-lg border border-outline px-3 font-label text-label font-semibold">{aiMappingLoading ? "Checking headers…" : "Suggest unclear columns"}</button>{aiMappingMessage && <span role="status" className="font-body text-body-sm text-text-grey">{aiMappingMessage}</span>}</div></section>}
          </>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {step === 0 ? (
              <Link href="/migration" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
                <ArrowLeft size={18} aria-hidden="true" /> Back to Data Migration
              </Link>
            ) : (
              <button type="button" onClick={() => moveToWizardStep(0, "replace")} disabled={pending || Boolean(batchId)} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-outline-variant/50 bg-surface-white px-4 font-label text-body-md font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-50">
                <ArrowLeft size={18} aria-hidden="true" /> Back
              </button>
            )}
            <button type="button" onClick={() => { if (step === 0) { setMessage(""); moveToWizardStep(1, "push"); } else { mapSheet(); } }} disabled={pending || (step === 0 && !scopeSetupComplete) || (step === 1 && !activeScopes.length)} className="min-h-12 rounded-xl bg-brand-blue px-5 font-label text-body-md font-semibold text-white hover:bg-brand-blue/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-50">{pending ? "Checking workbook…" : step === 1 ? "Preview & validate" : "Continue"}</button>
          </div>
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
            const invalidCount = rows.filter((row) => Array.isArray(row.validationErrors) && row.validationErrors.some((item) => /quantity must be|movement date must be|internal item code exceeds/i.test(String(item)))).length;
            const errorCount = review?.exceptions?.filter((issue) => issue.severity === "blocking").length ?? 0;
            const referenceCount = rows.filter((row) => row.status === "evidence_only" || row.status === "excluded").length;
            const unresolvedCount = rows.filter((row) => row.status === "needs_review").length;
            const visibleRows = rows.filter((row) => reviewFilter === "all" || (reviewFilter === "ready" ? row.status === "ready" : reviewFilter === "duplicates" ? Array.isArray(row.validationErrors) && row.validationErrors.some((issue) => String(issue).includes("duplicate_source_record")) : row.status === "needs_review"));
            const pageCount = Math.max(1, Math.ceil(visibleRows.length / 10));
            const pageRows = visibleRows.slice((reviewPage - 1) * 10, reviewPage * 10);
            return (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" aria-label="Import validation summary">
                  {[["Total rows", rows.length], ["Valid records", readyCount], ["Requires review", unresolvedCount], ["Duplicates", duplicateCount], ["Invalid records", invalidCount]].map(([label, count]) => (
                    <div key={String(label)} className="rounded-lg border border-outline-variant p-3">
                      <p className="font-body text-body-sm text-text-grey">{label}</p>
                      <p className="mt-1 font-heading text-title-sm font-semibold text-on-surface">{count}</p>
                    </div>
                  ))}
                </div>
                {(missingCount + unmatchedCount + invalidLocationCount + errorCount + referenceCount > 0) && <p className="font-body text-xs text-text-grey">Review details: {missingCount} missing required values, {unmatchedCount} unmatched materials, {invalidLocationCount} unmatched locations, {errorCount} blocking issues, and {referenceCount} rows kept out or for reference.</p>}
                {review?.exceptions?.filter((issue) => issue.severity === "blocking").map((issue, index) => <p key={`${issue.code}-${index}`} role="alert" className="rounded-lg border border-error/30 bg-error/5 p-3 font-body text-body-sm text-error">{issue.message}</p>)}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2" aria-label="Filter preview rows">{(["all", "ready", "duplicates", "needs_review"] as const).map((filter) => <button key={filter} type="button" aria-pressed={reviewFilter === filter} onClick={() => { setReviewFilter(filter); setReviewPage(1); }} className={`min-h-10 rounded-lg border px-3 font-label text-label font-semibold ${reviewFilter === filter ? "border-brand-blue bg-brand-blue text-white" : "border-outline"}`}>{filter === "needs_review" ? "Needs review" : filter === "all" ? "All" : filter === "ready" ? "Valid" : "Duplicates"}</button>)}</div>
                  <button type="button" onClick={() => downloadExceptionReport(rows)} disabled={!rows.some((row) => row.status === "needs_review" || row.status === "excluded")} className="min-h-10 rounded-lg border border-outline px-3 font-label text-label font-semibold disabled:opacity-50">Download exception report</button>
                </div>
                <div className="space-y-2">
                  {pageRows.map((row) => {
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
                            {errors.length > 0 && <ul className="list-inside list-disc font-body text-body-sm text-text-grey">{errors.map((error) => <li key={error}>{error === "duplicate_source_record" ? "Possible duplicate record" : error === "receiving_date_after_cutoff" ? "Original receiving date is after the opening inventory cut-off. Enter the verified date or leave this row out." : error.includes("unmatched_material") ? "No exact WIMS material match. Correct the internal item code or leave this row out." : error.includes("invalid_location") ? "No exact warehouse location match. Correct the location or leave this row out." : fieldLabels[error] ? `Add ${fieldLabels[error].toLowerCase()}` : error}</li>)}</ul>}
                            {errors.includes("unmatched_material") && <button type="button" onClick={() => setEnrollmentDraft({ sourceRowId: row.sourceRowId, code: String(normalized.item_code ?? ""), name: String(normalized.item_name ?? ""), category: String(normalized.category ?? ""), uom: ["roll", "meter"].includes(String(normalized.uom)) ? String(normalized.uom) as "roll" | "meter" : "piece", spq: String(normalized.spq ?? 1), volumeCbm: String(normalized.volume_cbm ?? ""), customerItemCode: String(normalized.customer_item_code ?? ""), supplierItemCode: String(normalized.supplier_item_code ?? ""), dsgcItemNumber: String(normalized.dsgc_item_number ?? ""), spqMeter: String(normalized.spq_meter ?? "") })} className="min-h-10 rounded-lg bg-brand-blue px-3 font-label text-label font-semibold text-white">Enroll material here</button>}
                            {errors.includes("invalid_location") && <button type="button" onClick={() => setLocationEnrollmentDraft({ sourceRowId: row.sourceRowId, zone: String(normalized.zone ?? "storage"), rack: String(normalized.rack ?? ""), level: String(normalized.level ?? ""), position: String(normalized.position ?? ""), locationType: "storage", maxCbmCapacity: String(normalized.max_cbm_capacity ?? "") })} className="min-h-10 rounded-lg bg-brand-blue px-3 font-label text-label font-semibold text-white">Enroll location here</button>}
                          </div>
                        )}
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <details className="rounded-lg bg-surface-grey p-3"><summary className="cursor-pointer font-label text-label font-semibold">Source row</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(row.raw, null, 2)}</pre></details>
                          <details className="rounded-lg bg-surface-grey p-3"><summary className="cursor-pointer font-label text-label font-semibold">Values for WIMS</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(normalized, null, 2)}</pre></details>
                        </div>
                        {enrollmentDraft?.sourceRowId === row.sourceRowId && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) setEnrollmentDraft(null); }}><form role="dialog" aria-modal="true" aria-labelledby="migration-enroll-title" onSubmit={submitMaterialEnrollment} className="max-h-[90vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-xl border border-outline-variant bg-white p-4 shadow-elevation-3 sm:p-6"><div className="flex items-start justify-between gap-3"><div><h3 id="migration-enroll-title" className="font-heading text-title-md font-semibold">Enroll material</h3><p className="mt-1 font-body text-body-sm text-text-grey">Review the source details and enter verified packaging values. Existing items are never overwritten.</p></div><button type="button" onClick={() => setEnrollmentDraft(null)} disabled={pending} aria-label="Close enrollment dialog" className="min-h-10 min-w-10 rounded-lg border border-outline font-semibold">×</button></div><div className="grid gap-3 sm:grid-cols-2"><label className="font-label text-label font-semibold">Internal item code *<input name="code" required defaultValue={enrollmentDraft.code} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Description *<input name="name" required defaultValue={enrollmentDraft.name} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Category<input name="category" defaultValue={enrollmentDraft.category} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /><span className="mt-1 block font-body text-xs font-normal text-text-grey">A new category is enrolled for this inventory model with the material.</span></label><label className="font-label text-label font-semibold">Unit of measure *<select name="uom" defaultValue={enrollmentDraft.uom} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal"><option value="piece">Piece</option><option value="roll">Roll</option><option value="meter">Meter</option></select></label><label className="font-label text-label font-semibold">SPQ (units per box) *<input name="spq" type="number" min="1" step="1" required defaultValue={enrollmentDraft.spq} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Volume per box (CBM) *<input name="volumeCbm" type="number" min="0.0001" step="0.0001" required defaultValue={enrollmentDraft.volumeCbm} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Customer item code<input name="customerItemCode" defaultValue={enrollmentDraft.customerItemCode} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Supplier item code<input name="supplierItemCode" defaultValue={enrollmentDraft.supplierItemCode} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">DSGC item number<input name="dsgcItemNumber" defaultValue={enrollmentDraft.dsgcItemNumber} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label>{enrollmentDraft.uom === "roll" && <label className="font-label text-label font-semibold">Meters per roll *<input name="spqMeter" type="number" min="0.01" step="0.01" required defaultValue={enrollmentDraft.spqMeter} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label>}</div><div className="flex justify-end gap-2"><button type="button" onClick={() => setEnrollmentDraft(null)} disabled={pending} className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold">Cancel</button><button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-brand-blue px-4 font-label text-label font-semibold text-white disabled:opacity-50">{pending ? "Enrolling…" : "Enroll and link material"}</button></div></form></div>}
                        {locationEnrollmentDraft?.sourceRowId === row.sourceRowId && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) setLocationEnrollmentDraft(null); }}><form role="dialog" aria-modal="true" aria-labelledby="migration-location-title" onSubmit={submitLocationEnrollment} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-xl border border-outline-variant bg-white p-4 shadow-elevation-3 sm:p-6"><div className="flex items-start justify-between gap-3"><div><h3 id="migration-location-title" className="font-heading text-title-md font-semibold">Enroll warehouse location</h3><p className="mt-1 font-body text-body-sm text-text-grey">Enter the verified rack position. WIMS will create its canonical location label before linking this row.</p></div><button type="button" onClick={() => setLocationEnrollmentDraft(null)} disabled={pending} aria-label="Close location dialog" className="min-h-10 min-w-10 rounded-lg border border-outline font-semibold">×</button></div><div className="grid gap-3 sm:grid-cols-2"><label className="font-label text-label font-semibold">Zone *<select name="zone" required defaultValue={locationEnrollmentDraft.zone} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal"><option value="storage">Storage</option><option value="rcv">Receiving</option><option value="hold">Hold</option></select></label><label className="font-label text-label font-semibold">Location type *<select name="locationType" required defaultValue={locationEnrollmentDraft.locationType} className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-white px-3 font-body font-normal"><option value="storage">Storage</option><option value="receiving_bay">Receiving bay</option><option value="inspection">Inspection</option><option value="picking">Picking</option><option value="dispatch">Dispatch</option></select></label><label className="font-label text-label font-semibold">Rack *<input name="rack" required defaultValue={locationEnrollmentDraft.rack} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Level *<input name="level" required defaultValue={locationEnrollmentDraft.level} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Position *<input name="position" required defaultValue={locationEnrollmentDraft.position} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label><label className="font-label text-label font-semibold">Maximum capacity (CBM)<input name="maxCbmCapacity" type="number" min="0.0001" step="0.0001" defaultValue={locationEnrollmentDraft.maxCbmCapacity} className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3 font-body font-normal" /></label></div><div className="flex justify-end gap-2"><button type="button" onClick={() => setLocationEnrollmentDraft(null)} disabled={pending} className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold">Cancel</button><button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-brand-blue px-4 font-label text-label font-semibold text-white disabled:opacity-50">{pending ? "Enrolling…" : "Enroll and link location"}</button></div></form></div>}
                      </details>
                    );
                  })}
                  {pageRows.length === 0 && <p className="rounded-lg border border-outline-variant p-4 font-body text-body-sm text-text-grey">No rows match this filter.</p>}
                </div>
                <div className="flex items-center justify-between font-body text-body-sm"><span>{visibleRows.length.toLocaleString()} rows · page {reviewPage} of {pageCount}</span><div className="flex gap-2"><button type="button" onClick={() => setReviewPage((page) => Math.max(1, page - 1))} disabled={reviewPage <= 1} className="min-h-10 rounded-lg border border-outline px-3 font-semibold disabled:opacity-50">Previous</button><button type="button" onClick={() => setReviewPage((page) => Math.min(pageCount, page + 1))} disabled={reviewPage >= pageCount} className="min-h-10 rounded-lg border border-outline px-3 font-semibold disabled:opacity-50">Next</button></div></div>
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
          mode="counts"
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
            {importType !== "organizations" && <p>Total ready quantity in source units: {confirmedQuantityTotal.toLocaleString()}</p>}
          </div>
          <div className="space-y-2">
            {discovery?.sheets.map((sheet) => {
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
                    {sheet.name} · {draft?.profileRole ? purposeLabels[draft.profileRole] : "Treatment not set"}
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
                  {scope && <p className="font-body text-body-sm">Source rows: header {scope.headerRowNumber ?? "auto"} · {scope.dataStartRowNumber ?? "all data"}{scope.dataEndRowNumber ? ` through ${scope.dataEndRowNumber}` : " to worksheet end"}</p>}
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
              Historical incoming and outgoing records stay out of active work queues. Opening stock is committed with its confirmed location. Pallet building is available after migration.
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
          {committed && hasOpening && batchId && (
            <p role="status" className="rounded-lg border border-outline-variant bg-surface-grey/40 p-3 font-body text-body-sm text-text-grey">
              Opening stock is in inventory with palletization pending. Build and print pallets now or return later.{" "}
              <Link href={`/migration/pallet-builder?batch=${encodeURIComponent(batchId)}`} className="font-semibold text-brand-blue underline underline-offset-2">Open Pallet Builder</Link>
            </p>
          )}
          {committed && <Link href="/migration" className="inline-flex min-h-11 items-center rounded-lg border border-outline px-4 font-label text-label font-semibold text-brand-blue">Return to Migration History</Link>}
        </section>
      )}
    </div>
  );
}
