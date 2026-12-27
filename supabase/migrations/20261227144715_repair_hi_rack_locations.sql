-- Restore the authoritative 2 x 12 H/I rack grids and retire malformed,
-- empty location rows without deleting historical location identities.
BEGIN;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.warehouse_racks WHERE code IN ('H','I') AND is_active
      AND level_count=2 AND position_count=12) <> 2 THEN
    RAISE EXCEPTION 'H/I rack geometry must be active and exactly 2 x 12 before repair.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.warehouse_racks r
    WHERE r.code IN ('H','I') AND (
      (SELECT count(*) FROM public.warehouse_map_cells c WHERE c.rack_id=r.id) <> 24
      OR EXISTS (SELECT 1 FROM public.warehouse_map_cells c WHERE c.rack_id=r.id
                 AND (c.level_number NOT BETWEEN 1 AND 2 OR c.position_number NOT BETWEEN 1 AND 12))
    )
  ) THEN
    RAISE EXCEPTION 'H/I map cells do not match the authoritative 2 x 12 geometry.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.locations l
    WHERE l.rack IN ('H','I')
      AND l.label !~ '^[HI][12]-(0[1-9]|1[0-2])$'
      AND (
        EXISTS (SELECT 1 FROM public.pallets p
                WHERE p.location_id=l.id AND coalesce(p.carton_count,0)>0)
        OR EXISTS (SELECT 1 FROM public.pallet_location_allocations a
                   WHERE a.location_id=l.id AND coalesce(a.carton_count,0)>0)
        OR EXISTS (SELECT 1 FROM public.receiving_pallet_draft_allocations a
                   JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
                   WHERE a.location_id=l.id AND d.status='staged' AND coalesce(a.carton_count,0)>0)
        OR EXISTS (SELECT 1 FROM public.lot_location_balances b
                   WHERE b.location_id=l.id
                     AND (coalesce(b.qty_remaining,0)>0 OR coalesce(b.qty_committed,0)>0))
        OR EXISTS (SELECT 1 FROM public.inventory_units u WHERE u.location_id=l.id)
        OR EXISTS (SELECT 1 FROM public.warehouse_location_merge_members m
                   WHERE m.component_location_id=l.id AND m.ended_at IS NULL)
      )
  ) THEN
    RAISE EXCEPTION 'Malformed H/I location rows still contain or participate in stock; reconcile them before archiving.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.locations l
    WHERE l.label ~ '^[HI][12]-(0[1-9]|1[0-2])$' AND l.rack NOT IN ('H','I')
  ) THEN
    RAISE EXCEPTION 'A required H/I location label is already owned by another rack.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.warehouse_map_cells c
    JOIN public.warehouse_racks r ON r.id=c.rack_id
    JOIN public.locations l ON l.id=c.location_id
    WHERE r.code IN ('H','I')
      AND l.label <> r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0')
  ) THEN
    RAISE EXCEPTION 'An H/I map cell is linked to a differently labelled location; reconcile it before relinking.';
  END IF;
END $$;

-- Use the correct rack defaults for future location creation as well.
UPDATE public.warehouse_racks
SET default_length_cm=194,
    default_width_cm=43,
    default_height_cm=165,
    default_max_cbm=1.3764,
    updated_at=now()
WHERE code IN ('H','I')
  AND (default_length_cm IS DISTINCT FROM 194
    OR default_width_cm IS DISTINCT FROM 43
    OR default_height_cm IS DISTINCT FROM 165
    OR default_max_cbm IS DISTINCT FROM 1.3764);

-- Fill every authoritative H/I grid position. Existing valid identities are
-- retained; only genuinely missing labels receive new location rows.
INSERT INTO public.locations (
  zone,rack,level,position,label,location_type,max_cbm_capacity,
  length_cm,width_cm,height_cm,is_active
)
SELECT r.code,r.code,c.level_number::text,lpad(c.position_number::text,2,'0'),
       r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0'),
       'storage',1.3764,194,43,165,true
FROM public.warehouse_map_cells c
JOIN public.warehouse_racks r ON r.id=c.rack_id
WHERE r.code IN ('H','I')
  AND c.level_number BETWEEN 1 AND 2
  AND c.position_number BETWEEN 1 AND 12
  AND NOT EXISTS (
    SELECT 1 FROM public.locations l
    WHERE l.label=r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0')
  );

-- Correct target location records only when a value is actually wrong, so
-- unchanged stock-bearing positions do not invoke capacity-change guards.
UPDATE public.locations l
SET zone=r.code,
    rack=r.code,
    level=c.level_number::text,
    position=lpad(c.position_number::text,2,'0'),
    location_type='storage',
    max_cbm_capacity=1.3764,
    length_cm=194,
    width_cm=43,
    height_cm=165,
    is_active=true
FROM public.warehouse_map_cells c
JOIN public.warehouse_racks r ON r.id=c.rack_id
WHERE r.code IN ('H','I')
  AND c.level_number BETWEEN 1 AND 2
  AND c.position_number BETWEEN 1 AND 12
  AND l.label=r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0')
  AND (l.zone IS DISTINCT FROM r.code
    OR l.rack IS DISTINCT FROM r.code
    OR l.level IS DISTINCT FROM c.level_number::text
    OR l.position IS DISTINCT FROM lpad(c.position_number::text,2,'0')
    OR l.location_type IS DISTINCT FROM 'storage'::public.location_type
    OR l.max_cbm_capacity IS DISTINCT FROM 1.3764
    OR l.length_cm IS DISTINCT FROM 194
    OR l.width_cm IS DISTINCT FROM 43
    OR l.height_cm IS DISTINCT FROM 165
    OR l.is_active IS DISTINCT FROM true);

-- Link each map cell to its canonical location, make it selectable, and
-- remove stale cell-level overrides so effective capacity comes from locations.
UPDATE public.warehouse_map_cells c
SET location_id=l.id,
    is_disabled=false,
    length_cm=194,
    width_cm=43,
    height_cm=165,
    max_cbm_override=NULL
FROM public.warehouse_racks r
JOIN public.locations l ON l.rack=r.code
WHERE r.id=c.rack_id
  AND r.code IN ('H','I')
  AND c.level_number BETWEEN 1 AND 2
  AND c.position_number BETWEEN 1 AND 12
  AND l.label=r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0');

-- The malformed generated rows have no current stock or active commitments.
-- Keep them for history, but hide them from receiving and map selection.
UPDATE public.locations l
SET is_active=false,
    location_type='storage',
    max_cbm_capacity=1.3764,
    length_cm=194,
    width_cm=43,
    height_cm=165
WHERE l.rack IN ('H','I')
  AND l.label !~ '^[HI][12]-(0[1-9]|1[0-2])$'
  AND (l.is_active IS DISTINCT FROM false
    OR l.location_type IS DISTINCT FROM 'storage'::public.location_type
    OR l.max_cbm_capacity IS DISTINCT FROM 1.3764
    OR l.length_cm IS DISTINCT FROM 194
    OR l.width_cm IS DISTINCT FROM 43
    OR l.height_cm IS DISTINCT FROM 165);

-- Repair the saved baseline used by Restore Defaults. The previous baseline
-- incorrectly stored the 165 cm height as a CBM value.
UPDATE public.warehouse_location_capacity_settings s
SET baseline_max_cbm=1.3764,
    baseline_length_cm=194,
    baseline_width_cm=43,
    baseline_height_cm=165,
    updated_at=now()
FROM public.locations l
WHERE l.id=s.location_id
  AND l.rack IN ('H','I')
  AND (s.baseline_max_cbm IS DISTINCT FROM 1.3764
    OR s.baseline_length_cm IS DISTINCT FROM 194
    OR s.baseline_width_cm IS DISTINCT FROM 43
    OR s.baseline_height_cm IS DISTINCT FROM 165);

DO $$
DECLARE
  v_h integer;
  v_i integer;
BEGIN
  SELECT count(*) INTO v_h
  FROM public.warehouse_map_cells c JOIN public.warehouse_racks r ON r.id=c.rack_id
  JOIN public.locations l ON l.id=c.location_id
  WHERE r.code='H' AND c.level_number BETWEEN 1 AND 2 AND c.position_number BETWEEN 1 AND 12
    AND l.label=r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0')
    AND NOT c.is_disabled;
  SELECT count(*) INTO v_i
  FROM public.warehouse_map_cells c JOIN public.warehouse_racks r ON r.id=c.rack_id
  JOIN public.locations l ON l.id=c.location_id
  WHERE r.code='I' AND c.level_number BETWEEN 1 AND 2 AND c.position_number BETWEEN 1 AND 12
    AND l.label=r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0')
    AND NOT c.is_disabled;
  IF v_h <> 24 OR v_i <> 24 THEN
    RAISE EXCEPTION 'H/I map repair validation failed: H %, I % mapped cells.',v_h,v_i;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.locations l
    WHERE l.rack IN ('H','I') AND l.label ~ '^[HI][12]-(0[1-9]|1[0-2])$'
      AND (l.max_cbm_capacity IS DISTINCT FROM 1.3764
        OR l.length_cm IS DISTINCT FROM 194 OR l.width_cm IS DISTINCT FROM 43
        OR l.height_cm IS DISTINCT FROM 165 OR l.location_type IS DISTINCT FROM 'storage'::public.location_type
        OR NOT l.is_active)
  ) THEN
    RAISE EXCEPTION 'H/I canonical location capacity or dimensions validation failed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.warehouse_map_cells c JOIN public.warehouse_racks r ON r.id=c.rack_id
    WHERE r.code IN ('H','I') AND c.level_number BETWEEN 1 AND 2 AND c.position_number BETWEEN 1 AND 12
      AND c.location_id IS NULL
  ) THEN
    RAISE EXCEPTION 'H/I map repair left an unlinked grid cell.';
  END IF;
END $$;

UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
COMMIT;
