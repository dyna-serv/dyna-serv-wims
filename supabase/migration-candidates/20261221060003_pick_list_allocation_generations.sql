-- Keep superseded demand and allocation rows for audit while allowing a new
-- pre-pick FIFO/FEFO allocation generation to reuse the same source pallet.
ALTER TABLE public.pick_list_items
  ADD COLUMN superseded_at timestamptz,
  ADD COLUMN superseded_by_revision_id uuid REFERENCES public.pick_list_revision_snapshots(id) ON DELETE RESTRICT,
  ADD CONSTRAINT pick_list_item_supersession_pair CHECK
    ((superseded_at IS NULL AND superseded_by_revision_id IS NULL)
      OR (superseded_at IS NOT NULL AND superseded_by_revision_id IS NOT NULL));
CREATE INDEX pick_list_items_active_by_list_idx
  ON public.pick_list_items (pick_list_id, created_at, id)
  WHERE superseded_at IS NULL;

ALTER TABLE public.pallet_pick_allocations
  ADD COLUMN allocation_generation integer NOT NULL DEFAULT 1
    CHECK (allocation_generation > 0);
ALTER TABLE public.pallet_pick_allocations
  DROP CONSTRAINT pallet_pick_allocation_source_unique;
CREATE UNIQUE INDEX pallet_pick_allocation_source_active_unique
  ON public.pallet_pick_allocations (pick_list_item_id, pallet_content_id, source_location_id)
  WHERE status <> 'voided';

CREATE OR REPLACE FUNCTION public.guard_pick_list_item_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_pick public.pick_lists%ROWTYPE; v_command jsonb;
BEGIN
  IF NEW.pick_list_id IS DISTINCT FROM OLD.pick_list_id
    OR NEW.item_id IS DISTINCT FROM OLD.item_id
    OR NEW.item_code IS DISTINCT FROM OLD.item_code
    OR NEW.customer_item_code IS DISTINCT FROM OLD.customer_item_code
    OR NEW.item_description IS DISTINCT FROM OLD.item_description
    OR NEW.lot_id IS DISTINCT FROM OLD.lot_id
    OR NEW.lot_number IS DISTINCT FROM OLD.lot_number
    OR NEW.location_id IS DISTINCT FROM OLD.location_id
    OR NEW.location_label IS DISTINCT FROM OLD.location_label
    OR NEW.spq IS DISTINCT FROM OLD.spq
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'pick-list line business fields are immutable; create a new revision'
      USING ERRCODE = 'read_only_sql_transaction';
  END IF;

  -- Physical shortage and approved alternate recovery are the only post-pick
  -- quantity adjustments. Their actor-attributed lifecycle evidence is
  -- inserted first, and a transaction-local command proof is set only by the
  -- authorized server action. Lifecycle rows alone are writable by the same
  -- capability and therefore cannot authorize a quantity change.
  IF NEW.qty IS DISTINCT FROM OLD.qty OR NEW.number_of_boxes IS DISTINCT FROM OLD.number_of_boxes THEN
    BEGIN
      v_command := NULLIF(current_setting('app.pick_list_line_quantity_command', true), '')::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN
      v_command := NULL;
    END;
    IF NEW.superseded_at IS DISTINCT FROM OLD.superseded_at
      OR NEW.superseded_by_revision_id IS DISTINCT FROM OLD.superseded_by_revision_id
      OR NEW.qty > OLD.qty OR NEW.number_of_boxes > OLD.number_of_boxes
      OR v_command IS NULL
      OR v_command->>'lineId' IS DISTINCT FROM OLD.id::text
      OR v_command->>'pickListId' IS DISTINCT FROM OLD.pick_list_id::text
      OR v_command->>'actorUserId' IS DISTINCT FROM auth.uid()::text
      OR (v_command->>'previousQty')::integer IS DISTINCT FROM OLD.qty
      OR (v_command->>'actualFoundQty')::integer IS DISTINCT FROM NEW.qty
      OR (v_command->>'previousBoxes')::integer IS DISTINCT FROM OLD.number_of_boxes
      OR (v_command->>'actualBoxes')::integer IS DISTINCT FROM NEW.number_of_boxes
      OR v_command->>'command' NOT IN ('shortage','alternate_recovery')
      OR NOT EXISTS (SELECT 1 FROM public.pick_list_lifecycle_events e
        WHERE e.pick_list_id = OLD.pick_list_id AND e.actor_user_id = auth.uid()
          AND ((e.event_type = 'pick_short'
            AND e.progress->>'pickListItemId' = OLD.id::text
            AND (e.progress->>'previousQty')::integer = OLD.qty
            AND (e.progress->>'actualFoundQty')::integer = NEW.qty
            AND (e.progress->>'actualBoxes')::integer = NEW.number_of_boxes)
            OR (e.event_type = 'alternate_pick_approved'
              AND e.progress->>'originalPickListItemId' = OLD.id::text
              AND (e.progress->>'originalUnits')::integer = NEW.qty
              AND (e.progress->>'originalBoxes')::integer = NEW.number_of_boxes))) THEN
      RAISE EXCEPTION 'pick quantity changes require matching actor-attributed shortage evidence'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;

  -- Trading price can be frozen exactly once immediately after line insert.
  IF NEW.unit_price IS DISTINCT FROM OLD.unit_price THEN
    IF OLD.unit_price IS NOT NULL OR NEW.unit_price IS NULL
      OR NEW.superseded_at IS DISTINCT FROM OLD.superseded_at
      OR NEW.superseded_by_revision_id IS DISTINCT FROM OLD.superseded_by_revision_id THEN
      RAISE EXCEPTION 'pick-list line price is immutable after freeze'
        USING ERRCODE = 'read_only_sql_transaction';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.superseded_at IS NOT NULL OR NEW.superseded_at IS NULL
    OR NEW.superseded_by_revision_id IS NULL THEN
    RAISE EXCEPTION 'pick-list line may only be superseded once'
      USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  SELECT * INTO v_pick FROM public.pick_lists WHERE id = OLD.pick_list_id FOR UPDATE;
  IF v_pick.id IS NULL OR v_pick.status <> 'allocated' OR v_pick.paused_at IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.outbound_pallet_manifests m WHERE m.pick_list_id = OLD.pick_list_id)
    OR EXISTS (SELECT 1 FROM public.pallet_pick_allocations a
      WHERE a.pick_list_item_id = OLD.id AND a.status IN ('picked','short','dispatched'))
    OR NOT EXISTS (SELECT 1 FROM public.pick_list_revision_snapshots r
      WHERE r.id = NEW.superseded_by_revision_id AND r.pick_list_id = OLD.pick_list_id) THEN
    RAISE EXCEPTION 'pick-list line cannot be superseded after pause, pick, or outbound evidence'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_pick_list_item_revision() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pick_list_item_revision_guard
  BEFORE UPDATE ON public.pick_list_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_pick_list_item_revision();

DROP POLICY IF EXISTS pick_list_items_revision_update ON public.pick_list_items;
CREATE POLICY pick_list_items_revision_update ON public.pick_list_items
  FOR UPDATE TO authenticated USING (
    rbac_internal.has_permission('pick_list','execute','global')
  ) WITH CHECK (
    rbac_internal.has_permission('pick_list','execute','global')
  );
CREATE POLICY pick_list_items_revision_insert ON public.pick_list_items
  FOR INSERT TO authenticated WITH CHECK (
    rbac_internal.has_permission('pick_list','execute','global')
    AND EXISTS (SELECT 1 FROM public.pick_lists p WHERE p.id = pick_list_items.pick_list_id
      AND p.status = 'allocated' AND p.paused_at IS NULL AND p.deleted_at IS NULL)
  );
GRANT INSERT, UPDATE ON public.pick_list_items TO authenticated;
