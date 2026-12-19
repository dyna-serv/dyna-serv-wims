-- Repair mixed-pallet WRRs whose entire expected manifest was already posted
-- to Inventory but whose document status remained receiving_in_progress.
-- This changes only WRR reconciliation fields; it never creates or edits stock.
BEGIN;

DO $$
DECLARE
  receipt record;
  line record;
BEGIN
  FOR receipt IN
    SELECT w.id, last_commit.committed_by
    FROM public.wrr_documents w
    JOIN LATERAL (
      SELECT c.committed_by
      FROM public.receiving_pallet_commits c
      JOIN public.receiving_pallet_drafts d ON d.id = c.draft_id
      WHERE d.wrr_id = w.id AND d.status = 'committed'
      ORDER BY c.created_at DESC, c.id DESC LIMIT 1
    ) last_commit ON true
    WHERE w.status = 'receiving_in_progress'
    ORDER BY w.id
    FOR UPDATE OF w
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.wrr_items wi WHERE wi.wrr_id = receipt.id)
       OR EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.wrr_id = receipt.id AND d.status = 'staged')
       OR EXISTS (
         SELECT 1 FROM public.receiving_pallet_scans s
         JOIN public.wrr_items wi ON wi.id = s.wrr_item_id
         WHERE wi.wrr_id = receipt.id AND s.status = 'staged'
       )
       OR EXISTS (
         SELECT 1 FROM public.wrr_items wi
         LEFT JOIN public.items i ON i.id = wi.item_id
         WHERE wi.wrr_id = receipt.id
           AND (i.spq IS NULL OR i.spq < 1
             OR mod(wi.expected_qty, NULLIF(i.spq, 0)) <> 0
             OR (wi.expected_carton_count IS NOT NULL AND wi.expected_carton_count <> wi.expected_qty / NULLIF(i.spq, 0))
             OR COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id = wi.id), 0)
                <> COALESCE(wi.expected_carton_count, wi.expected_qty / NULLIF(i.spq, 0))
             OR wi.scanned_qty > COALESCE(wi.expected_carton_count, wi.expected_qty / NULLIF(i.spq, 0))
             OR (wi.committed_at IS NOT NULL AND wi.scanned_qty <> COALESCE(wi.expected_carton_count, wi.expected_qty / NULLIF(i.spq, 0))))
       ) THEN
      CONTINUE;
    END IF;

    FOR line IN
      SELECT wi.id,
        COALESCE(wi.expected_carton_count, wi.expected_qty / i.spq) AS expected,
        EXISTS (
          SELECT 1 FROM public.pallet_contents pc
          JOIN public.inspection_cases ic ON ic.lot_id = pc.lot_id
          WHERE pc.wrr_item_id = wi.id AND ic.status IN ('open', 'failed')
        ) AS inspection
      FROM public.wrr_items wi JOIN public.items i ON i.id = wi.item_id
      WHERE wi.wrr_id = receipt.id AND wi.committed_at IS NULL
      ORDER BY wi.id FOR UPDATE OF wi
    LOOP
      UPDATE public.wrr_items
      SET committed_at = now(), scanned_qty = line.expected,
          disposition = CASE WHEN line.inspection THEN 'inspect' ELSE 'store' END
      WHERE id = line.id AND committed_at IS NULL;
    END LOOP;

    UPDATE public.wrr_documents
    SET status = 'confirmed', confirmed_at = now(),
        confirmed_by_user_id = receipt.committed_by, updated_at = now()
    WHERE id = receipt.id AND status = 'receiving_in_progress';
  END LOOP;
END;
$$;

COMMIT;
