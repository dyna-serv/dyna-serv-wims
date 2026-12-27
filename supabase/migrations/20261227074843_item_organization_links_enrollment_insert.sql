-- Permit the authenticated item-enrollment command to link a newly created
-- item to its organization. The RLS check keeps this limited to users with
-- the canonical global items.manage capability.
GRANT INSERT ON public.item_organization_links TO authenticated;

DROP POLICY IF EXISTS item_organization_links_enrollment_insert
  ON public.item_organization_links;
CREATE POLICY item_organization_links_enrollment_insert
  ON public.item_organization_links
  FOR INSERT
  TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('items', 'manage', 'global'::public.scope_kind)
  );
