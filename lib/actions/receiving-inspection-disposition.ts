"use server";

import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction, type RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { requirePermission } from "@/lib/rbac/guard";
import {
  validateInboundPalletDisposition,
  type InboundPalletDispositionInput,
  type InboundPalletHoldSlice,
} from "@/lib/receiving/inbound-pallet-disposition";
import { closeFullyReceivedWrr } from "@/lib/receiving/wrr-completion";
import { revalidatePath } from "next/cache";

const deps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
type Row = Record<string, unknown>;
type Tx = { execute(statement: unknown): Promise<unknown> };

function query(sql: string, params: unknown[] = []) { return { sql, params }; }
async function rows(tx: Tx, sql: string, params: unknown[] = []): Promise<Row[]> {
  const result = await tx.execute(query(sql, params));
  if (Array.isArray(result)) return result as Row[];
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? value as Row[] : [];
}

export type InboundInspectionDispositionResult =
  | { ok: true; status: "open" | "passed" | "failed"; replayed: boolean; wrrConfirmed: boolean }
  | { ok: false; code: string };

function normalizeInput(input: InboundPalletDispositionInput): InboundPalletDispositionInput {
  return {
    ...input,
    holdReason: input.holdReason?.trim() || undefined,
    outcomes: input.outcomes.map((row) => ({
      ...row,
      reason: row.reason?.trim() || undefined,
    })).sort((a, b) => a.outcomeLineKey.localeCompare(b.outcomeLineKey)),
  };
}

/**
 * Atomically holds or resolves an inbound pallet inspection case. Database
 * function checks are authoritative; the server validation only gives early,
 * readable failures and never substitutes for row locks/RLS checks.
 */
export async function commitInboundPalletDisposition(
  input: InboundPalletDispositionInput,
  rlsDeps: RlsTransactionDeps = deps,
): Promise<InboundInspectionDispositionResult> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "inspection.resolve");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!input || !Array.isArray(input.outcomes)) return { ok: false, code: "invalid_input" };
  const normalized = normalizeInput(input);
  const isAdministrator = permission.context.activeRoleKeys.includes("administrator");

  const transaction = await withRlsTransaction(rlsDeps, async (rawTx, session) => {
    const tx = rawTx as Tx;
    const caseRows = await rows(tx, `SELECT id,context_type,source_ref_type,source_ref_id,status,
        resolution_version,pallet_holds_finalized_at
      FROM public.inspection_cases WHERE id=$1 FOR UPDATE`, [normalized.caseId]);
    const caseRow = caseRows[0];
    if (!caseRow) return { ok: false as const, code: "not_found" };
    if (caseRow.context_type !== "inbound" || caseRow.source_ref_type !== "wrr_item") {
      return { ok: false as const, code: "wrong_case_type" };
    }
    if (caseRow.pallet_holds_finalized_at == null) return { ok: false as const, code: "hold_manifest_incomplete" };

    const holdRows = await rows(tx, `SELECT h.id,h.pallet_id,p.pallet_id AS pallet_code,
        h.pallet_content_id,h.inspection_location_id,l.label AS location_label,h.carton_count,h.quantity,h.spq_snapshot
      FROM public.inspection_case_pallet_holds h
      JOIN public.pallets p ON p.id=h.pallet_id
      JOIN public.locations l ON l.id=h.inspection_location_id
      WHERE h.inspection_case_id=$1 ORDER BY h.id`, [normalized.caseId]);
    const holds: InboundPalletHoldSlice[] = holdRows.map((row) => ({
      id: String(row.id), palletId: String(row.pallet_id), palletCode: String(row.pallet_code),
      contentId: String(row.pallet_content_id), locationId: String(row.inspection_location_id),
      locationLabel: String(row.location_label ?? "Inspection"),
      cartons: Number(row.carton_count), quantity: Number(row.quantity), spq: Number(row.spq_snapshot),
    }));
    const validated = validateInboundPalletDisposition({ ...normalized, holds }, { isAdministrator });
    if (!validated.ok) return { ok: false as const, code: validated.code };
    const commandPayload = normalized.mode === "hold"
      ? { mode: "hold", holdReason: normalized.holdReason, outcomes: [] }
      : { mode: "terminal", outcomes: normalized.outcomes.map((row) => ({
          outcomeLineKey: row.outcomeLineKey, sourceHoldId: row.sourceHoldId, type: row.type,
          cartons: row.cartons, quantity: row.quantity, spqSnapshot: row.spqSnapshot,
          destinationLocationId: row.destinationLocationId ?? null,
          recipientPartyId: row.recipientPartyId ?? null, reason: row.reason ?? null,
          physicalAttested: row.physicalAttested === true,
          administratorConfirmed: row.administratorConfirmed === true,
        })) };
    const rpcRows = await rows(tx, `SELECT rbac_internal.commit_inbound_pallet_disposition(
      $1,$2,$3,$4::jsonb) AS result`, [normalized.caseId,normalized.idempotencyKey,
      normalized.expectedCaseVersion,commandPayload]);
    const result = rpcRows[0]?.result as Record<string, unknown> | undefined;
    if (!result || !["open", "passed", "failed"].includes(String(result.status))) {
      return { ok: false as const, code: "invalid_command_result" };
    }
    let wrrConfirmed = false;
    if (result.status === "passed") {
      const closed = await closeFullyReceivedWrr(tx, String(caseRow.source_ref_id), session.userId);
      wrrConfirmed = closed;
    }
    return { ok: true as const, status: result.status as "open" | "passed" | "failed",
      replayed: result.replayed === true, wrrConfirmed };
  });
  if (transaction.kind === "unauthenticated") return { ok: false, code: "unauthenticated" };
  if (!transaction.value.ok) return transaction.value;
  revalidatePath(`/inspection/${normalized.caseId}`);
  revalidatePath("/inventory?tab=inspection");
  if (transaction.value.wrrConfirmed) revalidatePath("/receiving");
  return transaction.value;
}
