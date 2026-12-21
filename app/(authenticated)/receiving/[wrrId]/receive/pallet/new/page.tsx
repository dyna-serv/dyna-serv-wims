import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { and, eq, sql } from "drizzle-orm";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { saveReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { PalletContentsForm } from "./PalletContentsForm";

export default async function NewReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string }>; searchParams: Promise<{ error?: string; requestId?: string }> }) {
  const { wrrId } = await params;
  const { error, requestId } = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.scan")).kind !== "authorized") notFound();
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) notFound();
  if (wrr.status !== "receiving_in_progress") redirect(`/receiving/${wrrId}/receive`);
  const stagedRows = await db.select({
    wrrItemId: receivingPalletDraftContents.wrrItemId,
    cartons: sql<number>`coalesce(sum(${receivingPalletDraftContents.cartonCount}), 0)::int`,
  }).from(receivingPalletDraftContents)
    .innerJoin(receivingPalletDrafts, eq(receivingPalletDraftContents.draftId, receivingPalletDrafts.id))
    .where(and(eq(receivingPalletDrafts.wrrId, wrrId), eq(receivingPalletDrafts.status, "staged")))
    .groupBy(receivingPalletDraftContents.wrrItemId);
  const stagedByLine = new Map(stagedRows.map((row) => [row.wrrItemId, Number(row.cartons)]));
  const lines = [];
  for (const line of wrr.items) {
    if (!line.itemId || !line.spq || !Number.isInteger(line.spq) || line.spq < 1 || line.committedAt) continue;
    const catalog = await db.select({ code: items.code, name: items.name }).from(items).where(eq(items.id, line.itemId)).limit(1);
    if (!catalog[0]) continue;
    const expected = line.expectedCartonCount ?? (line.expectedQty / line.spq);
    const stagedCartons = stagedByLine.get(line.id) ?? 0;
    const remainingCartons = Math.max(0, expected - line.scannedQty - stagedCartons);
    if (!Number.isSafeInteger(remainingCartons) || remainingCartons < 1) continue;
    lines.push({ id: line.id, itemId: line.itemId, itemCode: catalog[0].code, itemName: catalog[0].name, lot: line.lotNumber ?? "", spq: line.spq, remainingCartons });
  }
  if (!lines.length) notFound();

  async function save(formData: FormData) {
    "use server";
    let contents;
    try { contents = JSON.parse(String(formData.get("contents") ?? "[]")); } catch { redirect(`/receiving/${wrrId}/receive/pallet/new?error=invalid&requestId=${encodeURIComponent(String(formData.get("clientRequestId") ?? ""))}`); }
    const clientRequestId = String(formData.get("clientRequestId") ?? "");
    const actionResolver = await createPageResolver();
    const result = await saveReceivingPalletDraft(actionResolver, { wrrId, clientRequestId, contents });
    if (result.ok) redirect(`/receiving/${wrrId}/receive/pallet/${result.draftId}/label`);
    redirect(`/receiving/${wrrId}/receive/pallet/new?error=${result.code}&requestId=${encodeURIComponent(clientRequestId)}`);
  }

  return (
    <main data-surface="floor" className="mx-auto min-h-screen max-w-xl bg-background px-4 pb-24 pt-5 text-on-surface">
      <Link href={`/receiving/${wrrId}/receive`} className="inline-flex min-h-14 items-center text-body-md font-semibold text-primary">← WRR overview</Link>
      <p className="mt-3 text-body-md font-semibold uppercase tracking-wide text-on-surface">Pallet contents · Step 1 of 3</p>
      <h1 className="mt-1 text-2xl font-bold">Build one pallet</h1>
      <p className="mt-2 text-body-md text-on-surface">Add the item and lot quantities physically on this pallet. Inventory is recorded after placement is confirmed.</p>
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-body-md text-rose-900">{error === "over_quantity" ? "That count exceeds the WRR quantity still available. Check the count or return to the WRR overview." : error === "network_restricted" ? "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry." : error === "item_not_enrolled" ? "An item is inactive or not enrolled to this Organization. Enroll or select it in Master Data, then refresh the WRR." : error === "lot_mismatch" ? "This lot differs from the lot on the CIPL pre-alert. Review the WRR before saving." : "The pallet contents could not be saved. Refresh the WRR overview and try again. No inventory was posted."}</p>}
      <div className="mt-5"><PalletContentsForm lines={lines} save={save} requestId={requestId} /></div>
    </main>
  );
}
