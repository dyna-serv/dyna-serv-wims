"use server";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction, type RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { pickListRevisionSnapshots } from "@/lib/db/schema/pick_list_revisions";
import { inventoryCommitments, inventoryCommitmentLines } from "@/lib/db/schema/commitments";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { lots } from "@/lib/db/schema/lots";
import { items, itemOrganizationLinks } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { palletLocationAllocations } from "@/lib/db/schema/pallet_allocations";
import { palletPickAllocations, outboundPalletManifests, pickListLifecycleEvents } from "@/lib/db/schema/pallet-pick-canonical";
import { allocate } from "@/lib/withdrawal/allocation";
import { positiveInteger } from "@/lib/inventory/quantities";
import { evaluateExpiry } from "@/lib/inventory/expiry-policy";
import { freezeTradingPriceInTransaction } from "@/lib/billing/trading-price-freeze";
import { defaultWithdrawalPackPolicy } from "@/lib/withdrawal/spq-policy";
import { latestPickListReview } from "@/lib/approval/pick-list-review-state";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any; execute: (...args: any[]) => any };
type Row = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */
type RevisionInput = { clientRequestId: string; reason: string };
type DemandLine = { itemId: string; qty: number; customerItemCode: string };
type Result = { ok: true } | { ok: false; errors: string[] };

class RevisionConflict extends Error {}
function stockOwner(partyId: string) { return sql`COALESCE(${lots.ownerPartyId}, ${itemOrganizationLinks.partyId}, ${items.defaultSupplierPartyId}) = ${partyId}`; }

/** Replace allocated demand and source-pallet reservations as one FIFO/FEFO transaction. */
export async function reviseAllocatedPickList(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  updates: DemandLine[],
  revision: RevisionInput,
  deps: RlsTransactionDeps = defaultDeps,
): Promise<Result> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return { ok: false, errors: ["forbidden"] };
  const reason = revision.reason.trim();
  if (!pickListId || !reason || reason.length > 1000 || !/^[0-9a-f-]{36}$/i.test(revision.clientRequestId)
  || !updates.length || updates.some((line) => !/^[0-9a-f-]{36}$/i.test(line.itemId) || !Number.isSafeInteger(line.qty) || line.qty <= 0
    || !line.customerItemCode.trim() || line.customerItemCode.length > 100)
    || new Set(updates.map((line) => line.itemId)).size !== updates.length) return { ok: false, errors: ["invalid_payload"] };

  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const requestPayload = updates.map((line) => ({ itemId: line.itemId,
        customerItemCode: line.customerItemCode.trim(), qty: line.qty }))
        .sort((left, right) => left.itemId.localeCompare(right.itemId));
      const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt, flowType: pickLists.flowType,
        partyId: pickLists.customerPartyId, deletedAt: pickLists.deletedAt, commitmentId: inventoryCommitments.id,
        commitmentStatus: inventoryCommitments.status, expiresAt: inventoryCommitments.expiresAt })
        .from(pickLists).leftJoin(inventoryCommitments, eq(inventoryCommitments.pickListId, pickLists.id))
        .where(eq(pickLists.id, pickListId)).limit(1).for("update", { of: pickLists }) as Row[];
      if (!list) return { ok: false as const, errors: ["not_found"] };
      const [prior] = await db.select({ id: pickListRevisionSnapshots.id, reason: pickListRevisionSnapshots.reason,
        afterSnapshot: pickListRevisionSnapshots.afterSnapshot }).from(pickListRevisionSnapshots)
        .where(and(eq(pickListRevisionSnapshots.pickListId, pickListId), eq(pickListRevisionSnapshots.clientRequestId, revision.clientRequestId))).limit(1) as Row[];
      if (prior) {
        const saved = (prior.afterSnapshot as Row | undefined)?.requestPayload;
        const savedPayload = Array.isArray(saved) ? saved : [];
        if (String(prior.reason) === reason && JSON.stringify(savedPayload) === JSON.stringify(requestPayload)) {
          return { ok: true as const };
        }
        return { ok: false as const, errors: ["idempotency_key_reused"] };
      }
      if (list.deletedAt || list.status !== "allocated") return { ok: false as const, errors: ["invalid_status"] };
      const initialReview = await latestPickListReview(db, pickListId, "pick_list_initial_review");
      if (initialReview?.status === "pending" && initialReview.expiryAt > new Date()) {
        return { ok: false as const, errors: ["approval_pending"] };
      }
      if (list.pausedAt) return { ok: false as const, errors: ["pick_list_paused"] };
      if (!list.commitmentId || list.commitmentStatus !== "active" || !list.expiresAt || new Date(list.expiresAt).getTime() <= Date.now()) {
        return { ok: false as const, errors: ["commitment_not_active"] };
      }
      const manifests = await db.select({ id: outboundPalletManifests.id }).from(outboundPalletManifests)
        .where(eq(outboundPalletManifests.pickListId, pickListId)).limit(1) as Row[];
      if (manifests.length) return { ok: false as const, errors: ["physical_evidence_exists"] };

      const oldLines = await db.select({ id: pickListItems.id, itemId: pickListItems.itemId, itemCode: pickListItems.itemCode,
        customerItemCode: pickListItems.customerItemCode, itemDescription: pickListItems.itemDescription, lotId: pickListItems.lotId,
        lotNumber: pickListItems.lotNumber, locationId: pickListItems.locationId, locationLabel: pickListItems.locationLabel,
        qty: pickListItems.qty, spq: pickListItems.spq, boxes: pickListItems.numberOfBoxes, unitPrice: pickListItems.unitPrice,
      }).from(pickListItems).where(and(eq(pickListItems.pickListId, pickListId), isNull(pickListItems.supersededAt)))
        .for("update") as Row[];
      if (!oldLines.length) return { ok: false as const, errors: ["no_pick_lines"] };
      const oldIds = oldLines.map((line) => String(line.id));
      const oldAllocations = await db.select({ id: palletPickAllocations.id, pickListItemId: palletPickAllocations.pickListItemId,
        contentId: palletPickAllocations.palletContentId, locationId: palletPickAllocations.sourceLocationId,
        palletId: palletPickAllocations.sourcePalletId, palletCode: palletPickAllocations.sourcePalletIdSnapshot,
        cartons: palletPickAllocations.cartonsReserved, quantity: palletPickAllocations.quantityReserved,
        status: palletPickAllocations.status, spq: palletPickAllocations.spqSnapshot,
      }).from(palletPickAllocations).where(inArray(palletPickAllocations.pickListItemId, oldIds))
        .for("update", { of: palletPickAllocations }) as Row[];
      if (oldAllocations.some((row) => row.status !== "reserved")) return { ok: false as const, errors: ["physical_pick_requires_reconciliation"] };
      const oldCommitments = await db.select({ id: inventoryCommitmentLines.id, pickListItemId: inventoryCommitmentLines.pickListItemId,
        balanceId: inventoryCommitmentLines.lotLocationBalanceId, qty: inventoryCommitmentLines.qtyCommitted,
        status: inventoryCommitmentLines.status,
      }).from(inventoryCommitmentLines).where(and(eq(inventoryCommitmentLines.commitmentId, String(list.commitmentId)),
        eq(inventoryCommitmentLines.status, "active"))).for("update", { of: inventoryCommitmentLines }) as Row[];
      if (oldCommitments.length !== oldLines.length || oldCommitments.some((row) => !oldIds.includes(String(row.pickListItemId)))) {
        return { ok: false as const, errors: ["commitment_mismatch"] };
      }
      const oldCommitByLine = new Map(oldCommitments.map((row) => [String(row.pickListItemId), row]));
      if (oldLines.some((line) => Number(oldCommitByLine.get(String(line.id))?.qty) !== Number(line.qty))) {
        return { ok: false as const, errors: ["commitment_mismatch"] };
      }
      const beforeSnapshot = { lines: oldLines.map((line) => ({ ...line,
        sourceAllocations: oldAllocations.filter((a) => String(a.pickListItemId) === String(line.id)) })) };

      const itemIds = updates.map((line) => line.itemId);
      const itemRows = await db.select({ id: items.id, code: items.code, customerItemCode: items.customerItemCode,
        description: items.description, name: items.name, spq: items.spq, isActive: items.isActive,
        sellingPrice: items.sellingPrice, isPerishable: items.isPerishable, expiryPolicy: items.expiryPolicy,
        expiryPolicyVersion: items.expiryPolicyVersion,
      }).from(items).where(inArray(items.id, itemIds)) as Row[];
      if (itemRows.length !== itemIds.length || itemRows.some((item) => !item.isActive)) return { ok: false as const, errors: ["item_not_available"] };
      const itemById = new Map(itemRows.map((item) => [String(item.id), item]));
      const customerCodeByItem = new Map<string, string>();
      for (const demand of updates) {
        const existingCodes = [...new Set(oldLines.filter((line) => String(line.itemId) === demand.itemId)
          .map((line) => String(line.customerItemCode ?? "").trim()).filter(Boolean))];
        const itemCode = String(itemById.get(demand.itemId)?.customerItemCode ?? "").trim();
        const trustedCode = existingCodes.length === 1 ? existingCodes[0] : itemCode;
        if (existingCodes.length > 1 || !trustedCode || demand.customerItemCode.trim() !== trustedCode) {
          return { ok: false as const, errors: ["customer_part_number_invalid"] };
        }
        customerCodeByItem.set(demand.itemId, trustedCode);
      }
      if (new Set([...customerCodeByItem.values()].map((code) => code.toLowerCase())).size !== customerCodeByItem.size) {
        return { ok: false as const, errors: ["customer_part_number_duplicate"] };
      }

      const ownByBalance = new Map<string, number>();
      const oldQtyByBalance = new Map<string, number>();
      for (const row of oldCommitments) {
        const key = String(row.balanceId);
        const qty = Number(row.qty);
        ownByBalance.set(key, (ownByBalance.get(key) ?? 0) + qty);
        oldQtyByBalance.set(key, (oldQtyByBalance.get(key) ?? 0) + qty);
      }
      const planned: Row[] = [];
      const newQtyByBalance = new Map<string, number>();
      for (const demand of updates) {
        const item = itemById.get(demand.itemId)!;
        const spq = positiveInteger(item.spq);
        if (demand.qty % spq !== 0) return { ok: false as const, errors: ["quantity_must_match_spq"] };
        const stockRows = await db.select({ balanceId: lotLocationBalances.id, qtyRemaining: lotLocationBalances.qtyRemaining,
          qtyCommitted: lotLocationBalances.qtyCommitted, itemId: items.id, itemCode: items.code,
          itemDescription: items.description, customerItemCode: items.customerItemCode, sellingPrice: items.sellingPrice,
          isPerishable: items.isPerishable, expiryPolicy: items.expiryPolicy, expiryPolicyVersion: items.expiryPolicyVersion,
          spq: items.spq, lotId: lots.id, lotNumber: lots.lotNumber, lotStatus: lots.status, receivedAt: lots.createdAt,
          expiryDate: lots.expiryDate, locationId: locations.id, locationLabel: locations.label,
        }).from(lotLocationBalances).innerJoin(lots, eq(lots.id, lotLocationBalances.lotId))
          .innerJoin(items, eq(items.id, lots.itemId)).leftJoin(itemOrganizationLinks, eq(itemOrganizationLinks.itemId, items.id))
          .innerJoin(locations, eq(locations.id, lotLocationBalances.locationId))
          .where(and(eq(lots.itemId, demand.itemId), eq(lots.status, "available"), eq(lots.flowType, list.flowType),
            eq(locations.isActive, true), eq(locations.locationType, "storage"), stockOwner(String(list.partyId)),
            sql`${lotLocationBalances.qtyRemaining} > 0`))
          .orderBy(asc(lots.expiryDate), asc(lots.createdAt), asc(lotLocationBalances.id))
          .for("update", { of: lotLocationBalances }) as Row[];
        const allocation = allocate(stockRows.map((row) => ({ lotId: row.lotId, lotNumber: row.lotNumber,
          locationId: row.locationId, locationLabel: row.locationLabel, lotStatus: row.lotStatus,
          expiryPolicy: row.expiryPolicy, qtyRemaining: Number(row.qtyRemaining),
          qtyCommitted: Math.max(0, Number(row.qtyCommitted) - (ownByBalance.get(String(row.balanceId)) ?? 0)),
          receivedAt: row.receivedAt, expiryDate: row.expiryDate ? new Date(`${row.expiryDate}T00:00:00.000Z`) : null,
        })), demand.qty, item.isPerishable, spq);
        if (!allocation.ok) return { ok: false as const, errors: ["unable_to_reserve_stock"] };
        for (const source of allocation.lines) {
          const row = stockRows.find((candidate) => candidate.lotId === source.lotId && candidate.locationId === source.locationId);
          if (!row) throw new Error("planned balance disappeared");
          const expiry = evaluateExpiry({ expiryDate: row.expiryDate ?? null, expiryPolicy: row.expiryPolicy, lotStatus: row.lotStatus, isPerishable: row.isPerishable });
          if (!expiry.eligible) return { ok: false as const, errors: [expiry.error ?? "material_expiry_blocked"] };
          if (expiry.requiresAcknowledgement) return { ok: false as const, errors: ["expiry_acknowledgement_required"] };
          const plannedRow = { ...row, customerItemCode: customerCodeByItem.get(demand.itemId),
            qty: source.qtyAllocated, cartons: source.qtyAllocated / spq, spq, balanceId: row.balanceId, itemId: demand.itemId };
          planned.push(plannedRow);
          newQtyByBalance.set(String(row.balanceId), (newQtyByBalance.get(String(row.balanceId)) ?? 0) + source.qtyAllocated);
        }
      }

      const oldSourceHold = new Map<string, number>();
      for (const allocation of oldAllocations) {
        const key = `${allocation.contentId}:${allocation.locationId}`;
        oldSourceHold.set(key, (oldSourceHold.get(key) ?? 0) + Number(allocation.quantity));
      }
      const sourceSplits: Array<{ plan: Row; source: Row; cartons: number }> = [];
      const remainingSourceCartons = new Map<string, number>();
      for (const plan of planned) {
        const sourceRows = await db.select({ palletId: pallets.id, palletCode: pallets.palletId, contentId: palletContents.id,
          contentQuantity: palletContents.quantity,
          remainingQuantity: sql<number>`GREATEST(0, ${palletLocationAllocations.quantity}
            - COALESCE((SELECT SUM(m.quantity_removed) FROM public.pallet_allocation_movements m WHERE m.pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.location_id = ${palletLocationAllocations.locationId}), 0)
            - COALESCE((SELECT SUM(m.quantity) FROM public.inbound_pallet_disposition_movements m WHERE m.source_pallet_content_id = ${palletLocationAllocations.palletContentId} AND m.source_location_id = ${palletLocationAllocations.locationId}), 0)
            + COALESCE((SELECT SUM(c.quantity_delta) FROM public.pallet_count_adjustments c WHERE c.pallet_location_allocation_id = ${palletLocationAllocations.id}), 0))`,
          cartonCount: palletLocationAllocations.cartonCount, spq: palletLocationAllocations.spqSnapshot,
          locationId: palletLocationAllocations.locationId, locationLabel: locations.label,
        }).from(palletLocationAllocations).innerJoin(pallets, eq(pallets.id, palletLocationAllocations.palletUuid))
          .innerJoin(palletContents, eq(palletContents.id, palletLocationAllocations.palletContentId))
          .innerJoin(locations, eq(locations.id, palletLocationAllocations.locationId))
          .where(and(eq(pallets.status, "active"), eq(pallets.handlingUnitType, "pallet"),
            eq(palletContents.itemId, plan.itemId), eq(palletContents.lotId, plan.lotId),
            eq(palletLocationAllocations.locationId, plan.locationId), eq(palletLocationAllocations.spqSnapshot, plan.spq),
            eq(locations.isActive, true), eq(locations.locationType, "storage")))
          .orderBy(asc(pallets.createdAt), asc(pallets.palletId)).for("update", { of: palletContents, noWait: true }) as Row[];
        let cartonsLeft = Number(plan.cartons);
        for (const source of sourceRows) {
          if (cartonsLeft <= 0) break;
          const key = `${source.contentId}:${source.locationId}`;
          if (!remainingSourceCartons.has(key)) {
            const [held] = await db.select({ qty: sql<number>`COALESCE(SUM(${palletPickAllocations.quantityReserved}),0)` })
              .from(palletPickAllocations).where(and(eq(palletPickAllocations.palletContentId, String(source.contentId)),
                eq(palletPickAllocations.sourceLocationId, String(source.locationId)), inArray(palletPickAllocations.status, ["reserved", "picked", "short"]))) as Row[];
            const own = oldSourceHold.get(key) ?? 0;
            const available = Math.max(0, Math.min(Number(source.contentQuantity), Number(source.remainingQuantity)) - Math.max(0, Number(held?.qty ?? 0) - own));
            remainingSourceCartons.set(key, Math.floor(available / Number(plan.spq)));
          }
          const take = Math.min(cartonsLeft, remainingSourceCartons.get(key) ?? 0);
          if (take > 0) {
            sourceSplits.push({ plan, source, cartons: take });
            remainingSourceCartons.set(key, (remainingSourceCartons.get(key) ?? 0) - take);
            cartonsLeft -= take;
          }
        }
        if (cartonsLeft > 0) return { ok: false as const, errors: ["pallet_traceability_incomplete"] };
      }

      // Lock and validate the complete balance delta set before writes.
      const balanceIds = [...new Set([...oldQtyByBalance.keys(), ...newQtyByBalance.keys()])].sort();
      const balances = await db.select({ id: lotLocationBalances.id, remaining: lotLocationBalances.qtyRemaining,
        committed: lotLocationBalances.qtyCommitted, version: lotLocationBalances.version }).from(lotLocationBalances)
        .where(inArray(lotLocationBalances.id, balanceIds)).orderBy(asc(lotLocationBalances.id)).for("update") as Row[];
      if (balances.length !== balanceIds.length) return { ok: false as const, errors: ["commitment_mismatch"] };
      for (const balance of balances) {
        const oldQty = oldQtyByBalance.get(String(balance.id)) ?? 0;
        const newQty = newQtyByBalance.get(String(balance.id)) ?? 0;
        if (Number(balance.committed) < oldQty || Number(balance.remaining) - Number(balance.committed) + oldQty < newQty) {
          return { ok: false as const, errors: ["insufficient_stock"] };
        }
      }

      const revisionRows = await db.execute(sql`SELECT COALESCE(MAX(revision_number),0)::integer + 1 AS revision_number
        FROM public.pick_list_revision_snapshots WHERE pick_list_id = ${pickListId}::uuid`) as Array<{ revision_number?: number }>;
      const revisionNumber = Number(revisionRows[0]?.revision_number ?? 1);
      for (const balance of balances) {
        const oldQty = oldQtyByBalance.get(String(balance.id)) ?? 0;
        const newQty = newQtyByBalance.get(String(balance.id)) ?? 0;
        const changed = await db.update(lotLocationBalances).set({ qtyCommitted: Number(balance.committed) - oldQty + newQty,
          version: Number(balance.version) + 1, updatedAt: new Date() }).where(and(eq(lotLocationBalances.id, String(balance.id)),
          eq(lotLocationBalances.version, Number(balance.version)))).returning({ id: lotLocationBalances.id });
        if (!changed.length) throw new RevisionConflict("balance changed");
      }
      if (oldAllocations.length) await db.update(palletPickAllocations).set({ status: "voided", updatedAt: new Date() })
        .where(and(inArray(palletPickAllocations.id, oldAllocations.map((row) => String(row.id))), eq(palletPickAllocations.status, "reserved")));
      await db.update(inventoryCommitmentLines).set({ status: "released", updatedAt: new Date() })
        .where(and(eq(inventoryCommitmentLines.commitmentId, String(list.commitmentId)), eq(inventoryCommitmentLines.status, "active")));

      const newLineRows: Array<{ id: string; plan: Row }> = [];
      for (const plan of planned) {
        const [inserted] = await db.insert(pickListItems).values({ pickListId, itemId: plan.itemId,
          itemCode: plan.itemCode, customerItemCode: plan.customerItemCode, itemDescription: plan.itemDescription ?? plan.name,
          lotId: plan.lotId, lotNumber: plan.lotNumber, locationId: plan.locationId, locationLabel: plan.locationLabel,
          qty: plan.qty, spq: plan.spq, numberOfBoxes: plan.cartons,
          looseUnitQuantity: 0, packPolicySnapshot: defaultWithdrawalPackPolicy(String(list.flowType) as "vmi" | "trading" | "supplies"),
          ...(list.flowType === "vmi" ? { unitPrice: plan.sellingPrice ?? null } : {}) }).returning({ id: pickListItems.id }) as Row[];
        const lineId = String(inserted.id);
        if (list.flowType === "trading") {
          const price = await freezeTradingPriceInTransaction(db as never, { partyId: String(list.partyId), itemId: String(plan.itemId),
            pickListItemId: lineId, qty: String(plan.qty), createdByUserId: permission.context.userId });
          if (!price.ok) throw new Error(price.error);
          await db.update(pickListItems).set({ unitPrice: price.sellPrice }).where(eq(pickListItems.id, lineId));
        }
        await db.insert(inventoryCommitmentLines).values({ commitmentId: String(list.commitmentId), pickListItemId: lineId,
          lotLocationBalanceId: String(plan.balanceId), qtyCommitted: Number(plan.qty), qtyExecuted: 0, status: "active" });
        newLineRows.push({ id: lineId, plan });
      }
      const splitRows: Array<Row & { pickListItemId: string }> = [];
      for (const split of sourceSplits) {
        const line = newLineRows.find((entry) => entry.plan === split.plan);
        if (!line) throw new Error("source allocation line disappeared");
        const [inserted] = await db.insert(palletPickAllocations).values({ pickListItemId: line.id,
          sourcePalletId: String(split.source.palletId), palletContentId: String(split.source.contentId),
          sourceLocationId: String(split.source.locationId), itemId: String(split.plan.itemId), lotId: String(split.plan.lotId),
          itemCodeSnapshot: String(split.plan.itemCode), lotNumberSnapshot: String(split.plan.lotNumber),
          sourcePalletIdSnapshot: String(split.source.palletCode), locationLabelSnapshot: String(split.source.locationLabel),
          spqSnapshot: Number(split.plan.spq), cartonsReserved: split.cartons, quantityReserved: split.cartons * Number(split.plan.spq),
          allocationGeneration: revisionNumber + 1, reservedByUserId: permission.context.userId }).returning({ id: palletPickAllocations.id }) as Row[];
        splitRows.push({ id: String(inserted.id), pickListItemId: line.id, palletId: split.source.palletCode,
          contentId: split.source.contentId, locationId: split.source.locationId, cartons: split.cartons,
          quantity: split.cartons * Number(split.plan.spq) });
      }
      const afterSnapshot = { requestPayload, lines: newLineRows.map(({ id, plan }) => ({ lineId: id, itemId: plan.itemId,
        itemCode: plan.itemCode, customerItemCode: plan.customerItemCode, lotId: plan.lotId, lotNumber: plan.lotNumber,
        locationId: plan.locationId, locationLabel: plan.locationLabel, qty: plan.qty, spq: plan.spq, cartons: plan.cartons,
        sourceAllocations: splitRows.filter((row) => row.pickListItemId === id) })) };
      const [snapshot] = await db.insert(pickListRevisionSnapshots).values({ pickListId, revisionNumber,
        clientRequestId: revision.clientRequestId, reason, beforeSnapshot, afterSnapshot, actorUserId: permission.context.userId })
        .returning({ id: pickListRevisionSnapshots.id }) as Row[];
      await db.update(pickListItems).set({ supersededAt: new Date(), supersededByRevisionId: String(snapshot.id) })
        .where(and(inArray(pickListItems.id, oldIds), isNull(pickListItems.supersededAt)));
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: "draft_revised", phase: "allocated_pre_pick_revision",
        reason, progress: { revisionNumber, clientRequestId: revision.clientRequestId, before: beforeSnapshot, after: afterSnapshot },
        actorUserId: permission.context.userId });
      return { ok: true as const };
    });
    if (txResult.kind === "unauthenticated") return { ok: false, errors: ["forbidden"] };
    return txResult.value;
  } catch (error) {
    console.error("Allocated pick-list revision failed", error);
    return { ok: false, errors: [error instanceof RevisionConflict ? "concurrent_modification" : "unable_to_revise_pick_list"] };
  }
}
