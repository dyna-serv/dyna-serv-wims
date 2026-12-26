"use server";

import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction, type RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { evaluateExpiry, validateExpiryAcknowledgement, expiryReviewKey, type ExpiryAcknowledgementInput, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";
import { createHash } from "node:crypto";
import { classifyReceivingPlacementDatabaseError, postgresErrorDetails } from "./receiving-pallet-error";
import { normalisePalletId } from "@/lib/receiving/loop-rules";
import { closeFullyReceivedWrr } from "@/lib/receiving/wrr-completion";
import { packReceivingCartons, receivingPalletFootprintFits } from "@/lib/receiving/pallet-capacity";
import { displayLocationLabel } from "@/lib/location-map/label";

const deps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
const simulationMode = process.env.RECEIVING_SIMULATION_MODE === "true"
  && process.env.NODE_ENV !== "production"
  && process.env.VERCEL_ENV !== "production";
type Row = Record<string, unknown>;
type Tx = { execute(statement: unknown): Promise<unknown> };

function query(sql: string, params: unknown[] = []) { return { sql, params }; }

async function runRows(tx: Tx, sql: string, params: unknown[] = []): Promise<Row[]> {
  return rows(await tx.execute(query(sql, params)));
}

function rows(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? value as Row[] : [];
}

export type PalletDraftContentInput = {
  wrrItemId: string;
  itemId: string;
  lotNumber: string;
  ipNumber?: string | null;
  cartonCount: number;
};
export type PalletMeasurementInput = { lengthCm: number | null; widthCm: number | null; heightCm: number | null; weightKg: number | null };

export type SaveReceivingPalletDraftResult =
  | { ok: true; replayed: boolean; draftId: string; palletId: string; contents: Array<PalletDraftContentInput & { quantity: number; spq: number }> }
  | { ok: false; code: "forbidden" | "network_restricted" | "invalid_input" | "capacity_exceeded" | "not_found" | "invalid_status" | "item_not_enrolled" | "lot_mismatch" | "over_quantity" | "idempotency_conflict" | "save_failed" };

type ReceivingPalletCommitFailureCode =
  | "forbidden"
  | "network_restricted"
  | "invalid_input"
  | "pallet_scan_required"
  | "pallet_scan_mismatch"
  | "placement_required"
  | "placement_mismatch"
  | "not_found"
  | "invalid_status"
  | "location_unavailable"
  | "location_occupied"
  | "pallet_count_exceeded"
  | "schema_outdated"
  | "capacity_exceeded"
  | "over_quantity"
  | "allocation_mismatch"
  | "item_not_enrolled"
  | "expiry_blocked"
  | "expiry_acknowledgement_required"
  | "idempotency_conflict"
  | "commit_failed";

export type ReceivingPalletCommitResult =
  | { ok: true; replayed: boolean; palletId: string; locationLabel: string; cartons: number; units: number; inspection: boolean }
  | { ok: false; code: Exclude<ReceivingPalletCommitFailureCode, "expiry_acknowledgement_required">; reference?: string }
  | { ok: false; code: "expiry_acknowledgement_required"; reviewKey: string; reference?: string };

export type ReceivingPalletAllocationInput = {
  draftContentId: string;
  locationId: string;
  cartonCount: number;
};

export type SaveReceivingPalletAllocationsResult =
  | { ok: true; allocations: Array<{ draftContentId: string; locationLabel: string; cartonCount: number }> }
  | { ok: false; code: "forbidden" | "network_restricted" | "invalid_input" | "not_found" | "invalid_status" | "allocation_mismatch" | "location_unavailable" | "location_occupied" | "capacity_exceeded" | "pallet_count_exceeded" | "schema_outdated" | "save_failed" };

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed).digest("hex").slice(0,32).split("");
  hex[12] = "5";
  hex[16] = ((parseInt(hex[16],16) & 3) | 8).toString(16);
  const value = hex.join("");
  return `${value.slice(0,8)}-${value.slice(8,12)}-${value.slice(12,16)}-${value.slice(16,20)}-${value.slice(20)}`;
}

export type SplitReceivingPalletResult = { ok:true; firstDraftId:string; secondDraftId:string; palletIds:[string,string]; replayed:boolean } | { ok:false; code:"forbidden"|"network_restricted"|"invalid_input"|"not_found"|"invalid_status"|"split_mismatch"|"split_failed" };
export type ReleaseReceivingPalletDraftResult = { ok: true } | { ok: false; code: "forbidden" | "network_restricted" | "invalid_input" | "not_found" | "invalid_status" | "release_failed" };

export type FinalizeMixedPalletWrrResult = {ok:true;replayed:boolean;lines:number;expectedCartons:number;receivedCartons:number;missingCartons:number}|{ok:false;code:"forbidden"|"network_restricted"|"invalid_input"|"not_found"|"invalid_status"|"pending_pallets"|"over_quantity"|"legacy_receiving_in_progress"|"finalize_failed"};

/** Reconcile all committed pallet cartons to WRR totals and close every line. */
export async function finalizeMixedPalletWrr(
  resolver:RequestAuthorizationResolver,
  input:{wrrId:string;presenceAttested:boolean},
  rlsDeps:RlsTransactionDeps=deps,
):Promise<FinalizeMixedPalletWrrResult>{
  const permission=await requirePermission(resolver,"receiving.confirm");
  if(permission.kind!=="authorized") return {ok:false,code:"forbidden"};
  if(!simulationMode && !(await verifyFloorNetworkAccess()).allowed) return {ok:false,code:"network_restricted"};
  if(!/^[0-9a-f-]{36}$/i.test(input?.wrrId??"") || input.presenceAttested!==true) return {ok:false,code:"invalid_input"};
  try{
    const result=await withRlsTransaction(rlsDeps,async(txRaw,session)=>{
      const tx=txRaw as Tx;
      const wrr=(await runRows(tx,"SELECT id,status FROM public.wrr_documents WHERE id=$1 FOR UPDATE",[input.wrrId]))[0];
      if(!wrr) return {ok:false as const,code:"not_found" as const};
      if(wrr.status==="confirmed"){
        const sums=await runRows(tx,"SELECT COALESCE(sum(COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))),0)::int expected,COALESCE(sum(wi.scanned_qty),0)::int received,count(*)::int lines FROM public.wrr_items wi LEFT JOIN public.items i ON i.id=wi.item_id WHERE wi.wrr_id=$1",[input.wrrId]);
        const s=sums[0]??{}; return {ok:true as const,replayed:true,lines:Number(s.lines),expectedCartons:Number(s.expected),receivedCartons:Number(s.received),missingCartons:Math.max(0,Number(s.expected)-Number(s.received))};
      }
      if(wrr.status!=="receiving_in_progress") return {ok:false as const,code:"invalid_status" as const};
      if((await runRows(tx,"SELECT 1 FROM public.receiving_pallet_drafts WHERE wrr_id=$1 AND status='staged' LIMIT 1",[input.wrrId])).length) return {ok:false as const,code:"pending_pallets" as const};
      if((await runRows(tx,"SELECT 1 FROM public.receiving_pallet_scans s JOIN public.wrr_items wi ON wi.id=s.wrr_item_id WHERE wi.wrr_id=$1 AND s.status='staged' LIMIT 1",[input.wrrId])).length) return {ok:false as const,code:"legacy_receiving_in_progress" as const};
      const lines=await runRows(tx,`SELECT wi.id,wi.expected_qty,wi.expected_carton_count,i.spq,wi.scanned_qty,
          COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id=wi.id),0)::int received,
          EXISTS(SELECT 1 FROM public.pallet_contents pc JOIN public.inspection_cases ic ON ic.lot_id=pc.lot_id WHERE pc.wrr_item_id=wi.id AND ic.status IN ('open','failed')) inspection
        FROM public.wrr_items wi LEFT JOIN public.items i ON i.id=wi.item_id WHERE wi.wrr_id=$1 ORDER BY wi.id FOR UPDATE OF wi`,[input.wrrId]);
      if(!lines.length) return {ok:false as const,code:"invalid_status" as const};
      let expectedTotal=0,receivedTotal=0;
      for(const line of lines){
        const spq=Number(line.spq??0); const expected=line.expected_carton_count==null?Number(line.expected_qty)/spq:Number(line.expected_carton_count);
        const received=Number(line.received);
        if(!Number.isSafeInteger(expected)||expected<1||received>expected||received<Number(line.scanned_qty)) return {ok:false as const,code:"over_quantity" as const};
        expectedTotal+=expected; receivedTotal+=received;
      }
      const committedAt=new Date();
      for(const line of lines){
        const spq=Number(line.spq); const expected=line.expected_carton_count==null?Number(line.expected_qty)/spq:Number(line.expected_carton_count); const received=Number(line.received);
        if(received<expected) await runRows(tx,`INSERT INTO public.receiving_discrepancies (wrr_id,wrr_item_id,expected_cartons,received_cartons,missing_cartons)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT (wrr_item_id) DO UPDATE SET expected_cartons=EXCLUDED.expected_cartons,received_cartons=EXCLUDED.received_cartons,missing_cartons=EXCLUDED.missing_cartons,updated_at=now()`,[input.wrrId,line.id,expected,received,expected-received]);
        await runRows(tx,"UPDATE public.wrr_items SET committed_at=$2,scanned_qty=$3,disposition=$4 WHERE id=$1 AND committed_at IS NULL",[line.id,committedAt,received,line.inspection?"inspect":"store"]);
      }
      const confirmed=await runRows(tx,"UPDATE public.wrr_documents SET status='confirmed',confirmed_at=now(),confirmed_by_user_id=$2,updated_at=now() WHERE id=$1 AND status='receiving_in_progress' RETURNING id",[input.wrrId,session.userId]);
      if(!confirmed.length) return {ok:false as const,code:"invalid_status" as const};
      return {ok:true as const,replayed:false,lines:lines.length,expectedCartons:expectedTotal,receivedCartons:receivedTotal,missingCartons:expectedTotal-receivedTotal};
    });
    if(result.kind==="unauthenticated") return {ok:false,code:"forbidden"};
    return result.value;
  }catch(error){
    const databaseError = error as { code?: string; constraint?: string; detail?: string; cause?: { code?: string; constraint?: string; detail?: string } };
    console.error("Mixed-pallet WRR reconciliation failed",{
      wrrId: input.wrrId,
      code: databaseError.code ?? databaseError.cause?.code,
      constraint: databaseError.constraint ?? databaseError.cause?.constraint,
      detail: databaseError.detail ?? databaseError.cause?.detail,
      message:error instanceof Error?error.message:"unknown",
    });
    return {ok:false,code:"finalize_failed"};
  }
}

/** Retire one staged label and create two conserved child pallet identities. */
export async function splitReceivingPalletDraft(
  resolver: RequestAuthorizationResolver,
  input: { draftId:string; requestId:string; firstCartons:Array<{wrrItemId:string;lotNumber:string;cartonCount:number}> },
  rlsDeps: RlsTransactionDeps = deps,
): Promise<SplitReceivingPalletResult> {
  const splitPermission = await requirePermission(resolver,"pallets.split");
  const receivePermission = await requirePermission(resolver,"receiving.confirm");
  if (splitPermission.kind !== "authorized" || receivePermission.kind !== "authorized") return {ok:false,code:"forbidden"};
  if (!simulationMode && !(await verifyFloorNetworkAccess()).allowed) return {ok:false,code:"network_restricted"};
  if (!/^[0-9a-f-]{36}$/i.test(input?.draftId ?? "") || !/^[0-9a-f-]{36}$/i.test(input?.requestId ?? "") || !Array.isArray(input.firstCartons)) return {ok:false,code:"invalid_input"};
  try {
    const result = await withRlsTransaction(rlsDeps,async(txRaw,session)=>{
      const tx=txRaw as Tx;
      const parent=(await runRows(tx,"SELECT d.id,d.wrr_id,d.status,w.status AS wrr_status FROM public.receiving_pallet_drafts d JOIN public.wrr_documents w ON w.id=d.wrr_id WHERE d.id=$1 FOR UPDATE OF d,w",[input.draftId]))[0];
      if(!parent) return {ok:false as const,code:"not_found" as const};
      const childKeys=[stableUuid(`${input.draftId}:${input.requestId}:first`),stableUuid(`${input.draftId}:${input.requestId}:second`)];
      const prior=await runRows(tx,"SELECT id,pallet_id FROM public.receiving_pallet_drafts WHERE wrr_id=$1 AND client_request_id=ANY($2::uuid[]) ORDER BY array_position($2::uuid[],client_request_id)",[parent.wrr_id,childKeys]);
      if(prior.length===2) return {ok:true as const,firstDraftId:String(prior[0].id),secondDraftId:String(prior[1].id),palletIds:[String(prior[0].pallet_id),String(prior[1].pallet_id)] as [string,string],replayed:true};
      if(parent.wrr_status!=="receiving_in_progress") return {ok:false as const,code:"invalid_status" as const};
      if(parent.status!=="staged") return {ok:false as const,code:"invalid_status" as const};
      if(prior.length) throw new Error("split_partial_children");
      const source=await runRows(tx,"SELECT wrr_item_id,item_id,lot_number,ip_number,carton_count,spq_snapshot FROM public.receiving_pallet_draft_contents WHERE draft_id=$1 ORDER BY wrr_item_id,lot_number",[input.draftId]);
      if(!source.length) return {ok:false as const,code:"invalid_status" as const};
      if(input.firstCartons.length!==source.length) return {ok:false as const,code:"split_mismatch" as const};
      const leftByKey=new Map(input.firstCartons.map(row=>[`${row.wrrItemId}|${row.lotNumber}`,row.cartonCount]));
      if(leftByKey.size!==source.length || source.some(row=>{
        const left=leftByKey.get(`${row.wrr_item_id}|${row.lot_number}`);
        return !Number.isSafeInteger(left)||Number(left)<0||Number(left)>Number(row.carton_count);
      })) return {ok:false as const,code:"split_mismatch" as const};
      const leftTotal=source.reduce((sum,row)=>sum+Number(leftByKey.get(`${row.wrr_item_id}|${row.lot_number}`)),0);
      const totalCartons=source.reduce((sum,row)=>sum+Number(row.carton_count),0);
      if(leftTotal<1||leftTotal>=totalCartons) return {ok:false as const,code:"split_mismatch" as const};
      const issued=[String((await runRows(tx,"SELECT public.issue_pallet_id() AS id"))[0]?.id??""),String((await runRows(tx,"SELECT public.issue_pallet_id() AS id"))[0]?.id??"")];
      if(issued.some(id=>!id)) throw new Error("split_id_unavailable");
      const childIds:string[]=[];
      for(let i=0;i<2;i++){
        const child=(await runRows(tx,"INSERT INTO public.receiving_pallet_drafts (wrr_id,pallet_id,client_request_id,created_by) VALUES ($1,$2,$3,$4) RETURNING id",[parent.wrr_id,issued[i],childKeys[i],session.userId]))[0];
        childIds.push(String(child.id));
      }
      for(const row of source){
        const left=Number(leftByKey.get(`${row.wrr_item_id}|${row.lot_number}`));
        const counts=[left,Number(row.carton_count)-left];
        for(let i=0;i<2;i++) if(counts[i]>0) await runRows(tx,"INSERT INTO public.receiving_pallet_draft_contents (draft_id,wrr_item_id,item_id,lot_number,ip_number,carton_count,quantity,spq_snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",[childIds[i],row.wrr_item_id,row.item_id,row.lot_number,row.ip_number,counts[i],counts[i]*Number(row.spq_snapshot),row.spq_snapshot]);
      }
      await runRows(tx,"INSERT INTO public.receiving_pallet_draft_splits (parent_draft_id,first_child_draft_id,second_child_draft_id,request_id,split_by) VALUES ($1,$2,$3,$4,$5)",[input.draftId,childIds[0],childIds[1],input.requestId,session.userId]);
      await runRows(tx,"UPDATE public.receiving_pallet_drafts SET status='cancelled',updated_at=now() WHERE id=$1",[input.draftId]);
      return {ok:true as const,firstDraftId:childIds[0],secondDraftId:childIds[1],palletIds:issued as [string,string],replayed:false};
    });
    if(result.kind==="unauthenticated") return {ok:false,code:"forbidden"};
    return result.value;
  }catch(error){
    console.error("Receiving pallet split failed",{message:error instanceof Error?error.message:"unknown"});
    return {ok:false,code:"split_failed"};
  }
}

/** Cancel one staged label without posting inventory. Its carton allocation is
 * immediately available to the next pallet because active-allocation queries
 * only include staged and committed drafts. Contents remain for audit history. */
export async function releaseReceivingPalletDraft(
  resolver: RequestAuthorizationResolver,
  input: { draftId: string },
  rlsDeps: RlsTransactionDeps = deps,
): Promise<ReleaseReceivingPalletDraftResult> {
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!simulationMode && !(await verifyFloorNetworkAccess()).allowed) return { ok: false, code: "network_restricted" };
  if (!/^[0-9a-f-]{36}$/i.test(input?.draftId ?? "")) return { ok: false, code: "invalid_input" };
  try {
    const result = await withRlsTransaction(rlsDeps, async (txRaw, session) => {
      const tx = txRaw as Tx;
      const draft = (await runRows(tx, `SELECT d.id, d.status, w.status AS wrr_status
        FROM public.receiving_pallet_drafts d
        JOIN public.wrr_documents w ON w.id = d.wrr_id
        WHERE d.id = $1 FOR UPDATE OF d, w`, [input.draftId]))[0];
      if (!draft) return { ok: false as const, code: "not_found" as const };
      if (draft.wrr_status !== "receiving_in_progress" || draft.status !== "staged") return { ok: false as const, code: "invalid_status" as const };
      await runRows(tx, "DELETE FROM public.receiving_pallet_draft_allocations WHERE draft_id=$1", [input.draftId]);
      await runRows(tx, "INSERT INTO public.receiving_pallet_draft_releases (draft_id,released_by) VALUES ($1,$2)", [input.draftId, session.userId]);
      await runRows(tx, "UPDATE public.receiving_pallet_drafts SET status='cancelled', updated_at=now() WHERE id=$1 AND status='staged'", [input.draftId]);
      return { ok: true as const };
    });
    if (result.kind === "unauthenticated") return { ok: false, code: "forbidden" };
    return result.value;
  } catch (error) {
    console.error("Receiving pallet draft release failed", { draftId: input.draftId, message: error instanceof Error ? error.message : "unknown" });
    return { ok: false, code: "release_failed" };
  }
}

/** Scan a destination once, then atomically post one physical mixed pallet.
 * All pallet contents, lots, stock balances and ledger rows share
 * the transaction; a retry returns the saved result. */
export async function commitReceivingPalletDraft(
  resolver: RequestAuthorizationResolver,
  input: { draftId: string; scannedPalletId: string; idempotencyKey: string; placementConfirmed: boolean; verifiedAllocations: Array<{ draftContentId: string; locationId: string; locationLabel: string; cartonCount: number }>; expiryAcknowledgement?: ExpiryAcknowledgementInput },
  rlsDeps: RlsTransactionDeps = deps,
): Promise<ReceivingPalletCommitResult> {
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!simulationMode && !(await verifyFloorNetworkAccess()).allowed) return { ok: false, code: "network_restricted" };
  const scannedPalletId = typeof input?.scannedPalletId === "string" ? normalisePalletId(input.scannedPalletId).slice(0, 100) : "";
  if (!/^[0-9a-f-]{36}$/i.test(input?.draftId ?? "") || !/^[0-9a-f-]{36}$/i.test(input?.idempotencyKey ?? "")) return { ok: false, code: "invalid_input" };
  if (!scannedPalletId) return { ok: false, code: "pallet_scan_required" };
  if (input.placementConfirmed !== true) return { ok: false, code: "placement_required" };
  if (!Array.isArray(input.verifiedAllocations) || input.verifiedAllocations.length < 1 || input.verifiedAllocations.length > 200
    || input.verifiedAllocations.some((row) => !row || !/^[0-9a-f-]{36}$/i.test(row.draftContentId)
      || !/^[0-9a-f-]{36}$/i.test(row.locationId) || typeof row.locationLabel !== "string" || !row.locationLabel.trim()
      || !Number.isSafeInteger(row.cartonCount) || row.cartonCount < 1)) return { ok: false, code: "placement_mismatch" };
  const quarantine = false;
  try {
    const result = await withRlsTransaction(rlsDeps, async (txRaw, session) => {
      const tx = txRaw as Tx;
      const access = (await runRows(tx, "SELECT rbac_internal.has_permission('receiving', 'view', 'global') AS can_view, rbac_internal.has_permission('items', 'read', 'global') AS can_read_items"))[0];
      if (access?.can_view !== true || access?.can_read_items !== true) return { ok: false as const, code: "forbidden" as const };

      const draft = (await runRows(tx, `SELECT d.id, d.wrr_id, d.pallet_id, d.status, d.external_reference,
          w.vendor_party_id, w.flow_type, w.status AS wrr_status, w.peza_number, w.commercial_invoice_no, w.ip_number
        FROM public.receiving_pallet_drafts d JOIN public.wrr_documents w ON w.id=d.wrr_id
        WHERE d.id=$1 FOR UPDATE OF d`, [input.draftId]))[0];
      if (!draft) return { ok: false as const, code: "not_found" as const };
      if (scannedPalletId !== normalisePalletId(String(draft.pallet_id))) return { ok: false as const, code: "pallet_scan_mismatch" as const };
      const previous = (await runRows(tx, "SELECT idempotency_key, result FROM public.receiving_pallet_commits WHERE draft_id=$1", [input.draftId]))[0];
      if (previous) {
        if (previous.idempotency_key !== input.idempotencyKey) return { ok: false as const, code: "idempotency_conflict" as const };
        const saved = previous.result as Record<string, unknown>;
        return { ok: true as const, replayed: true, palletId: String(saved.palletId), locationLabel: displayLocationLabel(String(saved.locationLabel)) ?? String(saved.locationLabel), cartons: Number(saved.cartons), units: Number(saved.units), inspection: saved.inspection === true };
      }
      if (draft.status !== "staged") return { ok: false as const, code: "invalid_status" as const };
      // A confirmed WRR cannot be locked by the receiving UPDATE policy.
      // Lock it only for a new commit, after the immutable retry result above.
      const currentWrr = (await runRows(tx, "SELECT status FROM public.wrr_documents WHERE id=$1 FOR UPDATE", [draft.wrr_id]))[0];
      if (currentWrr?.status !== "receiving_in_progress") return { ok: false as const, code: "invalid_status" as const };

      const savedAllocations = await runRows(tx, `SELECT a.id, a.draft_content_id, a.wrr_item_id, a.item_id,
          a.item_code, a.lot_number, a.location_id, a.carton_count, a.quantity, a.spq_snapshot, a.unit_cbm,
          l.label, l.location_type, l.is_active, l.max_cbm_capacity,l.max_weight_kg,l.max_stack_height_cm,l.length_cm,l.width_cm
        FROM public.receiving_pallet_draft_allocations a
        JOIN public.locations l ON l.id=a.location_id
        WHERE a.draft_id=$1 ORDER BY a.draft_content_id,a.location_id FOR UPDATE OF a,l`, [input.draftId]);
      if (!savedAllocations.length) return { ok: false as const, code: "allocation_mismatch" as const };
      if (savedAllocations.length !== input.verifiedAllocations.length) return { ok: false as const, code: "placement_mismatch" as const };
      const verifiedKeys = new Set<string>();
      for (const verified of input.verifiedAllocations) {
        const key = `${verified.draftContentId}|${verified.locationId}`;
        if (verifiedKeys.has(key)) return { ok: false as const, code: "placement_mismatch" as const };
        verifiedKeys.add(key);
        const expected = savedAllocations.find((row) => String(row.draft_content_id) === verified.draftContentId
          && String(row.location_id) === verified.locationId);
        if (!expected || (displayLocationLabel(String(expected.label)) ?? String(expected.label).trim()) !== verified.locationLabel.trim()
          || Number(expected.carton_count) !== verified.cartonCount) return { ok: false as const, code: "placement_mismatch" as const };
      }
      if (savedAllocations.some((a) => a.is_active !== true || a.location_type !== "storage")) return { ok: false as const, code: "location_unavailable" as const };
      const allocationLocations = [...new Map(savedAllocations.map((a) => [String(a.location_id), a])).values()];
      const inspection = false;
      const contents = await runRows(tx, `SELECT c.id, c.wrr_item_id, c.item_id, c.lot_number, c.ip_number, c.carton_count, c.quantity,
          c.spq_snapshot, wi.expected_qty, wi.expected_carton_count, wi.scanned_qty, wi.lot_number AS expected_lot,
          wi.manufacture_date, wi.expiry_date, wi.committed_at,
          COALESCE(c.unit_cbm_snapshot, wi.unit_cbm, i.volume_cbm) AS unit_cbm,
          COALESCE(c.unit_weight_kg_snapshot, i.weight_kg) AS weight_kg,
          i.name, i.code, i.spq, i.is_active, iol.party_id AS organization_party_id, i.is_perishable, i.expiry_policy,
          i.expiry_policy_version, i.scan_mode,i.length_cm,i.width_cm,i.height_cm,i.boxes_per_pallet
        FROM public.receiving_pallet_draft_contents c
        JOIN public.wrr_items wi ON wi.id=c.wrr_item_id
        JOIN public.items i ON i.id=c.item_id
        LEFT JOIN public.item_organization_links iol ON iol.item_id=i.id
        WHERE c.draft_id=$1 ORDER BY c.wrr_item_id,c.lot_number FOR UPDATE OF wi`, [input.draftId]);
      if (!contents.length) return { ok: false as const, code: "invalid_status" as const };
      if (contents.some((c) => c.committed_at != null || c.is_active !== true || c.organization_party_id !== draft.vendor_party_id || Number(c.spq) !== Number(c.spq_snapshot) || (c.expected_lot && c.expected_lot !== c.lot_number))) return { ok: false as const, code: "item_not_enrolled" as const };

      const capacity = packReceivingCartons(contents.map((content) => ({
        itemCode: String(content.code), cartonCount: Number(content.carton_count),
        lengthCm: content.length_cm == null ? null : Number(content.length_cm),
        widthCm: content.width_cm == null ? null : Number(content.width_cm),
        heightCm: content.height_cm == null ? null : Number(content.height_cm),
        boxesPerPallet: content.boxes_per_pallet == null ? null : Number(content.boxes_per_pallet),
      })));
      if (!capacity.ok) return { ok: false as const, code: "capacity_exceeded" as const };
      const measurements = (await runRows(tx, `SELECT measured_length_cm,measured_width_cm,measured_height_cm,measured_weight_kg,
          COALESCE(measured_weight_kg,estimated_weight_kg) AS weight_kg FROM public.receiving_pallet_drafts WHERE id=$1 FOR UPDATE`, [input.draftId]))[0] ?? {};
      if (measurements.measured_height_cm != null && capacity.stackHeightCm > Number(measurements.measured_height_cm)) return { ok: false as const, code: "capacity_exceeded" as const };
      if (measurements.measured_length_cm != null && measurements.measured_width_cm != null) {
        const measuredL = Number(measurements.measured_length_cm), measuredW = Number(measurements.measured_width_cm);
        if (!receivingPalletFootprintFits(measuredL, measuredW)) return { ok: false as const, code: "capacity_exceeded" as const };
      }

      let totalCartons = 0;
      const draftCartonsByLine=new Map<string,number>();
      for (const c of contents) {
        const expected = c.expected_carton_count == null ? Number(c.expected_qty) / Number(c.spq_snapshot) : Number(c.expected_carton_count);
        if (!Number.isSafeInteger(expected)) return { ok: false as const, code: "item_not_enrolled" as const };
        const counts = (await runRows(tx, `SELECT
            COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id=$1),0)::int AS committed,
            COALESCE((SELECT sum(dc.carton_count) FROM public.receiving_pallet_draft_contents dc JOIN public.receiving_pallet_drafts d ON d.id=dc.draft_id WHERE dc.wrr_item_id=$1 AND d.status='staged' AND d.id<>$2),0)::int AS staged`, [c.wrr_item_id, input.draftId]))[0] ?? {};
        if (Number(counts.committed) < Number(c.scanned_qty)) return { ok: false as const, code: "over_quantity" as const };
        draftCartonsByLine.set(String(c.wrr_item_id),(draftCartonsByLine.get(String(c.wrr_item_id))??0)+Number(c.carton_count));
        const allocated = savedAllocations.filter((a) => String(a.draft_content_id) === String(c.id));
        if (!allocated.length || allocated.reduce((sum, a) => sum + Number(a.carton_count), 0) !== Number(c.carton_count)) return { ok: false as const, code: "allocation_mismatch" as const };
        totalCartons += Number(c.carton_count);
        c._expected_cartons = expected;
      }
      for(const [lineId,draftCartons] of draftCartonsByLine){
        const c=contents.find(row=>String(row.wrr_item_id)===lineId)!;
        const counts=(await runRows(tx,`SELECT
          COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id=$1),0)::int AS committed,
          COALESCE((SELECT sum(dc.carton_count) FROM public.receiving_pallet_draft_contents dc JOIN public.receiving_pallet_drafts d ON d.id=dc.draft_id WHERE dc.wrr_item_id=$1 AND d.status='staged' AND d.id<>$2),0)::int AS staged`,[lineId,input.draftId]))[0]??{};
        if(Number(counts.committed)+Number(counts.staged)+draftCartons>Number(c._expected_cartons)) return {ok:false as const,code:"over_quantity" as const};
      }
      for (const target of allocationLocations) {
        const requested = savedAllocations.filter((a) => String(a.location_id) === String(target.location_id)).reduce((sum, a) => sum + Number(a.carton_count) * Number(a.unit_cbm), 0);
        if (target.length_cm != null && target.width_cm != null) {
          const palletLength = measurements.measured_length_cm == null ? 120 : Number(measurements.measured_length_cm);
          const palletWidth = measurements.measured_width_cm == null ? 100 : Number(measurements.measured_width_cm);
          const locationLength = Number(target.length_cm), locationWidth = Number(target.width_cm);
          const fits = (palletLength <= locationLength && palletWidth <= locationWidth) || (palletWidth <= locationLength && palletLength <= locationWidth);
          if (!fits) return { ok: false as const, code: "capacity_exceeded" as const };
        }
        if (target.max_stack_height_cm != null && capacity.stackHeightCm > Number(target.max_stack_height_cm)) return { ok: false as const, code: "capacity_exceeded" as const };
        if (target.max_weight_kg != null) {
          const targetAllocations = savedAllocations.filter((a) => String(a.location_id) === String(target.location_id));
          const allocatedContents = targetAllocations.map((allocation) => ({
            allocation,
            content: contents.find((candidate) => String(candidate.id) === String(allocation.draft_content_id)),
          }));
          const verifiedWeight = allocatedContents.every(({ content }) => content?.weight_kg != null);
          if (measurements.measured_weight_kg != null && Number(measurements.measured_weight_kg) > Number(target.max_weight_kg)) {
            return { ok: false as const, code: "capacity_exceeded" as const };
          } else if (verifiedWeight) {
            const allocatedWeight = allocatedContents.reduce((sum, { allocation, content }) => sum + Number(allocation.carton_count) * Number(content?.weight_kg), 0);
            if (allocatedWeight > Number(target.max_weight_kg)) return { ok: false as const, code: "capacity_exceeded" as const };
          }
        }
        if (Number(target.max_cbm_capacity) > 0) {
          const occupied = (await runRows(tx, `SELECT
            COALESCE((SELECT sum(pc.carton_count*COALESCE(wi.unit_cbm,0)) FROM public.pallets p LEFT JOIN public.pallet_contents pc ON pc.pallet_id=p.id LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id WHERE p.location_id=$1 AND p.status='active' AND NOT EXISTS (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id)),0)
            + COALESCE((SELECT sum(a.carton_count*a.unit_cbm) FROM public.pallet_location_allocations a JOIN public.pallets p ON p.id=a.pallet_uuid WHERE a.location_id=$1 AND p.status='active'),0)
            + COALESCE((SELECT sum(da.carton_count*da.unit_cbm) FROM public.receiving_pallet_draft_allocations da JOIN public.receiving_pallet_drafts d ON d.id=da.draft_id WHERE da.location_id=$1 AND d.status='staged' AND d.id<>$2),0) AS cbm`, [target.location_id, input.draftId]))[0];
          if (Number(occupied?.cbm ?? 0) + requested > Number(target.max_cbm_capacity) + 1e-9) return { ok: false as const, code: "capacity_exceeded" as const };
        }
      }

      const now = new Date();
      const lotIds = new Map<string, string>();
      const expiryLines: Array<ExpiryReviewLine & {wrrItemId:string;businessDate:string}> = [];
      const planned = [] as Array<{ c: Row; lotId: string; groupId: string; qty: number; cartonCount: number; locationId: string; locationLabel: string; allocationId: string; unitCbm: number }>;
      for (const c of contents) {
        const expiry = evaluateExpiry({ expiryDate: c.expiry_date == null ? null : String(c.expiry_date), expiryPolicy: c.expiry_policy as never, isPerishable: c.is_perishable === true, now });
        if (expiry.error || !expiry.eligible) throw new Error("receiving_expiry_blocked");
        const destination = "storage";
        const lotKey = `${c.wrr_item_id}|${c.lot_number}|${destination}`;
        let lotId = lotIds.get(lotKey);
        let groupId = "";
        let newGroup = false;
        if (!lotId) {
          let group = (await runRows(tx, `SELECT id,lot_id,carton_count,quantity FROM public.receiving_lot_groups WHERE wrr_item_id=$1 AND lot_number=$2 AND destination=$3 FOR UPDATE`, [c.wrr_item_id,c.lot_number,destination]))[0];
          if (group?.lot_id) lotId = String(group.lot_id);
          if (!lotId) {
            lotId = String((await runRows(tx, `INSERT INTO public.lots (lot_number,wrr_item_id,item_id,flow_type,owner_party_id,status,spq_snapshot,peza_number,commercial_invoice_no,ip_number,manufacture_date,expiry_date)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, [c.lot_number,c.wrr_item_id,c.item_id,draft.flow_type,draft.flow_type === "vmi" ? draft.vendor_party_id : null,inspection ? "quarantined" : "available",c.spq_snapshot,draft.peza_number,draft.commercial_invoice_no,c.ip_number,c.manufacture_date,c.expiry_date]))[0]?.id);
          }
          if (!group) {
            group = (await runRows(tx, `INSERT INTO public.receiving_lot_groups (wrr_item_id,lot_number,carton_count,quantity,destination,created_by,scan_mode,lot_id)
              VALUES ($1,$2,$7,$8,$3,$4,$5,$6) RETURNING id,lot_id,carton_count,quantity`, [c.wrr_item_id,c.lot_number,destination,session.userId,c.scan_mode ?? "pallet",lotId,c.carton_count,c.quantity]))[0];
            newGroup = true;
          } else if (!group.lot_id) {
            await runRows(tx, "UPDATE public.receiving_lot_groups SET lot_id=$2 WHERE id=$1", [group.id,lotId]);
          }
          groupId = String(group.id);
          lotIds.set(lotKey, lotId);
          if (expiry.requiresAcknowledgement) for (const allocation of savedAllocations.filter((a) => String(a.draft_content_id) === String(c.id))) expiryLines.push({
            itemId: String(c.item_id), lotId, locationId: String(allocation.location_id), qty: Number(allocation.quantity),
            expiryDate: c.expiry_date == null ? null : String(c.expiry_date), expiryPolicy: c.expiry_policy as never,
            expiryPolicyVersion: Number(c.expiry_policy_version),wrrItemId:String(c.wrr_item_id),businessDate:expiry.businessDate,
          });
        } else {
          const group = (await runRows(tx, "SELECT id FROM public.receiving_lot_groups WHERE wrr_item_id=$1 AND lot_number=$2 AND destination=$3 FOR UPDATE", [c.wrr_item_id,c.lot_number,destination]))[0];
          if (!group) throw new Error("receiving_lot_group_missing");
          groupId = String(group.id);
        }
        if (!newGroup) await runRows(tx, "UPDATE public.receiving_lot_groups SET carton_count=carton_count+$2,quantity=quantity+$3 WHERE id=$1", [groupId,c.carton_count,c.quantity]);
        for (const allocation of savedAllocations.filter((a) => String(a.draft_content_id) === String(c.id))) planned.push({ c, lotId, groupId, qty: Number(allocation.quantity), cartonCount: Number(allocation.carton_count), locationId: String(allocation.location_id), locationLabel: displayLocationLabel(String(allocation.label)) ?? String(allocation.label), allocationId: String(allocation.id), unitCbm: Number(allocation.unit_cbm) });
      }
      const reviewKey=expiryLines.length?expiryReviewKey(expiryLines,now):"";
      if (expiryLines.length && !validateExpiryAcknowledgement(input.expiryAcknowledgement, expiryLines, now)) throw new Error(`receiving_expiry_acknowledgement_required:${reviewKey}`);

      const palletMeasurements = (await runRows(tx, `SELECT measured_length_cm,measured_width_cm,measured_height_cm,
          COALESCE(measured_weight_kg,estimated_weight_kg) AS weight_kg FROM public.receiving_pallet_drafts WHERE id=$1 FOR UPDATE`, [input.draftId]))[0] ?? {};
      const pallet = (await runRows(tx, `INSERT INTO public.pallets (pallet_id,item_id,lot_number,lot_id,wrr_item_id,carton_count,external_reference,location_id,length_cm,width_cm,height_cm,weight_kg)
        VALUES ($1,NULL,NULL,NULL,NULL,$2,$3,NULL,$4,$5,$6,$7) RETURNING id`, [draft.pallet_id,totalCartons,draft.external_reference,palletMeasurements.measured_length_cm,palletMeasurements.measured_width_cm,palletMeasurements.measured_height_cm,palletMeasurements.weight_kg]))[0];
      if (!pallet) throw new Error("pallet_insert_failed");
      let units = 0;
      let transactionSequence = 0;
      let palletPosition = 0;
      const nextUnitIndexByLine = new Map<string, number>();
      const contentIds = new Map<string, string>();
      for (const entry of planned) {
        const c = entry.c;
        const qty = Number(entry.qty);
        const lineId = String(c.wrr_item_id);
        const contentKey = `${lineId}|${entry.lotId}`;
        let palletContentId = contentIds.get(contentKey);
        if (!palletContentId) {
          const inserted = await runRows(tx, `INSERT INTO public.pallet_contents (pallet_id,wrr_item_id,item_id,lot_id,carton_count,quantity,spq_snapshot,unit_cbm_snapshot,unit_weight_kg_snapshot)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [pallet.id,lineId,c.item_id,entry.lotId,c.carton_count,c.quantity,c.spq_snapshot,c.unit_cbm,c.weight_kg]);
          palletContentId = String(inserted[0]?.id ?? "");
          contentIds.set(contentKey, palletContentId);
        }
        await runRows(tx, `INSERT INTO public.pallet_location_allocations
          (draft_allocation_id,draft_id,pallet_uuid,pallet_content_id,wrr_item_id,item_id,item_code,lot_id,lot_number,location_id,carton_count,quantity,spq_snapshot,unit_cbm,unit_weight_kg,committed_by_user_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [entry.allocationId,input.draftId,pallet.id,palletContentId,lineId,c.item_id,c.code,entry.lotId,c.lot_number,entry.locationId,entry.cartonCount,qty,c.spq_snapshot,entry.unitCbm,c.weight_kg,session.userId]);
        await runRows(tx, `INSERT INTO public.lot_location_balances (lot_id,location_id,qty_received,qty_remaining,qty_committed)
          VALUES ($1,$2,$3,$3,0) ON CONFLICT (lot_id,location_id) DO UPDATE SET qty_received=public.lot_location_balances.qty_received+EXCLUDED.qty_received, qty_remaining=public.lot_location_balances.qty_remaining+EXCLUDED.qty_remaining, version=public.lot_location_balances.version+1, updated_at=now()`, [entry.lotId,entry.locationId,qty]);
        transactionSequence++;
        await runRows(tx, `INSERT INTO public.inventory_transactions (transaction_number,lot_id,item_id,movement_type,to_location_id,qty,flow_type,commercial_invoice_no,wrr_id,performed_by_user_id)
          VALUES ($1,$2,$3,'receiving',$4,$5,$6,$7,$8,$9)`, [`RCV-${String(pallet.id).replaceAll("-","").slice(0,24)}-${transactionSequence}`,entry.lotId,c.item_id,entry.locationId,qty,draft.flow_type,draft.commercial_invoice_no,draft.wrr_id,session.userId]);
        let nextUnitIndex = nextUnitIndexByLine.get(lineId);
        if (nextUnitIndex === undefined) {
          const indexRow = (await runRows(tx, "SELECT public.next_receiving_unit_index($1) AS first_index", [lineId]))[0];
          nextUnitIndex = Number(indexRow?.first_index);
          if (!Number.isSafeInteger(nextUnitIndex) || nextUnitIndex < 1) throw new Error("receiving_unit_index_unavailable");
        }
        for (let cartonOffset = 0; cartonOffset < Number(entry.cartonCount); cartonOffset++) {
          const index = nextUnitIndex++;
          nextUnitIndexByLine.set(lineId, nextUnitIndex);
          const unitId = stableUuid(`${draft.id}|${lineId}|${index}`);
          palletPosition++;
          const cartonId = `${String(draft.pallet_id)}-${String(palletPosition).padStart(3,"0")}`;
          await runRows(tx, `INSERT INTO public.inventory_units (unit_id,carton_id,unit_index,wrr_item_id,pallet_ref,pallet_position,lot_id,location_id,status)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [unitId,cartonId,index,lineId,pallet.id,palletPosition,entry.lotId,entry.locationId,"available"]);
          units++;
        }
        await runRows(tx, `INSERT INTO public.wrr_item_putaway_allocations (wrr_item_id,location_id,qty,created_by_user_id) VALUES ($1,$2,$3,$4) ON CONFLICT (wrr_item_id,location_id) DO UPDATE SET qty=public.wrr_item_putaway_allocations.qty+EXCLUDED.qty,updated_at=now()`, [lineId,entry.locationId,entry.cartonCount,session.userId]);
      }
      // Keep the draft staged until its pallet contents and destinations exist;
      // the database transition guard validates conservation at commit time.
      const primaryLocationId = allocationLocations.length === 1 ? String(allocationLocations[0].location_id) : null;
      await runRows(tx, "UPDATE public.pallets SET location_id=$2,updated_at=now() WHERE id=$1", [pallet.id,primaryLocationId]);
      if (primaryLocationId) {
        await runRows(tx, "UPDATE public.inventory_units SET current_handling_unit_ref=$1 WHERE pallet_ref=$1 AND location_id=$2", [pallet.id,primaryLocationId]);
      }
      await runRows(tx, "INSERT INTO public.pallet_events (pallet_id,event_type,event_data,actor_user_id) VALUES ($1,'received',$2::text::jsonb,$3)", [pallet.id,JSON.stringify({ palletId:draft.pallet_id, palletQrVerified:true, scannedPalletId, locationIds:allocationLocations.map((a) => a.location_id), cartons:totalCartons }),session.userId]);
      // The database commit guard compares this receipt value with the stored
      // location label. Format it only after the transaction has committed.
      const response = { palletId:String(draft.pallet_id), locationLabel:allocationLocations.length === 1 ? String(allocationLocations[0].label) : "Multiple storage locations", cartons:totalCartons, units, inspection };
      if (expiryLines.length && input.expiryAcknowledgement) {
        const lineIds=[...new Set(expiryLines.map(line=>line.wrrItemId))];
        for(const wrrItemId of lineIds){
          const lines=expiryLines.filter(line=>line.wrrItemId===wrrItemId);
          await runRows(tx, `INSERT INTO public.expiry_acknowledgements (stage,source_id,actor_user_id,reason,business_date,fingerprint,lines)
            VALUES ('receiving',$1,$2,$3,$4,$5,$6::text::jsonb)`, [wrrItemId,session.userId,input.expiryAcknowledgement.reason.trim(),lines[0].businessDate,createHash("sha256").update(expiryReviewKey(lines,now)).digest("hex"),JSON.stringify(lines)]);
        }
      }
      await runRows(tx, "UPDATE public.receiving_pallet_drafts SET status='committed',committed_pallet_uuid=$2,committed_at=now(),updated_at=now() WHERE id=$1", [input.draftId,pallet.id]);
      await runRows(tx, "INSERT INTO public.receiving_pallet_commits (draft_id,idempotency_key,result,committed_by) VALUES ($1,$2,$3::text::jsonb,$4)", [input.draftId,input.idempotencyKey,JSON.stringify(response),session.userId]);
      await closeFullyReceivedWrr(tx, String(draft.wrr_id), session.userId);
      return { ok:true as const,replayed:false,...response };
    });
    if (result.kind === "unauthenticated") return { ok:false, code:"forbidden" };
    if (result.value.ok && !result.value.replayed && quarantine) {
      // Inspection notifications are best effort after the committed transaction.
    }
    return result.value.ok
      ? { ...result.value, locationLabel: displayLocationLabel(result.value.locationLabel) ?? result.value.locationLabel }
      : result.value;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "receiving_expiry_blocked") return { ok:false, code:"expiry_blocked" };
    if (message.startsWith("receiving_expiry_acknowledgement_required:")) return { ok:false, code:"expiry_acknowledgement_required",reviewKey:message.slice("receiving_expiry_acknowledgement_required:".length) };
    const databaseError = postgresErrorDetails(error);
    const knownFailure = classifyReceivingPlacementDatabaseError(error);
    const context = (error as { where?: string } | null)?.where?.match(/PL\/pgSQL function ([\w.]+)/)?.[1];
    const reference = [input.idempotencyKey.slice(0, 8), databaseError.code ?? (error instanceof Error ? error.name : "unknown"), databaseError.constraint ?? context]
      .filter(Boolean).join(":").slice(0, 100);
    if (knownFailure) {
      console.error("Receiving pallet placement rejected", {
        draftId: input.draftId,
        classification: knownFailure,
        code: databaseError.code,
        constraint: databaseError.constraint,
        detail: databaseError.detail,
        message: databaseError.message ?? message,
        where: (error as { where?: string } | null)?.where,
      });
      return { ok: false, code: knownFailure, reference };
    }
    console.error("Receiving pallet placement failed", {
      draftId: input.draftId,
      requestId: input.idempotencyKey,
      code: databaseError.code,
      constraint: databaseError.constraint,
      detail: databaseError.detail,
      message: databaseError.message ?? message,
      where: (error as { where?: string } | null)?.where,
    });
    return { ok:false, code:"commit_failed", reference };
  }
}

/** Saves a physical pallet and its contents without creating inventory. The
 * ID is issued in the same transaction and retries return the same label ID. */
export async function saveReceivingPalletDraft(
  resolver: RequestAuthorizationResolver,
  input: { wrrId: string; clientRequestId: string; contents: PalletDraftContentInput[]; measurement?: PalletMeasurementInput },
  rlsDeps: RlsTransactionDeps = deps,
): Promise<SaveReceivingPalletDraftResult> {
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!simulationMode && !(await verifyFloorNetworkAccess()).allowed) return { ok: false, code: "network_restricted" };
  const measurement = input.measurement ?? { lengthCm: null, widthCm: null, heightCm: null, weightKg: null };
  const dimensionValues = [measurement.lengthCm, measurement.widthCm, measurement.heightCm];
  if (dimensionValues.some((value) => value !== null && (!Number.isFinite(value) || value <= 0 || value >= 1000000))
    || ((measurement.lengthCm === null) !== (measurement.widthCm === null))
    || (measurement.weightKg !== null && (!Number.isFinite(measurement.weightKg) || measurement.weightKg <= 0 || measurement.weightKg >= 1000000))) {
    return { ok: false, code: "invalid_input" };
  }
  const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(input?.wrrId??"") || !uuidPattern.test(input?.clientRequestId??"") || !Array.isArray(input.contents) || input.contents.length === 0 || input.contents.length > 40 || input.contents.some((row)=>!row||typeof row.wrrItemId!=="string"||!uuidPattern.test(row.wrrItemId)||typeof row.itemId!=="string"||!uuidPattern.test(row.itemId)||typeof row.lotNumber!=="string"||row.lotNumber.trim().length<1||row.lotNumber.trim().length>100||(row.ipNumber!=null&&(typeof row.ipNumber!=="string"||row.ipNumber.trim().length>100))||!Number.isSafeInteger(row.cartonCount)||row.cartonCount<=0)) {
    return { ok: false, code: "invalid_input" };
  }
  const clean = input.contents.map((row) => ({
    wrrItemId: row.wrrItemId,
    itemId: row.itemId,
    lotNumber: row.lotNumber.trim(),
    ipNumber: typeof row.ipNumber === "string" ? row.ipNumber.trim() || null : null,
    cartonCount: row.cartonCount,
  })).sort((a, b) => a.wrrItemId.localeCompare(b.wrrItemId) || a.lotNumber.localeCompare(b.lotNumber));
  if (clean.some((row) => !row.wrrItemId || !row.itemId || !row.lotNumber || !Number.isSafeInteger(row.cartonCount) || row.cartonCount <= 0)) {
    return { ok: false, code: "invalid_input" };
  }
  const keySet = clean.map((row) => `${row.wrrItemId}|${row.itemId}|${row.lotNumber}`);
  if (new Set(keySet).size !== keySet.length) return { ok: false, code: "invalid_input" };

  try {
    const result = await withRlsTransaction(rlsDeps, async (txRaw) => {
      const tx = txRaw as Tx;
      const access = rows(await tx.execute({
        sql: "SELECT rbac_internal.has_permission('receiving', 'view', 'global') AS can_view, rbac_internal.has_permission('items', 'read', 'global') AS can_read_items",
        params: [],
      }))[0] ?? {};
      if (!access.can_view || !access.can_read_items) return { ok: false as const, code: "forbidden" as const };
      const prior = rows(await tx.execute({
        sql: "SELECT id, pallet_id, status, measured_length_cm, measured_width_cm, measured_height_cm, measured_weight_kg FROM public.receiving_pallet_drafts WHERE wrr_id = $1 AND client_request_id = $2 FOR UPDATE",
        params: [input.wrrId, input.clientRequestId],
      }))[0];
      if (prior) {
        const priorRows = rows(await tx.execute({
          sql: "SELECT wrr_item_id, item_id, lot_number, ip_number, carton_count, quantity, spq_snapshot FROM public.receiving_pallet_draft_contents WHERE draft_id = $1 ORDER BY wrr_item_id, lot_number",
          params: [prior.id],
        }));
        const actual = priorRows.map((row) => `${row.wrr_item_id}|${row.item_id}|${row.lot_number}|${row.ip_number ?? ""}|${row.carton_count}`).sort();
        const wanted = clean.map((row) => `${row.wrrItemId}|${row.itemId}|${row.lotNumber}|${row.ipNumber ?? ""}|${row.cartonCount}`).sort();
        if (!["staged","committed"].includes(String(prior.status)) || JSON.stringify(actual) !== JSON.stringify(wanted)
          || Number(prior.measured_length_cm ?? 0) !== Number(measurement.lengthCm ?? 0)
          || Number(prior.measured_width_cm ?? 0) !== Number(measurement.widthCm ?? 0)
          || Number(prior.measured_height_cm ?? 0) !== Number(measurement.heightCm ?? 0)
          || Number(prior.measured_weight_kg ?? 0) !== Number(measurement.weightKg ?? 0)) return { ok: false as const, code: "idempotency_conflict" as const };
        return { ok: true as const, replayed: true, draftId: String(prior.id), palletId: String(prior.pallet_id), contents: priorRows.map((row) => ({
          wrrItemId: String(row.wrr_item_id), itemId: String(row.item_id), lotNumber: String(row.lot_number), ipNumber: row.ip_number == null ? null : String(row.ip_number), cartonCount: Number(row.carton_count), quantity: Number(row.quantity), spq: Number(row.spq_snapshot),
        })) };
      }

      const locked = rows(await tx.execute({
        sql: "SELECT id, vendor_party_id, status FROM public.wrr_documents WHERE id = $1 FOR UPDATE",
        params: [input.wrrId],
      }))[0];
      if (!locked) return { ok: false as const, code: "not_found" as const };
      if (locked.status !== "receiving_in_progress") return { ok: false as const, code: "invalid_status" as const };
      const priorLineActivity=rows(await tx.execute({sql:`SELECT 1 FROM public.wrr_items wi
        WHERE wi.wrr_id=$1 AND (wi.scanned_qty>0 OR wi.committed_at IS NOT NULL)
        UNION ALL SELECT 1 FROM public.receiving_pallet_scans s JOIN public.wrr_items wi ON wi.id=s.wrr_item_id WHERE wi.wrr_id=$1 LIMIT 1`,params:[input.wrrId]}))[0];
      if(priorLineActivity) return {ok:false as const,code:"invalid_status" as const};

      // The document lock serializes concurrent retries with the same key.
      // Recheck after acquiring it so a request that waited behind the first
      // save returns that original Pallet ID instead of hitting a unique error.
      const racedPrior = rows(await tx.execute({
        sql: "SELECT id, pallet_id, status, measured_length_cm, measured_width_cm, measured_height_cm, measured_weight_kg FROM public.receiving_pallet_drafts WHERE wrr_id = $1 AND client_request_id = $2 FOR UPDATE",
        params: [input.wrrId, input.clientRequestId],
      }))[0];
      if (racedPrior) {
        const racedContents = rows(await tx.execute({
          sql: "SELECT wrr_item_id, item_id, lot_number, ip_number, carton_count, quantity, spq_snapshot FROM public.receiving_pallet_draft_contents WHERE draft_id = $1 ORDER BY wrr_item_id, lot_number",
          params: [racedPrior.id],
        }));
        const actual = racedContents.map((row) => `${row.wrr_item_id}|${row.item_id}|${row.lot_number}|${row.ip_number ?? ""}|${row.carton_count}`).sort();
        const wanted = clean.map((row) => `${row.wrrItemId}|${row.itemId}|${row.lotNumber}|${row.ipNumber ?? ""}|${row.cartonCount}`).sort();
        if (!["staged","committed"].includes(String(racedPrior.status)) || JSON.stringify(actual) !== JSON.stringify(wanted)
          || Number(racedPrior.measured_length_cm ?? 0) !== Number(measurement.lengthCm ?? 0)
          || Number(racedPrior.measured_width_cm ?? 0) !== Number(measurement.widthCm ?? 0)
          || Number(racedPrior.measured_height_cm ?? 0) !== Number(measurement.heightCm ?? 0)
          || Number(racedPrior.measured_weight_kg ?? 0) !== Number(measurement.weightKg ?? 0)) return { ok: false as const, code: "idempotency_conflict" as const };
        return { ok: true as const, replayed: true, draftId: String(racedPrior.id), palletId: String(racedPrior.pallet_id), contents: racedContents.map((row) => ({
          wrrItemId: String(row.wrr_item_id), itemId: String(row.item_id), lotNumber: String(row.lot_number), ipNumber: row.ip_number == null ? null : String(row.ip_number), cartonCount: Number(row.carton_count), quantity: Number(row.quantity), spq: Number(row.spq_snapshot),
        })) };
      }

      const verified: Array<PalletDraftContentInput & { quantity: number; spq: number; unitCbm: number; unitWeightKg: number | null }> = [];
      const capacityRows: Array<{ itemCode: string; cartonCount: number; lengthCm: number | null; widthCm: number | null; heightCm: number | null; boxesPerPallet: number | null }> = [];
      for (const content of clean) {
        const line = rows(await tx.execute({
        sql: `SELECT wi.id, wi.item_id, wi.lot_number, wi.expected_qty, wi.expected_carton_count,
                       wi.scanned_qty, wi.committed_at, i.spq, i.is_active, iol.party_id AS organization_party_id,
                       COALESCE(wi.unit_cbm,i.volume_cbm) AS unit_cbm, i.weight_kg,
                       i.length_cm,i.width_cm,i.height_cm,i.boxes_per_pallet,i.code
                FROM public.wrr_items wi JOIN public.items i ON i.id = wi.item_id
                LEFT JOIN public.item_organization_links iol ON iol.item_id=i.id
                WHERE wi.id = $1 AND wi.wrr_id = $2 FOR UPDATE OF wi`,
          params: [content.wrrItemId, input.wrrId],
        }))[0];
        if (!line) return { ok: false as const, code: "not_found" as const };
        if (Number(line.scanned_qty)>0 || (await rows(await tx.execute({sql:"SELECT 1 FROM public.receiving_pallet_scans WHERE wrr_item_id=$1 LIMIT 1",params:[content.wrrItemId]}))).length) return { ok:false as const,code:"invalid_status" as const };
        if (line.committed_at || line.item_id !== content.itemId || line.is_active !== true || line.organization_party_id !== locked.vendor_party_id || !Number.isInteger(Number(line.spq)) || Number(line.spq) < 1) {
          return { ok: false as const, code: "item_not_enrolled" as const };
        }
        const expectedLot = typeof line.lot_number === "string" ? line.lot_number.trim() : "";
        if (expectedLot && expectedLot !== content.lotNumber) return { ok: false as const, code: "lot_mismatch" as const };
        const spq = Number(line.spq);
        const expectedCartons = line.expected_carton_count == null ? Number(line.expected_qty) / spq : Number(line.expected_carton_count);
        if (!Number.isSafeInteger(expectedCartons)) return { ok: false as const, code: "invalid_input" as const };
        capacityRows.push({ itemCode: String(line.code), cartonCount: content.cartonCount, lengthCm: line.length_cm == null ? null : Number(line.length_cm), widthCm: line.width_cm == null ? null : Number(line.width_cm), heightCm: line.height_cm == null ? null : Number(line.height_cm), boxesPerPallet: line.boxes_per_pallet == null ? null : Number(line.boxes_per_pallet) });

        const totals = rows(await tx.execute({
          sql: `SELECT
                  COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id = $1), 0)::int AS committed,
                  COALESCE((SELECT sum(dpc.carton_count) FROM public.receiving_pallet_draft_contents dpc
                    JOIN public.receiving_pallet_drafts d ON d.id = dpc.draft_id
                    WHERE dpc.wrr_item_id = $1 AND d.status = 'staged'), 0)::int AS staged,
                  COALESCE((SELECT sum(s.carton_count) FROM public.receiving_pallet_scans s WHERE s.wrr_item_id = $1 AND s.status = 'committed'), 0)::int AS legacy_committed`,
          params: [content.wrrItemId],
        }))[0] ?? {};
        const committed = Math.max(Number(line.scanned_qty ?? 0), Number(totals.committed ?? 0), Number(totals.legacy_committed ?? 0));
        const staged = Number(totals.staged ?? 0);
        const duplicateDraftRows = clean.slice(0, clean.indexOf(content)).filter((x) => x.wrrItemId === content.wrrItemId).reduce((sum, x) => sum + x.cartonCount, 0);
        if (committed + staged + duplicateDraftRows + content.cartonCount > expectedCartons) return { ok: false as const, code: "over_quantity" as const };
        verified.push({ ...content, quantity: content.cartonCount * spq, spq, unitCbm: Number(line.unit_cbm), unitWeightKg: line.weight_kg == null ? null : Number(line.weight_kg) });
      }

      const capacity = packReceivingCartons(capacityRows);
      if (!capacity.ok) return { ok: false as const, code: "capacity_exceeded" as const };
      if (measurement.heightCm !== null && capacity.stackHeightCm > measurement.heightCm) return { ok: false as const, code: "capacity_exceeded" as const };
      if (measurement.lengthCm !== null && !receivingPalletFootprintFits(measurement.lengthCm, measurement.widthCm!)) return { ok: false as const, code: "capacity_exceeded" as const };

      const estimatedCbm = verified.reduce((sum, row) => sum + row.cartonCount * row.unitCbm, 0);
      const estimatedWeightKg = verified.some((row) => row.unitWeightKg === null)
        ? null
        : verified.reduce((sum, row) => sum + row.cartonCount * Number(row.unitWeightKg), 0);

      const issued = rows(await tx.execute({ sql: "SELECT public.issue_pallet_id() AS id", params: [] }))[0]?.id;
      if (typeof issued !== "string" || !issued) throw new Error("pallet_id_unavailable");
      const draft = rows(await tx.execute({
        sql: `INSERT INTO public.receiving_pallet_drafts
              (wrr_id,pallet_id,client_request_id,created_by,estimated_cbm,estimated_weight_kg,measured_length_cm,measured_width_cm,measured_height_cm,measured_weight_kg)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        params: [input.wrrId, issued, input.clientRequestId, permission.context.userId, estimatedCbm, estimatedWeightKg, measurement.lengthCm, measurement.widthCm, measurement.heightCm, measurement.weightKg],
      }))[0];
      if (!draft?.id) throw new Error("draft_insert_failed");
      for (const content of verified) {
        await tx.execute({
          sql: `INSERT INTO public.receiving_pallet_draft_contents
                (draft_id, wrr_item_id, item_id, lot_number, ip_number, carton_count, quantity, spq_snapshot,unit_cbm_snapshot,unit_weight_kg_snapshot)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          params: [draft.id, content.wrrItemId, content.itemId, content.lotNumber, content.ipNumber, content.cartonCount, content.quantity, content.spq, content.unitCbm, content.unitWeightKg],
        });
      }
      return { ok: true as const, replayed: false, draftId: String(draft.id), palletId: issued, contents: verified };
    });
    if (result.kind === "unauthenticated") return { ok: false, code: "forbidden" };
    return result.value;
  } catch (error) {
    console.error("Receiving pallet draft save failed", { message: error instanceof Error ? error.message : "unknown" });
    return { ok: false, code: "save_failed" };
  }
}

/** Update the existing staged pallet identity in place. Changed content rows
 * lose only their own allocations; unchanged rows keep their valid destinations. */
export async function updateReceivingPalletDraft(
  resolver: RequestAuthorizationResolver,
  input: { draftId: string; contents: PalletDraftContentInput[]; measurement?: PalletMeasurementInput },
  rlsDeps: RlsTransactionDeps = deps,
): Promise<{ ok: true; palletId: string } | { ok: false; code: "forbidden" | "network_restricted" | "invalid_input" | "capacity_exceeded" | "not_found" | "invalid_status" | "over_quantity" | "item_not_enrolled" | "lot_mismatch" | "save_failed" }> {
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!simulationMode && !(await verifyFloorNetworkAccess()).allowed) return { ok: false, code: "network_restricted" };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(input?.draftId ?? "") || !Array.isArray(input.contents) || !input.contents.length || input.contents.length > 40
    || input.contents.some((row) => !uuid.test(row.wrrItemId) || !uuid.test(row.itemId) || !row.lotNumber?.trim() || row.lotNumber.trim().length > 100 || (row.ipNumber != null && (typeof row.ipNumber !== "string" || row.ipNumber.trim().length > 100)) || !Number.isSafeInteger(row.cartonCount) || row.cartonCount < 1)
    || new Set(input.contents.map((row) => `${row.wrrItemId}|${row.itemId}|${row.lotNumber.trim()}`)).size !== input.contents.length) return { ok: false, code: "invalid_input" };
  const measurement = input.measurement ?? { lengthCm: null, widthCm: null, heightCm: null, weightKg: null };
  const measuredValues = [measurement.lengthCm, measurement.widthCm, measurement.heightCm];
  if (measuredValues.some((value) => value !== null && (!Number.isFinite(value) || value <= 0 || value >= 1000000))
    || ((measurement.lengthCm === null) !== (measurement.widthCm === null))
    || (measurement.weightKg !== null && (!Number.isFinite(measurement.weightKg) || measurement.weightKg <= 0 || measurement.weightKg >= 1000000))) return { ok: false, code: "invalid_input" };
  try {
    const result = await withRlsTransaction(rlsDeps, async (raw) => {
      const tx = raw as Tx;
      const draft = (await runRows(tx, `SELECT d.id,d.wrr_id,d.pallet_id,d.status,w.status AS wrr_status FROM public.receiving_pallet_drafts d JOIN public.wrr_documents w ON w.id=d.wrr_id WHERE d.id=$1 FOR UPDATE OF d,w`, [input.draftId]))[0];
      if (!draft) return { ok: false as const, code: "not_found" as const };
      if (draft.status !== "staged" || draft.wrr_status !== "receiving_in_progress") return { ok: false as const, code: "invalid_status" as const };
      const oldRows = await runRows(tx, `SELECT id,wrr_item_id,item_id,lot_number,ip_number,carton_count FROM public.receiving_pallet_draft_contents WHERE draft_id=$1 FOR UPDATE`, [input.draftId]);
      const oldByKey = new Map(oldRows.map((row) => [`${row.wrr_item_id}|${row.item_id}|${row.lot_number}`, row]));
      const capacityRows: Array<{ itemCode: string; cartonCount: number; lengthCm: number | null; widthCm: number | null; heightCm: number | null; boxesPerPallet: number | null }> = [];
      for (const row of input.contents) {
        const line = (await runRows(tx, `SELECT wi.item_id,wi.lot_number,wi.expected_qty,wi.expected_carton_count,wi.committed_at,i.spq,i.is_active,iol.party_id AS organization_party_id,w.vendor_party_id,i.length_cm,i.width_cm,i.height_cm,i.boxes_per_pallet,i.code FROM public.wrr_items wi JOIN public.items i ON i.id=wi.item_id JOIN public.wrr_documents w ON w.id=wi.wrr_id LEFT JOIN public.item_organization_links iol ON iol.item_id=i.id WHERE wi.id=$1 AND wi.wrr_id=$2 FOR UPDATE OF wi`, [row.wrrItemId,draft.wrr_id]))[0];
        if (!line || line.item_id !== row.itemId || line.committed_at || !line.is_active || line.organization_party_id !== line.vendor_party_id || !Number.isInteger(Number(line.spq)) || Number(line.spq)<1) return { ok:false as const,code:"item_not_enrolled" as const };
        if (line.lot_number && String(line.lot_number).trim() !== row.lotNumber.trim()) return {ok:false as const,code:"lot_mismatch" as const};
        const expected = line.expected_carton_count == null ? Number(line.expected_qty)/Number(line.spq) : Number(line.expected_carton_count);
        const sums = (await runRows(tx, `SELECT COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id=$1),0)::int committed,COALESCE((SELECT sum(dc.carton_count) FROM public.receiving_pallet_draft_contents dc JOIN public.receiving_pallet_drafts d ON d.id=dc.draft_id WHERE dc.wrr_item_id=$1 AND d.status='staged' AND d.id<>$2),0)::int other_staged`, [row.wrrItemId,input.draftId]))[0];
        if (!Number.isSafeInteger(expected) || Number(sums.committed)+Number(sums.other_staged)+row.cartonCount>expected) return {ok:false as const,code:"over_quantity" as const};
        capacityRows.push({ itemCode: String(line.code), cartonCount: row.cartonCount, lengthCm: line.length_cm == null ? null : Number(line.length_cm), widthCm: line.width_cm == null ? null : Number(line.width_cm), heightCm: line.height_cm == null ? null : Number(line.height_cm), boxesPerPallet: line.boxes_per_pallet == null ? null : Number(line.boxes_per_pallet) });
      }
      const capacity = packReceivingCartons(capacityRows);
      if (!capacity.ok || (measurement.heightCm !== null && capacity.stackHeightCm > measurement.heightCm)
        || (measurement.lengthCm !== null && !receivingPalletFootprintFits(measurement.lengthCm, measurement.widthCm!))) return {ok:false as const,code:"capacity_exceeded" as const};
      for (const old of oldRows) {
        const key = `${old.wrr_item_id}|${old.item_id}|${old.lot_number}`;
        const next = input.contents.find((row) => `${row.wrrItemId}|${row.itemId}|${row.lotNumber.trim()}` === key);
        if (!next || Number(old.carton_count) !== next.cartonCount || String(old.ip_number ?? "") !== String(next.ipNumber?.trim() ?? "")) {
          await runRows(tx, `DELETE FROM public.receiving_pallet_draft_allocations WHERE draft_id=$1 AND draft_content_id=$2`, [input.draftId,old.id]);
          if (!next) await runRows(tx, `DELETE FROM public.receiving_pallet_draft_contents WHERE id=$1`, [old.id]);
          else await runRows(tx, `UPDATE public.receiving_pallet_draft_contents SET carton_count=$2,quantity=$2*spq_snapshot,ip_number=$3 WHERE id=$1`, [old.id,next.cartonCount,next.ipNumber?.trim() || null]);
        }
      }
      for (const row of input.contents) {
        const key = `${row.wrrItemId}|${row.itemId}|${row.lotNumber.trim()}`;
        if (oldByKey.has(key)) continue;
        const spqRow = (await runRows(tx, `SELECT i.spq,COALESCE(wi.unit_cbm,i.volume_cbm) unit_cbm,i.weight_kg FROM public.wrr_items wi JOIN public.items i ON i.id=wi.item_id WHERE wi.id=$1`, [row.wrrItemId]))[0];
        await runRows(tx, `INSERT INTO public.receiving_pallet_draft_contents (draft_id,wrr_item_id,item_id,lot_number,ip_number,carton_count,quantity,spq_snapshot,unit_cbm_snapshot,unit_weight_kg_snapshot) VALUES ($1,$2,$3,$4,$5,$6,$6*$7,$7,$8,$9)`, [input.draftId,row.wrrItemId,row.itemId,row.lotNumber.trim(),row.ipNumber?.trim() || null,row.cartonCount,Number(spqRow.spq),spqRow.unit_cbm,spqRow.weight_kg]);
      }
      const totals = (await runRows(tx, `SELECT COALESCE(sum(dc.carton_count*COALESCE(dc.unit_cbm_snapshot,wi.unit_cbm,i.volume_cbm)),0) cbm,CASE WHEN bool_or(COALESCE(dc.unit_weight_kg_snapshot,i.weight_kg) IS NULL) THEN NULL ELSE sum(dc.carton_count*COALESCE(dc.unit_weight_kg_snapshot,i.weight_kg)) END weight FROM public.receiving_pallet_draft_contents dc JOIN public.wrr_items wi ON wi.id=dc.wrr_item_id JOIN public.items i ON i.id=dc.item_id WHERE dc.draft_id=$1`, [input.draftId]))[0];
      await runRows(tx, `UPDATE public.receiving_pallet_drafts SET estimated_cbm=$2,estimated_weight_kg=$3,measured_length_cm=$4,measured_width_cm=$5,measured_height_cm=$6,measured_weight_kg=$7,updated_at=now() WHERE id=$1`, [input.draftId,totals.cbm,totals.weight,measurement.lengthCm,measurement.widthCm,measurement.heightCm,measurement.weightKg]);
      return {ok:true as const,palletId:String(draft.pallet_id)};
    });
    if (result.kind === "unauthenticated") return {ok:false,code:"forbidden"};
    return result.value;
    } catch (error) {
    console.error("Receiving pallet draft update failed", {draftId:input.draftId,message:error instanceof Error?error.message:"unknown"});
    return {ok:false,code:"save_failed"};
  }
}

/** Persist the Step 2 storage allocation workspace. This is deliberately
 * separate from draft creation so staff can edit partial destination plans
 * without creating another pallet identity. */
export async function saveReceivingPalletDraftAllocations(
  resolver: RequestAuthorizationResolver,
  input: { draftId: string; allocations: ReceivingPalletAllocationInput[] },
  rlsDeps: RlsTransactionDeps = deps,
): Promise<SaveReceivingPalletAllocationsResult> {
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!simulationMode && !(await verifyFloorNetworkAccess()).allowed) return { ok: false, code: "network_restricted" };
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(input?.draftId ?? "") || !Array.isArray(input.allocations) || input.allocations.length > 200
    || input.allocations.some((row) => !row || !uuidPattern.test(row.draftContentId) || !uuidPattern.test(row.locationId)
      || !Number.isSafeInteger(row.cartonCount) || row.cartonCount <= 0)) {
    return { ok: false, code: "invalid_input" };
  }
  try {
    const result = await withRlsTransaction(rlsDeps, async (txRaw, session) => {
      const tx = txRaw as Tx;
      const draft = (await runRows(tx, `SELECT id, status, wrr_id, pallet_id FROM public.receiving_pallet_drafts WHERE id=$1 FOR UPDATE`, [input.draftId]))[0];
      if (!draft) return { ok: false as const, code: "not_found" as const };
      if (draft.status !== "staged") return { ok: false as const, code: "invalid_status" as const };
      const contents = await runRows(tx, `SELECT dc.id, dc.wrr_item_id, dc.item_id, dc.lot_number, dc.carton_count,
          dc.quantity, dc.spq_snapshot, i.code, COALESCE(dc.unit_cbm_snapshot, wi.unit_cbm, i.volume_cbm) AS unit_cbm
        FROM public.receiving_pallet_draft_contents dc
        JOIN public.wrr_items wi ON wi.id=dc.wrr_item_id
        JOIN public.items i ON i.id=dc.item_id
        WHERE dc.draft_id=$1 ORDER BY dc.id FOR UPDATE`, [input.draftId]);
      if (!contents.length) return { ok: false as const, code: "invalid_status" as const };
      const byContent = new Map(contents.map((row) => [String(row.id), row]));
      const totals = new Map<string, number>();
      const normalisedByKey = new Map<string, { content: Row; locationId: string; locationLabel: string; cartonCount: number }>();
      for (const allocation of input.allocations) {
        const content = byContent.get(allocation.draftContentId);
        if (!content) return { ok: false as const, code: "allocation_mismatch" as const };
        const count = Number(allocation.cartonCount);
        const contentKey = String(content.id);
        totals.set(contentKey, (totals.get(contentKey) ?? 0) + count);
        const location = (await runRows(tx, `SELECT id,label,is_active,location_type,max_cbm_capacity FROM public.locations WHERE id=$1 FOR UPDATE`, [allocation.locationId]))[0];
        if (!location || location.is_active !== true || location.location_type !== "storage") return { ok: false as const, code: "location_unavailable" as const };
        const locationId = String(location.id);
        const destinationKey = `${String(content.id)}|${locationId}`;
        const existing = normalisedByKey.get(destinationKey);
        normalisedByKey.set(destinationKey, existing
          ? { ...existing, cartonCount: existing.cartonCount + count }
          : { content, locationId, locationLabel: displayLocationLabel(String(location.label)) ?? String(location.label), cartonCount: count });
      }
      const normalised = [...normalisedByKey.values()];
      if (contents.some((content) => totals.get(String(content.id)) !== Number(content.carton_count))) return { ok: false as const, code: "allocation_mismatch" as const };
      const byLocation = new Map<string, number>();
      for (const allocation of normalised) {
        const cbm = Number(allocation.content.unit_cbm ?? 0) * allocation.cartonCount;
        byLocation.set(allocation.locationId, (byLocation.get(allocation.locationId) ?? 0) + cbm);
      }
      for (const [locationId, requested] of byLocation) {
        const location = (await runRows(tx, `SELECT max_cbm_capacity FROM public.locations WHERE id=$1`, [locationId]))[0];
        const existing = (await runRows(tx, `SELECT
          COALESCE((SELECT sum(pc.carton_count*COALESCE(wi.unit_cbm,0)) FROM public.pallets p LEFT JOIN public.pallet_contents pc ON pc.pallet_id=p.id LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id WHERE p.location_id=$1 AND p.status='active' AND NOT EXISTS (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id)),0)
          + COALESCE((SELECT sum(a.carton_count*a.unit_cbm) FROM public.pallet_location_allocations a JOIN public.pallets p ON p.id=a.pallet_uuid WHERE a.location_id=$1 AND p.status='active'),0)
          + COALESCE((SELECT sum(da.carton_count*da.unit_cbm) FROM public.receiving_pallet_draft_allocations da JOIN public.receiving_pallet_drafts d ON d.id=da.draft_id WHERE da.location_id=$1 AND d.status='staged' AND d.id<>$2),0) AS cbm`, [locationId, input.draftId]))[0];
        const max = Number(location?.max_cbm_capacity ?? 0);
        if (max > 0 && Number(existing?.cbm ?? 0) + requested > max + 1e-9) return { ok: false as const, code: "capacity_exceeded" as const };
      }
      await runRows(tx, "DELETE FROM public.receiving_pallet_draft_allocations WHERE draft_id=$1", [input.draftId]);
      for (const allocation of normalised) {
        await runRows(tx, `INSERT INTO public.receiving_pallet_draft_allocations
          (draft_id,draft_content_id,wrr_item_id,item_id,item_code,lot_number,location_id,carton_count,quantity,spq_snapshot,unit_cbm,created_by_user_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [input.draftId, allocation.content.id, allocation.content.wrr_item_id, allocation.content.item_id, allocation.content.code, allocation.content.lot_number, allocation.locationId, allocation.cartonCount, allocation.cartonCount * Number(allocation.content.spq_snapshot), allocation.content.spq_snapshot, Number(allocation.content.unit_cbm ?? 0), session.userId]);
      }
      return { ok: true as const, allocations: normalised.map((row) => ({ draftContentId: String(row.content.id), locationLabel: row.locationLabel, cartonCount: row.cartonCount })) };
    });
    if (result.kind === "unauthenticated") return { ok: false, code: "forbidden" };
    return result.value;
  } catch (error) {
    const details = postgresErrorDetails(error);
    const knownFailure = classifyReceivingPlacementDatabaseError(error);
    console.error("Receiving pallet allocation save failed", { draftId: input.draftId, code: details.code, constraint: details.constraint, detail: details.detail });
    return { ok: false, code: knownFailure ?? "save_failed" };
  }
}
