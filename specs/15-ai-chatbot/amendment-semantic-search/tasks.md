# Spec 15 Amendment Proposal — Semantic Search Tasks

Status: Approved
Updated: 2026-12-18

## Sign-off status

- Product/Operations: approved knowledge-only semantic search, lexical
  fallback, and no embeddings for protected live records on 2026-12-18.
- Provider choice: proposed OpenAI `text-embedding-3-small`; account ZDR
  approval and endpoint data residency are unverified.
- Spec 04 privacy/provider owner: User, authorized owner sign-off, 2026-12-18.
- Spec 01/02 database and access review: User, authorized owner sign-off, 2026-12-18.
- Technical Lead: User, authorized technical sign-off, 2026-12-18.

## Tasks

- [x] Review Apple HIG Privacy and Alerts guidance for the acknowledgment
  surface. Show the disclosure only after a user chooses to send a first
  assistant question, provide the complete notice with explicit acknowledgment,
  and preserve the user's question so they can choose to send it afterward.
- [x] Record the approved semantic-search scope and exclusion of live records.
- [x] Preserve lexical search as the no-provider fallback.
- [ ] Before activation, confirm OpenAI API project ZDR approval for
  `/v1/embeddings` and record the exact account configuration.
- [ ] Before activation, confirm acceptable processing region and record it
  for each environment in Spec 04.
- [x] Approve vector-table ownership, access labels, deletion/versioning, and
  RLS/query design through Specs 01, 02, 04, and 15.
- [x] Implement the controlled indexing job, `pgvector` search, lexical/vector
  rank merge, and lexical-only fallback. Keep embeddings disabled until the
  external pre-activation checks and disclosure update are complete.
- [x] Port migration sequence onto `origin/v1` after its existing `0140`:
  `0141` policy disclosure, `0142` health snapshots, `0143` knowledge vectors,
  and `0144–0145` RPC grants. The already-applied database objects were
  introduced under timestamped migration records; the numbered files are
  idempotent reconciliation for future repository migration runs and must not
  be re-applied manually to the live database.
- [x] Add unit coverage for provider gates, denial, ranking, and fallback.
- [ ] Run real-Postgres, provider integration, and Playwright coverage.
- [x] Record user-approved requirements, design, task, owner, and technical
  sign-offs, 2026-12-18.
