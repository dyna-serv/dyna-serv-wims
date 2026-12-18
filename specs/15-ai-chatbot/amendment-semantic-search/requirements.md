# Spec 15 Amendment Proposal — Semantic Search for Approved Knowledge

Status: Approved
Updated: 2026-12-18

## 1. Purpose and scope

Add semantic retrieval alongside the existing lexical/domain-synonym ranking
for the approved, versioned assistant help corpus. Current protected records
remain available only through permission-checked typed adapters; no live
business record, import row, document artifact, prompt, or transcript may be
added to a vector index.

The user approved this search scope and provider on 2026-12-18. OpenAI
`text-embedding-3-small` is implemented as disabled-by-default; an embedding
request may run only after the WIMS account's Zero Data Retention and approved
processing region are verified, recorded for the current environment, and
covered by a fresh accepted disclosure. Verification expires after 90 days
and is invalidated by changes to project, endpoint, API key, region, ZDR
settings, or policy version.

## 2. Requirements

1. Retrieval SHALL use lexical and semantic ranking over approved help text;
   lexical retrieval remains available when embeddings are unavailable.
2. The vector corpus SHALL contain only curated help and workflow guidance
   with stable document IDs, versions, and permission labels.
3. Authorization labels SHALL be applied before candidate retrieval. The
   current grants and scopes SHALL be checked on every question.
4. Live business facts SHALL be fetched only through the existing named,
   bounded, user-bound RLS adapters. They SHALL NOT be embedded or copied to
   the vector corpus.
5. The user's query text and curated help text sent for embedding SHALL use the
   separately approved provider, model, retention, and data-residency policy
   defined by Spec 04; verification is valid for at most 90 days.
6. Query embeddings SHALL be ephemeral and SHALL NOT be persisted. Stored
   vectors SHALL be deleted or regenerated when the source document version,
   access labels, or embedding model changes.
7. If provider privacy controls are missing, stale, or fail verification, the
   system SHALL use lexical retrieval only and SHALL NOT send an embedding
   request.

## 3. Pre-activation gates

- Confirm OpenAI API project approval for Zero Data Retention on
  `/v1/embeddings`; default abuse-monitoring retention is not accepted for this
  approved contract.
- Confirm the permitted processing region for the Embeddings endpoint and the
  account's actual configuration.
- Complete Spec 04 privacy/provider review and Technical/RBAC/database review
  of the vector table and permission-filtered query path.
- Keep the implementation disabled until the actual account controls are
  verified and the disclosure names the exact region and ZDR status/limits.
