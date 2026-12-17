import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { and, eq, asc, inArray } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPickListItems } from "@/lib/db/queries/withdrawals";
import {
  outboundPalletManifests,
  outboundPalletManifestLines,
  outboundPalletManifestSources,
  outboundPalletObservations,
  palletPickAllocations,
} from "@/lib/db/schema/pallet-pick-dispatch";
import { pallets } from "@/lib/db/schema/pallets";
import { items } from "@/lib/db/schema/items";
import { lots } from "@/lib/db/schema/lots";
import { locations } from "@/lib/db/schema/locations";
import { palletLocationAllocations } from "@/lib/db/schema/pallet_allocations";
import { pickListItems } from "@/lib/db/schema/pick_lists";
import { pausePickList, resumePickList, releaseExpiryBlockedPickList } from "@/lib/actions/withdrawals";
import { evaluateExpiry, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { ExpiryAcknowledgementFields } from "@/components/inventory/ExpiryAcknowledgementFields";
import { dispatchPickList, createOutboundPalletManifest, observeOutboundPallet, recordOutboundPalletLabelPrint } from "@/lib/actions/withdrawals";
import { PalletOnlyDispatchWorkspace } from "./_components/PalletOnlyDispatchWorkspace";

export default async function DispatchPage({ params }: { params: Promise<{ pickListId: string }> }) {
  const { pickListId } = await params;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "dispatch.execute")).kind !== "authorized") notFound();
  const list = await getPickList(db, pickListId);
  if (!list) notFound();
  if (list.deletedAt) redirect("/pick-lists");
  if (list.status === "allocated") redirect(`/pick-lists/${pickListId}/pick-work`);
  if (list.status !== "picked") redirect(`/pick-lists/${pickListId}/pick`);

  const pickItems = await getPickListItems(db, pickListId);
  const expiryReviewLines = pickItems.filter((line) => evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).requiresAcknowledgement)
    .map((line) => ({ itemId: line.itemId, lotId: line.lotId, lotNumber: line.lotNumber, locationId: line.locationId, qty: line.qty,
      expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy ?? "block_release", expiryPolicyVersion: line.expiryPolicyVersion ?? 1 } satisfies ExpiryReviewLine));
  const expiryBlocked = pickItems.some((line) => !evaluateExpiry({ ...line, expiryDate: line.expiryDate ?? null, expiryPolicy: line.expiryPolicy }).eligible);

  const manifestRows = await db.select({ id: outboundPalletManifests.id, palletId: pallets.palletId,
    status: outboundPalletManifests.status })
    .from(outboundPalletManifests).innerJoin(pallets, eq(pallets.id, outboundPalletManifests.palletId))
    .where(eq(outboundPalletManifests.pickListId, pickListId)).orderBy(asc(outboundPalletManifests.createdAt));
  const candidates = await db.selectDistinct({ itemId: items.id, lotId: lots.id, itemCode: items.code,
    lotNumber: lots.lotNumber, spq: items.spq })
    .from(palletLocationAllocations)
    .innerJoin(pallets, eq(pallets.id, palletLocationAllocations.palletUuid))
    .innerJoin(items, eq(items.id, palletLocationAllocations.itemId))
    .innerJoin(lots, eq(lots.id, palletLocationAllocations.lotId))
    .innerJoin(locations, eq(locations.id, palletLocationAllocations.locationId))
    .where(and(eq(pallets.status, "active"), eq(locations.isActive, true), eq(locations.locationType, "storage")))
    .orderBy(asc(items.code), asc(lots.lotNumber));
  const manifests = await Promise.all(manifestRows.map(async (manifest) => {
    const lines = await db.select({ itemId: outboundPalletManifestLines.itemId, lotId: outboundPalletManifestLines.lotId,
      itemCode: outboundPalletManifestLines.itemCodeSnapshot, lotNumber: outboundPalletManifestLines.lotNumberSnapshot,
      cartons: outboundPalletManifestLines.cartonsExpected, quantity: outboundPalletManifestLines.quantityExpected })
      .from(outboundPalletManifestLines).where(eq(outboundPalletManifestLines.manifestId, manifest.id));
    const observations = await db.select({ itemId: outboundPalletObservations.itemId, lotId: outboundPalletObservations.lotId,
      cartons: outboundPalletObservations.cartonsObserved, quantity: outboundPalletObservations.quantityObserved,
      condition: outboundPalletObservations.condition })
      .from(outboundPalletObservations).where(eq(outboundPalletObservations.manifestId, manifest.id));
    const matched = manifest.status === "verified" && lines.length > 0 && observations.length === lines.length
      && lines.every((line) => observations.some((observation) => observation.itemId === line.itemId
        && observation.lotId === line.lotId && Number(observation.cartons) === Number(line.cartons)
        && Number(observation.quantity) === Number(line.quantity) && observation.condition === "good"));
    return { ...manifest, lines, observations, matched, candidates };
  }));

  const pickedAllocations = await db.select({ id: palletPickAllocations.id,
    itemCode: palletPickAllocations.itemCodeSnapshot, lotNumber: palletPickAllocations.lotNumberSnapshot,
    sourcePalletId: palletPickAllocations.sourcePalletIdSnapshot, location: palletPickAllocations.locationLabelSnapshot,
    spq: palletPickAllocations.spqSnapshot, cartonsPicked: palletPickAllocations.cartonsPicked,
    quantityPicked: palletPickAllocations.quantityPicked, status: palletPickAllocations.status })
    .from(palletPickAllocations).innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
    .where(eq(pickListItems.pickListId, pickListId));
  const assignments = manifestRows.length
    ? await db.select({ allocationId: outboundPalletManifestSources.palletPickAllocationId, cartons: outboundPalletManifestSources.cartons })
      .from(outboundPalletManifestSources).innerJoin(outboundPalletManifestLines, eq(outboundPalletManifestLines.id, outboundPalletManifestSources.manifestLineId))
      .where(inArray(outboundPalletManifestLines.manifestId, manifestRows.map((row) => row.id)))
    : [];
  const allocations = pickedAllocations.filter((allocation) => allocation.status === "picked").map((allocation) => {
    const assignedCartons = assignments.filter((row) => row.allocationId === allocation.id)
      .reduce((sum, row) => sum + Number(row.cartons), 0);
    return { ...allocation, assignedCartons, remainingCartons: Number(allocation.cartonsPicked) - assignedCartons };
  }).filter((allocation) => allocation.remainingCartons > 0);

  async function createManifest(formData: FormData) {
    "use server";
    const allocationIds = formData.getAll("allocationId").map(String);
    const cartonValues = formData.getAll("cartons").map((value) => Number(value));
    const allocationPicks = allocationIds.map((allocationId, index) => ({ allocationId, cartons: cartonValues[index] ?? 0 }))
      .filter((pick) => pick.cartons > 0);
    const result = await createOutboundPalletManifest(await createPageResolver(), pickListId, {
      clientRequestId: String(formData.get("clientRequestId") ?? ""), allocationPicks,
    });
    if (!result.ok) redirect(`/pick-lists/${pickListId}/dispatch?error=${encodeURIComponent(result.errors[0] ?? "manifest_failed")}`);
    redirect(`/pick-lists/${pickListId}/dispatch?manifest=${encodeURIComponent(result.palletId)}`);
  }

  const manifestsWithActions = manifests.map((manifest) => ({
    ...manifest,
    observe: async function recordObservation(formData: FormData) {
      "use server";
      const extraIndices = [...new Set(Array.from(formData.keys())
        .map((key) => /^extra_source_(\d+)$/.exec(key)?.[1])
        .filter((value): value is string => value !== undefined))];
      const extraObservations = extraIndices.flatMap((index) => {
        const pair = String(formData.get(`extra_source_${index}`) ?? "");
        const [itemId, lotId] = pair.split(":");
        const cartonsObserved = Number(formData.get(`extra_cartons_${index}`) ?? 0);
        const quantityObserved = Number(formData.get(`extra_quantity_${index}`) ?? 0);
        if (!itemId || !lotId || (cartonsObserved === 0 && quantityObserved === 0)) return [];
        return [{ itemId, lotId, cartonsObserved, quantityObserved,
          condition: String(formData.get(`extra_condition_${index}`) ?? "extra") as "good" | "damaged" | "missing" | "extra" }];
      });
      const result = await observeOutboundPallet(await createPageResolver(), pickListId, {
        palletId: String(formData.get("palletId") ?? ""),
        observations: [...manifest.lines.map((line, index) => ({ itemId: line.itemId, lotId: line.lotId,
          cartonsObserved: Number(formData.get(`cartons_${index}`)), quantityObserved: Number(formData.get(`quantity_${index}`)),
          condition: String(formData.get(`condition_${index}`) ?? "good") as "good" | "damaged" | "missing" | "extra" })), ...extraObservations],
        recountReason: String(formData.get("recountReason") ?? "").trim() || undefined,
      });
      if (!result.ok) redirect(`/pick-lists/${pickListId}/dispatch?error=${encodeURIComponent(result.errors[0] ?? "observation_failed")}`);
      redirect(`/pick-lists/${pickListId}/dispatch?verified=${result.matched ? "1" : "0"}`);
    },
    recordPrint: async function recordPrint() {
      "use server";
      return recordOutboundPalletLabelPrint(await createPageResolver(), pickListId, manifest.palletId);
    },
  }));

  async function dispatch(formData: FormData) {
    "use server";
    const result = await dispatchPickList(await createPageResolver(), pickListId, [], undefined,
      { acknowledged: formData.get("expiryAcknowledged") === "yes", reason: String(formData.get("expiryReason") ?? ""), reviewKey: String(formData.get("expiryReviewKey") ?? "") });
    if (!result.ok) redirect(`/pick-lists/${pickListId}/dispatch?error=${encodeURIComponent(result.errors[0] ?? "dispatch_blocked")}`);
    redirect("/outgoing");
  }
  async function releaseExpiry(formData: FormData) {
    "use server";
    const result = await releaseExpiryBlockedPickList(await createPageResolver(), pickListId,
      String(formData.get("recoveryReason") ?? ""), formData.get("physicallyReturned") === "yes");
    if (!result.ok) redirect(`/pick-lists/${pickListId}/dispatch?error=${encodeURIComponent(result.errors[0] ?? "expiry_recovery_failed")}`);
    redirect("/outgoing?result=reservation_released");
  }
  async function pause(formData: FormData) {
    "use server";
    const result = await pausePickList(await createPageResolver(), pickListId, { reason: String(formData.get("reason") ?? ""),
      phase: "dispatch_verification" });
    if (!result.ok) redirect(`/pick-lists/${pickListId}/dispatch?error=${encodeURIComponent(result.errors[0] ?? "pause_failed")}`);
    redirect(`/pick-lists/${pickListId}/dispatch?paused=1`);
  }
  async function resume() {
    "use server";
    const result = await resumePickList(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/dispatch?error=${encodeURIComponent(result.errors[0] ?? "resume_failed")}`);
    redirect(`/pick-lists/${pickListId}/dispatch?resumed=1`);
  }

  return <PalletOnlyDispatchWorkspace manifests={manifestsWithActions} allocations={allocations} clientRequestId={randomUUID()} create={createManifest}
    dispatch={dispatch} paused={Boolean(list.pausedAt)} pauseReason={list.pauseReason}
    pause={pause} resume={resume} expiryFields={<ExpiryAcknowledgementFields lines={expiryReviewLines} />}
    expiryBlocked={expiryBlocked} releaseExpiry={releaseExpiry} />;
}
