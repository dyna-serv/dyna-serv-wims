-- Active transfer endpoints must be operational storage locations.
BEGIN;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT ON public.locations TO warehouse_layout_writer;
CREATE OR REPLACE FUNCTION public.warehouse_transfer_destination_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_active boolean; v_type public.location_type;
BEGIN
  IF NEW.status IN ('staged','in_progress') THEN
    SELECT is_active,location_type INTO v_active,v_type FROM public.locations WHERE id=NEW.from_location_id FOR SHARE;
    IF NOT coalesce(v_active,false) OR v_type IS DISTINCT FROM 'storage' THEN
      RAISE EXCEPTION 'An active transfer needs an active storage source location.' USING ERRCODE='23514';
    END IF;
    SELECT is_active,location_type INTO v_active,v_type FROM public.locations WHERE id=NEW.to_location_id FOR SHARE;
    IF NOT coalesce(v_active,false) OR v_type IS DISTINCT FROM 'storage' THEN
      RAISE EXCEPTION 'An active transfer needs an active storage destination location.' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.warehouse_transfer_destination_guard() OWNER TO warehouse_layout_writer;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;
