import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Package, Truck } from "@/components/ui/icons";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getPickList, getPalletPickBoard } from "@/lib/db/queries/withdrawals";
import { recordCanonicalPalletPick } from "@/lib/actions/canonical-pallet-pick-dispatch";
import { pausePickList, resumePickList } from "@/lib/actions/pick-list-lifecycle";
import { PalletPickPanel, type PalletPickObservation } from "../_components/PalletPickPanel";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";

export default async function PalletPickPage({ params, searchParams }: { params: Promise<{ pickListId: string }>; searchParams: Promise<{ result?: string }> }) {
  const { pickListId } = await params;
  const { result: lifecycleResult } = await searchParams;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") notFound();
  const list = await getPickList(db, pickListId);
  if (!list) notFound();
  if (list.status === "allocated") redirect(`/pick-lists/${pickListId}/pick`);
  if (list.status === "dispatched") redirect("/outgoing");
  if (list.status !== "picked") notFound();
  const board = await getPalletPickBoard(db, pickListId);
  const remainingAtSource = (entry: (typeof board)[number]) => Math.max(0, entry.allocatedCartons - entry.pickedCartons - entry.releasedCartons);
  const open = board.filter((entry) => (entry.status === "reserved" || entry.status === "partially_picked" || entry.status === "short") && remainingAtSource(entry) > 0);
  const unresolved = board.some((entry) => entry.status === "short" && remainingAtSource(entry) > 0);
  const readiness = evaluatePalletPickReadiness(board.map((entry) => ({ pickListItemId: entry.pickListItemId, itemCode: entry.customerItemCode, itemName: entry.itemName, palletId: entry.palletId, status: entry.status, reservedCartons: entry.allocatedCartons, pickedCartons: entry.pickedCartons, releasedCartons: entry.releasedCartons, reservedUnits: entry.allocatedUnits, pickedUnits: entry.pickedUnits })), [...new Map(board.map((entry) => [entry.pickListItemId, { id: entry.pickListItemId, itemCode: entry.customerItemCode, qty: entry.demandQty }])).values()]);
  const allPicked = readiness.ready;

  async function confirmPick(observation: PalletPickObservation) {
    "use server";
    const result = await recordCanonicalPalletPick(await createPageResolver(), { pickListId, ...observation });
    if (result.ok) return { ok: true as const, pickedCartons: result.pickedCartons, remainingDemand: result.remainingDemand };
    return result;
  }

  async function handlePause(formData: FormData) {
    "use server";
    const result = await pausePickList(await createPageResolver(), pickListId, String(formData.get("reason") ?? ""));
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick/pallets?result=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick/pallets?result=paused`);
  }

  async function handleResume() {
    "use server";
    const result = await resumePickList(await createPageResolver(), pickListId);
    if (!result.ok) redirect(`/pick-lists/${pickListId}/pick/pallets?result=${encodeURIComponent(result.code)}`);
    redirect(`/pick-lists/${pickListId}/pick/pallets?result=resumed`);
  }

  if (list.pausedAt) return <main data-surface="floor" className="mx-auto flex min-h-screen w-full max-w-4xl flex-col bg-surface-white px-4 py-5 pb-28 text-on-surface sm:px-6">
    <Link href={`/pick-lists/${pickListId}/pick`} className="inline-flex min-h-12 w-fit items-center gap-2 rounded-lg px-2 font-label text-body-md font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy"><ArrowLeft size={18} aria-hidden="true" />Pick list review</Link>
    {lifecycleResult && <p role={lifecycleResult === "paused" || lifecycleResult === "resumed" ? "status" : "alert"} className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-light-grey/50 p-3 font-body text-body-md">{lifecycleResult === "paused" ? "Pick list paused. Reservations remain held. Resume the list to continue; cancellation requires a supervisor recount and reconciliation." : lifecycleResult === "resumed" ? "Pick list resumed. Source allocations were rechecked before work continued." : `The pick list could not continue (${lifecycleResult}). Review the current status or ask a supervisor.`}</p>}
    <section role="status" className="mt-5 rounded-2xl border border-status-pending/40 bg-status-pending/10 p-5"><h1 className="font-heading text-headline-lg font-bold">Pick list paused</h1><p className="mt-2 font-body text-body-md">Reservations remain held while work is paused.</p><p className="mt-2 font-body text-body-md"><strong>Reason:</strong> {list.pauseReason || "No reason recorded"}</p><p className="mt-1 font-body text-body-sm text-text-grey">Paused {list.pausedAt.toLocaleString()} · {list.pausedPhase || "pick work"}</p><form action={handleResume} className="mt-5"><button className="min-h-14 w-full rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Resume pick list</button></form></section>
  </main>;

  return <main data-surface="floor" className="mx-auto flex min-h-screen w-full max-w-4xl flex-col bg-surface-white px-4 py-5 pb-28 text-on-surface sm:px-6">
    <Link href={`/pick-lists/${pickListId}/pick`} className="inline-flex min-h-12 w-fit items-center gap-2 rounded-lg px-2 font-label text-body-md font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy"><ArrowLeft size={18} aria-hidden="true" />Pick list review</Link>
    {lifecycleResult && <p role={lifecycleResult === "paused" || lifecycleResult === "resumed" ? "status" : "alert"} className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-light-grey/50 p-3 font-body text-body-md">{lifecycleResult === "paused" ? "Pick list paused. Reservations remain held. Resume the list to continue; cancellation requires a supervisor recount and reconciliation." : lifecycleResult === "resumed" ? "Pick list resumed. Source allocations were rechecked before work continued." : `The pick list could not continue (${lifecycleResult}). Review the current status or ask a supervisor.`}</p>}
    <header className="mt-3 border-b border-outline-variant/40 pb-4"><h1 className="font-heading text-headline-lg font-bold">Pick by source pallet</h1><p className="mt-1 font-mono text-body-md">{list.pickListNumber}</p><p className="mt-2 max-w-2xl font-body text-body-md text-text-grey">Follow the frozen customer item code demand and FIFO/FEFO checklist. Use the listed location and source Pallet ID to find each quantity; record the whole cartons physically picked. No scan is required during picking.</p></header>
    {unresolved && <section role="alert" className="mt-5 rounded-xl border border-status-held/40 bg-status-held/10 p-4"><h2 className="font-label text-body-md font-bold">Picking exception needs resolution</h2><p className="mt-1 font-body text-body-md">The observed quantity or condition did not match a source allocation. Dispatch remains blocked. A supervisor must approve another eligible pallet or record an authorized disposition.</p></section>}
    <form action={handlePause} className="mt-5 rounded-xl border border-outline-variant/50 bg-surface-white p-4"><label className="block font-label text-label-sm font-semibold">Pause reason<textarea name="reason" required maxLength={1000} className="mt-2 min-h-20 w-full rounded-xl border border-outline-variant bg-surface-white p-3 font-body text-body-md focus-visible:outline-2 focus-visible:outline-brand-navy" /></label><button className="mt-3 min-h-12 w-full rounded-xl border border-outline-variant px-4 font-label text-body-md font-semibold focus-visible:outline-2 focus-visible:outline-brand-navy">Pause pick list</button></form>
    <section className="mt-5"><PalletPickPanel allocations={open} onConfirmPick={confirmPick} /></section>
    {allPicked && <section className="sticky bottom-0 mt-5 rounded-xl border border-status-available/40 bg-surface-white p-4 shadow-elevation-1"><p className="font-body text-body-md">All assigned pallet quantities are recorded. Continue to outbound pallet manifest creation and dispatch verification.</p><Link href={`/pick-lists/${pickListId}/dispatch`} className="mt-3 inline-flex min-h-16 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"><Package size={20} aria-hidden="true" />Build outbound pallet manifest <Truck size={18} aria-hidden="true" /></Link></section>}
  </main>;
}
