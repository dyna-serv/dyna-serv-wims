-- Remove Postgres' default PUBLIC EXECUTE access from the vector RPCs.
GRANT USAGE ON SCHEMA extensions TO assistant_knowledge_indexer, assistant_knowledge_index_writer;
GRANT assistant_knowledge_index_writer TO postgres WITH SET TRUE;
SET ROLE assistant_knowledge_index_writer;
REVOKE ALL ON FUNCTION ai_internal.upsert_assistant_knowledge_vector(text, text, text, text[], text, extensions.vector)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION ai_internal.delete_assistant_knowledge_vectors(text)
  FROM PUBLIC, anon, authenticated, service_role;
RESET ROLE;
