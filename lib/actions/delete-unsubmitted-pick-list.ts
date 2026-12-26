"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction, type RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { inventoryCommitments, inventoryCommitmentLines } from "@/lib/db/schema/commitments";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { palletPickAllocations, outboundPalletManifests } from "@/lib/db/schema/pallet-pick-canonical";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { select: (...args: any[]) => any; update: (...args: any[]) => any };

export async function deleteUnsubmittedPickList(resolver: RequestAuthorizationResolver, pickListId: string, deps: RlsTransactionDeps = defaultDeps) {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized" || !pickListId) return { ok: false as const, error: "forbidden" };
  try {
    const result = await withRlsTransaction(deps, async (tx) => {
      const db = tx.db as Db;
      const [list] = await db.select({ id: pickLists.id, status: pickLists.status, deletedAt: pickLists.deletedAt,
        pausedAt: pickLists.pausedAt, commitmentId: inventoryCommitments.id, commitmentStatus: inventoryCommitments.status })
        .from(pickLists).leftJoin(inventoryCommitments, eq(inventoryCommitments.pickListId, pickLists.id))
        .where(eq(pickLists.id, pickListId)).for("update", { of: pickLists });
      if (!list || list.deletedAt || list.status !== "allocated" || list.pausedAt || list.commitmentStatus !== "active") return { ok: false as const, error: "unavailable" };
      const [review] = await db.select({ id: approvalRequests.id }).from(approvalRequests)
        .where(and(eq(approvalRequests.targetResourceType, "pick_lists"), eq(approvalRequests.targetResourceId, pickListId))).limit(1);
      if (review) return { ok: false as const, error: "approval_started" };
      const [manifest] = await db.select({ id: outboundPalletManifests.id }).from(outboundPalletManifests)
        .where(eq(outboundPalletManifests.pickListId, pickListId)).limit(1);
      if (manifest) return { ok: false as const, error: "physical_work_started" };
      const allocations = await db.select({ id: palletPickAllocations.id, status: palletPickAllocations.status })
        .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
        .where(eq(pickListItems.pickListId, pickListId)).for("update", { of: palletPickAllocations });
      if (allocations.some((row: { status: string }) => row.status !== "reserved")) return { ok: false as const, error: "physical_work_started" };
      const lines = await db.select({ id: inventoryCommitmentLines.id, balanceId: inventoryCommitmentLines.lotLocationBalanceId,
        qty: inventoryCommitmentLines.qtyCommitted }).from(inventoryCommitmentLines)
        .where(and(eq(inventoryCommitmentLines.commitmentId, list.commitmentId), eq(inventoryCommitmentLines.status, "active")))
        .for("update", { of: inventoryCommitmentLines });
      for (const line of lines as Array<{ id: string; balanceId: string; qty: number }>) {
        const [balance] = await db.select({ committed: lotLocationBalances.qtyCommitted }).from(lotLocationBalances)
          .where(eq(lotLocationBalances.id, line.balanceId)).for("update");
        if (!balance || Number(balance.committed) < line.qty) throw new Error("reservation_changed");
        await db.update(lotLocationBalances).set({ qtyCommitted: Number(balance.committed) - line.qty,
          version: sql`${lotLocationBalances.version} + 1`, updatedAt: new Date() })
          .where(eq(lotLocationBalances.id, line.balanceId));
      }
      if (allocations.length) await db.update(palletPickAllocations).set({ status: "voided", updatedAt: new Date() })
        .where(and(eq(palletPickAllocations.status, "reserved"), inArray(palletPickAllocations.id, allocations.map((row: { id: string }) => row.id))));
      await db.update(inventoryCommitmentLines).set({ status: "released", updatedAt: new Date() })
        .where(and(eq(inventoryCommitmentLines.commitmentId, list.commitmentId), eq(inventoryCommitmentLines.status, "active")));
      await db.update(inventoryCommitments).set({ status: "released", releasedAt: new Date(), updatedAt: new Date() })
        .where(eq(inventoryCommitments.id, list.commitmentId));
      await db.update(pickLists).set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(pickLists.id, pickListId), isNull(pickLists.deletedAt)));
      return { ok: true as const };
    });
    return result.kind === "unauthenticated" ? { ok: false as const, error: "forbidden" } : result.value;
  } catch {
    return { ok: false as const, error: "reservation_changed" };
  }
}
