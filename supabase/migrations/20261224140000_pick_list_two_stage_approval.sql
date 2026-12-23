BEGIN;

INSERT INTO public.permissions(resource, action, description)
VALUES ('pick_list', 'approve', 'Approve initial picking and final dispatch review for Pick Lists.')
ON CONFLICT(resource, action) DO NOTHING;

INSERT INTO public.role_permissions(role_id, permission_id, scope_kind)
SELECT r.id, p.id, 'global'::public.scope_kind
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.key = 'supervisor' AND p.resource = 'pick_list' AND p.action = 'approve'
ON CONFLICT DO NOTHING;

DROP POLICY IF EXISTS approval_requests_insert ON public.approval_requests;
CREATE POLICY approval_requests_insert ON public.approval_requests FOR INSERT TO authenticated
WITH CHECK (
  (rbac_internal.has_permission('fifo_override', 'request', 'global') AND requester_user_id = auth.uid())
  OR (approval_type IN ('pick_list_initial_review', 'pick_list_dispatch_review')
      AND target_resource_type = 'pick_lists'
      AND (rbac_internal.has_permission('pick_list', 'execute', 'global') OR rbac_internal.has_permission('pick_list', 'generate', 'global'))
      AND requester_user_id = auth.uid())
);

DROP POLICY IF EXISTS approval_requests_select_reviewer ON public.approval_requests;
CREATE POLICY approval_requests_select_reviewer ON public.approval_requests FOR SELECT TO authenticated
USING (rbac_internal.has_permission('fifo_override', 'approve', 'global') OR rbac_internal.has_permission('pick_list', 'approve', 'global'));

DROP POLICY IF EXISTS approval_requests_select_pick_list_operator ON public.approval_requests;
CREATE POLICY approval_requests_select_pick_list_operator ON public.approval_requests FOR SELECT TO authenticated
USING (approval_type IN ('pick_list_initial_review', 'pick_list_dispatch_review')
  AND target_resource_type = 'pick_lists'
  AND rbac_internal.has_permission('pick_list', 'execute', 'global'));

DROP POLICY IF EXISTS approval_requests_update_reviewer ON public.approval_requests;
CREATE POLICY approval_requests_update_reviewer ON public.approval_requests FOR UPDATE TO authenticated
USING (
  requester_user_id <> auth.uid() AND status = 'pending'
  AND (rbac_internal.has_permission('fifo_override', 'approve', 'global')
       OR (approval_type IN ('pick_list_initial_review', 'pick_list_dispatch_review')
           AND target_resource_type = 'pick_lists'
           AND rbac_internal.has_permission('pick_list', 'approve', 'global')))
)
WITH CHECK (
  requester_user_id <> auth.uid() AND status IN ('approved', 'rejected')
  AND (rbac_internal.has_permission('fifo_override', 'approve', 'global')
       OR (approval_type IN ('pick_list_initial_review', 'pick_list_dispatch_review')
           AND target_resource_type = 'pick_lists'
           AND rbac_internal.has_permission('pick_list', 'approve', 'global')))
);

DROP POLICY IF EXISTS approval_decisions_insert ON public.approval_decisions;
CREATE POLICY approval_decisions_insert ON public.approval_decisions FOR INSERT TO authenticated
WITH CHECK (
  reviewer_user_id = auth.uid()
  AND NOT EXISTS (SELECT 1 FROM public.approval_requests ar WHERE ar.id = request_id AND ar.requester_user_id = auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.approval_requests ar WHERE ar.id = request_id
      AND ((ar.approval_type IN ('pick_list_initial_review', 'pick_list_dispatch_review')
            AND ar.target_resource_type = 'pick_lists'
            AND rbac_internal.has_permission('pick_list', 'approve', 'global'))
        OR (ar.approval_type NOT IN ('pick_list_initial_review', 'pick_list_dispatch_review')
            AND rbac_internal.has_permission('fifo_override', 'approve', 'global')))
  )
);

DROP POLICY IF EXISTS approval_decisions_select_approver ON public.approval_decisions;
CREATE POLICY approval_decisions_select_approver ON public.approval_decisions FOR SELECT TO authenticated
USING (rbac_internal.has_permission('fifo_override', 'approve', 'global') OR rbac_internal.has_permission('pick_list', 'approve', 'global'));

COMMIT;
