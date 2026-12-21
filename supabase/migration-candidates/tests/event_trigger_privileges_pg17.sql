\set ON_ERROR_STOP on
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
DROP TABLE IF EXISTS public.event_audit_discrepancies CASCADE;
DROP TABLE IF EXISTS public.event_audit_events CASCADE;
CREATE TABLE public.event_audit_discrepancies (
  id uuid PRIMARY KEY,
  status text NOT NULL,
  actor_id uuid NOT NULL,
  reason text NOT NULL
);
CREATE TABLE public.event_audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  discrepancy_id uuid NOT NULL REFERENCES public.event_audit_discrepancies(id),
  event_type text NOT NULL,
  actor_id uuid NOT NULL,
  reason text NOT NULL
);
ALTER TABLE public.event_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_audit_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_audit_events FROM PUBLIC, anon;
GRANT SELECT ON public.event_audit_events TO authenticated;
GRANT SELECT, UPDATE ON public.event_audit_discrepancies TO authenticated;
CREATE POLICY event_audit_read ON public.event_audit_events FOR SELECT TO authenticated USING (true);
CREATE OR REPLACE FUNCTION public.event_audit_append()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  INSERT INTO public.event_audit_events(discrepancy_id,event_type,actor_id,reason)
  VALUES(NEW.id, CASE WHEN TG_OP='INSERT' THEN 'opened' ELSE NEW.status END, NEW.actor_id, NEW.reason);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.event_audit_append() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER event_audit_append AFTER INSERT OR UPDATE ON public.event_audit_discrepancies
FOR EACH ROW EXECUTE FUNCTION public.event_audit_append();
INSERT INTO public.event_audit_discrepancies VALUES ('11111111-1111-4111-8111-111111111111','open','22222222-2222-4222-8222-222222222222','opened');
DO $$ BEGIN
  IF (SELECT count(*) FROM public.event_audit_events) <> 1 THEN RAISE EXCEPTION 'normal insert did not append exactly one event'; END IF;
END $$;
SET ROLE authenticated;
DO $$ BEGIN
  BEGIN
    INSERT INTO public.event_audit_events(discrepancy_id,event_type,actor_id,reason)
    VALUES ('11111111-1111-4111-8111-111111111111','forged',auth.uid(),'forged');
    RAISE EXCEPTION 'direct authenticated INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
UPDATE public.event_audit_discrepancies SET status='recounted',reason='recounted' WHERE id='11111111-1111-4111-8111-111111111111';
UPDATE public.event_audit_discrepancies SET reason='non-status update' WHERE id='11111111-1111-4111-8111-111111111111';
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.event_audit_events) <> 2 THEN RAISE EXCEPTION 'transition/non-status update event count mismatch'; END IF;
END $$;
BEGIN;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
UPDATE public.event_audit_discrepancies SET status='approved',reason='rollback check' WHERE id='11111111-1111-4111-8111-111111111111';
RESET ROLE;
ROLLBACK;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.event_audit_events) <> 2 THEN RAISE EXCEPTION 'rolled-back transition retained event'; END IF;
  IF (SELECT status FROM public.event_audit_discrepancies WHERE id='11111111-1111-4111-8111-111111111111') <> 'recounted' THEN RAISE EXCEPTION 'rolled-back transition retained status'; END IF;
END $$;
SELECT 'PASS: direct insert denied; open/status event appended; unrelated update silent; rollback atomic' AS result;
