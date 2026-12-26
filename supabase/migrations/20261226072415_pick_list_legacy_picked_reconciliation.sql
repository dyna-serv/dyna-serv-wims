-- Existing `picked` records passed first-stage review and are still in the
-- physical picking phase. Preserve their relationships and inventory values.
UPDATE public.pick_lists
SET status = 'for_picking'::public.pick_list_status,
    updated_at = now()
WHERE status = 'picked'::public.pick_list_status;
