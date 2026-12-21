-- A completed transfer must be committed by the scan-verified inventory
-- movement command. Direct authenticated updates may advance or cancel an
-- in-progress request, but cannot claim completion without stock movement.

DROP POLICY transfer_requests_update ON public.transfer_requests;
--> statement-breakpoint

CREATE POLICY transfer_requests_update ON public.transfer_requests
  FOR UPDATE TO authenticated
  USING (
    rbac_internal.has_permission('transfer', 'execute', 'global')
    AND status IN ('staged', 'in_progress')
  )
  WITH CHECK (
    rbac_internal.has_permission('transfer', 'execute', 'global')
    AND status IN ('staged', 'in_progress', 'cancelled')
  );
