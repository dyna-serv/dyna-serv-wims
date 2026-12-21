export type ReportInterval = "daily" | "weekly" | "monthly";
export type ReportFlow = "all" | "vmi" | "trading" | "supplies";
export type ReportRange = { from: string; to: string; interval: ReportInterval; flow: ReportFlow };

function validDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function reportRangeFromParams(params: { from?: string; to?: string; interval?: string; flow?: string }, now = new Date()): ReportRange {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => today.find((item) => item.type === name)?.value ?? "";
  const to = `${part("year")}-${part("month")}-${part("day")}`;
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 29);
  const defaultRange: ReportRange = { from: start.toISOString().slice(0, 10), to, interval: "daily", flow: "all" };
  const interval = params.interval === "weekly" || params.interval === "monthly" ? params.interval : "daily";
  const flow = params.flow === "vmi" || params.flow === "trading" || params.flow === "supplies" ? params.flow : "all";
  if (!validDate(params.from) || !validDate(params.to)) return { ...defaultRange, interval, flow };
  const days = (Date.parse(params.to) - Date.parse(params.from)) / 86_400_000;
  if (days < 0 || days > 365) return { ...defaultRange, interval, flow };
  return { from: params.from, to: params.to, interval, flow };
}

export function reportRangeInstants(range: ReportRange) {
  return { startDate: new Date(`${range.from}T00:00:00+08:00`), endDate: new Date(new Date(`${range.to}T00:00:00+08:00`).valueOf() + 86_400_000 - 1) };
}

export function previousReportRange(range: ReportRange): ReportRange {
  const { startDate, endDate } = reportRangeInstants(range);
  const durationMs = endDate.valueOf() - startDate.valueOf() + 1;
  const previousStart = new Date(startDate.valueOf() - durationMs);
  const previousEnd = new Date(startDate.valueOf() - 1);
  const date = (value: Date) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(value);
  return { from: date(previousStart), to: date(previousEnd), interval: range.interval, flow: range.flow };
}

export function reportFilterStorageKey(accountId: string) {
  return `dyna-serv:reports-filters:v1:${accountId}`;
}

export function parseSavedReportRange(value: unknown): ReportRange | null {
  if (!value || typeof value !== "object") return null;
  const { from, to, interval, flow } = value as Record<string, unknown>;
  if (typeof from !== "string" || typeof to !== "string" || !validDate(from) || !validDate(to)) return null;
  if (interval !== "daily" && interval !== "weekly" && interval !== "monthly") return null;
  if (flow !== "all" && flow !== "vmi" && flow !== "trading" && flow !== "supplies") return null;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days >= 0 && days <= 365 ? { from, to, interval, flow } : null;
}
