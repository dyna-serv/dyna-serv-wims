"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowRight, ClipboardList, CircleCheck, Layers, Lock, PackageCheck,
} from "@/components/ui/icons";
import type { DashboardKpiData } from "./types";
import styles from "./KpiGrid.module.css";

type StockFilter = "all" | "low_stock" | "held";

interface KpiGridProps {
  data: DashboardKpiData;
  title?: string;
  hasReceivingAccess?: boolean;
  hasPickListAccess?: boolean;
  showFloorQueues?: boolean;
  onFilterStockHealth?: (filter: StockFilter) => void;
  activeStockFilter?: StockFilter;
}

const cardClass = `${styles.card} min-w-0 p-4`;
const valueClass = "min-w-0 max-w-full break-words font-body text-[22px] leading-7 font-semibold tabular-nums text-brand-navy";
const labelClass = "font-body text-[14px] leading-5 font-semibold text-on-surface";
const detailClass = "font-body text-[12px] leading-4 text-text-grey";

function QueueCard({ label, value, detail, href, icon }: {
  label: string; value: number; detail: string; href: string; icon: ReactNode;
}) {
  return <Link href={href} className={`${cardClass} group flex min-h-28 flex-col justify-between gap-2 transition-colors hover:border-brand-navy/40 focus-visible:outline-2 focus-visible:outline-brand-navy`}>
    <div className="flex items-center justify-between gap-2">
      <span className={`flex min-w-0 items-center gap-2 ${labelClass}`}>{icon}{label}</span>
      <ArrowRight size={18} className="shrink-0 text-brand-navy" aria-hidden="true" />
    </div>
    <div>
      <p className={valueClass}>{value.toLocaleString()}</p>
      <p className={detailClass}>{detail}</p>
    </div>
  </Link>;
}

function HealthCard({ label, value, detail, icon, selected, onClick }: {
  label: string; value: string; detail: string; icon: ReactNode; selected?: boolean; onClick?: () => void;
}) {
  const content = <>
    <span className={`flex min-w-0 items-center gap-2 ${labelClass}`}>{icon}{label}</span>
    <span className={valueClass}>{value}</span>
    <span className={detailClass}>{detail}</span>
  </>;
  const classes = `${cardClass} flex min-h-24 min-w-0 flex-col items-start gap-1 text-left`;
  return onClick ? <button type="button" aria-pressed={selected} onClick={onClick}
    className={`${classes} hover:border-brand-navy/40 focus-visible:outline-2 focus-visible:outline-brand-navy ${selected ? "border-brand-navy" : ""}`}>{content}</button>
    : <div className={classes}>{content}</div>;
}

export function KpiGrid({ data, title, hasReceivingAccess = false, hasPickListAccess = false,
  showFloorQueues = true, onFilterStockHealth, activeStockFilter = "all" }: KpiGridProps) {
  const { floorQueues, stockHealth, inventoryPosition } = data;
  return <section aria-label={title ?? "Warehouse operations summary"} className="space-y-3">
    {title && <h2 className="font-body text-[18px] leading-6 font-semibold text-on-surface">{title}</h2>}
    {showFloorQueues && (hasReceivingAccess || hasPickListAccess) && <div className={styles.queueGrid}>
      {hasReceivingAccess && <QueueCard label="Receiving" value={floorQueues.pendingReceivingWrrs} detail="Pending receiving work" href="/receiving" icon={<PackageCheck size={18} aria-hidden="true" className="shrink-0 text-brand-navy" />} />}
      {hasPickListAccess && <QueueCard label="Pick Lists" value={floorQueues.activePickLists} detail="Active floor work" href="/outgoing" icon={<ClipboardList size={18} aria-hidden="true" className="shrink-0 text-brand-navy" />} />}
    </div>}
    <div className={styles.healthGrid}>
      <HealthCard label="Low stock" value={stockHealth.lowStockCount.toLocaleString()} detail="At or below reorder level"
        icon={<AlertTriangle size={18} aria-hidden="true" className="shrink-0 text-status-held" />}
        selected={activeStockFilter === "low_stock"} onClick={onFilterStockHealth && (() => onFilterStockHealth(activeStockFilter === "low_stock" ? "all" : "low_stock"))} />
      <HealthCard label="Held lots" value={stockHealth.heldLotsCount.toLocaleString()} detail="Quarantined inventory"
        icon={<Lock size={18} aria-hidden="true" className="shrink-0 text-status-held" />}
        selected={activeStockFilter === "held"} onClick={onFilterStockHealth && (() => onFilterStockHealth(activeStockFilter === "held" ? "all" : "held"))} />
      <HealthCard label="Inspection pass rate" value={`${stockHealth.qcPassRatePct}%`} detail="Recorded inspections"
        icon={<CircleCheck size={18} aria-hidden="true" className="shrink-0 text-brand-navy" />} />
    </div>
    <section className={cardClass} aria-labelledby="dashboard-stock-position-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="dashboard-stock-position-title" className="flex min-w-0 items-center gap-2 font-body text-[18px] leading-6 font-semibold text-on-surface">
          <Layers size={18} aria-hidden="true" /> Current warehouse stock
        </h2>
        <p className={`${detailClass} max-w-full`}>Pickable stock · base quantity is pieces</p>
      </div>
      <dl className={styles.positionGrid}>
        {([
          ["Items", inventoryPosition.distinctItems.toLocaleString()],
          ["Pieces", inventoryPosition.totalPieces.toLocaleString()],
          ["Boxes", inventoryPosition.totalBoxes.toLocaleString()],
          ["Known pallet equivalent", inventoryPosition.knownPalletEquivalent.toFixed(1)],
        ] as const).map(([label, value]) => <div key={label} className={styles.positionMetric}>
          <dt className={`${detailClass} break-words`}>{label}</dt><dd className={valueClass}>{value}</dd>
        </div>)}
      </dl>
      {inventoryPosition.rowsMissingPalletFactor > 0 && <p className="mt-3 rounded-lg bg-surface-light-grey px-3 py-2 font-body text-[14px] leading-5 text-on-surface">
        Pallet equivalent is incomplete: {inventoryPosition.rowsMissingPalletFactor} stock rows have no pallet factor.
      </p>}
    </section>
  </section>;
}
