-- Stage 1 captures the permit number for the physical item/lot row being
-- staged. Keep it on the draft content so retries, edits, and splits retain it.
ALTER TABLE public.receiving_pallet_draft_contents
  ADD COLUMN IF NOT EXISTS ip_number varchar(100);
