"use client";

import { useState, useTransition, type DragEvent } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/Alert";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import type { SupplierPartyOption } from "@/lib/db/queries/items";
import { confirmMaterialsImport, previewMaterialsImport, type BulkImportPreview } from "../_bulk-actions";
import { decideImportItemSuggestion, suggestBulkCategoryMappings, type BulkCategorySuggestion } from "@/lib/actions/import-ai-suggestions";
import { MASTER_DATA_FIELD, MASTER_DATA_FORM_ACTION_ROW, MASTER_DATA_PRIMARY_ACTION, MASTER_DATA_SECONDARY_ACTION } from "../../_components/presentation";

export function BulkMaterialImportForm({ organizations }: { organizations: SupplierPartyOption[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [partyId, setPartyId] = useState("");
  const [preview, setPreview] = useState<BulkImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [suggestions, setSuggestions] = useState<BulkCategorySuggestion[]>([]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(0);
  const [pending, startTransition] = useTransition();

  function chooseFile(nextFile?: File) {
    if (!nextFile) return;
    setFile(nextFile);
    setPreview(null);
    setChoices({});
    setError("");
  }
  function dropFile(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    chooseFile(event.dataTransfer.files?.[0]);
  }

  function formData() {
    const data = new FormData();
    if (file) data.set("file", file);
    data.set("partyId", partyId);
    data.set("categoryChoices", JSON.stringify(choices));
    return data;
  }
  function review() {
    setError(""); setPreview(null); setChoices({}); setDone(0);
    startTransition(async () => {
      const result = await previewMaterialsImport(formData());
      if (result.error) setError(result.error);
      else if (result.preview) setPreview(result.preview);
    });
  }
  function confirm() {
    setError("");
    startTransition(async () => {
      const result = await confirmMaterialsImport(formData());
      if (result.error) setError(result.error);
      else { setDone(result.imported ?? 0); setPreview(null); }
    });
  }
  function suggestCategories() {
    if (!preview) return;
    setError("");
    startTransition(async () => {
      const result = await suggestBulkCategoryMappings(preview.rows.slice(0, 15).map((row) => ({ sourceRow: row.rowNumber, currentCategory: row.category ?? "", description: row.name })));
      if (!result.ok) setError(result.error);
      else setSuggestions(result.suggestions);
    });
  }
  function decideSuggestion(suggestion: BulkCategorySuggestion, decision: "accepted" | "rejected") {
    setError("");
    startTransition(async () => {
      const result = await decideImportItemSuggestion({ suggestionId: suggestion.id, decision });
      if (!result.ok) setError(result.error);
      else {
        if (decision === "accepted" && result.candidateId) setChoices((current) => ({ ...current, [suggestion.sourceRow]: result.candidateId! }));
        setSuggestions((current) => current.filter((entry) => entry.id !== suggestion.id));
      }
    });
  }

  return <div className="space-y-6">
    {error && <Alert variant="error" title={error} />}
    {done > 0 && <Alert variant="success" title={`${done} materials imported and enrolled`} />}
    <section className="rounded-xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-6">
    <div>
      <label htmlFor="partyId" className="block font-label text-label font-bold text-on-surface">Material-origin organization <span className="text-brand-red">*</span></label>
      <SearchableSelect id="partyId" required value={partyId} onChange={(event) => { setPartyId(event.target.value); setPreview(null); }} className={MASTER_DATA_FIELD}>
        <option value="">Select an organization…</option>
        {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.code} — {organization.name} ({organization.relationship === "vmi_customer" ? "VMI Customer" : "Trading Supplier"})</option>)}
      </SearchableSelect>
    </div>
    <div className="rounded-lg border border-brand-blue/20 bg-brand-blue/5 px-4 py-3 text-sm text-brand-navy">Inventory model is inherited from the organization. UOM is set to piece.</div>
    <div onDragEnter={(event) => { event.preventDefault(); setDragOver(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false); }} onDrop={dropFile} className={`rounded-xl border-2 border-dashed p-4 transition-colors ${dragOver ? "border-brand-navy bg-brand-navy/5" : "border-outline-variant bg-background"}`}>
      <label htmlFor="file" className="mt-2 flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-lg border border-outline-variant bg-surface-white p-3 text-center hover:border-brand-navy focus-within:ring-2 focus-within:ring-brand-navy/30">
        <span className="font-label text-label font-bold text-on-surface">Material CSV or Excel file <span className="text-brand-red">*</span></span>
        <span className="font-semibold text-brand-navy">{file ? file.name : dragOver ? "Drop the material file to select it" : "Drop a CSV or Excel file here"}</span>
        <span className="mt-1 text-sm text-text-grey">or choose a file · .csv, .xlsx, .xls</span>
        <input id="file" type="file" required accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => chooseFile(event.target.files?.[0])} className="sr-only" />
      </label>
      <p className="mt-2 text-sm text-text-grey">Required column: ITEM CODE. Review every parsed row before enrollment.</p>
    </div>
    {preview && <>
      <section className="space-y-3" aria-label="Parsed material rows">
        <h2 className="font-bold">Review {preview.rows.length} parsed rows</h2>
        <p className="text-sm">AI category suggestions cover the first 15 rows per request. Each suggestion must be accepted or rejected before it changes a row. Review all rows and confirm the batch.</p>
        <button type="button" onClick={suggestCategories} disabled={pending} className={`${MASTER_DATA_SECONDARY_ACTION} min-h-11`}>{pending ? "Getting suggestions…" : "Suggest categories for first 15 rows"}</button>
        {suggestions.map((suggestion) => <div key={suggestion.id} className="flex flex-col items-stretch gap-3 rounded-lg border border-outline-variant/50 bg-surface-white p-3 text-sm shadow-xs sm:flex-row sm:items-center"><span className="min-w-0 flex-1">Row {suggestion.sourceRow}: suggest <strong>{suggestion.candidateName}</strong> ({suggestion.confidence}) — {suggestion.explanation}</span><div className="flex flex-wrap gap-2"><button type="button" onClick={() => decideSuggestion(suggestion, "accepted")} disabled={pending} className={MASTER_DATA_SECONDARY_ACTION}>Accept</button><button type="button" onClick={() => decideSuggestion(suggestion, "rejected")} disabled={pending} className={MASTER_DATA_SECONDARY_ACTION}>Reject</button></div></div>)}
        {preview.warnings.length > 0 && <ul className="list-disc rounded-lg border border-status-pending/40 bg-status-pending/10 p-4 pl-8 text-sm text-on-surface">{preview.warnings.map((warning) => <li key={`${warning.rowNumber}-${warning.message}`}>Row {warning.rowNumber}: {warning.message}</li>)}</ul>}
        <div className="space-y-3 md:hidden">{preview.rows.map((row) => <article key={row.rowNumber} className="rounded-lg border border-outline-variant/50 bg-surface-white p-4 shadow-xs"><dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm"><dt className="font-semibold text-text-grey">Row</dt><dd>{row.rowNumber}</dd><dt className="font-semibold text-text-grey">Code</dt><dd className="break-all font-mono">{row.code}</dd><dt className="font-semibold text-text-grey">Description</dt><dd className="break-words">{row.name}</dd><dt className="font-semibold text-text-grey">SPQ</dt><dd>{row.spq}</dd></dl><div className="mt-3"><label htmlFor={`mobile-category-${row.rowNumber}`} className="block font-label text-label font-semibold text-on-surface">Category</label><SearchableSelect id={`mobile-category-${row.rowNumber}`} aria-label={`Category for row ${row.rowNumber}`} value={choices[row.rowNumber] ?? preview.categories.find((category) => category.name.toLowerCase() === row.category?.trim().toLowerCase())?.id ?? ""} onChange={(event) => setChoices((current) => ({ ...current, [row.rowNumber]: event.target.value }))} className={MASTER_DATA_FIELD}><option value="">No category</option>{preview.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</SearchableSelect></div></article>)}</div>
        <div className="hidden overflow-x-auto md:block"><table className="w-full border-collapse text-left text-sm"><thead><tr><th className="p-2">Row</th><th className="p-2">Code</th><th className="p-2">Description</th><th className="p-2">Category</th><th className="p-2">SPQ</th></tr></thead><tbody>{preview.rows.map((row) => <tr key={row.rowNumber} className="border-t"><td className="p-2">{row.rowNumber}</td><td className="p-2">{row.code}</td><td className="p-2">{row.name}</td><td className="p-2"><SearchableSelect aria-label={`Category for row ${row.rowNumber}`} value={choices[row.rowNumber] ?? preview.categories.find((category) => category.name.toLowerCase() === row.category?.trim().toLowerCase())?.id ?? ""} onChange={(event) => setChoices((current) => ({ ...current, [row.rowNumber]: event.target.value }))} className={MASTER_DATA_FIELD}><option value="">No category</option>{preview.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</SearchableSelect></td><td className="p-2">{row.spq}</td></tr>)}</tbody></table></div>
      </section>
    </>}
    <div className={MASTER_DATA_FORM_ACTION_ROW}>
      <Link href="/enrollment?tab=items" className={MASTER_DATA_SECONDARY_ACTION}>Cancel</Link>
      {!preview ? <button type="button" onClick={review} disabled={pending || !file || !partyId} className={MASTER_DATA_PRIMARY_ACTION}>{pending ? "Preparing review…" : "Prepare row review"}</button> : <>
        <button type="button" onClick={() => setPreview(null)} className={MASTER_DATA_SECONDARY_ACTION}>Choose another file</button>
        <button type="button" onClick={confirm} disabled={pending} className={MASTER_DATA_PRIMARY_ACTION}>{pending ? "Revalidating and enrolling…" : "Confirm and enroll rows"}</button>
      </>}
    </div>
    </section>
  </div>;
}
