-- Capacity guards are internal trigger/function dependencies, not client RPCs.
REVOKE ALL ON FUNCTION public.assert_storage_position_capacity(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.assert_storage_position_reservation(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assert_storage_position_capacity(uuid)
  TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION public.assert_storage_position_reservation(uuid)
  TO warehouse_layout_writer;

REVOKE ALL ON FUNCTION public.enforce_storage_position_capacity_from_allocation()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_storage_position_capacity_from_pallet()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.validate_storage_location_capacity_update()
  FROM PUBLIC, anon, authenticated, service_role;