-- Immutable, versioned policy documents and user acknowledgments.
-- This migration seeds only the concise internal AI first-use notice approved
-- for the initial pilot. Terms and the full Privacy Notice remain unpublished.

CREATE TABLE IF NOT EXISTS public.policy_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_type varchar(30) NOT NULL
    CHECK (document_type IN ('terms', 'privacy_notice', 'ai_disclosure')),
  required_action varchar(20) NOT NULL
    CHECK (required_action IN ('accepted', 'acknowledged', 'consented')),
  version varchar(100) NOT NULL CHECK (length(btrim(version)) > 0),
  effective_at timestamptz NOT NULL,
  content_markdown text NOT NULL CHECK (length(btrim(content_markdown)) > 0),
  content_source_url text,
  content_sha256 varchar(64) NOT NULL
    CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz NOT NULL DEFAULT now(),
  -- NULL identifies the migration-seeded baseline notice, whose approval is
  -- recorded in the revision log rather than attributed to an individual.
  published_by uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  CONSTRAINT policy_document_versions_type_version_unique
    UNIQUE (document_type, version),
  CONSTRAINT policy_document_versions_id_type_unique UNIQUE (id, document_type),
  CONSTRAINT policy_document_versions_source_url_https
    CHECK (content_source_url IS NULL OR content_source_url ~ '^https://' OR content_source_url ~ '^/[^/]'),
  CONSTRAINT policy_document_versions_required_action_valid
    CHECK ((document_type = 'terms' AND required_action = 'accepted')
      OR (document_type IN ('privacy_notice', 'ai_disclosure')
        AND required_action IN ('acknowledged', 'consented')))
);

CREATE INDEX IF NOT EXISTS policy_document_versions_published_idx
  ON public.policy_document_versions(document_type, published_at DESC);

CREATE TABLE IF NOT EXISTS public.policy_document_current_versions (
  document_type varchar(30) PRIMARY KEY
    CHECK (document_type IN ('terms', 'privacy_notice', 'ai_disclosure')),
  policy_document_version_id uuid NOT NULL UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT policy_document_current_versions_type_fk
    FOREIGN KEY (policy_document_version_id, document_type)
    REFERENCES public.policy_document_versions(id, document_type)
    ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.user_policy_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  policy_document_version_id uuid NOT NULL
    REFERENCES public.policy_document_versions(id) ON DELETE RESTRICT,
  action varchar(20) NOT NULL
    CHECK (action IN ('accepted', 'acknowledged', 'consented')),
  context varchar(30) NOT NULL
    CHECK (context IN ('invitation_setup', 'ai_first_use')),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_policy_acceptances_once_per_version_context
    UNIQUE (user_id, policy_document_version_id, context)
);

CREATE INDEX IF NOT EXISTS user_policy_acceptances_user_created_idx
  ON public.user_policy_acceptances(user_id, accepted_at DESC);
CREATE INDEX IF NOT EXISTS user_policy_acceptances_version_idx
  ON public.user_policy_acceptances(policy_document_version_id);

CREATE OR REPLACE FUNCTION public.guard_policy_document_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Published policy document versions are immutable';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS policy_document_versions_immutable ON public.policy_document_versions;
CREATE TRIGGER policy_document_versions_immutable
  BEFORE UPDATE OR DELETE ON public.policy_document_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_policy_document_version();

CREATE OR REPLACE FUNCTION public.guard_policy_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  document_type_value varchar(30);
  required_action_value varchar(20);
  effective_at_value timestamptz;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Policy acceptance events are append-only';
  END IF;
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Policy acceptance actor must be the authenticated user';
  END IF;
  SELECT v.document_type, v.required_action, v.effective_at
    INTO document_type_value, required_action_value, effective_at_value
  FROM public.policy_document_versions AS v
  WHERE v.id = NEW.policy_document_version_id;
  IF document_type_value IS NULL OR effective_at_value > now() OR NOT EXISTS (
    SELECT 1
    FROM public.policy_document_current_versions AS current_version
    WHERE current_version.document_type = document_type_value
      AND current_version.policy_document_version_id = NEW.policy_document_version_id
  ) THEN
    RAISE EXCEPTION 'Policy document version is not current';
  END IF;
  IF NEW.action IS DISTINCT FROM required_action_value OR NOT (
    (document_type_value IN ('terms', 'privacy_notice') AND NEW.context = 'invitation_setup')
    OR (document_type_value = 'ai_disclosure' AND NEW.context = 'ai_first_use')
  ) THEN
    RAISE EXCEPTION 'Policy acceptance action does not match its document and context';
  END IF;
  NEW.accepted_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_policy_acceptances_guard ON public.user_policy_acceptances;
CREATE TRIGGER user_policy_acceptances_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_policy_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.guard_policy_acceptance();

CREATE OR REPLACE FUNCTION public.record_policy_acceptance(
  p_policy_document_version_id uuid,
  p_action varchar,
  p_context varchar
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  result_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to record policy acceptance';
  END IF;
  INSERT INTO public.user_policy_acceptances (
    user_id, policy_document_version_id, action, context
  ) VALUES (
    auth.uid(), p_policy_document_version_id, p_action, p_context
  )
  ON CONFLICT (user_id, policy_document_version_id, context) DO NOTHING
  RETURNING id INTO result_id;
  IF result_id IS NULL THEN
    SELECT id INTO result_id
    FROM public.user_policy_acceptances
    WHERE user_id = auth.uid()
      AND policy_document_version_id = p_policy_document_version_id
      AND context = p_context;
  END IF;
  IF result_id IS NULL THEN
    RAISE EXCEPTION 'Policy acceptance could not be recorded';
  END IF;
  RETURN result_id;
END;
$$;

ALTER TABLE public.policy_document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_document_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.policy_document_current_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_document_current_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_policy_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_policy_acceptances FORCE ROW LEVEL SECURITY;

REVOKE ALL ON FUNCTION public.record_policy_acceptance(uuid, varchar, varchar)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_policy_acceptance(uuid, varchar, varchar)
  TO authenticated;

DROP POLICY IF EXISTS policy_document_versions_select_published ON public.policy_document_versions;
CREATE POLICY policy_document_versions_select_published
  ON public.policy_document_versions FOR SELECT TO authenticated
  USING (published_at <= now());
DROP POLICY IF EXISTS policy_document_current_versions_select ON public.policy_document_current_versions;
CREATE POLICY policy_document_current_versions_select
  ON public.policy_document_current_versions FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS user_policy_acceptances_select_self ON public.user_policy_acceptances;
CREATE POLICY user_policy_acceptances_select_self
  ON public.user_policy_acceptances FOR SELECT TO authenticated
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS user_policy_acceptances_insert_self ON public.user_policy_acceptances;
CREATE POLICY user_policy_acceptances_insert_self
  ON public.user_policy_acceptances FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.policy_document_versions FROM anon, authenticated;
REVOKE ALL ON public.policy_document_current_versions FROM anon, authenticated;
REVOKE ALL ON public.user_policy_acceptances FROM anon, authenticated;
GRANT SELECT (
  id, document_type, required_action, version, effective_at, content_markdown,
  content_source_url, content_sha256, published_at
) ON public.policy_document_versions TO authenticated;
GRANT SELECT (document_type, policy_document_version_id)
  ON public.policy_document_current_versions TO authenticated;
GRANT SELECT (id, user_id, policy_document_version_id, action, context, accepted_at)
  ON public.user_policy_acceptances TO authenticated;
GRANT INSERT (user_id, policy_document_version_id, action, context)
  ON public.user_policy_acceptances TO authenticated;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DO $seed_ai_disclosure$
DECLARE
  disclosure_id constant uuid := 'da47f6cc-432a-491e-9f89-1437c553ce12';
  disclosure_content constant text := $content$
# Before using the WIMS AI assistant

The WIMS assistant is optional and read-only. AI answers can be wrong or incomplete; check cited WIMS records before acting. You can continue using WIMS without the assistant.

When you send a message, WIMS sends your question and selected help content and permission-scoped WIMS records to OpenRouter. OpenRouter selects a currently available free model and inference provider. The exact model, provider, and processing region are not fixed by WIMS and may vary between requests.

Each request asks OpenRouter to use only endpoints designated for zero data retention, deny endpoints that collect data, and disable provider fallbacks. OpenRouter says these settings restrict routing to eligible endpoints, but its designation reflects provider-published or provider-represented policies and is not a guarantee of provider compliance. The provider still receives and processes the request. OpenRouter's published terms allow limited retention for abuse detection or legal requirements and it may retain usage metadata.

WIMS logs request and usage metadata, not full prompts or answers by default. Your message and the selected WIMS records may contain internal operational information. Do not send passwords, credentials, or unrelated sensitive information.

Your acknowledgment of this notice is recorded with your account, this version, and the server-recorded time. For privacy questions, contact **dims@dyna-serv.com.ph**.
$content$;
BEGIN
  INSERT INTO public.policy_document_versions (
    id, document_type, required_action, version, effective_at,
    content_markdown, content_sha256, published_at, published_by
  ) VALUES (
    disclosure_id, 'ai_disclosure', 'acknowledged', '1.0.0',
    TIMESTAMPTZ '2026-12-16 00:00:00+08:00',
    disclosure_content,
    encode(extensions.digest(convert_to(disclosure_content, 'UTF8'), 'sha256'), 'hex'),
    now(), NULL
  ) ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.policy_document_current_versions (
    document_type, policy_document_version_id
  ) VALUES ('ai_disclosure', disclosure_id) ON CONFLICT (document_type) DO NOTHING;
END;
$seed_ai_disclosure$;
