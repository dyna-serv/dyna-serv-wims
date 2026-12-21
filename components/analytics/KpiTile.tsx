import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import type { Trend } from "./types";
import { trendClass, trendLabel, trendSymbol } from "./utils";

export type KpiTileAccent = "royal-blue" | "available" | "pending" | "navy" | "red" | "neutral";

const accentClass: Record<KpiTileAccent, string> = {
  "royal-blue": "bg-blue-50 text-brand-royal-blue border border-blue-100",
  available: "bg-emerald-50 text-status-available border border-emerald-100",
  pending: "bg-amber-50 text-amber-600 border border-amber-100",
  navy: "bg-slate-100 text-brand-navy border border-slate-200",
  red: "bg-rose-50 text-brand-red border border-rose-100",
  neutral: "bg-slate-100 text-slate-600 border border-slate-200",
};

export type KpiTileProps = {
  label: string;
  value: number | string;
  trend: Trend;
  comparisonLabel: string;
  icon: ReactNode;
  accent: KpiTileAccent;
  linkTo?: string;
};

export function KpiTile({ label, value, trend, comparisonLabel, icon, accent, linkTo }: KpiTileProps) {
  const ariaLabel = `${label}: ${value}, ${trendLabel(trend)} vs ${comparisonLabel}`;
  const tileClass =
    "flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface-white p-4 transition-colors duration-150 hover:border-brand-navy/40 motion-reduce:transition-none";

  const inner = (
    <Fragment>
      <div
        aria-hidden="true"
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${accentClass[accent]}`}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-heading text-[24px] font-semibold tabular-nums text-on-surface leading-7">{value}</div>
        <div className="mt-1 wrap-break-word text-[14px] font-medium leading-5 text-text-grey">
          {label}
        </div>
        <div className={`mt-1 flex items-center gap-1 font-label text-[14px] leading-5 font-medium ${trendClass(trend.direction)}`}>
          <span aria-hidden="true">{trendSymbol(trend.direction)}</span>
          <span>{trend.direction === "flat" ? `No change vs ${comparisonLabel}` : `${trend.pct}% vs ${comparisonLabel}`}</span>
        </div>
      </div>
    </Fragment>
  );

  return linkTo ? (
    <Link
      href={linkTo}
      aria-label={ariaLabel}
      className={`${tileClass} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy`}
    >
      {inner}
    </Link>
  ) : (
    <div aria-label={ariaLabel} className={tileClass}>
      {inner}
    </div>
  );
}
