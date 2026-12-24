-- Product Owner approved Storage label order: RackPosition-Level (A01-4).
-- Preserve location IDs and every dependent inventory/workflow row.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.locations
    WHERE zone = 'storage'
      AND (
        rack IS NULL OR btrim(rack) !~ '^[A-I]$'
        OR level IS NULL OR btrim(level) !~ '^[1-4]$'
        OR position IS NULL OR btrim(position) !~ '^[0-9]{1,2}$'
      )
  ) THEN
    RAISE EXCEPTION 'Location label migration stopped: a storage location is missing valid rack, position, or level coordinates.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.locations
    WHERE zone = 'storage'
    GROUP BY upper(btrim(rack)) || lpad((btrim(position)::integer)::text, 2, '0') || '-' || btrim(level)
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Location label migration stopped: rack, position, and level generate duplicate canonical labels.';
  END IF;
END $$;

UPDATE public.locations
SET label = upper(btrim(rack))
  || lpad((btrim(position)::integer)::text, 2, '0')
  || '-'
  || btrim(level)
WHERE zone = 'storage';

UPDATE public.locations
SET label = NULL
WHERE zone IN ('rcv', 'hold') AND label IS NOT NULL;

COMMIT;
