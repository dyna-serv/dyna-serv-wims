"use client";

import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "@/components/analytics/chart-primitives";
import { ChartFrame } from "@/components/analytics/ChartFrame";
import { ChartState } from "@/components/analytics/ChartState";
import { useReducedMotion } from "@/components/analytics/useReducedMotion";
import { Boxes, ClipboardList, Layers, PackageCheck } from "@/components/ui/icons";
import type { DashboardKpiData, DashboardOverviewCounts, DailyMovementDatum, LocationOccupancyDatum } from "./types";
import { LocationOccupancyChart } from "./LocationOccupancyChart";

type DateHorizon = "Today" | "7D" | "30D MTD" | "90D QTD" | "Custom";

interface OverviewDashboardInsightsProps {
  dateHorizon: DateHorizon;
  todayDateKey: string;
  hasReportingAccess: boolean;
  hasReceivingAccess: boolean;
  hasPickListAccess: boolean;
  kpis?: DashboardKpiData;
  counts?: DashboardOverviewCounts;
  movementData?: DailyMovementDatum[];
  occupancyData?: LocationOccupancyDatum[];
}

function dayFromKey(key: string): Date {
  return new Date(`${key}T12:00:00.000Z`);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function selectedStart(horizon: DateHorizon, todayKey: string): string {
  const today = dayFromKey(todayKey);
  if (horizon === "Today") return todayKey;
  if (horizon === "30D MTD") {
    return `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}-01`;
  }
  if (horizon === "90D QTD") {
    const quarterMonth = Math.floor(today.getUTCMonth() / 3) * 3 + 1;
    return `${today.getUTCFullYear()}-${String(quarterMonth).padStart(2, "0")}-01`;
  }
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - (horizon === "7D" ? 6 : 89));
  return dateKey(start);
}

function movementGroups(
  data: DailyMovementDatum[],
  horizon: DateHorizon,
  todayKey: string,
): Array<DailyMovementDatum & { label: string }> {
  const start = selectedStart(horizon, todayKey);
  const selected = data.filter((row) => row.date >= start && row.date <= todayKey);
  const granularity = horizon === "Today" || horizon === "7D"
    ? "day"
    : horizon === "30D MTD"
      ? "week"
      : "month";
  const groups = new Map<string, DailyMovementDatum>();

  for (const row of selected) {
    const day = dayFromKey(row.date);
    let key = row.date;
    if (granularity === "week") {
      day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
      key = dateKey(day);
    } else if (granularity === "month") {
      key = row.date.slice(0, 7);
    }
    const current = groups.get(key) ?? { date: key, inbound: 0, outbound: 0 };
    current.inbound += row.inbound;
    current.outbound += row.outbound;
    groups.set(key, current);
  }

  const labelFormat = new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: granularity === "month" ? undefined : "numeric",
    timeZone: "UTC",
  });
  return [...groups.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((row) => ({
      ...row,
      label: labelFormat.format(dayFromKey(granularity === "month" ? `${row.date}-01` : row.date)),
    }));
}

function SummaryCard({
  label,
  value,
  detail,
  icon,
  iconClass,
}: {
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
  iconClass: string;
}) {
  return (
    <article className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface p-3 shadow-elevation-1 sm:p-4">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-background ${iconClass}`} aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <h3 className="truncate font-label text-[12px] font-semibold leading-4 text-text-secondary">{label}</h3>
        <p className="mt-1 font-body text-[24px] font-semibold leading-7 tabular-nums text-brand-navy">{value}</p>
        <p className="mt-0.5 text-[11px] leading-4 text-text-secondary">{detail}</p>
      </div>
    </article>
  );
}

export function OverviewDashboardInsights({
  dateHorizon,
  todayDateKey,
  hasReportingAccess,
  hasReceivingAccess,
  hasPickListAccess,
  kpis,
  counts,
  movementData,
  occupancyData,
}: OverviewDashboardInsightsProps) {
  const reducedMotion = useReducedMotion();
  const summary = kpis?.inventoryPosition;
  const queueCounts = kpis?.floorQueues;
  const number = (value: number | null | undefined) => value === null || value === undefined ? "—" : value.toLocaleString("en-PH");
  const unavailableDetail = hasReportingAccess ? "Data unavailable" : "Not available for this account";
  const availableCartons = hasReportingAccess ? number(summary?.totalBoxes) : "—";
  const activePallets = hasReportingAccess ? number(counts?.activePallets) : "—";
  const pendingReceiving = hasReportingAccess && hasReceivingAccess
    ? number(queueCounts?.pendingReceivingWrrs)
    : "—";
  const pendingDispatch = hasReportingAccess && hasPickListAccess
    ? number(counts?.pendingDispatchPickLists)
    : "—";
  const unavailableOrPermission = (allowed: boolean, loaded: boolean, available: boolean) =>
    !allowed ? "Not available for this account" : !loaded ? "Data unavailable" : !available ? "Not available for this account" : undefined;
  const stockDetail = unavailableOrPermission(hasReportingAccess, Boolean(kpis), Boolean(summary));
  const palletDetail = unavailableOrPermission(hasReportingAccess, counts !== undefined, counts !== undefined);
  const receivingDetail = unavailableOrPermission(hasReportingAccess && hasReceivingAccess, Boolean(kpis), Boolean(queueCounts));
  const dispatchDetail = unavailableOrPermission(hasReportingAccess && hasPickListAccess, counts !== undefined, counts?.pendingDispatchPickLists != null);

  const groups = movementData ? movementGroups(movementData, dateHorizon, todayDateKey) : [];
  const granularityLabel = dateHorizon === "Today" || dateHorizon === "7D"
    ? "daily"
    : dateHorizon === "30D MTD"
      ? "weekly"
      : "monthly";
  const rangeLabel = dateHorizon === "Custom" ? "last 90 days" : dateHorizon;
  const numberFormat = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 0 });

  return (
    <section className="space-y-4" aria-label="Warehouse overview summary and visualizations">
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Total Available Stock" value={availableCartons} detail={stockDetail ?? "Available cartons"} icon={<Boxes size={20} />} iconClass="text-brand-navy" />
        <SummaryCard label="Active Pallets" value={activePallets} detail={palletDetail ?? "Pallets with cartons remaining"} icon={<Layers size={20} />} iconClass="text-primary" />
        <SummaryCard label="Pending Receiving" value={pendingReceiving} detail={receivingDetail ?? "Incomplete WRRs"} icon={<PackageCheck size={20} />} iconClass="text-status-pending" />
        <SummaryCard label="Pending Dispatch" value={pendingDispatch} detail={dispatchDetail ?? "Awaiting physical dispatch"} icon={<ClipboardList size={20} />} iconClass="text-status-available" />
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
        <ChartFrame
          title="Inventory Movement"
          description={`Completed receiving and dispatch ledger quantities, grouped ${granularityLabel} for ${rangeLabel}. Values use inventory transaction quantity.`}
        >
          {!hasReportingAccess || movementData === undefined ? (
            <ChartState kind="unavailable" title="Movement data is unavailable" description="Choose Refresh from Actions to try again, or check your access." />
          ) : groups.length === 0 ? (
            <ChartState kind="empty" title="No completed movements in this range" description="Receiving and dispatch appear here after inventory movement is recorded." />
          ) : (
            <div className="mt-2 h-60 min-w-0 sm:h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={groups} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-border)" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-secondary)", fontSize: 12 }} minTickGap={18} />
                  <YAxis axisLine={false} tickLine={false} width={42} tick={{ fill: "var(--color-text-secondary)", fontSize: 12 }} />
                  <Tooltip
                    formatter={(value, name) => [`${numberFormat.format(Number(value))} ledger units`, String(name)]}
                    contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  <Bar isAnimationActive={!reducedMotion} animationDuration={400} dataKey="inbound" name="Receiving" fill="var(--color-brand-navy)" radius={[3, 3, 0, 0]} maxBarSize={28} />
                  <Bar isAnimationActive={!reducedMotion} animationDuration={400} dataKey="outbound" name="Dispatch" fill="var(--color-primary)" radius={[3, 3, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
              <table className="sr-only">
                <caption>Inventory movement grouped {granularityLabel} for {rangeLabel}, using inventory transaction quantity</caption>
                <thead><tr><th scope="col">Period</th><th scope="col">Receiving ledger quantity</th><th scope="col">Dispatch ledger quantity</th></tr></thead>
                <tbody>{groups.map((row) => <tr key={row.date}><th scope="row">{row.label}</th><td>{row.inbound}</td><td>{row.outbound}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </ChartFrame>

        <LocationOccupancyChart initialData={hasReportingAccess ? occupancyData : undefined} showCapacityProgress />
      </div>
      {hasReportingAccess && occupancyData && <table className="sr-only">
        <caption>Warehouse capacity by zone, in cubic meters</caption>
        <thead><tr><th scope="col">Zone</th><th scope="col">Used capacity</th><th scope="col">Total capacity</th></tr></thead>
        <tbody>{occupancyData.map((zone) => <tr key={zone.name}><th scope="row">{zone.name}</th><td>{zone.cbmUsed}</td><td>{zone.cbmTotal}</td></tr>)}</tbody>
      </table>}
      {!hasReportingAccess && <p className="sr-only" role="status">{unavailableDetail}</p>}
    </section>
  );
}
