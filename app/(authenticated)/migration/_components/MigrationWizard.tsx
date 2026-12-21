"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type DragEvent } from "react";
import {
  approveMigration,
  commitMigration,
  discoverMigrationWorkbook,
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
  { value: "master_data", label: "Master data" },
  { value: "opening_snapshot", label: "Opening snapshot" },
  { value: "incoming_history", label: "Incoming history" },
  { value: "outgoing_history", label: "Outgoing history" },
  { value: "reconciliation_evidence", label: "Reconciliation evidence" },
  { value: "archive_only", label: "Archive only" },
];
const models: Array<{ value: MigrationInventoryModel; label: string }> = [
  { value: "vmi", label: "VMI" },
  { value: "trading", label: "Trading" },
  { value: "supplies", label: "Supplies" },
];
type Organization = { id: string; name: string };
type ScopeDraft = {
  organizationPartyId: string;
  flowType: MigrationInventoryModel;
  profileRole: MigrationSheetRole;
  boundaryMode: "snapshot" | "interval";
  cutoffDate: string;
  endDate: string;
};
type MigrationReviewIssue = {
  severity: string;
  code: string;
  message: string;
  sheet?: string;
  row?: number;
};
type MigrationReviewSourceRow = {
  sheetName: string;
  sourceRowNumber: number;
  raw: unknown;
  normalized: unknown;
  status: string;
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
  const [profileKey, setProfileKey] = useState("");
  const [scopes, setScopes] = useState<Record<string, ScopeDraft>>({});
  const [aiMappingSuggestions, setAiMappingSuggestions] = useState<MigrationColumnMappingSuggestion[]>([]);
  const [aiMappingMessage, setAiMappingMessage] = useState("");
  const [aiMappingLoading, setAiMappingLoading] = useState(false);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [review, setReview] = useState<MigrationReviewData | null>(null);
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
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
  const activeScopes = useMemo(() => {
    if (!discovery) return [];
    const grouped = new Map<string, { draft: ScopeDraft; sheets: string[] }>();
    for (const sheet of discovery.sheets) {
      const draft = scopes[sheet.name];
      if (!draft) continue;
      const inferred = [
        ...sheet.mappingSuggestions.map(({ columnIndex, canonicalField }) => [columnIndex, canonicalField]),
        ...aiMappingSuggestions.filter((suggestion) => suggestion.sheetName === sheet.name && suggestion.decisionStatus === "accepted").map(({ sourceColumnIndex, canonicalField }) => [sourceColumnIndex, canonicalField]),
      ];
      const key = `${draft.organizationPartyId}:${draft.flowType}:${draft.profileRole}:${draft.boundaryMode}:${draft.cutoffDate}:${draft.endDate}:${JSON.stringify(inferred)}`;
      const found = grouped.get(key) ?? { draft, sheets: [] };
      found.sheets.push(sheet.name);
      grouped.set(key, found);
    }
    return [...grouped.values()];
  }, [aiMappingSuggestions, discovery, scopes]);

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
                organizationPartyId: "",
                flowType: "vmi",
                profileRole: sheet.detectedRole ?? "archive_only",
                boundaryMode: "snapshot",
                cutoffDate: "",
                endDate: "",
              },
            ]),
          ),
        );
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
        columnMappings: sheets.flatMap((name) =>
          [
            ...(discovery.sheets.find((sheet) => sheet.name === name)?.mappingSuggestions ?? [])
              .filter((suggestion) => suggestion.canonicalField !== null)
              .map((suggestion) => ({ sourceHeader: suggestion.sourceHeader, sourceColumnIndex: suggestion.columnIndex, canonicalField: suggestion.canonicalField!, required: ["item_code", "quantity", "movement_date"].includes(suggestion.canonicalField!) })),
            ...aiMappingSuggestions.filter((suggestion) => suggestion.sheetName === name && suggestion.decisionStatus === "accepted")
              .map((suggestion) => ({ sourceHeader: suggestion.sourceHeader, sourceColumnIndex: suggestion.sourceColumnIndex, canonicalField: suggestion.canonicalField, required: ["item_code", "quantity", "movement_date"].includes(suggestion.canonicalField) })),
          ],
        ),
      }),
    );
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
      setStep(1);
      setMessage("");
    });
  }
  async function reloadReview() {
    if (!batchId) return;
    const r = await getMigrationReview(batchId);
    if (r.ok) setReview(r);
    else setMessage(r.error);
  }
  function toConfirm() {
    if (!batchId) return;
    startTransition(async () => {
      await reloadReview();
      setStep(2);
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
        `Migration committed: ${result.committedRows} canonical records and ${result.evidenceRows} evidence-only rows. Opening stock is now available; imported historical movements did not change current stock.`,
      );
    });
  }
  const stepLabels = ["Setup", "Review", "Confirm"];
  const summaries = review?.scopes ?? [];
  const hasOpening = summaries.some((scope) => scope.openingCount > 0);
  const confirmationStep = hasOpening ? 3 : 2;

  return (
    <div className="space-y-5">
      <nav
        aria-label="Migration progress"
        className="rounded-xl border border-outline-variant/50 bg-surface-white p-4"
      >
        <ol
          className={`grid gap-2 ${hasOpening ? "grid-cols-4" : "grid-cols-3"}`}
        >
          {(hasOpening
            ? ["Setup", "Review", "Palletize", "Confirm"]
            : stepLabels
          ).map((label, i) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => {
                  if (i < step) setStep(i as 0 | 1 | 2 | 3);
                }}
                aria-current={step === i ? "step" : undefined}
                disabled={i > step}
                className={`min-h-11 w-full rounded-lg px-2 font-label text-label font-semibold ${step === i ? "bg-brand-blue text-white" : "text-text-grey disabled:opacity-50"}`}
              >
                {i + 1}. {label}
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
      {step === 0 && (
        <section
          className="space-y-5 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-6"
          aria-labelledby="migration-setup"
        >
          <div>
            <h2
              id="migration-setup"
              className="font-heading text-title-md font-semibold text-on-surface"
            >
              Setup
            </h2>
            <p className="mt-1 font-body text-body-sm text-text-grey">
              Choose a workbook, then confirm what each sheet contains and who
              it belongs to.
            </p>
          </div>
          <div>
            <label
              htmlFor="migration-file"
              className="block font-label text-label font-semibold text-on-surface"
            >
              Workbook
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
            {pending ? "Reading workbook…" : "Read workbook"}
          </button>
          {discovery && (
            <div className="space-y-4">
              <label
                htmlFor="migration-profile"
                className="block font-label text-label font-semibold"
              >
                Workbook profile
              </label>
              <select
                id="migration-profile"
                value={profileKey}
                onChange={(e) => setProfileKey(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-outline px-3"
              >
                {discovery.profiles.map((p) => (
                  <option key={p.key} value={p.key} disabled={!p.supported}>
                    {p.label} · {p.version}
                    {!p.supported ? " (not available in this flow)" : ""}
                  </option>
                ))}
              </select>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="font-heading text-title-sm font-semibold">
                  Review sheet mappings
                </h3>
                <button type="button" onClick={requestAiMappings} disabled={pending || aiMappingLoading || aiMappingSuggestions.length > 0} aria-busy={aiMappingLoading} className="min-h-11 rounded-lg border border-brand-blue px-3 font-label text-label font-semibold text-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:opacity-60">
                  {aiMappingLoading ? "Reviewing headers…" : aiMappingSuggestions.length ? "AI suggestions loaded" : "Suggest unclear mappings with AI"}
                </button>
              </div>
              <p className="text-sm text-text-grey">OpenRouter receives neutral sheet labels, column headers, detected roles, and non-sensitive shape summaries. Workbook rows and cell values are not sent. Review each suggestion; deterministic validation still controls staging.</p>
              {aiMappingMessage && <p role="status" aria-live="polite" className="rounded-lg bg-surface-grey p-3 text-sm text-text-grey">{aiMappingMessage}</p>}
              <p className="font-body text-body-sm text-text-grey">
                A snapshot cutoff is the opening stock date; the movement
                interval is the exact period to replay. Each sheet needs an
                organization, model, and treatment.
              </p>
              <div className="space-y-3">
                {discovery.sheets.map((sheet, index) => {
                  const v = scopes[sheet.name];
                  const organizationName = organizations.find(
                    (organization) =>
                      organization.id === v?.organizationPartyId,
                  )?.name;
                  const treatment = roles.find(
                    (role) => role.value === v?.profileRole,
                  )?.label;
                  const model = models.find(
                    (option) => option.value === v?.flowType,
                  )?.label;
                  const mappedColumnCount = sheet.mappingSuggestions.filter((suggestion) => suggestion.canonicalField !== null).length;
                  return (
                    <details
                      key={sheet.name}
                      open={index === 0}
                      className="group rounded-lg border border-outline-variant/50 p-3"
                    >
                      <summary className="cursor-pointer list-none font-label text-label font-semibold marker:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-blue">
                        <span className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                          <span>
                            {sheet.name} · {sheet.rowCount} rows
                          </span>
                          <span className="font-body text-body-sm font-normal text-text-grey">
                            {organizationName ?? "Organization needed"} ·{" "}
                            {model ?? "VMI"} · {treatment ?? "Choose treatment"}{" "}
                            · {mappedColumnCount} columns mapped
                          </span>
                        </span>
                      </summary>
                      <div className="mt-3 space-y-3">
                        <div className="grid gap-3 sm:grid-cols-3">
                          <label className="font-label text-label">
                            Organization
                            <select
                              aria-label={`${sheet.name} organization`}
                              value={v?.organizationPartyId ?? ""}
                              onChange={(e) =>
                                updateScope(sheet.name, {
                                  organizationPartyId: e.target.value,
                                })
                              }
                              className="mt-1 min-h-11 w-full rounded-lg border border-outline px-2"
                            >
                              <option value="">Choose organization</option>
                              {organizations.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="font-label text-label">
                            Inventory model
                            <select
                              aria-label={`${sheet.name} inventory model`}
                              value={v?.flowType ?? "vmi"}
                              onChange={(e) =>
                                updateScope(sheet.name, {
                                  flowType: e.target
                                    .value as MigrationInventoryModel,
                                })
                              }
                              className="mt-1 min-h-11 w-full rounded-lg border border-outline px-2"
                            >
                              {models.map((m) => (
                                <option key={m.value} value={m.value}>
                                  {m.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="font-label text-label">
                            Sheet treatment
                            <select
                              aria-label={`${sheet.name} treatment`}
                              value={v?.profileRole ?? "archive_only"}
                              onChange={(e) =>
                                updateScope(sheet.name, {
                                  profileRole: e.target
                                    .value as MigrationSheetRole,
                                })
                              }
                              className="mt-1 min-h-11 w-full rounded-lg border border-outline px-2"
                            >
                              {roles.map((r) => (
                                <option key={r.value} value={r.value}>
                                  {r.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {v?.profileRole !== "archive_only" &&
                          v?.profileRole !== "reconciliation_evidence" && (
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className="font-label text-label">
                                Date boundary
                                <select
                                  aria-label={`${sheet.name} date boundary`}
                                  value={v?.boundaryMode ?? "snapshot"}
                                  onChange={(e) =>
                                    updateScope(sheet.name, {
                                      boundaryMode: e.target.value as
                                        "snapshot" | "interval",
                                    })
                                  }
                                  className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
                                >
                                  <option value="snapshot">
                                    Opening snapshot at cutoff
                                  </option>
                                  <option value="interval">
                                    Replay movement interval
                                  </option>
                                </select>
                              </label>
                              <label className="font-label text-label">
                                {v?.boundaryMode === "interval"
                                  ? "From date"
                                  : "Cutoff date"}
                                <input
                                  aria-label={`${sheet.name} from or cutoff date`}
                                  type="date"
                                  value={v?.cutoffDate ?? ""}
                                  onChange={(e) =>
                                    updateScope(sheet.name, {
                                      cutoffDate: e.target.value,
                                    })
                                  }
                                  className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
                                />
                              </label>
                              {v?.boundaryMode === "interval" && (
                                <label className="font-label text-label">
                                  Through date
                                  <input
                                    aria-label={`${sheet.name} through date`}
                                    type="date"
                                    value={v?.endDate ?? ""}
                                    onChange={(e) =>
                                      updateScope(sheet.name, {
                                        endDate: e.target.value,
                                      })
                                    }
                                    className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
                                  />
                                </label>
                              )}
                            </div>
                          )}
                        <details>
                          <summary className="cursor-pointer font-label text-label text-brand-blue">
                            Automatically detected columns
                          </summary>
                          <div className="mt-2 space-y-2">
                            <p className="text-sm text-slate-600">
                              WIMS reads the headers and sample values to map known fields. Unclear columns stay attached to the source rows for review.
                            </p>
                            {sheet.headers.length === 0 && (
                              <p className="rounded-lg border border-outline bg-surface-grey p-3 text-sm text-slate-600">
                                {sheet.detectionNote}
                              </p>
                            )}
                            {sheet.headers.map((header, columnIndex) => {
                              const suggestion = sheet.mappingSuggestions.find((item) => item.columnIndex === columnIndex);
                              const aiSuggestion = aiMappingSuggestions.find((item) => item.sheetName === sheet.name && item.sourceColumnIndex === columnIndex);
                              const canonicalField = suggestion?.canonicalField ?? (aiSuggestion?.decisionStatus === "accepted" ? aiSuggestion.canonicalField : null);
                              const duplicateHeader = sheet.headers.filter((item) => item === header).length > 1;
                              return (
                              <div
                                key={`${header}:${columnIndex}`}
                                className="grid gap-2 font-label text-label sm:grid-cols-2"
                              >
                                <span>
                                  <span className="block">{header}{duplicateHeader ? ` · column ${columnIndex + 1}` : ""}</span>
                                  {suggestion && suggestion.canonicalField && (
                                    <span className="mt-1 block text-xs text-slate-500">
                                      Mapped to {suggestion.canonicalField.replaceAll("_", " ")} · {suggestion.confidence === "high" ? "header match" : "inferred from header or sample values"}. {suggestion.reason}
                                    </span>
                                  )}
                                  {aiSuggestion && (
                                    <span className="mt-1 block text-xs text-slate-600">AI suggests {aiSuggestion.canonicalField.replaceAll("_", " ")} ({aiSuggestion.confidence} confidence). {aiSuggestion.explanation}</span>
                                  )}
                                  {suggestion && !suggestion.canonicalField && !aiSuggestion && (
                                    <span className="mt-1 block text-xs text-slate-500">Kept with source data. {suggestion.reason}</span>
                                  )}
                                  {aiSuggestion?.decisionStatus === "pending" && (
                                    <span className="mt-2 flex flex-wrap gap-2">
                                      <button type="button" onClick={() => decideAiMapping(aiSuggestion, "accepted")} disabled={pending} className="min-h-11 rounded-lg bg-brand-blue px-3 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:opacity-60">Accept suggestion</button>
                                      <button type="button" onClick={() => decideAiMapping(aiSuggestion, "rejected")} disabled={pending} className="min-h-11 rounded-lg border border-outline px-3 text-sm font-semibold text-text-grey focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:opacity-60">Keep source data</button>
                                    </span>
                                  )}
                                  {aiSuggestion?.decisionStatus === "accepted" && <span className="mt-1 block text-xs font-semibold text-brand-blue">AI suggestion accepted; staging will validate it.</span>}
                                  {aiSuggestion?.decisionStatus === "rejected" && <span className="mt-1 block text-xs text-text-grey">AI suggestion rejected; source data is preserved.</span>}
                                </span>
                                <span className="self-center rounded-lg border border-outline bg-white px-3 py-2 text-sm text-slate-700">
                                  {canonicalField?.replaceAll("_", " ") ?? "Preserved as source data"}
                                </span>
                              </div>
                              );
                            })}
                          </div>
                        </details>
                        <details>
                          <summary className="cursor-pointer font-label text-label text-brand-blue">
                            Preview source rows
                          </summary>
                          <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface-grey p-2 text-xs">
                            {sheet.sampleRows.length
                              ? JSON.stringify(sheet.sampleRows.slice(0, 3), null, 2)
                              : sheet.detectionNote}
                          </pre>
                        </details>
                      </div>
                    </details>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={mapSheet}
                disabled={
                  pending ||
                  !activeScopes.length ||
                  activeScopes.some(
                    ({ draft }) =>
                      !draft.organizationPartyId ||
                      ((draft.profileRole === "opening_snapshot" ||
                        draft.profileRole === "incoming_history" ||
                        draft.profileRole === "outgoing_history") &&
                        (!draft.cutoffDate ||
                          (draft.boundaryMode === "interval" &&
                            (!draft.endDate ||
                              draft.endDate < draft.cutoffDate)))),
                  )
                }
                className="min-h-12 w-full rounded-lg bg-brand-blue px-5 font-label text-label font-semibold text-white disabled:opacity-50"
              >
                {pending ? "Staging sheets…" : "Stage for review"}
              </button>
            </div>
          )}
        </section>
      )}
      {step === 1 && (
        <section className="space-y-4 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-6">
          <h2 className="font-heading text-title-md font-semibold">
            Review imported data
          </h2>
          <p className="font-body text-body-sm text-text-grey">
            Rows with missing canonical facts remain linked source evidence.
            Complete historical incoming and outgoing rows are added to ledgers
            without changing current stock.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {summaries.map((s) => (
              <div
                key={s.scopeId}
                className="rounded-lg border border-outline-variant p-3"
              >
                <strong>
                  {s.organizationName} · {s.flowType.toUpperCase()}
                </strong>
                <p className="mt-1 text-body-sm">{s.sheetNames.join(", ")}</p>
                <p className="mt-2 text-body-sm">
                  Master data {s.masterDataCount} · Opening {s.openingCount} ·
                  Incoming {s.incomingCount} · Outgoing {s.outgoingCount} ·
                  Evidence {s.evidenceCount}
                </p>
              </div>
            ))}
          </div>
          {(review?.reconciliation ?? []).length > 0 && (
            <details className="rounded-lg border border-outline-variant p-3">
              <summary className="cursor-pointer font-label text-label font-semibold">
                Scoped source totals and reconciliation status
              </summary>
              <div className="mt-2 space-y-2">
                {review?.reconciliation?.map((scope) => (
                  <p key={scope.scopeId} className="font-body text-body-sm">
                    Rows {scope.sourceRows}; opening {scope.openingQuantity};
                    incoming {scope.incomingQuantity}; outgoing{" "}
                    {scope.outgoingQuantity}. Stock reconciliation:{" "}
                    {scope.status === "reconciled"
                      ? "complete"
                      : "not performed; imported history will not change stock"}
                    .
                  </p>
                ))}
              </div>
            </details>
          )}
          {review?.exceptions?.length ? (
            <div className="space-y-2" aria-live="polite">
              <h3 className="font-heading text-title-sm font-semibold">
                Review notes
              </h3>
              {review.exceptions.map((e, i) => (
                <details
                  key={`${e.code}-${i}`}
                  className="rounded-lg border border-warning/40 p-3"
                >
                  <summary className="cursor-pointer font-label text-label font-semibold">
                    {e.severity} · {e.code}
                    {e.sheet
                      ? ` · ${e.sheet}${e.row ? ` row ${e.row}` : ""}`
                      : ""}
                  </summary>
                  <p className="mt-2 font-body text-body-sm">{e.message}</p>
                </details>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-success/30 p-3 font-body text-body-sm">
              No blocking issues were returned.
            </p>
          )}
          {review?.rows && review.rows.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-heading text-title-sm font-semibold">
                Source rows
              </h3>
              {review.rows.slice(0, 100).map((row, i) => (
                <details
                  key={`${row.sheetName}-${row.sourceRowNumber}-${i}`}
                  className="rounded-lg border border-outline-variant p-3"
                >
                  <summary className="cursor-pointer font-label text-label font-semibold">
                    {row.sheetName} · row {row.sourceRowNumber} · {row.status}
                  </summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <section>
                      <h4 className="font-label text-label font-semibold">
                        Original source values
                      </h4>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-surface-grey p-2 text-xs">
                        {JSON.stringify(row.raw, null, 2)}
                      </pre>
                    </section>
                    <section>
                      <h4 className="font-label text-label font-semibold">
                        Mapped values
                      </h4>
                      <pre className="mt-1 max-h-48 overflow-auto rounded bg-surface-grey p-2 text-xs">
                        {JSON.stringify(row.normalized, null, 2)}
                      </pre>
                    </section>
                  </div>
                </details>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setStep(0)}
            className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold"
          >
            Back to setup
          </button>
          <button
            type="button"
            onClick={toConfirm}
            className="min-h-12 w-full rounded-lg bg-brand-blue px-5 font-label text-label font-semibold text-white"
          >
            {hasOpening ? "Continue to palletize" : "Continue to confirm"}
          </button>
        </section>
      )}
      {hasOpening && step === 2 && batchId && (
        <MigrationPalletizeStep
          batchId={batchId}
          onBack={() => setStep(1)}
          onContinue={() => setStep(3)}
          onMessage={setMessage}
        />
      )}
      {step === confirmationStep && (
        <section className="space-y-4 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-6">
          <h2 className="font-heading text-title-md font-semibold">
            Confirm migration
          </h2>
          <p className="font-body text-body-sm text-text-grey">
            Review every sheet’s organization, model, treatment, and boundary
            before committing.
          </p>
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
                    ? `Movement interval: ${draft.cutoffDate} through ${draft.endDate}`
                    : `Snapshot cutoff: ${draft.cutoffDate}`
                  : "Evidence only; no inventory effect";
              return (
                <details
                  key={sheet.name}
                  className="rounded-lg border border-outline-variant p-3"
                >
                  <summary className="cursor-pointer font-label text-label font-semibold">
                    {sheet.name} · {draft?.profileRole.replaceAll("_", " ")}
                  </summary>
                  <p className="mt-2 font-body text-body-sm">
                    Organization:{" "}
                    {organizations.find(
                      (org) => org.id === draft?.organizationPartyId,
                    )?.name ?? "Not selected"}
                  </p>
                  <p className="font-body text-body-sm">
                    Model: {draft?.flowType.toUpperCase()} · Profile:{" "}
                    {profile?.label ?? profileKey} v{profile?.version ?? "?"}
                  </p>
                  <p className="font-body text-body-sm">{boundary}</p>
                  <p className="font-body text-body-sm">
                    Rows: {rows.length}; ready{" "}
                    {rows.filter((row) => row.status === "ready").length};
                    evidence only{" "}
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
              Historical incoming and outgoing records stay out of active work
              queues. Opening stock is posted only after physical counts and
              pallet manifests reconcile.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStep(hasOpening ? 2 : 1)}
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
                : "Commit migration"}
          </button>
        </section>
      )}
    </div>
  );
}
