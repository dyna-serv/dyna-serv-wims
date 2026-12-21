-- Candidate only. Do not move to supabase/migrations or apply to production
-- until the canonical migration replay and source-map reconciliation pass.
BEGIN;

DO $$ BEGIN
  CREATE TYPE public.withdrawal_pack_policy AS ENUM ('required', 'advisory', 'loose_allowed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.item_withdrawal_pack_policies (
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  flow_type public.flow_type NOT NULL,
  policy public.withdrawal_pack_policy NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT item_withdrawal_pack_policies_pkey PRIMARY KEY (item_id, flow_type)
);

ALTER TABLE public.pick_list_items
  ADD COLUMN IF NOT EXISTS loose_unit_quantity integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pack_policy_snapshot public.withdrawal_pack_policy;

UPDATE public.pick_list_items pli
   SET pack_policy_snapshot = CASE pl.flow_type
     WHEN 'supplies'::public.flow_type THEN 'loose_allowed'::public.withdrawal_pack_policy
     ELSE 'required'::public.withdrawal_pack_policy
   END
  FROM public.pick_lists pl
 WHERE pl.id = pli.pick_list_id AND pli.pack_policy_snapshot IS NULL;

ALTER TABLE public.pick_list_items
  ALTER COLUMN pack_policy_snapshot SET NOT NULL,
  ADD CONSTRAINT pick_list_items_pack_quantity_conservation CHECK (
    loose_unit_quantity >= 0 AND loose_unit_quantity < spq
    AND qty = number_of_boxes * spq + loose_unit_quantity
  );

ALTER TABLE public.item_withdrawal_pack_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_withdrawal_pack_policies FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS item_withdrawal_pack_policies_read ON public.item_withdrawal_pack_policies;
CREATE POLICY item_withdrawal_pack_policies_read
  ON public.item_withdrawal_pack_policies FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('items', 'read', 'global'));

DROP POLICY IF EXISTS item_withdrawal_pack_policies_insert ON public.item_withdrawal_pack_policies;
CREATE POLICY item_withdrawal_pack_policies_insert
  ON public.item_withdrawal_pack_policies FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('items', 'manage', 'global'));

DROP POLICY IF EXISTS item_withdrawal_pack_policies_update ON public.item_withdrawal_pack_policies;
CREATE POLICY item_withdrawal_pack_policies_update
  ON public.item_withdrawal_pack_policies FOR UPDATE TO authenticated
  USING (rbac_internal.has_permission('items', 'manage', 'global'))
  WITH CHECK (rbac_internal.has_permission('items', 'manage', 'global'));

DROP POLICY IF EXISTS item_withdrawal_pack_policies_delete ON public.item_withdrawal_pack_policies;
CREATE POLICY item_withdrawal_pack_policies_delete
  ON public.item_withdrawal_pack_policies FOR DELETE TO authenticated
  USING (rbac_internal.has_permission('items', 'manage', 'global'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.item_withdrawal_pack_policies TO authenticated;
COMMIT;
