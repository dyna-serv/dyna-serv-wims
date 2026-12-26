"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { pickLists } from "@/lib/db/schema/pick_lists";
import { getStorageClient } from "@/lib/supabase/storage";
import {
  completeExactPick,
  reportLocationShortage,
  updateCommittedPickListLineItems,
  type UpdateCommittedPickListLine,
} from "@/lib/actions/withdrawals";

function validReceipt(file: File) {
  return file.size > 0 && file.size <= 10 * 1024 * 1024 && ["application/pdf", "image/png", "image/jpeg"].includes(file.type);
}

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-120) || "receipt";
}

export async function uploadDeliveryReceipt(formData: FormData) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") redirect("/outgoing?tab=ledger&receiptUpload=forbidden");
  const pickListId = String(formData.get("pickListId") ?? "");
  const file = formData.get("deliveryReceipt");
  if (!pickListId || !(file instanceof File) || !validReceipt(file)) redirect("/outgoing?tab=ledger&receiptUpload=invalid");
  const path = `pick-list/${pickListId}/${randomUUID()}-${safeName(file.name)}`;
  const storage = await getStorageClient();
  const upload = await storage.from("delivery-receipts").upload(path, file, { contentType: file.type, upsert: false });
  if (upload.error) redirect("/outgoing?tab=ledger&receiptUpload=failed");
  await db.update(pickLists).set({ deliveryReceiptPath: path, deliveryReceiptStatus: "uploaded", deliveryReceiptUploadedAt: new Date(), updatedAt: new Date() }).where(eq(pickLists.id, pickListId));
  revalidatePath("/outgoing");
  revalidatePath("/pick-lists");
  redirect("/outgoing?tab=ledger&receiptUpload=success");
}

export async function removeDeliveryReceipt(formData: FormData) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") redirect("/outgoing?tab=ledger&receiptUpload=forbidden");

  const pickListId = String(formData.get("pickListId") ?? "");
  if (!pickListId) redirect("/outgoing?tab=ledger&receiptUpload=failed");

  const [pickList] = await db
    .select({ deliveryReceiptPath: pickLists.deliveryReceiptPath })
    .from(pickLists)
    .where(eq(pickLists.id, pickListId));
  if (!pickList?.deliveryReceiptPath) redirect("/outgoing?tab=ledger&receiptUpload=failed");

  const storage = await getStorageClient();
  const removal = await storage.from("delivery-receipts").remove([pickList.deliveryReceiptPath]);
  if (removal.error) redirect("/outgoing?tab=ledger&receiptUpload=failed");

  await db
    .update(pickLists)
    .set({ deliveryReceiptPath: null, deliveryReceiptStatus: "missing", deliveryReceiptUploadedAt: null, updatedAt: new Date() })
    .where(eq(pickLists.id, pickListId));
  revalidatePath("/outgoing");
  revalidatePath("/pick-lists");
  redirect("/outgoing?tab=ledger&receiptUpload=removed");
}

export async function approvePickList(formData: FormData) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") redirect("/inventory?tab=pick-lists&error=forbidden");
  const pickListId = String(formData.get("pickListId") ?? "");
  if (!pickListId) redirect("/inventory?tab=pick-lists&error=invalid_payload");
  const result = await completeExactPick(resolver, pickListId);
  if (!result.ok) {
    redirect(`/inventory?tab=pick-lists&error=${encodeURIComponent(result.errors[0] ?? "invalid_transition")}`);
  }
  revalidatePath("/inventory");
  revalidatePath("/pick-lists");
  revalidatePath("/outgoing");
  revalidatePath(`/pick-lists/${pickListId}/pick`);
  revalidatePath(`/pick-lists/${pickListId}/dispatch`);
  redirect(`/pick-lists/${pickListId}/pick/pallets`);
}

export async function updateQueuedPickListLineItems(formData: FormData) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  const pickListId = String(formData.get("pickListId") ?? "");
  if (permission.kind !== "authorized") redirect(`/inventory?tab=pick-lists&error=forbidden`);
  
  const payload = String(formData.get("lineItemsPayload") ?? "");
  if (!pickListId || !payload) {
    redirect(`/pick-lists/${pickListId}/edit?error=invalid_payload`);
  }

  let updates: UpdateCommittedPickListLine[];
  try {
    const parsed = JSON.parse(payload) as unknown;
    if (!Array.isArray(parsed)) throw new Error("invalid_payload");
    updates = parsed as UpdateCommittedPickListLine[];
  } catch {
    redirect(`/pick-lists/${pickListId}/edit?error=invalid_payload`);
  }

  const clientRequestId = String(formData.get("clientRequestId") ?? "");
  const reason = String(formData.get("revisionReason") ?? "");
  const result = await updateCommittedPickListLineItems(resolver, pickListId, updates!, { clientRequestId, reason });
  if (!result.ok) {
    redirect(`/pick-lists/${pickListId}/edit?error=${encodeURIComponent(result.errors[0] ?? "unable_to_update_pick_list")}`);
  }

  revalidatePath(`/pick-lists/${pickListId}/edit`);
  revalidatePath(`/pick-lists/${pickListId}/pick`);
  revalidatePath("/pick-lists");
  revalidatePath("/inventory");
  redirect(`/pick-lists/${pickListId}/pick?result=updated`);
}

export async function reportPickListShortage(formData: FormData) {
  const resolver = await createPageResolver();
  const pickListId = String(formData.get("pickListId") ?? "");
  const pickListItemId = String(formData.get("shortageLineId") ?? "");
  const actualFoundQty = Number(formData.get("actualFoundQty") ?? 0);

  const res = await reportLocationShortage(resolver, {
    pickListId,
    pickListItemId,
    actualFoundQty,
  });

  if (!res.ok) {
    redirect(
      `/pick-lists/${pickListId}/dispatch?result=error&reason=${encodeURIComponent(
        res.error ?? "shortage_failed",
      )}`,
    );
  }

  revalidatePath(`/pick-lists/${pickListId}/dispatch`);
  redirect(`/pick-lists/${pickListId}/dispatch?shortageReported=true`);
}

export async function deletePickList(formData: FormData) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") redirect("/pick-lists?error=forbidden");
  const pickListId = String(formData.get("pickListId") ?? "");
  if (pickListId) {
    const [current] = await db.select({ pausedAt: pickLists.pausedAt, status: pickLists.status }).from(pickLists).where(eq(pickLists.id, pickListId)).limit(1);
    if (current?.pausedAt) redirect(`/pick-lists/${pickListId}/pick?result=paused_cannot_delete`);
    if (current?.status === "allocated" || current?.status === "for_picking" || current?.status === "pending_dispatch_approval") {
      redirect(`/pick-lists/${pickListId}/pick?result=cancellation_reconciliation_required`);
    }
    await db.update(pickLists).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(pickLists.id, pickListId));
  }
  revalidatePath("/pick-lists");
  revalidatePath("/inventory");
  redirect("/pick-lists?deleted=success");
}
