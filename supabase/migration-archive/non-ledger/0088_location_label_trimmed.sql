-- Location labels are stored trimmed and never blank.
--
-- Requirement: specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md
--   R-LG-10 "accept a label as free text after trimming, 1-100 characters,
--   unique within the warehouse, case-insensitive".
-- 0078's header says labels are trimmed, but its CHECK only tests
-- btrim(label) <> '' (spaces only), so a tab-, newline- or NBSP-only label and
-- an untrimmed label such as ' A1-01 ' were accepted, and ' A1-01 ' did not
-- collide with 'A1-01' under locations_label_lower_unique.
--
-- 1. locations_label_trimmed: a non-NULL label equals itself with leading and
--    trailing whitespace and U+00A0 removed (the same expression as the pallet
--    ID rule in 0079), and is not empty. NULL stays allowed (rcv/hold rows;
--    locations_zone_fields_valid still requires a label for storage rows).
-- 2. locations_label_no_control_chars: no control characters ([[:cntrl:]])
--    and no zero-width characters (U+200B, U+200C, U+200D, U+2060, U+FEFF)
--    anywhere in the label. An inner newline or tab cannot be scanned or
--    printed as one label, and a zero-width character makes two labels that
--    look identical compare as different (defeating R-LG-10 uniqueness).
--    Separate constraint so it can be changed on its own.
-- 3. Existing rows are never rewritten or deleted. Each constraint is added
--    NOT VALID and validated only when no existing row violates it; otherwise
--    it stays NOT VALID (still enforced for every new or updated row) and a
--    NOTICE reports the count.
-- 4. Case-insensitive uniqueness: with every row trimmed, the existing
--    locations_label_lower_unique (lower(label), 0078) already covers trimmed
--    labels. Only if the trim constraint could not be validated is a unique
--    index on the trimmed, lower-cased label added, and only if existing rows
--    do not already collide under it (reported otherwise).
-- The 100-character limit stays with varchar(100).

BEGIN;

ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_label_trimmed;
--> statement-breakpoint
ALTER TABLE public.locations ADD CONSTRAINT locations_label_trimmed
  CHECK (
    label IS NULL
    OR (label = regexp_replace(label, '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g') AND label <> '')
  ) NOT VALID;
--> statement-breakpoint

ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_label_no_control_chars;
--> statement-breakpoint
ALTER TABLE public.locations ADD CONSTRAINT locations_label_no_control_chars
  CHECK (label IS NULL OR label !~ '[[:cntrl:]\u200b\u200c\u200d\u2060\ufeff]') NOT VALID;
--> statement-breakpoint

DO $$
DECLARE
  untrimmed bigint;
  with_controls bigint;
  collisions bigint;
BEGIN
  SELECT count(*) INTO untrimmed FROM public.locations
  WHERE label IS NOT NULL
    AND NOT (label = regexp_replace(label, '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g') AND label <> '');
  SELECT count(*) INTO with_controls FROM public.locations
  WHERE label IS NOT NULL AND label ~ '[[:cntrl:]\u200b\u200c\u200d\u2060\ufeff]';

  IF untrimmed = 0 THEN
    ALTER TABLE public.locations VALIDATE CONSTRAINT locations_label_trimmed;
  ELSE
    RAISE NOTICE '0088: % existing location label(s) are untrimmed or blank; locations_label_trimmed left NOT VALID (enforced for new and updated rows only). Existing rows were not changed.', untrimmed;

    SELECT count(*) INTO collisions FROM (
      SELECT lower(regexp_replace(label, '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g'))
      FROM public.locations WHERE label IS NOT NULL
      GROUP BY 1 HAVING count(*) > 1
    ) d;
    IF collisions = 0 THEN
      CREATE UNIQUE INDEX IF NOT EXISTS locations_label_trimmed_lower_unique
        ON public.locations (lower(regexp_replace(label, '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g')));
    ELSE
      RAISE NOTICE '0088: % trimmed, case-insensitive label value(s) are shared by more than one existing location; no trimmed unique index created. Resolve the duplicates, then add it.', collisions;
    END IF;
  END IF;

  IF with_controls = 0 THEN
    ALTER TABLE public.locations VALIDATE CONSTRAINT locations_label_no_control_chars;
  ELSE
    RAISE NOTICE '0088: % existing location label(s) contain control or zero-width characters; locations_label_no_control_chars left NOT VALID (enforced for new and updated rows only). Existing rows were not changed.', with_controls;
  END IF;
END $$;

COMMIT;
