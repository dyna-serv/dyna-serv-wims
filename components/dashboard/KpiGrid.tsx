"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  CircleCheck,
  Layers,
  Lock,
  PackageCheck,
} from "@/components/ui/icons";
import type { DashboardKpiData } from "./types";

interface KpiGridProps {
  data: DashboardKpiData;
  title?: string;
  hasReceivingAccess?: boolean;
  hasPickListAccess?: boolean;
  onFilterStockHealth?: (filter: "all" | "low_stock" | "held") => void;
  activeStockFilter?: "all" | "low_stock" | "held";
}

const cardClass = "min-w-0 rounded-xl border border-border bg-surface-white p-4";
const metricClass = "font-body text-[24px] leading-7 font-semibold tabular-nums text-brand-navy";

export function KpiGrid({
  data,
  title,
  hasReceivingAccess = false,
  hasPickListAccess = false,
  onFilterStockHealth,
  activeStockFilter = "all",
}: KpiGridProps) {
  const { floorQueues, stockHealth, inventoryPosition } = data;

  return (
    <section aria-label={title ?? "Warehouse operations summary"} className="space-y-4">
      {title && <h2 className="font-body text-[16px] leading-5 font-semibold text-on-surface">{title}</h2>}
      {(hasReceivingAccess || hasPickListAccess) && (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          {hasReceivingAccess && (
            <Link
              href="/receiving"
              className={`${cardClass} group flex min-h-32 flex-col justify-between gap-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex min-h-8 items-center gap-2 rounded-full bg-surface-light-grey px-3 font-label text-label font-bold text-brand-navy">
                  <PackageCheck size={16} aria-hidden="true" /> Receiving
                </span>
                <span className={metricClass}>{floorQueues.pendingReceivingWrrs.toLocaleString()}</span>
              </div>
              <span className="flex items-center justify-between gap-2 font-body text-body-sm text-text-grey">
                Pending receiving work
                <ArrowRight size={16} className="shrink-0 text-brand-navy transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          )}
          {hasPickListAccess && (
            <Link
              href="/outgoing"
              className={`${cardClass} group flex min-h-32 flex-col justify-between gap-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex min-h-8 items-center gap-2 rounded-full bg-surface-light-grey px-3 font-label text-label font-bold text-brand-navy">
                  <ClipboardList size={16} aria-hidden="true" /> Pick Lists
                </span>
                <span className={metricClass}>{floorQueues.activePickLists.toLocaleString()}</span>
              </div>
              <span className="flex items-center justify-between gap-2 font-body text-body-sm text-text-grey">
                Active floor work
                <ArrowRight size={16} className="shrink-0 text-brand-navy transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          )}
        </div>
      )}

      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <button
          type="button"
          aria-pressed={activeStockFilter === "low_stock"}
          onClick={() => onFilterStockHealth?.(activeStockFilter === "low_stock" ? "all" : "low_stock")}
          className={`${cardClass} flex min-h-20 items-center justify-between gap-3 text-left hover:border-brand-navy/40 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <AlertTriangle size={18} className="shrink-0 text-status-held" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-label text-label font-bold text-on-surface">Low stock</span>
              <span className="block font-body text-body-sm text-text-grey">At or below reorder level</span>
            </span>
          </span>
          <span className="shrink-0 font-body text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">{stockHealth.lowStockCount.toLocaleString()}</span>
        </button>

        <button
          type="button"
          aria-pressed={activeStockFilter === "held"}
          onClick={() => onFilterStockHealth?.(activeStockFilter === "held" ? "all" : "held")}
          className={`${cardClass} flex min-h-20 items-center justify-between gap-3 text-left hover:border-brand-navy/40 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <Lock size={18} className="shrink-0 text-status-held" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-label text-label font-bold text-on-surface">Held lots</span>
              <span className="block font-body text-body-sm text-text-grey">Quarantined inventory</span>
            </span>
          </span>
          <span className="shrink-0 font-body text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">{stockHealth.heldLotsCount.toLocaleString()}</span>
        </button>

        <div className={`${cardClass} flex min-h-20 items-center justify-between gap-3`}>
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-light-grey text-brand-navy" aria-hidden="true"><CircleCheck size={18} /></span>
            <span className="min-w-0">
              <span className="block font-label text-label font-bold text-on-surface">Inspection pass rate</span>
              <span className="block font-body text-body-sm text-text-grey">Recorded inspections</span>
            </span>
          </span>
          <span className="shrink-0 font-body text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">{stockHealth.qcPassRatePct}%</span>
        </div>
      </div>

      <section className={cardClass} aria-labelledby="dashboard-stock-position-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="dashboard-stock-position-title" className="flex items-center gap-2 font-body text-[16px] leading-5 font-semibold text-on-surface">
            <Layers size={18} aria-hidden="true" /> Current warehouse stock
          </h2>
          <p className="font-body text-body-sm text-text-grey">Pickable stock · base quantity is pieces</p>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div><dd className={metricClass}>{inventoryPosition.distinctItems.toLocaleString()}</dd><dt className="font-body text-body-sm text-text-grey">Items</dt></div>
          <div><dd className={metricClass}>{inventoryPosition.totalPieces.toLocaleString()}</dd><dt className="font-body text-body-sm text-text-grey">Pieces</dt></div>
          <div><dd className={metricClass}>{inventoryPosition.totalBoxes.toLocaleString()}</dd><dt className="font-body text-body-sm text-text-grey">Boxes</dt></div>
          <div><dd className={metricClass}>{inventoryPosition.knownPalletEquivalent.toFixed(1)}</dd><dt className="font-body text-body-sm text-text-grey">Known pallet equivalent</dt></div>
        </dl>
        {inventoryPosition.rowsMissingPalletFactor > 0 && (
          <p className="mt-3 rounded-lg bg-surface-light-grey px-3 py-2 font-body text-body-sm text-on-surface">
            Pallet equivalent is incomplete: {inventoryPosition.rowsMissingPalletFactor} stock rows have no pallet factor.
          </p>
        )}
      </section>
    </section>
  );
}
