"use server";

import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { auditLog, lots } from "@/lib/db/schema";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";

export async function updateReceivedLotIpNumber(input: { lotId: string; expectedCurrent: string | null; value: string }): Promise<{ ok: true; value: string | null } | { ok: false; error: string }> {
  const permission = await requirePermission(await createPageResolver(), "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, error: "You do not have permission to update receiving references." };
  if (!/^[0-9a-f-]{36}$/i.test(input.lotId)) return { ok: false, error: "The lot reference is invalid. Refresh the Incoming Ledger and try again." };
  const value = input.value.trim() || null;
  if (value && value.length > 100) return { ok: false, error: "IP Number can contain up to 100 characters." };
  if (input.expectedCurrent !== null && (typeof input.expectedCurrent !== "string" || input.expectedCurrent.length > 100)) return { ok: false, error: "The saved IP Number changed. Refresh the ledger and review the current value." };

  try {
    const updated = await db.transaction(async (tx) => {
      const condition = input.expectedCurrent === null
        ? isNull(lots.ipNumber)
        : eq(lots.ipNumber, input.expectedCurrent);
      const [lot] = await tx.update(lots).set({ ipNumber: value, updatedAt: new Date() })
        .where(and(eq(lots.id, input.lotId), condition, isNotNull(lots.wrrItemId)))
        .returning({ id: lots.id, ipNumber: lots.ipNumber, lotNumber: lots.lotNumber });
      if (!lot) return null;
      await tx.insert(auditLog).values({
        actorUserId: permission.context.userId,
        actorRole: permission.context.activeRoleKeys[0] ?? "unknown",
        action: "receiving_lot_ip_number_updated",
        entityType: "lots",
        entityId: lot.id,
        auditModule: "floor_stock",
        auditSeverity: "info",
        beforeData: { ipNumber: input.expectedCurrent },
        afterData: { ipNumber: lot.ipNumber, lotNumber: lot.lotNumber },
        diffData: { ipNumber: { from: input.expectedCurrent, to: lot.ipNumber } },
        correlationId: randomUUID(),
      });
      return lot;
    });
    if (!updated) return { ok: false, error: "This lot changed or is no longer available. Refresh the Incoming Ledger and review its current status." };
    revalidatePath("/receiving");
    revalidatePath("/inventory");
    return { ok: true, value: updated.ipNumber };
  } catch (error) {
    console.error("Received lot IP Number update failed", error);
    return { ok: false, error: "The IP Number could not be saved. No inventory quantity was changed; refresh and try again." };
  }
}
