-- Hard-delete is available only through the guarded master-data command.
-- These policies provide the database permission boundary; the server action
-- checks references in the same transaction and never cascades dependent data.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'parties' AND policyname = 'parties_delete') THEN
    CREATE POLICY parties_delete ON public.parties FOR DELETE TO authenticated
      USING (rbac_internal.has_permission('parties', 'manage', 'global'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'items' AND policyname = 'items_delete') THEN
    CREATE POLICY items_delete ON public.items FOR DELETE TO authenticated
      USING (rbac_internal.has_permission('items', 'manage', 'global'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'locations' AND policyname = 'locations_delete') THEN
    CREATE POLICY locations_delete ON public.locations FOR DELETE TO authenticated
      USING (rbac_internal.has_permission('locations', 'manage', 'global'));
  END IF;
END;
$$;
--> statement-breakpoint

GRANT DELETE ON public.parties, public.items, public.locations TO authenticated;
