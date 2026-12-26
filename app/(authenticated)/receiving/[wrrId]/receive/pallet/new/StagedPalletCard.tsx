"use client";

import { useState } from "react";
import Link from "next/link";
import { CancelPalletDraftForm } from "./CancelPalletDraftForm";

export type StagedPalletLineDetail = {
  itemCode: string;
  itemName: string;
  lotNumber: string;
  cartonCount: number;
  quantity: number;
  ipNumber: string | null;
  spq: number;
  uom: string | null;
  unitCbm: number | null;
};

export function StagedPalletCard({
  draftId,
  palletId,
  lineCount,
  cartonCount,
  statusMessage,
  details,
  detailsAction,
  nextHref,
  nextLabel,
}: {
  draftId: string;
  palletId: string;
  lineCount: number;
  cartonCount: number;
  statusMessage: string;
  details: StagedPalletLineDetail[];
  detailsAction: (data: FormData) => Promise<void>;
  nextHref?: string;
  nextLabel?: string;
}) {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <li className="rounded-lg border border-slate-200 p-2.5 sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-all font-mono text-sm font-bold">{palletId}</p>
          <p className="mt-0.5 text-xs text-slate-700">
            {lineCount} product/lot {lineCount === 1 ? "line" : "lines"} · {cartonCount} cartons
          </p>
          <p className="text-xs font-semibold text-amber-800">{statusMessage}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={showDetails}
            aria-controls={`staged-pallet-details-${draftId}`}
            onClick={() => setShowDetails((open) => !open)}
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-brand-navy"
          >
            {showDetails ? "Hide pallet details" : "View pallet details"}
          </button>
          <CancelPalletDraftForm draftId={draftId} action={detailsAction} />
          {nextHref && nextLabel && (
            <Link href={nextHref} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-brand-navy px-3 text-sm font-bold text-brand-navy">
              {nextLabel}
            </Link>
          )}
        </div>
      </div>
      {showDetails && (
        <section id={`staged-pallet-details-${draftId}`} aria-label={`On this pallet: ${palletId}`} className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:p-3">
          <h3 className="mb-2 font-label text-base font-bold text-slate-900">On this pallet</h3>
          <ul className="space-y-2">
            {details.map((line, index) => (
              <li key={`${line.itemCode}-${line.lotNumber}-${index}`} className="rounded-md border border-slate-200 bg-white p-2.5">
                <p className="font-mono text-sm font-bold text-slate-900">{line.itemCode} · {line.itemName}</p>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs sm:grid-cols-4">
                  <div><span className="block text-slate-500">Lot number</span><strong className="break-all text-slate-800">{line.lotNumber || "Not entered"}</strong></div>
                  <div><span className="block text-slate-500">IP Number</span><strong className="break-all text-slate-800">{line.ipNumber || "Not entered"}</strong></div>
                  <div><span className="block text-slate-500">Cartons on this pallet</span><strong className="font-mono text-slate-800">{line.cartonCount}</strong></div>
                  <div><span className="block text-slate-500">SPQ</span><strong className="font-mono text-slate-800">{line.spq}</strong></div>
                  <div><span className="block text-slate-500">Total units</span><strong className="font-mono text-slate-800">{line.quantity}</strong></div>
                  <div><span className="block text-slate-500">UOM</span><strong className="font-mono text-slate-800">{line.uom?.toUpperCase() ?? "—"}</strong></div>
                  <div><span className="block text-slate-500">CBM</span><strong className="font-mono text-slate-800">{line.unitCbm == null ? "Not configured" : (line.unitCbm * line.cartonCount).toFixed(2)}</strong></div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </li>
  );
}
