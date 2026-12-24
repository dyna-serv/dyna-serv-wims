-- Minimal disposable Postgres fixture for migrations 0100–0104. Never run on
-- production: this intentionally creates substitute base tables and roles.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA rbac_internal;
CREATE TYPE public.scope_kind AS ENUM ('global');
CREATE TYPE public.location_type AS ENUM ('storage','inspection','receiving_bay','picking','dispatch');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
CREATE FUNCTION rbac_internal.has_permission(text,text,public.scope_kind) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
GRANT USAGE ON SCHEMA public,auth,rbac_internal TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION rbac_internal.has_permission(text,text,public.scope_kind) TO authenticated;

CREATE TABLE public.locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone varchar(50) NOT NULL,
  rack varchar(50), level varchar(50), position varchar(50),
  label varchar(100) UNIQUE,
  location_type public.location_type NOT NULL DEFAULT 'storage',
  max_cbm_capacity numeric(10,4),
  length_cm numeric, width_cm numeric, height_cm numeric,
  is_active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX locations_label_lower_unique ON public.locations(lower(label));
CREATE TABLE public.lot_location_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.locations(id),
  qty_remaining integer NOT NULL DEFAULT 0,
  qty_committed integer NOT NULL DEFAULT 0
);
CREATE TABLE public.inventory_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.locations(id),
  status text NOT NULL DEFAULT 'available'
);
CREATE TABLE public.pallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid REFERENCES public.locations(id),
  status text NOT NULL DEFAULT 'active'
);
CREATE TABLE public.wrr_item_putaway_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES public.locations(id)
);
CREATE TABLE public.receiving_pallet_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid REFERENCES public.locations(id),
  status text NOT NULL DEFAULT 'staged'
);
CREATE TABLE public.pick_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'allocated'
);
CREATE TABLE public.pick_list_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id),
  location_id uuid NOT NULL REFERENCES public.locations(id)
);
CREATE TABLE public.transfer_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_location_id uuid NOT NULL REFERENCES public.locations(id),
  to_location_id uuid NOT NULL REFERENCES public.locations(id),
  status text NOT NULL DEFAULT 'staged'
);
CREATE TABLE public.wrr_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'staged_pending_arrival'
);
CREATE TABLE public.wrr_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wrr_id uuid NOT NULL REFERENCES public.wrr_documents(id),
  putaway_location_id uuid REFERENCES public.locations(id)
);
CREATE TABLE public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL, actor_role varchar(50) NOT NULL,
  action varchar(100) NOT NULL,entity_type varchar(100) NOT NULL,
  entity_id uuid NOT NULL,before_data jsonb,after_data jsonb,
  correlation_id varchar(64) NOT NULL
);
GRANT SELECT,INSERT,UPDATE ON public.locations TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.transfer_requests TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.wrr_documents,public.wrr_items TO authenticated;

INSERT INTO public.locations(id,zone,rack,level,position,label,location_type,max_cbm_capacity)
VALUES
  ('00000000-0000-0000-0000-000000000001','storage','A','1','03','A03-1','storage',10),
  ('00000000-0000-0000-0000-000000000002','storage','A','2','03','A03-2','storage',10),
  ('00000000-0000-0000-0000-000000000003','storage','A','1','04','A04-1','storage',10),
  ('00000000-0000-0000-0000-000000000004','storage','A','2','04','A04-2','storage',10),
  ('00000000-0000-0000-0000-000000000005','storage','B','1','03','B03-1','storage',10),
  ('00000000-0000-0000-0000-000000000006','storage','B','2','03','B03-2','storage',10),
  ('00000000-0000-0000-0000-000000000007','J','J','1','01','J1-01','storage',10),
  ('00000000-0000-0000-0000-000000000008','storage','C','1','03','C03-1','storage',10),
  ('00000000-0000-0000-0000-000000000009','storage','C','2','03','C03-2','storage',10);
INSERT INTO public.lot_location_balances(location_id,qty_remaining)
VALUES
  ('00000000-0000-0000-0000-000000000005',10),
  ('00000000-0000-0000-0000-000000000007',5);
CREATE TABLE public.fixture_location_snapshot AS SELECT id,label,zone,max_cbm_capacity FROM public.locations;
CREATE TABLE public.fixture_balance_snapshot AS SELECT location_id,qty_remaining,qty_committed FROM public.lot_location_balances;
