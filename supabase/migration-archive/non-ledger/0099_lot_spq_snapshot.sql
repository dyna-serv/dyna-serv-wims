-- Preserve the packaging quantity used when a lot entered inventory.
-- Existing hosted databases may already have this column from the carton
-- traceability rollout; IF NOT EXISTS keeps this migration safe there.

ALTER TABLE public.lots
  ADD COLUMN IF NOT EXISTS spq_snapshot integer;
--> statement-breakpoint

UPDATE public.lots l
SET spq_snapshot = GREATEST(COALESCE(i.spq, 1), 1)
FROM public.items i
WHERE i.id = l.item_id
  AND l.spq_snapshot IS NULL;
--> statement-breakpoint

ALTER TABLE public.lots
  ALTER COLUMN spq_snapshot SET NOT NULL;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'lots_spq_snapshot_positive'
      AND conrelid = 'public.lots'::regclass
  ) THEN
    ALTER TABLE public.lots
      ADD CONSTRAINT lots_spq_snapshot_positive CHECK (spq_snapshot > 0);
  END IF;
END $$;
