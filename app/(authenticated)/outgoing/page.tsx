// Outgoing — read-only dispatch ledger.
//
// Traceability:
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md §3 (route),
//     §9 (Outgoing ledger design)
//   specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//     R5.3, R5.7 (pick_list exposure), R9.1-R9.4 (Outgoing Ledger contract)
//   specs/00-steering/design.md §3 (office tab pattern), §6
//     (office surface, Level 1 elevation)
//   lib/shell/registry.ts — id: "outgoing", surface: "floor",
//     capability: "pick_list.execute"
//   specs/00-steering/revision-log.md (2026-08-09 PO restructuring — outgoing
//     ledger content moved here from /inventory; new /outgoing route added to
//     registry for floor pick execution)
//
// Surface: Floor (primary) / Office (secondary review).
// Permission gate: pick_list.read — notFound if not authorized.
//
// R9.4: the Outgoing Ledger tab's content is read-only; this module exports
// ONLY the default component (no mutation side-exports).

import Link from "next/link";
import { notFound } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listOutgoingLedger } from "@/lib/actions/withdrawals";
import {
  countReadyPickListsForDispatch,
  countPickListQueueStatuses,
  countPickListsWithPickingActivity,
  listPickLists,
  listPickListPickingProgress,
  type OutgoingLedgerRow,
} from "@/lib/db/queries/withdrawals";
import { PickQueueSection } from "./_components/PickQueueSection";
import { OutgoingLedgerClientTable } from "./_components/OutgoingLedgerClientTable";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";
import { ReceiptUploadNotice } from "./_components/ReceiptUploadNotice";
import { removeDeliveryReceipt, uploadDeliveryReceipt } from "../pick-lists/_actions";
import { getStorageClient } from "@/lib/supabase/storage";
import { PageContainer, PageHeader } from "@/components/ui/Page";

// ─── Page ─────────────────────────────────────────────────────────────────────

type TabKey = "picking" | "dispatch" | "ledger";

export default async function OutgoingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; receiptStatus?: string; receiptUpload?: string; dispatch?: string }>;
}) {
  const resolver = await createPageResolver();

  // Gate: pick_list.read is required for the outgoing ledger.
  const [permResult, executePermission] = await Promise.all([
    requirePermission(resolver, "pick_list.read"),
    requirePermission(resolver, "pick_list.execute"),
  ]);
  if (permResult.kind !== "authorized") {
    notFound();
  }

  const canExecute = executePermission.kind === "authorized";
  const { tab, q, receiptStatus, receiptUpload, dispatch } = await searchParams;
  const activeTab: TabKey = tab === "ledger" ? "ledger" : tab === "dispatch" ? "dispatch" : "picking";

  return (
    <PageContainer className="pb-10">
      <PageHeader
        title="Outgoing"
        description="Pick approved orders, dispatch approved picks, and review outbound inventory."
      />

      <div className={`mt-6 ${tabListClassName}`} role="tablist" aria-label="Outgoing sections">
        <Link
          href="/outgoing?tab=picking"
          role="tab"
          aria-selected={activeTab === "picking"}
          className={tabTriggerClassName(activeTab === "picking", "py-3")}
        >
          Picking Queue
        </Link>
        <Link
          href="/outgoing?tab=dispatch"
          role="tab"
          aria-selected={activeTab === "dispatch"}
          className={tabTriggerClassName(activeTab === "dispatch", "py-3")}
        >
          Dispatch Queue
        </Link>
        <Link
          href="/outgoing?tab=ledger"
          role="tab"
          aria-selected={activeTab === "ledger"}
          className={tabTriggerClassName(activeTab === "ledger", "py-3")}
        >
          Outgoing Ledger
        </Link>
      </div>

      {activeTab === "picking" ? <PickingTab canExecute={canExecute} search={q ?? ""} /> : activeTab === "dispatch" ? (
        <DispatchTab canExecute={canExecute} search={q ?? ""} />
      ) : (
        <OutgoingLedgerTab resolver={resolver} receiptStatus={receiptStatus} receiptUpload={receiptUpload} dispatchConfirmed={dispatch === "confirmed"} />
      )}
    </PageContainer>
  );
}

async function DispatchTab({ canExecute, search }: { canExecute: boolean; search: string }) {
  const [{ rows }, stateCounts, ready] = await Promise.all([
    listPickLists(db, {
      limit: 50,
      offset: 0,
      status: ["pending_dispatch_approval", "for_dispatch"],
      search,
    }),
    countPickListQueueStatuses(db, ["pending_dispatch_approval", "for_dispatch"]),
    countReadyPickListsForDispatch(db),
  ]);
  const pending = stateCounts.pending_dispatch_approval ?? 0;
  const all = pending + (stateCounts.for_dispatch ?? 0);

  return (
    <div className="mt-6">
      <PickQueueSection
        mode="dispatch"
        rows={rows}
        canExecute={canExecute}
        searchValue={search}
        progress={await listPickListPickingProgress(db, rows.map((row) => row.id))}
        counts={{ all, primary: pending, secondary: ready }}
      />
    </div>
  );
}

async function PickingTab({ canExecute, search }: { canExecute: boolean; search: string }) {
  const [{ rows }, stateCounts, inProgress] = await Promise.all([
    listPickLists(db, { limit: 50, offset: 0, status: "for_picking", search }),
    countPickListQueueStatuses(db, ["for_picking"]),
    countPickListsWithPickingActivity(db),
  ]);
  const all = stateCounts.for_picking ?? 0;
  const progress = await listPickListPickingProgress(db, rows.map((row) => row.id));
  const inProgressCount = Math.min(all, inProgress);

  return (
    <div className="mt-6">
      <PickQueueSection
        mode="pick"
        rows={rows}
        canExecute={canExecute}
        searchValue={search}
        progress={progress}
        counts={{ all, primary: Math.max(0, all - inProgressCount), secondary: inProgressCount }}
      />
    </div>
  );
}

// ─── Outgoing Ledger tab ──────────────────────────────────────────────────────
//
// Read-only record of outgoing inventory transactions. Moved here from
// /inventory per 2026-08-09 PO restructuring.

async function OutgoingLedgerTab({
  resolver,
  receiptStatus,
  receiptUpload,
  dispatchConfirmed,
}: {
  resolver: Awaited<ReturnType<typeof createPageResolver>>;
  receiptStatus?: string;
  receiptUpload?: string;
  dispatchConfirmed: boolean;
}) {
  const ledgerResult = await listOutgoingLedger(resolver, {
    limit: 100,
    offset: 0,
    deliveryReceiptStatus: receiptStatus === "uploaded" || receiptStatus === "missing" ? receiptStatus : undefined,
  });
  const rows: OutgoingLedgerRow[] = "rows" in ledgerResult ? ledgerResult.rows : [];
  const storage = await getStorageClient();
  const signedUrls = new Map<string, string>();
  const paths = [...new Set(rows.flatMap((row) => row.deliveryReceiptPath ? [row.deliveryReceiptPath] : []))];
  if (paths.length) {
    const { data } = await storage.from("delivery-receipts").createSignedUrls(paths, 60 * 60);
    for (const entry of data ?? []) if (entry.path && entry.signedUrl) signedUrls.set(entry.path, entry.signedUrl);
  }
  const rowsWithReceiptUrls = rows.map((row) => ({
    ...row,
    deliveryReceiptUrl: row.deliveryReceiptPath ? signedUrls.get(row.deliveryReceiptPath) ?? null : null,
  }));

  return (
    <div className="mt-6 space-y-6">
      <p className="font-body text-body-md text-text-grey">
        Read-only record of outgoing inventory transactions (picks). No edits
        or deletions — corrections use new approved transactions.
      </p>
      {dispatchConfirmed && <p role="status" className="rounded-xl border border-status-available/30 bg-status-available/10 px-4 py-3 font-body text-body-sm text-text-primary">Dispatch confirmed. The outgoing ledger has been updated.</p>}
      {receiptUpload && <ReceiptUploadNotice status={receiptUpload} />}

      <OutgoingLedgerClientTable
        rows={rowsWithReceiptUrls}
        uploadDeliveryReceiptAction={uploadDeliveryReceipt}
        removeDeliveryReceiptAction={removeDeliveryReceipt}
      />
    </div>
  );
}
