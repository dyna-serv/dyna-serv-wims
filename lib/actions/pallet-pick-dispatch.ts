"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents, palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { pickListPalletAllocations, dispatchPalletManifests, dispatchPalletContents } from "@/lib/db/schema/pallet-pick-dispatch";
import { locations } from "@/lib/db/schema/locations";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any; delete: (...args: any[]) => any; execute: (...args: any[]) => any };
type Result = { ok: true; pickedCartons: number; remainingDemand: number; palletId?: string } | { ok: false; code: string; message: string; nextAction: string };

function failure(code: string, message: string, nextAction: string): Result {
  return { ok: false, code, message, nextAction };
}

export async function recordPalletPick(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; allocationId: string; operationRequestId: string; actualCartons: number; outcome: "picked" | "short" | "damaged"; reason?: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<Result> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return failure("forbidden", "You cannot record picks for this list.", "Ask a supervisor for access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return failure("network_restricted", "Pallet picking is restricted to the warehouse network.", "Reconnect to approved warehouse Wi-Fi and retry.");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.operationRequestId ?? "")) return failure("request_id_required", "A unique pick request ID is required.", "Refresh the pick panel and retry the same submitted request.");
  if (!Number.isInteger(input.actualCartons) || input.actualCartons < 0) return failure("invalid_observation", "A whole-carton quantity is required.", "Enter the quantity picked from the listed source allocation.");
  if ((input.outcome !== "picked" || input.actualCartons === 0 || input.reason?.trim()) && !input.reason?.trim()) return failure("reason_required", "An exception reason is required.", "Select a reason and leave this allocation blocked for supervisor review.");

  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ allocation: pickListPalletAllocations, listStatus: pickLists.status, pausedAt: pickLists.pausedAt, pallet: pallets, content: palletContents, locationLabel: locations.label, locationActive: locations.isActive })
        .from(pickListPalletAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, pickListPalletAllocations.pickListItemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .innerJoin(pallets, eq(pallets.id, pickListPalletAllocations.sourcePalletId))
        .innerJoin(locations, eq(locations.id, pickListPalletAllocations.locationId))
        .innerJoin(palletContents, and(eq(palletContents.palletId, pallets.id), eq(palletContents.itemId, pickListPalletAllocations.itemId), eq(palletContents.lotId, pickListPalletAllocations.lotId)))
        .where(and(eq(pickListPalletAllocations.id, input.allocationId), eq(pickListItems.pickListId, input.pickListId)))
        .limit(1).for("update");
      const row = rows[0];
      if (!row) return failure("allocation_not_found", "This Pallet ID is not assigned to the pick list.", "Refresh the pick list or ask a supervisor to review the source allocation.");
      const allocation = row.allocation;
      const priorRequest = await db.select({ eventData: palletEvents.eventData }).from(palletEvents)
        .where(and(eq(palletEvents.palletId, row.pallet.id), sql`${palletEvents.eventData}->>'allocationId' = ${allocation.id}`, sql`${palletEvents.eventData}->>'operationRequestId' = ${input.operationRequestId}`)).limit(1);
      const priorResult = priorRequest[0]?.eventData?.result as Result | undefined;
      if (priorResult) return priorResult;
      if (row.pausedAt) return failure("pick_list_paused", "This pick list is paused. No pick quantity was recorded.", "Resume the pick list before continuing.");
      if (row.listStatus !== "for_picking") return failure("invalid_transition", "This Pick List is not open for picking.", "Wait for picking approval or review the current Pick List status.");
      if (allocation.status === "picked" && allocation.pickedQty === allocation.allocatedQty) return { ok: true as const, pickedCartons: allocation.cartonCount, remainingDemand: 0 };
      if (row.listStatus !== "picked" || !["reserved", "partially_picked"].includes(allocation.status)) return failure("invalid_transition", "This source allocation is no longer awaiting a pick.", "Refresh to load the current allocation and exception status.");
      if (row.pallet.status !== "active" || String(row.pallet.locationId) !== allocation.locationId || row.locationActive !== true) return failure("source_unavailable", "The reserved source pallet is no longer active at its listed position.", "Stop picking this allocation and ask a supervisor to review the source.");
      const priorCartons = Math.floor(allocation.pickedQty / allocation.spqSnapshot);
      const remainingAllocatedCartons = allocation.cartonCount - priorCartons;
      if (input.actualCartons > remainingAllocatedCartons) return failure("quantity_exceeds_allocation", "The counted quantity exceeds the remaining reservation for this source pallet.", "Record no more than the remaining assigned cartons and ask a supervisor to review additional demand.");
      if (input.outcome !== "picked" || input.actualCartons === 0) {
        // An observation is not an authorized stock movement. Keep the source
        // manifest and authoritative balance untouched until a supervisor
        // resolves the variance; otherwise a damaged/short observation would
        // silently make the pallet ledger disagree with lot_location_balances.
        // An unresolved allocation keeps its full reservation. Its observed
        // count is audit evidence only, not a dispatched/picked quantity.
        await db.update(pickListPalletAllocations).set({ pickedQty: allocation.pickedQty, status: "short", alternateReason: input.reason?.trim() ?? input.outcome, version: sql`${pickListPalletAllocations.version} + 1`, updatedAt: new Date() }).where(eq(pickListPalletAllocations.id, allocation.id));
        const result = failure("pick_exception_recorded", "The observed quantity or condition differs from the reservation. No stock balance was changed, and dispatch is blocked.", "Keep the source pallet on hold and ask a supervisor to review the recorded count.");
        await db.insert(palletEvents).values({ palletId: row.pallet.id, eventType: "picked", actorUserId: permission.context.userId, eventData: { action: "pick_exception", operationRequestId: input.operationRequestId, result, pickListId: input.pickListId, allocationId: allocation.id, actualCartons: input.actualCartons, allocatedCartons: allocation.cartonCount, alreadyPickedCartons: priorCartons, outcome: input.outcome, reason: input.reason?.trim() ?? null } });
        return result;
      }
      const pickedQty = allocation.pickedQty + input.actualCartons * allocation.spqSnapshot;
      await db.execute(sql`SELECT set_config('app.pallet_pick_commit', 'on', true)`);
      const pickedDelta = input.actualCartons * allocation.spqSnapshot;
      await db.update(palletContents).set({ remainingCartonCount: sql`COALESCE(${palletContents.remainingCartonCount}, ${palletContents.cartonCount}) - ${input.actualCartons}`, remainingQuantity: sql`COALESCE(${palletContents.remainingQuantity}, ${palletContents.quantity}) - ${pickedDelta}`, updatedAt: new Date() }).where(eq(palletContents.id, row.content.id));
      const remainingRows = await db.select({ cartons: sql<number>`COALESCE(sum(${palletContents.remainingCartonCount}), 0)::integer` }).from(palletContents).where(eq(palletContents.palletId, row.pallet.id));
      const remaining = Number(remainingRows[0]?.cartons ?? 0);
      await db.update(pallets).set(remaining > 0 ? { cartonCount: remaining, updatedAt: new Date() } : { status: "consumed", updatedAt: new Date() }).where(eq(pallets.id, row.pallet.id));
      const complete = pickedQty === allocation.allocatedQty;
      await db.update(pickListPalletAllocations).set({ pickedQty, status: complete ? "picked" : "partially_picked", version: sql`${pickListPalletAllocations.version} + 1`, updatedAt: new Date() }).where(eq(pickListPalletAllocations.id, allocation.id));
      const lineRows = await db.select({ qty: pickListPalletAllocations.pickedQty }).from(pickListPalletAllocations).innerJoin(pickListItems, eq(pickListItems.id, pickListPalletAllocations.pickListItemId)).where(eq(pickListItems.id, allocation.pickListItemId));
      const pickedLineQty = lineRows.reduce((sum: number, item: { qty: number }) => sum + item.qty, 0);
      const line = await db.select({ qty: pickListItems.qty, spq: pickListItems.spq }).from(pickListItems).where(eq(pickListItems.id, allocation.pickListItemId)).limit(1);
      const result = { ok: true as const, pickedCartons: input.actualCartons, remainingDemand: Math.ceil(Math.max(0, Number(line[0]?.qty ?? 0) - pickedLineQty) / Math.max(1, Number(line[0]?.spq ?? allocation.spqSnapshot))) };
      await db.insert(palletEvents).values({ palletId: row.pallet.id, eventType: "picked", actorUserId: permission.context.userId, eventData: { action: "pick_quantity_removed", operationRequestId: input.operationRequestId, result, pickListId: input.pickListId, allocationId: allocation.id, quantity: pickedDelta, cumulativeQuantity: pickedQty, cartons: input.actualCartons, sourceLocationId: allocation.locationId } });
      return result;
    });
    return txResult.kind === "unauthenticated" ? failure("forbidden", "Your session has expired.", "Sign in and reload the pick list.") : txResult.value;
  } catch (error) {
    console.error("Pallet pick observation failed", error);
    return failure("pick_not_recorded", "The pallet quantity was not recorded.", "Refresh the pick list and retry the listed source allocation.");
  }
}

export async function stageOutboundPallet(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  requestId: string,
  deps: RlsTransactionDeps = defaultDeps,
): Promise<Result> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return failure("forbidden", "You cannot build the outbound pallet manifest.", "Ask a supervisor for access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return failure("network_restricted", "Outbound pallet creation needs the warehouse network.", "Reconnect and retry using the same request.");
  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const list = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update");
      if (list[0]?.pausedAt) return failure("pick_list_paused", "This pick list is paused. Outbound pallets were not created.", "Resume the pick list before continuing.");
      if (list[0]?.status !== "for_dispatch") return failure("invalid_transition", "Supervisor dispatch approval is required before outbound pallet packing.", "Wait for the current dispatch approval before staging outbound pallets.");
      // Recheck after locking the pick-list header so concurrent stage requests
      // serialize and return the original outbound set instead of duplicating it.
      const existing = await db.select({ palletId: pallets.palletId }).from(dispatchPalletManifests).innerJoin(pallets, eq(pallets.id, dispatchPalletManifests.palletId)).where(and(eq(dispatchPalletManifests.pickListId, pickListId), inArray(dispatchPalletManifests.status, ["staged", "verified", "dispatched"]))).limit(1);
      if (existing[0]) return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(existing[0].palletId) };
      const allocations = await db.select({ allocation: pickListPalletAllocations, lineId: pickListItems.id, lineQty: pickListItems.qty }).from(pickListPalletAllocations).innerJoin(pickListItems, eq(pickListItems.id, pickListPalletAllocations.pickListItemId)).where(eq(pickListItems.pickListId, pickListId)).for("update");
      if (!allocations.length || allocations.some((row: { allocation: typeof pickListPalletAllocations.$inferSelect }) => row.allocation.status !== "picked" || row.allocation.pickedQty !== row.allocation.allocatedQty)) return failure("pick_incomplete", "A short, damaged, or unpicked source allocation remains.", "Resolve every exception before building the outbound manifest.");
      const byLine = new Map<string, number>();
      for (const row of allocations as Array<{ allocation: typeof pickListPalletAllocations.$inferSelect; lineId: string; lineQty: number }>) byLine.set(row.lineId, (byLine.get(row.lineId) ?? 0) + row.allocation.pickedQty);
      if (allocations.some((row: { lineId: string; lineQty: number }) => byLine.get(row.lineId) !== row.lineQty)) return failure("demand_mismatch", "Picked quantities do not reconcile to the frozen customer item demand.", "Ask a supervisor to review the remaining demand before packing.");
      // Preserve physical grouping by source handling unit. Each source pallet
      // becomes one outbound Pallet ID by default, with its distinct item/lot
      // allocation rows retained in that manifest. A mixed source pallet thus
      // remains a mixed outbound pallet instead of flattening all demand into
      // one oversized pick-list pallet.
      const bySourcePallet = new Map<string, Array<{ allocation: typeof pickListPalletAllocations.$inferSelect; lineId: string }>>();
      for (const row of allocations as Array<{ allocation: typeof pickListPalletAllocations.$inferSelect; lineId: string }>) {
        const key = row.allocation.sourcePalletId;
        bySourcePallet.set(key, [...(bySourcePallet.get(key) ?? []), row]);
      }
      let firstPalletId = "";
      let manifestIndex = 0;
      for (const sourceRows of bySourcePallet.values()) {
        const issue = await db.execute(sql`SELECT public.issue_pallet_id() AS id`);
        const palletId = String((issue as Array<{ id: string }>)[0]?.id ?? "");
        if (!palletId) throw new Error("pallet_id_unavailable");
        firstPalletId ||= palletId;
        const totalCartons = sourceRows.reduce((sum, row) => sum + row.allocation.cartonCount, 0);
        const [pallet] = await db.insert(pallets).values({ palletId, itemId: null, lotNumber: null, lotId: null, wrrItemId: null, cartonCount: totalCartons, locationId: null, status: "active" }).returning({ id: pallets.id });
        const clientRequestId = manifestIndex++ === 0 ? requestId : randomUUID();
        const [manifest] = await db.insert(dispatchPalletManifests).values({ pickListId, palletId: pallet.id, clientRequestId, createdBy: permission.context.userId }).returning({ id: dispatchPalletManifests.id });
        await db.insert(dispatchPalletContents).values(sourceRows.map(({ allocation, lineId }) => ({ manifestId: manifest.id, allocationId: allocation.id, pickListItemId: lineId, sourcePalletId: allocation.sourcePalletId, itemId: allocation.itemId, lotId: allocation.lotId, sourceLocationId: allocation.locationId, cartonCount: allocation.pickedQty / allocation.spqSnapshot, quantity: allocation.pickedQty })));
        await db.insert(palletEvents).values({ palletId: pallet.id, eventType: "outbound_manifest_created", actorUserId: permission.context.userId, eventData: { action: "outbound_manifest_created", pickListId, manifestId: manifest.id, sourcePalletId: sourceRows[0].allocation.sourcePalletId, allocationCount: sourceRows.length, cartons: totalCartons } });
      }
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: firstPalletId };
    });
    return txResult.kind === "unauthenticated" ? failure("forbidden", "Your session has expired.", "Sign in and retry.") : txResult.value;
  } catch (error) {
    console.error("Outbound pallet creation failed", error);
    return failure("manifest_not_created", "The outbound pallet manifest was not created.", "Reload the page and retry the same request.");
  }
}

export async function verifyOutboundPallet(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  scannedPalletId: string,
  deps: RlsTransactionDeps = defaultDeps,
): Promise<Result> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return failure("forbidden", "You cannot verify outbound pallets.", "Ask a supervisor for dispatch access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return failure("network_restricted", "Pallet verification needs the warehouse network.", "Reconnect and scan the Pallet ID again.");
  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ manifest: dispatchPalletManifests, pallet: pallets, pausedAt: pickLists.pausedAt }).from(dispatchPalletManifests)
        .innerJoin(pickLists, eq(pickLists.id, dispatchPalletManifests.pickListId))
        .innerJoin(pallets, eq(pallets.id, dispatchPalletManifests.palletId))
        .where(and(eq(dispatchPalletManifests.pickListId, pickListId), sql`lower(btrim(${pallets.palletId})) = lower(btrim(${scannedPalletId}))`)).limit(1).for("update");
      if (!rows[0]) return failure("unknown_pallet", "This Pallet ID is not on the active dispatch manifest.", "Scan a Pallet ID assigned to this pick list.");
      if (rows[0].pausedAt) return failure("pick_list_paused", "This pick list is paused. The outbound Pallet ID was not verified.", "Resume the pick list before dispatch verification.");
      if (rows[0].manifest.status === "verified") return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(rows[0].pallet.palletId) };
      if (rows[0].manifest.status !== "staged") return failure("invalid_transition", "This outbound Pallet ID is not awaiting verification.", "Refresh the dispatch manifest and review its status.");
      const contents = await db.select({ allocation: pickListPalletAllocations, row: dispatchPalletContents }).from(dispatchPalletContents).innerJoin(pickListPalletAllocations, eq(pickListPalletAllocations.id, dispatchPalletContents.allocationId)).where(eq(dispatchPalletContents.manifestId, rows[0].manifest.id));
      if (!contents.length || contents.some((x: { allocation: typeof pickListPalletAllocations.$inferSelect; row: typeof dispatchPalletContents.$inferSelect }) => x.allocation.status !== "picked" || x.row.quantity !== x.allocation.pickedQty || x.row.cartonCount * x.allocation.spqSnapshot !== x.row.quantity)) return failure("manifest_mismatch", "The outbound manifest does not reconcile to the picked source allocations.", "Stop dispatch and ask a supervisor to reconcile the pallet contents.");
      await db.update(dispatchPalletManifests).set({ status: "verified" }).where(eq(dispatchPalletManifests.id, rows[0].manifest.id));
      await db.insert(palletEvents).values({ palletId: rows[0].pallet.id, eventType: "outbound_manifest_verified", actorUserId: permission.context.userId, eventData: { action: "outbound_manifest_verified", pickListId, manifestId: rows[0].manifest.id } });
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(rows[0].pallet.palletId) };
    });
    return txResult.kind === "unauthenticated" ? failure("forbidden", "Your session has expired.", "Sign in and retry.") : txResult.value;
  } catch (error) {
    console.error("Outbound pallet verification failed", error);
    return failure("verification_failed", "The outbound Pallet ID was not verified.", "Refresh the manifest and retry the same scan.");
  }
}

export async function createOutboundPalletRequestId() { return randomUUID(); }
