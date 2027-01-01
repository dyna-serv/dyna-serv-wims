-- Password expiry is opt-in. An absent Security setting must not impose an
-- implicit 90-day rotation deadline on existing accounts.
CREATE OR REPLACE FUNCTION wims_security.password_allowed_for(uid uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  days integer;
  changed timestamptz;
  grace timestamptz;
  configured jsonb;
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  SELECT value #> '{authRules,passwordExpiryDays}' INTO configured
    FROM public.system_settings WHERE key = 'security';
  IF configured IS NULL THEN
    days := 0;
  ELSIF jsonb_typeof(configured) <> 'number' OR configured::text !~ '^[0-9]+$' THEN
    RETURN false;
  ELSE
    days := configured::text::integer;
    IF days > 3650 THEN RETURN false; END IF;
  END IF;
  IF days = 0 THEN RETURN true; END IF;
  SELECT changed_at INTO changed FROM wims_security.credential_clock WHERE user_id = uid;
  IF changed IS NOT NULL THEN RETURN changed + make_interval(days => days) > now(); END IF;
  SELECT legacy_grace_until INTO grace FROM wims_security.password_rollout WHERE singleton;
  RETURN coalesce(grace > now(), false);
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION wims_security.password_allowed_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION wims_security.password_allowed_for(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.password_expiry_status() RETURNS jsonb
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
    days := 0;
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
