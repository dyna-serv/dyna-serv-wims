"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ItemLinkedOrganizationCreateState } from "../_actions";

type OrganizationOption = { id: string; code: string; name: string };
type CreateAction = (state: ItemLinkedOrganizationCreateState, data: FormData) => Promise<ItemLinkedOrganizationCreateState>;

export function OrganizationMultiSelect({
  organizations,
  selectedIds,
  onChange,
  inventoryModel,
  canCreate,
  createAction,
  requiredId,
  disabled = false,
}: {
  organizations: OrganizationOption[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  inventoryModel: string;
  canCreate: boolean;
  createAction: CreateAction;
  requiredId?: string;
  disabled?: boolean;
}) {
  const [localOrganizations, setLocalOrganizations] = useState(organizations);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const selected = localOrganizations.filter((organization) => selectedIds.includes(organization.id));
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return term
      ? localOrganizations.filter((organization) => `${organization.name} ${organization.code}`.toLocaleLowerCase().includes(term))
      : localOrganizations;
  }, [localOrganizations, query]);

  const toggle = (id: string) => onChange(selectedIds.includes(id)
    ? selectedIds.filter((selectedId) => selectedId !== id)
    : [...selectedIds, id]);

  return (
    <div className="relative">
      <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-xl border border-outline-variant bg-surface-white p-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
        {selected.map((organization) => (
          <span key={organization.id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-blue-200 bg-blue-50 py-1 pl-3 pr-1.5 text-sm font-semibold text-brand-navy">
            <span className="truncate">{organization.name}</span>
            {organization.id === requiredId ? (
              <span className="ml-1 shrink-0 rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-text-grey">Origin</span>
            ) : (
              <button type="button" aria-label={`Remove ${organization.name}`} onClick={() => toggle(organization.id)} className="inline-flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-primary">×</button>
            )}
          </span>
        ))}
        <input
          type="search"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
          disabled={disabled}
          placeholder={selected.length ? "Add an organization…" : "Search organizations…"}
          aria-label="Search organizations to assign"
          aria-expanded={open}
          className="min-h-9 min-w-36 flex-1 border-0 bg-transparent px-2 text-sm text-on-surface outline-hidden placeholder:text-text-grey"
        />
      </div>
      {selectedIds.map((id) => <input key={id} type="hidden" name="organizationIds" value={id} />)}
      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-outline-variant bg-surface-white p-1 shadow-elevation-2">
          {filtered.length ? filtered.map((organization) => {
            const isSelected = selectedIds.includes(organization.id);
            return (
              <button key={organization.id} type="button" disabled={disabled || organization.id === requiredId} aria-pressed={isSelected} onClick={() => toggle(organization.id)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-on-surface hover:bg-background focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
                <span className="min-w-0"><span className="font-mono font-semibold text-brand-navy">{organization.code}</span><span className="ml-2">{organization.name}</span></span>
                <span className="shrink-0 text-xs font-bold text-brand-navy">{organization.id === requiredId ? "Origin" : isSelected ? "Selected" : "Add"}</span>
              </button>
            );
          }) : <p className="px-3 py-3 text-sm text-text-grey">No matching organizations.</p>}
          {canCreate && !disabled && <button type="button" onClick={() => { setOpen(false); setShowCreate(true); }} className="mt-1 min-h-11 w-full border-t border-outline-variant px-3 text-left text-sm font-bold text-brand-navy hover:bg-background">+ Add Organization</button>}
        </div>
      )}
      {showCreate && <CreateOrganizationDialog action={createAction} inventoryModel={inventoryModel} onClose={() => setShowCreate(false)} onCreated={(organization) => { setLocalOrganizations((current) => current.some((entry) => entry.id === organization.id) ? current : [...current, organization]); onChange([...new Set([...selectedIds, organization.id])]); setShowCreate(false); }} />}
    </div>
  );
}

function CreateOrganizationDialog({ action, inventoryModel, onClose, onCreated }: {
  action: CreateAction;
  inventoryModel: string;
  onClose: () => void;
  onCreated: (organization: OrganizationOption) => void;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [mounted, setMounted] = useState(false);
  const onCreatedRef = useRef(onCreated);
  useEffect(() => setMounted(true), []);
  useEffect(() => { onCreatedRef.current = onCreated; }, [onCreated]);
  useEffect(() => { if (state.organization) onCreatedRef.current(state.organization); }, [state.organization]);
  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="add-organization-title" className="w-full max-w-md rounded-2xl border border-outline-variant bg-surface-white p-5 shadow-elevation-4">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div><h2 id="add-organization-title" className="font-heading text-lg font-bold text-on-surface">Add Organization</h2><p className="mt-1 text-sm text-text-grey">Create an Organization for this material and assign it after saving.</p></div>
          <button type="button" aria-label="Close" onClick={onClose} className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-text-grey hover:bg-background">×</button>
        </div>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="inventoryModel" value={inventoryModel} />
          <label className="grid gap-1 text-sm font-semibold text-on-surface">Organization code
            <input name="code" required maxLength={50} className="min-h-11 rounded-lg border border-outline-variant bg-white px-3 font-normal" />
            {state.fieldErrors?.code && <span role="alert" className="text-xs font-normal text-error">{state.fieldErrors.code}</span>}
          </label>
          <label className="grid gap-1 text-sm font-semibold text-on-surface">Organization name
            <input name="name" required maxLength={255} className="min-h-11 rounded-lg border border-outline-variant bg-white px-3 font-normal" />
            {state.fieldErrors?.name && <span role="alert" className="text-xs font-normal text-error">{state.fieldErrors.name}</span>}
          </label>
          {inventoryModel === "vmi" && <label className="grid gap-1 text-sm font-semibold text-on-surface">RBE classification
            <select name="rbe" required defaultValue="" className="min-h-11 rounded-lg border border-outline-variant bg-white px-3 font-normal">
              <option value="" disabled>Select classification</option><option value="ee">EE</option><option value="else">ELSE</option><option value="etc">ETC</option>
            </select>
            {state.fieldErrors?.rbe && <span role="alert" className="text-xs font-normal text-error">{state.fieldErrors.rbe}</span>}
          </label>}
          {state.error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{state.error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-outline-variant px-4 font-semibold">Cancel</button>
            <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-60">{pending ? "Saving…" : "Create Organization"}</button>
          </div>
        </form>
      </section>
    </div>,
    document.body,
  );
}
