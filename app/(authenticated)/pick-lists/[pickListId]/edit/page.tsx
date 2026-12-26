// Pick List Edit Page — Allows modifying line items (Qty, SPQ, Boxes) of a queued pick list.

import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPickListItems } from "@/lib/db/queries/withdrawals";
import { items } from "@/lib/db/schema/items";
import { pickLists } from "@/lib/db/schema/pick_lists";
import { latestPickListReview } from "@/lib/approval/pick-list-review-state";
import { EditPickListClient } from "./_components/EditPickListClient";

interface PageProps {
  params: Promise<{ pickListId: string }>;
  searchParams: Promise<{ error?: string }>;
}

export default async function EditPickListPage({ params, searchParams }: PageProps) {
  const { pickListId } = await params;
  const { error } = await searchParams;
  const resolver = await createPageResolver();

  const permResult = await requirePermission(resolver, "pick_list.execute");
  if (permResult.kind !== "authorized") {
    notFound();
  }

  const pickList = await getPickList(db, pickListId);
  if (!pickList || pickList.status !== "allocated") {
    notFound();
  }
  const currentReview = await latestPickListReview(db, pickListId, "pick_list_initial_review");
  if (currentReview?.status === "pending" && currentReview.expiryAt > new Date()) {
    notFound();
  }
  const [pickListState] = await db.select({ pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, pickListId)).limit(1);

  const rawItems = await getPickListItems(db, pickListId);
  const itemOptions = await db.select({ id: items.id, itemCode: items.code, customerItemCode: items.customerItemCode,
    description: items.description, name: items.name, spq: items.spq }).from(items)
    .where(eq(items.isActive, true)).orderBy(asc(items.code));

  const initialItems = rawItems.map((item) => ({
    id: item.id,
    itemId: item.itemId,
    itemCode: item.itemCode,
    customerItemCode: item.customerItemCode,
    itemDescription: item.itemDescription,
    lotNumber: item.lotNumber,
    manufactureDate: item.manufactureDate ?? null,
    expiryDate: item.expiryDate ?? null,
    locationLabel: item.locationLabel,
    qty: item.qty,
    spq: item.spq,
    numberOfBoxes: item.numberOfBoxes,
  }));
  const options = itemOptions.map((item) => ({ id: item.id, itemCode: item.itemCode,
    customerItemCode: item.customerItemCode, description: item.description ?? item.name, spq: item.spq }));

  return (
    <EditPickListClient
      pickListId={pickListId}
      pickListNumber={pickList.pickListNumber}
      status={pickList.status}
      error={error}
      paused={Boolean(pickListState?.pausedAt)}
      initialItems={initialItems}
      itemOptions={options}
    />
  );
}
