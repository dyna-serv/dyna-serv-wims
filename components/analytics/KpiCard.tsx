import Link from "next/link";
import type { ReactNode } from "react";
import type { StatusToken, Trend } from "./types";
import { trendClass, trendLabel, trendSymbol } from "./utils";

// ui-ux-design-plan.md §1.1a: brand/structural colors (brand-royal-blue
// included) are never text color. DonutChart.tsx's `stroke-brand-royal-blue/50`
// for "expired" is a legitimate chart-mark use of that same token (§12's
// exception) and stays as-is — this is specifically about the KPI figure's
// *text* color, which has no such exception. "expired" is treated as
// held-equivalent severity here, matching inventory/page.tsx's existing
// STATUS_CLASSES mapping (expired -> status-held).
const valueClass: Record<StatusToken, string> = {
  available: "text-status-available",
  pending: "text-status-pending",
  held: "text-status-held",
  neutral: "text-status-neutral",
  expired: "text-status-held",
};

export type KpiCardProps = {
  label: string;
  value: number | string;
  trend: Trend;
  comparisonLabel: string;
  icon: ReactNode;
  statusColor?: StatusToken;
  linkTo?: string;
};

export function KpiCard({ label, value, trend, comparisonLabel, icon, statusColor, linkTo }: KpiCardProps) {
  const ariaLabel = `${label}: ${value}, ${trendLabel(trend)} vs ${comparisonLabel}`;
  const content = (
    <div
      aria-label={ariaLabel}
      className="group min-w-0 rounded-xl border border-border bg-surface-white p-4 transition-colors duration-150 hover:border-brand-navy/40 motion-reduce:transition-none focus-within:ring-2 focus-within:ring-brand-navy"
    >
      <div className="mb-4 flex items-center text-brand-navy" aria-hidden="true">{icon}</div>
      <div className={`wrap-break-word font-heading text-[24px] leading-7 font-semibold tabular-nums ${statusColor ? valueClass[statusColor] : "text-on-surface"}`}>
        {value}
      </div>
      <div className="mt-2 wrap-break-word font-label text-[14px] leading-5 font-medium text-text-grey">{label}</div>
      <div className={`mt-3 flex items-center gap-2 font-label text-[14px] leading-5 font-medium ${trendClass(trend.direction)}`}>
        <span aria-hidden="true" className="text-body-lg">{trendSymbol(trend.direction)}</span>
        <span>{trend.direction === "flat" ? `No change vs ${comparisonLabel}` : `${trend.pct}% ${trend.direction === "up" ? "increase" : "decrease"} vs ${comparisonLabel}`}</span>
      </div>
    </div>
  );
  return linkTo ? <Link href={linkTo} className="block focus:outline-hidden">{content}</Link> : content;
}
