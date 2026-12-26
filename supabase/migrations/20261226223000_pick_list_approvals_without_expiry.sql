-- Pick List approval requests use NULL expiry_at to remain actionable until
-- their workflow is explicitly approved, rejected, or superseded. Other
-- approval types retain their existing expiry values and behavior.
ALTER TABLE public.approval_requests
  ALTER COLUMN expiry_at DROP NOT NULL;
