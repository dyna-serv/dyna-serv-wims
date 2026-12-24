"use server";

import { and, eq, isNull, ne, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { wrrCreationDrafts } from "@/lib/db/schema";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getActiveWrrOrganizations } from "@/lib/db/queries/items";

export interface WrrCreationDraftPayload {
  [key: string]: string;
}

export async function saveWrrCreationDraft(
  draftId: string,
  lineKey: string,
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, error: "You do not have access to save this WRR draft. Ask an administrator to review your access." };
  if (!/^[0-9a-f-]{36}$/i.test(draftId) || !/^line-\d+$/.test(lineKey)) {
    return { ok: false, error: "The WRR line context is invalid. Return to the WRR form and try again." };
  }

  const payload: WrrCreationDraftPayload = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") payload[key] = value;
  }
  const vendorPartyId = payload.vendorPartyId ?? "";
  const flowType = payload.flowType;
  if (!vendorPartyId || !["vmi", "trading", "supplies"].includes(flowType)) {
    return { ok: false, error: "Select a source Organization and Inventory Model before enrolling an item." };
  }
  if (payload.id !== draftId) return { ok: false, error: "The WRR draft identifier changed. Reload the form before continuing." };
  const lineIndex = Number(lineKey.slice(5));
  if (payload[`line_${lineIndex}_isImportedSource`] !== "true" || payload[`line_${lineIndex}_itemId`]) {
    return { ok: false, error: "This line is not an unmapped imported item. Refresh the WRR form and choose an available unmapped line." };
  }
  if (JSON.stringify(payload).length > 1_000_000) return { ok: false, error: "This WRR draft is too large to save. Remove unusually long notes and try again." };

  const organizations = await getActiveWrrOrganizations(db);
  const organization = organizations.find((entry) => entry.id === vendorPartyId);
  if (!organization || organization.defaultInventoryModel !== flowType) {
    return { ok: false, error: "The source Organization is no longer available for this WRR. Refresh the form and try again." };
  }

  try {
    const saved = await db.insert(wrrCreationDrafts).values({
      id: draftId,
      createdByUserId: permission.context.userId,
      vendorPartyId,
      flowType: flowType as "vmi" | "trading" | "supplies",
      formPayload: payload,
      targetLineKey: lineKey,
    }).onConflictDoUpdate({
      target: wrrCreationDrafts.id,
      set: {
        vendorPartyId,
        flowType: flowType as "vmi" | "trading" | "supplies",
        formPayload: payload,
        targetLineKey: lineKey,
        resolvedItemId: null,
        updatedAt: new Date(),
      },
      setWhere: and(
        eq(wrrCreationDrafts.createdByUserId, permission.context.userId),
        or(isNull(wrrCreationDrafts.resolvedItemId), ne(wrrCreationDrafts.targetLineKey, lineKey)),
      ),
    }).returning({ id: wrrCreationDrafts.id });
    if (saved.length !== 1) return { ok: false, error: "The WRR draft belongs to another session. Reload the form and try again." };
    return { ok: true };
  } catch (error) {
    console.error("WRR creation draft save failed", error);
    const databaseError = error && typeof error === "object" ? error as { code?: string; message?: string } : null;
    if (databaseError?.code === "42P01" || databaseError?.message?.includes("wrr_creation_drafts")) {
      return { ok: false, error: "WRR draft storage is not available yet. Ask your administrator to apply migration 0159, then try again." };
    }
    return { ok: false, error: "The WRR draft could not be saved. Your current form is still open; try again." };
  }
}

export async function loadWrrCreationDraft(draftId: string) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized" || !/^[0-9a-f-]{36}$/i.test(draftId)) return null;
  const [draft] = await db.select().from(wrrCreationDrafts).where(and(
    eq(wrrCreationDrafts.id, draftId),
    eq(wrrCreationDrafts.createdByUserId, permission.context.userId),
  )).limit(1);
  return draft ?? null;
}

export async function refreshWrrCreationDraft(draftId: string, formData: FormData): Promise<boolean> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized" || !/^[0-9a-f-]{36}$/i.test(draftId) || formData.get("id") !== draftId) return false;
  const payload: WrrCreationDraftPayload = {};
  for (const [key, value] of formData.entries()) if (typeof value === "string") payload[key] = value;
  if (JSON.stringify(payload).length > 1_000_000) return false;

  const vendorPartyId = payload.vendorPartyId ?? "";
  const flowType = payload.flowType;
  if (!vendorPartyId || !["vmi", "trading", "supplies"].includes(flowType)) return true;
  const organizations = await getActiveWrrOrganizations(db);
  const organization = organizations.find((entry) => entry.id === vendorPartyId);
  if (!organization || organization.defaultInventoryModel !== flowType) return true;

  try {
    const current = await loadWrrCreationDraft(draftId);
    if (!current) {
      const inserted = await db.insert(wrrCreationDrafts).values({
        id: draftId,
        createdByUserId: permission.context.userId,
        vendorPartyId,
        flowType: flowType as "vmi" | "trading" | "supplies",
        formPayload: payload,
        targetLineKey: null,
      }).onConflictDoNothing().returning({ id: wrrCreationDrafts.id });
      if (inserted.length === 1) return true;
      // If another request created the row concurrently, continue through the
      // owner check below instead of overwriting another user's draft.
    }

    const ownedDraft = current ?? await loadWrrCreationDraft(draftId);
    if (!ownedDraft || payload.vendorPartyId !== ownedDraft.vendorPartyId || payload.flowType !== ownedDraft.flowType) return false;
    await db.update(wrrCreationDrafts).set({ formPayload: payload, updatedAt: new Date() }).where(and(
      eq(wrrCreationDrafts.id, draftId),
      eq(wrrCreationDrafts.createdByUserId, permission.context.userId),
    ));
    return true;
  } catch (error) {
    console.error("WRR creation draft refresh failed", error);
    return false;
  }
}
