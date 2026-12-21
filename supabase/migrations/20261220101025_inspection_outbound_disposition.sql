-- Record supervisor disposition of outbound damaged stock against its held
-- child Pallet ID. The inventory balance and pallet status are changed in the
-- same RLS-bound transaction as the case and disposition record.
BEGIN;

ALTER TABLE public.pallet_events
  DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events
  ADD CONSTRAINT pallet_events_type_check CHECK (event_type IN (
    'received','label_reprinted','split','breakout','placed','released',
    'outbound_created','outbound_verified','outbound_dispatched',
    'outbound_label_print_requested','source_pick_consumed',
    'turnover_palletized','inspection_hold','source_reconciled',
    'inspection_disposition'
  ));

COMMIT;