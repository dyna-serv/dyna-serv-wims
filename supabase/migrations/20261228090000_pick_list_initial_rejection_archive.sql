-- Initial Supervisor rejection is terminal for this Pick List request.
-- The application releases the untouched reservation in the same transaction
-- that records the rejection and sets the Pick List status to `rejected`.
ALTER TYPE public.pick_list_status ADD VALUE IF NOT EXISTS 'rejected';
