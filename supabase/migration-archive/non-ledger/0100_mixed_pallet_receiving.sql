-- Mixed-pallet receiving: pallet identity is separate from its item/lot rows.
-- Existing one-item/one-lot pallets are preserved; new mixed pallets set the
-- legacy summary columns to NULL and use pallet_contents as the source of truth.

ALTER TABLE public.wrr_items
  ADD COLUMN IF NOT EXISTS expected_carton_count integer;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wrr_items_expected_carton_count_positive') THEN
    ALTER TABLE public.wrr_items ADD CONSTRAINT wrr_items_expected_carton_count_positive
      CHECK (expected_carton_count IS NULL OR expected_carton_count > 0);
  END IF;
END $$;
--> statement-breakpoint

ALTER TABLE public.pallets ALTER COLUMN item_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE public.pallets ALTER COLUMN lot_number DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE public.pallets ALTER COLUMN lot_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE public.pallets DROP CONSTRAINT IF EXISTS pallets_lot_number_nonblank;
--> statement-breakpoint
ALTER TABLE public.pallets ADD CONSTRAINT pallets_lot_number_nonblank
  CHECK (lot_number IS NULL OR btrim(lot_number) <> '');
--> statement-breakpoint
COMMENT ON TABLE public.pallets IS
  'Physical pallet identity and one location. New pallet_contents rows hold its item/lot composition; legacy summary fields remain populated for historical single-content pallets.';
--> statement-breakpoint

ALTER TABLE public.receiving_lot_groups
  ADD COLUMN IF NOT EXISTS lot_id uuid REFERENCES public.lots(id) ON DELETE RESTRICT;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.receiving_pallet_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wrr_id uuid NOT NULL REFERENCES public.wrr_documents(id) ON DELETE RESTRICT,
  pallet_id text NOT NULL,
  status text NOT NULL DEFAULT 'staged',
  external_reference text,
  client_request_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES public.user_profiles(id),
  committed_pallet_uuid uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  committed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_pallet_drafts_status_check CHECK (status IN ('staged', 'committed', 'cancelled')),
  CONSTRAINT receiving_pallet_drafts_commit_shape CHECK (
    (status = 'committed' AND committed_at IS NOT NULL AND committed_pallet_uuid IS NOT NULL)
    OR (status <> 'committed' AND committed_at IS NULL AND committed_pallet_uuid IS NULL)
  ),
  CONSTRAINT receiving_pallet_drafts_request_unique UNIQUE (wrr_id, client_request_id),
  CONSTRAINT receiving_pallet_drafts_pallet_id_unique UNIQUE (pallet_id),
  CONSTRAINT receiving_pallet_drafts_pallet_id_nonblank CHECK (btrim(pallet_id) <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS receiving_pallet_drafts_pallet_id_normalised_unique
  ON public.receiving_pallet_drafts (lower(regexp_replace(pallet_id, '^[\s ]+|[\s ]+$', '', 'g')));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS receiving_pallet_drafts_wrr_status_idx
  ON public.receiving_pallet_drafts (wrr_id, status, created_at);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.receiving_pallet_commits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  result jsonb NOT NULL,
  committed_by uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_pallet_commits_draft_unique UNIQUE (draft_id),
  CONSTRAINT receiving_pallet_commits_key_unique UNIQUE (idempotency_key),
  CONSTRAINT receiving_pallet_commits_result_object CHECK (jsonb_typeof(result) = 'object')
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.receiving_pallet_draft_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_number varchar(100) NOT NULL,
  carton_count integer NOT NULL,
  quantity integer NOT NULL,
  spq_snapshot integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_pallet_draft_contents_lot_nonblank CHECK (btrim(lot_number) <> ''),
  CONSTRAINT receiving_pallet_draft_contents_count_positive CHECK (carton_count > 0),
  CONSTRAINT receiving_pallet_draft_contents_quantity_positive CHECK (quantity > 0),
  CONSTRAINT receiving_pallet_draft_contents_spq_positive CHECK (spq_snapshot > 0),
  CONSTRAINT receiving_pallet_draft_contents_quantity_matches_spq CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT receiving_pallet_draft_contents_unique UNIQUE (draft_id, wrr_item_id, lot_number)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS receiving_pallet_draft_contents_line_idx
  ON public.receiving_pallet_draft_contents (wrr_item_id);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.receiving_pallet_draft_content_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  draft_row record;
  line_row record;
  expected_cartons integer;
  committed_cartons integer;
  staged_cartons integer;
BEGIN
  SELECT d.wrr_id, d.status, wd.vendor_party_id INTO draft_row
    FROM public.receiving_pallet_drafts d
    JOIN public.wrr_documents wd ON wd.id = d.wrr_id
    WHERE d.id = NEW.draft_id;
  IF NOT FOUND OR draft_row.status <> 'staged' THEN
    RAISE EXCEPTION 'pallet content requires an open staged pallet draft' USING ERRCODE = 'check_violation';
  END IF;

  SELECT wi.id, wi.wrr_id, wi.item_id, wi.lot_number, wi.expected_qty,
         wi.expected_carton_count, wi.scanned_qty, wi.committed_at,
         i.spq, i.is_active, i.default_supplier_party_id INTO line_row
    FROM public.wrr_items wi JOIN public.items i ON i.id = wi.item_id
    WHERE wi.id = NEW.wrr_item_id FOR UPDATE OF wi;
  IF NOT FOUND OR line_row.wrr_id <> draft_row.wrr_id
     OR line_row.item_id <> NEW.item_id OR line_row.committed_at IS NOT NULL
     OR line_row.scanned_qty > 0
     OR EXISTS (SELECT 1 FROM public.receiving_pallet_scans s WHERE s.wrr_item_id=line_row.id)
     OR NOT line_row.is_active
     OR line_row.default_supplier_party_id IS DISTINCT FROM draft_row.vendor_party_id THEN
    RAISE EXCEPTION 'pallet content must use an active item enrolled to the WRR organization' USING ERRCODE = 'check_violation';
  END IF;
  IF line_row.lot_number IS NOT NULL AND btrim(line_row.lot_number) <> ''
     AND line_row.lot_number <> NEW.lot_number THEN
    RAISE EXCEPTION 'pallet content lot must match the CIPL pre-alert lot' USING ERRCODE = 'check_violation';
  END IF;
  IF line_row.spq IS NULL OR line_row.spq < 1 OR NEW.spq_snapshot <> line_row.spq
     OR NEW.quantity <> NEW.carton_count * line_row.spq
     OR mod(line_row.expected_qty, line_row.spq) <> 0 THEN
    RAISE EXCEPTION 'pallet content quantity must be a whole carton total at enrolled SPQ' USING ERRCODE = 'check_violation';
  END IF;
  IF line_row.expected_carton_count IS NOT NULL
     AND line_row.expected_carton_count <> line_row.expected_qty / line_row.spq THEN
    RAISE EXCEPTION 'WRR expected carton total does not match enrolled SPQ' USING ERRCODE = 'check_violation';
  END IF;

  expected_cartons := COALESCE(line_row.expected_carton_count, line_row.expected_qty / line_row.spq);
  SELECT COALESCE(sum(pc.carton_count), 0)::int INTO committed_cartons
    FROM public.pallet_contents pc WHERE pc.wrr_item_id = NEW.wrr_item_id;
  SELECT COALESCE(sum(dpc.carton_count), 0)::int INTO staged_cartons
    FROM public.receiving_pallet_draft_contents dpc
    JOIN public.receiving_pallet_drafts d ON d.id = dpc.draft_id
    WHERE dpc.wrr_item_id = NEW.wrr_item_id AND d.status = 'staged'
      AND dpc.id IS DISTINCT FROM NEW.id;
  committed_cartons := GREATEST(committed_cartons, line_row.scanned_qty);
  IF committed_cartons + staged_cartons + NEW.carton_count > expected_cartons THEN
    RAISE EXCEPTION 'pallet content exceeds remaining WRR cartons' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.receiving_pallet_draft_content_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.receiving_pallet_draft_content_guard() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER receiving_pallet_draft_content_guard
  BEFORE INSERT OR UPDATE ON public.receiving_pallet_draft_contents
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_draft_content_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.receiving_pallet_mode_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='INSERT' AND EXISTS (
    SELECT 1 FROM public.wrr_items wi JOIN public.receiving_pallet_drafts d ON d.wrr_id=wi.wrr_id
    WHERE wi.id=NEW.wrr_item_id AND d.status IN ('staged','committed')
  ) THEN
    RAISE EXCEPTION 'line-based pallet scans cannot be mixed with physical mixed-pallet drafts' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.receiving_pallet_mode_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.receiving_pallet_mode_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER receiving_pallet_mode_guard BEFORE INSERT ON public.receiving_pallet_scans
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_mode_guard();
--> statement-breakpoint

-- A legacy page can be stale after mixed-pallet receiving starts. Block its
-- direct wrr_items writes as well as scan-table inserts. Reconciliation is
-- the only permitted line transition in mixed mode: it records exact carton
-- totals and shortage evidence before the WRR status is confirmed.
CREATE OR REPLACE FUNCTION public.wrr_items_physical_pallet_mode_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE wrr_status text;
BEGIN
  PERFORM 1 FROM public.wrr_documents w WHERE w.id=NEW.wrr_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d
    WHERE d.wrr_id=NEW.wrr_id AND d.status IN ('staged','committed')) THEN
    RETURN NEW;
  END IF;
  SELECT w.status INTO wrr_status FROM public.wrr_documents w WHERE w.id=NEW.wrr_id;
  IF wrr_status='receiving_in_progress' AND OLD.committed_at IS NULL AND NEW.committed_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.wrr_id=NEW.wrr_id AND d.status='staged')
     AND NEW.scanned_qty=COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id=NEW.id),0)
     AND EXISTS (SELECT 1 FROM public.wrr_items wi JOIN public.items i ON i.id=wi.item_id
       WHERE wi.id=NEW.id AND i.spq>0 AND mod(wi.expected_qty,NULLIF(i.spq,0))=0
         AND (wi.expected_carton_count IS NULL OR wi.expected_carton_count=wi.expected_qty/NULLIF(i.spq,0))
         AND COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))>=NEW.scanned_qty
         AND (NEW.scanned_qty=COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))
           OR EXISTS (SELECT 1 FROM public.receiving_discrepancies rd
             WHERE rd.wrr_item_id=NEW.id
               AND rd.expected_cartons=COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))
               AND rd.received_cartons=NEW.scanned_qty
               AND rd.missing_cartons=COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))-NEW.scanned_qty))) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'line-based receiving is locked after physical pallet receiving starts' USING ERRCODE='check_violation';
END $$;
--> statement-breakpoint
ALTER FUNCTION public.wrr_items_physical_pallet_mode_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.wrr_items_physical_pallet_mode_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER wrr_items_physical_pallet_mode_guard
  BEFORE UPDATE OF scanned_qty,committed_at ON public.wrr_items
  FOR EACH ROW EXECUTE FUNCTION public.wrr_items_physical_pallet_mode_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.wrr_documents_physical_pallet_mode_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status='confirmed' AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.wrr_id=NEW.id AND d.status='staged') THEN
    RAISE EXCEPTION 'all staged physical pallets must be placed before WRR confirmation' USING ERRCODE='check_violation';
  END IF;
  IF NEW.status='confirmed' AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.wrr_id=NEW.id AND d.status IN ('staged','committed'))
     AND EXISTS (SELECT 1 FROM public.wrr_items wi LEFT JOIN public.items i ON i.id=wi.item_id
       WHERE wi.wrr_id=NEW.id AND (wi.committed_at IS NULL OR i.spq IS NULL OR i.spq<1
         OR mod(wi.expected_qty,NULLIF(i.spq,0))<>0
         OR (wi.expected_carton_count IS NOT NULL AND wi.expected_carton_count<>wi.expected_qty/NULLIF(i.spq,0))
         OR wi.scanned_qty<>COALESCE((SELECT sum(pc.carton_count) FROM public.pallet_contents pc WHERE pc.wrr_item_id=wi.id),0)
         OR wi.scanned_qty>COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))
         OR (wi.scanned_qty<COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))
           AND NOT EXISTS (SELECT 1 FROM public.receiving_discrepancies rd
             WHERE rd.wrr_item_id=wi.id
               AND rd.expected_cartons=COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))
               AND rd.received_cartons=wi.scanned_qty
               AND rd.missing_cartons=COALESCE(wi.expected_carton_count,wi.expected_qty/NULLIF(i.spq,0))-wi.scanned_qty)))) THEN
    RAISE EXCEPTION 'physical pallet totals and shortage records must reconcile before WRR confirmation' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.wrr_documents_physical_pallet_mode_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.wrr_documents_physical_pallet_mode_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER wrr_documents_physical_pallet_mode_guard
  BEFORE UPDATE OF status ON public.wrr_documents
  FOR EACH ROW EXECUTE FUNCTION public.wrr_documents_physical_pallet_mode_guard();
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.pallet_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL,
  quantity integer NOT NULL,
  spq_snapshot integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_contents_count_positive CHECK (carton_count > 0),
  CONSTRAINT pallet_contents_quantity_positive CHECK (quantity > 0),
  CONSTRAINT pallet_contents_spq_positive CHECK (spq_snapshot > 0),
  CONSTRAINT pallet_contents_quantity_matches_spq CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT pallet_contents_pallet_line_lot_unique UNIQUE (pallet_id, wrr_item_id, lot_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallet_contents_line_lot_idx ON public.pallet_contents (wrr_item_id, lot_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallet_contents_lot_idx ON public.pallet_contents (lot_id);
--> statement-breakpoint

-- 0081's identity guard assumes every pallet is one item/lot. Mixed pallets
-- validate each linked carton against pallet_contents instead of nullable
-- legacy summary columns.
CREATE OR REPLACE FUNCTION public.inventory_units_pallet_identity_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  p record;
  unit_lot_item uuid;
  expected_id text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.pallet_ref IS NOT NULL
     AND (NEW.carton_id IS DISTINCT FROM OLD.carton_id
          OR NEW.pallet_ref IS DISTINCT FROM OLD.pallet_ref
          OR NEW.pallet_position IS DISTINCT FROM OLD.pallet_position
          OR NEW.lot_id IS DISTINCT FROM OLD.lot_id) THEN
    RAISE EXCEPTION 'pallet-linked carton identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.pallet_ref IS NULL OR NEW.pallet_position IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.pallet_ref IS NOT DISTINCT FROM NEW.pallet_ref
     AND OLD.pallet_position IS NOT DISTINCT FROM NEW.pallet_position THEN RETURN NEW; END IF;

  SELECT pl.pallet_id, pl.carton_count, pl.status, pl.lot_id, pl.item_id INTO p
    FROM public.pallets pl WHERE pl.id = NEW.pallet_ref FOR SHARE;
  IF NOT FOUND OR p.status <> 'active' THEN
    RAISE EXCEPTION 'carton must link to an active pallet' USING ERRCODE = 'check_violation';
  END IF;
  SELECT l.item_id INTO unit_lot_item FROM public.lots l WHERE l.id = NEW.lot_id;
  IF p.item_id IS NULL AND p.lot_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.pallet_contents pc WHERE pc.pallet_id=NEW.pallet_ref
        AND pc.item_id=unit_lot_item AND pc.lot_id=NEW.lot_id) THEN
      RAISE EXCEPTION 'carton item and lot must be present in mixed pallet contents' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF p.item_id IS NULL OR p.lot_id IS NULL OR NEW.lot_id IS DISTINCT FROM p.lot_id OR unit_lot_item IS DISTINCT FROM p.item_id THEN
    RAISE EXCEPTION 'carton item and lot must match pallet contents' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.pallet_position < 1 OR NEW.pallet_position > p.carton_count THEN
    RAISE EXCEPTION 'pallet position exceeds pallet carton count' USING ERRCODE = 'check_violation';
  END IF;
  expected_id := p.pallet_id || '-' || CASE WHEN NEW.pallet_position < 1000
    THEN lpad(NEW.pallet_position::text,3,'0') ELSE NEW.pallet_position::text END;
  IF NEW.carton_id IS DISTINCT FROM expected_id THEN
    RAISE EXCEPTION 'carton ID must match pallet ID and pallet position' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.inventory_units_pallet_identity_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.inventory_units_pallet_identity_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.receiving_pallet_draft_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.pallets%ROWTYPE;
  wrr_status text;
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
    SELECT 1 FROM public.receiving_pallet_draft_splits s WHERE s.parent_draft_id=OLD.id
  ) THEN
    RAISE EXCEPTION 'a staged pallet can only be cancelled by an audited split' USING ERRCODE='check_violation';
  END IF;
  IF NEW.status = 'committed' THEN
    SELECT * INTO p FROM public.pallets WHERE id=NEW.committed_pallet_uuid FOR SHARE;
    IF NOT FOUND OR p.status <> 'active' OR p.pallet_id <> OLD.pallet_id OR p.location_id IS NULL
       OR NOT EXISTS (SELECT 1 FROM public.pallet_contents pc WHERE pc.pallet_id=p.id)
       OR (SELECT COALESCE(sum(pc.carton_count),0) FROM public.pallet_contents pc WHERE pc.pallet_id=p.id) <> p.carton_count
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
      RAISE EXCEPTION 'committed draft must reference a fully placed pallet with conserved contents' USING ERRCODE='check_violation';
    END IF;
  ELSIF NEW.committed_at IS NOT NULL OR NEW.committed_pallet_uuid IS NOT NULL THEN
    RAISE EXCEPTION 'cancelled draft cannot reference a committed pallet' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.receiving_pallet_draft_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.receiving_pallet_draft_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER receiving_pallet_draft_guard BEFORE INSERT OR UPDATE ON public.receiving_pallet_drafts
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_draft_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.receiving_pallet_commit_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.committed_by IS DISTINCT FROM public.receiving_actor_id()
     OR NOT rbac_internal.has_permission('receiving','confirm','global')
     OR NOT EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d JOIN public.pallets p ON p.id=d.committed_pallet_uuid
       WHERE d.id=NEW.draft_id AND d.status='committed' AND p.status='active'
         AND NEW.result->>'palletId'=d.pallet_id
         AND (NEW.result->>'cartons')::int=p.carton_count
         AND (NEW.result->>'units')::int=(SELECT count(*) FROM public.inventory_units iu WHERE iu.pallet_ref=p.id)
         AND NEW.result->>'locationLabel'=(SELECT l.label FROM public.locations l WHERE l.id=p.location_id)) THEN
    RAISE EXCEPTION 'pallet commit record does not match the confirmed receipt' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.receiving_pallet_commit_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.receiving_pallet_commit_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER receiving_pallet_commit_guard BEFORE INSERT ON public.receiving_pallet_commits
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_commit_guard();
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.receiving_pallet_draft_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  first_child_draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  second_child_draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  split_by uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_pallet_draft_splits_children_distinct CHECK (first_child_draft_id <> second_child_draft_id),
  CONSTRAINT receiving_pallet_draft_splits_parent_unique UNIQUE (parent_draft_id),
  CONSTRAINT receiving_pallet_draft_splits_request_unique UNIQUE (request_id)
);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.receiving_pallet_draft_split_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT rbac_internal.has_permission('pallets','split','global')
     OR NEW.split_by IS DISTINCT FROM public.receiving_actor_id()
     OR NOT EXISTS (
       SELECT 1 FROM public.receiving_pallet_drafts p
       JOIN public.receiving_pallet_drafts a ON a.id=NEW.first_child_draft_id AND a.wrr_id=p.wrr_id
       JOIN public.receiving_pallet_drafts b ON b.id=NEW.second_child_draft_id AND b.wrr_id=p.wrr_id
       WHERE p.id=NEW.parent_draft_id AND p.status IN ('staged','cancelled')
         AND a.status='staged' AND b.status='staged'
         AND a.id<>b.id
         AND NOT EXISTS (SELECT 1 FROM public.receiving_pallet_commits c WHERE c.draft_id=p.id)
     ) THEN
    RAISE EXCEPTION 'a pallet split requires an authorized actor and two staged child identities' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.receiving_pallet_draft_contents p
    WHERE p.draft_id=NEW.parent_draft_id AND p.carton_count <>
      COALESCE((SELECT sum(c.carton_count) FROM public.receiving_pallet_draft_contents c
        WHERE c.draft_id IN (NEW.first_child_draft_id,NEW.second_child_draft_id)
          AND c.wrr_item_id=p.wrr_item_id AND c.lot_number=p.lot_number),0)
  ) OR EXISTS (
    SELECT 1 FROM public.receiving_pallet_draft_contents child
    WHERE child.draft_id IN (NEW.first_child_draft_id,NEW.second_child_draft_id)
      AND NOT EXISTS (SELECT 1 FROM public.receiving_pallet_draft_contents parent
        WHERE parent.draft_id=NEW.parent_draft_id AND parent.wrr_item_id=child.wrr_item_id AND parent.lot_number=child.lot_number)
  ) OR NOT EXISTS (SELECT 1 FROM public.receiving_pallet_draft_contents WHERE draft_id=NEW.first_child_draft_id)
    OR NOT EXISTS (SELECT 1 FROM public.receiving_pallet_draft_contents WHERE draft_id=NEW.second_child_draft_id) THEN
    RAISE EXCEPTION 'split child contents must conserve the original cartons' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.receiving_pallet_draft_split_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.receiving_pallet_draft_split_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.pallet_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_events_type_check CHECK (event_type IN ('received', 'label_reprinted', 'split', 'breakout', 'placed', 'released')),
  CONSTRAINT pallet_events_object CHECK (jsonb_typeof(event_data) = 'object')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallet_events_pallet_idx ON public.pallet_events (pallet_id, created_at);
--> statement-breakpoint

-- The existing 0079 trigger intentionally returned early for a NULL lot_id.
-- For a mixed pallet, the following trigger derives and validates its position
-- after that legacy trigger runs. Partially-null summary triples are forbidden.
CREATE OR REPLACE FUNCTION public.mixed_pallet_placement_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  loc_zone text;
  loc_active boolean;
BEGIN
  IF NEW.item_id IS NOT NULL OR NEW.lot_id IS NOT NULL OR NEW.lot_number IS NOT NULL THEN
    IF NEW.item_id IS NULL OR NEW.lot_id IS NULL OR NEW.lot_number IS NULL THEN
      RAISE EXCEPTION 'pallet summary item and lot fields must be all set or all null'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.location_id IS NULL THEN
    NEW.location_zone := NULL;
  ELSE
    SELECT l.zone, l.is_active INTO loc_zone, loc_active
    FROM public.locations l WHERE l.id = NEW.location_id;
    IF NOT FOUND OR NOT loc_active OR loc_zone NOT IN ('storage', 'rcv', 'hold') THEN
      RAISE EXCEPTION 'mixed pallet cannot be placed in a missing or inactive location'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.location_zone := loc_zone;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.mixed_pallet_placement_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.mixed_pallet_placement_guard() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
DROP TRIGGER IF EXISTS pallets_b_mixed_placement_guard ON public.pallets;
--> statement-breakpoint
CREATE TRIGGER pallets_b_mixed_placement_guard
  BEFORE INSERT OR UPDATE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.mixed_pallet_placement_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pallet_contents_integrity_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  line_item uuid;
  lot_item uuid;
  lot_line uuid;
  line_owner uuid;
  item_owner uuid;
  item_active boolean;
BEGIN
  SELECT wi.item_id INTO line_item FROM public.wrr_items wi WHERE wi.id = NEW.wrr_item_id;
  SELECT l.item_id, l.wrr_item_id INTO lot_item, lot_line FROM public.lots l WHERE l.id = NEW.lot_id;
  IF line_item IS DISTINCT FROM NEW.item_id OR lot_item IS DISTINCT FROM NEW.item_id OR lot_line IS DISTINCT FROM NEW.wrr_item_id THEN
    RAISE EXCEPTION 'pallet content item, lot and WRR line must identify the same enrolled item and receipt'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT wd.vendor_party_id INTO line_owner
    FROM public.wrr_items wi JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
    WHERE wi.id = NEW.wrr_item_id;
  SELECT i.default_supplier_party_id, i.is_active INTO item_owner, item_active
    FROM public.items i WHERE i.id = NEW.item_id;
  IF item_active IS DISTINCT FROM true OR item_owner IS DISTINCT FROM line_owner THEN
    RAISE EXCEPTION 'pallet content item must be active and enrolled to the WRR organization'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.pallet_contents_integrity_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.pallet_contents_integrity_guard() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER pallet_contents_integrity_guard
  BEFORE INSERT OR UPDATE ON public.pallet_contents
  FOR EACH ROW EXECUTE FUNCTION public.pallet_contents_integrity_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pallet_contents_total_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target_ids uuid[];
  target_id uuid;
  p public.pallets%ROWTYPE;
  total_cartons integer;
  content_count integer;
BEGIN
  IF TG_TABLE_NAME = 'pallets' THEN
    IF TG_OP = 'DELETE' THEN target_ids := ARRAY[OLD.id]; ELSE target_ids := ARRAY[NEW.id]; END IF;
  ELSIF TG_OP = 'INSERT' THEN
    target_ids := ARRAY[NEW.pallet_id];
  ELSIF TG_OP = 'DELETE' THEN
    target_ids := ARRAY[OLD.pallet_id];
  ELSE
    target_ids := ARRAY[OLD.pallet_id, NEW.pallet_id];
  END IF;

  FOREACH target_id IN ARRAY target_ids LOOP
    SELECT * INTO p FROM public.pallets WHERE id = target_id;
    IF NOT FOUND OR p.status <> 'active' THEN CONTINUE; END IF;
    SELECT count(*), COALESCE(sum(pc.carton_count), 0)
      INTO content_count, total_cartons FROM public.pallet_contents pc WHERE pc.pallet_id = target_id;
    IF content_count = 0 OR total_cartons <> p.carton_count THEN
      RAISE EXCEPTION 'active pallet carton count must equal the sum of its content rows'
        USING ERRCODE = 'check_violation';
    END IF;
    IF p.item_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.pallet_contents pc WHERE pc.pallet_id = target_id
        AND (pc.item_id <> p.item_id OR pc.lot_id <> p.lot_id)
    ) THEN
      RAISE EXCEPTION 'single-content pallet summary must match its content row'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.pallet_contents_total_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.pallet_contents_total_guard() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
DROP TRIGGER IF EXISTS pallet_contents_total_guard ON public.pallet_contents;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER pallet_contents_total_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.pallet_contents
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.pallet_contents_total_guard();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER pallets_contents_total_guard
  AFTER INSERT OR UPDATE ON public.pallets
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.pallet_contents_total_guard();
--> statement-breakpoint

-- Preserve the single-content meaning of existing pallets without changing
-- their Pallet IDs or carton identities. Legacy pallets with no WRR provenance
-- remain readable through the summary columns and are not assigned invented
-- provenance.
INSERT INTO public.pallet_contents
  (pallet_id, wrr_item_id, item_id, lot_id, carton_count, quantity, spq_snapshot)
SELECT p.id, COALESCE(p.wrr_item_id, l.wrr_item_id), p.item_id, p.lot_id,
       p.carton_count, p.carton_count * l.spq_snapshot, l.spq_snapshot
FROM public.pallets p
JOIN public.lots l ON l.id = p.lot_id
WHERE p.item_id IS NOT NULL
  AND p.lot_id IS NOT NULL
  AND COALESCE(p.wrr_item_id, l.wrr_item_id) IS NOT NULL
  AND COALESCE(p.wrr_item_id, l.wrr_item_id) = l.wrr_item_id
  AND EXISTS (
    SELECT 1 FROM public.wrr_items wi
    JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
    JOIN public.items i ON i.id = p.item_id
    WHERE wi.id = COALESCE(p.wrr_item_id, l.wrr_item_id)
      AND wi.item_id = p.item_id AND i.is_active
      AND i.default_supplier_party_id = wd.vendor_party_id
  )
ON CONFLICT (pallet_id, wrr_item_id, lot_id) DO NOTHING;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pallet_contents_staged_draft_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR NOT EXISTS (
    SELECT 1 FROM public.pallets p JOIN public.receiving_pallet_drafts d ON d.pallet_id=p.pallet_id
    WHERE p.id=NEW.pallet_id AND p.status='active' AND d.status='staged'
  ) THEN
    RAISE EXCEPTION 'pallet contents may only be appended while its receiving draft is staged' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.pallet_contents_staged_draft_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.pallet_contents_staged_draft_guard() FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
CREATE TRIGGER pallet_contents_staged_draft_guard BEFORE INSERT OR UPDATE OR DELETE ON public.pallet_contents
  FOR EACH ROW EXECUTE FUNCTION public.pallet_contents_staged_draft_guard();
--> statement-breakpoint

ALTER TABLE public.receiving_pallet_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_draft_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_draft_contents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_contents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_commits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_commits FORCE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_draft_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_draft_splits FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY receiving_pallet_drafts_read ON public.receiving_pallet_drafts FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving', 'view', 'global') OR rbac_internal.has_permission('receiving', 'scan', 'global') OR rbac_internal.has_permission('receiving', 'confirm', 'global'));
CREATE POLICY receiving_pallet_drafts_insert ON public.receiving_pallet_drafts FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('receiving', 'confirm', 'global') AND created_by = public.receiving_actor_id() AND status = 'staged');
CREATE POLICY receiving_pallet_drafts_update ON public.receiving_pallet_drafts FOR UPDATE TO authenticated
  USING (status = 'staged' AND rbac_internal.has_permission('receiving', 'confirm', 'global'))
  WITH CHECK (rbac_internal.has_permission('receiving', 'confirm', 'global'));
--> statement-breakpoint
CREATE POLICY receiving_pallet_draft_contents_read ON public.receiving_pallet_draft_contents FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.id = draft_id));
CREATE POLICY receiving_pallet_draft_contents_insert ON public.receiving_pallet_draft_contents FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('receiving', 'confirm', 'global') AND EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.id = draft_id AND d.status = 'staged'));
CREATE POLICY receiving_pallet_draft_contents_update ON public.receiving_pallet_draft_contents FOR UPDATE TO authenticated
  USING (rbac_internal.has_permission('receiving', 'confirm', 'global') AND EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.id = draft_id AND d.status = 'staged'))
  WITH CHECK (rbac_internal.has_permission('receiving', 'confirm', 'global'));
CREATE POLICY receiving_pallet_draft_contents_delete ON public.receiving_pallet_draft_contents FOR DELETE TO authenticated
  USING (rbac_internal.has_permission('receiving', 'confirm', 'global') AND EXISTS (SELECT 1 FROM public.receiving_pallet_drafts d WHERE d.id = draft_id AND d.status = 'staged'));
--> statement-breakpoint
CREATE POLICY pallet_contents_read ON public.pallet_contents FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving', 'view', 'global') OR rbac_internal.has_permission('receiving', 'confirm', 'global') OR rbac_internal.has_permission('inventory', 'read', 'global') OR rbac_internal.has_permission('pallets', 'split', 'global'));
CREATE POLICY pallet_contents_insert ON public.pallet_contents FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('receiving', 'confirm', 'global') OR rbac_internal.has_permission('pallets', 'split', 'global'));
-- Pallet contents are immutable after insert. Splits create new identities and
-- append records; a caller may not rewrite committed stock composition.
--> statement-breakpoint
CREATE POLICY receiving_pallet_commits_read ON public.receiving_pallet_commits FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving', 'view', 'global') OR rbac_internal.has_permission('receiving', 'confirm', 'global'));
CREATE POLICY receiving_pallet_commits_insert ON public.receiving_pallet_commits FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('receiving', 'confirm', 'global') AND committed_by = public.receiving_actor_id());
CREATE POLICY receiving_pallet_draft_splits_read ON public.receiving_pallet_draft_splits FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving','view','global') OR rbac_internal.has_permission('receiving','confirm','global') OR rbac_internal.has_permission('pallets','split','global'));
CREATE POLICY receiving_pallet_draft_splits_insert ON public.receiving_pallet_draft_splits FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('pallets','split','global') AND split_by=public.receiving_actor_id());
CREATE TRIGGER receiving_pallet_draft_split_guard BEFORE INSERT ON public.receiving_pallet_draft_splits
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_draft_split_guard();
--> statement-breakpoint
CREATE POLICY pallet_events_read ON public.pallet_events FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving', 'view', 'global') OR rbac_internal.has_permission('inventory', 'read', 'global') OR rbac_internal.has_permission('pallets', 'split', 'global'));
CREATE POLICY pallet_events_insert ON public.pallet_events FOR INSERT TO authenticated
  WITH CHECK ((rbac_internal.has_permission('receiving', 'confirm', 'global') OR rbac_internal.has_permission('pallets', 'split', 'global')) AND actor_user_id = public.receiving_actor_id());
--> statement-breakpoint

REVOKE ALL ON public.receiving_pallet_drafts, public.receiving_pallet_draft_contents, public.pallet_contents, public.receiving_pallet_commits, public.receiving_pallet_draft_splits, public.pallet_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.receiving_pallet_drafts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.receiving_pallet_draft_contents TO authenticated;
GRANT SELECT, INSERT ON public.pallet_contents TO authenticated;
GRANT SELECT, INSERT ON public.receiving_pallet_commits TO authenticated;
GRANT SELECT, INSERT ON public.receiving_pallet_draft_splits TO authenticated;
GRANT SELECT, INSERT ON public.pallet_events TO authenticated;
--> statement-breakpoint

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.mixed_pallet_placement_guard()', 'public.pallet_contents_integrity_guard()', 'public.pallet_contents_total_guard()'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', fn);
  END LOOP;
END $$;
