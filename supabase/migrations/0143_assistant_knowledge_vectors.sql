CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS ai_internal;
REVOKE ALL ON SCHEMA ai_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA ai_internal TO authenticated;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'assistant_knowledge_indexer') THEN
    CREATE ROLE assistant_knowledge_indexer NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'assistant_knowledge_index_writer') THEN
    CREATE ROLE assistant_knowledge_index_writer NOLOGIN NOINHERIT;
  END IF;
END $$;
COMMENT ON ROLE assistant_knowledge_indexer IS 'Provision a dedicated operator-managed LOGIN and grant this role only for curated assistant vector indexing; never use service_role.';
COMMENT ON ROLE assistant_knowledge_index_writer IS 'Non-login, least-privilege function owner for fixed assistant vector indexing RPC.';
GRANT USAGE ON SCHEMA ai_internal TO assistant_knowledge_indexer, assistant_knowledge_index_writer;
GRANT USAGE ON SCHEMA extensions TO assistant_knowledge_indexer, assistant_knowledge_index_writer;
GRANT CREATE ON SCHEMA ai_internal TO assistant_knowledge_index_writer;

CREATE TABLE IF NOT EXISTS ai_internal.assistant_knowledge_vectors (
  document_id text NOT NULL CHECK (document_id ~ '^[a-z0-9][a-z0-9-]{1,99}$'),
  document_version text NOT NULL CHECK (length(btrim(document_version)) BETWEEN 1 AND 100),
  audience text NOT NULL CHECK (audience IN ('all', 'internal')),
  required_capabilities text[] NOT NULL DEFAULT '{}',
  model_id text NOT NULL CHECK (model_id = 'text-embedding-3-small'),
  indexed_at timestamptz NOT NULL DEFAULT now(),
  embedding extensions.vector(1536) NOT NULL,
  PRIMARY KEY (document_id, document_version, model_id),
  CHECK (cardinality(required_capabilities) <= 10)
);
CREATE INDEX IF NOT EXISTS assistant_knowledge_vectors_embedding_idx ON ai_internal.assistant_knowledge_vectors USING hnsw (embedding extensions.vector_cosine_ops);

ALTER TABLE ai_internal.assistant_knowledge_vectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_internal.assistant_knowledge_vectors FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_internal.assistant_knowledge_vectors FROM PUBLIC, anon, service_role;
GRANT SELECT ON ai_internal.assistant_knowledge_vectors TO authenticated;
GRANT INSERT, DELETE ON ai_internal.assistant_knowledge_vectors TO assistant_knowledge_index_writer;
GRANT SELECT (document_id, document_version, model_id) ON ai_internal.assistant_knowledge_vectors TO assistant_knowledge_index_writer;
DROP POLICY IF EXISTS assistant_knowledge_vectors_writer_insert ON ai_internal.assistant_knowledge_vectors;
CREATE POLICY assistant_knowledge_vectors_writer_insert ON ai_internal.assistant_knowledge_vectors
  FOR INSERT TO assistant_knowledge_index_writer WITH CHECK (true);
DROP POLICY IF EXISTS assistant_knowledge_vectors_writer_delete ON ai_internal.assistant_knowledge_vectors;
CREATE POLICY assistant_knowledge_vectors_writer_delete ON ai_internal.assistant_knowledge_vectors
  FOR DELETE TO assistant_knowledge_index_writer USING (true);
DROP POLICY IF EXISTS assistant_knowledge_vectors_read ON ai_internal.assistant_knowledge_vectors;
CREATE POLICY assistant_knowledge_vectors_read ON ai_internal.assistant_knowledge_vectors
  FOR SELECT TO authenticated USING (
    auth.uid() IS NOT NULL
    AND (
      rbac_internal.has_permission('inventory', 'read', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('reporting', 'read', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('receiving', 'view', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('transfer', 'view', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('pick_list', 'read', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('items', 'read', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('locations', 'read', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('documents', 'read', 'global'::public.scope_kind)
      OR rbac_internal.has_permission('diagnostics', 'read', 'global'::public.scope_kind)
    )
    AND (audience = 'all'
      OR (audience = 'internal' AND (
        rbac_internal.has_permission('reporting', 'read', 'global'::public.scope_kind)
      )))
    AND NOT EXISTS (
      SELECT 1 FROM unnest(required_capabilities) AS caps(capability)
      WHERE NOT (
        rbac_internal.has_permission(split_part(caps.capability, '.', 1), split_part(caps.capability, '.', 2), 'global'::public.scope_kind)
      )
    )
  );

CREATE OR REPLACE FUNCTION ai_internal.upsert_assistant_knowledge_vector(
  p_document_id text,
  p_document_version text,
  p_audience text,
  p_required_capabilities text[],
  p_model_id text,
  p_embedding extensions.vector(1536)
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_document_id !~ '^[a-z0-9][a-z0-9-]{1,99}$'
    OR length(btrim(p_document_version)) NOT BETWEEN 1 AND 100
    OR p_audience NOT IN ('all', 'internal')
    OR cardinality(p_required_capabilities) > 10
    OR 'reporting.party_read' = ANY(p_required_capabilities)
    OR EXISTS (SELECT 1 FROM unnest(p_required_capabilities) AS caps(capability) WHERE caps.capability !~ '^[a-z][a-z0-9_]{0,79}\.[a-z][a-z0-9_]{0,79}$')
    OR p_model_id <> 'text-embedding-3-small' THEN
    RAISE EXCEPTION 'assistant_vector_invalid' USING ERRCODE = '22023';
  END IF;
  DELETE FROM ai_internal.assistant_knowledge_vectors
    WHERE document_id = p_document_id AND document_version = p_document_version AND model_id = p_model_id;
  INSERT INTO ai_internal.assistant_knowledge_vectors (
    document_id, document_version, audience, required_capabilities, model_id, embedding
  ) VALUES (p_document_id, p_document_version, p_audience, p_required_capabilities, p_model_id, p_embedding);
END;
$$;
GRANT assistant_knowledge_index_writer TO postgres WITH SET TRUE;
ALTER FUNCTION ai_internal.upsert_assistant_knowledge_vector(text, text, text, text[], text, extensions.vector) OWNER TO assistant_knowledge_index_writer;

CREATE OR REPLACE FUNCTION ai_internal.delete_assistant_knowledge_vectors(p_document_id text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE deleted_count integer;
BEGIN
  IF p_document_id !~ '^[a-z0-9][a-z0-9-]{1,99}$' THEN
    RAISE EXCEPTION 'assistant_vector_invalid' USING ERRCODE = '22023';
  END IF;
  DELETE FROM ai_internal.assistant_knowledge_vectors WHERE document_id = p_document_id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
GRANT assistant_knowledge_index_writer TO postgres WITH SET TRUE;
ALTER FUNCTION ai_internal.delete_assistant_knowledge_vectors(text) OWNER TO assistant_knowledge_index_writer;
REVOKE CREATE ON SCHEMA ai_internal FROM assistant_knowledge_index_writer;
SET ROLE assistant_knowledge_index_writer;
REVOKE ALL ON FUNCTION ai_internal.upsert_assistant_knowledge_vector(text, text, text, text[], text, extensions.vector) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ai_internal.upsert_assistant_knowledge_vector(text, text, text, text[], text, extensions.vector) TO assistant_knowledge_indexer;
REVOKE ALL ON FUNCTION ai_internal.delete_assistant_knowledge_vectors(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ai_internal.delete_assistant_knowledge_vectors(text) TO assistant_knowledge_indexer;
RESET ROLE;
