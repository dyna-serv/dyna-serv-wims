-- Grant only the named server-side roles access to their fixed RPCs.
GRANT assistant_knowledge_index_writer TO postgres WITH SET TRUE;
GRANT health_snapshot_writer TO postgres WITH SET TRUE;

SET ROLE assistant_knowledge_index_writer;
REVOKE ALL ON FUNCTION ai_internal.upsert_assistant_knowledge_vector(text, text, text, text[], text, extensions.vector)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ai_internal.upsert_assistant_knowledge_vector(text, text, text, text[], text, extensions.vector)
  TO assistant_knowledge_indexer;
REVOKE ALL ON FUNCTION ai_internal.delete_assistant_knowledge_vectors(text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION ai_internal.delete_assistant_knowledge_vectors(text)
  TO assistant_knowledge_indexer;
RESET ROLE;

SET ROLE health_snapshot_writer;
REVOKE ALL ON FUNCTION health_internal.record_system_health_snapshot(text, text, text, text, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION health_internal.record_system_health_snapshot(text, text, text, text, integer)
  TO health_snapshot_collector_development, health_snapshot_collector_preview,
     health_snapshot_collector_staging, health_snapshot_collector_production;
RESET ROLE;
