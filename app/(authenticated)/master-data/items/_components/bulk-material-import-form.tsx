"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/Alert";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import type { SupplierPartyOption } from "@/lib/db/queries/items";
import { confirmMaterialsImport, previewMaterialsImport, type BulkImportPreview } from "../_bulk-actions";
import { decideImportItemSuggestion, suggestBulkCategoryMappings, type BulkCategorySuggestion } from "@/lib/actions/import-ai-suggestions";

export function BulkMaterialImportForm({ organizations }: { organizations: SupplierPartyOption[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [partyId, setPartyId] = useState("");
  const [preview, setPreview] = useState<BulkImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [suggestions, setSuggestions] = useState<BulkCategorySuggestion[]>([]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(0);
  const [pending, startTransition] = useTransition();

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
    <div>
      <label htmlFor="partyId" className="block font-label text-label font-bold text-on-surface">Material-origin organization <span className="text-brand-red">*</span></label>
      <SearchableSelect id="partyId" required value={partyId} onChange={(event) => { setPartyId(event.target.value); setPreview(null); }} className="mt-1 block min-h-11 w-full rounded border border-outline-variant/40 bg-surface-white px-3 font-body text-body-md text-on-surface">
        <option value="">Select an organization…</option>
        {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.code} — {organization.name} ({organization.relationship === "vmi_customer" ? "VMI Customer" : "Trading Supplier"})</option>)}
      </SearchableSelect>
    </div>
    <div className="rounded-lg border border-brand-blue/20 bg-brand-blue/5 px-4 py-3 text-sm text-brand-navy">Inventory model is inherited from the organization. UOM is set to piece.</div>
    <div>
      <label htmlFor="file" className="block font-label text-label font-bold text-on-surface">Material CSV or Excel file <span className="text-brand-red">*</span></label>
      <input id="file" type="file" required accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null); }} className="mt-1 block w-full rounded border border-outline-variant/40 bg-surface-white px-3 py-3 text-sm" />
      <p className="mt-1 text-sm text-text-grey">Required column: ITEM CODE. Review every parsed row before enrollment.</p>
    </div>
    {!preview ? <button type="button" onClick={review} disabled={pending || !file || !partyId} className="min-h-11 rounded-full bg-brand-blue px-5 font-bold text-white disabled:opacity-50">{pending ? "Preparing review…" : "Prepare row review"}</button> : <>
      <section className="space-y-3" aria-label="Parsed material rows">
        <h2 className="font-bold">Review {preview.rows.length} parsed rows</h2>
        <p className="text-sm">AI category suggestions cover the first 15 rows per request. Each suggestion must be accepted or rejected before it changes a row. Review all rows and confirm the batch.</p>
        <button type="button" onClick={suggestCategories} disabled={pending} className="min-h-10 rounded-full border border-brand-blue px-4 font-bold text-brand-blue disabled:opacity-50">{pending ? "Getting suggestions…" : "Suggest categories for first 15 rows"}</button>
        {suggestions.map((suggestion) => <div key={suggestion.id} className="flex flex-wrap items-center gap-2 rounded border p-3 text-sm"><span>Row {suggestion.sourceRow}: suggest <strong>{suggestion.candidateName}</strong> ({suggestion.confidence}) — {suggestion.explanation}</span><button type="button" onClick={() => decideSuggestion(suggestion, "accepted")} disabled={pending} className="min-h-9 rounded border px-3">Accept</button><button type="button" onClick={() => decideSuggestion(suggestion, "rejected")} disabled={pending} className="min-h-9 rounded border px-3">Reject</button></div>)}
        {preview.warnings.length > 0 && <ul className="list-disc rounded border border-amber-300 bg-amber-50 p-4 pl-8 text-sm text-amber-900">{preview.warnings.map((warning) => <li key={`${warning.rowNumber}-${warning.message}`}>Row {warning.rowNumber}: {warning.message}</li>)}</ul>}
        <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-sm"><thead><tr><th className="p-2">Row</th><th className="p-2">Code</th><th className="p-2">Description</th><th className="p-2">Category</th><th className="p-2">SPQ</th></tr></thead><tbody>{preview.rows.map((row) => <tr key={row.rowNumber} className="border-t"><td className="p-2">{row.rowNumber}</td><td className="p-2">{row.code}</td><td className="p-2">{row.name}</td><td className="p-2"><SearchableSelect aria-label={`Category for row ${row.rowNumber}`} value={choices[row.rowNumber] ?? preview.categories.find((category) => category.name.toLowerCase() === row.category?.trim().toLowerCase())?.id ?? ""} onChange={(event) => setChoices((current) => ({ ...current, [row.rowNumber]: event.target.value }))} className="min-h-11 rounded border px-2"><option value="">No category</option>{preview.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</SearchableSelect></td><td className="p-2">{row.spq}</td></tr>)}</tbody></table></div>
      </section>
      <div className="flex flex-wrap gap-3"><button type="button" onClick={confirm} disabled={pending} className="min-h-11 rounded-full bg-brand-blue px-5 font-bold text-white disabled:opacity-50">{pending ? "Revalidating and enrolling…" : "Confirm and enroll rows"}</button><button type="button" onClick={() => setPreview(null)} className="min-h-11 rounded-full border px-5">Choose another file</button></div>
    </>}
    <Link href="/enrollment?tab=items" className="inline-flex min-h-11 items-center rounded-full border border-brand-blue px-5 font-bold text-brand-blue">Cancel</Link>
  </div>;
}
