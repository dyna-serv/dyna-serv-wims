-- Replace the legacy 165 cm height value that was stored as CBM on racks A-G.
-- Existing configured locations establish the physical dimensions and capacity.
-- The update changes location metadata only; it does not touch stock records.
BEGIN;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.warehouse_racks
      WHERE code IN ('A','B','C','D','E','F','G') AND is_active) <> 7 THEN
    RAISE EXCEPTION 'Expected active rack defaults A-G before repairing legacy CBM values.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.locations
    WHERE rack IN ('A','B','C','D','E','F','G')
      AND length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL
      AND (length_cm IS DISTINCT FROM 194 OR width_cm IS DISTINCT FROM 43 OR height_cm IS DISTINCT FROM 165)
  ) THEN
    RAISE EXCEPTION 'A-G contain conflicting measured location dimensions; review before applying the shared rack capacity.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.locations l
    WHERE l.rack IN ('A','B','C','D','E','F','G')
      AND l.max_cbm_capacity=165
      AND (
        EXISTS (SELECT 1 FROM public.lot_location_balances b
                WHERE b.location_id=l.id AND (coalesce(b.qty_remaining,0)>0 OR coalesce(b.qty_committed,0)>0))
        OR EXISTS (SELECT 1 FROM public.inventory_units u WHERE u.location_id=l.id)
        OR EXISTS (SELECT 1 FROM public.pallets p
                   WHERE p.status='active' AND (p.location_id=l.id OR EXISTS (
                     SELECT 1 FROM public.pallet_location_allocations a
                     WHERE a.pallet_uuid=p.id AND a.location_id=l.id)))
        OR EXISTS (SELECT 1 FROM public.receiving_pallet_draft_allocations a
                   JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
                   WHERE a.location_id=l.id AND d.status='staged')
      )
  ) THEN
    RAISE EXCEPTION 'A-G positions with the invalid 165 CBM value contain stock or staged pallets; reconcile before changing capacity.';
  END IF;
END $$;

-- New positions inherit real dimensions and a CBM value instead of the
-- historical height value. Existing A-G positions already establish these
-- measurements; do not change their map geometry.
UPDATE public.warehouse_racks
SET default_length_cm=194,
    default_width_cm=43,
    default_height_cm=165,
    default_max_cbm=1.3764,
    updated_at=now()
WHERE code IN ('A','B','C','D','E','F','G')
  AND (default_length_cm IS DISTINCT FROM 194
    OR default_width_cm IS DISTINCT FROM 43
    OR default_height_cm IS DISTINCT FROM 165
    OR default_max_cbm IS DISTINCT FROM 1.3764);

-- Only the empty, unconfigured A-G positions have a live 165 CBM value.
UPDATE public.locations
SET length_cm=coalesce(length_cm,194),
    width_cm=coalesce(width_cm,43),
    height_cm=coalesce(height_cm,165),
    max_cbm_capacity=CASE WHEN max_cbm_capacity=165 THEN 1.3764 ELSE max_cbm_capacity END
WHERE rack IN ('A','B','C','D','E','F','G')
  AND (max_cbm_capacity=165 OR length_cm IS NULL OR width_cm IS NULL OR height_cm IS NULL);

-- Restore Defaults must use the corrected baseline too.
UPDATE public.warehouse_location_capacity_settings s
SET baseline_max_cbm=1.3764,
    baseline_length_cm=coalesce(s.baseline_length_cm,194),
    baseline_width_cm=coalesce(s.baseline_width_cm,43),
    baseline_height_cm=coalesce(s.baseline_height_cm,165),
    updated_at=now()
FROM public.locations l
WHERE l.id=s.location_id
  AND l.rack IN ('A','B','C','D','E','F','G')
  AND (s.baseline_max_cbm=165 OR s.baseline_length_cm IS NULL
    OR s.baseline_width_cm IS NULL OR s.baseline_height_cm IS NULL);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.locations
    WHERE rack IN ('A','B','C','D','E','F','G')
      AND (max_cbm_capacity IS DISTINCT FROM 1.3764
        OR length_cm IS DISTINCT FROM 194 OR width_cm IS DISTINCT FROM 43 OR height_cm IS DISTINCT FROM 165)
  ) THEN
    RAISE EXCEPTION 'A-G location capacity verification failed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.warehouse_racks
    WHERE code IN ('A','B','C','D','E','F','G')
      AND (default_max_cbm IS DISTINCT FROM 1.3764 OR default_length_cm IS DISTINCT FROM 194
        OR default_width_cm IS DISTINCT FROM 43 OR default_height_cm IS DISTINCT FROM 165)
  ) THEN
    RAISE EXCEPTION 'A-G rack default verification failed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.warehouse_location_capacity_settings s
    JOIN public.locations l ON l.id=s.location_id
    WHERE l.rack IN ('A','B','C','D','E','F','G')
      AND (s.baseline_max_cbm IS DISTINCT FROM 1.3764
        OR s.baseline_length_cm IS DISTINCT FROM 194
        OR s.baseline_width_cm IS DISTINCT FROM 43
        OR s.baseline_height_cm IS DISTINCT FROM 165)
  ) THEN
    RAISE EXCEPTION 'A-G restore baseline verification failed.';
  END IF;
END $$;

UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
COMMIT;
