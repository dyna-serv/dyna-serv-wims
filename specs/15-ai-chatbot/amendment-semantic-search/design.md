# Spec 15 Amendment — Semantic Search Design

Status: Approved
Updated: 2026-12-18

## 1. Approved architecture

- Keep the current bounded lexical/domain-synonym retrieval as a baseline and
  fallback.
- Add private Supabase Postgres `pgvector` storage for embeddings of approved
  knowledge-corpus entries only. Each row is keyed to a source document ID and
  version and carries the existing access-label metadata. Do not store raw
  user queries or query embeddings.
- Generate corpus vectors in a controlled server-side indexing job. Generate a
  user-query vector only after normal assistant authorization and the existing
  first-use disclosure gate. Combine lexical and vector ranks, deduplicate by
  document ID/version, apply access labels, and return at most five snippets.
- Continue to fetch live WIMS facts through the existing typed adapters and
  user-bound RLS. Never put live records, financial rows, import rows, logs,
  prompts, or assistant transcripts into the vector index.
- Invalidate old vectors when the source version, access label, or model
  version changes. Keep source document text governed by its owner; vector rows
  must not outlive the source's approved retention/deletion policy.

## 2. Approved provider and limits

Approved provider: OpenAI API Embeddings endpoint with
`text-embedding-3-small`; store vectors in Supabase Postgres and never use the
OpenAI Vector Stores API. The query text and curated documentation text would
be sent server-side to the OpenAI Embeddings endpoint. OpenAI's current API
documentation says API data is not used for training by default and lists
`/v1/embeddings` as Zero Data Retention eligible, but default abuse-monitoring
retention is up to 30 days and ZDR requires prior account approval. WIMS must
verify its own account setting before activation. See [OpenAI API data
controls](https://developers.openai.com/api/docs/guides/your-data) and [OpenAI
embedding guide](https://developers.openai.com/api/docs/guides/embeddings).

No claim is made here that the current WIMS account has ZDR approval or that a
particular processing region is available for its Embeddings endpoint. The
implementation remains disabled until an operator records verification for
the exact endpoint/environment. Attestations expire after 90 days and are
invalidated immediately by changes to project, endpoint, key, region, or ZDR
settings. Missing or expired attestation disables indexing and query
embeddings while lexical retrieval remains active.

## 3. Security and verification

- The vector query API accepts no client-provided capability, source label,
  tenant, or document ID as authorization.
- Access-label filtering occurs in the server-side query before snippets are
  passed to the chat model.
- The user-bound query uses RLS; no service-role retrieval is allowed.
- The server caps query text at 1,600 characters and applies a bounded provider
  timeout and per-user request budget. It logs no query or source text.
- Tests cover access-label isolation, version invalidation, bounded results,
  no query-vector persistence, lexical fallback, provider failure, and prompt
  injection in retrieved help text.
- Real Postgres tests verify the vector table/RPC access path and that ordinary
  authenticated clients cannot read protected vectors directly. Playwright
  tests verify cited answers remain grounded and permission-safe.
