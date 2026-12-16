-- Spec 01/02/03 and dashboard calendar/reminders amendment (2026-12-16).
-- Personal reminders are self-owned content, separate from WIMS workflows.

CREATE TABLE public.personal_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  due_date date,
  priority varchar(10),
  is_complete boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT personal_reminders_title_check
    CHECK (title = btrim(title) AND char_length(title) BETWEEN 1 AND 160),
  CONSTRAINT personal_reminders_priority_check
    CHECK (priority IS NULL OR priority IN ('low', 'normal', 'high'))
);

CREATE INDEX personal_reminders_owner_due_created_idx
  ON public.personal_reminders(user_id, due_date, created_at);

CREATE FUNCTION public.touch_personal_reminder_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER personal_reminders_touch_updated_at
  BEFORE UPDATE ON public.personal_reminders
  FOR EACH ROW EXECUTE FUNCTION public.touch_personal_reminder_updated_at();

ALTER TABLE public.personal_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_reminders FORCE ROW LEVEL SECURITY;

CREATE POLICY personal_reminders_select_own_active
  ON public.personal_reminders
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    AND rbac_internal.current_user_is_active()
  );

CREATE POLICY personal_reminders_insert_own_active
  ON public.personal_reminders
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND rbac_internal.current_user_is_active()
  );

CREATE POLICY personal_reminders_update_own_active
  ON public.personal_reminders
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    AND rbac_internal.current_user_is_active()
  )
  WITH CHECK (
    user_id = auth.uid()
    AND rbac_internal.current_user_is_active()
  );

CREATE POLICY personal_reminders_delete_own_active
  ON public.personal_reminders
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    AND rbac_internal.current_user_is_active()
  );

REVOKE ALL ON public.personal_reminders FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.personal_reminders TO authenticated;
GRANT INSERT (user_id, title, due_date, priority, is_complete)
  ON public.personal_reminders TO authenticated;
GRANT UPDATE (title, due_date, priority, is_complete)
  ON public.personal_reminders TO authenticated;
REVOKE ALL ON FUNCTION public.touch_personal_reminder_updated_at() FROM PUBLIC, anon, authenticated;
