"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalFooter } from "./DashboardModal";
import type { DashboardFilterOptions } from "@/lib/dashboard/filters";
import type { DashboardSavedView, DashboardTemplate, DashboardWorkspace } from "@/lib/dashboard/workspace";

type Props = {
  workspace: DashboardWorkspace;
  editing: boolean;
  filterOptions?: DashboardFilterOptions;
  onSwitch: (id: string) => void;
  onCreate: (name: string, template: DashboardTemplate) => void;
  onChange: (workspace: DashboardWorkspace) => void;
  onApply: (view: DashboardSavedView) => void;
  compact?: boolean;
};

const fieldClass = "min-h-11 w-full min-w-0 max-w-full rounded-lg border border-border bg-surface-white px-3 font-body text-[14px] leading-5 text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy";
const labelClass = "flex min-w-0 max-w-full flex-col gap-1 font-body text-[14px] leading-5 text-on-surface";
const newId = () => crypto.randomUUID();

export function DashboardWorkspaceControls({ workspace, editing, filterOptions, onSwitch, onCreate, onChange, onApply, compact = false }: Props) {
  const [dialog, setDialog] = useState<"layout" | "view" | "rename" | "delete" | null>(null);
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<DashboardTemplate>("Daily Operations");
  const [filters, setFilters] = useState<DashboardSavedView["filters"]>({});
  const [error, setError] = useState("");
  const active = workspace.layouts.find((layout) => layout.id === workspace.activeLayoutId)!;
  const open = (kind: "layout" | "view" | "rename" | "delete") => {
    setName(kind === "rename" ? active.name : "");
    setFilters({});
    setError("");
    setDialog(kind);
  };
  const submit = () => {
    if (dialog === "delete") {
      const remaining = workspace.layouts.filter((layout) => layout.id !== workspace.activeLayoutId);
      if (remaining.length) onChange({ ...workspace, layouts: remaining, activeLayoutId: remaining[0].id });
      setDialog(null);
      return;
    }
    if (!name.trim()) { setError("Enter a name to continue."); return; }
    if (dialog === "rename") {
      onChange({ ...workspace, layouts: workspace.layouts.map((layout) => layout.id === active.id
        ? { ...layout, name: name.trim(), configuration: { ...layout.configuration, title: name.trim() } } : layout) });
    } else if (dialog === "layout") {
      if (workspace.layouts.length >= 6) { setError("You can save up to six layouts."); return; }
      onCreate(name.trim(), template);
    } else {
      if (workspace.views.length >= 20) { setError("You can save up to 20 views."); return; }
      onChange({ ...workspace, views: [...workspace.views, { id: newId(), name: name.trim(), filters }] });
    }
    setDialog(null);
  };
  return (
    <section data-dashboard-surface="workspace" aria-label="Dashboard workspace" className={compact ? "grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2" : "grid min-w-0 grid-cols-1 gap-4 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2 sm:p-5"}>
      <div className="min-w-0">
      <h2 className="mb-3 font-heading text-[18px] leading-6 font-semibold text-heading">Dashboard layout</h2>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <label className={labelClass}>Dashboard layout
        <SearchableSelect className={fieldClass} value={workspace.activeLayoutId} onChange={(event) => onSwitch(event.target.value)}>
          {workspace.layouts.map((layout) => <option key={layout.id} value={layout.id}>{layout.name}</option>)}
        </SearchableSelect>
      </label>
      <Button className="w-full sm:w-auto" size="sm" variant="outline" disabled={workspace.layouts.length >= 6} onClick={() => open("layout")}>New layout</Button>
      {editing && <>
        <Button size="sm" variant="outline" onClick={() => open("rename")}>Rename layout</Button>
        <Button size="sm" variant="destructive" disabled={workspace.layouts.length <= 1} onClick={() => open("delete")}>Delete layout</Button>
      </>}
      </div></div>
      <div className="min-w-0">
      <h2 className="mb-3 font-heading text-[18px] leading-6 font-semibold text-heading">Saved views</h2>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <label className={labelClass}>Apply saved view
        <SearchableSelect className={fieldClass} value="" disabled={!workspace.views.length} onChange={(event) => {
          const view = workspace.views.find((item) => item.id === event.target.value);
          if (view) onApply(view);
        }}>
          <option value="">Choose a view</option>
          {workspace.views.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
        </SearchableSelect>
      </label>
      <Button className="w-full sm:w-auto" size="sm" variant="outline" disabled={workspace.views.length >= 20} onClick={() => open("view")}>Save view</Button>
      {editing && workspace.views.length > 0 && (
        <label className={labelClass}>Remove saved view
          <SearchableSelect className={fieldClass} value="" onChange={(event) => {
            if (event.target.value) onChange({ ...workspace, views: workspace.views.filter((view) => view.id !== event.target.value) });
          }}>
            <option value="">Choose a view</option>
            {workspace.views.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
          </SearchableSelect>
        </label>
      )}
      </div></div>
      <Modal isOpen={dialog !== null} onClose={() => setDialog(null)} title={dialog === "layout" ? "New dashboard layout" : dialog === "rename" ? "Rename layout" : dialog === "delete" ? "Delete layout" : "Save a filter view"} size="md">
        <ModalBody className="space-y-4">
          {dialog === "delete" ? <p className="text-[14px] leading-5">Delete {active.name}? Its widgets and pins will be removed when you save changes.</p> : <>
          <label className={labelClass}>Name
            <input className={fieldClass} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          {dialog === "layout" ? (
            <label className={labelClass}>Starting layout
              <SearchableSelect className={fieldClass} value={template} onChange={(event) => setTemplate(event.target.value as DashboardTemplate)}>
                {(["Daily Operations", "Inventory", "Review"] as const).map((item) => <option key={item}>{item}</option>)}
              </SearchableSelect>
            </label>
          ) : dialog === "view" ? <>
            <label className={labelClass}>Date range
              <SearchableSelect className={fieldClass} value={filters.dateRange ?? ""} onChange={(event) => setFilters({ ...filters, dateRange: event.target.value as DashboardSavedView["filters"]["dateRange"] || undefined })}>
                <option value="">All / default</option>
                {[["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"], ["month_to_date", "Month to date"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SearchableSelect>
            </label>
            <label className={labelClass}>Inventory Model
              <SearchableSelect className={fieldClass} value={filters.inventoryModel ?? ""} onChange={(event) => setFilters({ ...filters, inventoryModel: event.target.value as DashboardSavedView["filters"]["inventoryModel"] || undefined })}>
                <option value="">All / default</option>
                {["vmi", "trading", "supplies"].map((value) => <option key={value} value={value}>{value === "vmi" ? "VMI" : value[0].toUpperCase() + value.slice(1)}</option>)}
              </SearchableSelect>
            </label>
            {filterOptions?.canChooseLocation && <label className={labelClass}>Location
              <SearchableSelect className={fieldClass} value={filters.locationId ?? ""} onChange={(event) => setFilters({ ...filters, locationId: event.target.value || undefined })}>
                <option value="">All / default</option>
                {filterOptions.locations.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </SearchableSelect>
            </label>}
            {filterOptions?.canChooseOrganization && <label className={labelClass}>Organization
              <SearchableSelect className={fieldClass} value={filters.organizationId ?? ""} onChange={(event) => setFilters({ ...filters, organizationId: event.target.value || undefined })}>
                <option value="">All / default</option>
                {filterOptions.organizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </SearchableSelect>
            </label>}
            <p className="font-body text-[14px] leading-5 text-text-grey">Saved filters apply to compatible widgets. Access is checked when data loads.</p>
          </> : null}
          </>}
          {error && <p role="alert" className="text-[14px] text-status-held">{error}</p>}
        </ModalBody>
        <ModalFooter>
          <Button size="sm" variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
          <Button size="sm" variant={dialog === "delete" ? "destructive" : "primary"} onClick={submit}>{dialog === "layout" ? "Create layout" : dialog === "rename" ? "Save name" : dialog === "delete" ? "Delete layout" : "Save view"}</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}
