-- Item catalog ownership is stored independently from the legacy supplier
-- reference on items. Existing organization links are preserved.
CREATE TABLE IF NOT EXISTS public.item_organization_links (
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  party_id uuid NOT NULL REFERENCES public.parties(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT item_organization_links_pkey PRIMARY KEY (item_id, party_id),
  CONSTRAINT item_organization_links_item_unique UNIQUE (item_id)
);

ALTER TABLE public.item_organization_links ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.item_organization_links TO authenticated;

DROP POLICY IF EXISTS item_organization_links_read ON public.item_organization_links;
CREATE POLICY item_organization_links_read ON public.item_organization_links
  FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('items', 'read', 'global'::public.scope_kind));

DROP POLICY IF EXISTS item_organization_links_manage ON public.item_organization_links;
CREATE POLICY item_organization_links_manage ON public.item_organization_links
  FOR ALL TO authenticated
  USING (rbac_internal.has_permission('items', 'manage', 'global'::public.scope_kind))
  WITH CHECK (rbac_internal.has_permission('items', 'manage', 'global'::public.scope_kind));

-- Keep the database guard aligned with the canonical association table so a
-- valid organization assignment is accepted through the receiving workflow.
CREATE OR REPLACE FUNCTION public.receiving_pallet_draft_content_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE draft_row record; line_row record; expected_cartons integer; committed_cartons integer; staged_cartons integer;
BEGIN
  SELECT d.wrr_id, d.status, wd.vendor_party_id INTO draft_row
    FROM public.receiving_pallet_drafts d JOIN public.wrr_documents wd ON wd.id=d.wrr_id WHERE d.id=NEW.draft_id;
  IF NOT FOUND OR draft_row.status <> 'staged' THEN RAISE EXCEPTION 'pallet content requires an open staged pallet draft' USING ERRCODE='check_violation'; END IF;
  SELECT wi.id,wi.wrr_id,wi.item_id,wi.lot_number,wi.expected_qty,wi.expected_carton_count,wi.scanned_qty,wi.committed_at,
         i.spq,i.is_active,iol.party_id AS organization_party_id INTO line_row
    FROM public.wrr_items wi JOIN public.items i ON i.id=wi.item_id
    LEFT JOIN public.item_organization_links iol ON iol.item_id=i.id
    WHERE wi.id=NEW.wrr_item_id FOR UPDATE OF wi;
  IF NOT FOUND OR line_row.wrr_id<>draft_row.wrr_id OR line_row.item_id<>NEW.item_id OR line_row.committed_at IS NOT NULL
     OR line_row.scanned_qty>0 OR EXISTS(SELECT 1 FROM public.receiving_pallet_scans s WHERE s.wrr_item_id=line_row.id)
     OR NOT line_row.is_active OR line_row.organization_party_id IS DISTINCT FROM draft_row.vendor_party_id THEN
    RAISE EXCEPTION 'pallet content must use an active item enrolled to the WRR organization' USING ERRCODE='check_violation';
  END IF;
  IF line_row.lot_number IS NOT NULL AND btrim(line_row.lot_number)<>'' AND line_row.lot_number<>NEW.lot_number THEN
    RAISE EXCEPTION 'pallet content lot must match the CIPL pre-alert lot' USING ERRCODE='check_violation';
  END IF;
  IF line_row.spq IS NULL OR line_row.spq<1 OR NEW.spq_snapshot<>line_row.spq OR NEW.quantity<>NEW.carton_count*line_row.spq OR mod(line_row.expected_qty,line_row.spq)<>0 THEN
    RAISE EXCEPTION 'pallet content quantity must be a whole carton total at enrolled SPQ' USING ERRCODE='check_violation';
  END IF;
  IF line_row.expected_carton_count IS NOT NULL AND line_row.expected_carton_count<>line_row.expected_qty/line_row.spq THEN
    RAISE EXCEPTION 'WRR expected carton total does not match enrolled SPQ' USING ERRCODE='check_violation';
  END IF;
  expected_cartons:=COALESCE(line_row.expected_carton_count,line_row.expected_qty/line_row.spq);
  SELECT COALESCE(sum(pc.carton_count),0)::int INTO committed_cartons FROM public.pallet_contents pc WHERE pc.wrr_item_id=NEW.wrr_item_id;
  SELECT COALESCE(sum(dpc.carton_count),0)::int INTO staged_cartons FROM public.receiving_pallet_draft_contents dpc
    JOIN public.receiving_pallet_drafts d ON d.id=dpc.draft_id WHERE dpc.wrr_item_id=NEW.wrr_item_id AND d.status='staged' AND dpc.id IS DISTINCT FROM NEW.id;
  committed_cartons:=GREATEST(committed_cartons,line_row.scanned_qty);
  IF committed_cartons+staged_cartons+NEW.carton_count>expected_cartons THEN RAISE EXCEPTION 'pallet content exceeds remaining WRR cartons' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END; $$;
ALTER FUNCTION public.receiving_pallet_draft_content_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.receiving_pallet_draft_content_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pallet_contents_integrity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE line_item uuid; lot_item uuid; lot_line uuid; line_owner uuid; item_owner uuid; item_active boolean;
BEGIN
  SELECT wi.item_id INTO line_item FROM public.wrr_items wi WHERE wi.id=NEW.wrr_item_id;
  SELECT l.item_id,l.wrr_item_id INTO lot_item,lot_line FROM public.lots l WHERE l.id=NEW.lot_id;
  IF line_item IS DISTINCT FROM NEW.item_id OR lot_item IS DISTINCT FROM NEW.item_id OR lot_line IS DISTINCT FROM NEW.wrr_item_id THEN
    RAISE EXCEPTION 'pallet content item, lot and WRR line must identify the same enrolled item and receipt' USING ERRCODE='check_violation';
  END IF;
  SELECT wd.vendor_party_id INTO line_owner FROM public.wrr_items wi JOIN public.wrr_documents wd ON wd.id=wi.wrr_id WHERE wi.id=NEW.wrr_item_id;
  SELECT iol.party_id,i.is_active INTO item_owner,item_active FROM public.items i
    LEFT JOIN public.item_organization_links iol ON iol.item_id=i.id WHERE i.id=NEW.item_id;
  IF item_active IS DISTINCT FROM true OR item_owner IS DISTINCT FROM line_owner THEN
    RAISE EXCEPTION 'pallet content item must be active and enrolled to the WRR organization' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END; $$;
ALTER FUNCTION public.pallet_contents_integrity_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_integrity_guard() FROM PUBLIC, anon, authenticated;
