-- A retry must be able to lock a committed draft and read its immutable
-- receiving_pallet_commits result. The draft transition trigger still rejects
-- any update after the staged -> committed transition.
BEGIN;

DROP POLICY IF EXISTS receiving_pallet_drafts_update
  ON public.receiving_pallet_drafts;
CREATE POLICY receiving_pallet_drafts_update
  ON public.receiving_pallet_drafts
  FOR UPDATE TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND (
      status = 'staged'
      OR (
        status = 'committed'
        AND EXISTS (
          SELECT 1 FROM public.receiving_pallet_commits c
          WHERE c.draft_id = receiving_pallet_drafts.id
        )
      )
    )
  )
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
  );

COMMIT;
