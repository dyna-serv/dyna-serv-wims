"use server";

import { and, eq } from "drizzle-orm";
import { auditLog, receivingDiscrepancies } from "@/lib/db/schema";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { revalidatePath } from "next/cache";
import { withRlsTransaction, type RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { closeFullyReceivedWrr } from "@/lib/receiving/wrr-completion";

const defaultDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { insert: (...args: any[]) => any; update: (...args: any[]) => any };

const RESOLUTIONS = ["vendor_short_shipped", "backorder_expected", "replacement_requested", "credit_claim_filed", "variance_accepted", "other"] as const;

export type DiscrepancyResolution = typeof RESOLUTIONS[number];

export async function resolveReceivingDiscrepancy(
  discrepancyId: string,
  resolution: string,
  notes: string,
  deps: RlsTransactionDeps = defaultDeps,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.discrepancy_resolve");
  if (permission.kind !== "authorized") return { ok: false, error: "Only supervisors or administrators can resolve OS&D discrepancies." };
  if (!RESOLUTIONS.includes(resolution as DiscrepancyResolution)) return { ok: false, error: "Choose a valid discrepancy resolution." };
  if (!notes.trim()) return { ok: false, error: "Add a resolution note before closing this discrepancy." };

  let wrrId: string | undefined;
  try {
    const result = await withRlsTransaction(deps, async (tx, session) => {
      const db = tx.db as Db;
      const [updated] = await db.update(receivingDiscrepancies).set({
        status: "resolved",
        resolution,
        resolutionNotes: notes.trim(),
        resolvedByUserId: permission.context.userId,
        resolvedAt: new Date(),
        updatedAt: new Date(),
      }).where(and(eq(receivingDiscrepancies.id, discrepancyId), eq(receivingDiscrepancies.status, "open"))).returning({ id: receivingDiscrepancies.id, wrrId: receivingDiscrepancies.wrrId });

      if (!updated) return false;
      await db.insert(auditLog).values({
        actorUserId: permission.context.userId,
        actorRole: permission.context.activeRoleKeys[0] ?? "supervisor",
        action: "receiving_discrepancy_resolved",
        auditModule: "floor_stock",
        auditSeverity: "info",
        entityType: "receiving_discrepancies",
        entityId: updated.id,
        diffData: { resolution, notes: notes.trim() },
        correlationId: `OSD-${Date.now()}`,
      });
      wrrId = updated.wrrId;
      await closeFullyReceivedWrr(tx, updated.wrrId, session.userId);
      return true;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "Your session has expired. Sign in and try again." };
    if (!result.value) return { ok: false, error: "This discrepancy is already resolved or no longer exists." };
  } catch (error) {
    console.error("Receiving discrepancy resolution failed", error);
    return { ok: false, error: "The discrepancy was not resolved. Refresh the record and try again." };
  }

  if (wrrId) revalidatePath(`/receiving/${wrrId}`);
  return { ok: true };
}
