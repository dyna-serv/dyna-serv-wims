# Spec 04 Amendment Proposal — OpenAI Embeddings for Approved Help Search

Status: Approved
Updated: 2026-12-18

## 1. Purpose and scope

Authorize a separate, server-side OpenAI API Embeddings integration for Spec 15
semantic retrieval over approved WIMS help and workflow documents. This
provider decision is separate from the existing OpenRouter chat-completion
route. It does not authorize use of OpenAI Vector Stores or embedding any
protected live WIMS record.

The Product/Operations Lead approved this scope and the conditional provider
choice on 2026-12-18: `text-embedding-3-small`, only when the WIMS account has
verified Zero Data Retention (ZDR) for `/v1/embeddings` and an approved
processing region. If either control is absent, stale, or unverified, semantic
requests remain disabled and lexical retrieval continues.

## 2. Data boundary

1. The only texts eligible for embedding are approved, versioned help-corpus
entries and the current user's query after authentication and current-version
AI disclosure acceptance.
2. Do not embed or send live operational records, financial values, imports,
  document artifacts, source rows, arbitrary uploaded files, prompts from
  other requests, or transcripts.
3. Store corpus vectors and minimal source ID/version/access-label metadata in
  WIMS's approved Supabase Postgres vector table. Do not persist user-query
  text or query vectors.
4. Apply current authorization labels before candidate retrieval. Live facts
  continue to come only from Spec 15's named, permission-checked RLS adapters.

## 3. Provider and privacy requirements

1. The provider SHALL be OpenAI API `/v1/embeddings` using the pinned model
   `text-embedding-3-small`; no dynamic provider/model router or fallback is
   allowed for embeddings.
2. The OpenAI API key SHALL be server-only, isolated by environment, and
   protected through the approved secret-management path.
3. Provider data SHALL NOT be used for model training. The WIMS project SHALL
   have account-level ZDR approval/configuration for the Embeddings endpoint;
   the default abuse-monitoring retention period is not accepted for this
   integration.
4. The exact processing region for the Embeddings endpoint SHALL be named and
   approved by Spec 04 and verified against the actual account configuration
   before activation. Do not infer regional processing from the separate
   OpenRouter chat controls.
5. Provider controls SHALL be enforced as hard runtime gates. The application
   SHALL fail closed to lexical-only retrieval if the deployment's verified
   ZDR/region/disclosure attestations are missing, false, stale, or
   inconsistent with the approved environment, endpoint, exact current policy
   version (`1.1.0-<region>`), and region.
6. The first-use AI disclosure SHALL name the OpenAI embedding provider and
   explain that the current question and approved help text are sent for
   semantic search, plus the confirmed retention and processing region. No
   embedding request may run before the current notice is accepted.

## 4. Reliability and observability

- Embedding provider outage, timeout, quota exhaustion, malformed vectors, or
  failed account-control checks SHALL fall back to the existing lexical
  retrieval path without blocking WIMS workflows.
- Do not log embedding inputs, outputs, vectors, or provider request bodies.
  Operational logs may contain only sanitized status, duration, model
  identifier, and correlation ID.
- Corpus vectors SHALL be deleted or regenerated when the source version,
  access labels, or model version changes. Vector retention SHALL NOT exceed
  the source help document's approved retention.

## 5. Approval gates

- Spec 04 owner approves the exact processing region, account ZDR attestation
  method, key ownership, environment split, rate/cost controls, and disclosure
  wording.
- Technical and security reviewers verify that flags cannot self-attest an
  unconfigured provider project and that missing/stale values disable semantic
  calls.
- Spec 01/02 owners approve the vector-table ownership, access-label metadata,
  retention/deletion and RLS/query boundary before schema implementation.
- Spec 15 approves the retrieval merge, lexical fallback, current-disclosure
  gate, and citations.
