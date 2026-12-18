# Spec 04 Amendment — Sanitized Health Snapshot Source

Status: Approved
Updated: 2026-12-18

## Requirements

1. Establish an app-owned historical snapshot source for the shallow WIMS app
   and database/schema readiness checks already represented by `/api/health`.
   Do not query Sentry, Vercel, Supabase, OpenRouter, or provider raw logs for
   the assistant.
2. Store only fixed service/environment/status/finding enums, optional bounded
   latency, and observed time. Exclude all free-form content, prompts,
   responses, personal data, identifiers, SQL, stack traces, URLs, and secrets.
3. Collect every five minutes per service and environment through the
   authenticated Edge Function and fixed-schema ingest RPC. Public health
   requests and assistant requests do not write snapshots or trigger checks.
4. Keep each snapshot at most 30 days. A monitored scheduled purge deletes
   older rows; no archive is required.
5. Administrator-only reads are governed by Spec 02's global
   `diagnostics.read` and RLS. The collector cannot provide a general database
   or log query interface.
6. Read snapshots only through current global `diagnostics.read` and user-bound
   RLS; never use a service-role query for the assistant.

## Acceptance criteria

- Only the approved check set can produce enum-shaped snapshots.
- No user or assistant request causes writes or arbitrary checks.
- Rows older than 30 days are purged daily; Supabase cron job status is
  observable to operations without exposing raw diagnostic content to the
  assistant.
- Administrator reads use Spec 02 RLS; raw monitoring consoles remain separate.

## Approval

- Product/Operations Lead: User, 2026-12-18 (app-owned sanitized summaries,
  Administrator-only access, 30-day retention, exclusions approved).
- Infrastructure/technical review: User, authorized owner sign-off, 2026-12-18. Production alert routing and collector credential provisioning remain pre-activation tasks.
