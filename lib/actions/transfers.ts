"use server";
// Transfer server actions — createTransfer, updateTransferStatus,
// openInspectionCase, resolveInspectionCase.
//
// Traceability:
//   specs/11-transfer-and-inspection/requirements.md R1.1 — authorized user
//     SHALL be able to request movement from one source to one destination.
//   specs/11-transfer-and-inspection/requirements.md R1.3 — source and
//     destination SHALL be distinct and valid.
//   specs/11-transfer-and-inspection/requirements.md R3.1 — system SHALL
//     maintain a single shared inspection record structure.
//   specs/11-transfer-and-inspection/requirements.md R3.4 — transfer-specific
//     non-conformance SHALL block completion or route to exception path.
//   specs/11-transfer-and-inspection/requirements.md R8.1 — every transfer
//     read and mutation SHALL use current capability, party/flow scope.
//   specs/11-transfer-and-inspection/requirements.md R8.2 — client-supplied
//     values SHALL not establish authorization.
//   specs/11-transfer-and-inspection/design.md §4 — transfer state and
//     command boundaries.
//   specs/11-transfer-and-inspection/design.md §6.1 — inspection contexts
//     and available dispositions per context type.
//   specs/11-transfer-and-inspection/design.md §6.3 — failed inspection
//     disposition table with balance effects.
//   specs/00-steering/tech.md — RBAC always from session, never client params.

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { displayLocationLabel } from "@/lib/location-map/label";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { validateCreateTransfer } from "@/lib/transfer/transfer-validator";
import { validateInspectionDisposition } from "@/lib/transfer/inspection-state";
import {
  transferRequests,
  transferLines,
  inspectionCases,
  inspectionDispositions,
} from "@/lib/db/schema/transfers";
import { locations } from "@/lib/db/schema/locations";
import { items } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { inventoryUnits } from "@/lib/db/schema/inventory_units";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { palletLocationAllocations } from "@/lib/db/schema/pallet_allocations";
import { palletTransferMovements } from "@/lib/db/schema/pallet_transfer_movements";
import { palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { getTransferRequest } from "@/lib/db/queries/transfers";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";

const defaultRlsDeps: RlsTransactionDeps = {
  getAuthenticatedSession,
  pool: rlsPool,
};

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy. Uses named method properties (not an index signature) so
// that PostgresJsDatabase, which has no index signature, is assignable here.
/* eslint-disable @typescript-eslint/no-explicit-any */
type DbLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
  execute: (...args: any[]) => Promise<unknown>;
};

type AnyRecord = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type CreateTransferActionResult =
  | { ok: true; transferId: string }
  | { ok: false; errors: string[] };

export type UpdateStatusResult =
  | { ok: true }
  | { ok: false; reason: string };

export type OpenCaseResult =
  | { ok: true; caseId: string }
  | { ok: false; reason: string };

export type ResolveCaseResult =
  | { ok: true; pendingReview?: true }
  | { ok: false; errors: string[] };

// ---------------------------------------------------------------------------
// Terminal status mapping for inspection dispositions (design.md §6.3)
// ---------------------------------------------------------------------------

const PASSING_DISPOSITIONS = new Set([
  "store",
  "return_to_stock",
  "return_to_origin",
]);

function terminalStatusForDisposition(dispositionType: string): "passed" | "failed" | null {
  if (dispositionType === "hold" || dispositionType === "quarantine") return null;
  return PASSING_DISPOSITIONS.has(dispositionType) ? "passed" : "failed";
}

// ---------------------------------------------------------------------------
// createTransfer
// ---------------------------------------------------------------------------

/**
 * Creates a new internal transfer request (status = 'staged').
 * Requires transfer.request capability.
 * Validates input via validateCreateTransfer before any DB write.
 * Returns { ok: true, transferId } on success.
 */
export async function createTransfer(
  resolver: RequestAuthorizationResolver,
  input: unknown,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<CreateTransferActionResult> {
  // 1. Authorization
  const perm = await requirePermission(resolver, "transfer.request");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }

  // 2. Input validation (before any DB write)
  const validation = validateCreateTransfer(input);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }

  const data = validation.data;
  const userId = perm.context.userId;

  let rlsResult: Awaited<ReturnType<typeof withRlsTransaction<{ ok: true; transferId: string }>>>;
  try {
    rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // 3. INSERT into transfer_requests
    const [inserted] = await db
      .insert(transferRequests)
      .values({
        fromLocationId: data.fromLocationId,
        toLocationId: data.toLocationId,
        flowType: data.flowType,
        status: "staged",
        reason: data.reason ?? null,
        requiresApproval: data.requiresApproval ?? false,
        requestedBy: userId,
      })
      .returning();

    // Header and every validated line are one atomic command. A transfer
    // without persisted lines is not an operational transfer.
    await db.insert(transferLines).values(
      data.lines.map((line) => ({
        transferRequestId: (inserted as { id: string }).id,
        lotId: line.lotId,
        itemId: line.itemId,
        qtyRequested: String(line.qtyRequested),
        qtyTransferred: "0",
        status: "pending",
      })),
    );

    // 4. Return result
    return { ok: true, transferId: (inserted as { id: string }).id } as const;
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("active source location")) {
      return { ok: false, errors: ["The source location is no longer active. Choose another source and retry."] };
    }
    if (detail.includes("active destination location")) {
      return { ok: false, errors: ["The destination location is no longer active. Choose another destination and retry."] };
    }
    if (detail.includes("storage source location")) {
      return { ok: false, errors: ["The source must be an active storage location. Choose another source and retry."] };
    }
    if (detail.includes("storage destination location")) {
      return { ok: false, errors: ["The destination must be an active storage location. Choose another destination and retry."] };
    }
    throw error;
  }

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// updateTransferStatus
// ---------------------------------------------------------------------------

/**
 * Updates the status of a transfer request.
 * Requires transfer.execute capability.
 * Returns { ok: false, reason: 'not_found' } when the transfer does not exist.
 */
export async function updateTransferStatus(
  resolver: RequestAuthorizationResolver,
  transferId: string,
  newStatus: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<UpdateStatusResult> {
  // 1. Authorization
  const perm = await requirePermission(resolver, "transfer.execute");
  if (perm.kind !== "authorized") {
    return { ok: false, reason: "forbidden" };
  }

  // Completion is an inventory command, not a status edit. Until the
  // scan-verified atomic movement command exists, fail closed here so this
  // generic status action cannot report a movement that never occurred.
  if (newStatus === "completed") {
    return { ok: false, reason: "completion_requires_scan_commit" };
  }

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // 2. Load transfer
    const transfer = await getTransferRequest(db, transferId);
    if (transfer === null) {
      return { ok: false, reason: "not_found" } as const;
    }

    const transitions: Record<string, string[]> = {
      staged: ["in_progress", "cancelled"],
      in_progress: ["cancelled"],
      completed: [],
      cancelled: [],
    };
    if (!transitions[transfer.status]?.includes(newStatus)) {
      return { ok: false, reason: "invalid_transition" } as const;
    }

    // 3. UPDATE status
    await db
      .update(transferRequests)
      .set({ status: newStatus, version: (transfer as AnyRecord).version + 1, updatedAt: new Date() })
      .where(and(
        eq(transferRequests.id, transferId),
        eq(transferRequests.status, transfer.status),
        eq(transferRequests.version, (transfer as AnyRecord).version),
      ));

    return { ok: true } as const;
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, reason: "forbidden" };
  }
  return rlsResult.value;
}

export type CompleteTransferResult =
  | { ok: true; movedLines: number; movedQuantity: number }
  | { ok: false; reason: string };

/**
 * Atomically confirms both searchable location labels and the exact source
 * Pallet ID, then records the pallet allocation movement with the balance and
 * inventory transaction. Requests that would physically split the remaining
 * pallet contents fail closed until the child-pallet RLS path is replayed.
 */
export async function completeTransfer(
  resolver: RequestAuthorizationResolver,
  transferId: string,
  scans: { sourceLocation: string; destinationLocation: string; sourcePalletId: string },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<CompleteTransferResult> {
  const perm = await requirePermission(resolver, "transfer.execute");
  if (perm.kind !== "authorized") return { ok: false, reason: "forbidden" };
  const sourceScan = scans.sourceLocation.trim();
  const destinationScan = scans.destinationLocation.trim();
  const sourcePalletScan = scans.sourcePalletId.trim();
  if (!sourceScan || !destinationScan) return { ok: false, reason: "both_locations_required" };
  if (!sourcePalletScan) return { ok: false, reason: "source_pallet_required" };

  let result: Awaited<ReturnType<typeof withRlsTransaction<CompleteTransferResult>>>;
  try {
    result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const [request] = (await db.select().from(transferRequests)
      .where(eq(transferRequests.id, transferId)).for("update")) as AnyRecord[];
    if (!request) return { ok: false as const, reason: "not_found" };
    if (request.status === "completed") {
      const completedLines = (await db.select({ qtyTransferred: transferLines.qtyTransferred })
        .from(transferLines)
        .where(eq(transferLines.transferRequestId, transferId))) as AnyRecord[];
      return {
        ok: true as const,
        movedLines: completedLines.length,
        movedQuantity: completedLines.reduce((sum, line) => sum + Number(line.qtyTransferred ?? 0), 0),
      };
    }
    if (request.status !== "in_progress") return { ok: false as const, reason: "invalid_status" };
    if (request.requiresApproval) {
      if (!request.approvalRequestId) return { ok: false as const, reason: "approval_required" };
      const [approval] = (await db.select({
        status: approvalRequests.status,
        targetResourceId: approvalRequests.targetResourceId,
        targetResourceType: approvalRequests.targetResourceType,
        expiryAt: approvalRequests.expiryAt,
      }).from(approvalRequests)
        .where(eq(approvalRequests.id, String(request.approvalRequestId)))
        .for("update")) as AnyRecord[];
      if (!approval || approval.status !== "approved" || approval.targetResourceId !== transferId ||
          approval.targetResourceType !== "transfer" || new Date(approval.expiryAt).getTime() <= Date.now()) {
        return { ok: false as const, reason: "approval_required" };
      }
    }

    const lockedLocations = (await db.select({
      id: locations.id,
      label: locations.label,
      isActive: locations.isActive,
      locationType: locations.locationType,
      maxCbmCapacity: locations.maxCbmCapacity,
    }).from(locations)
      .where(inArray(locations.id, [String(request.fromLocationId), String(request.toLocationId)]))
      .orderBy(asc(locations.id)).for("update")) as AnyRecord[];
    const source = lockedLocations.find((row) => row.id === request.fromLocationId);
    const destination = lockedLocations.find((row) => row.id === request.toLocationId);
    if (!source || !destination || !source.isActive || !destination.isActive ||
        source.locationType !== "storage" || destination.locationType !== "storage") {
      return { ok: false as const, reason: "location_unavailable" };
    }
    if ((displayLocationLabel(String(source.label ?? "")) ?? source.label) !== (displayLocationLabel(sourceScan) ?? sourceScan.trim())
      || (displayLocationLabel(String(destination.label ?? "")) ?? destination.label) !== (displayLocationLabel(destinationScan) ?? destinationScan.trim())) {
      return { ok: false as const, reason: "location_scan_mismatch" };
    }

    const lines = (await db.select({
      id: transferLines.id,
      lotId: transferLines.lotId,
      itemId: transferLines.itemId,
      qtyRequested: transferLines.qtyRequested,
      status: transferLines.status,
      inspectionCaseId: transferLines.inspectionCaseId,
      spqSnapshot: lots.spqSnapshot,
      volumeCbm: items.volumeCbm,
      lotStatus: lots.status,
    }).from(transferLines)
      .innerJoin(lots, eq(lots.id, transferLines.lotId))
      .innerJoin(items, eq(items.id, transferLines.itemId))
      .where(eq(transferLines.transferRequestId, transferId))
      .orderBy(asc(transferLines.id)).for("update")) as AnyRecord[];
    if (lines.length === 0 || lines.some((line) => line.status !== "pending" && line.status !== "in_transit")) {
      return { ok: false as const, reason: "invalid_lines" };
    }
    if (new Set(lines.map((line) => String(line.lotId))).size !== lines.length) {
      return { ok: false as const, reason: "duplicate_lot_line" };
    }
    if (lines.some((line) => line.lotStatus !== "available")) {
      return { ok: false as const, reason: "lot_unavailable" };
    }
    const [sourcePallet] = (await db.select({
      id: pallets.id,
      palletId: pallets.palletId,
      status: pallets.status,
      locationId: pallets.locationId,
      cartonCount: pallets.cartonCount,
    }).from(pallets)
      .where(eq(pallets.palletId, sourcePalletScan)).for("update")) as AnyRecord[];
    if (!sourcePallet || sourcePallet.status !== "active" || sourcePallet.locationId !== request.fromLocationId) {
      return { ok: false as const, reason: "source_pallet_mismatch" };
    }
    const sourceAllocations = (await db.select().from(palletLocationAllocations)
      .where(and(
        eq(palletLocationAllocations.palletUuid, String(sourcePallet.id)),
        eq(palletLocationAllocations.locationId, String(request.fromLocationId)),
      )).for("update")) as AnyRecord[];
    const sourceContents = (await db.select().from(palletContents)
      .where(eq(palletContents.palletId, String(sourcePallet.id))).for("update")) as AnyRecord[];
    if (sourceAllocations.length !== lines.length || sourceContents.length !== lines.length) {
      return { ok: false as const, reason: "pallet_split_requires_movement_support" };
    }
    const allocationByLine = new Map<string, AnyRecord>();
    for (const line of lines) {
      const matches = sourceAllocations.filter((allocation) =>
        String(allocation.itemId) === String(line.itemId) && String(allocation.lotId) === String(line.lotId));
      if (matches.length !== 1) return { ok: false as const, reason: "source_pallet_content_mismatch" };
      const allocation = matches[0];
      const content = sourceContents.find((row) => String(row.id) === String(allocation.palletContentId));
      const requestedQuantity = Number(line.qtyRequested);
      const requestedCartons = requestedQuantity / Number(line.spqSnapshot);
      if (!content || content.itemId !== line.itemId || content.lotId !== line.lotId ||
          Number(allocation.cartonCount) < requestedCartons || Number(allocation.quantity) < requestedQuantity ||
          Number(allocation.spqSnapshot) !== Number(line.spqSnapshot) ||
          Number(content.remainingCartonCount) !== requestedCartons ||
          Number(content.remainingQuantity) !== requestedQuantity) {
        return { ok: false as const, reason: "pallet_split_requires_movement_support" };
      }
      allocationByLine.set(String(line.id), allocation);
    }
    if (sourceAllocations.some((allocation) => !lines.some((line) =>
      String(line.itemId) === String(allocation.itemId) && String(line.lotId) === String(allocation.lotId)))) {
      return { ok: false as const, reason: "pallet_split_requires_movement_support" };
    }
    const inspectionIds = lines.map((line) => line.inspectionCaseId).filter((id): id is string => typeof id === "string");
    if (inspectionIds.length > 0) {
      const caseRows = (await db.select({ id: inspectionCases.id, status: inspectionCases.status })
        .from(inspectionCases)
        .where(inArray(inspectionCases.id, inspectionIds))) as AnyRecord[];
      if (caseRows.length !== inspectionIds.length || caseRows.some((row) => row.status !== "passed")) {
        return { ok: false as const, reason: "inspection_not_passed" };
      }
    }

    const requestedCbm = lines.reduce((sum, line) => {
      const qty = Number(line.qtyRequested);
      const spq = Number(line.spqSnapshot);
      if (!Number.isSafeInteger(qty) || qty <= 0 || !Number.isSafeInteger(spq) || spq <= 0 || qty % spq !== 0) return Number.NaN;
      return sum + qty / spq * Number(line.volumeCbm);
    }, 0);
    if (!Number.isFinite(requestedCbm)) return { ok: false as const, reason: "quantity_not_carton_aligned" };

    const occupiedRows = (await db.select({
      qtyRemaining: lotLocationBalances.qtyRemaining,
      spqSnapshot: lots.spqSnapshot,
      volumeCbm: items.volumeCbm,
    }).from(lotLocationBalances)
      .innerJoin(lots, eq(lots.id, lotLocationBalances.lotId))
      .innerJoin(items, eq(items.id, lots.itemId))
      .where(eq(lotLocationBalances.locationId, String(destination.id)))) as AnyRecord[];
    const occupiedCbm = occupiedRows.reduce((sum, row) =>
      sum + Number(row.qtyRemaining) / Number(row.spqSnapshot) * Number(row.volumeCbm), 0);
    const capacity = Number(destination.maxCbmCapacity);
    if (!Number.isFinite(capacity) || capacity <= 0 || occupiedCbm + requestedCbm > capacity + 1e-9) {
      return { ok: false as const, reason: "destination_capacity_exceeded" };
    }

    const activeDestinationPallet = (await db.select({ id: pallets.id })
      .from(pallets)
      .where(and(eq(pallets.locationId, String(destination.id)), eq(pallets.status, "active")))
      .limit(1)) as AnyRecord[];
    if (activeDestinationPallet.length > 0) {
      return { ok: false as const, reason: "destination_position_occupied" };
    }

    const destinationOccupied = (await db.select({ id: lotLocationBalances.id })
      .from(lotLocationBalances)
      .where(and(
        eq(lotLocationBalances.locationId, String(destination.id)),
        sql`${lotLocationBalances.qtyRemaining} > 0`,
      )).limit(1)) as AnyRecord[];
    if (destinationOccupied.length > 0) {
      return { ok: false as const, reason: "destination_position_occupied" };
    }

    const unitMoves: Array<{ id: string; lotId: string; itemId: string; unitIndex: number; palletRef: string | null; currentHu: string | null }> = [];
    const movementLines: Array<{ line: AnyRecord; quantity: number; unitRows: AnyRecord[] }> = [];
    for (const line of lines) {
      const quantity = Number(line.qtyRequested);
      const boxes = quantity / Number(line.spqSnapshot);
      const [balance] = (await db.select().from(lotLocationBalances)
        .where(and(
          eq(lotLocationBalances.lotId, String(line.lotId)),
          eq(lotLocationBalances.locationId, String(request.fromLocationId)),
        )).for("update")) as AnyRecord[];
      if (!balance || Number(balance.qtyRemaining) - Number(balance.qtyCommitted) < quantity) {
        return { ok: false as const, reason: "insufficient_uncommitted_stock" };
      }
      const cartonRows = (await db.select({
        id: inventoryUnits.id,
        unitIndex: inventoryUnits.unitIndex,
        palletRef: inventoryUnits.palletRef,
        currentHu: inventoryUnits.currentHandlingUnitRef,
        lotId: inventoryUnits.lotId,
      }).from(inventoryUnits)
        .where(and(
          eq(inventoryUnits.lotId, String(line.lotId)),
          eq(inventoryUnits.locationId, String(request.fromLocationId)),
          eq(inventoryUnits.palletRef, String(sourcePallet.id)),
          eq(inventoryUnits.status, "available"),
          sql`${inventoryUnits.pickListItemId} IS NULL`,
        )).orderBy(asc(inventoryUnits.unitIndex), asc(inventoryUnits.id)).for("update")) as AnyRecord[];
      if (cartonRows.length !== boxes) {
        return { ok: false as const, reason: "pallet_carton_records_mismatch" };
      }
      const selectedRows = cartonRows;
      unitMoves.push(...selectedRows.map((row) => ({
        id: String(row.id), lotId: String(line.lotId),
        itemId: String(line.itemId), unitIndex: Number(row.unitIndex),
        palletRef: typeof row.palletRef === "string" ? row.palletRef : null,
        currentHu: typeof row.currentHu === "string" ? row.currentHu : null,
      })));
      movementLines.push({ line, quantity, unitRows: selectedRows });
    }

    const movedUnitIds = new Set(unitMoves.map((unit) => unit.id));
    const fullyMovedHus = new Set<string>();
    for (const huId of new Set(unitMoves.map((unit) => unit.currentHu).filter((id): id is string => Boolean(id)))) {
      const huRows = (await db.select({ id: inventoryUnits.id })
        .from(inventoryUnits)
        .where(and(
          eq(inventoryUnits.currentHandlingUnitRef, huId),
          eq(inventoryUnits.locationId, String(request.fromLocationId)),
          inArray(inventoryUnits.status, ["available", "reserved", "selected", "quarantined"]),
        )).for("update")) as AnyRecord[];
      if (huRows.length > 0 && huRows.every((row) => movedUnitIds.has(String(row.id)))) {
        fullyMovedHus.add(huId);
      }
    }

    const now = new Date();
    const movementEvidence = movementLines.map(({ line, quantity }) => {
        const allocation = allocationByLine.get(String(line.id));
        if (!allocation) return null;
        const content = sourceContents.find((row) => String(row.id) === String(allocation.palletContentId));
        if (!content) return null;
        return { line, quantity, allocation, content };
      });
    if (movementEvidence.some((entry) => entry === null)) {
      return { ok: false as const, reason: "source_pallet_content_mismatch" };
    }
    try {
      for (const entry of movementEvidence) {
        if (!entry) continue;
        const { line, quantity, allocation, content } = entry;
        await db.insert(palletTransferMovements).values({
          transferRequestId: transferId,
          transferLineId: String(line.id),
          sourceAllocationId: String(allocation.id),
          sourcePalletId: String(sourcePallet.id),
          sourceContentId: String(content.id),
          sourceLocationId: String(request.fromLocationId),
          destinationPalletId: String(sourcePallet.id),
          destinationContentId: String(content.id),
          destinationLocationId: String(destination.id),
          cartonCount: Number(line.qtyRequested) / Number(line.spqSnapshot),
          quantity,
          spqSnapshot: Number(line.spqSnapshot),
          reason: String(request.reason ?? "Internal pallet transfer").slice(0, 500),
          actorUserId: perm.context.userId,
        });
        await db.insert(palletLocationAllocations).values({
          draftAllocationId: null,
          draftId: null,
          palletUuid: String(sourcePallet.id),
          palletContentId: String(content.id),
          wrrItemId: allocation.wrrItemId ?? null,
          migrationBatchId: allocation.migrationBatchId ?? null,
          migrationSourceRowId: allocation.migrationSourceRowId ?? null,
          itemId: String(line.itemId),
          itemCode: String(allocation.itemCode),
          lotId: String(line.lotId),
          lotNumber: String(allocation.lotNumber),
          locationId: String(destination.id),
          cartonCount: Number(line.qtyRequested) / Number(line.spqSnapshot),
          quantity,
          looseQuantity: 0,
          spqSnapshot: Number(line.spqSnapshot),
          unitCbm: allocation.unitCbm ?? null,
          committedByUserId: perm.context.userId,
        });
      }
    } catch (error) {
      throw error;
    }
    await db.execute(sql`select set_config('app.pallet_transfer_commit', 'on', true)`);
    await db.update(pallets).set({ locationId: String(destination.id), updatedAt: now })
      .where(and(
        eq(pallets.id, String(sourcePallet.id)),
        eq(pallets.locationId, String(source.id)),
        eq(pallets.status, "active"),
      ));
    if (unitMoves.length > 0) {
      for (const line of lines) {
        const movedForLot = unitMoves.filter((unit) => unit.lotId === String(line.lotId));
        if (movedForLot.length === 0) continue;
        const byCurrentUnit = new Map<string, string[]>();
        for (const unit of movedForLot) {
          const nextHu = unit.currentHu && fullyMovedHus.has(unit.currentHu) ? unit.currentHu : "";
          const ids = byCurrentUnit.get(nextHu) ?? [];
          ids.push(unit.id);
          byCurrentUnit.set(nextHu, ids);
        }
        for (const [nextHu, unitIds] of byCurrentUnit) {
          await db.update(inventoryUnits).set({
            locationId: String(destination.id),
            currentHandlingUnitRef: nextHu || null,
            updatedAt: now,
          }).where(inArray(inventoryUnits.id, unitIds));
        }
        // Transfer transactions and lot/location balances are the movement
        // audit. Internal quantity rows may follow the location, but no
        // physical carton identity or carton history is created.
      }
    }

    for (const { line, quantity } of movementLines) {
      const [balance] = (await db.select().from(lotLocationBalances)
        .where(and(
          eq(lotLocationBalances.lotId, String(line.lotId)),
          eq(lotLocationBalances.locationId, String(request.fromLocationId)),
        )).for("update")) as AnyRecord[];
      await db.update(lotLocationBalances).set({
        qtyRemaining: sql`${lotLocationBalances.qtyRemaining} - ${quantity}`,
        version: sql`${lotLocationBalances.version} + 1`,
        updatedAt: now,
      }).where(eq(lotLocationBalances.id, String(balance.id)));
      await db.insert(lotLocationBalances).values({
        lotId: String(line.lotId), locationId: String(destination.id),
        qtyReceived: quantity, qtyRemaining: quantity, qtyCommitted: 0,
      }).onConflictDoUpdate({
        target: [lotLocationBalances.lotId, lotLocationBalances.locationId],
        set: {
          qtyRemaining: sql`${lotLocationBalances.qtyRemaining} + ${quantity}`,
          version: sql`${lotLocationBalances.version} + 1`,
          updatedAt: now,
        },
      });
      await db.insert(inventoryTransactions).values({
        transactionNumber: `TRF-${transferId.slice(0, 8)}-${String(line.id).slice(0, 8)}`,
        transferLineId: String(line.id),
        lotId: String(line.lotId), itemId: String(line.itemId), movementType: "transfer",
        fromLocationId: String(request.fromLocationId), toLocationId: String(destination.id),
        qty: quantity, flowType: request.flowType, performedByUserId: perm.context.userId,
      });
      await db.update(transferLines).set({ qtyTransferred: String(quantity), status: "completed" })
        .where(and(eq(transferLines.id, String(line.id)), inArray(transferLines.status, ["pending", "in_transit"])));
    }

    for (const palletId of new Set(unitMoves.map((unit) => unit.palletRef).filter((id): id is string => Boolean(id)))) {
      const palletCartons = unitMoves.filter((unit) => unit.palletRef === palletId);
      await db.insert(palletEvents).values({
        palletId,
        eventType: "location_transfer",
        eventData: {
          transferId,
          fromLocationId: String(request.fromLocationId),
          toLocationId: String(destination.id),
          cartonsMoved: palletCartons.length,
          originalPalletIdPreserved: true,
        },
        actorUserId: perm.context.userId,
      });
    }

    const updatedRequest = await db.update(transferRequests).set({
      status: "completed", version: sql`${transferRequests.version} + 1`, updatedAt: now,
    }).where(and(
      eq(transferRequests.id, transferId),
      eq(transferRequests.status, "in_progress"),
      eq(transferRequests.version, Number(request.version)),
    )).returning({ id: transferRequests.id });
    if (updatedRequest.length !== 1) throw new Error("stale_record");
    return {
      ok: true as const,
      movedLines: movementLines.length,
      movedQuantity: movementLines.reduce((sum, movement) => sum + movement.quantity, 0),
    };
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    if (detail === "stale_record") return { ok: false, reason: "stale_record" };
    if (/pallet_transfer_movements|pallet_location_allocations|relation .* does not exist/i.test(detail)) {
      return { ok: false, reason: "pallet_movement_migration_required" };
    }
    throw error;
  }

  if (result.kind === "unauthenticated") return { ok: false, reason: "forbidden" };
  return result.value;
}

// ---------------------------------------------------------------------------
// openInspectionCase
// ---------------------------------------------------------------------------

/**
 * Opens a new inspection case for a transfer line or WRR item.
 * Requires inspection.perform capability.
 * Returns { ok: true, caseId } on success.
 */
export async function openInspectionCase(
  resolver: RequestAuthorizationResolver,
  input: {
    sourceRefType: string;
    sourceRefId: string;
    lotId: string;
    itemId: string;
    partyId: string;
    flowType: string;
    contextType: string;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<OpenCaseResult> {
  // 1. Authorization
  const perm = await requirePermission(resolver, "inspection.perform");
  if (perm.kind !== "authorized") {
    return { ok: false, reason: "forbidden" };
  }

  if (
    !["inbound", "transfer"].includes(input.contextType) ||
    !["wrr_item", "transfer_line"].includes(input.sourceRefType) ||
    !["vmi", "trading", "supplies"].includes(input.flowType) ||
    !input.sourceRefId.trim() || !input.lotId.trim() || !input.itemId.trim() || !input.partyId.trim()
  ) {
    return { ok: false, reason: "invalid_source_context" };
  }

  const userId = perm.context.userId;
  const now = new Date();

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    const existing = (await db
      .select({ id: inspectionCases.id })
      .from(inspectionCases)
      .where(and(
        eq(inspectionCases.sourceRefType, input.sourceRefType),
        eq(inspectionCases.sourceRefId, input.sourceRefId),
        eq(inspectionCases.status, "open"),
      ))) as Array<{ id: string }>;
    if (existing.length > 0) return { ok: false, reason: "open_case_exists" } as const;

    // 2. INSERT into inspection_cases
    const [inserted] = await db
      .insert(inspectionCases)
      .values({
        contextType: input.contextType,
        sourceRefType: input.sourceRefType,
        sourceRefId: input.sourceRefId,
        lotId: input.lotId,
        itemId: input.itemId,
        partyId: input.partyId,
        flowType: input.flowType,
        status: "open",
        openedBy: userId,
        openedAt: now,
      })
      .returning();

    return { ok: true, caseId: (inserted as { id: string }).id } as const;
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, reason: "forbidden" };
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// resolveInspectionCase
// ---------------------------------------------------------------------------

/**
 * Resolves an inspection case with a disposition.
 * Requires inspection.resolve capability (supervisor-only — two-person separation
 * per 02-rbac-roles §3.2; warehouse_staff may open cases but not resolve them).
 * Validates case is 'open' via validateInspectionDisposition before any DB write.
 * Updates case to terminal status and inserts a disposition record.
 */
export async function resolveInspectionCase(
  resolver: RequestAuthorizationResolver,
  caseId: string,
  disposition: {
    dispositionType: string;
    quantityAffected: number;
    putawayAllocations?: Array<{ locationId: string; qty: number }>;
    notes?: string;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ResolveCaseResult> {
  // 1. Authorization — inspection.resolve is supervisor-only (02-rbac-roles §3.2).
  // inspection.perform (warehouse_staff + supervisor) covers opening cases only.
  const perm = await requirePermission(resolver, "inspection.resolve");
  if (perm.kind !== "authorized") {
    return { ok: false, errors: ["forbidden"] };
  }

  const userId = perm.context.userId;

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;

    // 2. Load inspection case
    const rows = (await db
      .select()
      .from(inspectionCases)
      .where(eq(inspectionCases.id, caseId))) as AnyRecord[];

    const caseRow = rows.find((r: AnyRecord) => r.id === caseId) ?? null;
    if (caseRow === null) {
      return { ok: false as const, errors: ["not_found"] };
    }

    // 3. Validate disposition via business logic (checks status === 'open', etc.)
    const validationResult = validateInspectionDisposition(
      {
        id: caseRow.id as string,
        status: caseRow.status as string,
        contextType: caseRow.contextType as "inbound" | "transfer",
        sourceRefType: caseRow.sourceRefType as "wrr_item" | "transfer_line",
      },
      {
        dispositionType: disposition.dispositionType,
        quantityAffected: disposition.quantityAffected,
        notes: disposition.notes,
      },
    );
    if (!validationResult.ok) {
      return { ok: false as const, errors: validationResult.errors };
    }

    // Inbound pass/return/write-off must move the exact pallet-backed quantity
    // and its location provenance atomically. The legacy inspection form only
    // submits aggregate location totals, so accepting these dispositions here
    // would close the case without completing the physical inventory movement.
    // Keep the case open until the pallet-specific disposition command exists.
    if (caseRow.contextType === "inbound" && ["store", "return_to_party", "write_off"].includes(disposition.dispositionType)) {
      return { ok: false as const, errors: ["inbound_pallet_disposition_required"] };
    }

    // Inbound "store" must leave the inspection bay for an explicitly
    // selected storage destination. Multiple rows are allowed so cartons can
    // be dispersed across racks, but their quantities must balance exactly.
    const putawayAllocations = disposition.putawayAllocations ?? [];
    const isStorageDisposition = disposition.dispositionType === "store" || disposition.dispositionType === "return_to_stock";
    if (isStorageDisposition && disposition.putawayAllocations !== undefined) {
      if (putawayAllocations.length === 0) {
        return { ok: false as const, errors: ["storage_location_required"] };
      }

      const allocations = putawayAllocations.filter(
        (allocation) => typeof allocation.locationId === "string" && allocation.locationId.length > 0 && Number.isInteger(allocation.qty) && allocation.qty > 0,
      );
      const allocationTotal = allocations.reduce((sum, allocation) => sum + allocation.qty, 0);
      if (allocations.length !== putawayAllocations.length || allocationTotal !== disposition.quantityAffected) {
        return { ok: false as const, errors: ["storage_allocation_must_match_passed_quantity"] };
      }

      const locationRows = (await db
        .select({ id: locations.id })
        .from(locations)
        .where(and(eq(locations.isActive, true), eq(locations.locationType, "storage")))) as Array<{ id: string }>;
      const validLocationIds = new Set(locationRows.map((location) => location.id));
      if (allocations.some((allocation) => !validLocationIds.has(allocation.locationId))) {
        return { ok: false as const, errors: ["invalid_storage_location"] };
      }
    }

    // 4. Determine terminal status
    const terminalStatus = terminalStatusForDisposition(disposition.dispositionType);
    const remainsOpen = terminalStatus === null;
    const now = new Date();

    // 5. UPDATE inspection_cases to terminal status
    if (terminalStatus !== null) {
      await db
        .update(inspectionCases)
        .set({
          status: terminalStatus,
          resolvedBy: userId,
          resolvedAt: now,
        })
        .where(and(eq(inspectionCases.id, caseId), eq(inspectionCases.status, "open")));
    }

    // 6. INSERT inspection disposition record
    const dispositionRows = putawayAllocations.length > 0 && isStorageDisposition
      ? putawayAllocations.map((allocation) => ({
          inspectionCaseId: caseId,
          dispositionType: disposition.dispositionType,
          quantityAffected: String(allocation.qty),
          notes: `${disposition.notes ?? ""}${disposition.notes ? " — " : ""}Storage location: ${allocation.locationId}`,
          appliedBy: userId,
          appliedAt: now,
        }))
      : [{
          inspectionCaseId: caseId,
          dispositionType: disposition.dispositionType,
          quantityAffected: String(disposition.quantityAffected),
          notes: disposition.notes ?? null,
          appliedBy: userId,
          appliedAt: now,
        }];

    await db.insert(inspectionDispositions).values(dispositionRows).returning();

    return remainsOpen ? { ok: true as const, pendingReview: true as const } : { ok: true as const };
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, errors: ["forbidden"] };
  }
  return rlsResult.value;
}
