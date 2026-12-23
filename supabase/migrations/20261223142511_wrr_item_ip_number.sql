-- Import Permit numbers are associated with the expected item/lot line.
-- The legacy WRR header column remains for historical documents.
ALTER TABLE public.wrr_items
  ADD COLUMN IF NOT EXISTS ip_number varchar(100);

INSERT INTO public.audit_action_catalog (action, audit_module, audit_severity, description)
VALUES ('receiving_lot_ip_number_updated', 'floor_stock', 'info', 'A received lot Import Permit number was added or updated.')
ON CONFLICT (action) DO NOTHING;
