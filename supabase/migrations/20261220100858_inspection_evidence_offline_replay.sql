-- Enable the approved evidence-only offline operation. Pallet movement,
-- quantity changes, and case resolution remain excluded from the replay ledger.
ALTER TABLE public.inspection_evidence
  ADD COLUMN offline_operation_id uuid,
  ADD COLUMN client_captured_at timestamptz,
  ADD COLUMN client_sequence_id integer;
CREATE UNIQUE INDEX inspection_evidence_offline_operation_unique
  ON public.inspection_evidence (offline_operation_id)
  WHERE offline_operation_id IS NOT NULL;
ALTER TABLE public.inspection_evidence
  ADD CONSTRAINT inspection_evidence_client_sequence_positive
  CHECK (client_sequence_id IS NULL OR client_sequence_id > 0);

ALTER TABLE offline_internal.scan_replay_receipts
  DROP CONSTRAINT scan_replay_receipts_action_type_check;
ALTER TABLE offline_internal.scan_replay_receipts
  ADD CONSTRAINT scan_replay_receipts_action_type_check
  CHECK (action_type IN (
    'receiving_scan_observation',
    'pick_list_scan_observation',
    'inspection_observation'
  ));

CREATE OR REPLACE FUNCTION offline_internal.require_scan_actor(p_action text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'offline_replay_forbidden' USING ERRCODE = '42501'; END IF;
  IF p_action = 'receiving_scan_observation' THEN
    IF NOT rbac_internal.has_permission('receiving', 'scan', 'global') THEN
      RAISE EXCEPTION 'offline_replay_forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_action = 'pick_list_scan_observation' THEN
    IF NOT rbac_internal.has_permission('pick_list', 'execute', 'global')
       OR NOT rbac_internal.has_permission('dispatch', 'execute', 'global') THEN
      RAISE EXCEPTION 'offline_replay_forbidden' USING ERRCODE = '42501';
    END IF;
  ELSIF p_action = 'inspection_observation' THEN
    IF NOT rbac_internal.has_permission('inspection', 'perform', 'global') THEN
      RAISE EXCEPTION 'offline_replay_forbidden' USING ERRCODE = '42501';
    END IF;
  ELSE RAISE EXCEPTION 'offline_action_not_supported' USING ERRCODE = '22023';
  END IF;
  RETURN actor;
END $$;

COMMENT ON FUNCTION offline_internal.require_scan_actor(text) IS
  'Reauthorizes the actor for the explicitly allowlisted offline operation; inspection_observation persists evidence only.';

-- Constrain evidence uploads to an open case and one stable operation path.
DROP POLICY IF EXISTS inspection_evidence_insert ON storage.objects;
CREATE POLICY inspection_evidence_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'inspection-evidence'
    AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}$'
    AND EXISTS (
      SELECT 1 FROM public.inspection_cases c
      WHERE c.id = split_part(name, '/', 1)::uuid AND c.status = 'open'
    )
    AND rbac_internal.has_permission('inspection', 'perform', 'global')
  );

-- Upsert requires SELECT as well as INSERT and UPDATE. Match the existing
-- inspection evidence read capabilities while keeping the bucket private.
DROP POLICY IF EXISTS inspection_evidence_select ON storage.objects;
CREATE POLICY inspection_evidence_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'inspection-evidence'
    AND (
      rbac_internal.has_permission('inspection', 'perform', 'global')
      OR rbac_internal.has_permission('transfer', 'view', 'global')
      OR rbac_internal.has_permission('receiving', 'view', 'global')
    )
  );

DROP POLICY IF EXISTS inspection_evidence_update ON storage.objects;
CREATE POLICY inspection_evidence_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'inspection-evidence'
    AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}$'
    AND EXISTS (
      SELECT 1 FROM public.inspection_cases c
      WHERE c.id = split_part(name, '/', 1)::uuid AND c.status = 'open'
    )
    AND rbac_internal.has_permission('inspection', 'perform', 'global')
  )
  WITH CHECK (
    bucket_id = 'inspection-evidence'
    AND name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}$'
    AND EXISTS (
      SELECT 1 FROM public.inspection_cases c
      WHERE c.id = split_part(name, '/', 1)::uuid AND c.status = 'open'
    )
    AND rbac_internal.has_permission('inspection', 'perform', 'global')
  );