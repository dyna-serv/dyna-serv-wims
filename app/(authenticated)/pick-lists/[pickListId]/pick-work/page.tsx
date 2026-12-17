import { notFound, redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList } from "@/lib/db/queries/withdrawals";
import { getPalletPickPlan } from "@/lib/db/queries/withdrawals";
import { getSavedWarehouseLayout, operationalMapCells } from "@/lib/db/queries/warehouse-layout";
import { pausePickList, recordPalletPick, resumePickList } from "@/lib/actions/withdrawals";
import { PalletPickWorkspace } from "./_components/PalletPickWorkspace";

export default async function PalletPickPage({ params, searchParams }: { params: Promise<{ pickListId: string }>; searchParams?: Promise<{ result?: string; error?: string }> }) {
  const { pickListId } = await params;
  const query = await searchParams;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "pick_list.execute")).kind !== "authorized") notFound();
  const list = await getPickList(db, pickListId);
  if (!list) notFound();
  if (list.deletedAt) redirect("/pick-lists");
  if (list.status === "dispatched") redirect("/outgoing");
  if (list.status === "picked") redirect(`/pick-lists/${pickListId}/dispatch`);
  if (list.status !== "allocated" || !list.approvedAt) redirect(`/pick-lists/${pickListId}/pick`);
  const plan = await getPalletPickPlan(db, pickListId);
  let mapAvailable = true;
  let racks: Array<{ rack: string; x: number; y: number; width: number; height: number }> = [];
  let mapLocations: Array<{ id: string | null; label: string; x: number; y: number }> = [];
  try {
    const layout = await getSavedWarehouseLayout(db);
    racks = layout.racks.map(({ rack, x, y, width, height }) => ({ rack, x, y, width, height }));
    mapLocations = operationalMapCells(layout).map((cell) => ({
      id: cell.locationId,
      label: cell.label,
      x: cell.x + cell.width / 2,
      y: cell.y + cell.height / 2,
    }));
  } catch {
    mapAvailable = false;
  }

  async function recordPick(formData: FormData) {
    "use server";
    const result = await recordPalletPick(await createPageResolver(), pickListId, {
      allocationId: String(formData.get("allocationId") ?? ""),
      atListedLocationConfirmed: formData.get("atListedLocationConfirmed") === "yes",
      cartonsPicked: Number(formData.get("cartonsPicked")),
      condition: String(formData.get("condition") ?? "good") as "good" | "damaged" | "missing",
    });
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick-work?error=${encodeURIComponent(result.errors[0] ?? "pick_failed")}`);
    redirect(`/pick-lists/${pickListId}/pick-work?result=${result.short ? "variance" : "recorded"}`);
  }
  async function pause(formData: FormData) {
    "use server";
    const result = await pausePickList(await createPageResolver(), pickListId, { reason: String(formData.get("reason") ?? ""), phase: "source_pallet_pick" });
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick-work?error=${encodeURIComponent(result.errors[0] ?? "pause_failed")}`);
    redirect(`/pick-lists/${pickListId}/pick-work?paused=1`);
  }
  async function resume() {
    "use server";
    const result = await resumePickList(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick-work?error=${encodeURIComponent(result.errors[0] ?? "resume_failed")}`);
    redirect(`/pick-lists/${pickListId}/pick-work?resumed=1`);
  }

  const resultMessage = query?.result === "recorded"
    ? "Picked quantity saved. Continue with any remaining location stops."
    : query?.result === "variance"
      ? "The observed quantity was saved with a variance. Dispatch remains blocked until a supervisor resolves it."
      : null;
  const errorMessages: Record<string, string> = {
    invalid_input: "Check the carton count and condition, then confirm you are at the listed location.",
    picked_quantity_exceeds_allocation: "The entered count is greater than the reserved quantity. Enter the quantity physically picked.",
    allocation_already_recorded: "This source allocation already has a recorded count. Review the current status before continuing.",
    pick_list_paused: "This pick list is paused. Resume it before recording another quantity.",
    wrong_source_location: "This allocation is assigned to a different location. Return to the listed location and review the allocation.",
    network_restricted: "Connect to the approved warehouse network before recording picked quantities.",
    unable_to_record_pallet_pick: "The picked quantity could not be saved. No success was recorded; refresh the page and try again.",
  };
  const errorMessage = query?.error ? (errorMessages[query.error] ?? "The picked quantity could not be recorded. Review the allocation and try again.") : null;
  return <PalletPickWorkspace items={plan.items} allocations={plan.allocations} racks={racks} mapLocations={mapLocations} mapAvailable={mapAvailable} paused={Boolean(list.pausedAt)} pauseReason={list.pauseReason} recordPick={recordPick} pause={pause} resume={resume} resultMessage={resultMessage} errorMessage={errorMessage} />;
}
