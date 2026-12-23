-- The original staged-draft guard rejected all UPDATEs to pallet_contents.
-- Pallet picking now has its own audited decrement guard; allow only that
-- transaction-local, authorized, monotonic whole-carton reduction here.
CREATE OR REPLACE FUNCTION public.pallet_contents_staged_draft_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF current_setting('app.pallet_pick_commit', true) IS DISTINCT FROM 'on'
       OR NOT rbac_internal.has_permission('pick_list', 'execute', 'global') THEN
      RAISE EXCEPTION 'pallet contents may be updated only inside an authorized audited pick transaction'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF (NEW.pallet_id, NEW.wrr_item_id, NEW.item_id, NEW.lot_id, NEW.carton_count,
        NEW.quantity, NEW.spq_snapshot, NEW.created_at)
       IS DISTINCT FROM
       (OLD.pallet_id, OLD.wrr_item_id, OLD.item_id, OLD.lot_id, OLD.carton_count,
        OLD.quantity, OLD.spq_snapshot, OLD.created_at) THEN
      RAISE EXCEPTION 'received pallet manifest rows are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.remaining_carton_count > OLD.remaining_carton_count
       OR NEW.remaining_quantity > OLD.remaining_quantity
       OR NEW.remaining_carton_count * OLD.spq_snapshot <> NEW.remaining_quantity THEN
      RAISE EXCEPTION 'remaining pallet contents may only decrease in whole SPQ quantities'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'pallet contents cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.wrr_item_id IS NULL
     AND NEW.migration_batch_id IS NOT NULL
     AND rbac_internal.has_permission('parties', 'manage', 'global')
     AND EXISTS (
       SELECT 1 FROM public.migration_batches b
       WHERE b.id = NEW.migration_batch_id AND b.status = 'committed'
     ) THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.pallets p
    JOIN public.receiving_pallet_drafts d ON d.pallet_id = p.pallet_id
    WHERE p.id = NEW.pallet_id AND p.status = 'active' AND d.status = 'staged'
  ) THEN
    RAISE EXCEPTION 'pallet contents may only be appended while a receiving draft is staged or during approved turnover palletization'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.pallet_contents_staged_draft_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_staged_draft_guard() FROM PUBLIC, anon, authenticated;
