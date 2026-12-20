// Inventory — Stock View, Pallet Monitoring, Pick Lists, and Inspection.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §3 (route),
//     §9 (Outgoing ledger design — ledger content moved to /outgoing per
//     2026-08-09 PO restructuring)
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R5.3, R5.7 (pick_list exposure)
//   specs/11-transfer-and-inspection — Inspection tab renders the merged
//     transfer + inspection queue (listInspectionAndTransferQueue), gated
//     independently on transfer.view / inspection.perform. "Inspection"
//     replaces the retired "Daily Inspection" label per Terminology
//     Alignment §12.
//   specs/00-steering/ui-ux-design-plan.md §3 (office tab pattern), §6
//     (office surface, Level 1 elevation)
//   specs/00-steering/revision-log.md (2026-08-09 restructuring — Ledger tab
//     moved to /outgoing; new Stock View and Daily Inspection placeholder tabs)
//
// Surface: Office — desktop-first, secondary mobile support.
// Permission gate: pick_list.read

import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Download, ArrowLeftRight, FileText, Check, ShieldCheck } from "@/components/ui/icons";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listStockView } from "@/lib/db/queries/inventory";
import { listPalletEventsForPallets, listPalletMonitoring, type PalletMonitorFilter, type PalletMonitorSort } from "@/lib/db/queries/pallet-monitoring";
import { listPickLists } from "@/lib/db/queries/withdrawals";
import { listActiveEndCustomers, listActiveCustomerFlowParties } from "@/lib/db/queries/parties";
import { listInspectionAndTransferQueue } from "@/lib/db/queries/transfers";
import { evaluateExpiry } from "@/lib/inventory/expiry-policy";
import { WorkflowState } from "@/components/ui/WorkflowState";
import { resolveInventoryTab, type TabKey } from "./_lib/resolveInventoryTab";
import { InspectionTab } from "./_components/InspectionTab";
import { MultiItemPickListDraft } from "./_components/MultiItemPickListDraft";
import { ToPickQueue } from "./_components/ToPickQueue";
import { StockViewFilterableRegister } from "./_components/StockViewFilterableRegister";
import { PalletMonitoringTable } from "./_components/PalletMonitoringTable";
import { approveCycleCountAction, createCycleCountAction, postCycleCountAction, recordCycleCountAction, rejectCycleCountAction, requestCycleCountRecountAction, submitCycleCountAction, createPickList, requestPickListOverride } from "./actions";
import { PageContainer, PageHeader } from "@/components/ui/Page";
import { StockCountTab } from "./_components/StockCountTab";
import { AutoDismissNotice } from "./_components/AutoDismissNotice";
import { getCycleCountSession, listCountLocations, listCycleCountSessions } from "@/lib/db/queries/cycle-count";
import { groupStockByItem } from "./_lib/stockGrouping";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "stock-view", label: "Stock View" },
  { key: "pallet-monitoring", label: "Pallet Monitoring" },
  { key: "pick-lists", label: "Pick Lists" },
  { key: "inspection", label: "Inspection" },
  { key: "stock-count", label: "Stock Count" },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ tab?: string; q?: string; page?: string; size?: string; filter?: string; sort?: string; count?: string; error?: string; pickListView?: string; pickListError?: string; overrideRequested?: string; pickListCreated?: string }>;
}

export default async function InventoryPage({ searchParams }: PageProps) {
  const { tab: tabParam, q, page: palletPageParam, size: palletSizeParam, filter: palletFilterParam, sort: palletSortParam, count: countId, error: countError, pickListView, pickListError, overrideRequested, pickListCreated } = await searchParams;

  const activeTab: TabKey = resolveInventoryTab(tabParam);

  const pickListErrorMessages: Record<string, { primary: string; next: string }> = {
    forbidden: {
      primary: "Your account does not have permission to generate pick lists.",
      next: "Ask an administrator to grant the required inventory permission.",
    },
    fifo_override_required: {
      primary: "The selected location is not the current FIFO/FEFO source.",
      next: "Choose the recommended source or submit the required override request.",
    },
    override_single_pallet_required: {
      primary: "Supervisor approval can cover only one alternate pallet/location per request.",
      next: "Keep the recommended FIFO/FEFO locations in the split, or submit approval for one alternate location at a time.",
    },
    provisional_item_code: {
      primary: "This item is missing its enrolled supplier/DSGC item code.",
      next: "Open Item Master, add the required code for this Inventory Model, then refresh and try again.",
    },
    no_rate_configured: {
      primary: "No active Trading price is configured for this organization and item.",
      next: "Ask an administrator to configure the Trading rate card, then retry.",
    },
    fx_rate_required: {
      primary: "A current exchange rate is required before this Trading pick list can be created.",
      next: "Ask an administrator to publish the current FX rate, then retry.",
    },
    price_invalid: {
      primary: "The configured Trading price is invalid.",
      next: "Ask an administrator to correct the rate card before retrying.",
    },
    insufficient_stock: {
      primary: "The available stock changed before the reservation completed.",
      next: "Refresh the inventory and choose a new allocation.",
    },
    unable_to_reserve_stock: {
      primary: "The selected stock is no longer available for this Organization and location.",
      next: "Refresh inventory, select the current FIFO location, and try again.",
    },
    pallet_traceability_incomplete: {
      primary: "The stock is not fully linked to active Pallet IDs and storage locations.",
      next: "Reconcile the pallet contents and location quantities, then refresh and retry.",
    },
    quantity_must_match_spq: {
      primary: "The requested quantity must make complete boxes.",
      next: "Enter a total quantity that divides evenly by the enrolled SPQ.",
    },
    stale_record: {
      primary: "This record changed in another session.",
      next: "Refresh the page and try again.",
    },
  };

  const resolver = await createPageResolver();

  if (activeTab === "stock-view") {
    const [stockPermission, inventoryPermission] = await Promise.all([
      requirePermission(resolver, "pick_list.read"),
      requirePermission(resolver, "inventory.read"),
    ]);
    if (stockPermission.kind !== "authorized" && inventoryPermission.kind !== "authorized") notFound();
  }
  const requiredPermission = activeTab === "stock-view"
    ? null
    : activeTab === "pallet-monitoring"
      ? "inventory.read"
      : activeTab === "stock-count"
      ? "cycle_count.view"
      : activeTab === "inspection"
        ? null // InspectionTabSection checks its transfer/inspection capabilities.
        : "pick_list.read";
  if (requiredPermission) {
    const permission = await requirePermission(resolver, requiredPermission);
    if (permission.kind !== "authorized") notFound();
  }

  return (
    <PageContainer>
      <PageHeader
        title="Master Inventory"
        description="Review stock, original pallets, pick lists, and inspection work."
      />
      <div
        role="tablist"
        aria-label="Inventory sections"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/30"
      >
        <div className="flex gap-6 overflow-x-auto">
          {TABS.map((tab) => {
            const isActive = tab.key === activeTab;
            const href =
              tab.key === "stock-view"
                ? "/inventory"
                : tab.key === "pallet-monitoring"
                  ? "/inventory?tab=pallet-monitoring"
                : tab.key === "pick-lists"
                  ? "/inventory?tab=pick-lists"
                  : tab.key === "inspection"
                    ? "/inventory?tab=inspection"
                    : "/inventory?tab=stock-count";
            return (
              <Link
                key={tab.key}
                href={href}
                role="tab"
                aria-selected={isActive}
                className={`flex h-12 shrink-0 items-center border-b-2 px-1 font-label text-label font-semibold tracking-[0.03em] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy ${isActive
                    ? "border-on-surface text-on-surface"
                    : "border-transparent text-text-grey hover:text-on-surface"
                  }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>
        {activeTab === "stock-view" && (
          <div className="flex items-center pb-2">
            <Link
              href="/inventory/export"
              className="inline-flex h-11 items-center gap-2 rounded bg-on-surface px-4 font-label text-label font-semibold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
            >
              <Download size={16} aria-hidden="true" />
              Export Excel
            </Link>
          </div>
        )}
      </div>

      {pickListError && (
        <WorkflowState
          kind="error"
          title="Pick list was not created"
          description={`${pickListErrorMessages[pickListError]?.primary ?? `Request could not be completed (${pickListError.replaceAll(",", ", ")}).`} ${pickListErrorMessages[pickListError]?.next ?? "Review the current Organization and available quantity, then try again."}`}
          actionLabel="Refresh inventory"
          actionHref="/inventory"
          className="mt-4"
          testId="pick-list-generation-error"
        />
      )}

      {overrideRequested && (
        <AutoDismissNotice>
          <div role="status" className="mt-4 flex items-start gap-2.5 rounded-lg border border-status-available/40 bg-status-available/10 p-3">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-status-available" aria-hidden="true" />
            <div><p className="font-heading text-body-sm font-bold text-on-surface">Override sent for approval</p><p className="mt-0.5 font-body text-body-xs text-text-grey">{overrideRequested} is waiting for another supervisor. Return here after approval to generate the locked pick list.</p></div>
          </div>
        </AutoDismissNotice>
      )}

      {activeTab === "stock-view" ? (
        <StockViewTab query={q} />
      ) : activeTab === "pallet-monitoring" ? (
        <PalletMonitoringTab query={q} page={Number(palletPageParam) || 1} pageSize={Number(palletSizeParam) || 10} filter={palletFilterParam} sort={palletSortParam} />
      ) : activeTab === "pick-lists" ? (
        <PickListsTab
          createdPickListId={pickListCreated}
          view={pickListView === "deleted" ? "deleted" : "open"}
        />
      ) : activeTab === "stock-count" ? (
        <StockCountTabSection countId={countId} error={countError} />
      ) : (
        <InspectionTabSection />
      )}
    </PageContainer>
  );
}

async function StockCountTabSection({ countId, error }: { countId?: string; error?: string }) {
  const [locations, sessions, active] = await Promise.all([
    listCountLocations(db),
    listCycleCountSessions(db),
    countId ? getCycleCountSession(db, countId) : Promise.resolve(null),
  ]);
  return <StockCountTab locations={locations} sessions={sessions} active={active} error={error} createAction={createCycleCountAction} recordAction={recordCycleCountAction} submitAction={submitCycleCountAction} approveAction={approveCycleCountAction} rejectAction={rejectCycleCountAction} recountAction={requestCycleCountRecountAction} postAction={postCycleCountAction} />;
}

// ─── Stock View tab (default) ─────────────────────────────────────────────────

async function StockViewTab({ query }: { query?: string }) {
  const rows = await listStockView(db);
  const normalizedQuery = query?.trim().toLowerCase() ?? "";
  const items = groupStockByItem(rows).filter((item) => !normalizedQuery
    || `${item.itemCode} ${item.itemName} ${item.lotNumbers} ${item.locationLabels}`.toLowerCase().includes(normalizedQuery)
  );

  return (
    <div className="mt-5 space-y-4">
      {items.length === 0 ? (
        <div className="rounded-xl border border-outline-variant bg-surface-white px-6 py-12 text-center shadow-elevation-1">
          <p className="font-body text-body-md text-text-grey">No stock rows match this search.</p>
          <p className="mt-2 font-body text-body-sm text-text-grey">Clear the search or adjust the item, lot, or location filters. Stock calculations are unchanged by these display filters.</p>
        </div>
      ) : <StockViewFilterableRegister items={items} />}
    </div>
  );
}

async function PalletMonitoringTab({ query, page, pageSize, filter, sort }: { query?: string; page: number; pageSize: number; filter?: string; sort?: string }) {
  const safePageSize = [10, 25, 50, 100].includes(pageSize) ? pageSize : 10;
  const safePage = Math.max(1, page);
  const allowedFilters: PalletMonitorFilter[] = ["all", "available", "partially-dispatched", "dispatched", "fully-reserved", "unavailable", "no-stock"];
  const allowedSorts: PalletMonitorSort[] = ["received-desc", "received-asc", "pallet-asc", "pallet-desc", "cartons-desc", "cartons-asc"];
  const selectedFilter = allowedFilters.includes(filter as PalletMonitorFilter) ? filter as PalletMonitorFilter : "all";
  const selectedSort = allowedSorts.includes(sort as PalletMonitorSort) ? sort as PalletMonitorSort : "pallet-asc";
  const clearSearchParams = new URLSearchParams({ tab: "pallet-monitoring" });
  if (selectedFilter !== "all") clearSearchParams.set("filter", selectedFilter);
  if (selectedSort !== "pallet-asc") clearSearchParams.set("sort", selectedSort);
  if (safePageSize !== 10) clearSearchParams.set("size", String(safePageSize));
  const result = await listPalletMonitoring(db, {
    search: query,
    limit: safePageSize,
    offset: (safePage - 1) * safePageSize,
    filter: selectedFilter,
    sort: selectedSort,
    originalPalletsOnly: true,
  });
  const events = await listPalletEventsForPallets(db, result.rows.map((pallet) => pallet.palletId));

  return (
    <section aria-label="Pallet monitoring" className="mt-4 overflow-hidden rounded-2xl border border-slate-200/80 bg-surface-white shadow-xs">
      <form action="/inventory" method="get" className="flex flex-col gap-2 border-b border-slate-200/70 bg-[#F9F9F6] p-3.5 sm:flex-row sm:items-end">
        <input type="hidden" name="tab" value="pallet-monitoring" />
        {selectedSort !== "pallet-asc" && <input type="hidden" name="sort" value={selectedSort} />}
        {safePageSize !== 10 && <input type="hidden" name="size" value={safePageSize} />}
        <label className="min-w-0 flex-1 font-label text-label-sm font-semibold text-on-surface">
          Search pallets
          <input
            type="search"
            name="q"
            defaultValue={query ?? ""}
            placeholder="Pallet ID, item, lot, or location"
            className="mt-1 block h-11 w-full rounded-xl border border-slate-200 bg-surface-white px-3 font-body text-body-sm font-normal text-on-surface placeholder:text-text-grey shadow-xs focus:border-brand-navy focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
          />
        </label>
        <label className="font-label text-label-sm font-semibold text-on-surface sm:w-52">
          Status
          <select name="filter" defaultValue={selectedFilter} className="mt-1 block h-11 w-full rounded-xl border border-slate-200 bg-surface-white px-3 font-body text-body-sm font-normal text-on-surface focus:border-brand-navy focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
            <option value="all">All pallets</option>
            <option value="available">Available</option>
            <option value="partially-dispatched">Partially dispatched</option>
            <option value="dispatched">Dispatched</option>
            <option value="fully-reserved">Reserved</option>
            <option value="unavailable">Unavailable</option>
            <option value="no-stock">No stock</option>
          </select>
        </label>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-navy px-4 font-label text-label-sm font-semibold text-surface-white shadow-xs hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">
          Search
        </button>
        {query && <Link href={`/inventory?${clearSearchParams.toString()}`} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-surface-white px-3 font-label text-label-sm font-semibold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Clear</Link>}
      </form>
      <PalletMonitoringTable rows={result.rows} events={events} total={result.total} page={safePage} pageSize={safePageSize} query={query ?? ""} filter={selectedFilter} sort={selectedSort} />
    </section>
  );
}

// ─── Pick Lists tab ───────────────────────────────────────────────────────────

async function PickListsTab({ createdPickListId, view }: { createdPickListId?: string; view: "open" | "deleted" }) {
  const isDeleted = view === "deleted";
  // Only allocated lists belong in this To Pick view. Picked lists move to the
  // Dispatch queue and dispatched records remain in the Outgoing Ledger.
  const [{ rows }, stockRows] = await Promise.all([
    listPickLists(db, { limit: 50, offset: 0, ...(isDeleted ? { deleted: true } : { status: "allocated" }) }),
    listStockView(db),
  ]);
  const [endCustomers, customers] = await Promise.all([
    listActiveEndCustomers(db),
    listActiveCustomerFlowParties(db),
  ]);

  return (
    <div className="mt-6 space-y-6">
      {/* Segmented View Switcher */}
      <div className="flex items-center gap-1.5 rounded-2xl border border-outline-variant/30 bg-surface-white p-1.5 shadow-xs w-fit" aria-label="Pick list views">
        <Link
          href="/inventory?tab=pick-lists"
          className={`flex items-center gap-2 rounded-xl px-4 py-2 font-label text-label font-bold transition-all ${
            !isDeleted
              ? "bg-brand-navy text-surface-white shadow-xs"
              : "text-text-grey hover:bg-surface-light-grey hover:text-on-surface"
          }`}
        >
          <span>Open Queue</span>
          {!isDeleted && rows.length > 0 && (
            <span className="rounded-full bg-surface-white/20 px-2 py-0.5 font-mono text-mono-xs text-surface-white">
              {rows.length}
            </span>
          )}
        </Link>
        <Link
          href="/inventory?tab=pick-lists&pickListView=deleted"
          className={`flex items-center gap-2 rounded-xl px-4 py-2 font-label text-label font-bold transition-all ${
            isDeleted
              ? "bg-brand-navy text-surface-white shadow-xs"
              : "text-text-grey hover:bg-surface-light-grey hover:text-on-surface"
          }`}
        >
          <span>Archived / Deleted</span>
        </Link>
      </div>

      {isDeleted ? (
        <ToPickQueue rows={rows} isDeleted={true} />
      ) : (
        <>
          {createdPickListId && (
            <AutoDismissNotice>
              <section
                role="status"
                className="rounded-xl border border-status-available/40 bg-status-available/5 p-3 shadow-xs"
              >
                <div className="flex items-start gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-status-available text-surface-white shadow-xs">
                    <Check size={16} strokeWidth={3} />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-heading text-body-md font-bold text-on-surface">
                      Pick list created and added to the To Pick Queue.
                    </h3>
                    <p className="mt-0.5 font-body text-body-xs text-text-grey">
                      The list is active in the To Pick Queue. Review or print the PDF, then approve it to move it to Dispatch. Create a replacement draft for corrections.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Link
                        href={`/pick-lists/${createdPickListId}/print`}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-outline-variant/60 bg-surface-white px-3 font-label text-label-sm font-bold text-on-surface shadow-xs hover:bg-surface-light-grey"
                      >
                        <FileText size={14} />
                        <span>View PDF</span>
                      </Link>
                      <Link
                        href={`/pick-lists/${createdPickListId}/pick`}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 font-label text-label-sm font-bold text-surface-white shadow-xs hover:bg-primary/90 active:scale-[0.98] transition-all"
                      >
                        <ShieldCheck size={14} />
                        <span>Review &amp; Approve</span>
                      </Link>
                    </div>
                  </div>
                </div>
              </section>
            </AutoDismissNotice>
          )}

          <div id="draft-generator">
            <MultiItemPickListDraft
              endCustomers={endCustomers}
              customers={customers}
              stock={stockRows.filter((row) => evaluateExpiry({ ...row, expiryPolicy: row.expiryPolicy ?? "block_release" }).eligible).map((row) => ({
                itemId: row.itemId,
                itemCode: row.itemCode,
                itemName: row.itemName,
                supplierItemCode: row.supplierItemCode ?? null,
                dsgcItemNumber: row.dsgcItemNumber ?? null,
                customerItemCode: row.customerItemCode ?? null,
                organizationId: row.organizationId ?? null,
                organizationName: row.organizationName ?? null,
                flowType: row.flowType,
                uom: row.uom,
                volumeCbm: row.volumeCbm ?? null,
                spq: row.spq ?? 1,
                balanceId: row.balanceId ?? `${row.lotId}:${row.locationId}`,
                lotId: row.lotId,
                lotNumber: row.lotNumber,
                receivedAt: row.receivedAt,
                expiryDate: row.expiryDate,
                expiryPolicy: row.expiryPolicy,
                expiryPolicyVersion: row.expiryPolicyVersion,
                isPerishable: row.isPerishable,
                manufactureDate: row.manufactureDate ?? null,
                locationId: row.locationId,
                locationLabel: row.locationLabel,
                availableQty: row.qtyRemaining - row.qtyCommitted,
              }))}
              createAction={createPickList}
              overrideAction={requestPickListOverride}
            />
          </div>

          <ToPickQueue rows={rows} />
        </>
      )}
    </div>
  );
}

// ─── Inspection tab — merged transfer + inspection queue ──────────────────────
//
// The Master-Inventory-initiated entry point into the shared transfer +
// inspection work queue (specs/11-transfer-and-inspection R2.2, R2.3).
// transfer.view and inspection.perform are checked independently — a caller
// missing one still sees the other row type, matching
// listInspectionAndTransferQueue's includeTransfers/includeInspections
// contract (see its doc comment in lib/db/queries/transfers.ts).

async function InspectionTabSection() {
  const resolver = await createPageResolver();

  const includeTransfers =
    (await requirePermission(resolver, "transfer.view")).kind === "authorized";
  const includeInspections =
    (await requirePermission(resolver, "inspection.perform")).kind === "authorized";
  const canRequestTransfer =
    (await requirePermission(resolver, "transfer.request")).kind === "authorized";

  const rows = await listInspectionAndTransferQueue(db, {
    limit: 50,
    offset: 0,
    includeTransfers,
    includeInspections,
  });

  return (
    <div className="mt-6">
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-heading text-headline-md font-semibold text-on-surface">Inspection & Movement Hub</h2>
          <p className="mt-1 font-body text-body-md text-text-grey">
            Warehouse quality verification, hold bay inspections, and rack relocation transfers.
          </p>
        </div>
        {canRequestTransfer && (
          <Link
            href="/transfers/new"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 font-label text-label font-bold text-white shadow-xs hover:bg-brand-navy/90 active:scale-[0.98] transition-all"
          >
            <ArrowLeftRight size={16} />
            <span>+ New Transfer Request</span>
          </Link>
        )}
      </div>

      <InspectionTab rows={rows} />
    </div>
  );
}
