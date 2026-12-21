import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { receivingPalletDraftContents, receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { lots } from "@/lib/db/schema/lots";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { pallets } from "@/lib/db/schema/pallets";
import { wrrItems } from "@/lib/db/schema/wrr";
import { commitReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { type LocationOption } from "../../../_components/LocationCombobox";
import { RefreshingDestinationPicker } from "./RefreshingDestinationPicker";
import { PalletSubmitButton } from "../../PalletSubmitButton";

const messages: Record<string, string> = {
  network_restricted: "This action is available on the configured warehouse network. Connect to approved warehouse Wi-Fi, then retry.",
  location_unavailable: "That location is unavailable or cannot receive a pallet. Scan an active Storage or Inspection location.",
  location_occupied: "That Storage location already has a pallet. Scan another active location.",
  capacity_exceeded: "That location does not have enough remaining capacity for this pallet. Scan another suitable active location.",
  over_quantity: "This pallet would exceed the WRR cartons still available. Check the count or return to the WRR overview.",
  item_not_enrolled: "A pallet item is no longer active or enrolled to this Organization. Ask a supervisor to review Master Data.",
  expiry_blocked: "This item cannot be stored under its expiry policy. Scan an Inspection location or ask a supervisor to review the item.",
  expiry_acknowledgement_required: "This storage placement needs an expiry review. Check the acknowledgement, enter a reason, then submit again. The review is tied to this pallet and destination.",
  idempotency_conflict: "This placement request was already used for a different result. Refresh the WRR and review the pallet status.",
};

export default async function PlaceReceivingPalletPage({ params, searchParams }: { params: Promise<{ wrrId: string; draftId: string }>; searchParams: Promise<{ error?: string; requestId?: string; reviewKey?:string; location?:string }> }) {
  const { wrrId, draftId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.confirm")).kind !== "authorized") notFound();
  const draft = (await db.select({ id: receivingPalletDrafts.id, palletId: receivingPalletDrafts.palletId, status: receivingPalletDrafts.status })
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id,draftId),eq(receivingPalletDrafts.wrrId,wrrId))).limit(1))[0];
  if (!draft || draft.status !== "staged") notFound();
  const contents = await db.select({ itemName: items.name, itemCode: items.code, lotNumber: receivingPalletDraftContents.lotNumber, cartonCount: receivingPalletDraftContents.cartonCount, quantity: receivingPalletDraftContents.quantity, spq: receivingPalletDraftContents.spqSnapshot, unitCbm: wrrItems.unitCbm, uom: wrrItems.uom })
    .from(receivingPalletDraftContents).innerJoin(items,eq(items.id,receivingPalletDraftContents.itemId)).innerJoin(wrrItems,eq(wrrItems.id,receivingPalletDraftContents.wrrItemId)).where(eq(receivingPalletDraftContents.draftId,draftId));
  if (!contents.length) notFound();
  const requiredPalletCbm = contents.reduce((total, row) => total + row.cartonCount * Number(row.unitCbm || 0), 0);
  let locationOptions: LocationOption[] = [];
  let locationOptionsUnavailable = false;
  try {
    // Match the commit action's per-carton CBM calculation and one-pallet per
    // Storage position rule so suggestions are filtered using the same source.
    const storageRows = await db.select({
      id: locations.id,
      label: locations.label,
      maxCbmCapacity: locations.maxCbmCapacity,
      occupiedCbm: sql<string>`COALESCE(SUM(CASE
        WHEN ${palletContents.id} IS NOT NULL THEN ${palletContents.cartonCount} * COALESCE(${wrrItems.unitCbm}, 0)
        ELSE ${pallets.cartonCount} * COALESCE(${wrrItems.unitCbm}, ${items.volumeCbm}, 0)
      END), 0)::numeric`,
      hasActivePallet: sql<boolean>`COALESCE(BOOL_OR(${pallets.id} IS NOT NULL), FALSE)`,
    })
      .from(locations)
      .leftJoin(pallets, and(eq(pallets.locationId, locations.id), eq(pallets.status, "active")))
      .leftJoin(palletContents, eq(palletContents.palletId, pallets.id))
      .leftJoin(wrrItems, eq(wrrItems.id, sql`COALESCE(${palletContents.wrrItemId}, ${pallets.wrrItemId})`))
      .leftJoin(lots, eq(lots.id, sql`COALESCE(${palletContents.lotId}, ${pallets.lotId})`))
      .leftJoin(items, eq(items.id, sql`COALESCE(${palletContents.itemId}, ${pallets.itemId})`))
      .where(and(eq(locations.locationType, "storage"), eq(locations.isActive, true)))
      .groupBy(locations.id, locations.label, locations.maxCbmCapacity);
    const storageCandidates = storageRows
      .map((candidate) => {
        const maximum = Number(candidate.maxCbmCapacity || 0);
        const occupied = Number(candidate.occupiedCbm || 0);
        return {
          ...candidate,
          maximum,
          occupied,
          remaining: Math.max(0, maximum - occupied),
        };
      })
      .filter((candidate) => candidate.label && !candidate.hasActivePallet && candidate.remaining >= requiredPalletCbm)
      .sort((a, b) => a.remaining - b.remaining);
    const inspectionCandidates = await db.select({ id: locations.id, label: locations.label })
      .from(locations)
      .where(and(eq(locations.locationType, "inspection"), eq(locations.isActive, true)));
    locationOptions = [
      ...storageCandidates.map((candidate) => ({
        id: candidate.label!,
        label: candidate.label!,
        detail: `Storage · this pallet needs ${requiredPalletCbm.toFixed(2)} CBM`,
        capacity: {
          occupied: candidate.occupied,
          maximum: candidate.maximum,
          remaining: candidate.remaining,
        },
      })),
      ...inspectionCandidates
        .filter((candidate): candidate is { id: string; label: string } => Boolean(candidate.label))
        .map((candidate) => ({
          id: candidate.label,
          label: candidate.label,
          detail: "Inspection location",
        })),
    ];
  } catch {
    locationOptionsUnavailable = true;
  }
  const requestId = query.requestId && /^[0-9a-f-]{36}$/i.test(query.requestId) ? query.requestId : randomUUID();
  async function place(formData: FormData) {
    "use server";
    const actionResolver = await createPageResolver();
    const input = {
      draftId,
      locationLabel: String(formData.get("locationLabel") ?? ""),
      idempotencyKey: String(formData.get("idempotencyKey") ?? ""),
      presenceAttested: formData.get("presenceAttested") === "on",
      expiryAcknowledgement: formData.get("expiryAcknowledged") === "on" ? {
        acknowledged: true,
        reason: String(formData.get("expiryReason") ?? ""),
        reviewKey: String(formData.get("expiryReviewKey") ?? ""),
      } : undefined,
    };
    const result = await commitReceivingPalletDraft(actionResolver,input);
    if (result.ok) redirect(`/receiving/${wrrId}/receive?result=pallet_placed&pallet=${encodeURIComponent(result.palletId)}&location=${encodeURIComponent(result.locationLabel)}&cartons=${result.cartons}`);
    redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/place?error=${result.code}&requestId=${encodeURIComponent(input.idempotencyKey)}&location=${encodeURIComponent(input.locationLabel)}${result.reviewKey?`&reviewKey=${encodeURIComponent(result.reviewKey)}`:""}`);
  }

  return <main data-surface="floor" className="mx-auto min-h-screen max-w-xl bg-background px-4 pt-5 pb-28 text-on-surface">
    <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/label`} className="inline-flex min-h-14 items-center text-body-md font-semibold text-primary">← Pallet label</Link>
    <p className="mt-3 text-body-md font-semibold uppercase tracking-wide text-on-surface">Pallet placement · Step 3 of 3</p>
    <h1 className="mt-1 text-2xl font-bold">Scan its destination</h1>
    <p className="mt-2 text-body-md text-on-surface">Scan or search for one available Storage or Inspection location for this entire pallet. Inventory and carton identities are saved together after you confirm.</p>
    <section className="mt-5 rounded-xl border border-slate-300 bg-white p-4">
      <p className="font-mono text-lg font-bold">{draft.palletId}</p>
      <ul className="mt-3 divide-y divide-slate-200">{contents.map((row,index)=><li key={`${row.itemCode}-${row.lotNumber}-${index}`} className="py-3 text-body-md"><span className="font-semibold">{row.itemName}</span><span className="block text-on-surface">Lot {row.lotNumber} · {row.cartonCount} cartons · {row.quantity} {row.uom}</span></li>)}</ul>
    </section>
    {query.error && <p role="alert" className="mt-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-body-md text-rose-900">{messages[query.error] ?? "The pallet could not be placed. Nothing was posted. Review the pallet and retry."}</p>}
    <form action={place} className="mt-5 space-y-4">
      <label htmlFor="location-label" className="block text-body-md font-semibold">Storage or Inspection location</label>
      {locationOptionsUnavailable ? <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-body-md text-rose-900">Available locations could not be loaded. Refresh this page to try again; inventory has not been posted.</p> : locationOptions.length === 0 ? <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-body-md text-amber-950">No eligible Storage location has enough remaining capacity, and no active Inspection location is available. Ask a supervisor to review locations before placing this pallet.</p> : <RefreshingDestinationPicker id="location-label" name="locationLabel" options={locationOptions} defaultValue={query.location ?? ""} placeholder="Scan or search location" />}
      <p id="location-help" className="text-body-md text-on-surface">Search and choose a suggestion, or scan a location label with a handheld scanner and press Enter. Remaining CBM refreshes every 15 seconds; availability is checked again when you confirm.</p>
      <label className="flex min-h-14 items-center gap-3 text-body-md"><input type="checkbox" name="presenceAttested" required className="mt-1 h-5 w-5" /><span>I confirm this labeled pallet and every listed carton are physically present at the scanned location.</span></label>
      <details open={query.error === "expiry_acknowledgement_required" || undefined} className="rounded-lg border border-slate-300 bg-white p-3">
        <summary className="min-h-14 cursor-pointer text-body-md font-semibold">Expiry acknowledgement (if requested)</summary>
        {query.error === "expiry_acknowledgement_required" && <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-3 text-body-md text-amber-950">{messages.expiry_acknowledgement_required}</p>}
        <label className="mt-3 flex min-h-14 items-center gap-3 text-body-md"><input type="checkbox" name="expiryAcknowledged" className="mt-1 h-5 w-5" />I reviewed the expiry warning for this placement.</label>
        <label htmlFor="expiry-reason" className="mt-3 block text-body-md font-semibold">Reason</label>
        <textarea id="expiry-reason" name="expiryReason" maxLength={1000} className="mt-1 min-h-20 w-full rounded-lg border border-slate-400 p-3 text-body-md" />
        <p className="mt-2 text-body-md text-on-surface">Only submit this acknowledgement if the system requests it for the scanned destination.</p>
      </details>
      <input type="hidden" name="expiryReviewKey" value={query.reviewKey ?? ""} />
      <input type="hidden" name="idempotencyKey" value={requestId} />
      <PalletSubmitButton disabled={locationOptionsUnavailable || locationOptions.length === 0} label="Confirm placement and post inventory" pendingLabel="Confirming placement" />
    </form>
  </main>;
}
