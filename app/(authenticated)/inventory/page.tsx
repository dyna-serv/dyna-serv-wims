// Inventory — office withdrawal hub: Stock View + Pick Lists + Inspection tabs.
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
import { CheckCircle2, Download, ArrowLeftRight, FileText, Check } from "@/components/ui/icons";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listStockView, type StockViewRow } from "@/lib/db/queries/inventory";
import { listPickLists } from "@/lib/db/queries/withdrawals";
import { listInspectionAndTransferQueue } from "@/lib/db/queries/transfers";
import { WorkflowState } from "@/components/ui/WorkflowState";
import { resolveInventoryTab, type TabKey } from "./_lib/resolveInventoryTab";
import { InspectionTab } from "./_components/InspectionTab";
import { CreatePickListLink } from "../pick-lists/_components/CreatePickListLink";
import { ToPickQueue } from "./_components/ToPickQueue";
import { StockViewFilterableRegister, type GroupedItem } from "./_components/StockViewFilterableRegister";
import { approveCycleCountAction, createCycleCountAction, lookupPalletForCycleCount, postCycleCountAction, recordCycleCountAction, rejectCycleCountAction, requestCycleCountRecountAction, submitCycleCountAction } from "./actions";
import { piecesToBoxes } from "@/lib/inventory/quantities";
import { evaluateExpiry } from "@/lib/inventory/expiry-policy";
import { PageContainer, PageHeader } from "@/components/ui/Page";
import { StockCountTab } from "./_components/StockCountTab";
import { AutoDismissNotice } from "./_components/AutoDismissNotice";
import { getCycleCountSession, listCountLocations, listCycleCountSessions } from "@/lib/db/queries/cycle-count";
import floorParity from "@/components/ui/FloorPageParity.module.css";
import { listPalletInventory } from "@/lib/db/queries/pallet-inventory";
import { PalletInventoryRegister } from "./_components/PalletInventoryRegister";
import { StockViewWarehouseSummary } from "./_components/StockViewWarehouseSummary";
import { listPalletMonitoring } from "@/lib/db/queries/pallet-monitoring";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "stock-view", label: "Stock View" },
  { key: "pick-lists", label: "Pick Lists" },
  { key: "inspection", label: "Inspection" },
  { key: "pallets", label: "Pallets" },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ tab?: string; q?: string; count?: string; error?: string; pickListView?: string; pickListError?: string; overrideRequested?: string; pickListCreated?: string }>;
}

export default async function InventoryPage({ searchParams }: PageProps) {
  const { tab: tabParam, q, count: countId, error: countError, pickListView, pickListError, overrideRequested, pickListCreated } = await searchParams;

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
    no_available_stock: {
      primary: "No available stock matches this item and Inventory Model.",
      next: "Receive or locate stock first, then refresh the Pick List.",
    },
    unable_to_reserve_stock: {
      primary: "The selected stock is no longer available for this Organization and location.",
      next: "Refresh inventory, select the current FIFO location, and try again.",
    },
    delete_approval_started: {
      primary: "This Pick List has an approval request and can no longer be deleted.",
      next: "Use the approval history to review its status.",
    },
    delete_work_started: {
      primary: "Physical work has started for this Pick List, so it cannot be deleted.",
      next: "Continue the existing workflow from Outgoing.",
    },
    delete_reservation_changed: {
      primary: "The stock reservation changed before the Pick List could be deleted.",
      next: "Refresh the queue and review the current reservation.",
    },
    delete_forbidden: {
      primary: "Your account does not have permission to delete this Pick List.",
      next: "Ask an administrator for access.",
    },
    delete_unavailable: {
      primary: "This Pick List is no longer an editable draft.",
      next: "Refresh the queue to see its current status.",
    },
    pick_list_schema_outdated: {
      primary: "The Pick List could not be created because the database needs the latest Pick List update. No stock was reserved.",
      next: "Ask an administrator to apply the update, then try again.",
    },
    carton_traceability_incomplete: {
      primary: "The available Pallet IDs do not cover this allocation.",
      next: "Ask a supervisor to reconcile pallet quantities for the selected lot and location, then refresh and retry.",
    },
    carton_traceability_conflict: {
      primary: "Pallet availability changed before this pick list was committed.",
      next: "Refresh the inventory and review the current FIFO/FEFO pallet availability.",
    },
    pallet_traceability_incomplete: {
      primary: "The available Pallet IDs do not cover this allocation.",
      next: "Ask a supervisor to reconcile pallet quantities for the selected lot and location, then refresh and retry.",
    },
    pallet_traceability_conflict: {
      primary: "Pallet availability changed before this pick list was committed.",
      next: "Refresh the inventory and review the current FIFO/FEFO pallet availability.",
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

  // Gate: pick_list.read required for all tabs on this hub.
  const [permResult, countPermission, inventoryPermission, generatePermission, executePermission] = await Promise.all([
    requirePermission(resolver, "pick_list.read"),
    activeTab === "stock-count" ? requirePermission(resolver, "cycle_count.view") : Promise.resolve(null),
    requirePermission(resolver, "inventory.read"),
    activeTab === "pick-lists" ? requirePermission(resolver, "pick_list.generate") : Promise.resolve(null),
    activeTab === "pick-lists" ? requirePermission(resolver, "pick_list.execute") : Promise.resolve(null),
  ]);
  if (activeTab === "stock-count" && countPermission?.kind !== "authorized") {
    notFound();
  }
  if (activeTab === "pallets" && inventoryPermission.kind !== "authorized") notFound();
  const canViewPallets = inventoryPermission.kind === "authorized";
  if (activeTab !== "stock-count" && activeTab !== "pallets" && permResult.kind !== "authorized") {
    notFound();
  }
  const canManageMigration = permResult.kind === "authorized" &&
    permResult.context.activeRoleKeys.includes("administrator");

  const canGenerate = generatePermission?.kind === "authorized";
  const canManageDrafts = executePermission?.kind === "authorized";

  return (
    <PageContainer className={floorParity.floorPage}>
      <PageHeader
        title="Master Inventory"
        description="Search stock, generate pick lists, and review inspection work."
      />
      <nav
        aria-label="Inventory sections"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/30"
      >
        <div data-floor-tabs className="flex w-full flex-wrap items-center gap-6 overflow-x-auto">
          {TABS.filter((tab) => tab.key !== "pallets" || canViewPallets).map((tab) => {
            const isActive = tab.key === activeTab;
            const href =
              tab.key === "stock-view"
                ? "/inventory"
                : tab.key === "pick-lists"
                  ? "/inventory?tab=pick-lists"
                  : tab.key === "inspection"
                    ? "/inventory?tab=inspection"
                    : tab.key === "stock-count" ? "/inventory?tab=stock-count" : "/inventory?tab=pallets";
            return (
              <Link
                key={tab.key}
                href={href}
                aria-current={isActive ? "page" : undefined}
                className={`flex h-12 shrink-0 items-center border-b-2 px-1 font-label text-label font-semibold tracking-[0.03em] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy ${isActive
                    ? "border-on-surface text-on-surface"
                    : "border-transparent text-text-grey hover:text-on-surface"
                  }`}
              >
                {tab.label}
              </Link>
            );
          })}
          {activeTab === "stock-view" && (
            <Link
              href="/inventory/export"
              data-export-excel
              className="ml-auto inline-flex h-11 min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-on-surface px-2.5 font-label text-sm font-semibold text-surface-white hover:bg-on-surface/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2"
            >
              <Download size={14} aria-hidden="true" />
              Export Excel
            </Link>
          )}
        </div>
      </nav>

      {pickListError && (
        <WorkflowState
          kind="error"
          title={pickListError.startsWith("delete_") ? "Pick List was not deleted" : "Pick list was not created"}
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
        <StockViewTab query={q} canManageMigration={canManageMigration} />
      ) : activeTab === "pick-lists" ? (
        <PickListsTab
          createdPickListId={pickListCreated}
          view={pickListView === "deleted" ? "deleted" : pickListView === "archived" ? "archived" : "open"}
          canGenerate={canGenerate}
          canManageDrafts={canManageDrafts}
        />
      ) : activeTab === "stock-count" ? (
        <StockCountTabSection countId={countId} error={countError} />
      ) : activeTab === "pallets" ? (
        <PalletInventoryTab query={q} />
      ) : (
        <InspectionTabSection />
      )}
    </PageContainer>
  );
}

async function PalletInventoryTab({ query }: { query?: string }) {
  const pallets = await listPalletInventory(db, query ?? "");
  return <PalletInventoryRegister pallets={pallets} initialQuery={query} />;
}

async function StockCountTabSection({ countId, error }: { countId?: string; error?: string }) {
  const [locations, sessions, active] = await Promise.all([
    listCountLocations(db),
    listCycleCountSessions(db),
    countId ? getCycleCountSession(db, countId) : Promise.resolve(null),
  ]);
  return <StockCountTab locations={locations} sessions={sessions} active={active} error={error} createAction={createCycleCountAction} recordAction={recordCycleCountAction} submitAction={submitCycleCountAction} approveAction={approveCycleCountAction} rejectAction={rejectCycleCountAction} recountAction={requestCycleCountRecountAction} postAction={postCycleCountAction} lookupPalletAction={lookupPalletForCycleCount} />;
}

// ─── Stock View tab (default) ─────────────────────────────────────────────────

async function StockViewTab({ query, canManageMigration }: { query?: string; canManageMigration: boolean }) {
  const [rows, warehouseSummary] = await Promise.all([
    listStockView(db),
    listPalletMonitoring(db, { limit: 1, filter: "with-stock", originalPalletsOnly: true }),
  ]);
  const normalizedQuery = query?.trim().toLowerCase() ?? "";
  const items = groupStockByItem(rows).filter((item) => !normalizedQuery || `${item.itemCode} ${item.itemName} ${item.categoryName ?? ""} ${item.subcategoryName ?? ""} ${item.lots.map((lot) => lot.lotNumber).join(" ")}`.toLowerCase().includes(normalizedQuery));

  return (
    <div className="mt-5 space-y-3">
      <StockViewWarehouseSummary
        cartonsOnHand={warehouseSummary.summary.cartonsOnHand}
        activePallets={warehouseSummary.summary.originalPallets}
        occupiedLocations={warehouseSummary.summary.occupiedLocations}
      />
      <div>
        {items.length === 0 ? (
          <div className="rounded-xl border border-outline-variant bg-surface-white px-6 py-12 text-center shadow-elevation-1">
            <p className="font-body text-body-md text-text-grey">
              No available stock is ready for allocation.
            </p>
            <p className="mt-2 font-body text-body-sm text-text-grey">
              Confirmed receipts appear here when their lots are available for picking.
            </p>
          </div>
        ) : (
          <StockViewFilterableRegister items={items} canManageMigration={canManageMigration} />
        )}
      </div>
    </div>
  );
}

// Aggregated lot shape after stacking multiple location rows for the same lot.
type AggregatedLot = {
  lotId: string;
  migrationBatchId?: string | null;
  lotNumber: string;
  lotStatus: string;
  manufactureDate: string | null;
  expiryDate: string | null;
  expiryPolicy?: "block_release" | "allow_with_acknowledgement";
  receivedAt: Date;
  // Stacked location tag: all locations this lot spans, comma-separated.
  locationLabels: string[];
  // Total available qty across all locations for this lot.
  availableQty: number;
  onHandQty: number;
  committedQty: number;
  expiryBlockedQty: number;
  expiryAcknowledgementRequiredQty: number;
  qualityUnavailableQty: number;
  // FEFO/FIFO priority within the item (1 = pick first).
  priority: number;
};

function groupStockByItem(rows: StockViewRow[]): GroupedItem[] {
  // First pass: group rows by itemId, then by lotId within each item.
  // The query already orders by (items.code, lots.expiry_date, lots.created_at)
  // so FEFO/FIFO order is preserved by the insertion sequence.
  const itemMap = new Map<string, {
    itemId: string; itemCode: string; itemName: string; organizationName: string | null; categoryName: string | null; subcategoryName: string | null; inventoryModel: string; uom: string; isPerishable: boolean; flowType: "vmi" | "trading" | "supplies"; organizationId: string | null;
    codes: string; customerName: string | null; totalIn: number; totalOut: number; spq: number; pcsOnHand: number; boxesOnHand: number; cbmOccupied: number;
    lotMap: Map<string, { lot: AggregatedLot }>;
    insertionOrder: string[]; // lot IDs in FEFO/FIFO order
  }>();

  for (const row of rows) {
    const availableQty = evaluateExpiry({ ...row, expiryPolicy: row.expiryPolicy ?? "block_release" }).eligible ? Math.max(0, row.qtyRemaining - row.qtyCommitted) : 0;
    const expiryState = evaluateExpiry({ ...row, expiryPolicy: row.expiryPolicy ?? "block_release" });
    const uncommitted = Math.max(0, row.qtyRemaining - row.qtyCommitted);

    let itemEntry = itemMap.get(row.itemId);
    if (!itemEntry) {
      itemEntry = {
        itemId: row.itemId,
        itemCode: row.itemCode,
        itemName: row.itemName,
        organizationName: row.organizationName ?? row.customerName ?? null,
        categoryName: row.categoryName ?? null,
        subcategoryName: row.subcategoryName ?? null,
        inventoryModel: row.inventoryModel ?? (row.flowType ? row.flowType.toUpperCase() : "TRADING"),
        uom: row.uom,
        isPerishable: row.isPerishable,
        flowType: row.flowType ?? "trading",
        organizationId: row.organizationId ?? null,
        codes: [row.supplierItemCode, row.customerItemCode, row.dsgcItemNumber].filter(Boolean).join(" · "),
        customerName: row.customerName ?? null,
        totalIn: 0,
        totalOut: 0,
        spq: row.spq ?? 1,
        pcsOnHand: 0,
        boxesOnHand: 0,
        cbmOccupied: 0,
        lotMap: new Map(),
        insertionOrder: [],
      };
      itemMap.set(row.itemId, itemEntry);
    }

    const spq = row.spq ?? itemEntry.spq ?? 1;
    itemEntry.spq = spq;
    const qtyReceived = row.qtyReceived ?? row.qtyRemaining;
    // lot_location_balances quantities are authoritative base units (pieces).
    // Boxes and CBM are derived from the enrolled packaging metadata.
    itemEntry.totalIn += qtyReceived;
    itemEntry.totalOut += Math.max(0, qtyReceived - row.qtyRemaining);
    itemEntry.pcsOnHand += row.qtyRemaining;
    itemEntry.boxesOnHand += piecesToBoxes(row.qtyRemaining, spq);
    itemEntry.cbmOccupied += piecesToBoxes(row.qtyRemaining, spq) * Number(row.volumeCbm ?? 0);

    // Aggregate location rows for the same lot (stacked location tag).
    let lotEntry = itemEntry.lotMap.get(row.lotId);
    if (!lotEntry) {
      itemEntry.insertionOrder.push(row.lotId);
      lotEntry = {
        lot: {
          lotId: row.lotId,
          migrationBatchId: row.migrationBatchId ?? null,
          lotNumber: row.lotNumber,
          lotStatus: row.lotStatus,
          manufactureDate: row.manufactureDate ?? null,
          expiryDate: row.expiryDate,
          expiryPolicy: row.expiryPolicy,
          receivedAt: row.receivedAt,
          locationLabels: [],
          availableQty: 0,
          onHandQty: 0,
          committedQty: 0,
          expiryBlockedQty: 0,
          expiryAcknowledgementRequiredQty: 0,
          qualityUnavailableQty: 0,
          priority: 0, // assigned in second pass
        },
      };
      itemEntry.lotMap.set(row.lotId, lotEntry);
    }

    lotEntry.lot.locationLabels.push(row.locationLabel);
    lotEntry.lot.availableQty += availableQty;
    lotEntry.lot.onHandQty += row.qtyRemaining;
    lotEntry.lot.committedQty += row.qtyCommitted;
    if (expiryState.pastExpiry && row.expiryPolicy === "block_release" && row.lotStatus === "available") {
      lotEntry.lot.expiryBlockedQty += uncommitted;
    } else if (expiryState.requiresAcknowledgement) {
      lotEntry.lot.expiryAcknowledgementRequiredQty += uncommitted;
    }
    if (row.lotStatus !== "available" || expiryState.error) {
      lotEntry.lot.qualityUnavailableQty += uncommitted;
    }
  }

  // Second pass: flatten into the final shape, assigning FEFO/FIFO priority
  // index (1-based) based on the insertion order the query already sorted.
  return [...itemMap.values()].map((entry) => {
    const lots = entry.insertionOrder.map((lotId, idx) => {
      const lot = entry.lotMap.get(lotId)!.lot;
      return { ...lot, priority: idx + 1 };
    });
    const totalQty = entry.pcsOnHand;
    return {
      itemId: entry.itemId,
      itemCode: entry.itemCode,
      itemName: entry.itemName,
      organizationName: entry.organizationName,
      categoryName: entry.categoryName,
      subcategoryName: entry.subcategoryName,
      inventoryModel: entry.inventoryModel,
      uom: entry.uom,
      isPerishable: entry.isPerishable,
      flowType: entry.flowType,
      organizationId: entry.organizationId,
      availableQty: lots.reduce((sum, l) => sum + l.availableQty, 0),
      codes: entry.codes,
      customerName: entry.customerName,
      lotNumbers: lots.map((lot) => lot.lotNumber).join(", "),
      locationLabels: [...new Set(lots.flatMap((lot) => lot.locationLabels))].join(", "),
      totalIn: entry.totalIn,
      totalOut: entry.totalOut,
      spq: entry.spq,
      boxesOnHand: entry.boxesOnHand,
      totalQty,
      pcsOnHand: entry.pcsOnHand,
      cbmOccupied: entry.cbmOccupied,
      lots,
    };
  });
}

// ─── Pick Lists tab ───────────────────────────────────────────────────────────

async function PickListsTab({ createdPickListId, view, canGenerate, canManageDrafts }: { createdPickListId?: string; view: "open" | "archived" | "deleted"; canGenerate: boolean; canManageDrafts: boolean }) {
  const isDeleted = view === "deleted";
  const isArchived = view === "archived";
  const { rows, total } = await listPickLists(db, {
    limit: 50, offset: 0, ...(isDeleted ? { deleted: true } : isArchived ? { archived: true } : { status: ["allocated", "for_picking", "pending_dispatch_approval"] }),
  });

  return (
    <div className="mt-3 space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-title-md font-bold text-on-surface">Pick Lists</h2>
          <p className="mt-0.5 font-body text-body-sm text-text-grey">Manage pick list requests.</p>
        </div>
        {!isDeleted && canGenerate && <CreatePickListLink compact />}
      </header>

      {/* Segmented View Switcher */}
      <nav aria-label="Pick list views" className="flex flex-wrap gap-1 border-b border-outline-variant/30">
        <Link
          href="/inventory?tab=pick-lists"
          aria-current={!isDeleted && !isArchived ? "page" : undefined}
          className={`flex min-h-9 items-center gap-1.5 border-b-2 px-2 font-label text-label-sm font-bold transition-colors ${
            !isDeleted && !isArchived
              ? "border-brand-navy text-on-surface"
              : "text-text-grey hover:bg-surface-light-grey hover:text-on-surface"
          }`}
        >
          <span>Open Queue</span>
          {!isDeleted && !isArchived && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-navy/10 px-1.5 py-0.5 font-mono text-mono-xs font-semibold text-brand-navy">
              {total}
            </span>
          )}
        </Link>
        <Link
          href="/inventory?tab=pick-lists&pickListView=archived"
          aria-current={isArchived ? "page" : undefined}
          className={`flex min-h-9 items-center gap-1.5 border-b-2 px-2 font-label text-label-sm font-bold transition-colors ${
            isArchived
              ? "border-brand-navy text-on-surface"
              : "text-text-grey hover:bg-surface-light-grey hover:text-on-surface"
          }`}
        >
          <span>Archived</span>
        </Link>
        <Link
          href="/inventory?tab=pick-lists&pickListView=deleted"
          aria-current={isDeleted ? "page" : undefined}
          className={`flex min-h-9 items-center gap-1.5 border-b-2 px-2 font-label text-label-sm font-bold transition-colors ${
            isDeleted
              ? "border-brand-navy text-on-surface"
              : "text-text-grey hover:bg-surface-light-grey hover:text-on-surface"
          }`}
        >
          <span>Deleted</span>
        </Link>
      </nav>

      {isDeleted ? (
        <ToPickQueue key={view} rows={rows} view="deleted" />
      ) : isArchived ? (
        <ToPickQueue key={view} rows={rows} view="archived" />
      ) : (
        <>
          {createdPickListId && rows.some((row) => row.id === createdPickListId) && (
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
                      The list is active in the Open Queue for Supervisor picking approval. After approval, the warehouse completes picking and requests dispatch approval.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Link
                        href={`/pick-lists/${createdPickListId}/print`}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-outline-variant/60 bg-surface-white px-3 font-label text-label-sm font-bold text-on-surface shadow-xs hover:bg-surface-light-grey"
                      >
                        <FileText size={14} />
                        <span>View PDF</span>
                      </Link>
                    </div>
                  </div>
                </div>
              </section>
            </AutoDismissNotice>
          )}

          <ToPickQueue key={view} rows={rows} canManageDrafts={canManageDrafts} />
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
