"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import React, { useState, useMemo } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import {
  X,
  CheckCircle2,
  FileCheck,
  XCircle,
  Archive,
  Plus,
  ArrowRight,
  ShieldAlert,
  Layers,
  ChevronRight,
} from "@/components/ui/icons";
import type { ApprovalRequestRow } from "@/lib/db/queries/approvals";
import type { StockViewRow } from "@/lib/db/queries/inventory";
import { FilterSearchInput } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/DataTable";
import { FilterPopover } from "@/components/ui/FilterPopover";

type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled"
  | "consumed";

const STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: "PENDING",
  approved: "APPROVED",
  rejected: "REJECTED",
  expired: "EXPIRED",
  cancelled: "CANCELLED",
  consumed: "CONSUMED",
};

const STATUS_CLASSES: Record<ApprovalStatus, string> = {
  pending: "bg-status-pending/10 text-status-pending border-status-pending/30",
  approved: "bg-status-available/10 text-status-available border-status-available/30",
  rejected: "bg-status-held/10 text-status-held border-status-held/30",
  expired: "bg-rose-50 text-rose-700 border-rose-200",
  cancelled: "bg-status-held/10 text-status-held border-status-held/30",
  consumed: "bg-status-neutral/10 text-status-neutral border-status-neutral/30",
};

const REASON_CATEGORIES = [
  { value: "customer_preference", label: "Customer Preference" },
  { value: "lot_condition", label: "Lot Condition" },
  { value: "partial_lot", label: "Partial Lot" },
  { value: "other", label: "Other" },
] as const;

const REASON_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  REASON_CATEGORIES.map((c) => [c.value, c.label]),
);

function ApprovalSubmitButton({
  children,
  pendingText,
  disabled = false,
  className,
}: {
  children: React.ReactNode;
  pendingText: string;
  disabled?: boolean;
  className: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled || pending} aria-busy={pending} className={className}>
      <span aria-live="polite">{pending ? pendingText : children}</span>
    </button>
  );
}

interface SnapshotData {
  item_id?: string;
  item_code?: string;
  customer_item_code?: string | null;
  lot_id?: string;
  lot_number?: string;
  location_id?: string;
  location_code?: string;
  requested_qty?: string | number;
  available_qty_at_request?: string | number;
  flow_type?: string;
  actor_user_id?: string;
  reason?: string;
  reason_note?: string;
  allocation_version?: number;
  requested_at?: string;
  recommended_sources?: Array<{
    lot_id?: string;
    lot_number?: string;
    location_id?: string;
    location_code?: string;
    quantity?: string | number;
    item_code?: string;
    customer_item_code?: string | null;
  }>;
}

function getSnapshotData(snapshot: unknown): SnapshotData {
  if (!snapshot || typeof snapshot !== "object") return {};
  return snapshot as SnapshotData;
}

function getSnapshotItemLotRef(snapshot: unknown): string {
  const s = getSnapshotData(snapshot);
  const primaryCode = s.customer_item_code || s.item_code;
  if (primaryCode && s.lot_number) return `${primaryCode} / ${s.lot_number}`;
  if (primaryCode) return primaryCode;
  if (s.lot_number) return s.lot_number;
  return "—";
}

function relativeTime(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function expiryCountdown(expiryAt: Date, now: Date = new Date()): { label: string; isExpired: boolean; isUrgent: boolean } {
  const diffMs = expiryAt.getTime() - now.getTime();
  if (diffMs <= 0) return { label: "Expired", isExpired: true, isUrgent: false };
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 60) return { label: `${diffMins}m left`, isExpired: false, isUrgent: true };
  const diffHours = Math.floor(diffMins / 60);
  return { label: `${diffHours}h left`, isExpired: false, isUrgent: diffHours <= 2 };
}

interface ApprovalsFilterableTableProps {
  rows: ApprovalRequestRow[];
  showDeleted?: boolean;
  currentUserId: string;
  stockRows?: StockViewRow[];
  metrics: {
    pending: number;
    expired: number;
    archived: number;
    approved: number;
  };
  initialSearch?: string;
  archiveAction: (formData: FormData) => void | Promise<void>;
  archiveAllAction: () => void | Promise<void>;
  approveAction: (formData: FormData) => void | Promise<void>;
  rejectAction: (formData: FormData) => void | Promise<void>;
  createOverrideAction: (formData: FormData) => void | Promise<void>;
}

export function ApprovalsFilterableTable({
  rows,
  showDeleted = false,
  currentUserId,
  stockRows = [],
  metrics,
  initialSearch = "",
  archiveAction,
  archiveAllAction,
  approveAction,
  rejectAction,
  createOverrideAction,
}: ApprovalsFilterableTableProps) {
  const { formatDateTime } = useFormatSettings();
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [selectedReason, setSelectedReason] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected" | "expired" | "self">("all");

  // Modal / Drawer states
  const [reviewModalRequest, setReviewModalRequest] = useState<ApprovalRequestRow | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isArchiveAllConfirmOpen, setIsArchiveAllConfirmOpen] = useState(false);
  const [archiveRequest, setArchiveRequest] = useState<ApprovalRequestRow | null>(null);

  // Create Request form states
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [selectedLotId, setSelectedLotId] = useState<string>("");
  const [requestedQty, setRequestedQty] = useState<string>("1");
  const [reasonCategory, setReasonCategory] = useState<string>("customer_preference");
  const [reasonNote, setReasonNote] = useState<string>("");
  const [rejectCategory, setRejectCategory] = useState<string>("other");
  const [rejectNote, setRejectNote] = useState<string>("");
  const [approveNote, setApproveNote] = useState<string>("");

  const now = new Date();

  // Unique available items from stockRows for dropdown
  const uniqueItems = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const r of stockRows) {
      if (!map.has(r.itemId)) {
        map.set(r.itemId, { id: r.itemId, code: r.itemCode, name: r.itemName });
      }
    }
    return Array.from(map.values());
  }, [stockRows]);

  // Available lots for chosen item
  const availableLotsForItem = useMemo(() => {
    if (!selectedItemId) return [];
    return stockRows.filter((r) => r.itemId === selectedItemId);
  }, [stockRows, selectedItemId]);

  const selectedLotRow = useMemo(() => {
    return availableLotsForItem.find((r) => r.lotId === selectedLotId);
  }, [availableLotsForItem, selectedLotId]);

  const hasActiveSearchOrFilters = Boolean(searchQuery.trim()) || selectedReason !== "all" || statusFilter !== "all";

  const filteredAndSorted = useMemo(() => {
    return rows
      .filter((req) => {
        const isExp = req.expiryAt.getTime() <= Date.now();
        const effectiveStatus = req.status === "pending" && isExp ? "expired" : req.status;

        // Status filter
        if (statusFilter === "pending" && (effectiveStatus !== "pending" || isExp)) return false;
        if (statusFilter === "approved" && effectiveStatus !== "approved") return false;
        if (statusFilter === "rejected" && effectiveStatus !== "rejected") return false;
        if (statusFilter === "expired" && effectiveStatus !== "expired") return false;
        if (statusFilter === "self" && req.requesterUserId !== currentUserId) return false;

        // Reason filter
        if (selectedReason !== "all" && req.reason !== selectedReason) return false;

        // Search query
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        const itemLot = getSnapshotItemLotRef(req.targetSnapshot);
        const snapshot = getSnapshotData(req.targetSnapshot);
        const corpus = `${req.requestNumber} ${req.approvalType} ${req.requesterDisplayName ?? ""} ${req.requesterUserId} ${itemLot} ${snapshot.location_code ?? ""} ${req.reason ?? ""} ${effectiveStatus}`.toLowerCase();
        return corpus.includes(q);
      });
  }, [rows, searchQuery, selectedReason, statusFilter, currentUserId]);

  const approvalColumns = useMemo<ColumnDef<ApprovalRequestRow, unknown>[]>(() => [
    {
      accessorKey: "requestNumber",
      header: "Request ID",
      enableColumnFilter: false,
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-mono text-xs font-bold text-brand-navy">{row.original.requestNumber}</span>
          <span className="text-[11px] text-text-grey capitalize">{row.original.approvalType.replace(/_/g, " ")}</span>
        </div>
      ),
    },
    {
      id: "requester",
      accessorFn: (request) => request.requesterDisplayName ?? request.requesterUserId,
      header: "Requester",
      enableColumnFilter: false,
      cell: ({ row }) => {
        const request = row.original;
        const isSelf = request.requesterUserId === currentUserId;
        return (
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-navy/10 text-brand-navy font-bold text-xs" aria-hidden="true">
              {(request.requesterDisplayName || request.requesterUserId).substring(0, 2).toUpperCase()}
            </div>
            <div className="flex flex-col">
              <span className="font-medium text-on-surface text-xs" title={request.requesterUserId}>{request.requesterDisplayName ?? "Operator"}</span>
              {isSelf && <span className="text-[10px] font-bold text-brand-royal-blue uppercase">You</span>}
            </div>
          </div>
        );
      },
    },
    {
      id: "itemTarget",
      accessorFn: (request) => getSnapshotItemLotRef(request.targetSnapshot),
      header: "Customer Part Number / Item Code",
      enableColumnFilter: false,
      cell: ({ row }) => {
        const snapshot = getSnapshotData(row.original.targetSnapshot);
        return (
          <div className="flex flex-col">
            <span className="font-mono text-xs font-bold text-on-surface">{snapshot.customer_item_code || getSnapshotItemLotRef(row.original.targetSnapshot)}</span>
            {snapshot.customer_item_code && <span className="font-mono text-[11px] text-text-grey">WIMS item code · {snapshot.item_code ?? "—"}</span>}
            {snapshot.customer_item_code && snapshot.lot_number && <span className="text-[11px] text-text-grey">Lot {snapshot.lot_number}</span>}
            {snapshot.location_code && <span className="text-[11px] text-text-grey">Loc: <strong className="text-on-surface font-mono">{snapshot.location_code}</strong> (Qty: {snapshot.requested_qty ?? "Not recorded"})</span>}
          </div>
        );
      },
    },
    {
      accessorKey: "reason",
      header: "Deviation Reason",
      enableColumnFilter: false,
      cell: ({ row }) => {
        const reason = row.original.reason;
        const snapshot = getSnapshotData(row.original.targetSnapshot);
        return (
          <div className="flex min-w-0 max-w-[240px] flex-col gap-1">
            <span className="inline-flex max-w-full items-center whitespace-normal break-words rounded-md bg-surface-light-grey px-2 py-1 font-label text-[10px] font-bold text-on-surface uppercase tracking-wider">{REASON_CATEGORY_LABELS[reason] ?? reason}</span>
            {snapshot.reason_note && <span className="break-words text-xs text-text-grey">{snapshot.reason_note}</span>}
          </div>
        );
      },
    },
    {
      accessorKey: "expiryAt",
      header: "Expiry Countdown",
      enableColumnFilter: false,
      cell: ({ row }) => {
        const info = expiryCountdown(row.original.expiryAt, now);
        return info.isExpired
          ? <span className="font-bold text-status-held">Expired</span>
          : info.isUrgent
            ? <span className="font-bold text-status-pending">{info.label}</span>
            : <span className="text-text-grey font-medium">{info.label}</span>;
      },
    },
    {
      id: "status",
      accessorFn: (request) => request.status === "pending" && request.expiryAt.getTime() <= now.getTime() ? "expired" : request.status,
      header: "Status",
      enableColumnFilter: false,
      cell: ({ row }) => {
        const status = (row.original.status === "pending" && row.original.expiryAt.getTime() <= now.getTime() ? "expired" : row.original.status) as ApprovalStatus;
        return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-label font-bold uppercase tracking-wider ${STATUS_CLASSES[status] ?? "bg-surface-light-grey text-text-grey"}`}>{STATUS_LABELS[status] ?? status}</span>;
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      enableColumnFilter: false,
      meta: { align: "right" },
      cell: ({ row }) => {
        const request = row.original;
        const effectiveStatus = (request.status === "pending" && request.expiryAt.getTime() <= now.getTime() ? "expired" : request.status) as ApprovalStatus;
        return (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={() => setReviewModalRequest(request)} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-brand-navy px-3 font-label text-xs font-bold text-white hover:bg-brand-royal-blue active:scale-95 transition-all">
              <span>{showDeleted ? "View" : "Review"}</span><ChevronRight size={13} />
            </button>
            {!showDeleted && effectiveStatus === "expired" && (
              <button type="button" onClick={() => setArchiveRequest(request)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 font-label text-xs font-bold text-rose-700 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700">
                <Archive size={13} aria-hidden="true" /><span>Archive</span>
              </button>
            )}
          </div>
        );
      },
    },
  ], [currentUserId, now, showDeleted]);

  const resetAllFilters = () => {
    setSearchQuery("");
    setSelectedReason("all");
    setStatusFilter("all");
  };

  const approvalToolbar = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[220px] flex-1">
          <FilterSearchInput
            aria-label="Search approvals"
            placeholder="Search approval requests"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onClear={() => setSearchQuery("")}
            suggestions={rows.slice(0, 20).map((request) => ({
              id: request.id,
              label: request.requestNumber,
              description: [request.requesterDisplayName ?? request.requesterUserId, request.approvalType, getSnapshotItemLotRef(request.targetSnapshot), request.reason].filter(Boolean).join(" · "),
            }))}
          />
        </div>

        <FilterPopover activeCount={Number(selectedReason !== "all") + Number(statusFilter !== "all")} onClear={resetAllFilters}>
          <div className="space-y-4">
            <label className="grid gap-2 font-label text-body-md font-semibold text-on-surface">
              Reason
              <select
                aria-label="Reason"
                value={selectedReason}
                onChange={(event) => setSelectedReason(event.target.value)}
                className="min-h-14 w-full rounded-lg border border-border bg-surface px-3 font-body text-body-md text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <option value="all">All reasons</option>
                {REASON_CATEGORIES.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
              </select>
            </label>
            <fieldset className="space-y-2 border-t border-border pt-3">
              <legend className="font-label text-body-md font-semibold text-on-surface">Status</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["all", "pending", "approved", "rejected", "expired", "self"] as const).map((value) => {
                  const label = value === "all" ? "All" : value === "pending" ? "Pending review" : value === "self" ? "Requested by me" : value[0].toUpperCase() + value.slice(1);
                  return <button key={value} type="button" aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)} className={`min-h-14 rounded-lg border px-3 text-left font-label text-body-md font-semibold transition-colors ${statusFilter === value ? "border-primary bg-primary/10 text-on-surface" : "border-border bg-surface text-text-secondary hover:text-on-surface"}`}>{label}</button>;
                })}
              </div>
            </fieldset>
          </div>
        </FilterPopover>

        {!showDeleted && metrics.expired > 0 && (
          <button
            type="button"
            onClick={() => setIsArchiveAllConfirmOpen(true)}
            className="inline-flex min-h-14 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 font-body text-body-sm font-bold text-rose-700 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 cursor-pointer"
          >
            <Archive size={14} aria-hidden="true" />
            <span>Archive expired ({metrics.expired})</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setIsCreateModalOpen(true)}
          className="inline-flex min-h-14 items-center gap-1.5 rounded-lg bg-brand-navy px-4 font-body text-body-sm font-bold text-surface-white hover:bg-brand-royal-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy cursor-pointer shrink-0"
        >
          <Plus size={15} />
          <span>Request Override</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Compact counts stay informational; every status filter lives in Filters. */}
      <div role="group" aria-label="Approval request counts" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-outline-variant/40 bg-surface-white px-4 py-3">
        {([
          ["Pending review", metrics.pending],
          ["Approved", metrics.approved],
          ["Expired", metrics.expired],
        ] as const).map(([label, count]) => (
          <div key={label} className="inline-flex min-h-11 items-center gap-2">
            <span className="font-mono text-body-md font-bold tabular-nums text-on-surface">{count}</span>
            <span className="font-body text-body-sm text-text-grey">{label}</span>
          </div>
        ))}
      </div>

      <DataTable
        columns={approvalColumns}
        data={filteredAndSorted}
        title="Approval Requests"
        enableGlobalSearch={false}
        enablePagination={false}
        headerContent={approvalToolbar}
        headerToolbarPlacement="below-title"
        initialSorting={[{ id: "expiryAt", desc: false }]}
        stickyColumnIds={["requestNumber"]}
        tableBreakpoint="lg"
        renderMobileCard={({ row }) => {
          const request = row.original;
          const effectiveStatus = (request.status === "pending" && request.expiryAt.getTime() <= now.getTime() ? "expired" : request.status) as ApprovalStatus;
          const snapshot = getSnapshotData(request.targetSnapshot);
          const expiry = expiryCountdown(request.expiryAt, now);
          return (
            <article key={request.id} className="rounded-xl border border-outline-variant/50 bg-surface-white p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-body-sm font-bold text-brand-navy">{request.requestNumber}</p>
                  <p className="mt-0.5 text-body-xs capitalize text-text-grey">{request.approvalType.replace(/_/g, " ")}</p>
                </div>
                <span className={`inline-flex min-h-7 shrink-0 items-center rounded-full border px-2.5 py-1 font-label text-label-xs font-bold ${STATUS_CLASSES[effectiveStatus]}`}>
                  {STATUS_LABELS[effectiveStatus]}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-outline-variant/40 pt-3 text-body-sm">
                <div className="min-w-0"><dt className="font-label text-label-xs font-semibold text-text-grey">Requester</dt><dd className="mt-0.5 break-words text-on-surface">{request.requesterDisplayName ?? "Operator"}{request.requesterUserId === currentUserId ? " (you)" : ""}</dd></div>
                <div className="min-w-0"><dt className="font-label text-label-xs font-semibold text-text-grey">Item / lot</dt><dd className="mt-0.5 break-words font-mono text-label-sm text-on-surface">{getSnapshotItemLotRef(request.targetSnapshot)}</dd></div>
                <div className="min-w-0"><dt className="font-label text-label-xs font-semibold text-text-grey">Reason</dt><dd className="mt-0.5 break-words text-on-surface">{REASON_CATEGORY_LABELS[request.reason] ?? request.reason}</dd></div>
                <div className="min-w-0"><dt className="font-label text-label-xs font-semibold text-text-grey">Expires</dt><dd className={`mt-0.5 ${expiry.isExpired ? "font-semibold text-status-held" : expiry.isUrgent ? "font-semibold text-status-pending" : "text-on-surface"}`}>{expiry.label}</dd></div>
                {snapshot.location_code && <div className="col-span-2 min-w-0"><dt className="font-label text-label-xs font-semibold text-text-grey">Target location · quantity</dt><dd className="mt-0.5 break-words text-on-surface">{snapshot.location_code} · {snapshot.requested_qty ?? "Not recorded"}</dd></div>}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2 border-t border-outline-variant/40 pt-3">
                <button type="button" onClick={() => setReviewModalRequest(request)} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg bg-brand-navy px-3 font-label text-label-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">
                  {showDeleted ? "View request" : "Review request"}<ChevronRight size={15} aria-hidden="true" />
                </button>
                {!showDeleted && effectiveStatus === "expired" && <button type="button" onClick={() => setArchiveRequest(request)} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 font-label text-label-sm font-bold text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"><Archive size={14} aria-hidden="true" />Archive</button>}
              </div>
            </article>
          );
        }}
        emptyMessage={showDeleted ? "There are no archived approval requests to show." : hasActiveSearchOrFilters ? "No approval requests match the current search and filters. Clear the search or open Filters and choose Clear all." : "There are no approval requests to show."}
      />
      <Modal isOpen={isArchiveAllConfirmOpen} onClose={() => setIsArchiveAllConfirmOpen(false)} title="Archive expired requests?" description="This removes expired requests from the active queue but keeps their records available in Archived." size="sm">
        <div className="px-6 py-4 font-body text-body-sm text-text-grey">You’re archiving {metrics.expired} expired {metrics.expired === 1 ? "request" : "requests"}. This action preserves the approval history.</div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 bg-slate-50 p-4 sm:px-6">
          <button type="button" onClick={() => setIsArchiveAllConfirmOpen(false)} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface-white px-4 font-label text-label-sm font-semibold text-on-surface">Cancel</button>
          <form action={archiveAllAction}><button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-status-held px-4 font-label text-label-sm font-bold text-white"><Archive size={15} aria-hidden="true" />Archive expired requests</button></form>
        </div>
      </Modal>
      <Modal isOpen={Boolean(archiveRequest)} onClose={() => setArchiveRequest(null)} title="Archive this expired request?" description="The request and its decision history will remain available in Archived." size="sm">
        {archiveRequest && <>
          <div className="px-6 py-4 font-body text-body-sm text-text-grey">Archive <span className="font-mono font-semibold text-on-surface">{archiveRequest.requestNumber}</span> from the active queue?</div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 bg-slate-50 p-4 sm:px-6">
            <button type="button" onClick={() => setArchiveRequest(null)} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface-white px-4 font-label text-label-sm font-semibold text-on-surface">Cancel</button>
            <form action={archiveAction}><input type="hidden" name="requestId" value={archiveRequest.id} /><button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-status-held px-4 font-label text-label-sm font-bold text-white"><Archive size={15} aria-hidden="true" />Archive request</button></form>
          </div>
        </>}
      </Modal>
      {/* ── Modal 1: Interactive Review & Decision Modal ───────────────── */}
      {reviewModalRequest && (
        <Modal isOpen onClose={() => setReviewModalRequest(null)} ariaLabel={`Review approval request ${reviewModalRequest.requestNumber}`} showCloseButton={false} size="lg" className="max-h-[92dvh]">
          <div
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-border bg-surface-light-grey/40 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-navy text-white">
                  <FileCheck size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-heading text-title-md font-bold text-on-surface">
                      {reviewModalRequest.requestNumber}
                    </h2>
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-label font-bold uppercase ${
                        STATUS_CLASSES[
                          reviewModalRequest.status === "pending" && reviewModalRequest.expiryAt.getTime() <= now.getTime()
                            ? "expired"
                            : (reviewModalRequest.status as ApprovalStatus)
                        ]
                      }`}
                    >
                      {reviewModalRequest.status === "pending" && reviewModalRequest.expiryAt.getTime() <= now.getTime()
                        ? "EXPIRED"
                        : reviewModalRequest.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="font-body text-body-xs text-text-grey">
                    {reviewModalRequest.approvalType === "fifo_override" ? "FIFO Allocation Override Evaluation" : reviewModalRequest.approvalType.replaceAll("_", " ")}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setReviewModalRequest(null)}
                aria-label="Close approval request"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-grey hover:bg-surface-light-grey hover:text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Requester & Timing Bar */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface-light-grey/40 p-3.5 text-xs">
                <div>
                  <span className="text-text-grey block font-label uppercase font-bold text-[10px]">
                    Submitted By:
                  </span>
                  <span className="font-medium text-on-surface font-heading">
                    {reviewModalRequest.requesterDisplayName ?? reviewModalRequest.requesterUserId}
                  </span>
                  <span className="text-text-grey block text-[11px]">
                    {formatDateTime(reviewModalRequest.createdAt)} ({relativeTime(reviewModalRequest.createdAt, now)})
                  </span>
                </div>
                <div>
                  <span className="text-text-grey block font-label uppercase font-bold text-[10px]">
                    Expiry Window:
                  </span>
                  <span className="font-medium text-on-surface font-heading">
                    {formatDateTime(reviewModalRequest.expiryAt)}
                  </span>
                  <span
                    className={`block text-[11px] font-bold ${
                      reviewModalRequest.expiryAt.getTime() <= now.getTime()
                        ? "text-rose-600"
                        : "text-amber-600"
                    }`}
                  >
                    {expiryCountdown(reviewModalRequest.expiryAt, now).label}
                  </span>
                </div>
              </div>

              {/* Side-by-side FIFO comparison */}
              <div className="space-y-2">
                <h3 className="font-heading text-body-md font-bold text-on-surface flex items-center gap-1.5">
                  <Layers size={16} className="text-brand-navy" />
                  <span>{reviewModalRequest.approvalType === "fifo_override" ? "FIFO Override Details" : "Request Details"}</span>
                </h3>

                {(() => {
                  const s = getSnapshotData(reviewModalRequest.targetSnapshot);
                  return (
                    <div className="rounded-xl border border-border bg-surface p-4 space-y-4">
                      <div>
                        {reviewModalRequest.approvalType === "fifo_override" && <>
                        <h4 className="font-label text-body-sm font-bold text-on-surface">Recommended FIFO/FEFO sources</h4>
                        <p className="mt-1 text-body-xs text-text-grey">The normal allocation order for this requested quantity.</p>
                        {s.recommended_sources?.length ? (
                          <ul className="mt-2 space-y-2">
                            {s.recommended_sources.map((source, index) => (
                              <li key={`${source.lot_id ?? source.lot_number ?? index}:${source.location_id ?? source.location_code ?? index}`} className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-border/70 bg-surface-light-grey/40 p-3 text-body-sm sm:grid-cols-4">
                                <div><span className="block text-body-xs text-text-grey">Lot</span><span className="font-mono font-bold">{source.lot_number ?? "—"}</span></div>
                                <div><span className="block text-body-xs text-text-grey">Location</span><span className="font-mono font-semibold">{source.location_code ?? "—"}</span></div>
                                <div><span className="block text-body-xs text-text-grey">Allocated qty</span><span className="font-mono font-bold">{source.quantity ?? "—"}</span></div>
                                <div><span className="block text-body-xs text-text-grey">Item code</span><span className="font-mono font-semibold">{source.customer_item_code || source.item_code || "—"}</span></div>
                              </li>
                            ))}
                          </ul>
                        ) : <p className="mt-2 text-body-sm text-text-grey">No recommended source snapshot is available for this older request.</p>}
                        </>}
                      </div>
                      {reviewModalRequest.approvalType === "fifo_override" && <>
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
                        <h4 className="font-label text-body-sm font-bold text-amber-950">Requested alternate source</h4>
                        <p className="mt-1 text-body-xs text-amber-900">Approval authorizes this one alternate lot and location. Stock is rechecked when the Pick List is committed.</p>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-3 text-body-sm sm:grid-cols-4">
                        <div>
                          <span className="text-text-grey block text-body-xs font-bold">Customer Part Number</span>
                          <span className="font-mono font-bold text-on-surface">{s.customer_item_code || "Not recorded"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-body-xs font-bold">WIMS Item Code</span>
                          <span className="font-mono font-bold text-on-surface">{s.item_code ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-body-xs font-bold">Requested Lot</span>
                          <span className="font-mono font-bold text-brand-navy">{s.lot_number ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-body-xs font-bold">Location</span>
                          <span className="font-mono font-bold text-on-surface">{s.location_code ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-body-xs font-bold">Requested Qty</span>
                          <span className="font-mono font-bold text-on-surface">{s.requested_qty ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-body-xs font-bold">Available at request</span>
                          <span className="font-mono font-bold text-on-surface">{s.available_qty_at_request ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-body-xs font-bold">Inventory model</span>
                          <span className="font-semibold capitalize text-on-surface">{s.flow_type ?? "—"}</span>
                        </div>
                      </div>
                      </>}

                      <div className="pt-2 border-t border-border">
                        <span className="text-text-grey block text-[10px] uppercase font-bold mb-1">Business Justification</span>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-brand-navy/10 px-2 py-0.5 text-xs font-bold text-brand-navy">
                            {REASON_CATEGORY_LABELS[reviewModalRequest.reason] ?? reviewModalRequest.reason}
                          </span>
                          {s.reason_note && (
                            <span className="text-xs text-on-surface">{s.reason_note}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Self-approval note if applicable */}
              {reviewModalRequest.requesterUserId === currentUserId && reviewModalRequest.status === "pending" && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <ShieldAlert size={16} className="text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-bold">Compliance Rule Active</strong>
                    <span>
                      You submitted this request. To prevent conflict of interest, another supervisor must record the approval decision.
                    </span>
                  </div>
                </div>
              )}

              {/* Decision Section (if pending and not expired) */}
              {reviewModalRequest.status === "pending" && reviewModalRequest.expiryAt.getTime() > now.getTime() && (
                <div className="space-y-4 pt-2 border-t border-border">
                  <h3 className="font-heading text-body-md font-bold text-on-surface">
                    Record Supervisor Decision
                  </h3>

                  {/* Approve Form */}
                  <form action={approveAction} className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                    <input type="hidden" name="requestId" value={reviewModalRequest.id} />
                    <div className="flex items-center justify-between">
                      <span className="font-label text-xs font-bold text-emerald-900 uppercase">
                        {reviewModalRequest.approvalType === "fifo_override" ? "Authorize One-Time FIFO Override" : "Authorize Request"}
                      </span>
                      <span className="text-[11px] text-emerald-700">{reviewModalRequest.approvalType === "fifo_override" ? "One-time commitment authorization" : "Records an approval decision"}</span>
                    </div>
                    <input
                      type="text"
                      name="reason"
                      value={approveNote}
                      onChange={(e) => setApproveNote(e.target.value)}
                      placeholder="Optional approval note or condition (e.g. Approved per QA inspection)..."
                      className="h-9 w-full rounded-lg border border-emerald-200 bg-white px-3 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                    <ApprovalSubmitButton
                      pendingText="Recording approval…"
                      disabled={reviewModalRequest.requesterUserId === currentUserId}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 font-label text-label-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                    >
                      <CheckCircle2 size={16} />
                      <span>{reviewModalRequest.approvalType === "fifo_override" ? "Approve FIFO &amp; Create Pick List" : "Approve Request"}</span>
                    </ApprovalSubmitButton>
                  </form>

                  {/* Reject Form */}
                  <form action={rejectAction} className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
                    <input type="hidden" name="requestId" value={reviewModalRequest.id} />
                    <span className="font-label text-xs font-bold text-rose-900 uppercase block">
                      Disallow &amp; Reject Request
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <SearchableSelect
                        name="reason_category"
                        value={rejectCategory}
                        onChange={(e) => setRejectCategory(e.target.value)}
                        className="h-9 rounded-lg border border-rose-200 bg-white px-2.5 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-rose-500"
                      >
                        {REASON_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </SearchableSelect>
                      <input
                        type="text"
                        name="reason_note"
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                        placeholder="Rejection explanation..."
                        className="h-9 rounded-lg border border-rose-200 bg-white px-3 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                    <ApprovalSubmitButton
                      pendingText="Recording rejection…"
                      disabled={reviewModalRequest.requesterUserId === currentUserId}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-5 font-label text-label-sm font-bold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white"
                    >
                      <XCircle size={16} />
                      <span>Reject Request</span>
                    </ApprovalSubmitButton>
                  </form>
                </div>
              )}

              {/* Expired Archive option */}
              {reviewModalRequest.expiryAt.getTime() <= now.getTime() && !showDeleted && (
                <form action={archiveAction} className="rounded-xl border border-border bg-surface-light-grey/60 p-4 space-y-3">
                  <input type="hidden" name="requestId" value={reviewModalRequest.id} />
                  <span className="font-label text-xs font-bold text-on-surface block uppercase">
                    Expired Request Maintenance
                  </span>
                  <p className="text-xs text-text-grey">
                    This request has passed its 24-hour validity window and can be moved to the permanent archive queue.
                  </p>
                  <button
                    type="submit"
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-status-held px-5 font-label text-xs font-bold text-white hover:opacity-90 active:scale-95 transition-all"
                  >
                    <Archive size={15} />
                    <span>Archive Expired Request</span>
                  </button>
                </form>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-border bg-surface-light-grey/40 px-6 py-3.5">
              <Link
                href={`/approvals/${reviewModalRequest.id}`}
                className="inline-flex items-center gap-1 text-xs font-label font-bold text-brand-navy hover:underline"
              >
                <span>Open Full Page View</span>
                <ArrowRight size={13} />
              </Link>
              <button
                type="button"
                onClick={() => setReviewModalRequest(null)}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface px-4 font-label text-label-sm font-bold text-on-surface hover:bg-surface-light-grey"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Modal 2: Submit New FIFO Override Request ───────────────────── */}
      {isCreateModalOpen && (
        <Modal isOpen onClose={() => setIsCreateModalOpen(false)} ariaLabel="Request FIFO allocation override" showCloseButton={false} size="md" className="max-h-[92dvh]">
          <div
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-border bg-surface-light-grey/40 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-navy text-white">
                  <Plus size={20} />
                </div>
                <div>
                  <h2 className="font-heading text-title-md font-bold text-on-surface">
                    Request FIFO Allocation Override
                  </h2>
                  <p className="font-body text-body-xs text-text-grey">
                    Submit inventory deviation for supervisor approval
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                aria-label="Close override request form"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-grey hover:bg-surface-light-grey hover:text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy"
              >
                <X size={18} />
              </button>
            </div>

            <form
              action={async (formData) => {
                const selectedItem = uniqueItems.find((i) => i.id === selectedItemId);
                formData.set("itemId", selectedItemId);
                formData.set("itemCode", selectedItem?.code || "");
                formData.set("lotId", selectedLotRow?.lotId || "");
                formData.set("lotNumber", selectedLotRow?.lotNumber || "");
                formData.set("locationId", selectedLotRow?.locationId || "");
                formData.set("locationCode", selectedLotRow?.locationLabel || "");
                formData.set("requestedQty", requestedQty);
                formData.set("reasonCategory", reasonCategory);
                formData.set("reasonNote", reasonNote);

                await createOverrideAction(formData);
                setIsCreateModalOpen(false);
              }}
              className="flex-1 overflow-y-auto p-6 space-y-4"
            >
              {/* Select Item */}
              <div>
                <label className="block font-label text-xs font-bold uppercase tracking-wider text-text-grey mb-1">
                  Target Stock Item <span className="text-brand-red">*</span>
                </label>
                <SearchableSelect
                  required
                  value={selectedItemId}
                  onChange={(e) => {
                    setSelectedItemId(e.target.value);
                    setSelectedLotId("");
                  }}
                  className="h-10 w-full rounded-xl border border-border bg-surface px-3 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                >
                  <option value="">Select an active item in inventory…</option>
                  {uniqueItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code} — {item.name}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {/* Select Specific Lot / Location */}
              {selectedItemId && (
                <div>
                  <label className="block font-label text-xs font-bold uppercase tracking-wider text-text-grey mb-1">
                    Specific Target Lot &amp; Location <span className="text-brand-red">*</span>
                  </label>
                  <SearchableSelect
                    required
                    value={selectedLotId}
                    onChange={(e) => setSelectedLotId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-surface px-3 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                  >
                    <option value="">Choose lot number &amp; location…</option>
                    {availableLotsForItem.map((lot) => (
                      <option key={lot.lotId} value={lot.lotId}>
                        Lot: {lot.lotNumber} @ {lot.locationLabel} (Avail: {lot.qtyRemaining - lot.qtyCommitted} {lot.uom})
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
              )}

              {/* Requested Quantity */}
              {selectedLotRow && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-label text-xs font-bold uppercase tracking-wider text-text-grey mb-1">
                      Requested Qty ({selectedLotRow.uom}) <span className="text-brand-red">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={selectedLotRow.qtyRemaining - selectedLotRow.qtyCommitted}
                      value={requestedQty}
                      onChange={(e) => setRequestedQty(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-surface px-3 font-body text-xs font-bold text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-xs font-bold uppercase tracking-wider text-text-grey mb-1">
                      Available Stock
                    </label>
                    <div className="flex h-10 items-center rounded-xl bg-surface-light-grey px-3 font-mono text-xs font-bold text-on-surface">
                      {selectedLotRow.qtyRemaining - selectedLotRow.qtyCommitted} {selectedLotRow.uom}
                    </div>
                  </div>
                </div>
              )}

              {/* Deviation Reason */}
              <div>
                <label className="block font-label text-xs font-bold uppercase tracking-wider text-text-grey mb-1">
                  Deviation Category <span className="text-brand-red">*</span>
                </label>
                <SearchableSelect
                  required
                  value={reasonCategory}
                  onChange={(e) => setReasonCategory(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-surface px-3 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                >
                  {REASON_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {/* Optional Justification Note */}
              <div>
                <label className="block font-label text-xs font-bold uppercase tracking-wider text-text-grey mb-1">
                  Justification Note <span className="font-body text-[10px] font-normal normal-case text-text-grey">(optional)</span>
                </label>
                <textarea
                  rows={3}
                  value={reasonNote}
                  onChange={(e) => setReasonNote(e.target.value)}
                  placeholder="Explain why this lot is being picked instead of standard FIFO order…"
                  className="w-full rounded-xl border border-border bg-surface p-3 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 font-label text-label-sm font-bold text-on-surface hover:bg-surface-light-grey"
                >
                  Cancel
                </button>
                <ApprovalSubmitButton
                  pendingText="Submitting request…"
                  disabled={!selectedItemId || !selectedLotId || !requestedQty}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-label-sm font-bold text-white hover:bg-brand-royal-blue disabled:opacity-50"
                >
                  <span>Submit Override Request</span>
                  <ArrowRight size={14} />
                </ApprovalSubmitButton>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
