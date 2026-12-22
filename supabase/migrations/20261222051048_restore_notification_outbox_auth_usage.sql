-- The notification trigger runs as notification_outbox_definer and calls
-- auth.uid() to attribute a newly created pick list. Restore the schema
-- visibility required to resolve that function on the company project.
GRANT USAGE ON SCHEMA auth TO notification_outbox_definer;
