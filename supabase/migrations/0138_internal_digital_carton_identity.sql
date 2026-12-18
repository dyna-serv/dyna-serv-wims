-- Digital carton identity supports inventory traceability only. Physical
-- receiving/picking/dispatch scans continue to use the original Pallet ID QR.
-- Migration 0134 retired new carton identities, which conflicts with the
-- approved 2026-12-18 Master Inventory traceability amendment.
BEGIN;

ALTER TABLE public.inventory_units
  ALTER COLUMN carton_id DROP NOT NULL;

COMMENT ON COLUMN public.inventory_units.carton_id IS
  'Internal digital carton traceability ID. Not a physical carton label or scan token. Physical scan identity remains the immutable original Pallet ID QR.';

DROP TRIGGER IF EXISTS inventory_units_no_new_carton_identity
  ON public.inventory_units;

COMMIT;
