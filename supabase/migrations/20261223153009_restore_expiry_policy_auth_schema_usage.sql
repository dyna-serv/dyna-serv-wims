-- Retry the narrow identity-schema grant; the guarded helper migration that
-- follows provides the durable hosted-compatible route if it is not retained.
GRANT USAGE ON SCHEMA auth TO expiry_policy_writer;
