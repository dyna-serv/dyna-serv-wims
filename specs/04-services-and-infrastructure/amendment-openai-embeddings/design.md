# Spec 04 Amendment Proposal — OpenAI Embeddings Design

Status: Approved
Updated: 2026-12-18

## 1. Provider contract

Use the fixed OpenAI API endpoint `/v1/embeddings` and model
`text-embedding-3-small`. This is separate from `lib/ai/provider/openrouter.ts`;
the OpenRouter free router must never select the embedding provider or model.
The embedding integration uses a distinct server-only API credential and
separate environment configuration.

OpenAI's API data-control documentation states API data is not used for
training by default, lists `/v1/embeddings` as ZDR-eligible, and gives default
abuse-monitoring retention of up to 30 days. ZDR requires prior account
approval; therefore the product's no-routine-retention requirement is met
only after the actual WIMS project is confirmed as ZDR-enabled for this
endpoint. The OpenAI account/project dashboard and current service agreement,
not an application request parameter, are authoritative for those controls.

The processing region is a separate operational decision. Spec 04 must record
the approved region and verify that the exact Embeddings endpoint and WIMS
project use it. Existing OpenRouter configuration explicitly does not pin a
region and cannot satisfy this gate.

## 2. Runtime fail-closed controls

Use an explicit server-side provider policy object resolved from deployment
configuration, with separate values for `enabled`, `zdrVerifiedAt`,
`regionVerifiedAt`, `disclosureVerifiedAt`, `approvedRegion`, and `environment`.
The disclosure version must be `1.1.0-<approved-region>` and match the current
accepted policy document exactly. Resolve this object
for each embedding request. A semantic request is allowed only if:

1. the environment is enabled for semantic retrieval;
2. `zdrVerifiedAt`, `regionVerifiedAt`, and `disclosureVerifiedAt` exist, are no more than 90 days
   old, and are separately attested by an authorized operator;
3. the verified region equals the Spec 04-approved region for the current
   environment;
4. the fixed endpoint/model/key are present; and
5. current authentication and current-version AI disclosure acceptance have
   already been verified.

These configuration values are deployment attestations, not proof on their
own. An authorized operator must inspect the OpenAI project and record the
environment, project identifier, endpoint, ZDR status, approved region,
reviewer, and timestamp in the deployment change record before configuring
the attestation. Secret values are never recorded. Any change to project,
endpoint, key, region, ZDR settings, or approved policy invalidates the
attestation immediately. Missing, invalid, or older-than-90-day values return
a disabled provider result and invoke lexical retrieval only. Never fall back
to another provider.

## 3. Data flow and storage

1. Index only the approved knowledge corpus in a controlled server-side job.
   Store vectors in Supabase Postgres `pgvector` with document ID, version,
   access labels, model ID, and indexed timestamp.
2. At query time, authenticate, resolve grants, and verify the current
   disclosure before creating an embedding request. Send only the user's
   current question text to the embedding endpoint; do not append live records
   or prior conversation history.
3. Keep the query vector in memory for the request only. Do not persist it or
   log it.
4. Restrict vector candidates by approved document IDs and current access
   labels before returning snippets. Merge semantic and lexical results using
   the bounded Spec 15 ranking contract. Return at most five cited snippets.
5. Fetch operational facts only through typed, user-bound RLS adapters after
   their own grant checks. No live table row or adapter result is indexed.
6. On provider failure, privacy-gate failure, empty semantic output, or invalid
   vector dimension, continue with lexical results. If lexical retrieval also
   returns nothing, use the existing unable-to-verify response.

## 4. Disclosure and logging

The versioned `ai_disclosure` body must identify OpenAI as the embedding
provider and state that the current question and approved WIMS help documents
are sent to OpenAI for semantic search. It must state the verified processing
region and the account's actual ZDR status/limits. If the provider or region
changes, require a new notice version and acceptance before semantic use.

Logs must exclude source text, queries, vectors, and provider bodies. Retain
only sanitized status and model ID, request duration, usage count if returned,
and a non-sensitive correlation ID, under Spec 04's approved operational
logging contract.

## 5. Validation

- Unit tests prove no request occurs unless every current hard gate passes,
  lexical fallback on all gate/provider failures, and no query-vector storage.
- Real Postgres tests verify user access cannot bypass source labels and that
  query results remain bounded after access filtering.
- Provider integration verification checks the fixed endpoint/model and
  successful approved account controls without recording content.
- Playwright tests verify the revised disclosure, acknowledgment requirement,
  semantic citations, and lexical behavior while embeddings are disabled.
