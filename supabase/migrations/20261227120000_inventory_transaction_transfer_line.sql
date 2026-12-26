-- Restore transfer-line traceability on immutable inventory movements.
-- Forward migration based on migration-archive/non-ledger/0121.
BEGIN;

ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS transfer_line_id uuid
  REFERENCES public.transfer_lines(id) ON DELETE RESTRICT;

ALTER TABLE public.inventory_transactions
  DROP CONSTRAINT IF EXISTS inventory_transactions_transfer_line_type_check;
ALTER TABLE public.inventory_transactions
  ADD CONSTRAINT inventory_transactions_transfer_line_type_check
  CHECK (transfer_line_id IS NULL OR movement_type = 'transfer');

CREATE UNIQUE INDEX IF NOT EXISTS inventory_transactions_transfer_line_unique
  ON public.inventory_transactions (transfer_line_id)
  WHERE transfer_line_id IS NOT NULL;

COMMENT ON COLUMN public.inventory_transactions.transfer_line_id IS
  'Exact transfer request line that caused this immutable movement; one ledger transaction per completed line.';

COMMIT;
