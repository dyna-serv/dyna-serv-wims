-- Resolve outbound manifest source rows through their immutable manifest line.
-- Forward-only repair for 0134: sources carry manifest_line_id, not manifest_id.
CREATE OR REPLACE FUNCTION public.guard_outbound_manifest_child()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_manifest_status text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'outbound manifest lines and sources are immutable'
      USING ERRCODE = 'read_only_sql_transaction';
  END IF;

  IF TG_TABLE_NAME = 'outbound_pallet_manifest_lines' THEN
    SELECT m.status::text
      INTO v_manifest_status
      FROM public.outbound_pallet_manifests AS m
     WHERE m.id = NEW.manifest_id;
  ELSIF TG_TABLE_NAME = 'outbound_pallet_manifest_sources' THEN
    SELECT m.status::text
      INTO v_manifest_status
      FROM public.outbound_pallet_manifest_lines AS ml
      JOIN public.outbound_pallet_manifests AS m ON m.id = ml.manifest_id
     WHERE ml.id = NEW.manifest_line_id;
  ELSE
    RAISE EXCEPTION 'unsupported outbound manifest child table'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_manifest_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'manifest contents can only be added while the manifest is draft'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_outbound_manifest_child() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS outbound_manifest_lines_guard ON public.outbound_pallet_manifest_lines;
CREATE TRIGGER outbound_manifest_lines_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_pallet_manifest_lines
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_manifest_child();

DROP TRIGGER IF EXISTS outbound_manifest_sources_guard ON public.outbound_pallet_manifest_sources;
CREATE TRIGGER outbound_manifest_sources_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_pallet_manifest_sources
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_manifest_child();
