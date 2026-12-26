// Receiving — WRR work-queue list page, with WRRs and Incoming Ledger tabs.
//
// Traceability:
//   specs/07-incoming-receiving/design.md §3 (route), §4 (state model), §10
//     (putaway and incoming ledger — the Ledger tab merged here 2026-08-09)
//   specs/07-incoming-receiving/requirements.md R2.5, R9
//   specs/00-steering/ui-ux-design-plan.md §3 (office tab pattern), §6
//     (office surface, Level 1 elevation)
//   specs/00-steering/revision-log.md (2026-08-09 restructuring — merge the
//     standalone /incoming-ledger route into this page; 2026-08-09 PO change —
//     three-tab layout: Receive / WRRs / Incoming Ledger; New WRR moved inside
//     WRRs tab gated by receiving.confirm)
//
// Surface: Shared (floor staff see Receive tab; supervisors see WRRs tab with
// New WRR button). Permission gate: receiving.confirm for all tabs.

import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList, Plus, Truck, Warehouse } from "@/components/ui/icons";
import type { ColumnFiltersState, SortingState } from "@tanstack/react-table";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listWrrDocuments, findWrrDocumentByNumber, getWrrDocument, listIncomingLedger, type IncomingLedgerFilters } from "@/lib/db/queries/receiving";
import type { WrrDocumentRow } from "@/lib/db/queries/receiving";
import { readTextFilterValue } from "@/lib/table-filter-values";
import { QuickJumpScanner } from "./_components/QuickJumpScanner";
import { WrrFilterableTable } from "./_components/WrrFilterableTable";
import { WrrLedgerFilterableTable } from "./_components/WrrLedgerFilterableTable";
import { PageContainer, PageHeader } from "@/components/ui/Page";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDate } from "@/lib/user-settings/format";
import { cancelWrr } from "@/lib/actions/receiving";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";

// ─── Constants ────────────────────────────────────────────────────────────────

const QUEUE_PAGE_SIZE = 20;
const RECEIVING_READ_TIMEOUT_MS = 8_000;

/** Bound queue reads so a stalled database connection cannot hold the route open. */
async function withReceivingReadTimeout<T>(request: Promise<T>): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error("Receiving data query timed out")),
          RECEIVING_READ_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function ReceivingDataError() {
  return (
    <section className="mt-6 rounded-2xl border border-status-held/30 bg-surface-white p-6 text-center shadow-elevation-1" role="alert">
      <h2 className="font-heading text-lg font-bold text-on-surface">Receiving data could not be loaded</h2>
      <p className="mt-2 font-body text-sm text-text-grey">The receiving queue is temporarily unavailable. Try again; if it continues, contact a supervisor.</p>
      <Link href="/receiving" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-brand-navy px-4 font-body text-body-sm font-semibold text-surface-white">Try again</Link>
    </section>
  );
}

// Status badges — ui-ux-design-plan.md §1.3 semantic color mapping:
// staged/in_progress → status-pending (amber); confirmed → status-available (green);
// cancelled → status-held (red).
const STATUS_LABELS: Record<string, string> = {
  staged_pending_arrival: "STAGED",
  receiving_in_progress: "IN PROGRESS",
  confirmed: "CONFIRMED",
  cancelled: "CANCELLED",
};

const FLOW_LABELS: Record<string, string> = {
  vmi: "VMI",
  trading: "Trading",
  supplies: "Supplies",
};

type TabKey = "receive" | "wrrs" | "ledger";

const TABS: Array<{ key: TabKey; label: string; mobileLabel: string }> = [
  { key: "wrrs", label: "WRRs (Work Queue)", mobileLabel: "WRRs" },
  { key: "receive", label: "Receive", mobileLabel: "Receive" },
  { key: "ledger", label: "Incoming Ledger", mobileLabel: "Incoming" },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ tab?: string; status?: string; page?: string; pageSize?: string; sort?: string; direction?: string; filters?: string; search?: string; created?: string; cancelled?: string; cancelError?: string; q?: string; from?: string; to?: string; flow?: string }>;
}

export default async function ReceivingListPage({ searchParams }: PageProps) {
  const {
    tab: tabParam,
    status: statusFilter,
    page: pageParam,
    pageSize: pageSizeParam,
    sort: sortParam,
    direction: directionParam,
    filters: filtersParam,
    search: searchParam,
    created: createdWrrId,
    cancelled: cancelledParam,
    cancelError: cancelErrorParam,
    q,
    from,
    to,
    flow,
  } = await searchParams;

  const activeTab: TabKey =
    tabParam === "wrrs" ? "wrrs" :
    tabParam === "ledger" ? "ledger" :
    "receive";

  const resolver = await createPageResolver();

  // Gate: receiving.view — matches lib/shell/registry.ts's "receiving" route
  // entry (the read/review capability; receiving.confirm is a separate,
  // stricter capability reserved for the mutating create/commit actions).
  const [permResult, confirmPermission] = await Promise.all([
    requirePermission(resolver, "receiving.view"),
    requirePermission(resolver, "receiving.confirm"),
  ]);
  if (permResult.kind !== "authorized") {
    return (
      <div className="mx-auto max-w-container px-4 py-12 text-center">
        <p className="font-body text-body-md text-text-grey">
          You do not have permission to view the receiving queue.
        </p>
        <p className="mt-2 font-body text-body-sm text-text-grey">
          This page requires the{" "}
          <span className="font-mono text-mono-md">receiving.view</span>{" "}
          capability.
        </p>
      </div>
    );
  }

  // Additional check: can this user create WRRs? Used in WRRs tab. Matches
  // /receiving/new's own gate and the createWrr action's real requirement —
  // "receiving.create" is not a capability that exists in the RBAC seed.
  const canCreate = confirmPermission.kind === "authorized";

  return (
    <PageContainer className="pb-10">
      <PageHeader
        title="Inbound Management"
        description="Manage incoming shipments, WRRs, and dock scheduling."
        actions={canCreate ? (
            <Link href="/receiving/new" className="inline-flex h-12 items-center justify-center gap-2 rounded bg-on-surface px-5 font-label text-body-md font-bold text-surface-white shadow-elevation-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
              <Plus size={19} aria-hidden="true" />
              Start New WRR
            </Link>
        ) : null}
      />

      {/* Tab switcher — office pattern per ui-ux-design-plan.md §3 */}
      <div
        role="tablist"
        aria-label="Receiving sections"
        className={`mt-6 w-full ${tabListClassName}`}
      >
        {TABS.map((tab) => {
          const isActive = tab.key === activeTab;
          const href =
            tab.key === "receive"
              ? "/receiving"
              : tab.key === "wrrs"
              ? "/receiving?tab=wrrs"
              : "/receiving?tab=ledger";
          return (
            <Link
              key={tab.key}
              href={href}
              role="tab"
              aria-selected={isActive}
              className={tabTriggerClassName(isActive, "min-w-0 flex-1 justify-center overflow-hidden px-2 text-label-xs leading-none sm:text-label")}
            >
              <span className="truncate sm:hidden">{tab.mobileLabel}</span>
              <span className="hidden truncate sm:inline">{tab.label}</span>
            </Link>
          );
        })}
      </div>

      {activeTab === "receive" ? (
        <ReceiveTab statusFilter={statusFilter} pageParam={pageParam} canCancel={canCreate} cancelled={cancelledParam === "1"} cancelError={cancelErrorParam === "1"} />
      ) : activeTab === "wrrs" ? (
        <WrrsTab statusFilter={statusFilter} pageParam={pageParam} pageSizeParam={pageSizeParam} search={searchParam} sort={sortParam} direction={directionParam} filtersParam={filtersParam} createdWrrId={createdWrrId} canCreate={canCreate} />
      ) : (
        <LedgerTab filters={{ q, from, to, flow: flow as IncomingLedgerFilters["flow"] }} page={pageParam} pageSize={pageSizeParam} sort={sortParam} direction={directionParam} />
      )}
    </PageContainer>
  );
}

// ─── Receive tab (default) — in-progress WRRs ready for floor receive ─────────
//
// The Receive tab is a floor quick-jump: it defaults to showing only
// `receiving_in_progress` WRRs (the ones a warehouseman needs to continue
// receiving right now), not all WRRs (that's the WRRs tab's job).
// A floor worker never needs to see staged/confirmed/cancelled rows here —
// they just need to tap "Continue" on their active WRR.

async function ReceiveTab({
  statusFilter,
  pageParam,
  canCancel,
  cancelled,
  cancelError,
}: {
  statusFilter?: string;
  pageParam?: string;
  canCancel: boolean;
  cancelled: boolean;
  cancelError: boolean;
}) {
  const currentPage = Math.max(1, Number(pageParam ?? "1") || 1);
  const offset = (currentPage - 1) * QUEUE_PAGE_SIZE;
  // Default to receiving_in_progress for the quick-jump use case.
  // The status filter from the URL overrides this when present.
  const status =
    statusFilter && statusFilter !== "" ? statusFilter : "receiving_in_progress";

  let rows: WrrDocumentRow[];
  let total: number;
  try {
    ({ rows, total } = await withReceivingReadTimeout(listWrrDocuments(db, {
      limit: QUEUE_PAGE_SIZE,
      offset,
      status,
    })));
  } catch (error) {
    console.error("[receiving] receive tab data failed", error);
    return <ReceivingDataError />;
  }

  const formatPreferences = await getFormatPreferences();
  const totalPages = Math.ceil(total / QUEUE_PAGE_SIZE);
  const inProgressCount = rows.filter((r) => r.status === "receiving_in_progress").length;
  const stagedCount = rows.filter((r) => r.status === "staged_pending_arrival").length;

  async function handleQuickJump(formData: FormData) {
    "use server";
    const wrrNumber = String(formData.get("wrrNumber") ?? "").trim();
    if (!wrrNumber) return;
    const match = await findWrrDocumentByNumber(db, wrrNumber);
    if (match) {
      if (match.status === "staged_pending_arrival" || match.status === "receiving_in_progress") {
        redirect(`/receiving/${match.id}/receive`);
      } else {
        redirect(`/receiving/${match.id}`);
      }
    }
  }

  async function handleCancel(formData: FormData) {
    "use server";
    const wrrId = String(formData.get("wrrId") ?? "");
    const actionResolver = await createPageResolver();
    const result = await cancelWrr(actionResolver, wrrId);
    redirect(`/receiving?${result.ok ? "cancelled=1" : "cancelError=1"}`);
  }

  return (
    <div className="mt-6 space-y-6">
      {/* Quick Jump Barcode / QR Scanner for floor intake */}
      <QuickJumpScanner action={handleQuickJump} />
      {cancelled && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">The WRR was cancelled and removed from the active receiving queue.</p>}
      {cancelError && <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">The WRR could not be cancelled. It may already have receiving activity. Refresh and review its status.</p>}

      {/* Top Telemetry Summary Pills */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="col-span-2 rounded-2xl border border-slate-200/80 bg-surface-white p-4 sm:col-span-1">
          <div className="flex items-center justify-between">
            <span className="font-label text-xs font-bold uppercase tracking-wider text-text-grey">
              Active Inbound Shipments
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-brand-navy">
              <Truck size={16} />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-brand-navy">{total}</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-4">
          <div className="flex items-center justify-between">
            <span className="font-label text-xs font-bold uppercase tracking-wider text-text-grey">
              Intake In Progress
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Warehouse size={16} />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700">{inProgressCount}</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-4">
          <div className="flex items-center justify-between">
            <span className="font-label text-xs font-bold uppercase tracking-wider text-text-grey">
              Staged Pending Arrival
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ClipboardList size={16} />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700">{stagedCount}</p>
        </div>
      </div>

      <section className="min-w-0">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-heading text-title-md font-bold text-on-surface">
              Active Warehouse Receipt Requests
            </h2>
            <p className="font-body text-body-sm text-text-grey">
              Operational intake work queue for scanning, pallet verification, and physical receiving.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-blue-50 border border-blue-200/80 px-3 py-1 font-mono text-xs font-bold text-brand-navy">
            {total} active
          </span>
        </div>

        {/* WRR cards — consistent modern card list */}
        <div className="space-y-3">
          {rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-surface-white px-6 py-12 text-center">
              <ClipboardList className="mx-auto text-slate-400" size={32} aria-hidden="true" />
              <p className="mt-3 font-heading text-sm font-bold text-text-primary">
                No WRRs currently in progress
              </p>
              <p className="mt-1 font-body text-xs text-text-grey">
                New WRRs staged for your shift will appear here automatically.
              </p>
            </div>
          ) : (
            rows.map((row: WrrDocumentRow) => (
              <article
                key={row.id}
                className="rounded-2xl border border-slate-200/80 bg-surface-white p-4 transition-all duration-150 hover:border-slate-300 hover:shadow-xs"
              >
                <div className="grid items-center gap-4 md:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-brand-navy border border-blue-200/60">
                    <Truck size={20} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-sm font-bold text-brand-navy">{row.wrrNumber}</p>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          row.status === "confirmed"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : row.status === "receiving_in_progress"
                            ? "bg-amber-50 text-amber-700 border border-amber-200"
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        {STATUS_LABELS[row.status] ?? row.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-body text-body-sm font-semibold text-text-primary">
                      {row.vendorPartyName ?? row.vendorPartyId} · <span className="font-mono font-normal text-text-secondary">{FLOW_LABELS[row.flowType] ?? row.flowType}</span>
                    </p>
                  </div>
                  <div className="md:text-right">
                    <p className="font-label text-label-xs font-bold uppercase tracking-wider text-text-grey">Created</p>
                    <p className="mt-0.5 font-mono text-body-sm font-semibold text-text-primary">
                      {formatDate(row.createdAt, formatPreferences)}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Link
                      href={`/receiving/${row.id}/receive`}
                      className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand-navy px-4 text-base font-bold text-white hover:bg-brand-navy/90 active:scale-98 transition-all"
                    >
                      Begin Receiving
                    </Link>
                    {canCancel && <details className="relative">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-xl border border-rose-300 px-3 font-label text-label-xs font-bold text-rose-700 hover:bg-rose-50">Cancel</summary>
                      <div className="absolute right-0 top-full z-20 mt-2 w-64 rounded-xl border border-rose-200 bg-white p-3 text-left shadow-lg">
                        <p className="text-xs text-slate-700">Cancel this WRR? It will remain in audit history and leave the active queue.</p>
                        <form action={handleCancel} className="mt-2">
                          <input type="hidden" name="wrrId" value={row.id} />
                      <button type="submit" className="min-h-11 w-full rounded-lg bg-rose-700 px-3 text-sm font-bold text-white hover:bg-rose-800">Confirm cancellation</button>
                        </form>
                      </div>
                    </details>}
                  </div>
                </div>
              </article>
            ))
          )}
        </div>

        {/* Pagination controls */}
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between font-body text-body-sm text-text-grey">
            <span>
              Page {currentPage} of {totalPages} ({total} total)
            </span>
            <div className="flex gap-2">
              {currentPage > 1 && (
                <Link
                  href={`/receiving?page=${currentPage - 1}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-200 bg-surface-white px-3 font-label text-label-xs font-semibold text-on-surface hover:bg-slate-50 transition-colors"
                >
                  Previous
                </Link>
              )}
              {currentPage < totalPages && (
                <Link
                  href={`/receiving?page=${currentPage + 1}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-200 bg-surface-white px-3 font-label text-label-xs font-semibold text-on-surface hover:bg-slate-50 transition-colors"
                >
                  Next
                </Link>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

// ─── WRRs tab — all statuses, "New WRR" button gated by receiving.confirm ─────

async function WrrsTab({
  statusFilter,
  pageParam,
  pageSizeParam,
  search,
  sort,
  direction,
  filtersParam,
  createdWrrId,
  canCreate,
}: {
  statusFilter?: string;
  pageParam?: string;
  pageSizeParam?: string;
  search?: string;
  sort?: string;
  direction?: string;
  filtersParam?: string;
  createdWrrId?: string;
  canCreate: boolean;
}) {
  const currentPage = Math.max(1, Number(pageParam ?? "1") || 1);
  const parsedPageSize = Number(pageSizeParam ?? 25);
  const pageSize = [10, 25, 50, 100].includes(parsedPageSize) ? parsedPageSize : 25;
  const validSorts = new Set(["wrrNumber", "flowType", "status", "vendorPartyName", "createdAt"]);
  const sorting: SortingState = [{ id: sort && validSorts.has(sort) ? sort : "createdAt", desc: direction !== "asc" }];
  const filters = parseWrrFilters(filtersParam);
  const offset = (currentPage - 1) * pageSize;
  const status =
    statusFilter && statusFilter !== "" ? statusFilter : undefined;

  let rows: WrrDocumentRow[];
  let total: number;
  try {
    ({ rows, total } = await withReceivingReadTimeout(listWrrDocuments(db, {
      limit: pageSize,
      offset,
      status,
      search,
      filters,
      sorting: sorting[0],
      newestFirst: true,
    })));
  } catch (error) {
    console.error("[receiving] WRR tab data failed", error);
    return <ReceivingDataError />;
  }

  // Creation returns to this queue with the new WRR ID so the operator gets
  // confirmation and a compact summary without leaving the queue context.
  // Only query canonical UUIDs; other URL values are ignored safely.
  let createdWrr: Awaited<ReturnType<typeof getWrrDocument>> = null;
  if (createdWrrId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(createdWrrId)) {
    try {
      createdWrr = await withReceivingReadTimeout(getWrrDocument(db, createdWrrId));
    } catch (error) {
      console.error("[receiving] created WRR confirmation failed", error);
    }
  }

  return (
    <div className="mt-6">
      {createdWrr ? (
        <section aria-labelledby="wrr-created-heading" role="status" className="mb-4 rounded-xl border border-status-available/30 bg-status-available/5 p-4 shadow-elevation-1 sm:p-5">
          <h2 id="wrr-created-heading" className="font-heading text-lg font-bold text-on-surface">WRR created and added to the work queue</h2>
          <p className="mt-1 font-body text-sm text-text-grey">Review this staged shipment here, then open it when receiving begins.</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="font-label text-text-grey">WRR number</dt><dd className="mt-1 font-mono font-semibold text-on-surface">{createdWrr.wrrNumber}</dd></div>
            <div><dt className="font-label text-text-grey">Organization</dt><dd className="mt-1 font-semibold text-on-surface">{createdWrr.vendorPartyName ?? "Not available"}</dd></div>
            <div><dt className="font-label text-text-grey">Flow</dt><dd className="mt-1 font-semibold capitalize text-on-surface">{createdWrr.flowType}</dd></div>
            <div><dt className="font-label text-text-grey">Expected lines</dt><dd className="mt-1 font-semibold text-on-surface">{createdWrr.items.length}</dd></div>
          </dl>
        </section>
      ) : null}
      <WrrFilterableTable rows={rows} total={total} canCreate={canCreate} pageIndex={currentPage - 1} pageSize={pageSize} search={search ?? ""} sorting={sorting} filters={filters} />
    </div>
  );
}

function parseWrrFilters(raw?: string): ColumnFiltersState {
  if (!raw || raw.length > 4_000) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set(["wrrNumber", "flowType", "status", "vendorPartyName", "createdAt"]);
    return parsed.flatMap((entry): ColumnFiltersState => {
      if (!entry || typeof entry !== "object" || !("id" in entry) || !("value" in entry) || typeof entry.id !== "string" || !validIds.has(entry.id)) return [];
      const value = entry.value;
      if (entry.id === "flowType" && Array.isArray(value) && value.every((item) => typeof item === "string")) return [{ id: entry.id, value }];
      if (["wrrNumber", "vendorPartyName"].includes(entry.id) && readTextFilterValue(value)) return [{ id: entry.id, value }];
      if (entry.id === "status" && typeof value === "string") return [{ id: entry.id, value }];
      if (entry.id === "createdAt" && Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "string" && (!item || /^\d{4}-\d{2}-\d{2}$/.test(item)))) return [{ id: entry.id, value }];
      return [];
    });
  } catch {
    return [];
  }
}

// ─── Incoming Ledger tab ──────────────────────────────────────────────────────

async function LedgerTab({ filters, page, pageSize: pageSizeParam, sort, direction }: { filters: IncomingLedgerFilters; page?: string; pageSize?: string; sort?: string; direction?: string }) {
  const requestedPage = page && /^\d+$/.test(page) ? Math.max(1, Math.min(Number(page), 100_000)) : 1;
  const parsedPageSize = Number(pageSizeParam ?? 100);
  const pageSize = [10, 25, 50, 100].includes(parsedPageSize) ? parsedPageSize : 100;
  const validSorts = new Set(["transactionNumber", "movementType", "createdAt", "itemCode", "itemName", "lotNumber", "ipNumber", "qty", "locationLabel", "wrrNumber", "organizationName"]);
  const sorting = { id: sort && validSorts.has(sort) ? sort : "createdAt", desc: direction !== "asc" };
  const offset = (requestedPage - 1) * pageSize;
  let result: Awaited<ReturnType<typeof listIncomingLedger>>;
  try {
    result = await withReceivingReadTimeout(
      listIncomingLedger(db, { ...filters, limit: pageSize, offset, sorting }),
    );
  } catch (error) {
    console.error("[receiving] ledger data failed", error);
    return <ReceivingDataError />;
  }

  if (!result) {
    return <p role="alert" className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Enter a valid date range and inventory model, then try again.</p>;
  }

  return (
    <div className="mt-6">
      <WrrLedgerFilterableTable rows={result.rows} total={result.total} filters={filters} pageIndex={requestedPage - 1} pageSize={pageSize} sorting={[{ id: sorting.id, desc: sorting.desc }]} />
    </div>
  );
}
