-- Return only the caller's authoritative expiry status for the Profile UI.
-- Legacy accounts use the rollout deadline until their first recorded change.
CREATE FUNCTION public.password_expiry_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid uuid := auth.uid();
  configured jsonb;
  days integer;
  changed timestamptz;
  deadline timestamptz;
  remaining integer;
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  SELECT value #> '{authRules,passwordExpiryDays}' INTO configured
    FROM public.system_settings WHERE key = 'security';
  IF configured IS NULL THEN
    days := 90;
  ELSIF jsonb_typeof(configured) <> 'number' OR configured::text !~ '^[0-9]+$' THEN
    RETURN NULL;
  ELSE
    days := configured::text::integer;
    IF days > 3650 THEN RETURN NULL; END IF;
  END IF;
  IF days = 0 THEN
    RETURN jsonb_build_object('expired', false, 'expiringSoon', false, 'daysRemaining', NULL);
  END IF;
  SELECT changed_at INTO changed FROM wims_security.credential_clock WHERE user_id = uid;
  IF changed IS NULL THEN
    SELECT legacy_grace_until INTO deadline FROM wims_security.password_rollout WHERE singleton;
  ELSE
    deadline := changed + make_interval(days => days);
  END IF;
  IF deadline IS NULL THEN RETURN NULL; END IF;
  remaining := ceil(extract(epoch FROM (deadline - now())) / 86400)::integer;
  RETURN jsonb_build_object('expired', remaining <= 0,
    'expiringSoon', remaining > 0 AND remaining <= 7, 'daysRemaining', remaining, 'legacy', changed IS NULL);
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.password_expiry_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.password_expiry_status() TO authenticated;
