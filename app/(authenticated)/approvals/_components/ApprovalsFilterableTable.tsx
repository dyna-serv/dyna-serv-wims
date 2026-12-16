"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import React, { useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import {
  X,
  Clock,
  CheckCircle2,
  AlertTriangle,
  FileCheck,
  XCircle,
  Archive,
  Plus,
  ArrowRight,
  ShieldAlert,
  Layers,
  Sparkles,
  Info,
  ChevronRight,
  Trash2,
  Filter,
} from "@/components/ui/icons";
import type { ApprovalRequestRow } from "@/lib/db/queries/approvals";
import type { StockViewRow } from "@/lib/db/queries/inventory";
import { FilterSearchInput, FilterSelect } from "@/components/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/DataTable";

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

interface SnapshotData {
  item_id?: string;
  item_code?: string;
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
}

function getSnapshotData(snapshot: unknown): SnapshotData {
  if (!snapshot || typeof snapshot !== "object") return {};
  return snapshot as SnapshotData;
}

function getSnapshotItemLotRef(snapshot: unknown): string {
  const s = getSnapshotData(snapshot);
  if (s.item_code && s.lot_number) return `${s.item_code} / ${s.lot_number}`;
  if (s.item_code) return s.item_code;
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
  const [isPendingTransition, startTransition] = useTransition();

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
      header: "Item & Target Lot",
      cell: ({ row }) => {
        const snapshot = getSnapshotData(row.original.targetSnapshot);
        return (
          <div className="flex flex-col">
            <span className="font-mono text-xs font-bold text-on-surface">{getSnapshotItemLotRef(row.original.targetSnapshot)}</span>
            {snapshot.location_code && <span className="text-[11px] text-text-grey">Loc: <strong className="text-on-surface font-mono">{snapshot.location_code}</strong> (Qty: {snapshot.requested_qty ?? "Not recorded"})</span>}
          </div>
        );
      },
    },
    {
      accessorKey: "reason",
      header: "Deviation Reason",
      cell: ({ row }) => {
        const reason = row.original.reason;
        const snapshot = getSnapshotData(row.original.targetSnapshot);
        return (
          <div className="flex flex-col gap-1 max-w-[240px]">
            <span className="inline-flex w-fit items-center rounded-md bg-surface-light-grey px-2 py-1 font-label text-[10px] font-bold text-on-surface uppercase tracking-wider">{REASON_CATEGORY_LABELS[reason] ?? reason}</span>
            {snapshot.reason_note && <span className="break-words text-xs text-text-grey">{snapshot.reason_note}</span>}
          </div>
        );
      },
    },
    {
      accessorKey: "createdAt",
      header: "Age",
      cell: ({ row }) => <span className="inline-flex items-center gap-1 text-text-grey text-xs"><Clock size={13} aria-hidden="true" />{relativeTime(row.original.createdAt, now)}</span>,
    },
    {
      accessorKey: "expiryAt",
      header: "Expiry Countdown",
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
      cell: ({ row }) => {
        const status = (row.original.status === "pending" && row.original.expiryAt.getTime() <= now.getTime() ? "expired" : row.original.status) as ApprovalStatus;
        return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-label font-bold uppercase tracking-wider ${STATUS_CLASSES[status] ?? "bg-surface-light-grey text-text-grey"}`}>{STATUS_LABELS[status] ?? status}</span>;
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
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
              <form action={archiveAction}>
                <input type="hidden" name="requestId" value={request.id} />
                <button type="submit" className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 font-label text-xs font-bold text-rose-700 hover:bg-rose-100 active:scale-95 transition-all" title="Archive expired request">
                  <Archive size={13} /><span>Archive</span>
                </button>
              </form>
            )}
          </div>
        );
      },
    },
  ], [archiveAction, currentUserId, now, showDeleted]);

  const hasActiveFilters = Boolean(
    searchQuery || selectedReason !== "all" || statusFilter !== "all"
  );

  const resetAllFilters = () => {
    setSearchQuery("");
    setSelectedReason("all");
    setStatusFilter("all");
  };

  return (
    <div className="space-y-5">
      {/* ── Metric Summary Cards ───────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {/* Pending Card */}
        <button
          type="button"
          onClick={() => {
            setStatusFilter(statusFilter === "pending" ? "all" : "pending");
          }}
          className={`flex min-h-[124px] flex-col rounded-2xl border p-4 text-left transition-all focus:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-400/50 cursor-pointer ${
            statusFilter === "pending"
              ? "border-amber-400 bg-surface ring-2 ring-amber-400/30"
              : "border-border bg-surface hover:border-amber-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-label text-label-xs font-bold uppercase tracking-wider text-text-grey">
              Pending Review
            </span>
            <span className="flex h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-heading text-title-xl font-black text-on-surface">
              {metrics.pending}
            </span>
            <span className="font-body text-xs text-amber-700 font-semibold">Active Queue</span>
          </div>
        </button>

        {/* Approved Card */}
        <button
          type="button"
          onClick={() => {
            setStatusFilter(statusFilter === "approved" ? "all" : "approved");
          }}
          className={`flex min-h-[124px] flex-col rounded-2xl border p-4 text-left transition-all focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400/50 cursor-pointer ${
            statusFilter === "approved"
              ? "border-emerald-400 bg-surface ring-2 ring-emerald-400/30"
              : "border-border bg-surface hover:border-emerald-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-label text-label-xs font-bold uppercase tracking-wider text-text-grey">
              Approved
            </span>
            <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-heading text-title-xl font-black text-emerald-700">
              {metrics.approved}
            </span>
            <span className="font-body text-xs font-semibold text-emerald-600">Authorized</span>
          </div>
        </button>

        {/* Expired / Stale Card */}
        <button
          type="button"
          onClick={() => {
            setStatusFilter(statusFilter === "expired" ? "all" : "expired");
          }}
          className={`flex min-h-[124px] flex-col rounded-2xl border p-4 text-left transition-all focus:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-400/50 cursor-pointer ${
            statusFilter === "expired"
              ? "border-rose-400 bg-surface ring-2 ring-rose-400/30"
              : "border-border bg-surface hover:border-rose-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-label text-label-xs font-bold uppercase tracking-wider text-text-grey">
              Expired Requests
            </span>
            <span className="flex h-2 w-2 rounded-full bg-rose-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-heading text-title-xl font-black text-rose-700">
              {metrics.expired}
            </span>
            <span className="font-body text-xs text-rose-600 font-semibold">Needs Archive</span>
          </div>
        </button>

        {/* Archived Audit Card */}
        <Link
          href="/approvals?tab=deleted"
          className={`flex min-h-[124px] flex-col rounded-2xl border p-4 transition-all focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy/50 ${
            showDeleted
              ? "border-brand-navy bg-brand-navy/5 ring-2 ring-brand-navy/30"
              : "border-border bg-surface hover:border-brand-navy/40"
          }`}
        >
          <span className="font-label text-label-xs font-bold uppercase tracking-wider text-text-grey">
            Archived Logs
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-heading text-title-xl font-black text-on-surface">
              {metrics.archived}
            </span>
            <span className="font-body text-xs text-text-grey font-medium">Permanent Tier</span>
          </div>
        </Link>
      </div>

      {/* ── Toolbar & Filter Bar ───────────────────────────────────────── */}
      <div className="mb-4 space-y-2.5 rounded-xl border border-slate-200/80 bg-surface-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Omni Search */}
          <div className="min-w-[220px] flex-1">
            <FilterSearchInput
              aria-label="Search approvals"
              placeholder="Search request, item, lot, requester, or reason"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery("")}
              suggestions={rows.slice(0, 20).map((request) => ({
                id: request.id,
                label: request.requestNumber,
                description: [request.requesterDisplayName ?? request.requesterUserId, request.approvalType, getSnapshotItemLotRef(request.targetSnapshot), request.reason].filter(Boolean).join(" · "),
              }))}
            />
          </div>

          {/* Reason Filter Dropdown */}
          <FilterSelect
            label="Reason"
            value={selectedReason}
            onChange={setSelectedReason}
            options={[
              { value: "all", label: "All Reasons" },
              ...REASON_CATEGORIES,
            ]}
            className="sm:w-[260px]"
          />

          {/* Reset Filters CTA */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-200 px-2.5 font-body text-body-sm text-text-grey hover:bg-slate-50 hover:text-on-surface focus:outline-hidden focus:ring-1 focus:ring-brand-navy cursor-pointer transition-colors"
            >
              <X size={13} />
              Reset
            </button>
          )}

          {/* Bulk Archive Expired Button */}
          {!showDeleted && metrics.expired > 0 && (
            <form action={archiveAllAction} className="inline-block">
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 font-body text-body-sm font-bold text-rose-700 hover:bg-rose-100 active:scale-95 transition-all cursor-pointer"
                title="Move all expired requests to archived records"
              >
                <Archive size={14} />
                <span>Archive Expired ({metrics.expired})</span>
              </button>
            </form>
          )}

          {/* + Request FIFO Override Modal Trigger */}
          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-navy px-4 font-body text-body-sm font-bold text-surface-white hover:bg-brand-royal-blue active:scale-95 transition-all cursor-pointer shrink-0"
          >
            <Plus size={15} />
            <span>Request Override</span>
          </button>
        </div>

        {/* Status filter pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 font-body text-sm font-bold uppercase text-text-grey">
              <Filter size={11} /> STATUS:
            </span>
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`h-8 rounded-full px-3 font-body text-sm transition-colors cursor-pointer ${
                statusFilter === "all"
                  ? "bg-slate-900 text-surface-white font-bold"
                  : "border border-slate-200 bg-surface-white text-text-grey hover:bg-slate-50"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "pending" ? "all" : "pending")}
              className={`h-8 rounded-full px-3 font-body text-sm transition-colors cursor-pointer ${
                statusFilter === "pending"
                  ? "bg-brand-navy text-surface-white font-bold"
                  : "border border-slate-200 bg-surface-white text-text-grey hover:bg-slate-50"
              }`}
            >
              Pending Review
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "approved" ? "all" : "approved")}
              className={`h-8 rounded-full px-3 font-body text-sm transition-colors cursor-pointer ${
                statusFilter === "approved"
                  ? "bg-brand-navy text-surface-white font-bold"
                  : "border border-slate-200 bg-surface-white text-text-grey hover:bg-slate-50"
              }`}
            >
              Approved
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "rejected" ? "all" : "rejected")}
              className={`h-8 rounded-full px-3 font-body text-sm transition-colors cursor-pointer ${
                statusFilter === "rejected"
                  ? "bg-brand-navy text-surface-white font-bold"
                : "border border-slate-200 bg-surface-white text-text-grey hover:bg-slate-50"
              }`}
            >
              Rejected
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "expired" ? "all" : "expired")}
              className={`h-8 rounded-full px-3 font-body text-sm transition-colors cursor-pointer ${
                statusFilter === "expired"
                  ? "bg-brand-navy text-surface-white font-bold"
                  : "border border-slate-200 bg-surface-white text-text-grey hover:bg-slate-50"
              }`}
            >
              Expired
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === "self" ? "all" : "self")}
              className={`h-8 rounded-full px-3 font-body text-sm transition-colors cursor-pointer ${
                statusFilter === "self"
                  ? "bg-brand-navy text-surface-white font-bold"
                  : "border border-slate-200 bg-surface-white text-text-grey hover:bg-slate-50"
              }`}
            >
              Requested By Me
            </button>
          </div>

          <span className="font-body text-xs text-text-grey">
            Showing <strong className="text-on-surface">{filteredAndSorted.length}</strong> entries
          </span>
        </div>
      </div>

      <DataTable
        columns={approvalColumns}
        data={filteredAndSorted}
        title="Approval Requests"
        enableGlobalSearch={false}
        enablePagination={false}
        initialSorting={[{ id: "createdAt", desc: true }]}
        stickyColumnIds={["requestNumber"]}
        emptyMessage="There are no approval queue requests matching the current filters."
      />
      {/* ── Modal 1: Interactive Review & Decision Modal ───────────────── */}
      {reviewModalRequest && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in"
          onClick={() => setReviewModalRequest(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-border bg-surface shadow-elevation-3 overflow-hidden animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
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
                    FIFO Allocation Override Evaluation
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setReviewModalRequest(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-text-grey hover:bg-surface-light-grey hover:text-on-surface"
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
                  <span>Target Override Details</span>
                </h3>

                {(() => {
                  const s = getSnapshotData(reviewModalRequest.targetSnapshot);
                  return (
                    <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <span className="text-text-grey block text-[10px] uppercase font-bold">Item Code</span>
                          <span className="font-mono font-bold text-on-surface">{s.item_code ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-[10px] uppercase font-bold">Requested Lot</span>
                          <span className="font-mono font-bold text-brand-navy">{s.lot_number ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-[10px] uppercase font-bold">Location</span>
                          <span className="font-mono font-bold text-on-surface">{s.location_code ?? "—"}</span>
                        </div>
                        <div>
                          <span className="text-text-grey block text-[10px] uppercase font-bold">Requested Qty</span>
                          <span className="font-mono font-bold text-on-surface">{s.requested_qty ?? "—"}</span>
                        </div>
                      </div>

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
                        Authorize One-Time FIFO Override
                      </span>
                      <span className="text-[11px] text-emerald-700">Authoritative commitment authorization</span>
                    </div>
                    <input
                      type="text"
                      name="reason"
                      value={approveNote}
                      onChange={(e) => setApproveNote(e.target.value)}
                      placeholder="Optional approval note or condition (e.g. Approved per QA inspection)..."
                      className="h-9 w-full rounded-lg border border-emerald-200 bg-white px-3 font-body text-xs text-on-surface focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="submit"
                      disabled={reviewModalRequest.requesterUserId === currentUserId}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 font-label text-xs font-bold text-white hover:bg-emerald-800 active:scale-95 transition-all disabled:opacity-40"
                    >
                      <CheckCircle2 size={16} />
                      <span>Authorize &amp; Approve Override</span>
                    </button>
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
                    <button
                      type="submit"
                      disabled={reviewModalRequest.requesterUserId === currentUserId}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-5 font-label text-xs font-bold text-rose-700 hover:bg-rose-100 active:scale-95 transition-all disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white disabled:active:scale-100"
                    >
                      <XCircle size={16} />
                      <span>Reject Request</span>
                    </button>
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
                className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-surface px-4 font-label text-xs font-bold text-on-surface hover:bg-surface-light-grey"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal 2: Submit New FIFO Override Request ───────────────────── */}
      {isCreateModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in"
          onClick={() => setIsCreateModalOpen(false)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-2xl border border-border bg-surface shadow-elevation-3 overflow-hidden animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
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
                className="flex h-8 w-8 items-center justify-center rounded-lg text-text-grey hover:bg-surface-light-grey hover:text-on-surface"
              >
                <X size={18} />
              </button>
            </div>

            <form
              action={(formData) => {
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

                createOverrideAction(formData);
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
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-border bg-surface px-4 font-label text-xs font-bold text-on-surface hover:bg-surface-light-grey"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!selectedItemId || !selectedLotId || !requestedQty}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-xs font-bold text-white hover:bg-brand-royal-blue active:scale-95 transition-all disabled:opacity-50"
                >
                  <span>Submit Override Request</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
