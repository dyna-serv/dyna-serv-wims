"use client";

import Link from "next/link";
import { AlertTriangle, ArrowUpRight, ClipboardCheck, ClipboardList, PackageCheck, ShieldCheck } from "@/components/ui/icons";
import styles from "./ProductivityWidget.module.css";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardProductivity, ProductivityLink, ProductivitySource } from "@/lib/dashboard/productivity";
import type { WidgetKey } from "@/lib/dashboard/config";

const number = new Intl.NumberFormat("en-US");
const time = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const formatTime = (value: Date | string) => time.format(new Date(value));

function State({ state }: { state: ProductivitySource<unknown>["state"] }) {
  return <p className="text-[14px] leading-5 text-text-grey">{state === "forbidden" ? "Not available for your access." : state === "empty" ? "No matching records." : "Data is unavailable. Refresh the dashboard to try again."}</p>;
}

function Links({ title, source, compact = false }: { title: string; source: ProductivitySource<ProductivityLink[]>; compact?: boolean }) {
  if (source.state === "forbidden") return null;
  const AlertIcon = title === "Low stock" ? AlertTriangle : title === "Overdue approvals" ? ShieldCheck : ClipboardCheck;
  const tone = title === "Low stock" ? "text-status-pending bg-status-pending/10" : title === "Overdue approvals" ? "text-status-held bg-status-held/10" : "text-primary bg-primary/8";
  if (compact) return <div className="min-w-0 border-b border-border/70 py-1 last:border-b-0">
    <h3 className="flex min-h-8 items-center gap-2 text-[14px] font-semibold leading-5 text-on-surface"><span className={`flex h-6 w-6 items-center justify-center rounded-md ${tone}`}><AlertIcon size={14} aria-hidden="true" /></span>{title}</h3>
    {source.state !== "ready" || !source.data?.length ? <State state={source.state} /> :
      <ul className="divide-y divide-border">{source.data.map((item) => <li key={item.id}>
        <Link href={item.href} className="group flex min-h-9 items-center justify-between gap-2 rounded-md px-1 text-[14px] leading-5 text-text-primary transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-navy"><span className="min-w-0 truncate">{item.label}</span><ArrowUpRight size={14} aria-hidden="true" className="shrink-0 text-text-grey" /></Link>
      </li>)}</ul>}
  </div>;
  return <div className={`${styles.workQueueCard} space-y-1`}>
    <h3 className="flex min-h-9 items-center gap-2 text-[14px] font-semibold leading-5 text-on-surface"><span className={`flex h-7 w-7 items-center justify-center rounded-lg ${tone}`}><AlertIcon size={16} aria-hidden="true" /></span>{title}</h3>
    {source.state !== "ready" || !source.data?.length ? <State state={source.state} /> :
      <ul className="divide-y divide-border">{source.data.map((item) => <li key={item.id}>
        <Link href={item.href} className="group flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 text-[14px] leading-5 text-text-primary transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-navy"><span className="min-w-0 truncate">{item.label}</span><ArrowUpRight size={15} aria-hidden="true" className="shrink-0 text-text-grey transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></Link>
      </li>)}</ul>}
  </div>;
}

type WorkQueueKey = "Approvals" | "Inspections" | "Open inspections" | "Receiving discrepancies" | "Pick lists";
const WORK_QUEUE_META: Record<WorkQueueKey, { Icon: typeof ShieldCheck; detail: string; tone: string }> = {
  Approvals: { Icon: ShieldCheck, detail: "Awaiting review", tone: "text-status-held bg-status-held/10" },
  Inspections: { Icon: ClipboardCheck, detail: "Open inspections", tone: "text-primary bg-primary/8" },
  "Open inspections": { Icon: ClipboardCheck, detail: "Open inspections", tone: "text-primary bg-primary/8" },
  "Receiving discrepancies": { Icon: PackageCheck, detail: "Needs reconciliation", tone: "text-status-pending bg-status-pending/10" },
  "Pick lists": { Icon: ClipboardList, detail: "Active pick lists", tone: "text-secondary bg-secondary/10" },
};

function Queue({ title, source }: { title: WorkQueueKey; source: DashboardProductivity["queue"]["approvals"] }) {
  if (source.state === "forbidden") return null;
  const { Icon, detail, tone } = WORK_QUEUE_META[title];
  return <div className={`${styles.workQueueCard} space-y-1`}>
    <div className="flex min-h-14 min-w-0 items-center gap-2">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={19} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h3 className={`${styles.workQueueHeading} text-[14px] font-semibold leading-5 text-on-surface`}>{title}</h3>
        <p className="text-[12px] leading-4 text-text-grey">{detail}</p>
      </div>
      <span aria-label={source.data ? `${source.data.total} ${title.toLowerCase()}` : `${title} count unavailable`}
        className="shrink-0 font-heading text-[24px] font-bold leading-8 tabular-nums text-heading">
        {source.data ? number.format(source.data.total) : "—"}
      </span>
    </div>
    {source.data?.items.length ? <ul className="divide-y divide-border border-t border-border pt-1">{source.data.items.slice(0, 2).map((item) => <li key={item.id}>
      <Link href={item.href} className="group flex min-h-10 items-center justify-between gap-2 rounded-lg px-2 text-[12px] leading-4 text-text-primary transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-navy"><span className="min-w-0 truncate">{item.label}</span><ArrowUpRight size={14} aria-hidden="true" className="shrink-0 text-text-grey group-hover:text-primary" /></Link>
    </li>)}</ul> : <State state={source.state} />}
  </div>;
}

export function ProductivityWidget({ widgetKey, title, data, period = "today", compact = false }: {
  widgetKey: WidgetKey;
  title: string;
  data?: DashboardProductivity;
  period?: string;
  compact?: boolean;
}) {
  let content: React.ReactNode = <State state="unavailable" />;
  if (data) {
    switch (widgetKey) {
      case "work-queue":
        content = Object.values(data.queue).every((source) => source.state === "forbidden") ? <State state="forbidden" /> : <div data-testid="current-work-grid" className={styles.currentWorkGrid}>
          <Queue title="Approvals" source={data.queue.approvals} />
          <Queue title="Inspections" source={data.queue.inspections} />
          <Queue title="Receiving discrepancies" source={data.queue.discrepancies} />
          <Queue title="Pick lists" source={data.queue.picks} />
        </div>;
        break;
      case "inspection-queue":
        content = <Queue title="Open inspections" source={data.queue.inspections} />;
        break;
      case "actionable-alerts":
        content = [data.alerts.lowStock, data.alerts.overdueApprovals].every((source) => source.state === "forbidden") ? <State state="forbidden" /> : <div data-testid="needs-attention-list" className={`grid ${compact ? "gap-0" : "gap-3"}`}>
          <Links title="Low stock" source={data.alerts.lowStock} compact={compact} />
          <Links title="Overdue approvals" source={data.alerts.overdueApprovals} compact={compact} />
        </div>;
        break;
      case "shift-summary":
        content = <div className="space-y-3">
          {data.shiftBounds && <p className="text-[14px] leading-5 text-text-grey">{formatTime(data.shiftBounds.start)} – {formatTime(data.shiftBounds.end)} · Manila time</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {([["Confirmed receiving documents", data.summary.receiving], ["Dispatched commitments", data.summary.outgoing]] as const).map(([label, source]) =>
              <div key={label} className="rounded-lg bg-surface-light-grey p-3">
                <p className="text-[14px] leading-5 text-text-grey">{label}</p>
                {source.data === null ? <State state={source.state} /> : <p className="text-[24px] font-semibold leading-8 tabular-nums text-brand-navy">{number.format(source.data)}</p>}
              </div>)}
          </div>
          <p className="text-[14px] font-semibold leading-5">Unresolved work · as of {formatTime(data.bounds.asOf)}</p>
          <ul className="text-[14px] leading-5 text-text-grey">{Object.entries(data.summary.unresolved).filter(([, value]) => value !== null).map(([key, value]) =>
            <li key={key}>{key[0].toUpperCase() + key.slice(1)} · {number.format(value!)}</li>)}</ul>
        </div>;
        break;
      case "period-comparison": {
        const rows = ([["Receiving documents", data.comparison.receiving], ["Outgoing commitments", data.comparison.outgoing]] as const)
          .filter(([, source]) => source.data !== null)
          .map(([label, source]) => ({ label, current: source.data!.current, previous: source.data!.previous }));
        content = <div className="space-y-3">
          <p className="text-[14px] leading-5 text-text-grey">{period === "week" ? "This week vs last week" : "Today vs yesterday"} · equal elapsed time, Manila</p>
          <p className="text-[14px] leading-5 text-text-grey">Current {formatTime(data.bounds.currentStart)} – {formatTime(data.bounds.currentEnd)}<br />Previous {formatTime(data.bounds.previousStart)} – {formatTime(data.bounds.previousEnd)}</p>
          {rows.length > 0 && <>
            <div className="h-48 w-full min-w-0" aria-hidden="true"><ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} />
                <YAxis allowDecimals={false} width={40} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} />
                <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
                <Bar isAnimationActive={false} dataKey="current" name="Current" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar isAnimationActive={false} dataKey="previous" name="Previous" fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer></div>
            <div className="flex flex-wrap gap-4 text-[12px] font-semibold text-text-grey" aria-label="Chart series">
              <span className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-brand-navy" />Current</span>
              <span className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-slate-400" />Previous</span>
            </div>
            <ul className="text-[14px] leading-5 text-text-grey">{rows.map((row) => <li key={row.label}>{row.label} · {number.format(row.current)} current / {number.format(row.previous)} previous</li>)}</ul>
          </>}
          {([data.comparison.receiving, data.comparison.outgoing].some((source) => source.state === "unavailable")) && <State state="unavailable" />}
        </div>;
        break;
      }
      case "inventory-aging": {
        const source = data.warehouse.aging;
        content = source.state === "ready" && source.data?.length ? <div className="space-y-2">
          <p className="text-[14px] leading-5 text-text-grey">Lots with remaining stock, by first receipt age</p>
          <div className="h-48 w-full min-w-0" aria-hidden="true"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={source.data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} />
              <YAxis allowDecimals={false} width={40} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} />
              <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
              <Bar isAnimationActive={false} dataKey="lotCount" name="Lots" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer></div>
          <ul className="text-[14px] leading-5 text-text-grey">{source.data.map((row) => <li key={row.label}>{row.label} · {number.format(row.lotCount)} lots</li>)}</ul>
        </div> : <State state={source.state} />;
        break;
      }
      case "stock-count-progress": {
        const source = data.warehouse.stockCounts;
        content = source.state === "ready" && source.data?.length ? <ul className="space-y-3">{source.data.map((row) => <li key={row.id}>
          <Link href={row.href} className="text-[14px] font-semibold text-brand-navy hover:underline">{row.label}</Link>
          <p className="text-[14px] leading-5 text-text-grey">{number.format(row.counted)} of {number.format(row.total)} lines counted</p>
          <progress className="w-full" value={row.counted} max={Math.max(1, row.total)} aria-label={`${row.label} count progress`} />
        </li>)}</ul> : <State state={source.state} />;
        break;
      }
    }
  }
  const compactWidget = widgetKey === "work-queue" || widgetKey === "actionable-alerts";
  return <section data-dashboard-widget={widgetKey} className={`flex ${compactWidget ? "" : "h-full"} min-w-0 flex-col ${compact ? "gap-1 p-2 sm:p-2" : compactWidget ? "gap-3 p-3 sm:p-3" : "gap-3 p-3 sm:p-4"} rounded-xl border border-border bg-surface-white shadow-elevation-1 ${widgetKey === "work-queue" ? styles.workQueueWidget : ""}`}>
    <h2 className="font-body text-[14px] font-semibold leading-5 text-on-surface">{title}</h2>
    {content}
  </section>;
}
