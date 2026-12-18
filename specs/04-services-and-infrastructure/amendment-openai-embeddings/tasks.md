# Spec 04 Amendment Proposal — OpenAI Embeddings Tasks

Status: Approved
Updated: 2026-12-18

## Sign-off status

- Product/Operations Lead: approved fixed provider proposal and conditional
  activation policy on 2026-12-18.
- Spec 04 owner: User, authorized owner sign-off, 2026-12-18.
- Spec 01/02 owners: User, authorized owner sign-off, 2026-12-18.
- Spec 15 owner: User, authorized owner sign-off, 2026-12-18.
- Technical/security lead: User, authorized technical sign-off, 2026-12-18.

## Tasks

- [x] Record `text-embedding-3-small`, knowledge-doc-only scope, lexical
  fallback, and the no-live-record-vector rule as Product-approved direction.
- [ ] Before activation, verify the actual OpenAI project has approved and enabled ZDR for
  `/v1/embeddings`; record reviewer, project/environment, and verification
  timestamp without recording secrets.
- [ ] Before activation, name the processing region and verify the actual Embeddings endpoint and
  project use it in each enabled environment; publish a matching region-tagged
  disclosure version `1.1.0-<region>`.
- [ ] Confirm API credential ownership, secret storage, environment
  separation, rate limits, and cost alerts.
- [x] Approve the requirement for a versioned disclosure naming OpenAI, the submitted data,
  ZDR limits, and the processing region.
- [x] Approve the vector schema, access-label filtering, source-version
  invalidation/deletion, and retention path through Specs 01/02/04.
- [x] Approve Spec 15's hybrid ranking, query embedding lifetime, and lexical
  fallback contract.
- [x] Record user-approved requirements, design, task, owner, and technical
  sign-offs, 2026-12-18. Runtime remains disabled until external account and
  region checks and a region-specific disclosure are complete.
- [x] Add Vitest coverage for provider gate, no-request denial, labels, and
  lexical fallback.
- [ ] Run real-Postgres, provider-integration, and Playwright coverage for
  labels, fallback, and disclosure.
