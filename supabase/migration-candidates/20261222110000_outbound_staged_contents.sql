BEGIN;

-- The source row stores manifest_line_id, not manifest_id. The historical
-- shared child guard read NEW.manifest_id for both tables and failed at
-- runtime on every source insert. Resolve the parent manifest by table shape.
CREATE OR REPLACE FUNCTION public.guard_outbound_manifest_child()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_manifest_id uuid;
DECLARE v_manifest_status text;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'outbound manifest lines and sources are immutable';
  END IF;
  IF TG_TABLE_NAME = 'outbound_pallet_manifest_lines' THEN
    v_manifest_id := NEW.manifest_id;
  ELSE
    SELECT manifest_id INTO v_manifest_id
      FROM public.outbound_pallet_manifest_lines WHERE id = NEW.manifest_line_id;
  END IF;
  SELECT status INTO v_manifest_status
    FROM public.outbound_pallet_manifests WHERE id = v_manifest_id;
  IF v_manifest_status <> 'draft' THEN
    RAISE EXCEPTION 'manifest contents can only be added while the manifest is draft';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_manifest_child() FROM PUBLIC, anon, authenticated;

-- Splitting damaged stock into a child pallet is an Inspection action, not a
-- receiving action. Permit the resolver's one guarded child-ID issuance while
-- it holds the exact approved discrepancy and source pallet locks.
CREATE OR REPLACE FUNCTION public.issue_pallet_id()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id text;
DECLARE v_outbound_disposition boolean := false;
BEGIN
  IF rbac_internal.has_permission('inspection','resolve','global')
     AND NULLIF(current_setting('app.outbound_source_discrepancy',true),'') IS NOT NULL
     AND NULLIF(current_setting('app.outbound_source_disposition',true),'') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.outbound_pallet_discrepancies d
       WHERE d.id::text=current_setting('app.outbound_source_discrepancy',true)
         AND d.source_pallet_id::text=current_setting('app.outbound_source_disposition',true)
         AND d.status='approved' AND d.physical_disposition_applied_at IS NULL
    ) INTO v_outbound_disposition;
  END IF;
  IF NOT v_outbound_disposition
     AND NOT (rbac_internal.has_permission('pick_list','execute','global') AND EXISTS (
       SELECT 1 FROM public.pick_lists pl
       JOIN public.pick_list_items li ON li.pick_list_id = pl.id
       JOIN public.pallet_pick_allocations a ON a.pick_list_item_id = li.id
       WHERE pl.id::text = current_setting('app.outbound_staging_pick_list', true)
         AND pl.status = 'picked' AND pl.paused_at IS NULL AND pl.deleted_at IS NULL
         AND a.status = 'picked' AND a.cartons_picked > 0
     ))
     AND NOT (rbac_internal.has_permission('receiving','scan','global')
              OR rbac_internal.has_permission('receiving','confirm','global')) THEN
    RAISE EXCEPTION 'authorized receiving, outbound staging or Inspection disposition is required to issue a pallet id'
      USING ERRCODE='insufficient_privilege';
  END IF;
  v_id := 'DSGC-PLT-'
    || to_char((now() AT TIME ZONE 'Asia/Manila')::date,'YYYYMMDD')
    || '-' || lpad(nextval('public.pallet_id_seq')::text,6,'0');
  PERFORM set_config('wims.issued_pallet_ids',
    COALESCE(NULLIF(current_setting('wims.issued_pallet_ids',true),''),',') || v_id || ',',true);
  RETURN v_id;
END;
$$;

-- Inspection split stock needs a pallet_contents row after its accountable
-- inspection_case is created. Allow only the exact damaged count on the child
-- of the source pallet during the currently locked resolver transaction.
CREATE OR REPLACE FUNCTION public.pallet_contents_staged_draft_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE'
     AND NULLIF(current_setting('app.outbound_source_recount_request',true),'') IS NOT NULL
     AND rbac_internal.has_permission('pick_list','execute','global')
     AND NEW.pallet_id=OLD.pallet_id AND NEW.wrr_item_id IS NOT DISTINCT FROM OLD.wrr_item_id
     AND NEW.item_id=OLD.item_id AND NEW.lot_id=OLD.lot_id
     AND NEW.carton_count=OLD.carton_count AND NEW.quantity=OLD.quantity
     AND NEW.spq_snapshot=OLD.spq_snapshot
     AND EXISTS (SELECT 1 FROM public.outbound_source_pallet_recount_movements m
       WHERE m.client_request_id=current_setting('app.outbound_source_recount_request',true)::uuid
         AND m.pallet_content_id=NEW.id
         AND NEW.remaining_carton_count=m.remaining_physical_cartons
         AND NEW.remaining_quantity=m.remaining_physical_cartons*m.spq_snapshot) THEN
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' AND current_setting('app.pallet_pick_commit',true)='on'
     AND rbac_internal.has_permission('pick_list','execute','global')
     AND (NEW.pallet_id,NEW.wrr_item_id,NEW.migration_batch_id,NEW.migration_source_row_id,
       NEW.item_id,NEW.lot_id,NEW.carton_count,NEW.quantity,NEW.spq_snapshot,NEW.created_at)
       IS NOT DISTINCT FROM (OLD.pallet_id,OLD.wrr_item_id,OLD.migration_batch_id,OLD.migration_source_row_id,
       OLD.item_id,OLD.lot_id,OLD.carton_count,OLD.quantity,OLD.spq_snapshot,OLD.created_at)
     AND NEW.remaining_carton_count <= OLD.remaining_carton_count
     AND NEW.remaining_quantity = NEW.remaining_carton_count * NEW.spq_snapshot THEN
    RETURN NEW;
  END IF;
  IF TG_OP='INSERT' AND NEW.wrr_item_id IS NULL AND NEW.migration_batch_id IS NOT NULL
     AND rbac_internal.has_permission('parties','manage','global')
     AND EXISTS (SELECT 1 FROM public.migration_batches b
       WHERE b.id=NEW.migration_batch_id AND b.status='committed') THEN
    RETURN NEW;
  END IF;
  IF TG_OP='INSERT' AND NEW.wrr_item_id IS NOT NULL
     AND rbac_internal.has_permission('inspection','resolve','global')
     AND current_setting('app.outbound_source_discrepancy',true) IS NOT NULL
     AND current_setting('app.outbound_source_disposition',true) IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.outbound_pallet_discrepancies d
       JOIN public.pallet_contents source_content ON source_content.id=d.pallet_content_id
       JOIN public.pallets child ON child.id=NEW.pallet_id AND child.parent_pallet_id=d.source_pallet_id
       WHERE d.id::text=current_setting('app.outbound_source_discrepancy',true)
         AND d.source_pallet_id::text=current_setting('app.outbound_source_disposition',true)
         AND d.status='approved' AND d.physical_disposition_applied_at IS NULL
         AND d.damaged_cartons>0 AND child.carton_count=d.damaged_cartons
         AND NEW.wrr_item_id=source_content.wrr_item_id AND NEW.item_id=source_content.item_id
         AND NEW.lot_id=source_content.lot_id AND NEW.carton_count=d.damaged_cartons
         AND NEW.quantity=d.damaged_cartons*d.spq_snapshot
         AND NEW.spq_snapshot=d.spq_snapshot
     ) THEN
    RETURN NEW;
  END IF;
  IF TG_OP<>'INSERT' OR NOT EXISTS (
    SELECT 1 FROM public.pallets p JOIN public.receiving_pallet_drafts d ON d.pallet_id=p.pallet_id
    WHERE p.id=NEW.pallet_id AND p.status='active' AND d.status='staged'
  ) THEN
    RAISE EXCEPTION 'pallet contents may only be appended by receiving, approved turnover, or an exact outbound Inspection split'
      USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.pallet_contents_staged_draft_guard() FROM PUBLIC,anon,authenticated;

-- Inspection placement has no receiving draft or turnover source. Its exact
-- provenance is the approved discrepancy and Inspection case enforced below.
ALTER TABLE public.pallet_location_allocations
  DROP CONSTRAINT IF EXISTS pallet_location_allocations_provenance_check;
ALTER TABLE public.pallet_location_allocations
  ADD CONSTRAINT pallet_location_allocations_provenance_check CHECK (
    (migration_batch_id IS NULL AND migration_source_row_id IS NULL
      AND draft_allocation_id IS NOT NULL AND draft_id IS NOT NULL AND wrr_item_id IS NOT NULL)
    OR (migration_batch_id IS NOT NULL AND migration_source_row_id IS NOT NULL
      AND draft_allocation_id IS NULL AND draft_id IS NULL AND wrr_item_id IS NULL)
    OR (migration_batch_id IS NULL AND migration_source_row_id IS NULL
      AND draft_allocation_id IS NULL AND draft_id IS NULL AND wrr_item_id IS NOT NULL)
  );

-- The shared capacity hook is for storage positions. Inspection is a separate
-- location type; calling the storage assertion for it rejects all holds.
CREATE OR REPLACE FUNCTION public.enforce_storage_position_capacity_from_allocation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_location_type text;
DECLARE v_old_location_type text;
BEGIN
  IF TG_OP <> 'DELETE' THEN
    SELECT location_type::text INTO v_location_type FROM public.locations WHERE id=NEW.location_id;
    IF v_location_type='storage' THEN
      PERFORM public.assert_storage_position_capacity(NEW.location_id);
    END IF;
  END IF;
  IF TG_OP <> 'INSERT' AND (TG_OP='DELETE' OR OLD.location_id IS DISTINCT FROM NEW.location_id) THEN
    SELECT location_type::text INTO v_old_location_type FROM public.locations WHERE id=OLD.location_id;
    IF v_old_location_type='storage' THEN
      PERFORM public.assert_storage_position_capacity(OLD.location_id);
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_storage_position_capacity_from_allocation() FROM PUBLIC,anon,authenticated;

ALTER TABLE public.outbound_pallet_discrepancies
  ADD COLUMN physical_disposition_request_id uuid UNIQUE,
  ADD COLUMN physical_disposition_applied_at timestamptz;

-- A damaged quantity may be isolated on the original pallet when the whole
-- pallet moves, or on one linked child when contents are physically split.
-- The FK/check require an accountable Inspection case in either case; equality
-- of the two IDs is the explicit intact-pallet representation.
ALTER TABLE public.pallet_pick_allocations
  DROP CONSTRAINT IF EXISTS pallet_pick_allocation_damage_links;
ALTER TABLE public.pallet_pick_allocations
  ADD CONSTRAINT pallet_pick_allocation_damage_links CHECK (
    (cartons_damaged = 0 AND inspection_case_id IS NULL AND damaged_child_pallet_id IS NULL)
    OR (cartons_damaged > 0 AND inspection_case_id IS NOT NULL AND damaged_child_pallet_id IS NOT NULL)
  );

-- Keep frozen manifest rows immutable, but permit a verified manifest to be
-- voided only inside the approved, exact-source recovery transaction.
CREATE OR REPLACE FUNCTION public.guard_outbound_manifest_update()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'outbound pallet manifests are retained for audit'; END IF;
  IF (NEW.id, NEW.client_request_id, NEW.pick_list_id, NEW.pallet_id, NEW.created_by_user_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.client_request_id, OLD.pick_list_id, OLD.pallet_id, OLD.created_by_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'outbound pallet manifest identity is immutable';
  END IF;
  IF NOT (
    (OLD.status = 'draft' AND NEW.status IN ('frozen','void')) OR
    (OLD.status = 'frozen' AND NEW.status IN ('verified','void')) OR
    (OLD.status = 'verified' AND NEW.status IN ('frozen','dispatched')) OR
    (OLD.status = 'verified' AND NEW.status = 'void'
      AND current_setting('app.outbound_source_disposition', true) = OLD.id::text
      AND EXISTS (SELECT 1 FROM public.outbound_pallet_discrepancies d
        JOIN public.outbound_pallet_manifest_lines ml ON ml.id = d.manifest_line_id
        WHERE ml.manifest_id = OLD.id AND d.status = 'approved'
          AND d.physical_disposition_applied_at IS NULL))
  ) THEN RAISE EXCEPTION 'invalid outbound manifest status transition'; END IF;
  RETURN NEW;
END;
$$;

-- Physical outbound staging is a separate ledger. Picking already reduces the
-- source pallet's remaining quantity, so these rows must never be added to
-- pallet_contents or pallet_location_allocations.
CREATE TABLE public.outbound_pallet_staging_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id uuid NOT NULL REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  manifest_line_id uuid NOT NULL REFERENCES public.outbound_pallet_manifest_lines(id) ON DELETE RESTRICT,
  manifest_source_id uuid NOT NULL UNIQUE REFERENCES public.outbound_pallet_manifest_sources(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  outbound_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  source_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  cartons_staged integer NOT NULL CHECK (cartons_staged > 0),
  quantity_staged integer NOT NULL CHECK (quantity_staged > 0),
  created_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbound_staging_content_conservation
    CHECK (quantity_staged = cartons_staged * spq_snapshot),
  CONSTRAINT outbound_staging_manifest_source_unique
    UNIQUE (manifest_line_id, allocation_id)
);
CREATE INDEX outbound_staging_content_manifest_idx
  ON public.outbound_pallet_staging_contents(manifest_id, manifest_line_id);
CREATE INDEX outbound_staging_content_source_idx
  ON public.outbound_pallet_staging_contents(source_pallet_id, source_content_id, source_location_id);

-- Outbound pallet contents are tracked by the immutable staging ledger rather
-- than pallet_contents, because the latter is the source-stock ledger. Extend
-- the existing deferred active-pallet total guard to accept the staging rows
-- for an active, non-void outbound manifest.
-- Each old staged source has one custody record. Until replacement staging
-- claims it, the recorded cartons remain physically on the old pallet.
CREATE TABLE public.outbound_replacement_custody (
  original_stage_id uuid PRIMARY KEY REFERENCES public.outbound_pallet_staging_contents(id),
  discrepancy_id uuid NOT NULL REFERENCES public.outbound_pallet_discrepancies(id),
  cartons integer NOT NULL CHECK (cartons > 0),
  replacement_stage_id uuid UNIQUE REFERENCES public.outbound_pallet_staging_contents(id),
  transferred_by uuid REFERENCES public.user_profiles(id),
  transferred_at timestamptz,
  CHECK ((replacement_stage_id IS NULL AND transferred_by IS NULL AND transferred_at IS NULL)
    OR (replacement_stage_id IS NOT NULL AND transferred_by IS NOT NULL AND transferred_at IS NOT NULL))
);
ALTER TABLE public.outbound_replacement_custody ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.outbound_replacement_custody FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pallet_contents_total_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_target_ids uuid[];
DECLARE v_target_id uuid;
DECLARE v_pallet public.pallets%ROWTYPE;
DECLARE v_total integer;
DECLARE v_count integer;
BEGIN
  IF TG_TABLE_NAME = 'outbound_pallet_staging_contents' THEN
    IF TG_OP = 'DELETE' THEN v_target_ids := ARRAY[OLD.outbound_pallet_id];
    ELSE v_target_ids := ARRAY[NEW.outbound_pallet_id]; END IF;
  ELSIF TG_TABLE_NAME = 'pallets' THEN
    IF TG_OP = 'DELETE' THEN v_target_ids := ARRAY[OLD.id];
    ELSE v_target_ids := ARRAY[NEW.id]; END IF;
  ELSIF TG_OP = 'INSERT' THEN v_target_ids := ARRAY[NEW.pallet_id];
  ELSIF TG_OP = 'DELETE' THEN v_target_ids := ARRAY[OLD.pallet_id];
  ELSE v_target_ids := ARRAY[OLD.pallet_id, NEW.pallet_id]; END IF;

  FOREACH v_target_id IN ARRAY v_target_ids LOOP
    SELECT * INTO v_pallet FROM public.pallets WHERE id = v_target_id;
    IF NOT FOUND OR v_pallet.status <> 'active' THEN CONTINUE; END IF;
    SELECT sum(c.cartons) INTO v_total FROM public.outbound_replacement_custody c
      JOIN public.outbound_pallet_staging_contents s ON s.id=c.original_stage_id
      WHERE s.outbound_pallet_id=v_target_id AND c.replacement_stage_id IS NULL;
    IF v_total IS NOT NULL THEN
      IF v_pallet.carton_count IS DISTINCT FROM v_total THEN
        RAISE EXCEPTION 'original outbound pallet must retain every carton awaiting transfer';
      END IF;
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.outbound_pallet_staging_contents sc
      JOIN public.outbound_pallet_manifests m ON m.id = sc.manifest_id
      WHERE sc.outbound_pallet_id = v_target_id AND m.status <> 'void') THEN
      SELECT count(*), COALESCE(sum(sc.cartons_staged),0)::integer INTO v_count,v_total
        FROM public.outbound_pallet_staging_contents sc
        JOIN public.outbound_pallet_manifests m ON m.id = sc.manifest_id
        WHERE sc.outbound_pallet_id = v_target_id AND m.status <> 'void';
      IF v_count = 0 OR v_total <> v_pallet.carton_count THEN
        RAISE EXCEPTION 'active outbound pallet carton count must equal its frozen staging contents'
          USING ERRCODE='check_violation';
      END IF;
      CONTINUE;
    END IF;
    SELECT count(*), COALESCE(sum(pc.remaining_carton_count),0)::integer INTO v_count,v_total
      FROM public.pallet_contents pc WHERE pc.pallet_id = v_target_id;
    IF v_count = 0 OR v_total <> v_pallet.carton_count THEN
      RAISE EXCEPTION 'active pallet carton count must equal the sum of its content rows'
        USING ERRCODE='check_violation';
    END IF;
    IF v_pallet.item_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.pallet_contents pc
      WHERE pc.pallet_id=v_target_id AND (pc.item_id<>v_pallet.item_id OR pc.lot_id<>v_pallet.lot_id)) THEN
      RAISE EXCEPTION 'single-content pallet summary must match its content row';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER outbound_staging_pallet_total_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.outbound_pallet_staging_contents
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION public.pallet_contents_total_guard();

-- Seed existing manifests before immutable guards are installed. The live
-- production ledger currently has no canonical allocation rows, but this
-- preserves already-created manifests if the candidate is ever staged later.
INSERT INTO public.outbound_pallet_staging_contents(
  manifest_id, manifest_line_id, manifest_source_id, allocation_id, outbound_pallet_id,
  source_pallet_id, source_content_id, source_location_id, item_id, lot_id,
  spq_snapshot, cartons_staged, quantity_staged, created_by_user_id
)
SELECT m.id, ml.id, ms.id, a.id, m.pallet_id,
       a.source_pallet_id, a.pallet_content_id, a.source_location_id, a.item_id, a.lot_id,
       a.spq_snapshot, ms.cartons, ms.quantity, m.created_by_user_id
  FROM public.outbound_pallet_manifests m
  JOIN public.outbound_pallet_manifest_lines ml ON ml.manifest_id = m.id
  JOIN public.outbound_pallet_manifest_sources ms ON ms.manifest_line_id = ml.id
  JOIN public.pallet_pick_allocations a ON a.id = ms.pallet_pick_allocation_id
 WHERE m.status <> 'void'
   AND a.source_pallet_id IS NOT NULL AND a.pallet_content_id IS NOT NULL
   AND a.source_location_id IS NOT NULL AND a.item_id IS NOT NULL AND a.lot_id IS NOT NULL
   AND a.spq_snapshot > 0 AND ms.quantity = ms.cartons * a.spq_snapshot;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.outbound_pallet_manifests m
    JOIN public.outbound_pallet_manifest_lines ml ON ml.manifest_id = m.id
    JOIN public.outbound_pallet_manifest_sources ms ON ms.manifest_line_id = ml.id
    LEFT JOIN public.outbound_pallet_staging_contents sc ON sc.manifest_source_id = ms.id
    WHERE m.status <> 'void' AND sc.id IS NULL
  ) THEN RAISE EXCEPTION 'existing active manifest source cannot be represented in the staged-content ledger'; END IF;
END $$;

CREATE TABLE public.outbound_discrepancy_replacement_manifests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discrepancy_id uuid NOT NULL REFERENCES public.outbound_pallet_discrepancies(id) ON DELETE RESTRICT,
  manifest_id uuid NOT NULL REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbound_discrepancy_replacement_manifest_allocation_unique
    UNIQUE (discrepancy_id, manifest_id, allocation_id)
);
CREATE INDEX outbound_discrepancy_replacement_manifest_idx
  ON public.outbound_discrepancy_replacement_manifests(discrepancy_id, manifest_id);
ALTER TABLE public.outbound_discrepancy_replacement_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_discrepancy_replacement_manifests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.outbound_discrepancy_replacement_manifests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.outbound_discrepancy_replacement_manifests TO authenticated;
CREATE POLICY outbound_discrepancy_replacement_manifests_read
  ON public.outbound_discrepancy_replacement_manifests FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('dispatch','read','global') OR
    rbac_internal.has_permission('dispatch','execute','global') OR
    rbac_internal.has_permission('pick_list','read','global')
  );

CREATE OR REPLACE FUNCTION public.link_outbound_discrepancy_replacement_manifest()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_carry record;
BEGIN
  FOR v_carry IN SELECT c.original_stage_id,c.cartons,s.outbound_pallet_id
    FROM public.outbound_replacement_custody c
    JOIN public.outbound_pallet_staging_contents s ON s.id=c.original_stage_id
    JOIN public.outbound_pallet_manifests prior ON prior.id=s.manifest_id
    JOIN public.outbound_pallet_manifests replacement ON replacement.id=NEW.manifest_id
    WHERE c.replacement_stage_id IS NULL AND s.allocation_id=NEW.allocation_id
      AND prior.pick_list_id=replacement.pick_list_id AND prior.status='void'
    FOR UPDATE OF c
  LOOP
    IF NEW.cartons_staged < v_carry.cartons OR auth.uid() IS DISTINCT FROM NEW.created_by_user_id THEN
      RAISE EXCEPTION 'replacement staging requires the retained cartons and their operator';
    END IF;
    UPDATE public.outbound_replacement_custody SET replacement_stage_id=NEW.id,
      transferred_by=auth.uid(),transferred_at=now() WHERE original_stage_id=v_carry.original_stage_id;
    UPDATE public.pallets SET carton_count=CASE WHEN carton_count>v_carry.cartons THEN carton_count-v_carry.cartons ELSE carton_count END,
      status=CASE WHEN carton_count=v_carry.cartons THEN 'consumed' ELSE 'active' END
      WHERE id=v_carry.outbound_pallet_id AND status='active' AND carton_count>=v_carry.cartons;
    IF NOT FOUND THEN RAISE EXCEPTION 'original outbound pallet contents changed'; END IF;
  END LOOP;
  INSERT INTO public.outbound_discrepancy_replacement_manifests(discrepancy_id,manifest_id,allocation_id)
  SELECT d.id,NEW.manifest_id,NEW.allocation_id
    FROM public.outbound_pallet_discrepancies d
    JOIN public.outbound_pallet_manifest_lines old_line ON old_line.id=d.manifest_line_id
    JOIN public.outbound_pallet_manifests old_manifest ON old_manifest.id=old_line.manifest_id
    JOIN public.outbound_pallet_manifests replacement_manifest ON replacement_manifest.id=NEW.manifest_id
   WHERE d.status='approved' AND d.physical_disposition_applied_at IS NOT NULL
     AND old_manifest.pick_list_id=replacement_manifest.pick_list_id
     AND (d.allocation_id=NEW.allocation_id OR EXISTS (
       SELECT 1 FROM public.pallet_pick_allocations alt
       JOIN public.approval_requests ar ON ar.id=alt.recovery_approval_request_id
       WHERE alt.id=NEW.allocation_id AND ar.requested_action='short_pick_alternate'
         AND ar.target_snapshot->>'original_allocation_id'=d.allocation_id::text
     ))
  ON CONFLICT (discrepancy_id,manifest_id,allocation_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.link_outbound_discrepancy_replacement_manifest() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_staging_links_replacement_manifest
  AFTER INSERT ON public.outbound_pallet_staging_contents
  FOR EACH ROW EXECUTE FUNCTION public.link_outbound_discrepancy_replacement_manifest();

CREATE OR REPLACE FUNCTION public.close_outbound_discrepancy_after_replacement_verification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_case public.outbound_pallet_discrepancies%ROWTYPE;
DECLARE v_pending_alternate boolean;
DECLARE v_replacement_cartons integer;
DECLARE v_replacement_quantity integer;
BEGIN
  IF TG_OP <> 'UPDATE' OR OLD.status IS NOT DISTINCT FROM NEW.status OR NEW.status <> 'verified'
     OR auth.uid() IS NULL OR NOT rbac_internal.has_permission('dispatch','execute','global')
     OR NOT rbac_internal.has_permission('pick_recovery','approve','global') THEN
    RETURN NEW;
  END IF;
  FOR v_case IN
    SELECT d.* FROM public.outbound_pallet_discrepancies d
    WHERE d.id IN (SELECT rm.discrepancy_id FROM public.outbound_discrepancy_replacement_manifests rm
      WHERE rm.manifest_id=NEW.id)
      AND d.status='approved' AND d.physical_disposition_applied_at IS NOT NULL
    FOR UPDATE OF d
  LOOP
    IF EXISTS (SELECT 1 FROM public.outbound_replacement_custody c
      LEFT JOIN public.outbound_pallet_staging_contents s ON s.id=c.replacement_stage_id
      LEFT JOIN public.outbound_pallet_manifests m ON m.id=s.manifest_id
      WHERE c.discrepancy_id=v_case.id AND (m.status IS DISTINCT FROM 'verified'
        OR m.verified_by_user_id IS NULL OR m.verified_by_user_id IN
        (v_case.opened_by_user_id,v_case.recount_by_user_id,v_case.approved_by_user_id))) THEN CONTINUE; END IF;
    IF NEW.verified_by_user_id IN (v_case.opened_by_user_id,v_case.recount_by_user_id,v_case.approved_by_user_id)
       OR NOT EXISTS (SELECT 1 FROM public.outbound_discrepancy_replacement_manifests rm
         WHERE rm.discrepancy_id=v_case.id)
       OR EXISTS (SELECT 1 FROM public.outbound_discrepancy_replacement_manifests rm
         JOIN public.outbound_pallet_manifests m ON m.id=rm.manifest_id
         WHERE rm.discrepancy_id=v_case.id AND (m.status <> 'verified'
           OR m.verified_by_user_id IN (v_case.opened_by_user_id,v_case.recount_by_user_id,v_case.approved_by_user_id)))
       OR EXISTS (SELECT 1 FROM public.outbound_pallet_manifest_lines ml
         LEFT JOIN public.outbound_pallet_observations o ON o.manifest_id=ml.manifest_id
           AND o.item_id=ml.item_id AND o.lot_id=ml.lot_id
         WHERE ml.manifest_id=NEW.id AND (o.id IS NULL OR o.cartons_observed <> ml.cartons_expected
           OR o.quantity_observed <> ml.quantity_expected OR o.condition <> 'good')) THEN
      CONTINUE;
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM public.approval_requests ar
      WHERE ar.approval_type='fifo_override' AND ar.requested_action='short_pick_alternate'
        AND ar.status::text='approved'
        AND ar.id=(SELECT a.recovery_approval_request_id FROM public.pallet_pick_allocations a
          WHERE a.id=v_case.allocation_id)
        AND ar.target_snapshot->>'original_allocation_id'=v_case.allocation_id::text
        AND NOT EXISTS (
          SELECT 1 FROM public.outbound_discrepancy_replacement_manifests rm
          JOIN public.pallet_pick_allocations a ON a.id=rm.allocation_id
          WHERE rm.discrepancy_id=v_case.id AND a.recovery_approval_request_id=ar.id
        )
    ) INTO v_pending_alternate;
    IF v_pending_alternate THEN CONTINUE; END IF;
    SELECT COALESCE(sum(s.cartons_staged),0)::integer,
           COALESCE(sum(s.quantity_staged),0)::integer
      INTO v_replacement_cartons,v_replacement_quantity
      FROM public.outbound_discrepancy_replacement_manifests rm
      JOIN public.outbound_pallet_staging_contents s
        ON s.manifest_id=rm.manifest_id AND s.allocation_id=rm.allocation_id
     WHERE rm.discrepancy_id=v_case.id;
    IF v_replacement_cartons <> v_case.expected_cartons
       OR v_replacement_quantity <> v_case.expected_quantity THEN
      CONTINUE;
    END IF;
    PERFORM set_config('app.outbound_discrepancy_resolve','on',true);
    UPDATE public.outbound_pallet_discrepancies SET status='resolved',
      replacement_manifest_id=NEW.id,resolution_request_id=gen_random_uuid(),
      resolved_by_user_id=auth.uid(),resolved_at=now(),
      resolution_reason='Replacement pallet manifests independently verified',
      version=version+1,updated_at=now()
      WHERE id=v_case.id AND status='approved' AND physical_disposition_applied_at IS NOT NULL;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.close_outbound_discrepancy_after_replacement_verification() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_replacement_manifest_verified_closes_discrepancy
  AFTER UPDATE OF status ON public.outbound_pallet_manifests
  FOR EACH ROW EXECUTE FUNCTION public.close_outbound_discrepancy_after_replacement_verification();

CREATE TABLE public.outbound_staged_content_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staging_content_id uuid NOT NULL REFERENCES public.outbound_pallet_staging_contents(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (movement_type IN ('inspection_hold','missing','source_return','dispatch')),
  discrepancy_id uuid REFERENCES public.outbound_pallet_discrepancies(id) ON DELETE RESTRICT,
  inspection_case_id uuid REFERENCES public.inspection_cases(id) ON DELETE RESTRICT,
  destination_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  destination_location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  cartons_removed integer NOT NULL CHECK (cartons_removed > 0),
  quantity_removed integer NOT NULL CHECK (quantity_removed > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  client_request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbound_staged_movement_conservation
    CHECK (quantity_removed = cartons_removed * spq_snapshot),
  CONSTRAINT outbound_staged_movement_shape CHECK (
    (movement_type = 'inspection_hold' AND discrepancy_id IS NOT NULL
      AND inspection_case_id IS NOT NULL AND destination_pallet_id IS NOT NULL
      AND destination_location_id IS NOT NULL)
    OR (movement_type = 'missing' AND discrepancy_id IS NOT NULL
      AND inspection_case_id IS NULL AND destination_pallet_id IS NULL
      AND destination_location_id IS NULL)
    OR (movement_type = 'source_return' AND discrepancy_id IS NOT NULL
      AND inspection_case_id IS NULL AND destination_pallet_id IS NOT NULL
      AND destination_location_id IS NOT NULL)
    OR (movement_type = 'dispatch' AND discrepancy_id IS NULL
      AND inspection_case_id IS NULL AND destination_pallet_id IS NULL
      AND destination_location_id IS NULL)
  )
);
CREATE UNIQUE INDEX outbound_staged_content_discrepancy_once
  ON public.outbound_staged_content_movements(discrepancy_id)
  WHERE movement_type = 'inspection_hold';
CREATE INDEX outbound_staged_content_movement_source_idx
  ON public.outbound_staged_content_movements(staging_content_id, created_at);

CREATE OR REPLACE FUNCTION public.guard_outbound_staging_content()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_line public.outbound_pallet_manifest_lines%ROWTYPE;
DECLARE v_manifest public.outbound_pallet_manifests%ROWTYPE;
DECLARE v_source public.outbound_pallet_manifest_sources%ROWTYPE;
DECLARE v_alloc public.pallet_pick_allocations%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'outbound staging content is immutable';
  END IF;
  SELECT * INTO v_source FROM public.outbound_pallet_manifest_sources WHERE id = NEW.manifest_source_id;
  SELECT * INTO v_line FROM public.outbound_pallet_manifest_lines WHERE id = NEW.manifest_line_id;
  SELECT * INTO v_manifest FROM public.outbound_pallet_manifests WHERE id = NEW.manifest_id FOR UPDATE;
  SELECT * INTO v_alloc FROM public.pallet_pick_allocations WHERE id = NEW.allocation_id FOR UPDATE;
  IF v_source.id IS NULL OR v_line.id IS NULL OR v_manifest.id IS NULL OR v_alloc.id IS NULL
     OR v_manifest.status <> 'draft' OR v_line.manifest_id <> v_manifest.id
     OR v_manifest.pallet_id <> NEW.outbound_pallet_id
     OR v_source.manifest_line_id <> v_line.id
     OR v_source.pallet_pick_allocation_id <> v_alloc.id
     OR v_source.cartons <> NEW.cartons_staged OR v_source.quantity <> NEW.quantity_staged
     OR v_alloc.source_pallet_id <> NEW.source_pallet_id
     OR v_alloc.pallet_content_id <> NEW.source_content_id
     OR v_alloc.source_location_id <> NEW.source_location_id
     OR v_alloc.item_id <> NEW.item_id OR v_alloc.lot_id <> NEW.lot_id
     OR v_alloc.spq_snapshot <> NEW.spq_snapshot
     OR v_alloc.cartons_picked <> NEW.cartons_staged
     OR v_alloc.quantity_picked <> NEW.quantity_staged THEN
    RAISE EXCEPTION 'staging content does not match the draft manifest source and exact picked allocation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_staging_content() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_staging_content_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_pallet_staging_contents
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_staging_content();

CREATE OR REPLACE FUNCTION public.guard_outbound_staged_content_movement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_staging public.outbound_pallet_staging_contents%ROWTYPE;
DECLARE v_manifest public.outbound_pallet_manifests%ROWTYPE;
DECLARE v_used integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'outbound staged-content movements are append-only'; END IF;
  SELECT * INTO v_staging FROM public.outbound_pallet_staging_contents
    WHERE id = NEW.staging_content_id FOR UPDATE;
  SELECT * INTO v_manifest FROM public.outbound_pallet_manifests
    WHERE id = v_staging.manifest_id FOR UPDATE;
  IF v_staging.id IS NULL OR NEW.spq_snapshot <> v_staging.spq_snapshot
     OR NEW.actor_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'staged-content movement has invalid source or actor';
  END IF;
  SELECT COALESCE(sum(cartons_removed),0)::integer INTO v_used
    FROM public.outbound_staged_content_movements WHERE staging_content_id = v_staging.id;
  IF NEW.cartons_removed + v_used > v_staging.cartons_staged THEN
    RAISE EXCEPTION 'staged-content movement exceeds frozen quantity';
  END IF;
  IF NEW.movement_type = 'inspection_hold' THEN
    IF v_manifest.status NOT IN ('frozen','verified')
       OR NOT rbac_internal.has_permission('inspection','resolve','global')
       OR NOT rbac_internal.has_permission('dispatch','execute','global')
       OR NOT EXISTS (SELECT 1 FROM public.locations l WHERE l.id = NEW.destination_location_id
         AND l.is_active AND l.location_type = 'inspection')
       OR NOT EXISTS (SELECT 1 FROM public.outbound_pallet_discrepancies d
         JOIN public.outbound_pallet_staging_contents sc ON sc.manifest_source_id = d.manifest_source_id
         WHERE d.id = NEW.discrepancy_id AND d.status = 'approved'
           AND d.physical_disposition_applied_at IS NULL
           AND sc.id = v_staging.id AND d.allocation_id = v_staging.allocation_id
           AND d.source_pallet_id = v_staging.source_pallet_id
           AND d.pallet_content_id = v_staging.source_content_id
           AND d.source_location_id = v_staging.source_location_id
           AND d.damaged_cartons = NEW.cartons_removed
           AND d.spq_snapshot = NEW.spq_snapshot) THEN
      RAISE EXCEPTION 'inspection hold requires an active Inspection location and authorized recovery';
    END IF;
  ELSIF NEW.movement_type = 'missing' THEN
    IF v_manifest.status NOT IN ('frozen','verified')
       OR NOT rbac_internal.has_permission('dispatch','execute','global')
       OR NOT EXISTS (SELECT 1 FROM public.outbound_pallet_discrepancies d
         JOIN public.outbound_pallet_staging_contents sc ON sc.manifest_source_id = d.manifest_source_id
         WHERE d.id = NEW.discrepancy_id AND d.status = 'approved'
           AND d.physical_disposition_applied_at IS NULL
           AND sc.id = v_staging.id AND d.allocation_id = v_staging.allocation_id
           AND d.missing_cartons = NEW.cartons_removed
           AND d.spq_snapshot = NEW.spq_snapshot) THEN
      RAISE EXCEPTION 'missing staged quantity requires approved exact-source reconciliation';
    END IF;
  ELSIF NEW.movement_type = 'source_return' THEN
    IF v_manifest.status NOT IN ('frozen','verified')
       OR NOT rbac_internal.has_permission('dispatch','execute','global')
       OR NOT EXISTS (SELECT 1 FROM public.outbound_pallet_discrepancies d
         JOIN public.outbound_pallet_staging_contents sc ON sc.manifest_source_id = d.manifest_source_id
         WHERE d.id = NEW.discrepancy_id AND d.status = 'approved'
           AND d.physical_disposition_applied_at IS NULL
           AND sc.id = v_staging.id AND d.allocation_id = v_staging.allocation_id
           AND d.source_pallet_id = NEW.destination_pallet_id
           AND d.pallet_content_id = v_staging.source_content_id
           AND d.source_location_id = NEW.destination_location_id
           AND d.good_cartons - d.picked_cartons = NEW.cartons_removed
           AND d.spq_snapshot = NEW.spq_snapshot) THEN
      RAISE EXCEPTION 'source return requires approved exact-source good-carton evidence';
    END IF;
  ELSIF NEW.movement_type = 'dispatch' THEN
    IF v_manifest.status NOT IN ('verified','dispatched') OR NOT rbac_internal.has_permission('dispatch','execute','global') THEN
      RAISE EXCEPTION 'dispatch movement requires a verified or atomically dispatched manifest and dispatch access';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_staged_content_movement() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_staged_content_movement_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_staged_content_movements
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_staged_content_movement();

-- The v1 dispatch action atomically commits the pick list and all manifest
-- pallets in one transaction. Record the remaining staged quantity on that
-- same status transition so neither dispatch nor the staging ledger can post
-- independently. Damage already moved to Inspection is subtracted first.
CREATE OR REPLACE FUNCTION public.record_outbound_staged_dispatch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_stage public.outbound_pallet_staging_contents%ROWTYPE;
DECLARE v_removed integer;
DECLARE v_remaining integer;
BEGIN
  IF TG_OP <> 'UPDATE' OR OLD.status = NEW.status OR NEW.status <> 'dispatched' THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('dispatch','execute','global') THEN
    RAISE EXCEPTION 'dispatch access is required to post staged pallet contents';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.outbound_pallet_manifests m
    JOIN public.outbound_pallet_manifest_lines ml ON ml.manifest_id = m.id
    JOIN public.outbound_pallet_manifest_sources ms ON ms.manifest_line_id = ml.id
    LEFT JOIN public.outbound_pallet_staging_contents sc ON sc.manifest_source_id = ms.id
    WHERE m.pick_list_id = NEW.id AND m.status = 'dispatched' AND sc.id IS NULL
  ) THEN RAISE EXCEPTION 'dispatched manifest source has no staged-content snapshot'; END IF;
  FOR v_stage IN
    SELECT sc.* FROM public.outbound_pallet_staging_contents sc
    JOIN public.outbound_pallet_manifests m ON m.id = sc.manifest_id
    WHERE m.pick_list_id = NEW.id AND m.status = 'dispatched'
    ORDER BY sc.id FOR UPDATE OF sc
  LOOP
    SELECT COALESCE(sum(cartons_removed),0)::integer INTO v_removed
      FROM public.outbound_staged_content_movements
      WHERE staging_content_id = v_stage.id;
    v_remaining := v_stage.cartons_staged - v_removed;
    IF v_remaining > 0 AND NOT EXISTS (
      SELECT 1 FROM public.outbound_staged_content_movements
      WHERE client_request_id = v_stage.id
    ) THEN
      INSERT INTO public.outbound_staged_content_movements(
        staging_content_id, movement_type, cartons_removed, quantity_removed,
        spq_snapshot, actor_user_id, client_request_id
      ) VALUES (v_stage.id, 'dispatch', v_remaining, v_remaining * v_stage.spq_snapshot,
        v_stage.spq_snapshot, auth.uid(), v_stage.id);
    END IF;
    IF v_removed > v_stage.cartons_staged THEN
      RAISE EXCEPTION 'staged pallet movement exceeds frozen contents';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.record_outbound_staged_dispatch() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pick_list_dispatch_to_staged_content
  AFTER UPDATE OF status ON public.pick_lists
  FOR EACH ROW EXECUTE FUNCTION public.record_outbound_staged_dispatch();

CREATE OR REPLACE FUNCTION public.pallet_pick_inspection_child_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_case public.outbound_pallet_discrepancies%ROWTYPE;
DECLARE v_stage public.outbound_pallet_staging_contents%ROWTYPE;
BEGIN
  IF NEW.parent_pallet_id IS NULL OR NOT rbac_internal.has_permission('pick_list','execute','global') THEN RETURN NEW; END IF;
  IF current_setting('app.outbound_source_disposition', true) IS DISTINCT FROM NEW.parent_pallet_id::text THEN
    RAISE EXCEPTION 'outbound inspection pallet requires an approved source-disposition command';
  END IF;
  SELECT d.* INTO v_case FROM public.outbound_pallet_discrepancies d
    WHERE d.id = nullif(current_setting('app.outbound_source_discrepancy', true), '')::uuid
      AND d.status = 'approved' FOR UPDATE;
  SELECT sc.* INTO v_stage FROM public.outbound_pallet_staging_contents sc
    WHERE sc.manifest_source_id = v_case.manifest_source_id FOR UPDATE;
  IF v_case.id IS NULL OR v_stage.id IS NULL OR v_stage.source_pallet_id <> v_case.source_pallet_id
     OR NEW.parent_pallet_id <> v_case.source_pallet_id OR NEW.location_id IS NULL
     OR NEW.carton_count <> v_case.damaged_cartons OR NEW.item_id <> v_stage.item_id
     OR NEW.lot_id <> v_stage.lot_id THEN
    RAISE EXCEPTION 'inspection child pallet does not match the approved exact source and damaged cartons';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.pallet_pick_inspection_child_guard() FROM PUBLIC, anon, authenticated;

CREATE TABLE public.outbound_source_pallet_recount_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discrepancy_id uuid NOT NULL UNIQUE REFERENCES public.outbound_pallet_discrepancies(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  previous_remaining_cartons integer NOT NULL CHECK (previous_remaining_cartons >= 0),
  remaining_good_cartons integer NOT NULL CHECK (remaining_good_cartons >= 0),
  unrelated_remaining_cartons integer NOT NULL CHECK (unrelated_remaining_cartons >= 0),
  remaining_physical_cartons integer NOT NULL CHECK (remaining_physical_cartons >= 0),
  picked_cartons integer NOT NULL CHECK (picked_cartons >= 0),
  damaged_cartons integer NOT NULL CHECK (damaged_cartons >= 0),
  missing_cartons integer NOT NULL CHECK (missing_cartons >= 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  client_request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (remaining_good_cartons + picked_cartons + damaged_cartons + missing_cartons > 0)
);
ALTER TABLE public.outbound_source_pallet_recount_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_source_pallet_recount_movements FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.outbound_source_pallet_recount_movements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.outbound_source_pallet_recount_movements TO authenticated;
CREATE POLICY outbound_source_pallet_recount_movements_read
  ON public.outbound_source_pallet_recount_movements FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('dispatch','read','global') OR
    rbac_internal.has_permission('dispatch','execute','global') OR
    rbac_internal.has_permission('inventory','read','global')
  );

CREATE OR REPLACE FUNCTION public.guard_outbound_source_pallet_recount_movement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR NEW.actor_user_id IS DISTINCT FROM auth.uid()
     OR NOT rbac_internal.has_permission('dispatch','execute','global')
     OR NOT EXISTS (SELECT 1 FROM public.outbound_pallet_discrepancies d
       JOIN public.pallet_contents pc ON pc.id = d.pallet_content_id
       JOIN public.outbound_pallet_staging_contents stage ON stage.manifest_source_id=d.manifest_source_id
       WHERE d.id = NEW.discrepancy_id AND d.status = 'approved'
         AND d.physical_disposition_applied_at IS NULL
         AND d.source_pallet_id = NEW.source_pallet_id
         AND d.pallet_content_id = NEW.pallet_content_id
         AND d.source_location_id = NEW.source_location_id
         AND d.good_cartons - d.picked_cartons = NEW.remaining_good_cartons
         AND d.picked_cartons = NEW.picked_cartons
         AND d.damaged_cartons = NEW.damaged_cartons
         AND d.missing_cartons = NEW.missing_cartons
         AND d.spq_snapshot = NEW.spq_snapshot
         AND pc.pallet_id = NEW.source_pallet_id
         AND pc.remaining_carton_count = NEW.previous_remaining_cartons
         AND NEW.unrelated_remaining_cartons = NEW.previous_remaining_cartons - (d.expected_cartons-stage.cartons_staged)
         AND NEW.remaining_physical_cartons = NEW.unrelated_remaining_cartons + NEW.remaining_good_cartons
           + CASE WHEN EXISTS (SELECT 1 FROM public.inspection_cases i
              WHERE i.pallet_pick_allocation_id=d.allocation_id AND i.status='open'
                AND i.source_pallet_id=d.source_pallet_id AND i.child_pallet_id=d.source_pallet_id)
             THEN d.damaged_cartons ELSE 0 END
         AND NEW.remaining_physical_cartons <= pc.carton_count
         AND pc.spq_snapshot = NEW.spq_snapshot) THEN
    RAISE EXCEPTION 'source recount movement does not match the approved exact-pallet evidence';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_source_pallet_recount_movement() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_source_pallet_recount_movement_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_source_pallet_recount_movements
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_source_pallet_recount_movement();

CREATE OR REPLACE FUNCTION public.pallet_contents_pick_decrement_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_recount public.outbound_source_pallet_recount_movements%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.remaining_carton_count := NEW.carton_count;
    NEW.remaining_quantity := NEW.quantity;
    RETURN NEW;
  END IF;
  IF (NEW.pallet_id, NEW.wrr_item_id, NEW.migration_batch_id, NEW.migration_source_row_id,
      NEW.item_id, NEW.lot_id, NEW.carton_count, NEW.quantity, NEW.spq_snapshot, NEW.created_at)
     IS DISTINCT FROM
     (OLD.pallet_id, OLD.wrr_item_id, OLD.migration_batch_id, OLD.migration_source_row_id,
      OLD.item_id, OLD.lot_id, OLD.carton_count, OLD.quantity, OLD.spq_snapshot, OLD.created_at) THEN
    RAISE EXCEPTION 'received pallet manifest rows are immutable';
  END IF;
  IF NULLIF(current_setting('app.outbound_source_recount_request', true), '') IS NOT NULL THEN
    SELECT * INTO v_recount FROM public.outbound_source_pallet_recount_movements
      WHERE client_request_id = current_setting('app.outbound_source_recount_request', true)::uuid
        AND pallet_content_id = OLD.id AND source_pallet_id = OLD.pallet_id
      FOR UPDATE;
    IF v_recount.id IS NULL OR v_recount.previous_remaining_cartons <> OLD.remaining_carton_count
       OR NEW.remaining_carton_count <> v_recount.remaining_physical_cartons
       OR NEW.remaining_quantity <> v_recount.remaining_physical_cartons * v_recount.spq_snapshot
       OR NOT rbac_internal.has_permission('dispatch','execute','global') THEN
      RAISE EXCEPTION 'source content correction requires its exact approved recount movement';
    END IF;
    RETURN NEW;
  END IF;
  IF current_setting('app.pallet_pick_commit', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'pallet contents may be decremented only inside the audited pick transaction';
  END IF;
  IF NEW.remaining_carton_count > OLD.remaining_carton_count OR NEW.remaining_quantity > OLD.remaining_quantity
     OR NEW.remaining_carton_count * OLD.spq_snapshot <> NEW.remaining_quantity THEN
    RAISE EXCEPTION 'remaining pallet contents may only decrease in whole SPQ quantities';
  END IF;
  IF NOT rbac_internal.has_permission('pick_list','execute','global') THEN
    RAISE EXCEPTION 'pick_list.execute is required to decrement picked pallet quantity';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.pallet_contents_pick_decrement_guard() FROM PUBLIC, anon, authenticated;

-- The intact-pallet branch updates its existing location allocation after
-- creating the linked Inspection case. Keep allocation rows immutable except
-- for this exact, same-pallet move inside the approved disposition command.
-- Preserve the prior receiving, inbound disposition and transfer insert checks.
-- Only a new outbound damage placement uses the case-specific insert guard.
CREATE FUNCTION public.outbound_inspection_allocation_insert_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.committed_by_user_id IS DISTINCT FROM auth.uid() OR NOT EXISTS (
    SELECT 1 FROM public.outbound_pallet_discrepancies d
    JOIN public.inspection_cases ic ON ic.id = NEW.inspection_case_id
    JOIN public.pallets child ON child.id = NEW.pallet_uuid
    JOIN public.pallet_contents pc ON pc.id = NEW.pallet_content_id
    JOIN public.locations l ON l.id = NEW.location_id
    WHERE d.id::text = current_setting('app.outbound_source_discrepancy', true)
      AND d.status = 'approved' AND d.physical_disposition_applied_at IS NULL
      AND d.source_pallet_id::text = current_setting('app.outbound_source_disposition', true)
      AND ic.context_type = 'outbound' AND ic.status = 'open'
      AND ic.pallet_pick_allocation_id = d.allocation_id AND ic.opened_by = auth.uid()
      AND ic.source_pallet_id = d.source_pallet_id AND ic.child_pallet_id = child.id
      AND child.parent_pallet_id = d.source_pallet_id AND child.status = 'active'
      AND pc.pallet_id = child.id AND pc.item_id = NEW.item_id AND pc.lot_id = NEW.lot_id
      AND pc.wrr_item_id IS NOT DISTINCT FROM NEW.wrr_item_id
      AND pc.spq_snapshot = NEW.spq_snapshot AND pc.carton_count = NEW.carton_count
      AND pc.quantity = NEW.quantity AND ic.held_quantity = NEW.quantity
      AND ic.held_carton_count = NEW.carton_count AND NEW.carton_count = d.damaged_cartons
      AND child.location_id = l.id AND ic.inspection_location_id = l.id
      AND l.is_active AND l.location_type = 'inspection'
      AND rbac_internal.has_permission('inspection', 'resolve', 'global')
  ) THEN
    RAISE EXCEPTION 'Inspection placement requires its approved split and exact child contents';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.outbound_inspection_allocation_insert_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER pallet_location_allocation_guard ON public.pallet_location_allocations;
CREATE TRIGGER pallet_location_allocation_guard BEFORE INSERT ON public.pallet_location_allocations
  FOR EACH ROW WHEN (NEW.inspection_case_id IS NULL)
  EXECUTE FUNCTION public.pallet_location_allocation_guard();
CREATE TRIGGER outbound_inspection_allocation_guard BEFORE INSERT ON public.pallet_location_allocations
  FOR EACH ROW WHEN (NEW.inspection_case_id IS NOT NULL)
  EXECUTE FUNCTION public.outbound_inspection_allocation_insert_guard();

CREATE OR REPLACE FUNCTION public.pallet_location_allocation_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.inspection_case_id IS NULL
     AND NEW.inspection_case_id IS NOT NULL
     AND current_setting('app.outbound_source_disposition', true) = OLD.pallet_uuid::text
     AND NULLIF(current_setting('app.outbound_source_discrepancy', true), '') IS NOT NULL
     AND rbac_internal.has_permission('pick_list', 'execute', 'global')
     AND (to_jsonb(NEW) - ARRAY['location_id', 'inspection_case_id'])
          IS NOT DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['location_id', 'inspection_case_id'])
     AND EXISTS (
       SELECT 1
         FROM public.outbound_pallet_discrepancies d
         JOIN public.inspection_cases ic ON ic.id = NEW.inspection_case_id
        WHERE d.id::text = current_setting('app.outbound_source_discrepancy', true)
          AND d.source_pallet_id = OLD.pallet_uuid
          AND d.status = 'approved'
          AND d.physical_disposition_applied_at IS NULL
          AND ic.context_type = 'outbound'
          AND ic.pallet_pick_allocation_id = d.allocation_id
          AND ic.source_pallet_id = OLD.pallet_uuid
          AND ic.source_location_id = OLD.location_id
          AND ic.child_pallet_id = OLD.pallet_uuid
          AND ic.inspection_location_id = NEW.location_id
          AND ic.status = 'open'
          AND EXISTS (
            SELECT 1 FROM public.locations l
             WHERE l.id = NEW.location_id AND l.is_active AND l.location_type = 'inspection'
          )
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'committed pallet allocations are immutable'
    USING ERRCODE = 'read_only_sql_transaction';
END;
$$;
ALTER FUNCTION public.pallet_location_allocation_immutable_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_immutable_guard() FROM PUBLIC, anon, authenticated;

-- The existing pallet location guard covers storage-to-storage transfers.
-- Permit the exact intact outbound Inspection move through its own approved
-- disposition context while keeping ordinary transfers storage-only.
CREATE OR REPLACE FUNCTION public.pallet_transfer_location_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.location_id IS NOT DISTINCT FROM OLD.location_id THEN
    RETURN NEW;
  END IF;

  IF current_setting('app.outbound_source_disposition', true) = OLD.id::text
     AND NULLIF(current_setting('app.outbound_source_discrepancy', true), '') IS NOT NULL
     AND rbac_internal.has_permission('pick_list', 'execute', 'global')
     AND NEW.status = 'active'
     AND (to_jsonb(NEW) - ARRAY['location_id', 'location_zone', 'updated_at'])
          IS NOT DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['location_id', 'location_zone', 'updated_at'])
     AND EXISTS (
       SELECT 1 FROM public.outbound_pallet_discrepancies d
       JOIN public.locations l ON l.id = NEW.location_id
       WHERE d.id::text = current_setting('app.outbound_source_discrepancy', true)
         AND d.source_pallet_id = OLD.id AND d.status = 'approved'
         AND d.physical_disposition_applied_at IS NULL
         AND d.damaged_cartons > 0 AND d.missing_cartons = 0
         AND d.good_cartons = 0 AND d.picked_cartons = 0
         AND d.expected_cartons = OLD.carton_count
         AND (SELECT count(*) FROM public.pallet_contents pc WHERE pc.pallet_id = OLD.id) = 1
         AND l.is_active AND l.location_type = 'inspection'
     ) THEN
    RETURN NEW;
  END IF;

  IF current_setting('app.pallet_transfer_commit', true) IS DISTINCT FROM 'on'
     OR NOT rbac_internal.has_permission('transfer', 'execute', 'global') THEN
    RAISE EXCEPTION 'audited transfer execution is required to move a pallet location'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['location_id', 'location_zone', 'updated_at'])
       IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['location_id', 'location_zone', 'updated_at'])
     OR NEW.status <> 'active' OR NEW.location_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.locations l
        WHERE l.id = NEW.location_id AND l.is_active AND l.location_type = 'storage'
     ) THEN
    RAISE EXCEPTION 'transfer may change only the active pallet storage location'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_transfer_location_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_transfer_location_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.apply_outbound_source_physical_disposition(
  p_discrepancy_id uuid,
  p_approval_request_id uuid,
  p_expected_version integer,
  p_request_id uuid,
  p_inspection_location_id uuid,
  p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_case public.outbound_pallet_discrepancies%ROWTYPE;
DECLARE v_stage public.outbound_pallet_staging_contents%ROWTYPE;
DECLARE v_alloc public.pallet_pick_allocations%ROWTYPE;
DECLARE v_pick public.pick_lists%ROWTYPE;
DECLARE v_manifest public.outbound_pallet_manifests%ROWTYPE;
DECLARE v_content public.pallet_contents%ROWTYPE;
DECLARE v_place public.pallet_location_allocations%ROWTYPE;
DECLARE v_commit public.inventory_commitment_lines%ROWTYPE;
DECLARE v_source_balance public.lot_location_balances%ROWTYPE;
DECLARE v_dest_balance public.lot_location_balances%ROWTYPE;
DECLARE v_source_pallet public.pallets%ROWTYPE;
DECLARE v_approval public.approval_requests%ROWTYPE;
DECLARE v_decision public.approval_decisions%ROWTYPE;
DECLARE v_child_id uuid;
DECLARE v_case_id uuid;
DECLARE v_used integer;
DECLARE v_loss integer;
DECLARE v_qty integer;
DECLARE v_remaining_good integer;
DECLARE v_unrelated_remaining integer;
DECLARE v_remaining_physical integer;
DECLARE v_remaining_total integer;
DECLARE v_request uuid;
DECLARE v_intact_move boolean := false;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('dispatch','execute','global')
     OR NOT rbac_internal.has_permission('inspection','resolve','global')
     OR NOT rbac_internal.has_permission('pick_list','execute','global') THEN
    RAISE EXCEPTION 'dispatch.execute, inspection.resolve and pick_list.execute are required';
  END IF;
  IF p_request_id IS NULL OR p_reason IS NULL OR btrim(p_reason) = '' OR length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'invalid physical disposition request';
  END IF;
  SELECT * INTO v_case FROM public.outbound_pallet_discrepancies
    WHERE id = p_discrepancy_id FOR UPDATE;
  SELECT discrepancy_id INTO v_request FROM public.outbound_source_pallet_recount_movements
    WHERE client_request_id = p_request_id AND discrepancy_id = p_discrepancy_id;
  IF v_request IS NOT NULL THEN RETURN v_request; END IF;
  IF v_case.id IS NULL OR v_case.status <> 'approved' OR v_case.version <> p_expected_version THEN
    RAISE EXCEPTION 'approved source discrepancy changed before disposition';
  END IF;
  SELECT * INTO v_pick FROM public.pick_lists WHERE id = (
    SELECT m.pick_list_id FROM public.outbound_pallet_manifest_lines ml
    JOIN public.outbound_pallet_manifests m ON m.id = ml.manifest_id WHERE ml.id = v_case.manifest_line_id
  ) FOR UPDATE;
  SELECT * INTO v_manifest FROM public.outbound_pallet_manifests
    WHERE id = (SELECT ml.manifest_id FROM public.outbound_pallet_manifest_lines ml WHERE ml.id = v_case.manifest_line_id)
    FOR UPDATE;
  SELECT * INTO v_stage FROM public.outbound_pallet_staging_contents WHERE manifest_source_id = v_case.manifest_source_id FOR UPDATE;
  SELECT * INTO v_alloc FROM public.pallet_pick_allocations WHERE id = v_case.allocation_id FOR UPDATE;
  SELECT * INTO v_content FROM public.pallet_contents WHERE id = v_case.pallet_content_id FOR UPDATE;
  SELECT * INTO v_source_pallet FROM public.pallets WHERE id = v_case.source_pallet_id FOR UPDATE;
  SELECT * INTO v_place FROM public.pallet_location_allocations
    WHERE pallet_uuid = v_case.source_pallet_id AND pallet_content_id = v_case.pallet_content_id
      AND location_id = v_case.source_location_id FOR UPDATE;
  SELECT * INTO v_commit FROM public.inventory_commitment_lines
    WHERE pick_list_item_id = v_alloc.pick_list_item_id AND status = 'active' FOR UPDATE;
  SELECT * INTO v_source_balance FROM public.lot_location_balances
    WHERE lot_id = v_alloc.lot_id AND location_id = v_alloc.source_location_id FOR UPDATE;
  SELECT * INTO v_approval FROM public.approval_requests
    WHERE id = p_approval_request_id AND approval_type = 'outbound_source_discrepancy'
      AND target_resource_type = 'outbound_pallet_discrepancies' AND target_resource_id = v_case.id
      AND status = 'approved' AND expiry_at > now() FOR UPDATE;
  SELECT * INTO v_decision FROM public.approval_decisions
    WHERE request_id = p_approval_request_id AND outcome = 'approved'
      AND reviewer_user_id = v_case.approved_by_user_id AND consumed_at IS NULL
    ORDER BY decided_at DESC LIMIT 1 FOR UPDATE;

  IF v_case.id IS NULL OR v_stage.id IS NULL OR v_pick.id IS NULL OR v_manifest.id IS NULL
     OR v_alloc.id IS NULL OR v_content.id IS NULL OR v_source_pallet.id IS NULL OR v_place.id IS NULL OR v_commit.id IS NULL
     OR v_source_balance.id IS NULL OR v_approval.id IS NULL OR v_decision.id IS NULL
     OR v_pick.status <> 'picked' OR v_pick.paused_at IS NOT NULL OR v_pick.deleted_at IS NOT NULL
     OR v_manifest.status NOT IN ('frozen','verified')
     OR v_stage.allocation_id <> v_case.allocation_id
     OR v_stage.source_pallet_id <> v_case.source_pallet_id
     OR v_stage.source_content_id <> v_case.pallet_content_id
     OR v_stage.source_location_id <> v_case.source_location_id
     OR v_content.updated_at IS DISTINCT FROM v_case.source_content_updated_at
     OR v_alloc.updated_at IS DISTINCT FROM v_case.source_allocation_updated_at
     OR v_case.good_cartons IS NULL OR v_case.picked_cartons IS NULL
     OR v_case.damaged_cartons IS NULL OR v_case.missing_cartons IS NULL
     OR v_case.picked_cartons > v_case.good_cartons
     OR v_case.good_cartons + v_case.damaged_cartons + v_case.missing_cartons <> v_case.expected_cartons
     OR v_case.expected_cartons <> v_alloc.cartons_reserved
     OR v_case.expected_quantity <> v_alloc.quantity_reserved
     OR v_stage.cartons_staged <> v_alloc.cartons_picked
     OR v_stage.quantity_staged <> v_alloc.quantity_picked
     OR v_case.picked_cartons > v_stage.cartons_staged
     OR v_alloc.cartons_released <> 0
     OR v_alloc.quantity_released <> 0
     OR v_source_pallet.location_id <> v_case.source_location_id
     OR v_source_pallet.status NOT IN ('active','consumed')
     OR v_approval.requester_user_id <> v_case.recount_by_user_id
     OR v_case.approved_by_user_id IN (v_case.opened_by_user_id, v_case.recount_by_user_id)
     OR v_approval.target_snapshot->>'discrepancy_id' <> v_case.id::text
     OR (v_approval.target_snapshot->>'good_cartons')::integer <> v_case.good_cartons
     OR (v_approval.target_snapshot->>'picked_cartons')::integer <> v_case.picked_cartons
     OR (v_approval.target_snapshot->>'damaged_cartons')::integer <> v_case.damaged_cartons
     OR (v_approval.target_snapshot->>'missing_cartons')::integer <> v_case.missing_cartons THEN
    RAISE EXCEPTION 'approved source recount, staged contents, allocation, or reservation changed; keep dispatch blocked';
  END IF;

  v_loss := v_case.damaged_cartons + v_case.missing_cartons;
  v_qty := v_loss * v_case.spq_snapshot;
  v_remaining_good := v_case.good_cartons - v_case.picked_cartons;
  -- The frozen stage contains the recorded pick, while the case accounts for
  -- the entire reservation. Preserve the unreserved portion of this content.
  v_unrelated_remaining := v_content.remaining_carton_count - (v_case.expected_cartons-v_stage.cartons_staged);
  v_remaining_physical := v_unrelated_remaining + v_remaining_good;
  IF v_loss <= 0 OR v_unrelated_remaining < 0 OR v_remaining_physical > v_content.carton_count
     OR v_commit.qty_committed < v_qty OR v_source_balance.qty_remaining < v_qty
     OR v_source_balance.qty_committed < v_qty THEN
    RAISE EXCEPTION 'source reservation or physical quantity cannot cover the approved disposition';
  END IF;
  SELECT v_case.damaged_cartons > 0 AND v_case.picked_cartons = 0 AND v_case.missing_cartons = 0
      AND v_case.damaged_cartons = v_case.expected_cartons
      AND v_content.carton_count = v_case.expected_cartons
      AND v_unrelated_remaining = 0
      AND (SELECT count(*) FROM public.pallet_contents pc WHERE pc.pallet_id = v_case.source_pallet_id) = 1
    INTO v_intact_move;
  IF v_intact_move THEN v_remaining_physical := v_case.damaged_cartons; END IF;
  IF v_case.damaged_cartons > 0 THEN
    IF p_inspection_location_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.locations WHERE id = p_inspection_location_id AND is_active AND location_type = 'inspection'
    ) THEN RAISE EXCEPTION 'an active Inspection location is required'; END IF;
    v_child_id := CASE WHEN v_intact_move THEN v_case.source_pallet_id ELSE gen_random_uuid() END;
    PERFORM set_config('app.outbound_source_disposition', v_case.source_pallet_id::text, true);
    PERFORM set_config('app.outbound_source_discrepancy', v_case.id::text, true);
    IF v_intact_move THEN
      UPDATE public.pallets SET location_id=p_inspection_location_id,status='active',updated_at=now()
        WHERE id=v_case.source_pallet_id;
    ELSE
      INSERT INTO public.pallets(id,pallet_id,handling_unit_type,item_id,lot_id,lot_number,wrr_item_id,
        migration_batch_id,carton_count,status,parent_pallet_id,location_id)
      VALUES(v_child_id,public.issue_pallet_id(),'pallet',v_stage.item_id,v_stage.lot_id,
        (SELECT lot_number FROM public.lots WHERE id=v_stage.lot_id),v_content.wrr_item_id,
        v_content.migration_batch_id,v_case.damaged_cartons,'active',v_case.source_pallet_id,p_inspection_location_id);
    END IF;
    INSERT INTO public.inspection_cases(context_type,source_ref_type,source_ref_id,lot_id,item_id,
      party_id,flow_type,status,opened_by,pick_list_id,pallet_pick_allocation_id,source_pallet_id,
      source_location_id,inspection_location_id,child_pallet_id,held_carton_count,held_quantity)
    VALUES('outbound','pallet_pick_allocation',v_alloc.id,v_alloc.lot_id,v_alloc.item_id,
      v_pick.customer_party_id,v_pick.flow_type,'open',auth.uid(),v_pick.id,v_alloc.id,
      v_alloc.source_pallet_id,v_alloc.source_location_id,p_inspection_location_id,v_child_id,
      v_case.damaged_cartons,v_case.damaged_cartons*v_case.spq_snapshot)
    RETURNING id INTO v_case_id;
    IF v_intact_move THEN
      UPDATE public.pallet_location_allocations SET location_id=p_inspection_location_id,inspection_case_id=v_case_id
        WHERE pallet_content_id=v_content.id AND pallet_uuid=v_case.source_pallet_id;
    ELSE
      INSERT INTO public.pallet_contents(pallet_id,wrr_item_id,migration_batch_id,migration_source_row_id,
        item_id,lot_id,carton_count,quantity,spq_snapshot)
      VALUES(v_child_id,v_content.wrr_item_id,v_content.migration_batch_id,v_content.migration_source_row_id,
        v_stage.item_id,v_stage.lot_id,v_case.damaged_cartons,v_case.damaged_cartons*v_case.spq_snapshot,v_case.spq_snapshot);
      INSERT INTO public.pallet_location_allocations(pallet_uuid,pallet_content_id,wrr_item_id,migration_batch_id,
        migration_source_row_id,inspection_case_id,item_id,item_code,lot_id,lot_number,location_id,
        carton_count,quantity,spq_snapshot,unit_cbm,committed_by_user_id)
      VALUES(v_child_id,(SELECT id FROM public.pallet_contents WHERE pallet_id=v_child_id ORDER BY created_at DESC LIMIT 1),
        v_content.wrr_item_id,v_content.migration_batch_id,v_content.migration_source_row_id,v_case_id,
        v_stage.item_id,(SELECT code FROM public.items WHERE id=v_stage.item_id),v_stage.lot_id,
        (SELECT lot_number FROM public.lots WHERE id=v_stage.lot_id),p_inspection_location_id,
        v_case.damaged_cartons,v_case.damaged_cartons*v_case.spq_snapshot,v_case.spq_snapshot,v_place.unit_cbm,auth.uid());
    END IF;
    SELECT * INTO v_dest_balance FROM public.lot_location_balances
      WHERE lot_id=v_stage.lot_id AND location_id=p_inspection_location_id FOR UPDATE;
    IF v_dest_balance.id IS NULL THEN
      INSERT INTO public.lot_location_balances(lot_id,location_id,qty_received,qty_remaining,qty_committed)
        VALUES(v_stage.lot_id,p_inspection_location_id,v_case.damaged_cartons*v_case.spq_snapshot,
          v_case.damaged_cartons*v_case.spq_snapshot,0);
    ELSE
      UPDATE public.lot_location_balances SET qty_received=qty_received+v_case.damaged_cartons*v_case.spq_snapshot,
        qty_remaining=qty_remaining+v_case.damaged_cartons*v_case.spq_snapshot,version=version+1,updated_at=now()
        WHERE id=v_dest_balance.id;
    END IF;
    INSERT INTO public.pallet_allocation_movements(pallet_pick_allocation_id,pallet_content_id,pallet_id,
      pick_list_id,location_id,movement_type,destination_pallet_id,destination_location_id,inspection_case_id,
      outbound_discrepancy_id,cartons_removed,quantity_removed,
      spq_snapshot,actor_user_id)
    VALUES(v_alloc.id,v_alloc.pallet_content_id,v_alloc.source_pallet_id,v_pick.id,v_alloc.source_location_id,
      'outbound_discrepancy_hold',v_child_id,p_inspection_location_id,v_case_id,
      v_case.id,v_case.damaged_cartons,v_case.damaged_cartons*v_case.spq_snapshot,
      v_case.spq_snapshot,auth.uid());
  END IF;
  -- These are source-pallet recount quantities, not outbound staged contents.
  -- Their exact physical disposition is recorded in the recount movement plus
  -- the Inspection/allocation ledgers above; never subtract them from the
  -- already-picked outbound staging quantity.
  INSERT INTO public.outbound_source_pallet_recount_movements(
    discrepancy_id,source_pallet_id,pallet_content_id,source_location_id,
    previous_remaining_cartons,remaining_good_cartons,unrelated_remaining_cartons,remaining_physical_cartons,picked_cartons,damaged_cartons,
    missing_cartons,spq_snapshot,actor_user_id,client_request_id
  ) VALUES(v_case.id,v_case.source_pallet_id,v_case.pallet_content_id,v_case.source_location_id,
    v_content.remaining_carton_count,v_remaining_good,v_unrelated_remaining,v_remaining_physical,v_case.picked_cartons,v_case.damaged_cartons,
    v_case.missing_cartons,v_case.spq_snapshot,auth.uid(),p_request_id);
  PERFORM set_config('app.outbound_source_recount_request',p_request_id::text,true);
  UPDATE public.pallet_contents SET remaining_carton_count=v_remaining_physical,
    remaining_quantity=v_remaining_physical*v_case.spq_snapshot,updated_at=now()
    WHERE id=v_content.id;
  SELECT COALESCE(sum(pc.remaining_carton_count),0)::integer INTO v_remaining_total
    FROM public.pallet_contents pc WHERE pc.pallet_id=v_case.source_pallet_id;
  UPDATE public.pallets SET carton_count=CASE WHEN v_remaining_total>0 THEN v_remaining_total ELSE carton_count END,
    status=CASE WHEN v_remaining_total > 0 THEN 'active' ELSE 'consumed' END,updated_at=now()
    WHERE id=v_case.source_pallet_id;

  UPDATE public.lot_location_balances SET qty_remaining=qty_remaining-v_qty,qty_committed=qty_committed-v_qty,
    version=version+1,updated_at=now() WHERE id=v_source_balance.id;
  UPDATE public.inventory_commitment_lines SET qty_committed=qty_committed-v_qty,updated_at=now()
    WHERE id=v_commit.id AND qty_committed>=v_qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'source commitment changed during physical disposition'; END IF;
  UPDATE public.pallet_pick_allocations SET cartons_picked=v_case.picked_cartons,
    quantity_picked=v_case.picked_cartons*v_case.spq_snapshot,
    cartons_released=v_loss,quantity_released=v_qty,cartons_damaged=v_case.damaged_cartons,
    quantity_damaged=v_case.damaged_cartons*v_case.spq_snapshot,
    inspection_case_id=v_case_id,damaged_child_pallet_id=v_child_id,
    pick_condition=CASE WHEN v_case.damaged_cartons>0 THEN 'damaged' ELSE 'missing' END,
    status='short'
    WHERE id=v_alloc.id;
  PERFORM set_config('app.outbound_source_disposition',v_manifest.id::text,true);
  UPDATE public.outbound_pallet_manifests SET status='void',updated_at=now() WHERE id=v_manifest.id;
  INSERT INTO public.outbound_replacement_custody(original_stage_id,discrepancy_id,cartons)
    SELECT s.id,v_case.id,CASE WHEN s.id=v_stage.id THEN v_case.picked_cartons ELSE s.cartons_staged END
    FROM public.outbound_pallet_staging_contents s WHERE s.manifest_id=v_manifest.id
      AND (s.id<>v_stage.id OR v_case.picked_cartons>0);
  SELECT COALESCE(sum(cartons),0) INTO v_remaining_total FROM public.outbound_replacement_custody
    WHERE discrepancy_id=v_case.id;
  UPDATE public.pallets SET carton_count=CASE WHEN v_remaining_total>0 THEN v_remaining_total ELSE carton_count END,
    status=CASE WHEN v_remaining_total=0 THEN 'consumed' ELSE 'active' END,updated_at=now()
    WHERE id=v_manifest.pallet_id AND status='active';
  PERFORM set_config('app.outbound_discrepancy_physical_disposition',v_case.id::text,true);
  UPDATE public.outbound_pallet_discrepancies SET
    inspection_case_id=v_case_id,physical_disposition_request_id=p_request_id,
    physical_disposition_applied_at=now(),version=version+1,updated_at=now()
    WHERE id=v_case.id AND status='approved' AND version=p_expected_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'approved outbound physical disposition could not be recorded atomically'; END IF;
  UPDATE public.approval_decisions SET consumed_at=now(),consumer_workflow='outbound_source_discrepancy',
    resulting_reference=v_case.id::text WHERE id=v_decision.id AND consumed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'outbound discrepancy approval was already consumed'; END IF;
  RETURN v_case.id;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_outbound_source_physical_disposition(uuid,uuid,integer,uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_outbound_source_physical_disposition(uuid,uuid,integer,uuid,uuid,text) TO authenticated;

ALTER TABLE public.outbound_pallet_staging_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_staging_contents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_staged_content_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_staged_content_movements FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.outbound_pallet_staging_contents, public.outbound_staged_content_movements FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.outbound_pallet_staging_contents TO authenticated;
GRANT SELECT, INSERT ON public.outbound_staged_content_movements TO authenticated;
CREATE POLICY outbound_staging_content_read ON public.outbound_pallet_staging_contents
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR
    rbac_internal.has_permission('dispatch','read','global') OR
    rbac_internal.has_permission('dispatch','execute','global')
  );
CREATE POLICY outbound_staging_content_insert ON public.outbound_pallet_staging_contents
  FOR INSERT TO authenticated WITH CHECK (
    created_by_user_id = auth.uid() AND rbac_internal.has_permission('pick_list','execute','global')
  );
CREATE POLICY outbound_staged_movement_read ON public.outbound_staged_content_movements
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR
    rbac_internal.has_permission('dispatch','read','global') OR
    rbac_internal.has_permission('inspection','perform','global') OR
    rbac_internal.has_permission('dispatch','execute','global')
  );
CREATE POLICY outbound_staged_movement_insert ON public.outbound_staged_content_movements
  FOR INSERT TO authenticated WITH CHECK (actor_user_id = auth.uid());

COMMIT;
