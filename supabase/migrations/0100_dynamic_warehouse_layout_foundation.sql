-- Spec 28: additive, single-warehouse layout foundation. Existing locations,
-- stock and history are neither deleted nor reassigned. Deploy only after a
-- production-copy rehearsal and explicit production migration approval.
BEGIN;

CREATE TABLE IF NOT EXISTS public.warehouse_layout (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  near_capacity_percent numeric(5,2) NOT NULL DEFAULT 75 CHECK (near_capacity_percent > 0 AND near_capacity_percent < 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.warehouse_layout (singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.warehouse_racks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(50) NOT NULL,
  name varchar(100) NOT NULL,
  description text,
  level_count integer NOT NULL CHECK (level_count > 0),
  position_count integer NOT NULL CHECK (position_count > 0),
  map_x numeric NOT NULL,
  map_y numeric NOT NULL,
  map_width numeric NOT NULL CHECK (map_width > 0),
  map_height numeric NOT NULL CHECK (map_height > 0),
  rotation_degrees integer NOT NULL DEFAULT 0 CHECK (rotation_degrees IN (0,90,180,270)),
  vertical_positions boolean NOT NULL DEFAULT true,
  default_length_cm numeric CHECK (default_length_cm > 0),
  default_width_cm numeric CHECK (default_width_cm > 0),
  default_height_cm numeric CHECK (default_height_cm > 0),
  default_max_cbm numeric(10,4) CHECK (default_max_cbm > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS warehouse_racks_code_lower_unique ON public.warehouse_racks (lower(code));

CREATE TABLE IF NOT EXISTS public.warehouse_map_cells (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rack_id uuid NOT NULL REFERENCES public.warehouse_racks(id) ON DELETE RESTRICT,
  level_number integer NOT NULL CHECK (level_number > 0),
  position_number integer NOT NULL CHECK (position_number > 0),
  location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  length_cm numeric CHECK (length_cm > 0),
  width_cm numeric CHECK (width_cm > 0),
  height_cm numeric CHECK (height_cm > 0),
  max_cbm_override numeric(10,4) CHECK (max_cbm_override > 0),
  is_disabled boolean NOT NULL DEFAULT false,
  UNIQUE (rack_id, level_number, position_number)
);
CREATE INDEX IF NOT EXISTS warehouse_map_cells_location_idx ON public.warehouse_map_cells(location_id);

CREATE TABLE IF NOT EXISTS public.warehouse_location_merge_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  component_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  merged_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  cell_id uuid NOT NULL REFERENCES public.warehouse_map_cells(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK (component_location_id <> merged_location_id)
);
CREATE INDEX IF NOT EXISTS warehouse_location_merge_target_idx ON public.warehouse_location_merge_members(merged_location_id);
CREATE UNIQUE INDEX IF NOT EXISTS warehouse_merge_active_component_idx ON public.warehouse_location_merge_members(component_location_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS warehouse_merge_active_cell_idx ON public.warehouse_location_merge_members(cell_id) WHERE ended_at IS NULL;

-- First edit snapshots each legacy limit and dimensions for a reversible
-- Restore Defaults action. The effective limit remains on locations so every
-- existing receiving, putaway, dashboard and report query reads one value.
CREATE TABLE IF NOT EXISTS public.warehouse_location_capacity_settings (
  location_id uuid PRIMARY KEY REFERENCES public.locations(id) ON DELETE RESTRICT,
  baseline_max_cbm numeric(10,4) NOT NULL CHECK (baseline_max_cbm > 0),
  baseline_length_cm numeric,
  baseline_width_cm numeric,
  baseline_height_cm numeric,
  configured_length_cm numeric CHECK (configured_length_cm > 0),
  configured_width_cm numeric CHECK (configured_width_cm > 0),
  configured_height_cm numeric CHECK (configured_height_cm > 0),
  manual_max_cbm numeric(10,4) CHECK (manual_max_cbm > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (configured_length_cm IS NULL AND configured_width_cm IS NULL AND configured_height_cm IS NULL)
    OR
    (configured_length_cm IS NOT NULL AND configured_width_cm IS NOT NULL AND configured_height_cm IS NOT NULL)
  )
);

-- The current PDF geometry is the initial saved configuration. Its 472 cells
-- are not confused with the 807 location rows; only exact label matches link.
INSERT INTO public.warehouse_racks(code,name,level_count,position_count,map_x,map_y,map_width,map_height,vertical_positions)
VALUES
  ('A','Rack A',4,30,84,150,168,600,true),
  ('F','Rack F',4,14,332,150,180,270,true),
  ('G','Rack G',4,14,580,150,180,270,true),
  ('H','Rack H',2,12,828,150,128,270,true),
  ('I','Rack I',2,12,1024,150,128,270,true),
  ('B','Rack B',4,12,332,510,180,270,true),
  ('C','Rack C',4,12,580,510,180,270,true),
  ('D','Rack D',4,12,828,510,180,270,true),
  ('E','Rack E',4,12,1048,510,180,270,true)
ON CONFLICT DO NOTHING;

INSERT INTO public.warehouse_map_cells(rack_id,level_number,position_number,location_id)
SELECT r.id, levels.n, positions.n, l.id
FROM public.warehouse_racks r
CROSS JOIN LATERAL generate_series(1,r.level_count) levels(n)
CROSS JOIN LATERAL generate_series(1,r.position_count) positions(n)
LEFT JOIN public.locations l ON lower(l.label) = lower(r.code || levels.n || '-' || lpad(positions.n::text,2,'0'))
WHERE r.code IN ('A','B','C','D','E','F','G','H','I')
ON CONFLICT (rack_id,level_number,position_number) DO NOTHING;

ALTER TABLE public.warehouse_layout ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_racks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_map_cells ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_location_merge_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_location_capacity_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.warehouse_layout,public.warehouse_racks,public.warehouse_map_cells,public.warehouse_location_merge_members,public.warehouse_location_capacity_settings TO authenticated;
GRANT INSERT,UPDATE ON public.warehouse_racks,public.warehouse_map_cells TO authenticated;
GRANT UPDATE ON public.warehouse_layout TO authenticated;
CREATE POLICY warehouse_layout_read ON public.warehouse_layout FOR SELECT TO authenticated USING (rbac_internal.has_permission('locations','read','global'));
CREATE POLICY warehouse_layout_write ON public.warehouse_layout FOR UPDATE TO authenticated USING (rbac_internal.has_permission('locations','manage','global')) WITH CHECK (rbac_internal.has_permission('locations','manage','global'));
CREATE POLICY warehouse_racks_read ON public.warehouse_racks FOR SELECT TO authenticated USING (rbac_internal.has_permission('locations','read','global'));
CREATE POLICY warehouse_racks_insert ON public.warehouse_racks FOR INSERT TO authenticated WITH CHECK (rbac_internal.has_permission('locations','manage','global'));
CREATE POLICY warehouse_racks_update ON public.warehouse_racks FOR UPDATE TO authenticated USING (rbac_internal.has_permission('locations','manage','global')) WITH CHECK (rbac_internal.has_permission('locations','manage','global'));
CREATE POLICY warehouse_cells_read ON public.warehouse_map_cells FOR SELECT TO authenticated USING (rbac_internal.has_permission('locations','read','global'));
CREATE POLICY warehouse_cells_insert ON public.warehouse_map_cells FOR INSERT TO authenticated WITH CHECK (rbac_internal.has_permission('locations','manage','global'));
CREATE POLICY warehouse_cells_update ON public.warehouse_map_cells FOR UPDATE TO authenticated USING (rbac_internal.has_permission('locations','manage','global')) WITH CHECK (rbac_internal.has_permission('locations','manage','global'));
CREATE POLICY warehouse_merge_read ON public.warehouse_location_merge_members FOR SELECT TO authenticated USING (rbac_internal.has_permission('locations','read','global'));
CREATE POLICY warehouse_capacity_read ON public.warehouse_location_capacity_settings FOR SELECT TO authenticated USING (rbac_internal.has_permission('locations','read','global'));

COMMIT;
