-- A staged receiving pallet is inserted before its final location is set.
-- Its carton rows may already point at one or more Storage positions.
-- Keep original pallet provenance while leaving current handling membership
-- unset until the pallet's location is established.
BEGIN;

CREATE OR REPLACE FUNCTION public.inventory_units_current_handling_unit_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  api_role boolean := NOT (
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR COALESCE((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false)
  );
  unit_row public.pallets%ROWTYPE;
  staged_receiving boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.current_handling_unit_ref IS NULL THEN
      NEW.current_handling_unit_ref := NEW.pallet_ref;
    END IF;
  ELSIF NEW.current_handling_unit_ref IS DISTINCT FROM OLD.current_handling_unit_ref THEN
    IF api_role AND NOT (
      rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR rbac_internal.has_permission('transfer', 'execute', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
      OR rbac_internal.has_permission('pallets', 'split', 'global')
      OR rbac_internal.has_permission('cartons', 'breakout', 'global')
      OR rbac_internal.has_permission('inspection', 'perform', 'global')
    ) THEN
      RAISE EXCEPTION 'an authorized receiving, transfer, pick, dispatch or inspection action is required to change the current handling unit'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF NEW.current_handling_unit_ref IS NOT NULL THEN
    SELECT * INTO unit_row FROM public.pallets
    WHERE id = NEW.current_handling_unit_ref FOR SHARE;
    IF NOT FOUND OR unit_row.status <> 'active' THEN
      RAISE EXCEPTION 'current handling unit must reference an active pallet or tote'
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF TG_OP = 'UPDATE'
       AND NEW.location_id IS DISTINCT FROM OLD.location_id
       AND NEW.location_id IS DISTINCT FROM unit_row.location_id
       AND NEW.current_handling_unit_ref = NEW.pallet_ref THEN
      NEW.current_handling_unit_ref := NULL;
      RETURN NEW;
    END IF;
    IF NEW.status IN ('available', 'reserved', 'selected', 'quarantined')
       AND NEW.location_id IS DISTINCT FROM unit_row.location_id THEN
      IF TG_OP = 'INSERT' AND NEW.current_handling_unit_ref = NEW.pallet_ref THEN
        SELECT EXISTS (
          SELECT 1 FROM public.receiving_pallet_drafts d
          WHERE d.pallet_id = unit_row.pallet_id AND d.status = 'staged'
        ) INTO staged_receiving;
        IF staged_receiving THEN
          NEW.current_handling_unit_ref := NULL;
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'carton and current handling unit must have the same current location'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
