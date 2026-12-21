type Row = Record<string, unknown>;
type Tx = { execute(statement: unknown): Promise<unknown> };

async function runRows(tx: Tx, sql: string, params: unknown[] = []): Promise<Row[]> {
  const result = await tx.execute({ sql, params });
  if (Array.isArray(result)) return result as Row[];
  const value = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(value) ? value as Row[] : [];
}

/** Close an exact receipt in the same transaction that posts its last pallet. */
export async function closeFullyReceivedWrr(tx: Tx, wrrId: string, userId: string): Promise<boolean> {
  const pending = await runRows(tx, `SELECT 1 FROM public.receiving_pallet_drafts WHERE wrr_id=$1 AND status='staged' LIMIT 1`, [wrrId]);
  if (pending.length) return false;
  const legacyPending = await runRows(tx, `SELECT 1 FROM public.receiving_pallet_scans s JOIN public.wrr_items wi ON wi.id=s.wrr_item_id WHERE wi.wrr_id=$1 AND s.status='staged' LIMIT 1`, [wrrId]);
  if (legacyPending.length) return false;
  const unresolvedExceptions = await runRows(tx, `SELECT 1 FROM public.receiving_unexpected_exceptions
    WHERE wrr_id=$1 AND status IN ('open','awaiting_receipt') LIMIT 1`, [wrrId]);
  if (unresolvedExceptions.length) return false;
  const unresolvedShortages = await runRows(tx, `SELECT 1 FROM public.receiving_discrepancies
    WHERE wrr_id=$1 AND status='open' LIMIT 1`, [wrrId]);
  if (unresolvedShortages.length) return false;
  const lines = await runRows(tx, `SELECT wi.id, wi.expected_qty, wi.expected_carton_count, wi.scanned_qty, wi.committed_at, i.spq,
      COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id=wi.id),0)::int AS received,
      EXISTS(SELECT 1 FROM public.receiving_discrepancies rd WHERE rd.wrr_item_id=wi.id AND rd.status='resolved') AS shortage_resolved,
      EXISTS(SELECT 1 FROM public.pallet_contents pc JOIN public.inspection_cases ic ON ic.lot_id=pc.lot_id
        JOIN public.lots inspected_lot ON inspected_lot.id=ic.lot_id
        WHERE pc.wrr_item_id=wi.id AND ic.context_type='inbound'
          AND (ic.status IN ('open','failed') OR inspected_lot.status='quarantined')) AS inspection
    FROM public.wrr_items wi LEFT JOIN public.items i ON i.id=wi.item_id
    WHERE wi.wrr_id=$1 ORDER BY wi.id FOR UPDATE OF wi`, [wrrId]);
  if (!lines.length || lines.some((line) => {
    const spq = Number(line.spq);
    const expectedQty = Number(line.expected_qty);
    const expected = line.expected_carton_count == null ? expectedQty / spq : Number(line.expected_carton_count);
    return !Number.isSafeInteger(spq) || spq < 1 || !Number.isSafeInteger(expectedQty)
      || !Number.isSafeInteger(expectedQty / spq) || !Number.isSafeInteger(expected) || expected < 1
      || expected !== expectedQty / spq
      || !Number.isSafeInteger(Number(line.scanned_qty)) || Number(line.scanned_qty) > expected
      || (expected !== Number(line.received) && line.shortage_resolved !== true)
      // The physical receipt is posted, but an unresolved case or quarantined
      // lot is still not available inventory. Keep the WRR open until the
      // disposition has actually changed the authoritative lot state.
      || line.inspection === true
      || (line.committed_at != null && Number(line.scanned_qty) !== expected && line.shortage_resolved !== true);
  })) return false;

  // The transaction adapter binds raw params through postgres.js unsafe(),
  // which accepts timestamp strings but rejects Date objects.
  const completedAt = new Date().toISOString();
  for (const line of lines) {
    if (line.committed_at == null) {
      await runRows(tx, `UPDATE public.wrr_items SET committed_at=$2,scanned_qty=$3,disposition=$4
        WHERE id=$1 AND committed_at IS NULL`, [line.id, completedAt, line.received, line.inspection ? "inspect" : "store"]);
    }
  }
  const closed = await runRows(tx, `UPDATE public.wrr_documents
    SET status='confirmed',confirmed_at=$2,confirmed_by_user_id=$3,updated_at=$2
    WHERE id=$1 AND status='receiving_in_progress' RETURNING id`, [wrrId, completedAt, userId]);
  return closed.length === 1;
}
