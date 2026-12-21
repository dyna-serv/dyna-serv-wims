"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import {
  FileText,
  X,
  Upload,
  Clock,
  Building2,
  CheckCircle2,
  AlertCircle,
  Package,
  Layers,
  FileSpreadsheet,
  Trash2,
  ExternalLink,
} from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import type { OutgoingLedgerRow } from "@/lib/db/queries/withdrawals";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

interface OutgoingLedgerClientTableProps {
  rows: OutgoingLedgerRow[];
  uploadDeliveryReceiptAction: (formData: FormData) => void;
  removeDeliveryReceiptAction: (formData: FormData) => void;
}

export function OutgoingLedgerClientTable({
  rows,
  uploadDeliveryReceiptAction,
  removeDeliveryReceiptAction,
}: OutgoingLedgerClientTableProps) {
  const [selectedDrNumber, setSelectedDrNumber] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<OutgoingLedgerRow | null>(null);

  // Group rows by Delivery Receipt (or Pick List #)
  const drGroups = useMemo(() => {
    return rows.reduce<Record<string, OutgoingLedgerRow[]>>((acc, row) => {
      const drKey = row.pickListNumber
        ? `DR-${row.pickListNumber.replace(/^PL-/, "")}`
        : "Direct Dispatch";
      if (!acc[drKey]) acc[drKey] = [];
      acc[drKey].push(row);
      return acc;
    }, {});
  }, [rows]);

  const totalDispatchedQty = useMemo(() => {
    return rows.reduce((sum, r) => sum + r.qty, 0);
  }, [rows]);

  const missingDrCount = useMemo(() => {
    const missingDrs = new Set(
      rows
        .filter((row) => row.deliveryReceiptStatus !== "uploaded" && !row.deliveryReceiptPath)
        .map((row) => row.pickListNumber ?? row.transactionId),
    );
    return missingDrs.size;
  }, [rows]);

  // Row-level TDC (Total Delivery Conformance) state
  const [rowConformance, setRowConformance] = useState<Record<string, "conforming" | "qty_mismatch" | "damaged" | "sla_breach" | "pending">>({});

  // Dynamic conformance stats computed from row status
  const dynamicConformanceStats = useMemo(() => {
    let conformingCount = 0;
    let nonConformingCount = 0;
    let pendingCount = 0;

    for (const row of rows) {
      const id = row.pickListId ?? row.transactionId;
      const status = rowConformance[id] ?? (row.deliveryReceiptPath ? "conforming" : "pending");
      if (status === "conforming") conformingCount++;
      else if (status === "pending") pendingCount++;
      else nonConformingCount++;
    }

    const totalEvaluated = conformingCount + nonConformingCount;
    const rate = totalEvaluated > 0 ? Math.round((conformingCount / totalEvaluated) * 100) : (conformingCount > 0 ? 100 : 0);

    return { conformingCount, nonConformingCount, pendingCount, rate, total: rows.length };
  }, [rows, rowConformance]);

  const conformanceStats = dynamicConformanceStats;

  const selectedRows = selectedDrNumber ? drGroups[selectedDrNumber] ?? [] : [];
  const activeDrMeta = selectedRows[0];
  const deliveryLineColumns = useMemo<ColumnDef<OutgoingLedgerRow, unknown>[]>(() => [
    {
      accessorKey: "itemCode",
      header: "Item Code",
      cell: (info) => <span className="font-mono font-bold text-on-surface">{String(info.getValue())}</span>,
    },
    { accessorKey: "itemName", header: "Item Name" },
    {
      accessorKey: "lotNumber",
      header: "Lot Number",
      cell: (info) => <span className="font-mono">{String(info.getValue())}</span>,
    },
    {
      accessorKey: "qty",
      header: "Qty",
      meta: { align: "right" },
      cell: (info) => <span className="font-mono font-bold">{Number(info.getValue()).toLocaleString()}</span>,
    },
    { accessorKey: "fromLocationLabel", header: "Location" },
  ], []);

  const { formatDate, formatDateMedium, formatTime, formatDateTime } = useFormatSettings();
  const columns = useMemo<ColumnDef<OutgoingLedgerRow, unknown>[]>(() => [
    // 1. Date / Time (Date Range Filter)
    {
      accessorKey: "createdAt",
      header: "Date / Time",
      meta: {
        filterVariant: "date-range",
        filterLabel: "Date Range",
      },
      cell: (info) => {
        const d = new Date(info.getValue() as string | Date);
        return (
          <div className="min-w-[110px]">
            <div className="font-mono text-sm font-bold text-slate-800">
              {formatDateMedium(d)}
            </div>
            <div className="text-xs text-text-grey font-mono flex items-center gap-1 mt-0.5">
              <Clock size={11} className="text-text-grey/70" />
              {formatTime(d)}
            </div>
          </div>
        );
      },
    },

    // 2. Delivery Receipt #
    {
      id: "drKey",
      accessorFn: (row) =>
        row.pickListNumber ? `DR-${row.pickListNumber.replace(/^PL-/, "")}` : "Direct Dispatch",
      header: "Delivery Receipt #",
      meta: {
        filterVariant: "text",
        filterLabel: "DR #",
      },
      cell: (info) => {
        const drKey = String(info.getValue());
        const groupCount = drGroups[drKey]?.length ?? 1;

        return (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedDrNumber(drKey)}
              className="group flex items-center gap-1.5 font-mono text-sm font-bold text-brand-navy hover:text-blue-700 hover:underline focus:outline-hidden"
              title="Click to view all items under this Delivery Receipt"
            >
              <FileText size={14} className="text-brand-navy/60 group-hover:text-blue-600 transition-colors" />
              <span>{drKey}</span>
            </button>
            {groupCount > 1 && (
              <button
                type="button"
                onClick={() => setSelectedDrNumber(drKey)}
                className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 font-label text-xs font-bold text-brand-navy border border-blue-200 hover:bg-blue-100 transition-colors"
                title={`${groupCount} items dispatched under this DR`}
              >
                {groupCount} items
              </button>
            )}
          </div>
        );
      },
    },

    // 3. Customer Organization
    {
      accessorKey: "endCustomerPartyName",
      header: "Recipient",
      meta: {
        filterVariant: "text",
        filterLabel: "Recipient",
      },
      cell: (info) => (
        <div className="flex items-center gap-1.5 min-w-0 max-w-[180px]">
          <Building2 size={13} className="text-slate-400 shrink-0" />
          <span className="font-medium text-sm text-slate-800 truncate">
            {String(info.getValue() || "—")}
          </span>
        </div>
      ),
    },

    // 4. Inventory Model
    {
      accessorKey: "flowType",
      header: "Flow",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Inventory Flow",
        filterOptions: [
          { label: "VMI Consignment", value: "vmi" },
          { label: "Trading Orders", value: "trading" },
          { label: "Internal Supplies", value: "supplies" },
        ],
      },
      cell: (info) => {
        const val = String(info.getValue() ?? "trading");
        const variant =
          val === "vmi"
            ? "bg-blue-50 text-brand-navy border-blue-200"
            : val === "trading"
            ? "bg-purple-50 text-purple-700 border-purple-200"
            : "bg-slate-100 text-slate-700 border-slate-200";
        return (
          <span className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase border ${variant}`}>
            {val}
          </span>
        );
      },
    },

    // 5. Item Code
    {
      accessorKey: "itemCode",
      header: "Item Code",
      meta: {
        filterVariant: "text",
        filterLabel: "Item Code",
      },
      cell: (info) => (
        <span className="font-mono font-bold text-sm text-brand-navy">{String(info.getValue())}</span>
      ),
    },

    // 6. Item Name
    {
      accessorKey: "itemName",
      header: "Item Name",
      meta: {
        filterVariant: "text",
        filterLabel: "Item Name",
      },
      cell: (info) => (
        <div className="max-w-[200px] font-medium text-sm text-slate-800 truncate" title={String(info.getValue())}>
          {String(info.getValue())}
        </div>
      ),
    },

    // 7. Dispatched Qty
    {
      accessorKey: "qty",
      header: "Dispatched Qty",
      meta: {
        filterVariant: "numeric-range",
        filterLabel: "Qty Range",
        align: "right",
      },
      cell: (info) => (
        <span className="font-mono font-bold text-sm text-slate-900">
          {Number(info.getValue()).toLocaleString()}
        </span>
      ),
    },

    // 8. From Location
    {
      accessorKey: "fromLocationLabel",
      header: "From Location",
      meta: {
        filterVariant: "text",
        filterLabel: "Location",
      },
      cell: (info) => (
        <span className="inline-flex rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-700 border border-slate-200">
          {String(info.getValue())}
        </span>
      ),
    },

    // 9. DR Status
    {
      accessorKey: "deliveryReceiptStatus",
      header: "DR Status",
      meta: {
        filterVariant: "status-pill",
        filterLabel: "DR Status",
      },
      cell: (info) => {
        const isUploaded = info.getValue() === "uploaded";
        return (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
              isUploaded
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-amber-50 text-amber-700 border border-amber-200"
            }`}
          >
            {isUploaded ? <CheckCircle2 size={11} className="text-emerald-600" /> : <AlertCircle size={11} className="text-amber-600" />}
            {isUploaded ? "Uploaded" : "Missing POD"}
          </span>
        );
      },
    },

    // 10. Proof of Delivery (POD)
    {
      id: "deliveryReceipt",
      accessorFn: (row) => (row.deliveryReceiptStatus === "uploaded" || row.deliveryReceiptPath ? "uploaded" : "pending"),
      header: "Proof of Delivery",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Proof of Delivery",
        filterOptions: [
          { label: "✓ POD uploaded", value: "uploaded" },
          { label: "⏳ Pending POD", value: "pending" },
        ],
      },
      cell: (info) => {
        const row = info.row.original;

        if (row.deliveryReceiptPath) {
          return (
            <div className="flex items-center gap-1.5">
              {row.deliveryReceiptUrl ? (
                <button
                  type="button"
                  onClick={() => setSelectedReceipt(row)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-surface-white px-2.5 font-label text-xs font-bold text-brand-navy hover:bg-slate-50 transition-colors"
                  title="View uploaded delivery receipt document"
                >
                  <FileText size={12} />
                  View
                </button>
              ) : (
                <span className="font-body text-xs text-text-grey">Uploaded</span>
              )}
              <form action={removeDeliveryReceiptAction}>
                <input type="hidden" name="pickListId" value={row.pickListId ?? ""} />
                <button
                  type="submit"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 hover:text-rose-700 transition-colors cursor-pointer"
                  title="Remove uploaded document"
                >
                  <Trash2 size={13} />
                </button>
              </form>
            </div>
          );
        }

        return (
          <form
            action={uploadDeliveryReceiptAction}
            encType="multipart/form-data"
            className="flex items-center gap-1"
          >
            <input type="hidden" name="pickListId" value={row.pickListId ?? ""} />
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 font-label text-xs font-bold text-brand-navy hover:bg-blue-100 transition-colors">
              <Upload size={12} />
              Upload POD
              <input
                required
                type="file"
                name="deliveryReceipt"
                accept="application/pdf,image/png,image/jpeg"
                className="sr-only"
                onChange={(event) => {
                  if (event.currentTarget.files?.length) {
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
            </label>
          </form>
        );
      },
    },

    // 11. Delivery Conformance (TDC Selector - Far Right)
    {
      id: "deliveryConformance",
      accessorFn: (row) => {
        const rowId = row.pickListId ?? row.transactionId;
        return rowConformance[rowId] ?? (row.deliveryReceiptPath ? "conforming" : "pending");
      },
      header: "Delivery Conformance (TDC)",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Conformance (TDC)",
        filterOptions: [
          { label: "✓ Conforming", value: "conforming" },
          { label: "⚠ Qty Mismatch", value: "qty_mismatch" },
          { label: "❌ Damaged / QC", value: "damaged" },
          { label: "⏰ Late / SLA", value: "sla_breach" },
          { label: "⏳ Pending POD", value: "pending" },
        ],
      },
      cell: ({ row }) => {
        const pickListId = row.original.pickListId ?? row.original.transactionId;
        const currentStatus = rowConformance[pickListId] ?? (row.original.deliveryReceiptPath ? "conforming" : "pending");
        return (
          <SearchableSelect
            value={currentStatus}
            onChange={(e) => {
              const val = e.target.value as "conforming" | "qty_mismatch" | "damaged" | "sla_breach" | "pending";
              setRowConformance((prev) => ({ ...prev, [pickListId]: val }));
            }}
            aria-label={`Delivery conformance status for ${row.original.pickListNumber || row.original.itemCode}`}
            className={`h-7 rounded-lg px-2 py-0 font-mono text-[11px] font-bold border transition-colors cursor-pointer min-w-[140px] ${
              currentStatus === "conforming"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100/70"
                : currentStatus === "qty_mismatch"
                ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70"
                : currentStatus === "damaged"
                ? "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/70"
                : currentStatus === "sla_breach"
                ? "bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100/70"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            <option value="conforming">✓ Conforming</option>
            <option value="qty_mismatch">⚠ Qty Mismatch</option>
            <option value="damaged">❌ Damaged / QC</option>
            <option value="sla_breach">⏰ Late / SLA</option>
            <option value="pending">⏳ Pending POD</option>
          </SearchableSelect>
        );
      },
    },
  ], [rowConformance, removeDeliveryReceiptAction, uploadDeliveryReceiptAction, drGroups, formatDateMedium, formatTime]);

  return (
    <div className="space-y-4">
      {/* ── KPI Summary Cards ──────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
        <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-surface-white p-3 flex flex-col justify-between sm:p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-brand-navy border border-blue-200 shrink-0">
              <Package size={20} />
            </div>
            <div>
              <p className="font-label text-[11px] font-bold uppercase tracking-wider text-text-grey">
                Total Dispatched Units
              </p>
              <p className="font-mono text-title-md font-bold text-brand-navy">
                {totalDispatchedQty.toLocaleString()} <span className="text-xs font-normal text-text-grey">PCS</span>
              </p>
            </div>
          </div>
          <p className="mt-2 text-[11px] font-body text-text-grey">
            Physical stock released across all outbound channels
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-surface-white p-3 flex flex-col justify-between sm:p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 text-slate-700 border border-slate-200 shrink-0">
              <Layers size={20} />
            </div>
            <div>
              <p className="font-label text-[11px] font-bold uppercase tracking-wider text-text-grey">
                Delivery Receipts
              </p>
              <p className="font-mono text-title-md font-bold text-slate-800">
                {Object.keys(drGroups).length} <span className="text-xs font-normal text-text-grey">Total DRs</span>
              </p>
            </div>
          </div>
          <p className="mt-2 text-[11px] font-body text-text-grey">
            Grouped by Pick List &amp; Delivery Run
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-surface-white p-3 flex flex-col justify-between sm:p-4">
          <div className="flex items-center gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl border shrink-0 ${
              missingDrCount > 0
                ? "bg-amber-50 text-amber-700 border-amber-200"
                : "bg-emerald-50 text-emerald-700 border-emerald-200"
            }`}>
              {missingDrCount > 0 ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
            </div>
            <div>
              <p className="font-label text-[11px] font-bold uppercase tracking-wider text-text-grey">
                Missing Signed PODs
              </p>
              <p className={`font-mono text-title-md font-bold ${missingDrCount > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                {missingDrCount} <span className="text-xs font-normal text-text-grey">{missingDrCount > 0 ? "Pending Upload" : "All Uploaded"}</span>
              </p>
            </div>
          </div>
          <p className="mt-2 text-[11px] font-body text-text-grey">
            Proof of delivery documents requiring physical audit
          </p>
        </div>

        {/* 4. Delivery Conformance KPI Summary */}
        <div className="min-w-0 rounded-2xl border border-blue-200/80 bg-linear-to-br from-blue-50/50 via-surface-white to-surface-white p-3 flex flex-col justify-between sm:p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="font-label text-[11px] font-bold uppercase tracking-wider text-brand-navy">
                Delivery Conformance &amp; OTIF
              </p>
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold font-mono ${
                dynamicConformanceStats.rate >= 90
                  ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                  : dynamicConformanceStats.rate >= 75
                  ? "bg-amber-100 text-amber-800 border border-amber-200"
                  : "bg-rose-100 text-rose-800 border border-rose-200"
              }`}>
                {dynamicConformanceStats.rate}%
              </span>
            </div>

            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-black text-brand-navy">
                {dynamicConformanceStats.conformingCount} / {dynamicConformanceStats.conformingCount + dynamicConformanceStats.nonConformingCount}
              </span>
              <span className="text-xs font-body text-text-grey">
                conforming dispatches
              </span>
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-blue-100/80 flex items-center justify-between">
            <span className="text-[11px] font-body text-text-grey">
              {dynamicConformanceStats.pendingCount} pending verification
            </span>
            <Link
              href="/reports#conformance"
              className="inline-flex items-center gap-1 font-label text-[11px] font-bold text-brand-navy hover:text-blue-700 hover:underline transition-colors"
            >
              <span>View Trend</span>
              <ExternalLink size={11} />
            </Link>
          </div>
        </div>
      </div>

      {/* ── TanStack DataTable ─────────────────────────────────────────── */}
      <DataTable
        columns={columns}
        data={rows}
        stickyColumnIds={["createdAt"]}
        title="Outgoing Dispatch Ledger"
        subtitle="Immutable transaction audit log of released shipments with multi-field filtering, date ranges, and POD proof-of-delivery tracking."
        icon={<FileSpreadsheet size={18} />}
        headerToolbarPlacement="below-title"
        initialSorting={[{ id: "createdAt", desc: true }]}
        emptyMessage="No outgoing transactions match the selected filters."
      />

      {/* ── PDF / Image Receipt Viewer Modal ───────────────────────────── */}
      {selectedReceipt?.deliveryReceiptUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-surface-white shadow-elevation-5">
            <div className="flex items-start justify-between gap-4 border-b border-outline-variant/30 bg-surface-light-grey px-5 py-4">
              <div>
                <span className="font-label text-label-xs font-bold uppercase tracking-wider text-text-grey">
                  Signed Delivery Receipt Document
                </span>
                <h2 className="font-mono text-headline-sm font-bold text-brand-navy">
                  {selectedReceipt.pickListNumber ? `DR-${selectedReceipt.pickListNumber.replace(/^PL-/, "")}` : `Pick List #${selectedReceipt.pickListId}`}
                </h2>
                <p className="mt-1 font-body text-body-sm text-text-grey">
                  Uploaded: {selectedReceipt.deliveryReceiptUploadedAt ? formatDateTime(selectedReceipt.deliveryReceiptUploadedAt) : "Date unavailable"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="rounded-lg p-2 text-text-grey hover:bg-outline-variant/20 hover:text-on-surface focus:outline-hidden"
                aria-label="Close receipt viewer"
              >
                <X size={20} />
              </button>
            </div>
            <iframe
              title="Uploaded delivery receipt"
              src={selectedReceipt.deliveryReceiptUrl}
              className="min-h-[65vh] w-full border-0"
            />
          </div>
        </div>
      )}

      {/* ── DR Group Items Modal ───────────────────────────────────────── */}
      {selectedDrNumber && activeDrMeta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl bg-surface-white shadow-elevation-5 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-outline-variant/30 bg-surface-light-grey px-6 py-4">
              <div>
                <span className="font-label text-label-xs font-bold uppercase tracking-wider text-text-grey">
                  Delivery Receipt Inspection
                </span>
                <h2 className="font-mono text-headline-md font-bold text-brand-navy">
                  {selectedDrNumber}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDrNumber(null)}
                className="rounded-lg p-2 text-text-grey hover:bg-outline-variant/20 hover:text-on-surface focus:outline-hidden"
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>

            {/* DR Metadata Bar */}
            <div className="grid grid-cols-2 gap-4 border-b border-outline-variant/20 bg-[#F8FAFF] px-6 py-3 font-body text-body-sm sm:grid-cols-4">
              <div>
                <span className="text-text-grey block text-xs">Recipient:</span>
                <strong className="text-on-surface">{activeDrMeta.endCustomerPartyName ?? "—"}</strong>
              </div>
              <div>
                <span className="text-text-grey block text-xs">Pick List:</span>
                <strong className="font-mono text-on-surface">{activeDrMeta.pickListNumber ?? "—"}</strong>
              </div>
              <div>
                <span className="text-text-grey block text-xs">Dispatched Date:</span>
                <strong className="text-on-surface">{formatDate(activeDrMeta.createdAt)}</strong>
              </div>
              <div>
                <span className="text-text-grey block text-xs">Line Items:</span>
                <strong className="text-on-surface">{selectedRows.length} items</strong>
              </div>
            </div>

            {/* Table of items inside this DR */}
            <div className="flex-1 overflow-y-auto p-6">
              <DataTable
                columns={deliveryLineColumns}
                data={selectedRows}
                showHeader={false}
                enableGlobalSearch={false}
                enablePagination={false}
                stickyColumnIds={["itemCode"]}
                emptyMessage="No dispatched item lines are available."
              />
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-outline-variant/30 bg-surface-light-grey px-6 py-4">
              {activeDrMeta.pickListId && (
                <a
                  href={`/api/pick-lists/${activeDrMeta.pickListId}/receipt`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-brand-navy/30 bg-surface-white px-4 py-2 font-label text-xs font-bold text-brand-navy hover:bg-brand-navy/5 transition-colors shadow-xs"
                >
                  <ExternalLink size={13} />
                  Print Acknowledgement Receipt
                </a>
              )}
              <button
                type="button"
                onClick={() => setSelectedDrNumber(null)}
                className="rounded-xl bg-brand-navy px-5 py-2 font-label text-xs font-bold text-surface-white hover:bg-brand-navy/90 transition-colors shadow-xs focus:outline-hidden"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
