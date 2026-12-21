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
import { palletPickAllocations, outboundPalletManifests, outboundPalletManifestLines, outboundPalletManifestSources, outboundPalletObservations, outboundPalletObservationEvents } from "@/lib/db/schema/pallet-pick-canonical";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents, palletEvents } from "@/lib/db/schema/mixed_pallet_receiving";
import { locations } from "@/lib/db/schema/locations";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any; execute: (...args: any[]) => any };
export type CanonicalPalletResult = { ok: true; pickedCartons: number; remainingDemand: number; palletId?: string; observationState?: "matched" | "mismatch" } | { ok: false; code: string; message: string; nextAction: string };

function fail(code: string, message: string, nextAction: string): CanonicalPalletResult { return { ok: false, code, message, nextAction }; }

export async function recordCanonicalPalletPick(
  resolver: RequestAuthorizationResolver,
  input: { pickListId: string; allocationId: string; operationRequestId: string; actualCartons: number; outcome: "picked" | "short" | "damaged"; reason?: string },
  deps: RlsTransactionDeps = defaultDeps,
): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot record picks for this list.", "Ask a supervisor for access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Pallet picking is restricted to the warehouse network.", "Reconnect to approved warehouse Wi-Fi and retry.");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.operationRequestId ?? "")) return fail("request_id_required", "A unique pick request ID is required.", "Refresh the pick panel and retry the same submitted request.");
  if (!Number.isInteger(input.actualCartons) || input.actualCartons < 0) return fail("invalid_observation", "A whole-carton quantity is required.", "Enter the quantity physically confirmed at this source pallet.");
  if ((input.outcome !== "picked" || input.actualCartons === 0) && !input.reason?.trim()) return fail("reason_required", "A reason is required for a short or damaged observation.", "Select the observed exception reason and keep this allocation blocked.");

  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ allocation: palletPickAllocations, listStatus: pickLists.status, pausedAt: pickLists.pausedAt,
        pallet: pallets, content: palletContents, locationActive: locations.isActive })
        .from(palletPickAllocations)
        .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .innerJoin(pickLists, eq(pickLists.id, pickListItems.pickListId))
        .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
        .innerJoin(locations, eq(locations.id, palletPickAllocations.sourceLocationId))
        .innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
        .where(and(eq(palletPickAllocations.id, input.allocationId), eq(pickListItems.pickListId, input.pickListId)))
        .limit(1).for("update");
      const row = rows[0];
      if (!row) return fail("allocation_not_found", "This source pallet is not assigned to the pick list.", "Refresh the pick list or ask a supervisor to review the source allocation.");
      const a = row.allocation;
      const prior = await db.select({ eventData: palletEvents.eventData }).from(palletEvents)
        .where(and(eq(palletEvents.palletId, row.pallet.id), sql`${palletEvents.eventData}->>'allocationId' = ${a.id}`, sql`${palletEvents.eventData}->>'operationRequestId' = ${input.operationRequestId}`)).limit(1);
      const priorResult = prior[0]?.eventData?.result as CanonicalPalletResult | undefined;
      if (priorResult) return priorResult;
      if (row.pausedAt) return fail("pick_list_paused", "This pick list is paused. No pick quantity was recorded.", "Resume the pick list before continuing.");
      if (row.listStatus !== "picked" || a.status !== "reserved") return fail("invalid_transition", "This source allocation is no longer awaiting a pick.", "Refresh to load the current allocation and exception status.");
      if (row.pallet.status !== "active" || row.pallet.locationId !== a.sourceLocationId || row.locationActive !== true) return fail("source_unavailable", "The reserved pallet is no longer active at its listed position.", "Stop picking this allocation and ask a supervisor to review the source.");
      const remainingAllocation = Number(a.cartonsReserved) - Number(a.cartonsPicked);
      if (input.actualCartons > remainingAllocation) return fail("quantity_exceeds_allocation", "The counted quantity exceeds the remaining reservation.", "Enter no more than the remaining assigned cartons.");
      if (input.outcome !== "picked" || input.actualCartons === 0) {
        await db.update(palletPickAllocations).set({ status: "short", pickCondition: input.outcome === "damaged" ? "damaged" : "missing", updatedAt: new Date() }).where(eq(palletPickAllocations.id, a.id));
        const result = fail("pick_exception_recorded", "The observed quantity or condition differs from the reservation. Inventory was not released and dispatch is blocked.", "Keep the source pallet on hold and ask a supervisor to review the recount and eligible alternate.");
        await db.insert(palletEvents).values({ palletId: row.pallet.id, eventType: "picked", actorUserId: permission.context.userId, eventData: { action: "pick_exception", operationRequestId: input.operationRequestId, result, pickListId: input.pickListId, allocationId: a.id, actualCartons: input.actualCartons, allocatedCartons: a.cartonsReserved, alreadyPickedCartons: a.cartonsPicked, outcome: input.outcome, reason: input.reason?.trim() ?? null } });
        return result;
      }

      const pickedCartons = Number(a.cartonsPicked) + input.actualCartons;
      const pickedQty = Number(a.quantityPicked) + input.actualCartons * Number(a.spqSnapshot);
      const complete = pickedCartons === Number(a.cartonsReserved);
      const remainingContent = Math.max(0, Number(row.content.remainingCartonCount ?? row.content.cartonCount) - input.actualCartons);
      await db.execute(sql`SELECT set_config('app.pallet_pick_commit', 'on', true)`);
      await db.update(palletContents).set({ remainingCartonCount: remainingContent, remainingQuantity: sql`COALESCE(${palletContents.remainingQuantity}, ${palletContents.quantity}) - ${input.actualCartons * Number(a.spqSnapshot)}`, updatedAt: new Date() }).where(eq(palletContents.id, a.palletContentId));
      const remainingRows = await db.select({ cartons: sql<number>`COALESCE(sum(${palletContents.remainingCartonCount}), 0)::integer` }).from(palletContents).where(eq(palletContents.palletId, row.pallet.id));
      const remainingPalletCartons = Number(remainingRows[0]?.cartons ?? 0);
      await db.update(pallets).set(remainingPalletCartons > 0 ? { cartonCount: remainingPalletCartons, updatedAt: new Date() } : { status: "consumed", updatedAt: new Date() }).where(eq(pallets.id, row.pallet.id));
      await db.update(palletPickAllocations).set({ cartonsPicked: pickedCartons, quantityPicked: pickedQty, status: complete ? "picked" : "reserved", pickedByUserId: permission.context.userId, pickedAt: complete ? new Date() : null, updatedAt: new Date() }).where(eq(palletPickAllocations.id, a.id));
      const lineRows = await db.select({ qty: palletPickAllocations.quantityPicked }).from(palletPickAllocations).where(eq(palletPickAllocations.pickListItemId, a.pickListItemId));
      const pickedLineQty = lineRows.reduce((sum: number, item: { qty: number }) => sum + Number(item.qty), 0);
      const [line] = await db.select({ qty: pickListItems.qty, spq: pickListItems.spq }).from(pickListItems).where(eq(pickListItems.id, a.pickListItemId)).limit(1);
      const result = { ok: true as const, pickedCartons: input.actualCartons, remainingDemand: Math.ceil(Math.max(0, Number(line?.qty ?? 0) - pickedLineQty) / Math.max(1, Number(line?.spq ?? a.spqSnapshot))) };
      await db.insert(palletEvents).values({ palletId: row.pallet.id, eventType: "picked", actorUserId: permission.context.userId, eventData: { action: "pick_quantity_removed", operationRequestId: input.operationRequestId, result, pickListId: input.pickListId, allocationId: a.id, quantity: input.actualCartons * Number(a.spqSnapshot), cumulativeQuantity: pickedQty, cartons: input.actualCartons, sourceLocationId: a.sourceLocationId } });
      return result;
    });
    return txResult.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and reload the pick list.") : txResult.value;
  } catch (error) {
    console.error("Canonical pallet pick failed", error);
    return fail("pick_not_recorded", "The pallet quantity was not recorded.", "Refresh the pick list and retry the same source allocation.");
  }
}

export async function stageCanonicalOutboundPallets(resolver: RequestAuthorizationResolver, pickListId: string, requestId: string, deps: RlsTransactionDeps = defaultDeps): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot build the outbound manifest.", "Ask a supervisor for access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Outbound pallet creation needs the warehouse network.", "Reconnect and retry using the same request.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update");
      if (list?.pausedAt) return fail("pick_list_paused", "This pick list is paused. Outbound pallets were not created.", "Resume the pick list before continuing.");
      if (list?.status !== "picked") return fail("invalid_transition", "Picking must be complete before outbound pallet packing.", "Finish or resolve every source allocation first.");
      const existing = await db.select({ palletId: pallets.palletId }).from(outboundPalletManifests).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId)).where(and(eq(outboundPalletManifests.pickListId, pickListId), inArray(outboundPalletManifests.status, ["draft", "frozen", "verified", "dispatched"]))).limit(1);
      if (existing[0]) return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(existing[0].palletId) };
      const allocations = await db.select({ allocation: palletPickAllocations, lineId: pickListItems.id, lineQty: pickListItems.qty }).from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId)).where(eq(pickListItems.pickListId, pickListId)).for("update");
      if (!allocations.length || allocations.some((row: { allocation: typeof palletPickAllocations.$inferSelect }) => row.allocation.status !== "picked" || row.allocation.quantityPicked !== row.allocation.quantityReserved)) return fail("pick_incomplete", "A short, damaged, or unpicked source allocation remains.", "Resolve every exception before creating an outbound manifest.");
      const lineTotals = new Map<string, number>();
      for (const row of allocations as Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string; lineQty: number }>) lineTotals.set(row.lineId, (lineTotals.get(row.lineId) ?? 0) + row.allocation.quantityPicked);
      if (allocations.some((row: { lineId: string; lineQty: number }) => lineTotals.get(row.lineId) !== row.lineQty)) return fail("demand_mismatch", "Picked quantities do not reconcile to committed demand.", "Ask a supervisor to review the remaining demand before packing.");
      const bySource = new Map<string, Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string }>>();
      for (const row of allocations as Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string }>) bySource.set(row.allocation.sourcePalletId, [...(bySource.get(row.allocation.sourcePalletId) ?? []), row]);
      let firstPalletId = "";
      let idx = 0;
      for (const sourceRows of bySource.values()) {
        const issued = await db.execute(sql`SELECT public.issue_pallet_id() AS id`);
        const palletId = String((issued as Array<{ id: string }>)[0]?.id ?? "");
        if (!palletId) throw new Error("pallet_id_unavailable");
        firstPalletId ||= palletId;
        const totalCartons = sourceRows.reduce((sum, row) => sum + row.allocation.cartonsPicked, 0);
        const [pallet] = await db.insert(pallets).values({ palletId, itemId: null, lotNumber: null, lotId: null, wrrItemId: null, cartonCount: totalCartons, locationId: null, status: "active" }).returning({ id: pallets.id });
        const [manifest] = await db.insert(outboundPalletManifests).values({ clientRequestId: idx++ === 0 ? requestId : randomUUID(), pickListId, palletId: pallet.id, createdByUserId: permission.context.userId }).returning({ id: outboundPalletManifests.id });
        const byItemLot = new Map<string, Array<{ allocation: typeof palletPickAllocations.$inferSelect; lineId: string }>>();
        for (const sourceRow of sourceRows) {
          const key = `${sourceRow.allocation.itemId}:${sourceRow.allocation.lotId}`;
          byItemLot.set(key, [...(byItemLot.get(key) ?? []), sourceRow]);
        }
        for (const itemLotRows of byItemLot.values()) {
          const first = itemLotRows[0];
          const firstAllocation = first.allocation;
          if (itemLotRows.some(({ allocation }) => allocation.spqSnapshot !== firstAllocation.spqSnapshot)) throw new Error("item_lot_spq_snapshot_mismatch");
          const cartonsExpected = itemLotRows.reduce((sum, { allocation }) => sum + allocation.cartonsPicked, 0);
          const quantityExpected = itemLotRows.reduce((sum, { allocation }) => sum + allocation.quantityPicked, 0);
          const [line] = await db.insert(outboundPalletManifestLines).values({ manifestId: manifest.id, pickListItemId: first.lineId, itemId: firstAllocation.itemId, lotId: firstAllocation.lotId, itemCodeSnapshot: firstAllocation.itemCodeSnapshot, lotNumberSnapshot: firstAllocation.lotNumberSnapshot, cartonsExpected, quantityExpected, spqSnapshot: firstAllocation.spqSnapshot }).returning({ id: outboundPalletManifestLines.id });
          await db.insert(outboundPalletManifestSources).values(itemLotRows.map(({ allocation }) => ({ manifestLineId: line.id, palletPickAllocationId: allocation.id, cartons: allocation.cartonsPicked, quantity: allocation.quantityPicked })));
        }
        await db.update(outboundPalletManifests).set({ status: "frozen", frozenByUserId: permission.context.userId, frozenAt: new Date(), updatedAt: new Date() }).where(eq(outboundPalletManifests.id, manifest.id));
        await db.insert(palletEvents).values({ palletId: pallet.id, eventType: "outbound_manifest_created", actorUserId: permission.context.userId, eventData: { action: "outbound_manifest_created", pickListId, manifestId: manifest.id, sourcePalletId: sourceRows[0].allocation.sourcePalletId, allocationCount: sourceRows.length, cartons: totalCartons } });
      }
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: firstPalletId };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and retry.") : result.value;
  } catch (error) {
    console.error("Canonical outbound manifest creation failed", error);
    return fail("manifest_not_created", "The outbound manifest was not created.", "Reload the page and retry the same request.");
  }
}

export async function verifyCanonicalOutboundPallet(resolver: RequestAuthorizationResolver, pickListId: string, scannedPalletId: string, deps: RlsTransactionDeps = defaultDeps): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot verify outbound pallets.", "Ask a supervisor for dispatch access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Pallet verification needs the warehouse network.", "Reconnect and scan the Pallet ID again.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ manifest: outboundPalletManifests, pallet: pallets, pausedAt: pickLists.pausedAt }).from(outboundPalletManifests)
        .innerJoin(pickLists, eq(pickLists.id, outboundPalletManifests.pickListId)).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
        .where(and(eq(outboundPalletManifests.pickListId, pickListId), sql`lower(btrim(${pallets.palletId})) = lower(btrim(${scannedPalletId}))`)).limit(1).for("update");
      if (!rows[0]) return fail("unknown_pallet", "This Pallet ID is not on the active outbound manifest.", "Scan a Pallet ID assigned to this pick list.");
      if (rows[0].pausedAt) return fail("pick_list_paused", "This pick list is paused. The outbound Pallet ID was not verified.", "Resume the pick list before dispatch verification.");
      if (rows[0].manifest.status === "verified") return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(rows[0].pallet.palletId) };
      if (rows[0].manifest.status !== "frozen") return fail("invalid_transition", "This outbound Pallet ID is not awaiting verification.", "Refresh the manifest and review its status.");
      const lines = await db.select({ line: outboundPalletManifestLines, allocation: palletPickAllocations }).from(outboundPalletManifestLines)
        .innerJoin(outboundPalletManifestSources, eq(outboundPalletManifestSources.manifestLineId, outboundPalletManifestLines.id))
        .innerJoin(palletPickAllocations, eq(palletPickAllocations.id, outboundPalletManifestSources.palletPickAllocationId))
        .where(eq(outboundPalletManifestLines.manifestId, rows[0].manifest.id));
      const lineTotals = new Map<string, { quantity: number; cartons: number; expectedQuantity: number; expectedCartons: number }>();
      for (const x of lines as Array<{ line: typeof outboundPalletManifestLines.$inferSelect; allocation: typeof palletPickAllocations.$inferSelect }>) {
        const total = lineTotals.get(x.line.id) ?? { quantity: 0, cartons: 0, expectedQuantity: Number(x.line.quantityExpected), expectedCartons: Number(x.line.cartonsExpected) };
        total.quantity += Number(x.allocation.quantityPicked);
        total.cartons += Number(x.allocation.cartonsPicked);
        lineTotals.set(x.line.id, total);
      }
      if (!lines.length || lines.some((x: { allocation: typeof palletPickAllocations.$inferSelect }) => x.allocation.status !== "picked" || x.allocation.quantityPicked !== x.allocation.cartonsPicked * x.allocation.spqSnapshot) || [...lineTotals.values()].some((total) => total.quantity !== total.expectedQuantity || total.cartons !== total.expectedCartons)) return fail("manifest_mismatch", "The frozen manifest does not reconcile to picked source allocations.", "Stop dispatch and ask a supervisor to reconcile the pallet contents.");
      await db.update(outboundPalletManifests).set({ status: "verified", verifiedByUserId: permission.context.userId, verifiedAt: new Date(), updatedAt: new Date() }).where(eq(outboundPalletManifests.id, rows[0].manifest.id));
      await db.insert(palletEvents).values({ palletId: rows[0].pallet.id, eventType: "outbound_manifest_verified", actorUserId: permission.context.userId, eventData: { action: "outbound_manifest_verified", pickListId, manifestId: rows[0].manifest.id } });
      return { ok: true as const, pickedCartons: 0, remainingDemand: 0, palletId: String(rows[0].pallet.palletId) };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and retry.") : result.value;
  } catch (error) {
    console.error("Canonical outbound verification failed", error);
    return fail("verification_failed", "The outbound Pallet ID was not verified.", "Refresh the manifest and retry the same scan.");
  }
}

export async function attestCanonicalOutboundLine(resolver: RequestAuthorizationResolver, pickListId: string, manifestLineId: string, observedCartons: number, reason = "", deps: RlsTransactionDeps = defaultDeps): Promise<CanonicalPalletResult> {
  const permission = await requirePermission(resolver, "dispatch.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot record outbound physical counts.", "Ask a supervisor for dispatch access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Outbound counts need the warehouse network.", "Reconnect and enter the confirmed carton count again.");
  if (!Number.isInteger(observedCartons) || observedCartons < 0) return fail("invalid_observation", "Enter a whole-carton count of zero or more.", "Count the physical cartons for this item and lot.");
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ manifest: outboundPalletManifests, line: outboundPalletManifestLines, pausedAt: pickLists.pausedAt })
        .from(outboundPalletManifestLines).innerJoin(outboundPalletManifests, eq(outboundPalletManifests.id, outboundPalletManifestLines.manifestId))
        .innerJoin(pickLists, eq(pickLists.id, outboundPalletManifests.pickListId))
        .where(and(eq(outboundPalletManifestLines.id, manifestLineId), eq(outboundPalletManifests.pickListId, pickListId))).limit(1).for("update");
      if (!rows[0]) return fail("manifest_line_not_found", "This item and lot are not on the outbound manifest.", "Refresh the manifest and retry the count.");
      if (rows[0].pausedAt) return fail("pick_list_paused", "This pick list is paused. The count was not recorded.", "Resume the pick list before continuing dispatch verification.");
      if (rows[0].manifest.status !== "verified") return fail("pallet_scan_required", "Scan this outbound Pallet ID before recording its contents.", "Scan the Pallet ID label, then enter the count.");
      const line = rows[0].line;
      const itemLotLines = await db.select({ cartonsExpected: outboundPalletManifestLines.cartonsExpected, quantityExpected: outboundPalletManifestLines.quantityExpected, spqSnapshot: outboundPalletManifestLines.spqSnapshot })
        .from(outboundPalletManifestLines)
        .where(and(eq(outboundPalletManifestLines.manifestId, line.manifestId), eq(outboundPalletManifestLines.itemId, line.itemId), eq(outboundPalletManifestLines.lotId, line.lotId)));
      const expectedCartons = itemLotLines.reduce((sum: number, item: { cartonsExpected: number }) => sum + Number(item.cartonsExpected), 0);
      const expectedQuantity = itemLotLines.reduce((sum: number, item: { quantityExpected: number }) => sum + Number(item.quantityExpected), 0);
      if (!itemLotLines.length || itemLotLines.some((item: { spqSnapshot: number }) => Number(item.spqSnapshot) !== Number(line.spqSnapshot)) || expectedQuantity !== expectedCartons * Number(line.spqSnapshot)) return fail("manifest_mismatch", "The item and lot rows do not share a consistent frozen carton quantity.", "Ask a supervisor to rebuild the outbound manifest from confirmed picks.");
      const [previous] = await db.select().from(outboundPalletObservations).where(and(eq(outboundPalletObservations.manifestId, line.manifestId), eq(outboundPalletObservations.itemId, line.itemId), eq(outboundPalletObservations.lotId, line.lotId))).limit(1).for("update");
      if (previous && previous.countedByUserId === permission.context.userId && previous.cartonsObserved === observedCartons && previous.quantityObserved === observedCartons * line.spqSnapshot) return { ok: true as const, pickedCartons: observedCartons, remainingDemand: 0, observationState: (observedCartons === expectedCartons ? "matched" : "mismatch") as "matched" | "mismatch" };
      if (previous && !reason.trim()) return fail("recount_reason_required", "A reason is required to change a previously recorded count.", "Explain why the physical recount changed before saving it.");
      const quantity = observedCartons * line.spqSnapshot;
      const condition: "good" | "missing" | "extra" = observedCartons === expectedCartons ? "good" : observedCartons < expectedCartons ? "missing" : "extra";
      const snapshot = { cartonsExpected: expectedCartons, quantityExpected: expectedQuantity, cartonsObserved: observedCartons, quantityObserved: quantity, condition, countedByUserId: permission.context.userId, countedAt: new Date().toISOString() };
      let observationId: string;
      if (previous) {
        observationId = previous.id;
        await db.update(outboundPalletObservations).set({ cartonsExpected: expectedCartons, quantityExpected: expectedQuantity, cartonsObserved: observedCartons, quantityObserved: quantity, condition, countedByUserId: permission.context.userId, countedAt: new Date() }).where(eq(outboundPalletObservations.id, previous.id));
        await db.insert(outboundPalletObservationEvents).values({ observationId, eventType: "recount", previousObservation: { cartonsObserved: previous.cartonsObserved, quantityObserved: previous.quantityObserved, condition: previous.condition, countedByUserId: previous.countedByUserId, countedAt: previous.countedAt?.toISOString() }, currentObservation: snapshot, reason: reason.trim(), actorUserId: permission.context.userId });
      } else {
        const [inserted] = await db.insert(outboundPalletObservations).values({ manifestId: line.manifestId, itemId: line.itemId, lotId: line.lotId, itemCodeSnapshot: line.itemCodeSnapshot, lotNumberSnapshot: line.lotNumberSnapshot, cartonsExpected: expectedCartons, quantityExpected: expectedQuantity, cartonsObserved: observedCartons, quantityObserved: quantity, condition, countedByUserId: permission.context.userId }).returning({ id: outboundPalletObservations.id });
        observationId = inserted.id;
        await db.insert(outboundPalletObservationEvents).values({ observationId, eventType: "initial_count", previousObservation: null, currentObservation: snapshot, reason: reason.trim() || null, actorUserId: permission.context.userId });
      }
      const observationState: "matched" | "mismatch" = observedCartons === expectedCartons ? "matched" : "mismatch";
      return { ok: true as const, pickedCartons: observedCartons, remainingDemand: 0, observationState };
    });
    return result.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and retry.") : result.value;
  } catch (error) {
    console.error("Outbound item/lot attestation failed", error);
    return fail("attestation_not_recorded", "The physical count was not recorded.", "Keep the pallet in staging and retry the same item and lot count.");
  }
}

export async function createCanonicalOutboundRequestId() { return randomUUID(); }
