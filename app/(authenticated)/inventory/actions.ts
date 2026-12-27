"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { commitWithdrawal, requestFifoOverride } from "@/lib/actions/withdrawals";
import { approveCycleCount, createCycleCount, postCycleCount, recordCycleCount, rejectCycleCount, requestCycleCountRecount, submitCycleCount } from "@/lib/actions/cycle-count";
import { db } from "@/lib/db/client";
import { getPalletMonitoringDetail } from "@/lib/db/queries/pallet-monitoring";
import { getCycleCountSession } from "@/lib/db/queries/cycle-count";
import { cycleCountEvents } from "@/lib/db/schema/cycle_count";
import { requirePermission } from "@/lib/rbac/guard";
import { withdrawalValidationMessages } from "@/lib/ui/user-messages";
import { deleteUnsubmittedPickList } from "@/lib/actions/delete-unsubmitted-pick-list";

export async function lookupPalletForScan(palletId: string) {
  const code = palletId.trim();
  if (!code || code.length > 100) return { ok: false as const, reason: "invalid_scan" as const };
  const permission = await requirePermission(await createPageResolver(), "inventory.read");
  if (permission.kind !== "authorized") return { ok: false as const, reason: "forbidden" as const };
  try {
    const pallet = await getPalletMonitoringDetail(db, code);
    return pallet ? { ok: true as const, pallet } : { ok: false as const, reason: "not_found" as const };
  } catch (error) {
    console.error("Pallet scan lookup failed", error);
    return { ok: false as const, reason: "lookup_failed" as const };
  }
}

export async function createPickList(formData: FormData): Promise<{ error: string } | { redirectTo: string }> {
  const raw = formData.get("request");
  if (typeof raw !== "string") return { error: "The Pick List request is incomplete. Review the materials and quantities, then try again." };
  let result: Awaited<ReturnType<typeof commitWithdrawal>>;
  try {
    const resolver = await createPageResolver();
    result = await commitWithdrawal(resolver, { ...JSON.parse(raw), expiryAcknowledgement: {
      acknowledged: formData.get("expiryAcknowledged") === "yes", reason: String(formData.get("expiryReason") ?? ""), reviewKey: String(formData.get("expiryReviewKey") ?? ""),
    } });
  } catch {
    return { error: "The reservation could not be confirmed. Check the Pick List queue before trying again." };
  }

  if (!result.ok) {
    return { error: withdrawalValidationMessages(result.errors) };
  }

  // Refresh the queues before returning to the Pick Lists confirmation. The
  // client invokes this action directly, so return a destination instead of
  // throwing Next's redirect signal through its error handler.
  revalidatePath("/inventory");
  revalidatePath("/outgoing");
  revalidatePath("/pick-lists");
  return { redirectTo: `/inventory?tab=pick-lists&pickListCreated=${encodeURIComponent(result.pickListId)}` };
}

export async function requestPickListOverride(formData: FormData): Promise<{ error: string } | void> {
  const raw = formData.get("request");
  const reason = formData.get("reason");
  if (typeof raw !== "string" || typeof reason !== "string") {
    return { error: "The override request is incomplete. Select the alternate source and enter a reason." };
  }

  let result: Awaited<ReturnType<typeof requestFifoOverride>>;
  try {
    result = await requestFifoOverride(
      await createPageResolver(),
      JSON.parse(raw),
      reason,
    );
  } catch {
    return { error: "The override request could not be confirmed. Check the approval queue before trying again." };
  }
  if (!result.ok) {
    return { error: withdrawalValidationMessages(result.errors) };
  }

  revalidatePath("/inventory");
  revalidatePath("/approvals");
  redirect(`/inventory?tab=pick-lists&overrideRequested=${encodeURIComponent(result.requestNumber)}`);
}

export async function createApprovedPickList(formData: FormData): Promise<void> {
  const raw = formData.get("request");
  if (typeof raw !== "string") redirect("/inventory?pickListError=invalid_approval");

  let result: Awaited<ReturnType<typeof commitWithdrawal>>;
  try {
    result = await commitWithdrawal(await createPageResolver(), JSON.parse(raw));
  } catch {
    redirect("/inventory?pickListError=approval_unavailable");
  }
  if (!result.ok) {
    const stableCode = result.errors.find((code) => ["no_available_stock", "insufficient_stock", "pallet_traceability_incomplete", "pallet_traceability_conflict"].includes(code));
    redirect(`/inventory?pickListError=${encodeURIComponent(stableCode ?? withdrawalValidationMessages(result.errors))}`);
  }

  revalidatePath("/inventory");
  revalidatePath("/outgoing");
  revalidatePath("/approvals");
  redirect(`/inventory?tab=pick-lists&pickListCreated=${encodeURIComponent(result.pickListId)}`);
}

export async function deleteUnsubmittedPickListFromInventory(formData: FormData): Promise<void> {
  const pickListId = String(formData.get("pickListId") ?? "");
  const result = await deleteUnsubmittedPickList(await createPageResolver(), pickListId);
  revalidatePath("/inventory");
  revalidatePath("/pick-lists");
  revalidatePath("/outgoing");
  if (!result.ok) {
    const errorCode = result.error === "approval_started" ? "delete_approval_started"
      : result.error === "physical_work_started" ? "delete_work_started"
        : result.error === "reservation_changed" ? "delete_reservation_changed"
          : result.error === "forbidden" ? "delete_forbidden" : "delete_unavailable";
    redirect(`/inventory?tab=pick-lists&pickListError=${errorCode}`);
  }
  redirect("/inventory?tab=pick-lists&pickListView=deleted");
}

export async function markPickListReadyForDispatch(formData: FormData): Promise<void> {
  const pickListId = formData.get("pickListId");
  if (typeof pickListId !== "string" || !pickListId) {
    redirect("/inventory?tab=pick-lists&pickListError=invalid_pick_list");
  }

  // Kept as a compatibility action for older rendered forms/bookmarks. The
  // old implementation changed allocated -> picked directly, which bypassed
  // the approval gate. Approval now owns that transition.
  redirect(`/pick-lists/${pickListId}/pick`);
}

function cycleCountRedirect(result: { ok: boolean; sessionId?: string; reason?: string }): never {
  const params = new URLSearchParams({ tab: "stock-count" });
  if (result.sessionId) params.set("count", result.sessionId);
  if (!result.ok) params.set("error", result.reason ?? "cycle_count_failed");
  redirect(`/inventory?${params.toString()}`);
}

export async function createCycleCountAction(formData: FormData): Promise<void> {
  cycleCountRedirect(await createCycleCount(await createPageResolver(), String(formData.get("locationId") ?? ""), randomUUID()));
}

export async function recordCycleCountAction(formData: FormData): Promise<void> {
  const cartonValue = formData.get("countedCartons");
  cycleCountRedirect(await recordCycleCount(await createPageResolver(), String(formData.get("sessionId") ?? ""), String(formData.get("lineId") ?? ""), Number(formData.get("countedQty") ?? 0), String(formData.get("note") ?? ""), formData.get("zeroConfirmed") === "yes", undefined, cartonValue === null ? undefined : Number(cartonValue)));
}

export async function submitCycleCountAction(formData: FormData): Promise<void> {
  cycleCountRedirect(await submitCycleCount(await createPageResolver(), String(formData.get("sessionId") ?? ""), formData.get("missingLinesConfirmed") === "yes"));
}

export async function approveCycleCountAction(formData: FormData): Promise<void> {
  cycleCountRedirect(await approveCycleCount(await createPageResolver(), String(formData.get("sessionId") ?? "")));
}

export async function rejectCycleCountAction(formData: FormData): Promise<void> {
  cycleCountRedirect(await rejectCycleCount(await createPageResolver(), String(formData.get("sessionId") ?? ""), String(formData.get("reason") ?? "")));
}

export async function requestCycleCountRecountAction(formData: FormData): Promise<void> {
  cycleCountRedirect(await requestCycleCountRecount(
    await createPageResolver(),
    String(formData.get("sessionId") ?? ""),
    String(formData.get("lineId") ?? ""),
    String(formData.get("reason") ?? ""),
  ));
}

export async function postCycleCountAction(formData: FormData): Promise<void> {
  cycleCountRedirect(await postCycleCount(await createPageResolver(), String(formData.get("sessionId") ?? "")));
}

export async function lookupPalletForCycleCount(sessionId: string, rawPalletId: string) {
  const palletId = rawPalletId.trim();
  if (!sessionId || !palletId || palletId.length > 100) return { ok: false as const, reason: "invalid_scan" as const };
  const permission = await requirePermission(await createPageResolver(), "cycle_count.count");
  if (permission.kind !== "authorized") return { ok: false as const, reason: "forbidden" as const };
  const session = await getCycleCountSession(db, sessionId);
  if (!session || !["counting", "rejected"].includes(session.session.status)) return { ok: false as const, reason: "session_unavailable" as const };
  const pallet = await getPalletMonitoringDetail(db, palletId);
  if (!pallet) {
    await db.insert(cycleCountEvents).values({ sessionId, eventType: "unidentified_pallet", rawValue: palletId, note: "No active pallet matched the scanned Pallet ID.", actorUserId: permission.context.userId });
    return { ok: false as const, reason: "not_found" as const };
  }
  const palletLines = session.lines.filter((line) => line.palletId === palletId);
  if (palletLines.length === 0) {
    const locations = pallet.currentLocations.map((location) => location.label ?? "Unlabelled location");
    const isAtCountLocation = pallet.currentLocations.some((location) => location.id === session.session.locationId);
    await db.insert(cycleCountEvents).values({ sessionId, eventType: isAtCountLocation ? "unidentified_pallet" : "location_mismatch", rawValue: palletId, note: isAtCountLocation ? "Pallet is at the count location but has no matching snapshot line." : `Pallet is currently assigned to ${locations.join(", ") || "no active location"}.`, actorUserId: permission.context.userId });
    return { ok: false as const, reason: isAtCountLocation ? "unidentified_pallet" as const : "location_mismatch" as const, locations, palletId };
  }
  if (session.events.some((event: { eventType: string; rawValue: string | null }) => event.eventType === "pallet_scan" && event.rawValue === palletId) || palletLines.every((line) => line.status !== "uncounted")) {
    await db.insert(cycleCountEvents).values({ sessionId, lineId: palletLines[0].id, eventType: "duplicate_scan", rawValue: palletId, actorUserId: permission.context.userId });
    return { ok: false as const, reason: "duplicate" as const, palletId };
  }
  await db.insert(cycleCountEvents).values({ sessionId, lineId: palletLines[0].id, eventType: "pallet_scan", rawValue: palletId, actorUserId: permission.context.userId });
  return { ok: true as const, palletId, locationLabel: session.session.locationLabel, lineIds: palletLines.map((line) => line.id) };
}
