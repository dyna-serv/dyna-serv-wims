# Spec 01 Amendment — Assistant Knowledge Vectors

Status: Approved
Updated: 2026-12-18

## Scope

Add private vector storage for the approved assistant help corpus. The table
stores vectors and fixed authorization metadata only; curated help text remains
in the versioned application corpus. No live business record, query, prompt,
transcript, or provider response is stored.

The user approved `text-embedding-3-small` (1536 dimensions) and this schema
contract on 2026-12-18. Embedding writes and queries remain disabled until the
Spec 04 ZDR/region and disclosure pre-activation gates are satisfied.

## Data contract

- Spec 01 owns the canonical table contract; Spec 04 owns provider execution,
  model policy, and deletion lifecycle.
- Use `ai_internal.assistant_knowledge_vectors` in a non-exposed schema with
  pgvector in the `extensions` schema.
- Store stable document ID/version, `all|internal` audience, bounded
  required capability keys, pinned model ID, indexed timestamp, and a 1536
  dimensional vector. Do not store document or query text.
- Deleting or changing the source version, access labels, or model removes the
  prior vector before reindexing. Vectors must not outlive the source help
  document's approved retention.
- Enable and force RLS. App queries use the caller's user-bound transaction.

## Sign-offs

- Product/Operations Lead: User, authorized approval, 2026-12-18.
- Schema owner: User, authorized approval, 2026-12-18.
- Technical/database reviewer: User, authorized approval, 2026-12-18.
