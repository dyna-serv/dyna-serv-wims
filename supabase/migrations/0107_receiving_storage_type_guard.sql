-- Allow receiving placement in every active storage-type location, regardless of physical zone tag.

-- Keep the original authorization, identity, and transaction guards from 0081.

BEGIN;

CREATE OR REPLACE FUNCTION public.receiving_location_usable(p_location_id uuid, p_lot_group_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (rbac_internal.has_permission('receiving', 'scan', 'global')
          OR rbac_internal.has_permission('receiving', 'confirm', 'global')) THEN
    RAISE EXCEPTION 'receiving.scan or receiving.confirm is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.locations l
    JOIN public.receiving_lot_groups g ON g.id = p_lot_group_id
    WHERE l.id = p_location_id AND l.is_active
      AND ((g.destination = 'storage' AND l.location_type = 'storage')
           OR (g.destination = 'inspection' AND l.location_type = 'inspection'))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.receiving_pallet_scans_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  api_role boolean := NOT (
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR COALESCE((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false)
  );
  line_committed timestamptz;
  group_dest text;
BEGIN
  IF OLD.status <> 'staged' THEN
    RAISE EXCEPTION 'a committed pallet scan is read-only history' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.wrr_item_id IS DISTINCT FROM OLD.wrr_item_id
     OR NEW.lot_group_id IS DISTINCT FROM OLD.lot_group_id
     OR NEW.pallet_id IS DISTINCT FROM OLD.pallet_id
     OR NEW.external_reference IS DISTINCT FROM OLD.external_reference
     OR NEW.parent_scan_id IS DISTINCT FROM OLD.parent_scan_id
     OR NEW.counted_by IS DISTINCT FROM OLD.counted_by
     OR NEW.counted_at IS DISTINCT FROM OLD.counted_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
     OR NEW.split_request_id IS DISTINCT FROM OLD.split_request_id
     OR NEW.split_ordinal IS DISTINCT FROM OLD.split_ordinal THEN
    RAISE EXCEPTION 'pallet scan identity columns are immutable' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status <> 'committed' THEN
      RAISE EXCEPTION 'a pallet scan can only move from staged to committed' USING ERRCODE = 'check_violation';
    END IF;
    IF api_role AND NOT rbac_internal.has_permission('receiving', 'confirm', 'global') THEN
      RAISE EXCEPTION 'receiving.confirm is required to commit a pallet scan' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.location_id IS DISTINCT FROM OLD.location_id
       OR NEW.carton_count IS DISTINCT FROM OLD.carton_count
       OR NEW.placed_by IS DISTINCT FROM OLD.placed_by
       OR NEW.placed_at IS DISTINCT FROM OLD.placed_at THEN
      RAISE EXCEPTION 'the commit cannot also change position or count' USING ERRCODE = 'check_violation';
    END IF;
    SELECT wi.committed_at INTO line_committed FROM public.wrr_items wi WHERE wi.id = OLD.wrr_item_id;
    IF line_committed IS NULL THEN
      RAISE EXCEPTION 'the line must be committed before its pallet scans are' USING ERRCODE = 'check_violation';
    END IF;
    SELECT g.destination INTO group_dest FROM public.receiving_lot_groups g WHERE g.id = OLD.lot_group_id;
    IF NEW.committed_pallet_uuid IS NULL THEN
      IF group_dest IS DISTINCT FROM 'missing' THEN
        RAISE EXCEPTION 'a received pallet scan must reference its pallet' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NOT EXISTS (
      SELECT 1 FROM public.pallets p
      WHERE p.id = NEW.committed_pallet_uuid
        AND p.wrr_item_id = OLD.wrr_item_id
        AND lower(btrim(p.pallet_id)) = lower(btrim(OLD.pallet_id))
    ) THEN
      RAISE EXCEPTION 'committed_pallet_uuid must reference this line''s pallet with the same Pallet ID'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- status unchanged (still staged).
  IF NEW.committed_pallet_uuid IS DISTINCT FROM OLD.committed_pallet_uuid THEN
    RAISE EXCEPTION 'committed_pallet_uuid is set only by the commit' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN
    IF NEW.location_id IS NULL THEN
      RAISE EXCEPTION 'a staged position cannot be cleared here' USING ERRCODE = 'check_violation';
    END IF;
    IF api_role THEN
      -- locations is read-restricted, so API callers use the definer helper. The
      -- position type must match the pallet's lot group destination.
      IF NOT public.receiving_location_usable(NEW.location_id, OLD.lot_group_id) THEN
        RAISE EXCEPTION 'the position does not exist, is not active, or does not suit the destination'
          USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.placed_by IS DISTINCT FROM public.receiving_actor_id() THEN
        RAISE EXCEPTION 'placed_by must be the signed-in user' USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF NEW.placed_at IS NULL THEN
        RAISE EXCEPTION 'placed_at is required when a position is set' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NOT EXISTS (
      SELECT 1 FROM public.locations l JOIN public.receiving_lot_groups g ON g.id = OLD.lot_group_id
      WHERE l.id = NEW.location_id AND l.is_active
        AND ((g.destination = 'storage' AND l.location_type = 'storage')
             OR (g.destination = 'inspection' AND l.location_type = 'inspection'))
    ) THEN
      RAISE EXCEPTION 'the position does not exist, is not active, or does not suit the destination'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.placed_by IS DISTINCT FROM OLD.placed_by OR NEW.placed_at IS DISTINCT FROM OLD.placed_at THEN
    RAISE EXCEPTION 'placed_by and placed_at change only with the position' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;

