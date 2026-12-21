-- Persist bounded AI import suggestions and explicit human review decisions.
-- This is review metadata only; it never changes canonical or batch state.
CREATE TABLE IF NOT EXISTS public.ai_import_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type varchar(30) NOT NULL
    CHECK (source_type IN ('ubot_migration', 'cipl', 'dra', 'bulk_item')),
  source_record_id varchar(255) NOT NULL,
  batch_id uuid REFERENCES public.migration_batches(id) ON DELETE CASCADE,
  source_row_id uuid REFERENCES public.migration_source_rows(id) ON DELETE CASCADE,
  source_row_ref jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(source_row_ref) = 'object'),
  requested_by_user_id uuid NOT NULL,
  suggestion_type varchar(40) NOT NULL
    CHECK (suggestion_type IN ('sheet_mapping', 'column_mapping', 'exception_explanation', 'identity_match', 'field_value')),
  target_key varchar(255) NOT NULL,
  candidate_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(candidate_ids) = 'array'),
  suggested_value jsonb NOT NULL,
  safe_explanation varchar(1200) NOT NULL DEFAULT '',
  model_id varchar(255) NOT NULL,
  provider_id varchar(100) NOT NULL DEFAULT 'openrouter',
  schema_version varchar(100) NOT NULL,
  provider_request_id varchar(255),
  decision_status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (decision_status IN ('pending', 'accepted', 'rejected')),
  decided_by_user_id uuid,
  decided_at timestamptz,
  decision_note varchar(1200),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_import_suggestions_source_check
    CHECK ((source_type = 'ubot_migration' AND batch_id IS NOT NULL)
      OR (source_type <> 'ubot_migration' AND batch_id IS NULL)),
  CONSTRAINT ai_import_suggestions_decision_actor_check
    CHECK ((decision_status = 'pending' AND decided_by_user_id IS NULL AND decided_at IS NULL)
      OR (decision_status IN ('accepted', 'rejected') AND decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS ai_import_suggestions_source_idx
  ON public.ai_import_suggestions(source_type, source_record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_import_suggestions_batch_status_idx
  ON public.ai_import_suggestions(batch_id, decision_status, created_at DESC)
  WHERE batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ai_import_suggestions_source_row_idx
  ON public.ai_import_suggestions(source_row_id, created_at DESC)
  WHERE source_row_id IS NOT NULL;

ALTER TABLE public.ai_import_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_import_suggestions FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.ai_import_suggestions TO authenticated;

CREATE POLICY ai_import_suggestions_select ON public.ai_import_suggestions
  FOR SELECT TO authenticated
  USING (
    (source_type = 'ubot_migration' AND rbac_internal.has_permission('parties', 'manage', 'global'))
    OR (source_type = 'cipl' AND rbac_internal.has_permission('receiving', 'confirm', 'global'))
    OR (source_type = 'dra' AND rbac_internal.has_permission('pick_list', 'generate', 'global'))
    OR (source_type = 'bulk_item' AND rbac_internal.has_permission('items', 'manage', 'global'))
  );
CREATE POLICY ai_import_suggestions_insert ON public.ai_import_suggestions
  FOR INSERT TO authenticated
  WITH CHECK (
    requested_by_user_id = auth.uid()
    AND (
      (source_type = 'ubot_migration' AND rbac_internal.has_permission('parties', 'manage', 'global'))
      OR (source_type = 'cipl' AND rbac_internal.has_permission('receiving', 'confirm', 'global'))
      OR (source_type = 'dra' AND rbac_internal.has_permission('pick_list', 'generate', 'global'))
      OR (source_type = 'bulk_item' AND rbac_internal.has_permission('items', 'manage', 'global'))
    )
  );
CREATE POLICY ai_import_suggestions_update ON public.ai_import_suggestions
  FOR UPDATE TO authenticated
  USING (
    (source_type = 'ubot_migration' AND rbac_internal.has_permission('parties', 'manage', 'global'))
    OR (source_type = 'cipl' AND rbac_internal.has_permission('receiving', 'confirm', 'global'))
    OR (source_type = 'dra' AND rbac_internal.has_permission('pick_list', 'generate', 'global'))
    OR (source_type = 'bulk_item' AND rbac_internal.has_permission('items', 'manage', 'global'))
  )
  WITH CHECK (
    (source_type = 'ubot_migration' AND rbac_internal.has_permission('parties', 'manage', 'global'))
    OR (source_type = 'cipl' AND rbac_internal.has_permission('receiving', 'confirm', 'global'))
    OR (source_type = 'dra' AND rbac_internal.has_permission('pick_list', 'generate', 'global'))
    OR (source_type = 'bulk_item' AND rbac_internal.has_permission('items', 'manage', 'global'))
  );

CREATE OR REPLACE FUNCTION public.guard_ai_import_suggestion_decision()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.decision_status <> 'pending' THEN
    RAISE EXCEPTION 'AI import suggestion decisions are immutable';
  END IF;
  IF NEW.decision_status NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'AI import suggestion must transition from pending to accepted or rejected';
  END IF;
  IF (NEW.source_type, NEW.source_record_id, NEW.batch_id, NEW.source_row_id,
      NEW.source_row_ref, NEW.requested_by_user_id, NEW.suggestion_type,
      NEW.target_key, NEW.candidate_ids, NEW.suggested_value,
      NEW.safe_explanation, NEW.model_id, NEW.provider_id, NEW.schema_version,
      NEW.provider_request_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.source_type, OLD.source_record_id, OLD.batch_id, OLD.source_row_id,
      OLD.source_row_ref, OLD.requested_by_user_id, OLD.suggestion_type,
      OLD.target_key, OLD.candidate_ids, OLD.suggested_value,
      OLD.safe_explanation, OLD.model_id, OLD.provider_id, OLD.schema_version,
      OLD.provider_request_id, OLD.created_at) THEN
    RAISE EXCEPTION 'AI import suggestion evidence is immutable';
  END IF;
  IF NEW.decided_by_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'AI import suggestion decision actor must be the authenticated user';
  END IF;
  NEW.decided_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER ai_import_suggestions_guard_decision
  BEFORE UPDATE ON public.ai_import_suggestions
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_import_suggestion_decision();
