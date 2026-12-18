# Spec 02 Amendment — Assistant Knowledge Vector Authorization

Status: Approved
Updated: 2026-12-18

## Contract

Authorize retrieval only for help documents the current caller may read under
the same audience and capability rules as `canReadKnowledgeDocument`. The
current user and grants are resolved for every assistant request. The
internal-only assistant does not index party-audience documents. Client
supplied audiences, capabilities, source IDs, and scopes never authorize a
search.

RLS on `ai_internal.assistant_knowledge_vectors` checks audience and every
required capability through the existing RBAC permission helper. The search
runs in a normal user-bound transaction. There is no service-role query or
browser direct query. Application code rechecks every returned source ID
against the current in-memory corpus before exposing snippets to the model.

## Sign-offs

- Product/Operations Lead: User, authorized approval, 2026-12-18.
- RBAC/RLS owner: User, authorized approval, 2026-12-18.
- Technical/security reviewer: User, authorized approval, 2026-12-18.
