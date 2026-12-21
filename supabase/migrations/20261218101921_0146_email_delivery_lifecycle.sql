-- Spec 04 §12/§14 durable email jobs, deliveries, webhook receipts, and
-- temporary private payload/attachment storage. Payloads are not stored in DB.

CREATE TABLE public.service_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type text NOT NULL CHECK (length(btrim(job_type)) BETWEEN 1 AND 100),
  payload_version integer NOT NULL DEFAULT 1 CHECK (payload_version BETWEEN 1 AND 100),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  resource_type text CHECK (resource_type IS NULL OR length(btrim(resource_type)) BETWEEN 1 AND 100),
  resource_id uuid,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','leased','succeeded','retry_wait','failed','cancelled')),
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 1 AND 255),
  priority smallint NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_owner text,
  lease_expires_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 8 CHECK (max_attempts BETWEEN 1 AND 20),
  last_error_code text,
  last_error_summary text,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  executor text,
  correlation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'leased') = (lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL))
);
CREATE INDEX service_jobs_claim_idx ON public.service_jobs (status, available_at, priority, created_at);
CREATE INDEX service_jobs_resource_idx ON public.service_jobs (resource_type, resource_id) WHERE resource_id IS NOT NULL;

CREATE TABLE public.email_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid REFERENCES public.service_jobs(id) ON DELETE RESTRICT,
  template_key text NOT NULL CHECK (length(btrim(template_key)) BETWEEN 1 AND 120),
  template_version text NOT NULL CHECK (length(btrim(template_version)) BETWEEN 1 AND 40),
  recipient_hash text NOT NULL CHECK (length(recipient_hash) BETWEEN 32 AND 128),
  resource_type text NOT NULL CHECK (resource_type IN ('party','document','report','notification')),
  resource_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sending','sent','delivered','bounced','complained','suppressed','failed')),
  provider text NOT NULL DEFAULT 'resend' CHECK (provider = 'resend'),
  provider_email_id text,
  message_id text,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 1 AND 255),
  payload_path text CHECK (payload_path IS NULL OR payload_path ~ '^[0-9a-f-]{36}/payload\.json$'),
  attachment_paths text[] NOT NULL DEFAULT '{}'::text[],
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz,
  last_error_code text,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  correlation_id uuid NOT NULL,
  sent_at timestamptz,
  delivered_at timestamptz,
  terminal_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_deliveries_resource_idx ON public.email_deliveries (resource_type, resource_id, created_at DESC);
CREATE INDEX email_deliveries_actor_idx ON public.email_deliveries (actor_user_id, created_at DESC);
CREATE INDEX email_deliveries_job_id_idx ON public.email_deliveries (job_id);
CREATE INDEX email_deliveries_retry_idx ON public.email_deliveries (next_attempt_at) WHERE status IN ('queued','sending');

CREATE TABLE public.webhook_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (length(btrim(provider)) BETWEEN 1 AND 60),
  provider_event_id text NOT NULL CHECK (length(btrim(provider_event_id)) BETWEEN 1 AND 255),
  event_type text NOT NULL CHECK (length(btrim(event_type)) BETWEEN 1 AND 120),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','ignored','failed')),
  correlation_id uuid,
  redacted_error text,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX webhook_receipts_unprocessed_idx ON public.webhook_receipts (received_at) WHERE status = 'received';

ALTER TABLE public.service_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.email_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_deliveries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_receipts FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.service_jobs, public.email_deliveries, public.webhook_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_jobs, public.email_deliveries, public.webhook_receipts TO service_role;
CREATE POLICY service_jobs_service_role_all ON public.service_jobs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY email_deliveries_service_role_all ON public.email_deliveries FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY webhook_receipts_service_role_all ON public.webhook_receipts FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Authenticated callers may enqueue only through this narrow capability-checking
-- boundary. The owner has RLS bypass solely for these operational tables.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'email_enqueue_definer') THEN
    CREATE ROLE email_enqueue_definer NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
END $$;
GRANT email_enqueue_definer TO postgres WITH SET TRUE;
GRANT USAGE, CREATE ON SCHEMA public TO email_enqueue_definer;
GRANT USAGE ON SCHEMA rbac_internal, auth TO email_enqueue_definer;
GRANT INSERT, SELECT ON public.service_jobs, public.email_deliveries TO email_enqueue_definer;
GRANT EXECUTE ON FUNCTION auth.uid() TO email_enqueue_definer;
GRANT EXECUTE ON FUNCTION rbac_internal.has_permission(text, text, public.scope_kind) TO email_enqueue_definer;

CREATE OR REPLACE FUNCTION public.enqueue_email_delivery(
  p_party_id uuid,
  p_template_key text,
  p_template_version text,
  p_recipient_hash text,
  p_payload_path text,
  p_attachment_paths text[],
  p_idempotency_key text,
  p_correlation_id uuid
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_delivery_id uuid := gen_random_uuid();
  v_job_id uuid := gen_random_uuid();
  v_existing_id uuid;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '42501';
  END IF;
  IF NOT rbac_internal.has_permission('parties', 'manage', 'global'::public.scope_kind) THEN
    RAISE EXCEPTION 'The parties.manage capability is required' USING ERRCODE = '42501';
  END IF;
  IF p_party_id IS NULL
    OR p_template_key IS NULL OR length(btrim(p_template_key)) NOT BETWEEN 1 AND 120
    OR p_template_version IS NULL OR length(btrim(p_template_version)) NOT BETWEEN 1 AND 40
    OR p_recipient_hash IS NULL OR length(p_recipient_hash) NOT BETWEEN 32 AND 128
    OR p_payload_path IS NULL OR p_payload_path !~ '^[0-9a-f-]{36}/payload\.json$'
    OR cardinality(COALESCE(p_attachment_paths, '{}'::text[])) > 5
    OR EXISTS (
      SELECT 1 FROM unnest(COALESCE(p_attachment_paths, '{}'::text[])) AS paths(attachment_path)
      WHERE attachment_path !~ '^staging/[0-9]{8}/[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'
    )
    OR p_idempotency_key IS NULL OR length(p_idempotency_key) NOT BETWEEN 1 AND 255
    OR p_correlation_id IS NULL THEN
    RAISE EXCEPTION 'Invalid email delivery request' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.email_deliveries (
    id, job_id, template_key, template_version, recipient_hash,
    resource_type, resource_id, status, provider, idempotency_key,
    payload_path, attachment_paths, actor_user_id, correlation_id
  ) VALUES (
    v_delivery_id, v_job_id, p_template_key, p_template_version, p_recipient_hash,
    'party', p_party_id, 'queued', 'resend', p_idempotency_key,
    p_payload_path, COALESCE(p_attachment_paths, '{}'::text[]), v_actor_id, p_correlation_id
  ) ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_existing_id;

  IF v_existing_id IS NULL THEN
    SELECT ed.id INTO v_existing_id
    FROM public.email_deliveries ed
    WHERE ed.idempotency_key = p_idempotency_key;
    IF v_existing_id IS NULL THEN
      RAISE EXCEPTION 'Email enqueue could not be confirmed' USING ERRCODE = '40001';
    END IF;
    RETURN v_existing_id;
  END IF;

  INSERT INTO public.service_jobs (
    id, job_type, payload_version, payload, resource_type, resource_id,
    status, idempotency_key, priority, available_at, attempt_count,
    max_attempts, actor_user_id, executor, correlation_id
  ) VALUES (
    v_job_id, 'email_send', 1, jsonb_build_object('delivery_id', v_delivery_id),
    'party', p_party_id, 'queued', p_idempotency_key, 3, now(), 0,
    8, v_actor_id, 'email_worker', p_correlation_id
  );

  RETURN v_delivery_id;
END;
$$;
ALTER FUNCTION public.enqueue_email_delivery(uuid, text, text, text, text, text[], text, uuid) OWNER TO email_enqueue_definer;
REVOKE CREATE ON SCHEMA public FROM email_enqueue_definer;
REVOKE ALL ON FUNCTION public.enqueue_email_delivery(uuid, text, text, text, text, text[], text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_email_delivery(uuid, text, text, text, text, text[], text, uuid) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'email-attachments',
  'email-attachments',
  false,
  20971520,
  ARRAY['application/pdf','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

COMMENT ON TABLE public.service_jobs IS 'Trusted service job outbox; rows are accessible only to the service role.';
COMMENT ON TABLE public.email_deliveries IS 'Sanitized durable email status and provider correlation; payloads live only in private Storage.';
COMMENT ON TABLE public.webhook_receipts IS 'Deduplicated provider webhook metadata; raw webhook bodies are not retained.';
