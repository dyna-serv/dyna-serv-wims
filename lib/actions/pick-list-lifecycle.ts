"use server";

import { and, eq } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { palletPickAllocations, pickListLifecycleEvents } from "@/lib/db/schema/pallet-pick-canonical";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { locations } from "@/lib/db/schema/locations";
import { items } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { evaluateExpiry } from "@/lib/inventory/expiry-policy";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any };
export type PickListLifecycleResult = { ok: true; paused: boolean } | { ok: false; code: string; message: string; nextAction: string };

function fail(code: string, message: string, nextAction: string): PickListLifecycleResult {
  return { ok: false, code, message, nextAction };
}

async function lifecycle(
  resolver: RequestAuthorizationResolver,
  pickListId: string,
  operation: "pause" | "resume",
  reason = "",
  deps: RlsTransactionDeps = defaultDeps,
): Promise<PickListLifecycleResult> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return fail("forbidden", "You cannot change this pick list state.", "Ask a supervisor for access.");
  if (!(await verifyFloorNetworkAccess()).allowed) return fail("network_restricted", "Pick list state changes need the warehouse network.", "Reconnect to approved warehouse Wi-Fi and retry.");
  if (operation === "pause" && !reason.trim()) return fail("reason_required", "A pause reason is required.", "Enter why this work is paused, then try again.");
  if (reason.trim().length > 1000) return fail("reason_too_long", "The pause reason is too long.", "Limit the reason to 1,000 characters and try again.");

  try {
    const txResult = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const rows = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt })
        .from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update");
      const list = rows[0];
      if (!list) return fail("not_found", "This pick list could not be found.", "Return to the pick list queue and reopen the current list.");
      if (operation === "pause" && list.pausedAt) return { ok: true as const, paused: true };
      if (operation === "resume" && !list.pausedAt) return { ok: true as const, paused: false };
      if (list.status !== "allocated" && list.status !== "picked") return fail("invalid_transition", "This pick list can no longer be paused or resumed.", "Review its current status in the outgoing queue.");

      let phase = list.status === "allocated" ? "review" : "picking_or_dispatch";
      let progress: Record<string, unknown> = { pickListStatus: list.status };
      if (list.status === "picked") {
        const allocations = await db.select({ status: palletPickAllocations.status, reservedQty: palletPickAllocations.quantityReserved, pickedQty: palletPickAllocations.quantityPicked })
          .from(palletPickAllocations)
          .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
          .where(eq(pickListItems.pickListId, pickListId));
        phase = allocations.some((row: { status: string }) => row.status !== "picked") ? "picking" : "dispatch";
        progress = {
          pickListStatus: list.status,
          allocationCount: allocations.length,
          fullyPickedAllocations: allocations.filter((row: { status: string }) => row.status === "picked").length,
          pickedQuantity: allocations.reduce((sum: number, row: { pickedQty: number }) => sum + Number(row.pickedQty), 0),
          reservedQuantity: allocations.reduce((sum: number, row: { reservedQty: number }) => sum + Number(row.reservedQty), 0),
        };
      }

      if (operation === "resume" && list.status === "picked") {
        const active = await db.select({ allocationId: palletPickAllocations.id, sourceStatus: pallets.status, palletLocationId: pallets.locationId, allocatedLocationId: palletPickAllocations.sourceLocationId, locationActive: locations.isActive, remainingCartons: palletContents.remainingCartonCount, allocationCartons: palletPickAllocations.cartonsReserved, pickedCartons: palletPickAllocations.cartonsPicked, expiryDate: lots.expiryDate, expiryPolicy: items.expiryPolicy, lotStatus: lots.status, isPerishable: items.isPerishable })
          .from(palletPickAllocations)
          .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
          .innerJoin(pallets, eq(pallets.id, palletPickAllocations.sourcePalletId))
          .innerJoin(locations, eq(locations.id, palletPickAllocations.sourceLocationId))
          .innerJoin(items, eq(items.id, palletPickAllocations.itemId))
          .innerJoin(lots, eq(lots.id, palletPickAllocations.lotId))
          .innerJoin(palletContents, eq(palletContents.id, palletPickAllocations.palletContentId))
          .where(and(eq(pickListItems.pickListId, pickListId), eq(palletPickAllocations.status, "reserved")))
          .for("update");
        const invalidSource = active.some((row: { sourceStatus: string; palletLocationId: string | null; allocatedLocationId: string; locationActive: boolean; remainingCartons: number | null; allocationCartons: number; pickedCartons: number; expiryDate: string | null; expiryPolicy: string; lotStatus: string; isPerishable: boolean }) => {
          const remainingRequested = Math.max(0, Number(row.allocationCartons) - Number(row.pickedCartons));
          const expiry = evaluateExpiry({ expiryDate: row.expiryDate, expiryPolicy: row.expiryPolicy, lotStatus: row.lotStatus, isPerishable: row.isPerishable });
          return row.sourceStatus !== "active" || row.palletLocationId !== row.allocatedLocationId || row.locationActive !== true || Number(row.remainingCartons ?? 0) < remainingRequested || !expiry.eligible;
        });
        if (invalidSource) {
          return fail("source_changed", "A reserved source pallet changed while this pick list was paused.", "Keep the list paused and ask a supervisor to review the source allocation.");
        }
      }

      const now = new Date();
      await db.update(pickLists).set(operation === "pause"
        ? { pausedAt: now, pausedByUserId: permission.context.userId, pauseReason: reason.trim(), pausedPhase: phase, pauseProgress: progress, updatedAt: now }
        : { pausedAt: null, pausedByUserId: null, pauseReason: null, pausedPhase: null, pauseProgress: null, updatedAt: now })
        .where(eq(pickLists.id, pickListId));
      await db.insert(pickListLifecycleEvents).values({ pickListId, eventType: operation === "pause" ? "paused" : "resumed", reason: operation === "pause" ? reason.trim() : null, phase, progress, actorUserId: permission.context.userId });
      return { ok: true as const, paused: operation === "pause" };
    });
    return txResult.kind === "unauthenticated" ? fail("forbidden", "Your session has expired.", "Sign in and reopen the pick list.") : txResult.value;
  } catch (error) {
    console.error(`Pick list ${operation} failed`, error);
    return fail(`${operation}_failed`, `The pick list was not ${operation === "pause" ? "paused" : "resumed"}.`, "Refresh the pick list and retry the same action.");
  }
}

export async function pausePickList(resolver: RequestAuthorizationResolver, pickListId: string, reason: string) {
  return lifecycle(resolver, pickListId, "pause", reason);
}

export async function resumePickList(resolver: RequestAuthorizationResolver, pickListId: string) {
  return lifecycle(resolver, pickListId, "resume");
}
