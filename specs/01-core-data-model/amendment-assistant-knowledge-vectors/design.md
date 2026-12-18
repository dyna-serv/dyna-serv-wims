# Spec 01 Amendment — Assistant Knowledge Vector Design

Status: Approved
Updated: 2026-12-18

## Dependencies and ownership

Depends on Spec 02 for user-bound access policy, Spec 04 for OpenAI privacy,
attestation and source-retention contracts, and Spec 15 for the allowlisted
knowledge corpus and retrieval behavior.

## Table

Create `ai_internal.assistant_knowledge_vectors` in a non-exposed schema. The
vector extension is installed in `extensions`; dimension is fixed at 1536 for
`text-embedding-3-small`. Store only `document_id`, `document_version`,
`audience`, `required_capabilities`, `model_id`, `indexed_at`, and `embedding`.
The internal-only assistant does not index party-audience documents or
party-scoped knowledge labels.
Use a unique key over document ID/version/model. Do not copy title, body, query,
conversation, or provider text into this table.

The indexer accepts the compile-time corpus allowlist, checks that current
provider policy is enabled, and replaces vectors through a fixed
`SECURITY DEFINER` upsert RPC in a non-exposed schema. Its `NOLOGIN`,
non-`BYPASSRLS` owner has only the required vector-table DML under a restricted
RLS policy; the operator login has EXECUTE only. A model/access/source version
change removes the prior vector.
Runtime search accepts only the current user's query vector and returns
document IDs, versions, and distance. It does not return snippets from the
database; application code re-resolves each ID against the current corpus and
rechecks `canReadKnowledgeDocument` before returning any text to the model.

## RLS

Grant authenticated `SELECT` only on the vector table and enable/force RLS.
The policy checks audience and every `required_capabilities` entry against
`rbac_internal.has_permission` for the current `auth.uid()` context, using
`assigned_party` only for `reporting.party_read` and `global` for the other
capabilities. Do not grant browser clients or service role through an API
route. Direct client access to the non-exposed schema remains unavailable.

## Verification

Test dimension, key/version uniqueness, source invalidation, no content/query
columns, RLS audience/capability isolation, and that app code revalidates IDs
before returning snippets. Real Postgres verifies RLS and the user-bound
query path.

## Sign-offs

- Product/Operations Lead: User, authorized approval, 2026-12-18.
- Schema owner: User, authorized approval, 2026-12-18.
- Technical/database reviewer: User, authorized approval, 2026-12-18.
