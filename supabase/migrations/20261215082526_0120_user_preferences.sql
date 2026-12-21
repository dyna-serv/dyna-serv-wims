-- Spec 30. Account-owned preferences have no authority over access or policy.
CREATE TABLE public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  preferences jsonb NOT NULL CHECK (
    jsonb_typeof(preferences) = 'object' AND octet_length(preferences::text) <= 65536
  ),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION public.touch_user_preferences() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER user_preferences_revision
BEFORE UPDATE ON public.user_preferences
FOR EACH ROW EXECUTE FUNCTION public.touch_user_preferences();

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY user_preferences_select_own ON public.user_preferences
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY user_preferences_insert_own ON public.user_preferences
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY user_preferences_update_own ON public.user_preferences
  FOR UPDATE TO authenticated USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.user_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_preferences TO authenticated;
GRANT INSERT (user_id, preferences), UPDATE (preferences)
  ON public.user_preferences TO authenticated;
REVOKE ALL ON FUNCTION public.touch_user_preferences() FROM PUBLIC;