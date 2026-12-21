-- Private resumable form state for Master Data item enrollment from WRR.
-- This table is not a WRR and never creates inventory or receiving records.
BEGIN;

CREATE TABLE IF NOT EXISTS public.wrr_creation_drafts (
  id uuid PRIMARY KEY,
  created_by_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vendor_party_id uuid NOT NULL REFERENCES public.parties(id),
  flow_type public.flow_type NOT NULL CHECK (flow_type IN ('vmi', 'trading', 'supplies')),
  form_payload jsonb NOT NULL CHECK (jsonb_typeof(form_payload) = 'object'),
  target_line_key varchar(100),
  resolved_item_id uuid REFERENCES public.items(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wrr_creation_drafts_owner_id_idx
  ON public.wrr_creation_drafts (created_by_user_id, id);

ALTER TABLE public.wrr_creation_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wrr_creation_drafts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.wrr_creation_drafts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wrr_creation_drafts TO authenticated;

DROP POLICY IF EXISTS wrr_creation_drafts_select ON public.wrr_creation_drafts;
CREATE POLICY wrr_creation_drafts_select ON public.wrr_creation_drafts
  FOR SELECT TO authenticated
  USING (
    created_by_user_id = auth.uid()
    AND rbac_internal.has_permission('receiving', 'confirm', 'global')
  );

DROP POLICY IF EXISTS wrr_creation_drafts_insert ON public.wrr_creation_drafts;
CREATE POLICY wrr_creation_drafts_insert ON public.wrr_creation_drafts
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by_user_id = auth.uid()
    AND rbac_internal.has_permission('receiving', 'confirm', 'global')
  );

DROP POLICY IF EXISTS wrr_creation_drafts_update ON public.wrr_creation_drafts;
CREATE POLICY wrr_creation_drafts_update ON public.wrr_creation_drafts
  FOR UPDATE TO authenticated
  USING (
    created_by_user_id = auth.uid()
    AND rbac_internal.has_permission('receiving', 'confirm', 'global')
  )
  WITH CHECK (
    created_by_user_id = auth.uid()
    AND rbac_internal.has_permission('receiving', 'confirm', 'global')
  );

DROP POLICY IF EXISTS wrr_creation_drafts_delete ON public.wrr_creation_drafts;
CREATE POLICY wrr_creation_drafts_delete ON public.wrr_creation_drafts
  FOR DELETE TO authenticated
  USING (
    created_by_user_id = auth.uid()
    AND rbac_internal.has_permission('receiving', 'confirm', 'global')
  );

COMMIT;
