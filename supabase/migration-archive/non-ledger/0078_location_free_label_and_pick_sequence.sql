-- specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md §3.2
-- specs/01-core-data-model/design.md "Reconciled schema changes (2026-12-10)" item 2.
-- Requirements: R-LG-10, R-LG-11, R-LG-14, R-LG-15.
--
-- A storage location label becomes free text (trimmed, 1-100 chars, unique
-- case-insensitively). rack/level/position stay as optional tags that are no
-- longer validated and no longer define the label. pick_sequence is an explicit
-- stored allocation order (backfilled from the legacy rack -> level -> position
-- order). Optional length/width/height are informational; capacity stays the
-- only enforced limit. Legacy ids, labels, tags and capacities are untouched.

ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS pick_sequence integer,
  ADD COLUMN IF NOT EXISTS length_cm numeric,
  ADD COLUMN IF NOT EXISTS width_cm numeric,
  ADD COLUMN IF NOT EXISTS height_cm numeric;
--> statement-breakpoint

-- Replace the Rack+Level-Position format rule with the free-label contract.
-- rcv/hold rows keep no label and no capacity (R-LG-14).
ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_zone_fields_valid;
--> statement-breakpoint
ALTER TABLE public.locations
  ADD CONSTRAINT locations_zone_fields_valid
    CHECK (
      (
        zone = 'storage'
        AND label IS NOT NULL
        AND btrim(label) <> ''
        AND max_cbm_capacity IS NOT NULL
        AND max_cbm_capacity > 0
      )
      OR
      (
        zone IN ('rcv', 'hold')
        AND rack IS NULL
        AND level IS NULL
        AND position IS NULL
        AND label IS NULL
        AND max_cbm_capacity IS NULL
      )
    );
--> statement-breakpoint

-- Case-insensitive uniqueness. The exact-label unique constraint
-- (locations_label_unique) is kept.
CREATE UNIQUE INDEX IF NOT EXISTS locations_label_lower_unique
  ON public.locations (lower(label));
--> statement-breakpoint

-- Backfill pick_sequence for legacy storage rows, numeric-aware
-- rack -> level -> position. Only rows with no value yet are touched, so a
-- re-run never overwrites an explicit sequence. Rows with non-numeric tags
-- (not possible under the retired format check) would sort last.
WITH ordered AS (
  SELECT id,
         row_number() OVER (
           ORDER BY rack COLLATE "C",
                    CASE WHEN level ~ '^[0-9]+$' THEN level::integer END,
                    CASE WHEN position ~ '^[0-9]+$' THEN position::integer END,
                    id
         ) AS seq
  FROM public.locations
  WHERE zone = 'storage' AND pick_sequence IS NULL AND rack IS NOT NULL
)
UPDATE public.locations l
SET pick_sequence = o.seq
FROM ordered o
WHERE l.id = o.id;
--> statement-breakpoint

COMMENT ON COLUMN public.locations.pick_sequence IS
  'Explicit allocation order for storage rows (lower is picked first). NULL for rcv/hold and for rows not yet sequenced. Amendment 2026-12-10 R-LG-15.';
