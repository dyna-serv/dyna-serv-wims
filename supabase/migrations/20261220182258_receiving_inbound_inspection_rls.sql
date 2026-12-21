-- Allow the receiving commit to open an inbound Inspection case and attach
-- the operator's non-conformance note in the same RLS-bound transaction.
-- This does not grant receiving staff authority to resolve the case.
BEGIN;

DROP POLICY IF EXISTS inspection_cases_insert ON public.inspection_cases;
CREATE POLICY inspection_cases_insert ON public.inspection_cases
  FOR INSERT TO authenticated
  WITH CHECK (
    opened_by = auth.uid()
    AND (
      rbac_internal.has_permission('inspection', 'perform', 'global')
      OR (
        rbac_internal.has_permission('receiving', 'confirm', 'global')
        AND context_type = 'inbound'
        AND source_ref_type = 'wrr_item'
        AND EXISTS (
          SELECT 1 FROM public.wrr_items wi
          JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
          WHERE wi.id = source_ref_id
            AND wi.item_id = inspection_cases.item_id
            AND wd.vendor_party_id = inspection_cases.party_id
            AND wd.flow_type = inspection_cases.flow_type
        )
      )
    )
  );

DROP POLICY IF EXISTS inspection_evidence_insert ON public.inspection_evidence;
CREATE POLICY inspection_evidence_insert ON public.inspection_evidence
  FOR INSERT TO authenticated
  WITH CHECK (
    captured_by = auth.uid()
    AND (
      rbac_internal.has_permission('inspection', 'perform', 'global')
      OR (
        rbac_internal.has_permission('receiving', 'confirm', 'global')
        AND EXISTS (
          SELECT 1 FROM public.inspection_cases ic
          WHERE ic.id = inspection_case_id
            AND ic.context_type = 'inbound'
            AND ic.source_ref_type = 'wrr_item'
            AND ic.opened_by = auth.uid()
        )
      )
    )
  );

COMMIT;
