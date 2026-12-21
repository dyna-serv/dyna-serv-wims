-- Dynamic layout uses zone as a physical tag, not as the location type.
-- Keep existing IDs/values. The old three-value zone check and its
-- zone-specific field check reject real rack zones and merged locations.
BEGIN;

ALTER TABLE public.locations
  DROP CONSTRAINT IF EXISTS locations_zone_allowed,
  DROP CONSTRAINT IF EXISTS locations_zone_fields_valid;

ALTER TABLE public.locations
  ADD CONSTRAINT locations_zone_allowed CHECK (btrim(zone) <> ''),
  ADD CONSTRAINT locations_zone_fields_valid CHECK (
    (label IS NULL OR btrim(label) <> '')
    AND (max_cbm_capacity IS NULL OR max_cbm_capacity > 0)
    AND (
      location_type <> 'storage'
      OR (label IS NOT NULL AND max_cbm_capacity IS NOT NULL)
    )
  );

COMMIT;
