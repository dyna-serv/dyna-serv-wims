"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { GridLayout, useContainerWidth, type Layout } from "react-grid-layout";
import { Button } from "@/components/ui/Button";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";
import {
  defaultReportPanels, packReportPanels, parseReportPanels, reportPanelAllowed,
  reportWorkspaceStorageKey, REPORT_MAX_H, REPORT_MIN_H, REPORT_PANEL_KEYS,
  REPORT_PANELS, type ReportPanelKey, type ReportPanelLayout,
} from "@/lib/reports/workspace";

type Props = {
  accountId: string;
  canReadFinancial: boolean;
  panels: Partial<Record<ReportPanelKey, ReactNode>>;
};

const ReportThroughputFormatContext = createContext<"line" | "bar">("line");

export function useReportThroughputFormat() {
  return useContext(ReportThroughputFormatContext);
}

function ordered(panels: ReportPanelLayout[]) {
  return [...panels].sort((a, b) => a.y - b.y || a.x - b.x);
}

function PanelRows({ layout, panels }: { layout: ReportPanelLayout[]; panels: Props["panels"] }) {
  const rows = new Map<number, ReportPanelLayout[]>();
  for (const panel of ordered(layout)) rows.set(panel.y, [...(rows.get(panel.y) ?? []), panel]);
  return <div className="@container space-y-4">
    {[...rows.values()].map((row) => {
      const height = Math.max(...row.map((panel) => panel.h)) * 36 + (Math.max(...row.map((panel) => panel.h)) - 1) * 16;
      return <div key={row[0].y} className="grid min-w-0 grid-cols-1 items-stretch gap-4 @min-[1120px]:grid-cols-12">
        {row.map((panel) => <div key={panel.key} id={`report-panel-${panel.key}`} tabIndex={-1} className="flex min-w-0 scroll-mt-24 flex-col focus-visible:outline-2 focus-visible:outline-brand-navy [&>*]:min-w-0 [&>*]:flex-1 @min-[1120px]:[grid-column:var(--panel-column)] @min-[1120px]:min-h-[var(--panel-height)]" style={{ "--panel-column": `${panel.x + 1} / span ${panel.w}`, "--panel-height": `${height}px` } as CSSProperties}>{panels[panel.key]}</div>)}
      </div>;
    })}
  </div>;
}

function EditGrid({ layout, selected, onSelect, onChange }: {
  layout: ReportPanelLayout[]; selected: ReportPanelKey | null;
  onSelect: (key: ReportPanelKey) => void; onChange: (layout: ReportPanelLayout[]) => void;
}) {
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1120 });
  const gridLayout = useMemo<Layout>(() => layout.map((panel) => ({
    i: panel.key, x: panel.x, y: panel.y, w: panel.w, h: panel.h,
    minW: REPORT_PANELS[panel.key].minW, maxW: 12, minH: REPORT_MIN_H, maxH: REPORT_MAX_H,
  })), [layout]);
  const acceptLayout = (items: Layout) => {
    const next = layout.map((panel) => {
      const item = items.find((entry) => entry.i === panel.key);
      return item ? { ...panel, x: item.x, y: item.y, w: item.w, h: item.h } : panel;
    });
    const parsed = parseReportPanels(next, layout.map((panel) => panel.key), true);
    if (parsed) onChange(parsed);
  };
  const preview = (panel: ReportPanelLayout) => <div key={panel.key} className={`flex min-h-0 min-w-0 flex-col rounded-xl border bg-surface-white p-3 ${selected === panel.key ? "border-brand-navy ring-1 ring-brand-navy" : "border-border"}`}>
    <button type="button" className="report-drag-handle min-h-11 cursor-grab touch-none rounded-lg px-2 text-left text-[14px] font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy" aria-pressed={selected === panel.key} onClick={() => onSelect(panel.key)}>{REPORT_PANELS[panel.key].label}</button>
    <span className="px-2 text-[12px] text-text-grey">{panel.w} columns · {panel.h} rows</span>
  </div>;
  return <div ref={containerRef} className="min-w-0">
    {mounted && width >= 1120 ? <GridLayout width={width} layout={gridLayout}
      gridConfig={{ cols: 12, rowHeight: 36, margin: [16, 16], containerPadding: [0, 0], maxRows: 100 }}
      dragConfig={{ enabled: true, handle: ".report-drag-handle", cancel: "input,textarea,select,option", allowMobileScroll: true, enableUserSelectHack: false }}
      resizeConfig={{ enabled: true, handles: ["se"], enableUserSelectHack: false }}
      onDragStop={acceptLayout} onResizeStop={acceptLayout}>
      {ordered(layout).map(preview)}
    </GridLayout> : <div className="grid gap-3">{ordered(layout).map(preview)}</div>}
  </div>;
}

export function ReportWorkspace({ accountId, canReadFinancial, panels }: Props) {
  const available = useMemo(() => REPORT_PANEL_KEYS.filter((key) => reportPanelAllowed(key, canReadFinancial, REPORT_PANEL_KEYS) && panels[key] != null), [canReadFinancial, panels]);
  const defaults = useMemo(() => defaultReportPanels(available, canReadFinancial), [available, canReadFinancial]);
  const [saved, setSaved] = useState<ReportPanelLayout[]>(defaults);
  const [draft, setDraft] = useState<ReportPanelLayout[]>(defaults);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<ReportPanelKey | null>(null);
  const [addKey, setAddKey] = useState<ReportPanelKey | "">("");
  const [message, setMessage] = useState("");
  const [activeSection, setActiveSection] = useState<ReportPanelKey | null>(null);
  const storageKey = accountId.trim() ? reportWorkspaceStorageKey(accountId) : null;

  useEffect(() => {
    let restored: ReportPanelLayout[] | null = null;
    try {
      const raw = storageKey ? window.localStorage.getItem(storageKey) : null;
      if (raw) restored = parseReportPanels(JSON.parse(raw), available, canReadFinancial);
    } catch { /* Browser storage may be disabled or contain invalid JSON. */ }
    const migrated = restored
      ? packReportPanels([...restored, ...available.filter((key) => !restored!.some((panel) => panel.key === key)).map((key) => ({ key, x: 0, y: 0, w: REPORT_PANELS[key].defaultW, h: REPORT_PANELS[key].defaultH }))])
      : defaults;
    setSaved(migrated);
    setDraft(migrated);
    setEditing(false);
    setSelected(null);
    setAddKey("");
    setMessage("");
  }, [storageKey, available, canReadFinancial, defaults]);

  const visible = saved.filter((panel) => reportPanelAllowed(panel.key, canReadFinancial, available));
  const visibleKeySignature = visible.map((panel) => panel.key).join(",");
  useEffect(() => {
    const visibleKeys = visibleKeySignature.split(",").filter(Boolean) as ReportPanelKey[];
    const fallbackSection = visibleKeys[0] ?? null;
    const syncActiveSection = () => {
      const hashKey = window.location.hash.replace(/^#report-panel-/, "");
      const selectedSection = visibleKeys.find((key) => key === hashKey);
      setActiveSection(selectedSection ?? fallbackSection);
    };
    syncActiveSection();
    window.addEventListener("hashchange", syncActiveSection);
    return () => window.removeEventListener("hashchange", syncActiveSection);
  }, [visibleKeySignature]);
  const draftVisible = ordered(draft.filter((panel) => reportPanelAllowed(panel.key, canReadFinancial, available)));
  const remaining = available.filter((key) => !draftVisible.some((panel) => panel.key === key));
  const selectedIndex = draftVisible.findIndex((panel) => panel.key === selected);
  const changeSelected = (change: (panel: ReportPanelLayout) => ReportPanelLayout) => {
    if (selectedIndex < 0) return;
    setDraft(packReportPanels(draftVisible.map((panel) => panel.key === selected ? change(panel) : panel)));
  };
  const move = (offset: number) => {
    const target = selectedIndex + offset;
    if (selectedIndex < 0 || target < 0 || target >= draftVisible.length) return;
    const next = [...draftVisible];
    [next[selectedIndex], next[target]] = [next[target], next[selectedIndex]];
    setDraft(packReportPanels(next));
  };
  const save = () => {
    if (!storageKey) { setMessage("Sign in to save a report layout."); return; }
    const valid = parseReportPanels(draftVisible, available, canReadFinancial);
    if (!valid) { setMessage("The layout could not be saved. Review the panel sizes and try again."); return; }
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(valid));
      setSaved(valid); setDraft(valid); setEditing(false);
      setMessage("Report layout saved in this browser.");
    } catch { setMessage("The layout could not be saved. Enable browser storage and try again."); }
  };
  const reset = () => {
    if (!storageKey) { setMessage("Sign in to reset a report layout."); return; }
    if (!window.confirm("Reset this report workspace to its default layout?")) return;
    try {
      window.localStorage.removeItem(storageKey);
      setSaved(defaults); setDraft(defaults); setEditing(false);
      setMessage("Report layout reset to the default.");
    } catch { setMessage("The layout could not be reset. Check browser storage and try again."); }
  };
  return <div className="space-y-4">
    <div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-end md:justify-between">
      {!editing && visible.length > 1 && <nav aria-label="Report sections" className={`${tabListClassName} flex-1 gap-2 border-border scrollbar-none`}>
        {ordered(visible).map((panel) => {
          const isActive = activeSection === panel.key;
          return <a key={panel.key} href={`#report-panel-${panel.key}`} aria-current={isActive ? "location" : undefined} onClick={() => setActiveSection(panel.key)}
            className={tabTriggerClassName(isActive, "px-3 text-[14px]")}>
            {REPORT_PANELS[panel.key].label}
          </a>;
        })}
      </nav>}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
      {editing ? <>
        <Button size="sm" variant="outline" onClick={reset}>Reset</Button>
        <Button size="sm" variant="outline" onClick={() => { setDraft(saved); setEditing(false); setMessage(""); }}>Cancel</Button>
        <Button size="sm" onClick={save}>Save layout</Button>
      </> : <Button size="sm" variant="outline" disabled={!storageKey} onClick={() => { setDraft(visible); setSelected(visible[0]?.key ?? null); setEditing(true); setMessage(""); }}>Customize reports</Button>}
      </div>
    </div>
    {message && <p role="status" className="rounded-lg border border-border bg-surface-white p-3 text-[14px] text-on-surface">{message}</p>}
    {editing ? <>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface-white p-4">
        <label className="flex flex-col gap-1 text-[14px] font-semibold text-on-surface">Selected panel
          <SearchableSelect value={selected ?? ""} onChange={(event) => setSelected(event.target.value as ReportPanelKey)} className="min-h-11 rounded-lg border border-border bg-surface-white px-3 font-normal">
            {draftVisible.map((panel) => <option key={panel.key} value={panel.key}>{REPORT_PANELS[panel.key].label}</option>)}
          </SearchableSelect>
        </label>
        <Button size="sm" variant="outline" disabled={selectedIndex <= 0} onClick={() => move(-1)}>Move earlier</Button>
        <Button size="sm" variant="outline" disabled={selectedIndex < 0 || selectedIndex >= draftVisible.length - 1} onClick={() => move(1)}>Move later</Button>
        <Button size="sm" variant="outline" disabled={selectedIndex < 0} onClick={() => changeSelected((p) => ({ ...p, w: p.w - 1 }))}>Narrower</Button>
        <Button size="sm" variant="outline" disabled={selectedIndex < 0} onClick={() => changeSelected((p) => ({ ...p, w: p.w + 1 }))}>Wider</Button>
        <Button size="sm" variant="outline" disabled={selectedIndex < 0} onClick={() => changeSelected((p) => ({ ...p, h: p.h - 1 }))}>Shorter</Button>
        <Button size="sm" variant="outline" disabled={selectedIndex < 0} onClick={() => changeSelected((p) => ({ ...p, h: p.h + 1 }))}>Taller</Button>
        {selected === "throughput" && <label className="flex flex-col gap-1 text-[14px] font-semibold text-on-surface">Chart format
          <SearchableSelect value={draftVisible[selectedIndex]?.format ?? "line"} onChange={(event) => {
            const format = event.target.value === "bar" ? "bar" : "line";
            setDraft(draftVisible.map((panel) => panel.key === "throughput" ? { ...panel, format } : panel));
          }} className="min-h-11 rounded-lg border border-border bg-surface-white px-3 font-normal"><option value="line">Line</option><option value="bar">Bar</option></SearchableSelect>
        </label>}
        <Button size="sm" variant="destructive" disabled={selectedIndex < 0 || draftVisible.length < 2} onClick={() => { const next = packReportPanels(draftVisible.filter((p) => p.key !== selected)); setDraft(next); setSelected(next[0]?.key ?? null); }}>Remove</Button>
        {remaining.length > 0 && <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-[14px] font-semibold text-on-surface">Add panel
            <SearchableSelect value={remaining.includes(addKey as ReportPanelKey) ? addKey : ""} onChange={(event) => setAddKey(event.target.value as ReportPanelKey)} className="min-h-11 rounded-lg border border-border bg-surface-white px-3 font-normal">
              <option value="">Choose a panel</option>{remaining.map((key) => <option key={key} value={key}>{REPORT_PANELS[key].label}</option>)}
            </SearchableSelect>
          </label>
          <Button size="sm" variant="outline" disabled={!remaining.includes(addKey as ReportPanelKey)} onClick={() => {
            if (!remaining.includes(addKey as ReportPanelKey)) return;
            const key = addKey as ReportPanelKey;
            setDraft(packReportPanels([...draftVisible, { key, x: 0, y: 0, w: REPORT_PANELS[key].defaultW, h: REPORT_PANELS[key].defaultH }]));
            setSelected(key); setAddKey("");
          }}>Add</Button>
        </div>}
      </div>
      <EditGrid layout={draftVisible} selected={selected} onSelect={setSelected} onChange={setDraft} />
    </> : <ReportThroughputFormatContext.Provider value={visible.find((panel) => panel.key === "throughput")?.format ?? "line"}>
      <PanelRows layout={visible} panels={panels} />
    </ReportThroughputFormatContext.Provider>}
  </div>;
}
