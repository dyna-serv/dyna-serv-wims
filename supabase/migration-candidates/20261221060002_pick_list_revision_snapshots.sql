-- Append-only before/after evidence for approved pre-pick allocated revisions.
CREATE TABLE public.pick_list_revision_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  revision_number integer NOT NULL CHECK (revision_number > 0),
  client_request_id uuid NOT NULL,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  before_snapshot jsonb NOT NULL,
  after_snapshot jsonb NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pick_list_revision_number_unique UNIQUE (pick_list_id, revision_number),
  CONSTRAINT pick_list_revision_request_unique UNIQUE (pick_list_id, client_request_id)
);
CREATE INDEX pick_list_revision_history_idx
  ON public.pick_list_revision_snapshots (pick_list_id, revision_number DESC);

CREATE OR REPLACE FUNCTION public.pick_list_revision_snapshot_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'pick-list revision snapshots are append-only'
    USING ERRCODE = 'read_only_sql_transaction';
END;
$$;
REVOKE ALL ON FUNCTION public.pick_list_revision_snapshot_immutable() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pick_list_revision_snapshot_immutable
  BEFORE UPDATE OR DELETE ON public.pick_list_revision_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.pick_list_revision_snapshot_immutable();

ALTER TABLE public.pick_list_revision_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pick_list_revision_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY pick_list_revision_snapshots_read ON public.pick_list_revision_snapshots
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('pick_list','read','global'));
CREATE POLICY pick_list_revision_snapshots_insert ON public.pick_list_revision_snapshots
  FOR INSERT TO authenticated WITH CHECK (
    actor_user_id = auth.uid() AND rbac_internal.has_permission('pick_list','execute','global'));
REVOKE ALL ON public.pick_list_revision_snapshots FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.pick_list_revision_snapshots TO authenticated;
