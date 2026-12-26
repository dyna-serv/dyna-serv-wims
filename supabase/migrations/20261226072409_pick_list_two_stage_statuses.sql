-- Add explicit Pick List workflow phases. The legacy `picked` enum label is
-- retained for rollback compatibility; a following migration reconciles rows.
ALTER TYPE public.pick_list_status ADD VALUE IF NOT EXISTS 'for_picking';
ALTER TYPE public.pick_list_status ADD VALUE IF NOT EXISTS 'pending_dispatch_approval';
ALTER TYPE public.pick_list_status ADD VALUE IF NOT EXISTS 'for_dispatch';
