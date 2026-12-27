-- A rejected dispatch review returns the existing Pick List for correction.
ALTER TYPE public.pick_list_status ADD VALUE IF NOT EXISTS 'needs_revision';
