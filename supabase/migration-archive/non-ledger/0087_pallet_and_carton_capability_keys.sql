-- Capability keys pallets.split, pallets.combine, cartons.breakout.
--
-- Decision: specs/00-steering/revision-log.md
--   2026-12-10 "Decisions: inspection quantity held, pallet capability keys,
--   combine and split records" (capability keys bullet), and
--   2026-12-11 "Phase 1 merge" (second sign-off by andjhelyn; the canonical
--   Phase 1a pallet statuses active/released/consumed govern).
-- Source: specs/23-carton-level-traceability/amendment-label-printing-placement.md
--   §6 Q4 (L3 child pallet label after a split, L4 carton breakout).
--
-- 1. Seed the three keys in the permissions catalog.
-- 2. In the apply that creates each key (not on a re-run), grant all three to every role (system or custom) that holds
--    receiving.confirm today, at the same scope kind. "Current access is
--    unchanged" (decision text): cartons.breakout is also granted to every
--    role that can insert any breakout reason today under 0081's per-reason
--    capabilities - holders of inspection.perform, pick_list.execute and
--    dispatch.execute - each at the scope kind it holds that capability.
-- 3. pallets_insert (0079): a child pallet (parent_pallet_id set) needs
--    pallets.split instead of receiving.confirm. A root pallet still needs
--    receiving.confirm. In the canonical model a split is "insert an active
--    child under an active parent"; there is no 'split' pallet status.
-- 4. carton_breakout_events_insert (0081): every reason now also needs
--    cartons.breakout, in addition to the existing per-reason capability.
--
-- pallets.combine is seeded only. Canonical 0079-0081 have no combine record
-- (no combine table, no 'combined' status), so there is no write path to
-- guard yet. The combine record and its rules belong to a later migration.

BEGIN;

-- Seeding runs only in the apply that creates each key. A re-run (keys
-- already present) grants nothing: roles created since then, and keys an
-- administrator has deliberately removed from a role, are left as they are.
-- The safety-net NOTICE likewise runs only when cartons.breakout is created.
DO $$
DECLARE
  created text[] := ARRAY[]::text[];
  k record;
  new_id uuid;
  narrowed text;
BEGIN
  FOR k IN
    SELECT * FROM (VALUES
      ('pallets', 'split', 'Split a pallet: create an active child pallet under an active parent pallet.'),
      ('pallets', 'combine', 'Combine pallets into one target pallet. No combine record exists yet; reserved for that write path.'),
      ('cartons', 'breakout', 'Break a carton out of its pallet (pick, withdrawal, inspection sample, damage, supervisor check).')
    ) AS v(resource, action, description)
  LOOP
    new_id := NULL;
    INSERT INTO public.permissions (resource, action, description)
    VALUES (k.resource, k.action, k.description)
    ON CONFLICT (resource, action) DO NOTHING
    RETURNING id INTO new_id;
    IF new_id IS NULL THEN
      CONTINUE; -- key already existed: no seeding on this run
    END IF;
    created := created || (k.resource || '.' || k.action);

    -- Every role holding receiving.confirm gets the key at the same scope.
    INSERT INTO public.role_permissions (role_id, permission_id, scope_kind)
    SELECT rp.role_id, new_id, rp.scope_kind
    FROM public.role_permissions rp
    JOIN public.permissions src ON src.id = rp.permission_id
      AND src.resource = 'receiving' AND src.action = 'confirm'
    ON CONFLICT DO NOTHING;

    -- cartons.breakout also goes to every role that can insert any breakout
    -- reason under 0081 (inspection.perform, pick_list.execute,
    -- dispatch.execute), at the scope it holds that capability.
    IF k.resource = 'cartons' AND k.action = 'breakout' THEN
      INSERT INTO public.role_permissions (role_id, permission_id, scope_kind)
      SELECT rp.role_id, new_id, rp.scope_kind
      FROM public.role_permissions rp
      JOIN public.permissions src ON src.id = rp.permission_id
        AND (src.resource, src.action) IN (('inspection', 'perform'), ('pick_list', 'execute'), ('dispatch', 'execute'))
      ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;

  -- Safety net (creating run only): report any role that could insert a
  -- breakout before this migration (any 0081 per-reason capability) but
  -- holds no cartons.breakout now. With the seed above this prints nothing.
  IF 'cartons.breakout' = ANY (created) THEN
    SELECT string_agg(DISTINCT r.key, ', ' ORDER BY r.key) INTO narrowed
    FROM public.roles r
    JOIN public.role_permissions rp ON rp.role_id = r.id AND rp.scope_kind = 'global'
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE (p.resource, p.action) IN (('receiving', 'confirm'), ('inspection', 'perform'),
                                     ('pick_list', 'execute'), ('dispatch', 'execute'))
      AND NOT EXISTS (
        SELECT 1 FROM public.role_permissions rp2
        JOIN public.permissions p2 ON p2.id = rp2.permission_id
        WHERE rp2.role_id = r.id AND rp2.scope_kind = 'global'
          AND p2.resource = 'cartons' AND p2.action = 'breakout'
      );
    IF narrowed IS NOT NULL THEN
      RAISE NOTICE '0087: roles that lose carton breakout: %', narrowed;
    END IF;
  END IF;
END $$;
--> statement-breakpoint

-- pallets_insert: root pallet needs receiving.confirm; child pallet needs pallets.split.
DROP POLICY IF EXISTS pallets_insert ON public.pallets;
--> statement-breakpoint
CREATE POLICY pallets_insert ON public.pallets
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'active'
    AND CASE
      WHEN parent_pallet_id IS NULL THEN rbac_internal.has_permission('receiving', 'confirm', 'global')
      ELSE rbac_internal.has_permission('pallets', 'split', 'global')
    END
  );
--> statement-breakpoint

-- carton_breakout_events_insert: same per-reason rule as 0081, plus cartons.breakout.
DROP POLICY IF EXISTS carton_breakout_events_insert ON public.carton_breakout_events;
--> statement-breakpoint
CREATE POLICY carton_breakout_events_insert ON public.carton_breakout_events
  FOR INSERT TO authenticated
  WITH CHECK (
    performed_by_user_id = auth.uid()
    AND rbac_internal.has_permission('cartons', 'breakout', 'global')
    AND CASE
      WHEN reason = 'pick' THEN rbac_internal.has_permission('pick_list', 'execute', 'global')
      WHEN reason = 'withdrawal' THEN rbac_internal.has_permission('dispatch', 'execute', 'global')
      WHEN reason = 'inspection_sample' THEN rbac_internal.has_permission('inspection', 'perform', 'global')
      WHEN reason IN ('damaged', 'supervisor_check') THEN
        rbac_internal.has_permission('receiving', 'confirm', 'global')
        OR rbac_internal.has_permission('pick_list', 'execute', 'global')
        OR rbac_internal.has_permission('dispatch', 'execute', 'global')
        OR rbac_internal.has_permission('inspection', 'perform', 'global')
      ELSE false
    END
  );

COMMIT;
