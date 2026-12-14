import { WIDGET_FILTER_FIELDS, type DashboardWidget, type WidgetKey } from "./config";

export type DashboardDateRange = "today" | "7d" | "30d" | "90d" | "month_to_date";
export type DashboardInventoryModel = "vmi" | "trading" | "supplies" | "all";

export type DashboardWidgetFilters = {
  dateRange?: DashboardDateRange;
  timeZone?: string;
  locationId?: string;
  organizationId?: string;
  inventoryModel?: DashboardInventoryModel;
  recordLimit?: number;
  sortOrder?: "newest" | "oldest";
};

export type DashboardFilterOptions = {
  locations: Array<{ id: string; label: string }>;
  organizations: Array<{ id: string; name: string }>;
  canChooseLocation: boolean;
  canChooseOrganization: boolean;
  locationOptionsUnavailable?: boolean;
  organizationOptionsUnavailable?: boolean;
};

function zonedStartOfDay(year: number, month: number, day: number, timeZone: string): Date {
  const desiredUtc = Date.UTC(year, month - 1, day);
  let instant = desiredUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    }).formatToParts(new Date(instant));
    const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value ?? 0);
    const representedUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
    instant += desiredUtc - representedUtc;
  }
  return new Date(instant);
}

export function dashboardDateRangeStart(range: DashboardDateRange | undefined, now = new Date(), timeZone = "UTC"): Date | undefined {
  if (!range) return undefined;
  const dateParts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const year = Number(dateParts.find((part) => part.type === "year")?.value);
  const month = Number(dateParts.find((part) => part.type === "month")?.value);
  const day = Number(dateParts.find((part) => part.type === "day")?.value);
  const calendarDay = new Date(Date.UTC(year, month - 1, range === "month_to_date" ? 1 : day));
  if (range === "today" || range === "month_to_date") return zonedStartOfDay(calendarDay.getUTCFullYear(), calendarDay.getUTCMonth() + 1, calendarDay.getUTCDate(), timeZone);
  const days = range === "7d" ? 6 : range === "30d" ? 29 : 89;
  calendarDay.setUTCDate(calendarDay.getUTCDate() - days);
  return zonedStartOfDay(calendarDay.getUTCFullYear(), calendarDay.getUTCMonth() + 1, calendarDay.getUTCDate(), timeZone);
}

export function dashboardLast12MonthsStart(now = new Date(), timeZone = "UTC"): Date {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric" }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const previousYearMonth = new Date(Date.UTC(year, month - 12, 1));
  return zonedStartOfDay(previousYearMonth.getUTCFullYear(), previousYearMonth.getUTCMonth() + 1, 1, timeZone);
}

export function dashboardWidgetFilters(widget: DashboardWidget): DashboardWidgetFilters {
  const settings = widget.settings;
  return {
    ...(settings.dateRange ? { dateRange: settings.dateRange as DashboardDateRange } : {}),
    ...(settings.locationId ? { locationId: settings.locationId as string } : {}),
    ...(settings.organizationId ? { organizationId: settings.organizationId as string } : {}),
    ...(settings.inventoryModel ? { inventoryModel: settings.inventoryModel as DashboardInventoryModel } : {}),
    ...(settings.recordLimit ? { recordLimit: Math.max(1, Math.min(50, Number(settings.recordLimit))) } : {}),
    ...(settings.sortOrder ? { sortOrder: settings.sortOrder as "newest" | "oldest" } : {}),
  };
}

export function isDashboardFilterOptionValid(
  widgetKey: WidgetKey,
  field: "locationId" | "organizationId",
  value: string | undefined,
  options: DashboardFilterOptions,
): boolean {
  if (!value) return true;
  if (!WIDGET_FILTER_FIELDS[widgetKey]?.includes(field)) return false;
  if (field === "locationId") return options.canChooseLocation && options.locations.some((option) => option.id === value);
  return options.canChooseOrganization && options.organizations.some((option) => option.id === value);
}
