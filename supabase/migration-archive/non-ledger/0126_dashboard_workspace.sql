-- Spec 27. The existing owner-scoped row retains its v1 widget mirror.
-- A null workspace continues to load the existing personal dashboard.
ALTER TABLE public.dashboard_configurations
  ADD COLUMN workspace jsonb;
