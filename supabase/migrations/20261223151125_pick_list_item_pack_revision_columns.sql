-- Align pick_list_items with the approved whole-box snapshot and revision model.
-- These columns are written by Pick List generation and read by the queue.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'withdrawal_pack_policy' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.withdrawal_pack_policy AS ENUM ('required', 'advisory', 'loose_allowed');
  END IF;
END $$;

ALTER TABLE public.pick_list_items
  ADD COLUMN IF NOT EXISTS loose_unit_quantity integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pack_policy_snapshot public.withdrawal_pack_policy,
  ADD COLUMN IF NOT EXISTS superseded_at timestamptz,
  ADD COLUMN IF NOT EXISTS superseded_by_revision_id uuid;

UPDATE public.pick_list_items
SET pack_policy_snapshot = 'required'
WHERE pack_policy_snapshot IS NULL;

ALTER TABLE public.pick_list_items
  ALTER COLUMN pack_policy_snapshot SET NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'pick_list_items_pack_quantity_conservation'
      AND conrelid = 'public.pick_list_items'::regclass
  ) THEN
    ALTER TABLE public.pick_list_items
      ADD CONSTRAINT pick_list_items_pack_quantity_conservation
      CHECK (loose_unit_quantity >= 0 AND loose_unit_quantity < spq AND qty = number_of_boxes * spq + loose_unit_quantity);
  END IF;
END $$;
