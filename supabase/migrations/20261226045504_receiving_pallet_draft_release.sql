BEGIN;

CREATE TABLE public.receiving_pallet_draft_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  released_by uuid NOT NULL REFERENCES public.user_profiles(id),
  released_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_pallet_draft_releases_draft_unique UNIQUE (draft_id)
);

ALTER TABLE public.receiving_pallet_draft_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_draft_releases FORCE ROW LEVEL SECURITY;

CREATE POLICY receiving_pallet_draft_releases_read
  ON public.receiving_pallet_draft_releases FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving','view','global')
      OR rbac_internal.has_permission('receiving','confirm','global'));
CREATE POLICY receiving_pallet_draft_releases_insert
  ON public.receiving_pallet_draft_releases FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('receiving','confirm','global')
      AND released_by = public.receiving_actor_id());
GRANT SELECT, INSERT ON public.receiving_pallet_draft_releases TO authenticated;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.receiving_pallet_draft_releases FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.receiving_pallet_draft_release_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT rbac_internal.has_permission('receiving','confirm','global')
     OR NEW.released_by IS DISTINCT FROM public.receiving_actor_id()
     OR NOT EXISTS (
       SELECT 1 FROM public.receiving_pallet_drafts d
       WHERE d.id=NEW.draft_id AND d.status='staged'
     ) THEN
    RAISE EXCEPTION 'pallet draft release requires an authorized staged pallet' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.receiving_pallet_draft_release_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.receiving_pallet_draft_release_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER receiving_pallet_draft_release_guard
  BEFORE INSERT ON public.receiving_pallet_draft_releases
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_draft_release_guard();

CREATE OR REPLACE FUNCTION public.receiving_pallet_draft_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  p public.pallets%ROWTYPE;
  wrr_status text;
  location_count integer;
  allocation_cartons integer;
  content_cartons integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'staged' OR NEW.created_by IS DISTINCT FROM public.receiving_actor_id()
       OR NOT rbac_internal.has_permission('receiving','confirm','global')
       OR position(',' || upper(btrim(NEW.pallet_id)) || ',' IN COALESCE(current_setting('wims.issued_pallet_ids',true),'')) = 0 THEN
      RAISE EXCEPTION 'a receiving pallet draft requires a server-issued ID and authorized actor' USING ERRCODE='check_violation';
    END IF;
    SELECT w.status INTO wrr_status FROM public.wrr_documents w WHERE w.id=NEW.wrr_id FOR UPDATE;
    IF wrr_status IS DISTINCT FROM 'receiving_in_progress' THEN
      RAISE EXCEPTION 'physical pallet drafts require an open receiving WRR' USING ERRCODE='check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM public.wrr_items wi WHERE wi.wrr_id=NEW.wrr_id AND (wi.scanned_qty>0 OR wi.committed_at IS NOT NULL))
       OR EXISTS (SELECT 1 FROM public.receiving_pallet_scans s JOIN public.wrr_items wi ON wi.id=s.wrr_item_id WHERE wi.wrr_id=NEW.wrr_id) THEN
      RAISE EXCEPTION 'physical mixed-pallet receiving cannot be mixed with line-based receiving activity' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.wrr_id IS DISTINCT FROM OLD.wrr_id
     OR NEW.pallet_id IS DISTINCT FROM OLD.pallet_id OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.external_reference IS DISTINCT FROM OLD.external_reference THEN
    RAISE EXCEPTION 'pallet draft identity is immutable' USING ERRCODE='check_violation';
  END IF;
  IF OLD.status <> 'staged' OR NEW.status NOT IN ('committed','cancelled') THEN
    RAISE EXCEPTION 'pallet draft transition is invalid' USING ERRCODE='check_violation';
  END IF;
  IF NEW.status='cancelled' AND NOT EXISTS (
    SELECT 1 FROM public.receiving_pallet_draft_releases r WHERE r.draft_id=OLD.id
  ) AND NOT EXISTS (
    SELECT 1 FROM public.receiving_pallet_draft_splits s WHERE s.parent_draft_id=OLD.id
  ) THEN
    RAISE EXCEPTION 'a staged pallet can only be cancelled by an audited release or split' USING ERRCODE='check_violation';
  END IF;
  IF NEW.status='committed' THEN
    SELECT * INTO p FROM public.pallets WHERE id=NEW.committed_pallet_uuid FOR SHARE;
    SELECT count(DISTINCT location_id), COALESCE(sum(carton_count),0)::int INTO location_count, allocation_cartons
      FROM public.pallet_location_allocations WHERE pallet_uuid=p.id;
    SELECT COALESCE(sum(carton_count),0)::int INTO content_cartons FROM public.pallet_contents WHERE pallet_id=p.id;
    IF p.id IS NULL OR p.status <> 'active' OR p.pallet_id <> OLD.pallet_id
       OR location_count < 1 OR (location_count=1 AND p.location_id IS NULL)
       OR (location_count>1 AND p.location_id IS NOT NULL)
       OR allocation_cartons <> p.carton_count OR content_cartons <> p.carton_count
       OR NOT EXISTS (SELECT 1 FROM public.pallet_contents pc WHERE pc.pallet_id=p.id)
       OR (SELECT count(*) FROM public.receiving_pallet_draft_contents dc WHERE dc.draft_id=OLD.id)
          <> (SELECT count(*) FROM public.pallet_contents pc WHERE pc.pallet_id=p.id)
       OR EXISTS (
         SELECT 1 FROM public.receiving_pallet_draft_contents dc
         LEFT JOIN public.pallet_contents pc ON pc.pallet_id=p.id AND pc.wrr_item_id=dc.wrr_item_id
           AND pc.item_id=dc.item_id AND pc.carton_count=dc.carton_count
         LEFT JOIN public.lots l ON l.id=pc.lot_id AND l.lot_number=dc.lot_number
         WHERE dc.draft_id=OLD.id AND (pc.id IS NULL OR l.id IS NULL)
       )
       OR NEW.committed_at IS NULL THEN
      RAISE EXCEPTION 'committed draft must reference a conserved pallet allocation' USING ERRCODE='check_violation';
    END IF;
  ELSIF NEW.committed_at IS NOT NULL OR NEW.committed_pallet_uuid IS NOT NULL THEN
    RAISE EXCEPTION 'cancelled draft cannot reference a committed pallet' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.receiving_pallet_draft_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.receiving_pallet_draft_guard() FROM PUBLIC, anon, authenticated;

COMMIT;
