-- Allocate the legacy per-WRR-line ordering index safely for pallet-created
-- digital carton traceability rows. The WRR item lock serializes concurrent
-- receiving commits without granting receiving users general carton reads.
BEGIN;

CREATE OR REPLACE FUNCTION public.next_receiving_unit_index(p_wrr_item_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  first_index bigint;
BEGIN
  IF auth.uid() IS NULL
     OR NOT rbac_internal.has_permission('receiving', 'confirm', 'global') THEN
    RAISE EXCEPTION 'receiving.confirm is required to allocate a receiving unit index'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1 FROM public.wrr_items wi WHERE wi.id = p_wrr_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WRR item was not found' USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT COALESCE(max(iu.unit_index), 0)::bigint + 1
    INTO first_index
    FROM public.inventory_units iu
   WHERE iu.wrr_item_id = p_wrr_item_id;

  IF first_index > 2147483647 THEN
    RAISE EXCEPTION 'receiving unit index exceeds the supported range'
      USING ERRCODE = 'numeric_value_out_of_range';
  END IF;
  RETURN first_index::integer;
END;
$$;

ALTER FUNCTION public.next_receiving_unit_index(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.next_receiving_unit_index(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_receiving_unit_index(uuid) TO authenticated;

COMMIT;
