-- Repair legacy UBoT/VMI imports that created parties, items, and WRRs before
-- party_roles and party_flow_relationships were written by the importer.
--
-- The existing VMI WRR/item links are the evidence for this repair; no party
-- is classified solely because it happens to be active. This keeps unrelated
-- organizations out of the receiving selector until an administrator enrolls
-- them explicitly in Master Data.

INSERT INTO public.party_roles (party_id, role)
SELECT p.id, 'customer'::public.party_role
FROM public.parties p
WHERE p.is_active = true
  AND NOT EXISTS (
    SELECT 1
    FROM public.party_roles pr
    WHERE pr.party_id = p.id
  )
  AND (
    EXISTS (
      SELECT 1
      FROM public.wrr_documents w
      WHERE w.vendor_party_id = p.id
        AND w.flow_type = 'vmi'
    )
    OR EXISTS (
      SELECT 1
      FROM public.items i
      WHERE i.default_supplier_party_id = p.id
    )
  )
ON CONFLICT (party_id, role) DO NOTHING;
--> statement-breakpoint

INSERT INTO public.party_flow_relationships (party_id, relationship, is_active)
SELECT p.id, 'vmi_customer', true
FROM public.parties p
WHERE p.is_active = true
  AND EXISTS (
    SELECT 1
    FROM public.party_roles pr
    WHERE pr.party_id = p.id
      AND pr.role = 'customer'
  )
  AND (
    EXISTS (
      SELECT 1
      FROM public.wrr_documents w
      WHERE w.vendor_party_id = p.id
        AND w.flow_type = 'vmi'
    )
    OR EXISTS (
      SELECT 1
      FROM public.items i
      WHERE i.default_supplier_party_id = p.id
    )
  )
ON CONFLICT (party_id, relationship) DO UPDATE
SET is_active = true,
    updated_at = now();
