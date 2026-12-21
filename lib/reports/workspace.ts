export const REPORT_PANELS = {
  overview: { label: "Overview", minW: 4, defaultW: 12, defaultH: 3, financial: false },
  throughput: { label: "Movement throughput", minW: 4, defaultW: 8, defaultH: 6, financial: false },
  conformance: { label: "Delivery conformance", minW: 4, defaultW: 4, defaultH: 6, financial: false },
  heatmap: { label: "Activity heatmap", minW: 6, defaultW: 12, defaultH: 6, financial: false },
  vmi: { label: "VMI billing", minW: 6, defaultW: 12, defaultH: 6, financial: true },
  trading: { label: "Trading margin", minW: 6, defaultW: 12, defaultH: 6, financial: true },
  monetization: { label: "Inventory value & monetization", minW: 6, defaultW: 12, defaultH: 6, financial: true },
  archive: { label: "Report archive", minW: 6, defaultW: 12, defaultH: 5, financial: false },
} as const;

export type ReportPanelKey = keyof typeof REPORT_PANELS;
export type ReportPanelLayout = { key: ReportPanelKey; x: number; y: number; w: number; h: number; format?: "line" | "bar" };
export const REPORT_PANEL_KEYS = Object.keys(REPORT_PANELS) as ReportPanelKey[];
export const REPORT_MIN_H = 3;
export const REPORT_MAX_H = 12;

export function reportPanelAllowed(key: ReportPanelKey, canReadFinancial: boolean, available: readonly ReportPanelKey[]) {
  return available.includes(key) && (!REPORT_PANELS[key].financial || canReadFinancial);
}

/** Pack panels into rows after a keyboard move or size change. */
export function packReportPanels(panels: ReportPanelLayout[]): ReportPanelLayout[] {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return panels.map((panel) => {
    const w = Math.max(REPORT_PANELS[panel.key].minW, Math.min(12, panel.w));
    const h = Math.max(REPORT_MIN_H, Math.min(REPORT_MAX_H, panel.h));
    if (x + w > 12) { y += rowHeight; x = 0; rowHeight = 0; }
    const next = { ...panel, x, y, w, h };
    x += w;
    rowHeight = Math.max(rowHeight, h);
    return next;
  });
}

export function defaultReportPanels(available: readonly ReportPanelKey[], canReadFinancial: boolean): ReportPanelLayout[] {
  return packReportPanels(REPORT_PANEL_KEYS.filter((key) => reportPanelAllowed(key, canReadFinancial, available)).map((key) => ({
    key, x: 0, y: 0, w: REPORT_PANELS[key].defaultW, h: REPORT_PANELS[key].defaultH,
  })));
}

/** Reject malformed or overlapping layouts and remove panels no longer permitted. */
export function parseReportPanels(value: unknown, available: readonly ReportPanelKey[], canReadFinancial: boolean): ReportPanelLayout[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > REPORT_PANEL_KEYS.length) return null;
  const result: ReportPanelLayout[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || !REPORT_PANEL_KEYS.includes(entry.key)) return null;
    const { key, x, y, w, h, format } = entry as ReportPanelLayout;
    if (format !== undefined && (key !== "throughput" || (format !== "line" && format !== "bar"))) return null;
    if (result.some((panel) => panel.key === key) || ![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 || y > 100 || w < REPORT_PANELS[key].minW || x + w > 12 || h < REPORT_MIN_H || h > REPORT_MAX_H) return null;
    if (result.some((other) => x < other.x + other.w && x + w > other.x && y < other.y + other.h && y + h > other.y)) return null;
    result.push({ key, x, y, w, h, ...(format ? { format } : {}) });
  }
  const permitted = result.filter((panel) => reportPanelAllowed(panel.key, canReadFinancial, available));
  return permitted.length ? permitted : null;
}

export function reportWorkspaceStorageKey(accountId: string) {
  return `dyna-serv:reports-workspace:v1:${accountId}`;
}
