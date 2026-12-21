-- Persist unexpected goods observed during pallet-only receiving. These rows
-- are exception evidence only: they do not create lots, balances, or stock.
BEGIN;

CREATE TABLE IF NOT EXISTS public.receiving_unexpected_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wrr_id uuid NOT NULL REFERENCES public.wrr_documents(id) ON DELETE RESTRICT,
  pallet_draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  pallet_id text NOT NULL,
  item_code text NOT NULL CHECK (btrim(item_code) <> ''),
  lot_number text NOT NULL CHECK (btrim(lot_number) <> ''),
  carton_count integer NOT NULL CHECK (carton_count > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  manufacture_date date,
  expiry_date date,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','awaiting_receipt','returned','received')),
  resolution_type text CHECK (resolution_type IN ('wrr_amended','wrr_amended_inspection','returned_to_vendor')),
  amended_wrr_item_id uuid REFERENCES public.wrr_items(id) ON DELETE RESTRICT,
  resolution_notes text,
  recorded_by uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  resolved_by uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  resolved_at timestamptz,
  received_by uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  received_at timestamptz,
  CONSTRAINT receiving_unexpected_exceptions_quantity_conservation_check CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT receiving_unexpected_exceptions_resolution_check CHECK (
    (status = 'open' AND resolution_type IS NULL AND amended_wrr_item_id IS NULL AND resolved_by IS NULL AND resolved_at IS NULL AND received_by IS NULL AND received_at IS NULL)
    OR (status = 'awaiting_receipt' AND resolution_type IN ('wrr_amended','wrr_amended_inspection') AND amended_wrr_item_id IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND received_by IS NULL AND received_at IS NULL)
    OR (status = 'returned' AND resolution_type = 'returned_to_vendor' AND amended_wrr_item_id IS NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND received_by IS NULL AND received_at IS NULL)
    OR (status = 'received' AND resolution_type IN ('wrr_amended','wrr_amended_inspection') AND amended_wrr_item_id IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND received_by IS NOT NULL AND received_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS receiving_unexpected_exceptions_wrr_idx
  ON public.receiving_unexpected_exceptions (wrr_id, recorded_at);
CREATE INDEX IF NOT EXISTS receiving_unexpected_exceptions_draft_idx
  ON public.receiving_unexpected_exceptions (pallet_draft_id);
CREATE UNIQUE INDEX IF NOT EXISTS receiving_unexpected_exceptions_open_identity_unique
  ON public.receiving_unexpected_exceptions (pallet_draft_id, lower(btrim(item_code)), btrim(lot_number))
  WHERE status IN ('open','awaiting_receipt');

ALTER TABLE public.receiving_unexpected_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_unexpected_exceptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS receiving_unexpected_exceptions_select ON public.receiving_unexpected_exceptions;
CREATE POLICY receiving_unexpected_exceptions_select
  ON public.receiving_unexpected_exceptions FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving','view','global')
    OR rbac_internal.has_permission('receiving','confirm','global')
    OR rbac_internal.has_permission('receiving','discrepancy_resolve','global'));
DROP POLICY IF EXISTS receiving_unexpected_exceptions_insert ON public.receiving_unexpected_exceptions;
CREATE POLICY receiving_unexpected_exceptions_insert
  ON public.receiving_unexpected_exceptions FOR INSERT TO authenticated
  WITH CHECK (recorded_by = auth.uid()
    AND rbac_internal.has_permission('receiving','confirm','global'));
DROP POLICY IF EXISTS receiving_unexpected_exceptions_update ON public.receiving_unexpected_exceptions;
CREATE POLICY receiving_unexpected_exceptions_update
  ON public.receiving_unexpected_exceptions FOR UPDATE TO authenticated
  USING (rbac_internal.has_permission('receiving','discrepancy_resolve','global')
    OR rbac_internal.has_permission('receiving','confirm','global'))
  WITH CHECK ((rbac_internal.has_permission('receiving','discrepancy_resolve','global')
      AND status IN ('awaiting_receipt','returned') AND resolved_by = auth.uid())
    OR (rbac_internal.has_permission('receiving','confirm','global') AND status = 'received' AND received_by = auth.uid()));
GRANT SELECT, INSERT, UPDATE ON public.receiving_unexpected_exceptions TO authenticated;

-- A supervisor may add a narrowly scoped WRR line while receiving is active
-- only when that line exactly represents a recorded unexpected exception.
DROP POLICY IF EXISTS wrr_items_unexpected_exception_insert ON public.wrr_items;
CREATE POLICY wrr_items_unexpected_exception_insert ON public.wrr_items FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('receiving','discrepancy_resolve','global')
    AND EXISTS (
      SELECT 1 FROM public.wrr_documents wd
      JOIN public.receiving_unexpected_exceptions ex ON ex.wrr_id=wd.id
      JOIN public.items item ON item.id=wrr_items.item_id
      WHERE wd.id=wrr_items.wrr_id AND wd.status='receiving_in_progress'
        AND ex.status='open'
        AND lower(btrim(item.code))=lower(btrim(ex.item_code))
        AND lower(btrim(COALESCE(wrr_items.item_code,item.code)))=lower(btrim(ex.item_code))
        AND btrim(wrr_items.lot_number)=btrim(ex.lot_number)
        AND wrr_items.expected_carton_count=ex.carton_count
        AND wrr_items.expected_qty=ex.quantity
        AND item.spq=ex.spq_snapshot
        AND item.is_active AND item.default_supplier_party_id=wd.vendor_party_id
        AND (NOT item.is_perishable OR wrr_items.expiry_date IS NOT NULL)
        AND wrr_items.expiry_date IS NOT DISTINCT FROM ex.expiry_date
        AND wrr_items.manufacture_date IS NOT DISTINCT FROM ex.manufacture_date));
GRANT INSERT ON public.wrr_items TO authenticated;
DROP POLICY IF EXISTS wrr_items_unexpected_exception_select ON public.wrr_items;
CREATE POLICY wrr_items_unexpected_exception_select ON public.wrr_items FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('receiving','discrepancy_resolve','global')
    AND EXISTS (
      SELECT 1 FROM public.receiving_unexpected_exceptions ex
      WHERE ex.wrr_id=wrr_items.wrr_id
        AND ex.status IN ('open','awaiting_receipt')
        AND lower(btrim(ex.item_code))=lower(btrim(COALESCE(wrr_items.item_code,'')))
        AND btrim(ex.lot_number)=btrim(COALESCE(wrr_items.lot_number,''))));

CREATE OR REPLACE FUNCTION public.receiving_unexpected_exception_identity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  draft_row record;
  item_row record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.wrr_id, NEW.pallet_draft_id, NEW.pallet_id, NEW.item_code,
           NEW.lot_number, NEW.carton_count, NEW.spq_snapshot, NEW.quantity, NEW.reason,
           NEW.manufacture_date, NEW.expiry_date, NEW.recorded_by, NEW.recorded_at)
       IS DISTINCT FROM
       ROW(OLD.wrr_id, OLD.pallet_draft_id, OLD.pallet_id, OLD.item_code,
           OLD.lot_number, OLD.carton_count, OLD.spq_snapshot, OLD.quantity, OLD.reason,
           OLD.manufacture_date, OLD.expiry_date, OLD.recorded_by, OLD.recorded_at) THEN
      RAISE EXCEPTION 'unexpected receiving exception identity is immutable' USING ERRCODE='check_violation';
    END IF;
    IF OLD.status IN ('returned','received') THEN
      RAISE EXCEPTION 'resolved unexpected receiving exception is immutable' USING ERRCODE='check_violation';
    END IF;
    IF NEW.status IN ('awaiting_receipt','returned') AND
       (NOT rbac_internal.has_permission('receiving','discrepancy_resolve','global') OR NEW.resolved_by IS DISTINCT FROM auth.uid()) THEN
      RAISE EXCEPTION 'receiving.discrepancy_resolve and the current actor are required' USING ERRCODE='insufficient_privilege';
    END IF;
    IF NEW.status = 'received' AND
       (NOT rbac_internal.has_permission('receiving','confirm','global') OR NEW.received_by IS DISTINCT FROM auth.uid()) THEN
      RAISE EXCEPTION 'receiving.confirm and the current actor are required to commit this exception' USING ERRCODE='insufficient_privilege';
    END IF;
    IF NEW.status = 'received' AND NOT EXISTS (
      SELECT 1
      FROM public.receiving_pallet_drafts d
      JOIN public.receiving_pallet_commits rpc ON rpc.draft_id = d.id
      JOIN public.receiving_pallet_draft_contents c ON c.draft_id = d.id
      JOIN public.items i ON i.id = c.item_id
      WHERE d.id = NEW.pallet_draft_id AND d.status = 'committed'
        AND d.committed_pallet_uuid IS NOT NULL AND d.pallet_id = NEW.pallet_id
        AND c.wrr_item_id = NEW.amended_wrr_item_id
        AND lower(btrim(i.code)) = lower(btrim(NEW.item_code))
        AND btrim(c.lot_number) = btrim(NEW.lot_number)
        AND c.carton_count = NEW.carton_count AND c.quantity = NEW.quantity
        AND c.spq_snapshot = NEW.spq_snapshot
    ) THEN
      RAISE EXCEPTION 'unexpected item/lot must match committed pallet contents before resolution' USING ERRCODE='check_violation';
    END IF;
    IF NOT (
      (OLD.status = 'open' AND NEW.status IN ('awaiting_receipt','returned'))
      OR (OLD.status = 'awaiting_receipt' AND NEW.status = 'received')
    ) THEN
      RAISE EXCEPTION 'invalid unexpected receiving exception state transition' USING ERRCODE='check_violation';
    END IF;
    IF OLD.status = 'awaiting_receipt' AND
       ROW(NEW.resolution_type, NEW.amended_wrr_item_id, NEW.resolution_notes, NEW.resolved_by, NEW.resolved_at)
       IS DISTINCT FROM
       ROW(OLD.resolution_type, OLD.amended_wrr_item_id, OLD.resolution_notes, OLD.resolved_by, OLD.resolved_at) THEN
      RAISE EXCEPTION 'unexpected receiving exception resolution is immutable' USING ERRCODE='check_violation';
    END IF;
    IF OLD.status = 'open' AND NEW.status = 'awaiting_receipt' THEN
      SELECT i.code, wi.lot_number, wi.expected_qty, wi.expected_carton_count,
        wi.expiry_date, wi.manufacture_date, wi.disposition, i.spq INTO item_row
      FROM public.wrr_items wi JOIN public.items i ON i.id = wi.item_id
      WHERE wi.id = NEW.amended_wrr_item_id AND wi.wrr_id = NEW.wrr_id;
      IF NOT FOUND OR lower(btrim(item_row.code)) <> lower(btrim(NEW.item_code))
         OR btrim(COALESCE(item_row.lot_number,'')) <> btrim(NEW.lot_number)
         OR item_row.expected_qty <> NEW.quantity
         OR item_row.expected_carton_count <> NEW.carton_count
         OR item_row.spq <> NEW.spq_snapshot
         OR item_row.expiry_date IS DISTINCT FROM NEW.expiry_date
         OR item_row.manufacture_date IS DISTINCT FROM NEW.manufacture_date
         OR (NEW.resolution_type='wrr_amended' AND item_row.disposition <> 'store')
         OR (NEW.resolution_type='wrr_amended_inspection' AND item_row.disposition <> 'inspect') THEN
        RAISE EXCEPTION 'WRR must contain the exact amended item and lot before exception release' USING ERRCODE='check_violation';
      END IF;
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    IF NOT rbac_internal.has_permission('receiving','confirm','global')
       OR NEW.recorded_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'receiving.confirm and the current actor are required' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT d.wrr_id, d.pallet_id, d.status INTO draft_row
    FROM public.receiving_pallet_drafts d WHERE d.id = NEW.pallet_draft_id;
    IF NOT FOUND OR draft_row.wrr_id IS DISTINCT FROM NEW.wrr_id
       OR draft_row.pallet_id IS DISTINCT FROM NEW.pallet_id OR draft_row.status <> 'staged' THEN
      RAISE EXCEPTION 'exception must reference a staged pallet draft on the same WRR' USING ERRCODE='check_violation';
    END IF;
  ELSE
    RAISE EXCEPTION 'unsupported operation' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.receiving_unexpected_exception_identity_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.receiving_unexpected_exception_identity_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS receiving_unexpected_exception_identity_guard ON public.receiving_unexpected_exceptions;
CREATE TRIGGER receiving_unexpected_exception_identity_guard
  BEFORE UPDATE ON public.receiving_unexpected_exceptions
  FOR EACH ROW EXECUTE FUNCTION public.receiving_unexpected_exception_identity_guard();

DROP TRIGGER IF EXISTS receiving_unexpected_exception_draft_guard ON public.receiving_unexpected_exceptions;
CREATE TRIGGER receiving_unexpected_exception_draft_guard
  BEFORE INSERT ON public.receiving_unexpected_exceptions
  FOR EACH ROW EXECUTE FUNCTION public.receiving_unexpected_exception_identity_guard();

COMMENT ON TABLE public.receiving_unexpected_exceptions IS
  'Pallet-only receiving exception evidence. Never inventory; supervisor must confirm an exact WRR amendment before the matching pallet is received.';
COMMIT;
