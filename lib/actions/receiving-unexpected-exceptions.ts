"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { requirePermission } from "@/lib/rbac/guard";

export type UnexpectedExceptionTx = { execute(statement: unknown): Promise<unknown> };
function query(sql: string, params: unknown[] = []) { return { sql, params }; }
async function rows(tx: UnexpectedExceptionTx, sql: string, params: unknown[] = []) {
  const result = await tx.execute(query(sql, params));
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
}

export type UnexpectedReceivingExceptionResult =
  | { ok: true; id: string }
  | { ok: false; error: "forbidden" | "invalid_input" | "draft_unavailable" | "duplicate_open_exception" | "wrr_item_not_amended" | "expiry_required" | "not_found" | "already_resolved" | "save_failed" };

export async function recordUnexpectedReceivingException(input: {
  wrrId: string;
  palletDraftId: string;
  itemCode: string;
  lotNumber: string;
  cartonCount: number;
  spqSnapshot: number;
  quantity: number;
  manufactureDate?: string;
  expiryDate?: string;
  reason: string;
}): Promise<UnexpectedReceivingExceptionResult> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.confirm");
  if (permission.kind !== "authorized") return { ok: false, error: "forbidden" };
  const itemCode = input.itemCode.trim();
  const lotNumber = input.lotNumber.trim();
  const reason = input.reason.trim();
  const quantity = input.cartonCount * input.spqSnapshot;
  if (!/^[0-9a-f-]{36}$/i.test(input.wrrId) || !/^[0-9a-f-]{36}$/i.test(input.palletDraftId)
    || !itemCode || itemCode.length > 100 || !lotNumber || lotNumber.length > 100
    || !Number.isSafeInteger(input.cartonCount) || input.cartonCount < 1 || input.cartonCount > 2_147_483_647
    || !Number.isSafeInteger(input.spqSnapshot) || input.spqSnapshot < 1 || input.spqSnapshot > 2_147_483_647
    || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2_147_483_647 || input.quantity !== quantity || !reason || reason.length > 1000
    || (input.manufactureDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.manufactureDate))
    || (input.expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate))) {
    return { ok: false, error: "invalid_input" };
  }
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (raw, session) => {
      const tx = raw as UnexpectedExceptionTx;
      const [draft] = await rows(tx, `SELECT d.id,d.pallet_id FROM public.receiving_pallet_drafts d
        JOIN public.wrr_documents w ON w.id=d.wrr_id
        WHERE d.id=$1 AND d.wrr_id=$2 AND d.status='staged' AND w.status='receiving_in_progress'
        FOR UPDATE OF d`, [input.palletDraftId, input.wrrId]);
      if (!draft) return { ok: false as const, error: "draft_unavailable" as const };
      const duplicates = await rows(tx, `SELECT id FROM public.receiving_unexpected_exceptions
        WHERE pallet_draft_id=$1 AND lower(btrim(item_code))=lower(btrim($2)) AND btrim(lot_number)=btrim($3)
          AND status IN ('open','awaiting_receipt') LIMIT 1 FOR UPDATE`, [input.palletDraftId, itemCode, lotNumber]);
      if (duplicates.length) return { ok: false as const, error: "duplicate_open_exception" as const };
      const [saved] = await rows(tx, `INSERT INTO public.receiving_unexpected_exceptions
        (wrr_id,pallet_draft_id,pallet_id,item_code,lot_number,carton_count,spq_snapshot,quantity,manufacture_date,expiry_date,reason,recorded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, [input.wrrId, input.palletDraftId, String(draft.pallet_id), itemCode, lotNumber, input.cartonCount, input.spqSnapshot, input.quantity, input.manufactureDate || null, input.expiryDate || null, reason, session.userId]);
      if (!saved) return { ok: false as const, error: "save_failed" as const };
      await rows(tx, `INSERT INTO public.audit_log
        (actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,diff_data,correlation_id)
        VALUES ($1,$2,'receiving_unexpected_exception_recorded','receiving_unexpected_exceptions',$3,'receiving','warning',$4::jsonb,$5)`, [session.userId, permission.context.activeRoleKeys[0] ?? "warehouse_staff", String(saved.id), JSON.stringify({ wrrId: input.wrrId, palletId: String(draft.pallet_id), itemCode, lotNumber, cartonCount: input.cartonCount, quantity: input.quantity }), randomUUID()]);
      return { ok: true as const, id: String(saved.id) };
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    if (result.value.ok) revalidatePath(`/receiving/${input.wrrId}`);
    return result.value;
  } catch (error) {
    const databaseError = error as { constraint?: string; cause?: { constraint?: string } };
    if ([databaseError.constraint, databaseError.cause?.constraint].includes("receiving_unexpected_exceptions_open_identity_unique")) return { ok: false, error: "duplicate_open_exception" };
    console.error("Unexpected receiving exception could not be recorded", { wrrId: input.wrrId, message: error instanceof Error ? error.message : "unknown" });
    return { ok: false, error: "save_failed" };
  }
}

export async function resolveUnexpectedReceivingException(input: {
  exceptionId: string;
  outcome: "wrr_amended" | "wrr_amended_inspection" | "returned_to_vendor";
  notes: string;
  physicalReturnAttested?: boolean;
}): Promise<UnexpectedReceivingExceptionResult> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.discrepancy_resolve");
  if (permission.kind !== "authorized") return { ok: false, error: "forbidden" };
  if (!/^[0-9a-f-]{36}$/i.test(input.exceptionId) || !["wrr_amended", "wrr_amended_inspection", "returned_to_vendor"].includes(input.outcome) || input.notes.trim().length < 3 || input.notes.length > 1000 || (input.outcome === "returned_to_vendor" && input.physicalReturnAttested !== true)) return { ok: false, error: "invalid_input" };
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (raw, session) => {
      const tx = raw as UnexpectedExceptionTx;
      const [exception] = await rows(tx, `SELECT id,wrr_id,item_code,lot_number,carton_count,spq_snapshot,quantity,manufacture_date,expiry_date,status FROM public.receiving_unexpected_exceptions WHERE id=$1 FOR UPDATE`, [input.exceptionId]);
      if (!exception) return { ok: false as const, error: "not_found" as const };
      if (exception.status !== "open") return { ok: false as const, error: "already_resolved" as const };
      let amendedWrrItemId: string | null = null;
      if (input.outcome === "wrr_amended" || input.outcome === "wrr_amended_inspection") {
        const [line] = await rows(tx, `SELECT wi.id FROM public.wrr_items wi JOIN public.items i ON i.id=wi.item_id
          WHERE wi.wrr_id=$1 AND lower(btrim(i.code))=lower(btrim($2)) AND btrim(COALESCE(wi.lot_number,''))=btrim($3)
            AND wi.expected_carton_count=$4 AND wi.expected_qty=$5 AND i.spq=$6
            AND wi.expiry_date IS NOT DISTINCT FROM $7::date AND wi.manufacture_date IS NOT DISTINCT FROM $8::date
          ORDER BY wi.id LIMIT 1 FOR UPDATE OF wi`, [String(exception.wrr_id), String(exception.item_code), String(exception.lot_number), Number(exception.carton_count), Number(exception.quantity), Number(exception.spq_snapshot), exception.expiry_date ?? null, exception.manufacture_date ?? null]);
        let matchingLine = line;
        if (!matchingLine) {
          const [item] = await rows(tx, `SELECT i.id,i.code,i.customer_item_code,i.spq,i.uom,i.volume_cbm,i.is_perishable
            FROM public.items i JOIN public.wrr_documents w ON w.vendor_party_id=i.default_supplier_party_id
            WHERE w.id=$1 AND lower(btrim(i.code))=lower(btrim($2)) AND i.is_active=true
              AND i.spq=$3 FOR SHARE OF i`, [String(exception.wrr_id), String(exception.item_code), Number(exception.spq_snapshot)]);
          if (!item) return { ok: false as const, error: "wrr_item_not_amended" as const };
          if (item.is_perishable === true && !exception.expiry_date) return { ok: false as const, error: "expiry_required" as const };
          const [created] = await rows(tx, `INSERT INTO public.wrr_items
            (wrr_id,item_id,item_code,customer_item_code,lot_number,expected_carton_count,expected_qty,
             manufacture_date,expiry_date,unit_cbm,uom,disposition,remarks)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9::date,$10,$11,$12,$13)
            RETURNING id`, [String(exception.wrr_id), String(item.id), String(item.code), item.customer_item_code ?? null,
            String(exception.lot_number), Number(exception.carton_count), Number(exception.quantity),
            exception.manufacture_date ?? null, exception.expiry_date ?? null, String(item.volume_cbm), String(item.uom),
            input.outcome === "wrr_amended_inspection" ? "inspect" : "store",
            `Supervisor-approved unexpected pallet goods. ${input.notes.trim()}`]);
          matchingLine = created;
        }
        if (!matchingLine) return { ok: false as const, error: "wrr_item_not_amended" as const };
        amendedWrrItemId = String(matchingLine.id);
      }
      const status = input.outcome === "returned_to_vendor" ? "returned" : "awaiting_receipt";
      const [updated] = await rows(tx, `UPDATE public.receiving_unexpected_exceptions
        SET status=$2,resolution_type=$3,amended_wrr_item_id=$4,resolution_notes=$5,resolved_by=$6,resolved_at=now()
        WHERE id=$1 AND status='open' RETURNING id,wrr_id`, [input.exceptionId, status, input.outcome, amendedWrrItemId, input.notes.trim(), session.userId]);
      if (!updated) return { ok: false as const, error: "already_resolved" as const };
      await rows(tx, `INSERT INTO public.audit_log
        (actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,diff_data,correlation_id)
        VALUES ($1,$2,'receiving_unexpected_exception_reviewed','receiving_unexpected_exceptions',$3,'receiving','warning',$4::jsonb,$5)`, [session.userId, permission.context.activeRoleKeys[0] ?? "supervisor", String(updated.id), JSON.stringify({ outcome: input.outcome, amendedWrrItemId, physicalReturnAttested: input.physicalReturnAttested === true, notes: input.notes.trim() }), randomUUID()]);
      return { ok: true as const, id: String(updated.id), wrrId: String(updated.wrr_id) };
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    if (result.value.ok) revalidatePath(`/receiving/${result.value.wrrId}`);
    return result.value;
  } catch (error) {
    console.error("Unexpected receiving exception could not be resolved", { exceptionId: input.exceptionId, message: error instanceof Error ? error.message : "unknown" });
    return { ok: false, error: "save_failed" };
  }
}

export async function markUnexpectedReceivingExceptionReceived(tx: UnexpectedExceptionTx, exceptionId: string, actorUserId: string): Promise<boolean> {
  const updated = await rows(tx, `UPDATE public.receiving_unexpected_exceptions SET status='received',received_by=$2,received_at=now()
    WHERE id=$1 AND status='awaiting_receipt' RETURNING id`, [exceptionId, actorUserId]);
  return updated.length === 1;
}
