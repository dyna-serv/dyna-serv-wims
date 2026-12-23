INSERT INTO public.audit_action_catalog (action, audit_module, audit_severity, description)
VALUES ('master_data_hard_deleted', 'system_config', 'critical', 'An eligible unused master data record was hard-deleted after confirmation.')
ON CONFLICT (action) DO NOTHING;
