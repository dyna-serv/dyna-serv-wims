"use server";
// Receiving server actions — createWrr, recordScan, commitWrr.
//
// Traceability:
//   specs/07-incoming-receiving/requirements.md R1.1 — authorized back-office
//     user creates WRR. R1.3 — expected line fields validated before staging.
//     R1.4 — staged WRR does not create inventory.
//     R3.1 — each scan matched against WRR's expected item/line.
//     R3.2 — system prevents silent over-receipt.
//     R3.3 — wrong/unknown/duplicate/over-quantity scan produces non-success
//     feedback.
//     R3.5 — receipt not confirmable while required lines remain outstanding.
//     R7.1 — all mutations require authenticated, authorized user.
//   specs/07-incoming-receiving/design.md §4 — state model and command
//     boundaries. §5.1 — expected line fields. §9 — receipt commit and
//     idempotency.
//   specs/00-steering/tech.md — RBAC always from session, never client params.
//
// Capabilities required:
//   receiving.confirm — createWrr, commitWrr
//   receiving.scan    — recordScan
//
// These actions are online-only; scan loop and commit are excluded from the
// offline queue (two-stage commitment lifecycle per 08-outgoing spec).

import { and, eq, isNull, or } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { receivingSimulationMode } from "@/lib/receiving/simulation-mode";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { emitQuarantineAlert } from "@/lib/notifications/quarantine";
import { validateCreateWrr } from "@/lib/receiving/wrr-schema";
import { matchScan } from "@/lib/receiving/scan-matcher";
import type { WrrLine } from "@/lib/receiving/scan-matcher";
import { validateLineCommit, validateLotGroups } from "@/lib/receiving/commit-validation";
import type { CommitLocation, LotGroupInput } from "@/lib/receiving/commit-validation";
import { wrrDocuments, wrrItems, wrrItemUnitScans, wrrItemPutawayAllocations } from "@/lib/db/schema/wrr";
import { receivingLotGroups } from "@/lib/db/schema/receiving_loop";
import { parties, partyRoles, partyFlowRelationships } from "@/lib/db/schema/parties";
import { items as itemCatalog } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { locations } from "@/lib/db/schema/locations";
import { inspectionCases } from "@/lib/db/schema/transfers";
import { inventoryUnits } from "@/lib/db/schema/inventory_units";
import { receivingDiscrepancies } from "@/lib/db/schema/receiving_discrepancies";
import { expiryAcknowledgements } from "@/lib/db/schema/expiry_acknowledgements";
import { evaluateExpiry, expiryReviewKey, validateExpiryAcknowledgement, type ExpiryAcknowledgementInput, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { deriveWrrUnitId } from "@/lib/barcode/wrr-unit";
import { cartonIdFromUnitId } from "@/lib/barcode/carton";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getStorageClient } from "@/lib/supabase/storage";
import { emitLowStockAlerts } from "@/lib/notifications/low-stock";
import { validateCiplFile, validateCiplFileContent, getCiplContentTypeFromFilename, buildCiplObjectPath } from "@/lib/receiving/cipl-upload";
import { createHash, randomUUID } from "node:crypto";
import { boxesToPieces, exactCartonCount, positiveInteger } from "@/lib/inventory/quantities";
import { resolveReceivingInventoryModel, validateReceivingOrganization } from "@/lib/organizations/relationship-contract";
import { db } from "@/lib/db/client";
import { auditLog } from "@/lib/db/schema/audit";

// Every action below binds its DB work to the caller's RLS-claimed
// transaction (specs/02-rbac-roles/design.md §6.3) rather than an
// unauthenticated plain connection. `requirePermission()` remains the
// app-layer capability gate (unchanged); `withRlsTransaction` additionally
// makes the underlying Postgres RLS policies the real, DB-level backstop.
const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };

// Explicit opt-in for local/UAT simulation; ignored in production (see
// lib/receiving/simulation-mode.ts), so the warehouse Wi-Fi restriction holds.

// `wrr_documents.id` is a UUID. Any client-supplied value that reaches a
// Storage object path is matched against this first, so a caller cannot steer
// the path with separators or traversal segments.
const WRR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function canonicalItemUom(uom: string): string {
  return uom.toLowerCase() === "pallet" ? "piece" : uom.toLowerCase();
}

function organizationValidationMessage(error: string): string {
  switch (error) {
    case "organization_inactive_or_not_found":
      return "The selected organization is inactive or no longer exists. Refresh the page and choose an active organization.";
    case "organization_relationship_required":
      return "The selected organization has no active receiving relationship. Configure VMI Customer, Trading Supplier, or Internal Supplies in Master Data.";
    case "organization_inventory_model_ambiguous":
      return "The selected organization has multiple active receiving relationships. Keep exactly one receiving relationship in Master Data before creating the WRR.";
    case "inventory_model_must_match_organization":
      return "The selected Inventory Model does not match the organization’s active receiving relationship. Refresh the page and select the organization again.";
    default:
      return error;
  }
}

function createWrrDatabaseErrorMessage(error: unknown): string {
  const rootError = error instanceof Error && error.cause instanceof Error
    ? error.cause
    : error;
  const databaseError = rootError as {
    message?: unknown;
    constraint_name?: unknown;
    table_name?: unknown;
  };
  const normalized = [
    typeof databaseError.message === "string" ? databaseError.message : String(error),
    typeof databaseError.constraint_name === "string" ? databaseError.constraint_name : "",
    typeof databaseError.table_name === "string" ? databaseError.table_name : "",
  ].join(" ").toLowerCase();

  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "The WRR could not be created because your receiving permission or database access is not active. Sign in again or ask an administrator to verify receiving.confirm.";
  }
  if (normalized.includes("wrr_documents_vendor_party_id") || normalized.includes("wrr_documents") && normalized.includes("foreign key")) {
    return "The selected organization is no longer available. Refresh the page and choose an active receiving organization.";
  }
  if (normalized.includes("wrr_items_item_id") || normalized.includes("foreign key") && normalized.includes("items")) {
    return "One selected item is no longer enrolled or active. Refresh the page and choose the item again from Master Data.";
  }
  if (normalized.includes("duplicate key") && normalized.includes("wrr_documents")) {
    return "This WRR draft was already submitted. Refresh the page and create it again from a new form.";
  }

  return "The WRR could not be created because the selected organization or line data changed. Refresh the page, reselect the organization and items, then try again.";
}

function databaseErrorLogDetails(error: unknown): { causes: Array<Record<string, string>> } {
  const causes: Array<Record<string, string>> = [];
  const seen = new Set<object>();
  let current: unknown = error;
  const fields = [
    "name", "message", "code", "detail", "hint", "schema", "schema_name",
    "table", "table_name", "column", "column_name", "constraint",
    "constraint_name", "routine", "severity",
  ] as const;

  while (current && typeof current === "object" && !seen.has(current) && causes.length < 5) {
    seen.add(current);
    const value = current as Record<string, unknown>;
    const cause: Record<string, string> = {};
    for (const field of fields) {
      const fieldValue = value[field];
      if (typeof fieldValue === "string" && fieldValue.length > 0) cause[field] = fieldValue;
    }
    if (Object.keys(cause).length > 0) causes.push(cause);
    current = value.cause;
  }

  return { causes };
}

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy. Uses named method properties (not an index signature) so
// that PostgresJsDatabase, which has no index signature, is assignable here.
/* eslint-disable @typescript-eslint/no-explicit-any */
type DbLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
  transaction: (callback: (tx: DbLike) => Promise<unknown>) => Promise<unknown>;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type CreateWrrActionResult =
  | { ok: true; wrrId: string }
  | { ok: false; errors: string[] };

export type RecordScanResult =
  | { ok: true; remainingQty: number; disposition: "store" | "inspect" }
  | { ok: false; reason: string };

export type CommitWrrLineResult = { ok: true } | { ok: false; errors: string[] };
export type CancelWrrResult = { ok: true } | { ok: false; errors: string[] };
export type UpdateWrrResult = { ok: true } | { ok: false; errors: string[] };
export type SetWrrLineDispositionResult = { ok: true } | { ok: false; errors: string[] };

export type UpdateWrrLineInput = {
  id: string;
  lotNumber?: string | null;
  expectedCartonCount?: number | null;
  expectedQty: number;
  unitCbm: number;
  uom: string;
  itemCode?: string | null;
  customerItemCode?: string | null;
  manufactureDate?: string | null;
  expiryDate?: string | null;
  remarks?: string | null;
};

// ---------------------------------------------------------------------------
// Internal: fetch WRR document with items for action context
// ---------------------------------------------------------------------------
//
// Drizzle returns nested left-join rows (`{ wrr_documents, wrr_items, items }`),
// while the action test double returns flat rows. Normalize both shapes here.

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyRecord = Record<string, any>;

async function fetchWrrForAction(
  db: DbLike,
  wrrId: string,
): Promise<{
  id: string;
  wrrNumber: string;
  status: string;
  flowType: "vmi" | "trading" | "supplies";
  vendorPartyId: string;
  stagedByUserId: string;
  commercialInvoiceNo: string | null;
  pezaNumber: string | null;
  ipNumber: string | null;
  items: WrrLine[];
} | null> {
  const allRows: AnyRecord[] = await db
    .select()
    .from(wrrDocuments)
    .leftJoin(wrrItems, eq(wrrItems.wrrId, wrrDocuments.id))
    // A WRR line's supplier item code is not necessarily the barcode printed
    // on the enrolled Dyna-Serv item. Join the catalog record so floor scans
    // can match the registered `items.barcode` value as well.
    .leftJoin(itemCatalog, eq(itemCatalog.id, wrrItems.itemId))
    .where(eq(wrrDocuments.id, wrrId));

  if (allRows.length === 0) return null;

  const first = (allRows[0].wrr_documents ?? allRows[0]) as AnyRecord;

  const items: WrrLine[] = allRows
    .map((joinedRow: AnyRecord) => {
      const line = (joinedRow.wrr_items ?? joinedRow) as AnyRecord;
      const enrolledItem = (joinedRow.items ?? null) as AnyRecord | null;
      return { line, enrolledItem };
    })
    .filter(({ line }) => line.wrrId != null)
    .map(({ line, enrolledItem }) => ({
      id: line.id as string,
      itemId: (line.itemId ?? null) as string | null,
      // Prefer the enrolled item's canonical barcode. `line.barcode` remains
      // a test-double/backward-compatible fallback, then the supplier item
      // code supports legacy labels where no distinct barcode was recorded.
      itemBarcode: (enrolledItem?.barcode ?? line.barcode ?? line.itemCode ?? null) as string | null,
      // Preserve the item code separately so it can be entered manually when
      // a camera or hardware scanner is unavailable.
      itemCode: (enrolledItem?.code ?? line.itemCode ?? null) as string | null,
      itemSupplierCode: (enrolledItem?.supplierItemCode ?? null) as string | null,
      itemCustomerCode: (enrolledItem?.customerItemCode ?? null) as string | null,
      itemDsgcNumber: (enrolledItem?.dsgcItemNumber ?? null) as string | null,
      lotNumber: (line.lotNumber ?? null) as string | null,
      spq: enrolledItem?.spq == null ? undefined : Number(enrolledItem.spq),
      unitCbm: Number(line.unitCbm ?? enrolledItem?.volumeCbm ?? 0),
      cartonCount: exactCartonCount(Number(line.expectedQty ?? 0), enrolledItem?.spq == null ? undefined : Number(enrolledItem.spq)) ?? 0,
      manufactureDate: (line.manufactureDate ?? null) as string | null,
      expiryDate: (line.expiryDate ?? null) as string | null,
      isPerishable: Boolean(enrolledItem?.isPerishable),
      expectedQty: line.expectedQty as number,
      scannedQty: line.scannedQty as number,
      disposition: line.disposition as "store" | "inspect",
      putawayLocationId: (line.putawayLocationId ?? null) as string | null,
      itemFlowType: (enrolledItem?.flowType ?? null) as WrrLine["itemFlowType"],
    }));

  return {
    id: first.id as string,
    wrrNumber: first.wrrNumber as string,
    status: first.status as string,
    flowType: first.flowType as "vmi" | "trading" | "supplies",
    vendorPartyId: first.vendorPartyId as string,
    stagedByUserId: first.stagedByUserId as string,
    commercialInvoiceNo: (first.commercialInvoiceNo ?? null) as string | null,
    pezaNumber: (first.pezaNumber ?? null) as string | null,
    ipNumber: (first.ipNumber ?? null) as string | null,
    items,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// WRR number generation
// ---------------------------------------------------------------------------

function generateWrrNumber(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  // Six-digit suffix from the last six digits of Date.now() (milliseconds).
  const suffix = String(Date.now()).slice(-6).padStart(6, "0");
  return `WRR-${yyyy}${mm}${dd}-${suffix}`;
}

// ---------------------------------------------------------------------------
// createWrr
// ---------------------------------------------------------------------------

/**
 * Creates a new WRR document (staged_pending_arrival).
 * Requires receiving.confirm capability.
 * Validates input via validateCreateWrr before any DB write.
 * Returns { ok: true, wrrId } on success.
 */
export async function createWrr(
  resolver: RequestAuthorizationResolver,
  input: unknown,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<CreateWrrActionResult> {
  // 1. Authorization
  const perm = await requirePermission(resolver, "receiving.confirm");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }

  // 2. Input validation (before any DB write)
  const validation = validateCreateWrr(input);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }

  const data = validation.data;
  const userId = perm.context.userId;

  // 3. Generate WRR number
  const wrrNumber = generateWrrNumber();

  // 4. Stage the header and every expected line in one RLS-claimed
  // transaction. A WRR without its line records can never safely reach the
  // confirmation command.
  let rlsResult;
  try {
    rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;

      const organizationRows = await db
        .select({
          id: parties.id,
          isActive: parties.isActive,
          role: partyRoles.role,
          relationship: partyFlowRelationships.relationship,
          relationshipIsActive: partyFlowRelationships.isActive,
        })
        .from(parties)
        .leftJoin(partyRoles, eq(partyRoles.partyId, parties.id))
        .leftJoin(partyFlowRelationships, eq(partyFlowRelationships.partyId, parties.id))
        .where(eq(parties.id, data.vendorPartyId));
      const organizationValidation = validateReceivingOrganization(
        organizationRows as Array<{
          id: string;
          isActive: boolean;
          role: string;
          relationship: string | null;
          relationshipIsActive: boolean | null;
        }>,
        data.vendorPartyId,
        data.flowType,
      );
      if (!organizationValidation.ok) {
        return { ok: false, errors: [organizationValidationMessage(organizationValidation.error)] } satisfies CreateWrrActionResult;
      }
      const resolvedModel = resolveReceivingInventoryModel(
        organizationRows as Array<{
          id: string;
          isActive: boolean;
          role: string;
          relationship: string | null;
          relationshipIsActive: boolean | null;
        }>,
        data.vendorPartyId,
      );
      if (!resolvedModel.ok || resolvedModel.inventoryModel !== data.flowType) {
        return { ok: false, errors: [resolvedModel.ok ? organizationValidationMessage("inventory_model_must_match_organization") : organizationValidationMessage(resolvedModel.error)] } satisfies CreateWrrActionResult;
      }

      // A source item code is not proof of enrollment or ownership. Only an
      // explicit active itemId selected from this Organization's catalog can
      // bind a WRR line; unresolved CIPL rows remain pre-alert evidence.
      const resolvedLines = data.lines;
      if (resolvedLines.some((line) => !line.itemId)) {
        return { ok: false, errors: ["Select an active item enrolled to this Organization before staging the WRR. Enroll the item in Master Data, then return to this CIPL."] } satisfies CreateWrrActionResult;
      }
      const resolvedItemIds = resolvedLines.map((line) => line.itemId).filter((id): id is string => Boolean(id));
      let persistedLines = resolvedLines;
      if (resolvedItemIds.length > 0) {
        const catalogRows = (await db
          .select({
            id: itemCatalog.id,
            defaultSupplierPartyId: itemCatalog.defaultSupplierPartyId,
            isActive: itemCatalog.isActive,
            isPerishable: itemCatalog.isPerishable,
            spq: itemCatalog.spq,
            uom: itemCatalog.uom,
          })
          .from(itemCatalog)
          .where(or(...resolvedItemIds.map((id) => eq(itemCatalog.id, id))))) as Array<{
            id: string;
            defaultSupplierPartyId: string | null;
            isActive: boolean;
            isPerishable: boolean;
            spq: number;
            uom: string;
          }>;
        const catalogById = new Map(catalogRows.map((row: {
          id: string;
          defaultSupplierPartyId: string | null;
          isActive: boolean;
          isPerishable: boolean;
          spq: number;
          uom: string;
        }) => [row.id, row] as const));
        for (const itemId of resolvedItemIds) {
          const catalogItem = catalogById.get(itemId);
          if (!catalogItem) {
            return { ok: false, errors: ["The selected item could not be found. Choose an enrolled material and try again."] } satisfies CreateWrrActionResult;
          }
          if (catalogItem.isActive === false) {
            return { ok: false, errors: ["The selected item is inactive. Choose an active material in Master Data."] } satisfies CreateWrrActionResult;
          }
          if (catalogItem.defaultSupplierPartyId !== data.vendorPartyId) {
            return { ok: false, errors: ["The selected item is not assigned to this organization. Assign the material in Master Data before staging the WRR."] } satisfies CreateWrrActionResult;
          }
        }
        persistedLines = resolvedLines.map((line) => {
          const catalogItem = line.itemId ? catalogById.get(line.itemId) : undefined;
          return catalogItem ? { ...line, uom: canonicalItemUom(catalogItem.uom) } : line;
        });
        const perishableById = new Map(catalogRows.map((row: { id: string; isPerishable: boolean }) => [row.id, Boolean(row.isPerishable)]));
        if (persistedLines.some((line) => Boolean(line.itemId && perishableById.get(line.itemId) && !line.expiryDate))) {
          return { ok: false, errors: ["Expiry date is required for every perishable item."] } satisfies CreateWrrActionResult;
        }
        const spqById = new Map<string, number>(catalogRows.map((row: { id: string; spq: number }) => [row.id, positiveInteger(row.spq)] as [string, number]));
        const quantityMismatch = persistedLines.find((line) => {
          const spq = line.itemId ? spqById.get(line.itemId) : undefined;
          const derived = spq === undefined ? null : exactCartonCount(line.expectedQty, spq);
          return spq !== undefined && (derived === null || (line.expectedCartonCount != null && derived !== line.expectedCartonCount));
        });
        if (quantityMismatch) {
          return { ok: false, errors: ["The CIPL carton quantity and total units do not match the selected item's SPQ. Review the expected quantities before staging the WRR."] } satisfies CreateWrrActionResult;
        }
      }

      const insertedRows = await db
        .insert(wrrDocuments)
        .values({
          // Reuses the client-generated id (see CreateWrrInput's doc comment
          // in lib/receiving/wrr-schema.ts) when a CIPL file was uploaded
          // before this row existed, so the file's Storage path and this
          // row's id agree. `undefined` (no CIPL attached) falls through to
          // the column's defaultRandom(), unchanged from before.
          id: data.id,
          wrrNumber,
          vendorPartyId: data.vendorPartyId,
          flowType: data.flowType,
          status: "staged_pending_arrival",
          stagedByUserId: userId,
          commercialInvoiceNo: data.commercialInvoiceNo ?? null,
          ciplFileUrl: data.ciplFileUrl ?? null,
          pezaNumber: data.pezaNumber ?? null,
          ipNumber: data.ipNumber ?? null,
          mawbMblNumber: data.mawbMblNumber ?? null,
        })
        // The form generates a stable client-side WRR id so an uploaded CIPL
        // can be associated with the eventual document. Treat a repeated
        // submit of that same id as an idempotent retry instead of surfacing
        // a duplicate-key error after the first request already committed.
        .onConflictDoNothing({ target: wrrDocuments.id })
        .returning({ id: wrrDocuments.id });

      if (insertedRows.length === 0) {
        if (!data.id) {
          return { ok: false, errors: ["The WRR could not be created. Refresh the page and try again."] } satisfies CreateWrrActionResult;
        }

        const existingRows = await db
          .select({ id: wrrDocuments.id, stagedByUserId: wrrDocuments.stagedByUserId, status: wrrDocuments.status })
          .from(wrrDocuments)
          .where(eq(wrrDocuments.id, data.id))
          .limit(1);
        const existing = existingRows[0] as { id: string; stagedByUserId: string; status: string } | undefined;
        if (existing?.stagedByUserId === userId && existing.status !== "cancelled") {
          return { ok: true, wrrId: existing.id } satisfies CreateWrrActionResult;
        }
        return { ok: false, errors: ["This WRR draft already exists. Refresh the page and create a new form."] } satisfies CreateWrrActionResult;
      }

      const [inserted] = insertedRows;

      // A line's itemCode is a free-text field on the create-WRR form — it is
      // never checked against the items catalog at entry time. Without this
      // resolution step, wrr_items.item_id stays permanently null even when
      // an item with a matching code/barcode is already enrolled, and every
      // floor scan against that line is rejected as unknown_item
      // (scan-matcher.ts requires a non-null itemId to accept a match).
      // Skip the lookup when the caller already supplied itemId directly.
      await db.insert(wrrItems).values(
        persistedLines.map((line) => ({
          wrrId: inserted.id,
          itemId: line.itemId ?? null,
          itemCode: line.sourceItemCode?.trim() || line.itemCode?.trim() || null,
          customerItemCode: line.customerItemCode ?? null,
          lotNumber: line.lotNumber ?? null,
          expectedCartonCount: line.expectedCartonCount ?? null,
          manufactureDate: line.manufactureDate ?? null,
          expiryDate: line.expiryDate ?? null,
          remarks: line.remarks ?? null,
          expectedQty: line.expectedQty,
          unitCbm: String(line.unitCbm),
          uom: line.uom,
          disposition: line.disposition,
          putawayLocationId: line.putawayLocationId ?? null,
        })),
      );

      return { ok: true, wrrId: inserted.id } satisfies CreateWrrActionResult;
    });
  } catch (error) {
    // Database constraints (for example, a vendor deactivated in another
    // session) must not escape a Server Action and render Next's generic
    // application-error page. Keep the detailed error server-side while
    // returning a recovery path to the operator.
    // Emit the Postgres SQLSTATE and relation/constraint explicitly. Some
    // serverless log viewers omit non-enumerable Error/cause fields, leaving
    // only the message label and making an RLS denial impossible to diagnose.
    console.error("Unable to create WRR", JSON.stringify({
      wrrId: data.id ?? null,
      ...databaseErrorLogDetails(error),
    }));
    return { ok: false, errors: [createWrrDatabaseErrorMessage(error)] };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  if (rlsResult.value.ok) {
    // A WRR staged from a parsed CIPL is a document populated by machine, not
    // keyed in. Record who imported it, which object it came from, and how
    // many lines it carried, so a later dispute over an expected quantity can
    // be traced back to the source file (01 §1.2's cross-entity record).
    //
    // Written outside the RLS transaction deliberately: `audit_log` has FORCE
    // RLS and its only INSERT policy for `authenticated` is 0039's
    // trading-price-override one, so the transaction-bound client cannot write
    // here. Same path lib/actions/receiving-discrepancies.ts and
    // lib/actions/trading-pricing.ts already use.
    const createdWrrId = rlsResult.value.wrrId;
    if (data.ciplFileUrl) {
      await db.insert(auditLog).values({
        actorUserId: userId,
        actorRole: perm.context.activeRoleKeys[0] ?? "unknown",
        action: "wrr_imported_from_cipl",
        auditModule: "floor_stock",
        auditSeverity: "info",
        entityType: "wrr_documents",
        entityId: createdWrrId,
        afterData: {
          ciplFileUrl: data.ciplFileUrl,
          lineCount: data.lines.length,
          commercialInvoiceNo: data.commercialInvoiceNo ?? null,
        },
        correlationId: randomUUID(),
      }).catch((error: unknown) => {
        // The WRR itself is committed. A failed audit write is logged for
        // follow-up rather than returned as a creation failure the operator
        // would retry into a duplicate.
        console.error("Unable to record CIPL import in the audit log", { wrrId: createdWrrId, error });
      });
    }
    await emitLowStockAlerts();
  }
  return rlsResult.value;
}

/**
 * Cancels a pre-receiving WRR instead of hard-deleting it. WRRs are audit
 * documents: once created, their reference and any partial physical work
 * must remain traceable. A staged WRR is therefore safely removed from the
 * active queue by transitioning it to `cancelled`.
 */
export async function cancelWrr(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<CancelWrrResult> {
  const perm = await requirePermission(resolver, "receiving.confirm");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };

  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const updated = await db
      .update(wrrDocuments)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(and(
        eq(wrrDocuments.id, wrrId),
        or(
          eq(wrrDocuments.status, "staged_pending_arrival"),
          eq(wrrDocuments.status, "receiving_in_progress"),
        ),
      ))
      .returning({ id: wrrDocuments.id });
    return updated.length === 1
      ? { ok: true } satisfies CancelWrrResult
      : { ok: false, errors: ["This WRR can no longer be cancelled."] } satisfies CancelWrrResult;
  });
  return result.kind === "unauthenticated" ? { ok: false, errors: ["forbidden"] } : result.value;
}

/** Updates a staged WRR header. Expected lines are deliberately locked once
 * receiving begins; editing them would invalidate generated scan labels. */
export async function updateWrrHeader(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  input: { vendorPartyId: string; flowType: "vmi" | "trading" | "supplies"; commercialInvoiceNo?: string | null; ipNumber?: string | null; mawbMblNumber?: string | null },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<UpdateWrrResult> {
  const perm = await requirePermission(resolver, "receiving.confirm");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!input.vendorPartyId || !["vmi", "trading", "supplies"].includes(input.flowType)) {
    return { ok: false, errors: ["Enter a valid organization and inventory model."] };
  }
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const organizationRows = await db
      .select({
        id: parties.id,
        isActive: parties.isActive,
        role: partyRoles.role,
        relationship: partyFlowRelationships.relationship,
        relationshipIsActive: partyFlowRelationships.isActive,
      })
      .from(parties)
      .leftJoin(partyRoles, eq(partyRoles.partyId, parties.id))
      .leftJoin(partyFlowRelationships, eq(partyFlowRelationships.partyId, parties.id))
      .where(eq(parties.id, input.vendorPartyId));
    const organizationValidation = validateReceivingOrganization(
      organizationRows as Array<{
        id: string;
        isActive: boolean;
        role: string;
        relationship: string | null;
        relationshipIsActive: boolean | null;
      }>,
      input.vendorPartyId,
      input.flowType,
    );
    if (!organizationValidation.ok) {
      return { ok: false, errors: [organizationValidation.error] } satisfies UpdateWrrResult;
    }
    const resolvedModel = resolveReceivingInventoryModel(
      organizationRows as Array<{
        id: string;
        isActive: boolean;
        role: string;
        relationship: string | null;
        relationshipIsActive: boolean | null;
      }>,
      input.vendorPartyId,
    );
    if (!resolvedModel.ok || resolvedModel.inventoryModel !== input.flowType) {
      return { ok: false, errors: [resolvedModel.ok ? "inventory_model_must_match_organization" : resolvedModel.error] } satisfies UpdateWrrResult;
    }
    const enrolledLines = await db.select({
      itemId: wrrItems.itemId,
      isActive: itemCatalog.isActive,
      defaultSupplierPartyId: itemCatalog.defaultSupplierPartyId,
    }).from(wrrItems).leftJoin(itemCatalog, eq(itemCatalog.id, wrrItems.itemId)).where(eq(wrrItems.wrrId, wrrId));
    if (enrolledLines.some((line: { itemId: string | null; isActive: boolean | null; defaultSupplierPartyId: string | null }) =>
      !line.itemId || line.isActive !== true || line.defaultSupplierPartyId !== input.vendorPartyId)) {
      return { ok: false, errors: ["Every expected line must use an active item enrolled to the selected Organization before changing the WRR header."] } satisfies UpdateWrrResult;
    }
    const updated = await db.update(wrrDocuments).set({
      vendorPartyId: input.vendorPartyId,
      flowType: input.flowType,
      commercialInvoiceNo: input.commercialInvoiceNo ?? null,
      ipNumber: input.ipNumber ?? null,
      mawbMblNumber: input.mawbMblNumber ?? null,
      updatedAt: new Date(),
    }).where(and(eq(wrrDocuments.id, wrrId), eq(wrrDocuments.status, "staged_pending_arrival"))).returning({ id: wrrDocuments.id });
    return updated.length === 1 ? { ok: true } satisfies UpdateWrrResult : { ok: false, errors: ["Only staged WRRs can be edited."] } satisfies UpdateWrrResult;
  });
  return result.kind === "unauthenticated" ? { ok: false, errors: ["forbidden"] } : result.value;
}

/** Updates expected-line document values only while the WRR remains staged. */
export async function updateWrrLines(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  lines: UpdateWrrLineInput[],
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<UpdateWrrResult> {
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!Array.isArray(lines) || lines.length === 0) return { ok: false, errors: ["At least one expected line is required."] };
  for (const line of lines) {
    if (!line.id || !line.uom.trim() || line.expectedQty <= 0 || line.unitCbm <= 0) {
      return { ok: false, errors: ["Each expected line needs an item, total quantity, UOM, and unit CBM."] };
    }
    if (line.manufactureDate && !/^\d{4}-\d{2}-\d{2}$/.test(line.manufactureDate)) {
      return { ok: false, errors: ["Manufacturing dates must use YYYY-MM-DD."] };
    }
    if (line.expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(line.expiryDate)) {
      return { ok: false, errors: ["Expiry dates must use YYYY-MM-DD."] };
    }
  }

  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const database = tx.db as DbLike;
    const documents = await database.select({ status: wrrDocuments.status, vendorPartyId: wrrDocuments.vendorPartyId }).from(wrrDocuments).where(eq(wrrDocuments.id, wrrId));
    if (documents.length !== 1 || documents[0].status !== "staged_pending_arrival") {
      return { ok: false, errors: ["Expected lines can only be edited while the WRR is staged."] } satisfies UpdateWrrResult;
    }
    const existingLines = await database
      .select({ id: wrrItems.id, itemId: wrrItems.itemId, spq: itemCatalog.spq, enrolledUom: itemCatalog.uom, defaultSupplierPartyId: itemCatalog.defaultSupplierPartyId, isActive: itemCatalog.isActive })
      .from(wrrItems)
      .leftJoin(itemCatalog, eq(itemCatalog.id, wrrItems.itemId))
      .where(and(
        eq(wrrItems.wrrId, wrrId),
        or(...lines.map((line) => eq(wrrItems.id, line.id))),
      ));
    const existingById = new Map(
      (existingLines as Array<{ id: string; itemId: string | null; spq: number | null; enrolledUom: string | null; defaultSupplierPartyId: string | null; isActive: boolean | null }>).map((line) => [line.id, line] as const),
    );
    if (existingById.size !== lines.length) {
      return { ok: false, errors: ["One or more expected lines no longer belong to this WRR."] } satisfies UpdateWrrResult;
    }
    for (const line of lines) {
      const existing = existingById.get(line.id);
      if (!existing?.itemId || !existing.isActive || existing.defaultSupplierPartyId !== documents[0].vendorPartyId) {
        return { ok: false, errors: ["The expected line is no longer an active item enrolled to this Organization. Re-enroll or select the correct item in Master Data."] } satisfies UpdateWrrResult;
      }
      const spq = existing?.spq == null ? null : positiveInteger(existing.spq);
      if (spq !== null && (exactCartonCount(line.expectedQty, spq) === null || (line.expectedCartonCount != null && exactCartonCount(line.expectedQty, spq) !== line.expectedCartonCount))) {
        return { ok: false, errors: ["The CIPL carton quantity and total units do not match the enrolled item's SPQ."] } satisfies UpdateWrrResult;
      }
    }
    for (const line of lines) {
      const existing = existingById.get(line.id);
      const changed = await database.update(wrrItems).set({
        expectedQty: line.expectedQty, unitCbm: String(line.unitCbm),
        lotNumber: line.lotNumber?.trim() || null,
        expectedCartonCount: line.expectedCartonCount ?? null,
        uom: existing?.enrolledUom ? canonicalItemUom(existing.enrolledUom) : line.uom.trim(),
        itemCode: line.itemCode?.trim() || null, customerItemCode: line.customerItemCode?.trim() || null,
        manufactureDate: line.manufactureDate || null, expiryDate: line.expiryDate || null, remarks: line.remarks?.trim() || null,
      }).where(and(eq(wrrItems.id, line.id), eq(wrrItems.wrrId, wrrId))).returning({ id: wrrItems.id });
      if (changed.length !== 1) return { ok: false, errors: ["One or more expected lines no longer belong to this WRR."] } satisfies UpdateWrrResult;
    }
    return { ok: true } satisfies UpdateWrrResult;
  });
  return result.kind === "unauthenticated" ? { ok: false, errors: ["forbidden"] } : result.value;
}

/**
 * Marks an unscanned receiving line for normal storage or inbound inspection.
 * Inspection is selected before physical reconciliation so the floor flow can
 * require an inspection location and commit the line as quarantined stock.
 */
export async function setWrrLineDisposition(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  wrrItemId: string,
  disposition: "store" | "inspect",
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<SetWrrLineDispositionResult> {
  const perm = await requirePermission(resolver, "receiving.confirm");
  if (perm.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  if (!wrrId || !wrrItemId || !["store", "inspect"].includes(disposition)) {
    return { ok: false, errors: ["Choose a valid receiving disposition."] };
  }

  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const database = tx.db as DbLike;
    const updated = await database
      .update(wrrItems)
      .set({ disposition })
      .where(and(
        eq(wrrItems.id, wrrItemId),
        eq(wrrItems.wrrId, wrrId),
        eq(wrrItems.scannedQty, 0),
        isNull(wrrItems.committedAt),
      ))
      .returning({ id: wrrItems.id });

    return updated.length === 1
      ? { ok: true } satisfies SetWrrLineDispositionResult
      : { ok: false, errors: ["Only an unscanned line can be changed. Start a new WRR line for goods already scanned."] } satisfies SetWrrLineDispositionResult;
  });

  return result.kind === "unauthenticated"
    ? { ok: false, errors: ["forbidden"] }
    : result.value;
}

// ---------------------------------------------------------------------------
// uploadCiplFile / getCiplSignedUrl
// ---------------------------------------------------------------------------
//
// specs/04-services-and-infrastructure/design.md §10 (Supabase Storage
// design) — bucket `cipl-documents`, path
// `cipl/{wrr_id}/{upload_uuid}/{sanitized-filename}`, private with signed
// URLs generated only after authorizing access (§10.2/§10.3).
//
// The WRR row does not exist yet when a CIPL is attached on the create-WRR
// form — the caller generates `wrrId` client-side (crypto.randomUUID()) and
// createWrr above reuses that same id (CreateWrrInput.id) so the uploaded
// object's path and the eventual row agree without a second write.

export type UploadCiplFileResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

/**
 * Uploads a CIPL/packing-list reference file to the private `cipl-documents`
 * bucket. Requires receiving.confirm — the same capability createWrr itself
 * requires, and the one the bucket's own INSERT policy checks
 * (0030_cipl_documents_storage.sql), so this call and the eventual createWrr
 * call are gated identically.
 */
export async function uploadCiplFile(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  file: File,
): Promise<UploadCiplFileResult> {
  const perm = await requirePermission(resolver, "receiving.confirm");
  if (perm.kind !== "authorized") {
    return { ok: false, error: "forbidden" };
  }
  if (typeof wrrId !== "string" || !WRR_ID_PATTERN.test(wrrId)) {
    return { ok: false, error: "This receiving reference is invalid. Reload the WRR form and try again." };
  }

  // "attach": this path only stores the file as a reference, so a
  // photographed CIPL is acceptable here where the parsing path refuses it.
  const fileBytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateCiplFileContent({ name: file.name, size: file.size, declaredType: file.type }, fileBytes, "attach");
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const path = buildCiplObjectPath(wrrId, randomUUID(), file.name);

  const storage = await getStorageClient();
  const { error } = await storage
    .from("cipl-documents")
    .upload(path, fileBytes, { contentType: getCiplContentTypeFromFilename(file.name), upsert: false });

  if (error) {
    console.error("CIPL upload failed", error);
    return { ok: false, error: "Upload failed. Please try again." };
  }

  return { ok: true, path };
}

export type CiplSignedUrlResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

/**
 * Generates a short-lived (design.md §10.2: "Signed URLs are short-lived
 * (<= 60 minutes)") signed URL for viewing an already-uploaded CIPL file.
 * Requires receiving.view — matches the WRR detail page's own gate and the
 * bucket's SELECT policy.
 */
export async function getCiplSignedUrl(
  resolver: RequestAuthorizationResolver,
  objectPath: string,
): Promise<CiplSignedUrlResult> {
  const perm = await requirePermission(resolver, "receiving.view");
  if (perm.kind !== "authorized") {
    return { ok: false, error: "forbidden" };
  }

  const storage = await getStorageClient();
  const { data, error } = await storage
    .from("cipl-documents")
    .createSignedUrl(objectPath, 60 * 60); // 60 minutes — the spec's stated ceiling

  if (error || !data) {
    console.error("CIPL signed URL generation failed", error);
    return { ok: false, error: "Unable to generate a document link." };
  }

  return { ok: true, url: data.signedUrl };
}

// ---------------------------------------------------------------------------
// recordScan
// ---------------------------------------------------------------------------

// Cheaply peeks at whether `barcode` parses as a wrr_item_unit JSON payload
// (Spec 18 §2.2), returning its wrr_item_id when so. Deliberately narrow/
// duplicated from scan-matcher.ts's own parsing rather than exported from
// there: matchScan stays a pure function with no DB access, while this
// action is the one place that needs to know *whether to query at all*
// before calling it — an ordinary (non-JSON) barcode must never trigger a
// wrr_item_unit_scans lookup.
function peekWrrItemUnitId(barcode: string): string | null {
  const trimmed = barcode.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as { type?: unknown; wrr_item_id?: unknown };
    if (parsed?.type === "wrr_item_unit" && typeof parsed?.wrr_item_id === "string") {
      return parsed.wrr_item_id;
    }
  } catch {
    // Not valid JSON — not a wrr_item_unit payload.
  }
  return null;
}

/**
 * Records one line-identifying barcode scan against a receiving_in_progress WRR.
 * For Store lines, one valid QR confirms the line's remaining declared cartons;
 * Inspect lines continue to advance one carton at a time.
 * Requires receiving.scan capability.
 * Returns remainingQty and disposition on success.
 *
 * This action performs the WRR-document-QR check, line matching, scanned-quantity
 * update, and any per-unit duplicate-label write in one transaction.
 */
export async function recordScan(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  barcode: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
  expectedWrrItemId?: string,
): Promise<RecordScanResult> {
  // 1. Authorization
  const perm = await requirePermission(resolver, "receiving.scan");
  if (perm.kind !== "authorized") {
    return { ok: false, reason: "forbidden" };
  }
  if (!receivingSimulationMode()) {
    const network = await verifyFloorNetworkAccess();
    if (!network.allowed) return { ok: false, reason: "network_restricted" };
  }
  const userId = perm.context.userId;

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // Serialize legacy scans with pallet-draft creation and reconciliation.
    await tx.execute({ sql: "SELECT id FROM public.wrr_documents WHERE id = $1 FOR UPDATE", params: [wrrId] });
    const physicalDraft = await tx.execute({
      sql: "SELECT 1 FROM public.receiving_pallet_drafts WHERE wrr_id = $1 AND status IN ('staged','committed') LIMIT 1",
      params: [wrrId],
    });
    const physicalRows = Array.isArray(physicalDraft) ? physicalDraft : (physicalDraft as { rows?: unknown } | null)?.rows;
    if (Array.isArray(physicalRows) && physicalRows.length > 0) {
      return { ok: false, reason: "physical_pallet_receiving_active" } satisfies RecordScanResult;
    }

    // 2. Fetch WRR with items
    const doc = await fetchWrrForAction(db, wrrId);
    if (doc === null) {
      return { ok: false, reason: "not_found" } satisfies RecordScanResult;
    }

    // 3. Status guard
    if (doc.status !== "receiving_in_progress") {
      return { ok: false, reason: "invalid_status" } satisfies RecordScanResult;
    }

    // The QR printed in the WRR header contains the document number. It is a
    // document identifier, not a physical unit label, so reject it with an
    // actionable explanation instead of the misleading "unknown item" state.
    if (barcode.trim() === doc.wrrNumber) {
      return { ok: false, reason: "wrr_document_qr" } satisfies RecordScanResult;
    }

    // 3a. Per-unit duplicate detection (Spec 18 §2.2): only when the barcode
    // itself parses as a wrr_item_unit payload do we even query
    // wrr_item_unit_scans — an ordinary barcode never triggers this lookup.
    let alreadyScannedUnitIds: Set<string> | undefined;
    const peekedWrrItemId = peekWrrItemUnitId(barcode);
    if (peekedWrrItemId !== null) {
      const unitScanRows = (await db
        .select({ unitId: wrrItemUnitScans.unitId })
        .from(wrrItemUnitScans)
        .where(eq(wrrItemUnitScans.wrrItemId, peekedWrrItemId))) as Array<{ unitId: string }>;
      alreadyScannedUnitIds = new Set(unitScanRows.map((row) => row.unitId));
    }

    // 4. Match barcode against expected lines
    const matchResult = matchScan(barcode, doc.items, doc.flowType, alreadyScannedUnitIds);
    if (!matchResult.matched) {
      return { ok: false, reason: matchResult.reason } satisfies RecordScanResult;
    }

    const line = matchResult.line;
    if (expectedWrrItemId && line.id !== expectedWrrItemId) {
      return { ok: false, reason: "stale_scan" } satisfies RecordScanResult;
    }
    if (!line.itemId) return { ok: false, reason: "unknown_item" } satisfies RecordScanResult;
    const eligibleItem = await db
      .select({ isActive: itemCatalog.isActive, ownerPartyId: itemCatalog.defaultSupplierPartyId })
      .from(itemCatalog)
      .where(eq(itemCatalog.id, line.itemId))
      .limit(1);
    if (!eligibleItem[0]?.isActive || eligibleItem[0].ownerPartyId !== doc.vendorPartyId) {
      return { ok: false, reason: "unknown_item" } satisfies RecordScanResult;
    }

    // 5. Advance the matched line. Store-line scans consume the remaining
    // declared cartons; inspection scans retain their one-carton behavior.
    const claimedRows = await db
      .update(wrrItems)
      .set({ scannedQty: line.scannedQty + matchResult.scanQty })
      .where(and(
        eq(wrrItems.id, line.id),
        eq(wrrItems.scannedQty, line.scannedQty),
        eq(wrrItems.wrrId, wrrId),
      ))
      .returning({ id: wrrItems.id });
    if (Array.isArray(claimedRows) && claimedRows.length !== 1) {
      return { ok: false, reason: "stale_scan" } satisfies RecordScanResult;
    }

    // 5a. Persist the per-unit scan record for a successful wrr_item_unit
    // match, in the same transaction as the scannedQty increment above —
    // both succeed or both roll back together.
    if (matchResult.unitIds) {
      await db.insert(wrrItemUnitScans).values(matchResult.unitIds.map((unitId) => ({
        wrrItemId: line.id,
        unitId,
        scannedByUserId: userId,
      })));
    } else if (matchResult.unitId) {
      await db.insert(wrrItemUnitScans).values({
        wrrItemId: line.id,
        unitId: matchResult.unitId,
        scannedByUserId: userId,
      });
    }

    // 6. Return success
    return {
      ok: true,
      remainingQty: matchResult.remainingQty,
      disposition: line.disposition,
    } satisfies RecordScanResult;
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, reason: "forbidden" };
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// startReceiving
// ---------------------------------------------------------------------------

/**
 * Transitions a WRR from staged_pending_arrival → receiving_in_progress.
 * Requires receiving.confirm capability.
 * Rejects if the WRR is already in progress, confirmed, or cancelled.
 */
export async function startReceiving(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  // 1. Authorization
  const perm = await requirePermission(resolver, "receiving.confirm");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }
  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // 2. Fetch WRR
    const doc = await fetchWrrForAction(db, wrrId);
    if (doc === null) {
      return { ok: false as const, errors: ["not_found"] };
    }

    // 3. Status guard — only staged_pending_arrival may transition to in_progress
    if (doc.status !== "staged_pending_arrival") {
      return { ok: false as const, errors: ["invalid_status"] };
    }

    // 4. Transition status
    const transitioned = await db
      .update(wrrDocuments)
      .set({ status: "receiving_in_progress", updatedAt: new Date() })
      .where(and(
        eq(wrrDocuments.id, wrrId),
        eq(wrrDocuments.status, "staged_pending_arrival"),
      ))
      .returning({ id: wrrDocuments.id });
    if (Array.isArray(transitioned) && transitioned.length !== 1) {
      return { ok: false as const, errors: ["stale_record"] };
    }

    return { ok: true as const };
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// commitWrrLine
// ---------------------------------------------------------------------------

/** Re-evaluates WRR-level completion: flips to 'confirmed' only once every
 * line on the WRR has committed_at set. Left as receiving_in_progress
 * otherwise (no intermediate status value is introduced). Shared by both
 * the per-unit store path (called only once a line reaches its terminal
 * unit) and the per-line inspect path (called after every commit attempt,
 * unchanged from 2026-08-10). */
async function reevaluateWrrCompletion(
  tx: DbLike,
  wrrId: string,
  userId: string,
): Promise<void> {
  const allLines = await tx
    .select({ id: wrrItems.id, committedAt: wrrItems.committedAt })
    .from(wrrItems)
    .where(eq(wrrItems.wrrId, wrrId));
  const allCommitted =
    allLines.length > 0 &&
    allLines.every((l: { committedAt: Date | null }) => l.committedAt !== null);

  if (allCommitted) {
    await tx
      .update(wrrDocuments)
      .set({
        status: "confirmed",
        confirmedAt: new Date(),
        confirmedByUserId: userId,
        updatedAt: new Date(),
      })
      .where(and(
        eq(wrrDocuments.id, wrrId),
        eq(wrrDocuments.status, "receiving_in_progress"),
      ));
  }
}


/**
 * Commits a WRR line's receipt — the whole declared quantity in one call,
 * per fix-it-felix's batch-receiving model (2026-08-24, supersedes the
 * per-physical-unit scan-suggest-commit loop this file previously
 * implemented for the 2026-08-20 amendment; see
 * specs/00-steering/revision-log.md for the reconciliation).
 *
 * Two placement shapes are accepted:
 * - Single location: `params.locationId` — the whole line goes to one place.
 * - Batch split: `params.allocations` (explicit per-location quantities) or
 *   `params.unitLocationIds` (one destination per physical carton,
 *   index-aligned with the line's carton quantity; an empty string means
 *   Missing — derives `allocations` by grouping). A batch commit requires
 *   `params.presenceAttested === true` and the allocation total may be lower
 *   than the line's carton quantity only for those explicit Missing slots.
 *
 * Idempotent via the same `wrr_items.committed_at IS NULL` conditional
 * claim this file has always used for whole-line commits — a retried call
 * against an already-committed line observes the prior success rather than
 * re-posting inventory.
 *
 * Also posts one durable `inventory_units` row per physical box (derived,
 * stable id via `deriveWrrUnitId`) so later outbound picking can select
 * exact registered boxes rather than only an aggregate quantity.
 *
 * Requires receiving.confirm capability.
 */
export async function commitWrrLine(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  wrrItemId: string,
  params: {
    locationId?: string;
    allocations?: Array<{ locationId: string; qty: number }>;
    unitLocationIds?: string[];
    presenceAttested?: boolean;
    lotGroups?: LotGroupInput[];
    expiryAcknowledgement?: ExpiryAcknowledgementInput;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<CommitWrrLineResult> {
  // 1. Authorization
  const perm = await requirePermission(resolver, "receiving.confirm");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }
  if (!receivingSimulationMode()) {
    const network = await verifyFloorNetworkAccess();
    if (!network.allowed) return { ok: false, errors: ["network_restricted"] };
  }

  const userId = perm.context.userId;

  // Every read, validation, conditional claim, and inventory write for this
  // one line occurs through one RLS-claimed transaction. The conditional
  // UPDATE on committed_at IS NULL is the idempotency gate: only the
  // transaction that can claim the null-to-timestamp transition may create
  // this line's inventory rows; retries observe the existing successful
  // result instead.
  let rlsResult: import("@/lib/db/rls-transaction").RlsTransactionResult<CommitWrrLineResult>;
  let quarantinedCommit = false;
  try {
    rlsResult = await withRlsTransaction(rlsDeps, async (rlsTx) => {
      const tx = rlsTx.db as DbLike;
      // Use the same WRR-before-line lock order as pallet draft creation and
      // scanning so a stale line-based page cannot cross into physical mode.
      await rlsTx.execute({ sql: "SELECT id FROM public.wrr_documents WHERE id = $1 FOR UPDATE", params: [wrrId] });
      const physicalDraft = await rlsTx.execute({
        sql: "SELECT 1 FROM public.receiving_pallet_drafts WHERE wrr_id = $1 AND status IN ('staged','committed') LIMIT 1",
        params: [wrrId],
      });
      const physicalRows = Array.isArray(physicalDraft) ? physicalDraft : (physicalDraft as { rows?: unknown } | null)?.rows;
      if (Array.isArray(physicalRows) && physicalRows.length > 0) {
        return { ok: false, errors: ["Physical pallet receiving has started for this WRR. Continue with its staged pallet labels and reconcile the WRR there."] } satisfies CommitWrrLineResult;
      }

      // Serialize receipt/date edits and policy changes before authoritative reads.
      await rlsTx.execute({ sql: "SELECT wi.id FROM wrr_items wi WHERE wi.id = $1 AND wi.wrr_id = $2 FOR UPDATE", params: [wrrItemId, wrrId] });
      await rlsTx.execute({ sql: "SELECT i.id FROM items i JOIN wrr_items wi ON wi.item_id = i.id WHERE wi.id = $1 AND wi.wrr_id = $2 FOR SHARE OF i", params: [wrrItemId, wrrId] });
      const doc = await fetchWrrForAction(tx, wrrId);
      if (doc === null) {
        return { ok: false, errors: ["not_found"] } satisfies CommitWrrLineResult;
      }

      const line = doc.items.find((item) => item.id === wrrItemId);
      if (!line) {
        return { ok: false, errors: ["not_found"] } satisfies CommitWrrLineResult;
      }

      if (!line.itemId) {
        return { ok: false, errors: ["The WRR line must be matched to an enrolled item before receiving."] } satisfies CommitWrrLineResult;
      }
      const [catalogItem] = await tx
        .select({ spq: itemCatalog.spq, isPerishable: itemCatalog.isPerishable, expiryPolicy: itemCatalog.expiryPolicy, expiryPolicyVersion: itemCatalog.expiryPolicyVersion, scanMode: itemCatalog.scanMode, isActive: itemCatalog.isActive, ownerPartyId: itemCatalog.defaultSupplierPartyId })
        .from(itemCatalog)
        .where(eq(itemCatalog.id, line.itemId))
        .limit(1);
      if (!catalogItem || !Number.isInteger(catalogItem.spq) || catalogItem.spq <= 0) {
        return { ok: false, errors: ["The enrolled item's SPQ is missing or invalid; update Material Enrollment before receiving."] } satisfies CommitWrrLineResult;
      }
      if (!catalogItem.isActive || catalogItem.ownerPartyId !== doc.vendorPartyId) {
        return { ok: false, errors: ["The item is not active and enrolled to this Organization. Resolve it in Master Data before receiving."] } satisfies CommitWrrLineResult;
      }
      const spq = catalogItem.spq;
      const cartonCount = exactCartonCount(line.expectedQty, spq);
      if (cartonCount === null) {
        return { ok: false, errors: ["Expected total quantity must be divisible by the enrolled item's SPQ before receiving."] } satisfies CommitWrrLineResult;
      }

      if (line.isPerishable && !line.expiryDate) {
        return { ok: false, errors: ["Expiry date is required before receiving a perishable item."] } satisfies CommitWrrLineResult;
      }

      // Idempotency short-circuit (R7.5): once a line has committed, its own
      // committed_at is authoritative on its own, independent of the WRR's
      // current status (which may have already advanced to 'confirmed' once
      // every line committed). Re-validating against the now-'confirmed' WRR
      // status would incorrectly reject an already-successful retry.
      const existingRows = await tx
        .select({ committedAt: wrrItems.committedAt })
        .from(wrrItems)
        .where(eq(wrrItems.id, wrrItemId));
      if (existingRows.length === 1 && existingRows[0].committedAt !== null) {
        return { ok: true } satisfies CommitWrrLineResult;
      }

      let batchAllocations = params.allocations?.filter((allocation) =>
        typeof allocation.locationId === "string" && Number.isInteger(allocation.qty) && allocation.qty > 0,
      ) ?? [];
      const requestedUnitLocations = Array.isArray(params.unitLocationIds)
        ? params.unitLocationIds.filter((locationId) => typeof locationId === "string")
        : undefined;
      const hasExplicitUnitPlacement = requestedUnitLocations !== undefined && requestedUnitLocations.length > 0;
      if (hasExplicitUnitPlacement && requestedUnitLocations.length !== cartonCount) {
        return { ok: false, errors: ["allocation_qty_invalid"] } satisfies CommitWrrLineResult;
      }
      if (hasExplicitUnitPlacement) {
        const grouped = requestedUnitLocations.reduce<Record<string, number>>((result, locationId) => {
          if (!locationId) return result;
          result[locationId] = (result[locationId] ?? 0) + 1;
          return result;
        }, {});
        batchAllocations = Object.entries(grouped).map(([locationId, qty]) => ({ locationId, qty }));
      }
      const isBatch = batchAllocations.length > 0 || hasExplicitUnitPlacement;
      const allocatedTotal = isBatch
        ? batchAllocations.reduce((sum, allocation) => sum + allocation.qty, 0)
        : cartonCount;

      if (isBatch && !params.presenceAttested) {
        return { ok: false, errors: ["presence_attestation_required"] } satisfies CommitWrrLineResult;
      }
      // A declared shortage is valid when the operator explicitly attests the
      // physically present cartons. The allocation total may therefore be
      // lower than the derived carton count, but never higher.
      if (isBatch && allocatedTotal > cartonCount) {
        return { ok: false, errors: ["allocation_qty_must_equal_derived_carton_count"] } satisfies CommitWrrLineResult;
      }

      const targetLocationIds = isBatch
        ? batchAllocations.map((allocation) => allocation.locationId)
        : params.locationId ? [params.locationId] : [];
      if (targetLocationIds.length === 0 && !(isBatch && allocatedTotal === 0)) {
        return { ok: false, errors: ["missing_location"] } satisfies CommitWrrLineResult;
      }

      const locationRows = targetLocationIds.length > 0
        ? await tx
            .select({
              id: locations.id,
              isActive: locations.isActive,
              locationType: locations.locationType,
            })
            .from(locations)
            .where(or(...targetLocationIds.map((id) => eq(locations.id, id))))
        : [];
      const normalizedLocationRows = locationRows as Array<{ id: string; isActive: boolean; locationType: string }>;
      const locationsById = new Map(normalizedLocationRows.map((row) => [row.id, row]));
      if (Array.isArray(params.lotGroups) && params.lotGroups.some((group) => !group || typeof group !== "object")) {
        return { ok: false, errors: ["Lot groups are invalid. Enter a lot number and carton count for each receiving group."] } satisfies CommitWrrLineResult;
      }
      const hasExplicitLotGroups = Array.isArray(params.lotGroups);
      const destinationForLocation = (locationId: string): LotGroupInput["destination"] =>
        !locationId ? "missing" : locationsById.get(locationId)?.locationType === "inspection" ? "inspection" : "storage";
      const implicitCounts = new Map<LotGroupInput["destination"], number>();
      const addImplicit = (destination: LotGroupInput["destination"], qty: number) =>
        implicitCounts.set(destination, (implicitCounts.get(destination) ?? 0) + qty);
      if (requestedUnitLocations && requestedUnitLocations.length === cartonCount) {
        requestedUnitLocations.forEach((id) => addImplicit(destinationForLocation(id), 1));
      } else if (isBatch) {
        batchAllocations.forEach((allocation) => addImplicit(destinationForLocation(allocation.locationId), allocation.qty));
        if (allocatedTotal < cartonCount) addImplicit("missing", cartonCount - allocatedTotal);
      } else if (targetLocationIds[0]) {
        addImplicit(destinationForLocation(targetLocationIds[0]), cartonCount);
      }
      const suppliedLotGroups = params.lotGroups?.length
        ? params.lotGroups
        : line.lotNumber
          ? (["storage", "inspection", "missing"] as const).filter((destination) => (implicitCounts.get(destination) ?? 0) > 0).map((destination) => ({
              lotNumber: line.lotNumber!,
              cartonCount: implicitCounts.get(destination)!,
              quantity: boxesToPieces(implicitCounts.get(destination)!, spq),
              destination,
            }))
          : [];
      if (!hasExplicitLotGroups && suppliedLotGroups.length === 0) {
        return { ok: false, errors: ["Add at least one lot group before committing this line."] } satisfies CommitWrrLineResult;
      }
      const lotGroupCheck = validateLotGroups(suppliedLotGroups, line.expectedQty);
      if (hasExplicitLotGroups && (!lotGroupCheck.ok || suppliedLotGroups.reduce((sum, group) => sum + group.quantity, 0) !== line.expectedQty)) {
        return { ok: false, errors: lotGroupCheck.ok ? ["Lot group quantities must account for the expected line quantity, including Missing cartons."] : lotGroupCheck.errors } satisfies CommitWrrLineResult;
      }
      if (hasExplicitLotGroups && suppliedLotGroups.some((group) => group.cartonCount * spq !== group.quantity)) {
        return { ok: false, errors: ["Each lot group's carton count must match its quantity using the enrolled item's SPQ."] } satisfies CommitWrrLineResult;
      }
      const groupForCarton = (index: number): LotGroupInput | null => {
        let offset = 0;
        for (const group of suppliedLotGroups) {
          if (index < offset + group.cartonCount) return group;
          offset += group.cartonCount;
        }
        return null;
      };
      const groupForUnit = (index: number): LotGroupInput | null => hasExplicitLotGroups
        ? groupForCarton(index)
        : suppliedLotGroups.find((group) => group.destination === destinationForLocation(requestedUnitLocations?.[index] ?? "")) ?? null;
      if (hasExplicitLotGroups && requestedUnitLocations && requestedUnitLocations.length === cartonCount) {
        for (let index = 0; index < cartonCount; index++) {
          const group = groupForCarton(index);
          const locationId = requestedUnitLocations[index];
          if (!group) return { ok: false, errors: ["Lot group carton counts do not match the expected line quantity."] } satisfies CommitWrrLineResult;
          const locationType = locationId ? locationsById.get(locationId)?.locationType : "missing";
          if (locationType !== group.destination && !(group.destination === "missing" && locationType === "missing")) {
            return { ok: false, errors: ["Each lot group must keep all of its cartons in the selected destination."] } satisfies CommitWrrLineResult;
          }
        }
      }
      const validationLine = {
        ...line,
        // A normal commit must validate the persisted scan count. The
        // allocation path is the only path allowed to rely on an explicit
        // presence attestation rather than the scan ledger itself.
        scannedQty: isBatch
          ? (params.presenceAttested ? cartonCount : allocatedTotal)
          : line.scannedQty,
      };
      if (targetLocationIds.length === 0) {
        if (doc.status !== "receiving_in_progress") {
          return { ok: false, errors: [`WRR ${doc.id} must be in 'receiving_in_progress' status to commit (current: '${doc.status}')`] } satisfies CommitWrrLineResult;
        }
        if (validationLine.scannedQty < cartonCount) {
          return { ok: false, errors: [`Line ${line.id} is under-scanned (scanned ${validationLine.scannedQty} of ${cartonCount} cartons)`] } satisfies CommitWrrLineResult;
        }
      }
      for (const targetLocationId of targetLocationIds) {
        const row = locationsById.get(targetLocationId);
        const location: CommitLocation | null = row
          ? { id: row.id, isActive: row.isActive, locationType: row.locationType }
          : null;
        const validation = validateLineCommit(
          { id: doc.id, status: doc.status, flowType: doc.flowType, vendorPartyId: doc.vendorPartyId },
          {
            ...validationLine,
            disposition: row?.locationType === "inspection" ? "inspect" : "store",
          },
          location,
        );
        if (!validation.ok) {
          return { ok: false, errors: validation.errors } satisfies CommitWrrLineResult;
        }
      }

      const hasInspectionLocation = targetLocationIds.some((id) => locationsById.get(id)?.locationType === "inspection");
      const finalDisposition = hasInspectionLocation ? "inspect" : "store";
      const receivingAllocations = isBatch ? batchAllocations : [{ locationId: targetLocationIds[0], qty: cartonCount }];
      const reviewedStorage = receivingAllocations.filter((allocation) => locationsById.get(allocation.locationId)?.locationType === "storage");
      const expiryNow = new Date();
      const expiry = evaluateExpiry({ expiryDate: line.expiryDate ?? null, expiryPolicy: catalogItem.expiryPolicy, isPerishable: Boolean(catalogItem.isPerishable), now: expiryNow });
      if (expiry.error) {
        return { ok: false, errors: [expiry.error] } satisfies CommitWrrLineResult;
      }
      if (reviewedStorage.length > 0 && !expiry.eligible) {
        return { ok: false, errors: ["expiry_blocks_storage"] } satisfies CommitWrrLineResult;
      }
      const expiryLines: ExpiryReviewLine[] = expiry.requiresAcknowledgement
        ? reviewedStorage.map((allocation) => ({ itemId: line.itemId!, lotId: wrrItemId, locationId: allocation.locationId,
          qty: boxesToPieces(allocation.qty, spq), expiryDate: line.expiryDate ?? null,
          expiryPolicy: catalogItem.expiryPolicy, expiryPolicyVersion: catalogItem.expiryPolicyVersion }))
        : [];
      if (expiryLines.length > 0 && !validateExpiryAcknowledgement(params.expiryAcknowledgement, expiryLines, expiryNow)) {
        return { ok: false, errors: ["expiry_acknowledgement_required"] } satisfies CommitWrrLineResult;
      }

      const committedAllocations = isBatch
        ? batchAllocations
        : [{ locationId: targetLocationIds[0], qty: cartonCount }];
      const storageAllocations = committedAllocations.filter((allocation) => locationsById.get(allocation.locationId)?.locationType === "storage");
      const storageCbmByLocation = new Map<string, number>();
      for (const allocation of storageAllocations) {
        storageCbmByLocation.set(allocation.locationId, (storageCbmByLocation.get(allocation.locationId) ?? 0) + allocation.qty * Number(line.unitCbm ?? 0));
      }
      // Re-read effective capacity under a per-location lock. The selector's
      // preview may be stale after another receipt or a capacity edit.
      for (const [locationId, addedCbm] of [...storageCbmByLocation].sort(([a], [b]) => a.localeCompare(b))) {
        if (!Number.isFinite(addedCbm) || addedCbm <= 0) {
          return { ok: false, errors: ["receiving_reference_changed"] } satisfies CommitWrrLineResult;
        }
        await rlsTx.execute({ sql: "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", params: [locationId] });
        await rlsTx.execute({ sql: "SELECT id FROM public.locations WHERE id=$1 FOR UPDATE", params: [locationId] });
        const capacityRows = await rlsTx.execute({
          sql: `SELECT l.is_active, l.max_cbm_capacity,
                  coalesce(sum((b.qty_remaining::numeric / nullif(i.spq,0)) * i.volume_cbm),0) AS occupied_cbm
                FROM public.locations l
                LEFT JOIN public.lot_location_balances b ON b.location_id=l.id AND b.qty_remaining>0
                LEFT JOIN public.lots lo ON lo.id=b.lot_id
                LEFT JOIN public.items i ON i.id=lo.item_id
                WHERE l.id=$1 GROUP BY l.id`,
          params: [locationId],
        }) as Array<{ is_active: boolean; max_cbm_capacity: string | null; occupied_cbm: string }>;
        const capacity = capacityRows[0];
        if (!capacity?.is_active || capacity.max_cbm_capacity === null) {
          return { ok: false, errors: ["receiving_reference_changed"] } satisfies CommitWrrLineResult;
        }
        if (Number(capacity.occupied_cbm) + addedCbm > Number(capacity.max_cbm_capacity) + 0.0001) {
          return { ok: false, errors: ["location_over_capacity"] } satisfies CommitWrrLineResult;
        }
      }

      // Lot groups are inserted before the commit claim because their RLS
      // policy intentionally permits staging only while committed_at is NULL.
      // The line lock above serializes competing commits, and the whole
      // transaction rolls back if the claim or any downstream inventory write
      // fails, so the groups cannot outlive a successful line commit.
      const groupsToPersist = suppliedLotGroups.filter((group) => group.cartonCount > 0 && group.quantity > 0);
      const lotGroupIdByIndex = new Map<number, string>();
      if (groupsToPersist.length > 0) {
        const persistedGroups = await tx.insert(receivingLotGroups).values(
          groupsToPersist.map((group) => ({
            wrrItemId: line.id,
            lotNumber: group.lotNumber.trim(),
            cartonCount: group.cartonCount,
            quantity: group.quantity,
            destination: group.destination,
            scanMode: catalogItem.scanMode,
            createdBy: userId,
          })),
        ).returning({ id: receivingLotGroups.id });
        groupsToPersist.forEach((group, index) => {
          const groupIndex = suppliedLotGroups.indexOf(group);
          const persisted = persistedGroups[index];
          if (groupIndex >= 0 && persisted?.id) lotGroupIdByIndex.set(groupIndex, persisted.id);
        });
      }

      // Conditional claim: only the caller who flips committed_at from NULL to
      // now() may post this line's inventory rows below.
      const claimed = await tx
        .update(wrrItems)
        .set({
          committedAt: new Date(),
          scannedQty: allocatedTotal,
          disposition: finalDisposition,
          ...(finalDisposition === "store" && !isBatch ? { putawayLocationId: targetLocationIds[0] } : {}),
        })
        .where(and(eq(wrrItems.id, wrrItemId), isNull(wrrItems.committedAt)))
        .returning({ id: wrrItems.id });

      if (claimed.length === 0 && groupsToPersist.length > 0) {
        // The line lock makes this path unreachable for normal retries, but
        // fail closed so staged groups can never commit without their line.
        throw new Error("receiving_line_claim_lost");
      }

      if (claimed.length === 1) {
        if (expiryLines.length > 0 && params.expiryAcknowledgement) {
          await tx.insert(expiryAcknowledgements).values({ stage: "receiving", sourceId: wrrItemId,
            actorUserId: userId, reason: params.expiryAcknowledgement.reason.trim(), businessDate: expiry.businessDate,
            fingerprint: createHash("sha256").update(expiryReviewKey(expiryLines, expiryNow)).digest("hex"),
            lines: expiryLines.map((entry) => ({ ...entry, wrrItemId })) });
        }
        if (allocatedTotal < cartonCount) {
          await tx.insert(receivingDiscrepancies).values({
            wrrId: doc.id,
            wrrItemId: line.id,
            expectedCartons: cartonCount,
            receivedCartons: allocatedTotal,
            missingCartons: cartonCount - allocatedTotal,
          }).onConflictDoUpdate({
            target: receivingDiscrepancies.wrrItemId,
            set: {
              expectedCartons: cartonCount,
              receivedCartons: allocatedTotal,
              missingCartons: cartonCount - allocatedTotal,
              updatedAt: new Date(),
            },
          });
        }
        const lotIdByGroup = new Map<number, string>();
        for (let groupIndex = 0; groupIndex < suppliedLotGroups.length; groupIndex++) {
          const group = suppliedLotGroups[groupIndex];
          if (group.destination === "missing" || group.cartonCount <= 0 || group.quantity <= 0) continue;
          const [createdLot] = await tx.insert(lots).values({
            lotNumber: group.lotNumber.trim(),
            wrrItemId: line.id,
            itemId: line.itemId!,
            flowType: doc.flowType as "vmi" | "trading" | "supplies",
            spqSnapshot: spq,
            ownerPartyId: doc.flowType === "vmi" ? doc.vendorPartyId : null,
            pezaNumber: doc.pezaNumber,
            commercialInvoiceNo: doc.commercialInvoiceNo,
            ipNumber: doc.ipNumber,
            manufactureDate: line.manufactureDate,
            expiryDate: line.expiryDate,
            status: group.destination === "inspection" ? "quarantined" : "available",
          }).returning({ id: lots.id });
          lotIdByGroup.set(groupIndex, createdLot.id);
        }
        const groupLocationCounts = new Map<string, { groupIndex: number; locationId: string; qty: number }>();
        if (requestedUnitLocations && requestedUnitLocations.length === cartonCount) {
          requestedUnitLocations.forEach((locationId, index) => {
            if (!locationId) return;
            const group = groupForUnit(index);
            if (!group) return;
            const groupIndex = suppliedLotGroups.indexOf(group);
            const key = `${groupIndex}:${locationId}`;
            const existing = groupLocationCounts.get(key);
            groupLocationCounts.set(key, existing ? { ...existing, qty: existing.qty + 1 } : { groupIndex, locationId, qty: 1 });
          });
        } else {
          for (const allocation of committedAllocations) {
            const groupIndex = suppliedLotGroups.findIndex((group) => group.destination === destinationForLocation(allocation.locationId));
            if (groupIndex >= 0) {
              const key = `${groupIndex}:${allocation.locationId}`;
              const existing = groupLocationCounts.get(key);
              groupLocationCounts.set(key, {
                groupIndex,
                locationId: allocation.locationId,
                qty: (existing?.qty ?? 0) + allocation.qty,
              });
            }
          }
        }
        const groupedLocationAllocations = [...groupLocationCounts.values()];

        if (storageAllocations.length > 0) {
          await tx.insert(wrrItemPutawayAllocations).values(
            storageAllocations.map((allocation) => ({
              wrrItemId: line.id,
              locationId: allocation.locationId,
              qty: allocation.qty,
              createdByUserId: userId,
            })),
          );
        }

        if (groupedLocationAllocations.length > 0) {
          await tx.insert(lotLocationBalances).values(groupedLocationAllocations.map((allocation) => ({
            lotId: lotIdByGroup.get(allocation.groupIndex)!,
            locationId: allocation.locationId,
            // WRR placement quantities are physical boxes; authoritative
            // inventory balances are base-unit pieces.
            qtyReceived: boxesToPieces(allocation.qty, spq),
            qtyRemaining: boxesToPieces(allocation.qty, spq),
            qtyCommitted: 0,
          })));
        }

        const committedUnitPlacements = requestedUnitLocations && requestedUnitLocations.length === cartonCount
          ? requestedUnitLocations.flatMap((locationId, index) => {
              if (!locationId) return [];
              const group = groupForUnit(index);
              return group ? [{ locationId, groupIndex: suppliedLotGroups.indexOf(group), unitIndex: index + 1 }] : [];
            })
          : (isBatch
            ? committedAllocations.flatMap((allocation) =>
                Array.from({ length: allocation.qty }, () => ({ locationId: allocation.locationId, groupIndex: suppliedLotGroups.findIndex((group) => group.destination === destinationForLocation(allocation.locationId)), unitIndex: 0 })),
              )
            : Array.from({ length: cartonCount }, (_, index) => ({ locationId: targetLocationIds[0], groupIndex: suppliedLotGroups.findIndex((group) => group.destination !== "missing"), unitIndex: index + 1 })));
        let nextImplicitUnitIndex = 1;
        const normalizedUnitPlacements = committedUnitPlacements.map((placement) => ({
          ...placement,
          unitIndex: placement.unitIndex || nextImplicitUnitIndex++,
        }));

        if (normalizedUnitPlacements.length > 0) {
          await tx.insert(inventoryUnits).values(
            normalizedUnitPlacements.map(({ locationId, groupIndex, unitIndex }) => {
              const unitId = deriveWrrUnitId(line.id, unitIndex);
              const isInspectLocation = locationsById.get(locationId)?.locationType === "inspection";
              return {
                unitId,
                cartonId: cartonIdFromUnitId(unitId),
                unitIndex,
                wrrItemId: line.id,
                lotId: lotIdByGroup.get(groupIndex)!,
                locationId,
                status: isInspectLocation ? "quarantined" : "available",
              };
            }),
          );
        }

        if (groupedLocationAllocations.length > 0) {
          await tx.insert(inventoryTransactions).values(groupedLocationAllocations.map((allocation) => ({
            transactionNumber: `RCV-${line.id.slice(0, 8)}-${allocation.groupIndex}-${allocation.locationId.slice(0, 8)}`,
            lotId: lotIdByGroup.get(allocation.groupIndex)!,
            itemId: line.itemId!,
            movementType: "receiving",
            toLocationId: allocation.locationId,
            qty: boxesToPieces(allocation.qty, spq),
            flowType: doc.flowType as "vmi" | "trading" | "supplies",
            commercialInvoiceNo: doc.commercialInvoiceNo,
            wrrId: doc.id,
            performedByUserId: userId,
          })));
        }

        const inspectionGroupIndexes = suppliedLotGroups
          .map((group, index) => group.destination === "inspection" ? index : -1)
          .filter((index) => index >= 0 && lotIdByGroup.has(index));
        if (inspectionGroupIndexes.length > 0) {
          quarantinedCommit = true;
          await tx.insert(inspectionCases).values(inspectionGroupIndexes.map((groupIndex) => ({
              contextType: "inbound",
              sourceRefType: "wrr_item",
              sourceRefId: line.id,
              lotId: lotIdByGroup.get(groupIndex)!,
              lotGroupId: lotGroupIdByIndex.get(groupIndex)!,
              itemId: line.itemId!,
              partyId: doc.vendorPartyId,
              flowType: doc.flowType as "vmi" | "trading" | "supplies",
              status: "open",
              openedBy: userId,
            })));
        }
      }
      // If claimed.length === 0, this line was already committed by a prior
      // call — idempotent retry; nothing more to post for this line.

      // Re-evaluate WRR-level completion: flip to 'confirmed' only once every
      // line on this WRR has committed_at set. Left as receiving_in_progress
      // otherwise (no intermediate status value is introduced).
      await reevaluateWrrCompletion(tx, wrrId, userId);

      return { ok: true } satisfies CommitWrrLineResult;
    });
  } catch (error) {
    // A failed insert/constraint/RLS check must not strand a warehouse worker
    // on Next's generic application-error page. Keep the actual database
    // error in server logs and return the operator to the receive screen with
    // a recoverable result; the surrounding transaction has already rolled
    // back, so no partial receipt is created.
    console.error("Unable to commit receiving line", {
      wrrId,
      wrrItemId,
      error,
    });
    const detail = error instanceof Error ? error.message : "";
    const code = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
    if (detail.includes("stock_expiry_blocked")) return { ok: false, errors: ["expiry_blocks_storage"] };
    if (detail.includes("expiry_acknowledgement") || detail.includes("expiry_acknowledgements")) return { ok: false, errors: ["expiry_acknowledgement_required"] };
    if (detail.includes("expiry_policy_unavailable")) return { ok: false, errors: ["expiry_policy_unavailable"] };
    if (detail.includes("expiry_date_required")) return { ok: false, errors: ["expiry_date_required"] };
    if (detail.includes("expiry_date_invalid")) return { ok: false, errors: ["expiry_date_invalid"] };
    if (code === "42501" || /row-level security policy/i.test(detail)) return { ok: false, errors: ["receiving_write_forbidden"] };
    if (code === "23505" || /duplicate key|unique constraint/i.test(detail)) return { ok: false, errors: ["receiving_write_conflict"] };
    if (code === "23503" || /foreign key constraint/i.test(detail)) return { ok: false, errors: ["receiving_reference_changed"] };
    return { ok: false, errors: ["commit_failed"] };
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  if (rlsResult.value.ok) {
    if (quarantinedCommit) await emitQuarantineAlert(wrrItemId, `WRR ${wrrId}`);
    await emitLowStockAlerts();
  }
  return rlsResult.value;
}

/**
 * Parses an uploaded CIPL/packing-list document into draft expected lines and
 * keeps a private copy of the source file.
 *
 * Requires receiving.confirm — the same capability createWrr and uploadCiplFile
 * require, and the one the bucket's own INSERT policy checks
 * (0030_cipl_documents_storage.sql). This is a Server Action reachable by POST,
 * so the capability gate and the `wrrId` check below are the only thing between
 * an arbitrary caller and the private `cipl-documents` bucket: `wrrId` is
 * client-supplied (the create-WRR form generates it before the row exists) and
 * is interpolated into the object path, so it is validated as a UUID here and
 * written with `upsert: false` — per design.md §4's
 * session → capability/scope → input/schema command sequence.
 */
export async function uploadAndParseCiplDocument(
  wrrId: string,
  formData: FormData,
) {
  const permission = await requirePermission(await createPageResolver(), "receiving.confirm");
  if (permission.kind !== "authorized") {
    return { ok: false, error: "You do not have access to import a CIPL. Ask an administrator for receiving access." };
  }

  if (typeof wrrId !== "string" || !WRR_ID_PATTERN.test(wrrId)) {
    return { ok: false, error: "This receiving reference is invalid. Reload the new WRR form and import the document again." };
  }

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    return { ok: false, error: "No file was uploaded." };
  }

  const validation = validateCiplFile({ name: file.name, size: file.size });
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  try {
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const contentValidation = validateCiplFileContent(
      { name: file.name, size: file.size, declaredType: file.type },
      buffer,
    );
    if (!contentValidation.ok) return { ok: false, error: contentValidation.error };

    // Dynamic import of cipl-parser
    const { parseCiplDocument } = await import("@/lib/parsers/cipl-parser");
    const parseResult = await parseCiplDocument(buffer, file.name);

    let storagePath: string | null = null;
    try {
      const storageClient = await getStorageClient();
      const objectPath = buildCiplObjectPath(wrrId, randomUUID(), file.name);
      const { error } = await storageClient
        .from("cipl-documents")
        .upload(objectPath, buffer, { contentType: getCiplContentTypeFromFilename(file.name), upsert: false });

      if (error) {
        // The parse still succeeds, so the operator is not blocked — but the
        // object is then unstored and the WRR gets no cipl_file_url and no
        // import audit row. Silence here is what hid the bucket rejecting
        // every spreadsheet CIPL until 0094 widened its allowed_mime_types.
        console.error("CIPL import: the parsed document could not be stored", {
          wrrId,
          contentType: file.type,
          error,
        });
      } else {
        storagePath = objectPath;
      }
    } catch (error) {
      // Graceful fallback when the bucket is absent (local dev), still logged.
      console.error("CIPL import: storage was unavailable for the parsed document", { wrrId, error });
    }

    return {
      ok: true,
      path: storagePath,
      parseResult,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `Document processing error: ${errorMsg}`,
    };
  }
}

export async function closeWrrWithShortage(
  resolver: RequestAuthorizationResolver,
  wrrId: string,
  shortageReason?: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<{ ok: boolean; error?: string }> {
  const permResult = await requirePermission(resolver, "receiving.confirm");
  if (permResult.kind !== "authorized") {
    return { ok: false, error: "forbidden" };
  }

  const userId = permResult.context.userId;

  try {
    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const existing = await db
        .select({ id: wrrDocuments.id, status: wrrDocuments.status })
        .from(wrrDocuments)
        .where(eq(wrrDocuments.id, wrrId))
        .limit(1);

      if (existing.length === 0) {
        return { ok: false, error: "not_found" };
      }

      if (existing[0].status === "confirmed") {
        return { ok: true };
      }

      await db
        .update(wrrDocuments)
        .set({
          status: "confirmed",
          confirmedAt: new Date(),
          confirmedByUserId: userId,
          updatedAt: new Date(),
        })
        .where(eq(wrrDocuments.id, wrrId));

      return { ok: true };
    });

    if (rlsResult.kind === "unauthenticated") {
      return { ok: false, error: "forbidden" };
    }
    return rlsResult.value;
  } catch (err) {
    console.error("Failed to close WRR with shortage:", err);
    return { ok: false, error: "Failed to close WRR with shortage" };
  }
}


