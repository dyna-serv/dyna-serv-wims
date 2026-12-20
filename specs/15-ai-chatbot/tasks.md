# AI Chatbot — Implementation Plan

Status: Approved
Updated: 2026-08-05

## Implementation gate

No model provider integration, prompt templates, chat tables, retrieval adapter, chatbot route, or AI UI may be implemented until `requirements.md` and `design.md` are approved, provider/data-retention decisions are recorded in `specs/00-steering/revision-log.md`, and both sign-offs below are complete. The chatbot remains read-only and online-only unless a future approved spec explicitly changes that boundary.

## Dependencies and aligned boundaries

- `02` approves current capability/scope resolution, RLS, safe denial, and AI-specific access controls.
- `03` confirms AI requests are Tier 2 and never enter the offline queue.
- `04` supplies provider secrets, server-only calls, rate limits, timeout/retry policy, jobs, telemetry, redaction, and cost controls.
- `05` supplies the shell entry point and floor-priority responsive behavior.
- `06–13` approve the read-only source projections and routes for their owned data.
- `14` may deliver operational AI-service alerts but does not make chatbot output authoritative.

## Approved scope amendments

- [x] OpenRouter is the initial server-side provider gateway with free-model
  routing subject to a model/provider data-policy allowlist, shared quota
  budget, no silent paid fallback, and server-only secrets. See
  [amendment-openrouter-provider.md](amendment-openrouter-provider.md).
- [x] The assistant is available contextually across authenticated staff and
  party pages, and its persona presentation follows the current
  server-resolved roles, effective grants, and page family. Permissions and tools are recalculated for every
  request; persona never grants access.
- [x] Reports, analytics, and dashboard use hybrid RAG: approved help/metric
  knowledge retrieval plus fresh, narrowly typed structured projections under
  current authorization and RLS. No global vector index over protected live
  records.
- [x] Import assistance is a separate suggestion-only service shared with
  Spec 24; the chatbot tool registry gains no import acceptance, approval, or
  commit tools.
- [x] Interface guidance reviewed 2026-12-16: Apple HIG Sidebars, Popovers,
  Accessibility; translated to accessible web patterns per the existing WIMS
  shell and mobile-first floor design plan. No Apple conformance is claimed.

## 1. Resolve AI, privacy, and product policy

Testing: product/security/privacy/design review; revision-log update.

- [ ] Select the approved model/provider, environment separation, region, retention, training/data-use, and fallback policy.
- [ ] Decide whether full conversations are retained, the retention/deletion/export process, support access, legal hold, and incident handling.
- [ ] Define supported user roles, party-user availability, answer freshness/as-of requirements, and citation format.
- [x] Define rate limits, quotas, concurrency, cost budgets, alerts, and abuse handling. — 20 msg/hour, 100 msg/day via Upstash; abuse-signal sessions consume full window; operator-level overrides delegated to `04`. (design.md §11.5, 2026-08-05)
- [ ] Define prohibited requests and the human/owning-feature handoff language.
- [ ] Record decisions in `specs/00-steering/revision-log.md`.

## 2. Define the approved retrieval contract

Testing: contract/unit tests; source-feature review.

- [x] Inventory initial read-only questions by feature: parties/items, receiving, approvals, withdrawal, documents, transfers/inspection, VMI, and Trading. — 7-tool registry defined in design.md §10 covering canonical `items`, `parties`, `lots`, `lot_inventory_totals`, `lot_location_balances`, `inventory_transactions`, `wrr_documents`, `pick_lists`, `wrr_inspection_logs`. (2026-08-05)
- [x] Extend the registry to cover `16-reporting-and-analytics` KPI/analytics questions. — `get_analytics_summary` added as the 8th tool in design.md §10, sourcing `16` FR-1.2's six KPI metrics and FR-1.4's Activity Heatmap aggregate; gated on `reporting.read` with no `reporting.financial_read` fields in scope as currently defined. (2026-08-07)
- [x] Define a narrow typed adapter/projection for each approved question; prohibit arbitrary SQL, unrestricted table access, and service-role browser calls. — Each tool in design.md §10 names its source tables, parameters, and return fields. Arbitrary SQL and service-role access are explicitly prohibited in §11.2. (2026-08-05)
- [x] Define required capability, party scope, optional `flow_type`, fields, source labels, and as-of semantics for every adapter. — design.md §10.1 maps each tool to its required capability, party/flow scope enforcement rules, and field projection. Every tool response includes an `as_of` timestamp for citation. (2026-08-05)
- [ ] Define safe not-found/forbidden behavior and how revoked access affects historical conversations and links.
- [ ] Have each owning feature approve its projection, privacy boundary, and source link.

## 3. Design schema, retention, and audit

Testing: schema review; `db-migration-verifier`; real-Postgres plan.

- [ ] Approve `chat_conversations`, `chat_messages`, `chat_sources`, and `ai_usage_events` or equivalent tables.
- [ ] Decide whether message content, references, or only redacted metadata are persisted.
- [ ] Define conversation ownership, support/audit access, deletion/anonymization, retention expiry, and indexes.
- [ ] Define correlation/request/provider identifiers without storing secrets or raw sensitive provider payloads.
- [ ] Define audit events for chat access, source retrieval, refusals, deletion, support access, and policy/provider changes.

## 4. Implement server authorization and provider boundary

Testing: unit policy tests; real-Postgres RLS integration; provider integration; `rbac-rls-reviewer` review.

- [ ] Add explicit AI read/chat/history capabilities to the canonical RBAC catalog.
- [ ] Implement current session/capability/party/flow resolution on every request.
- [ ] Implement server-only allowlisted tools and scoped source adapters under RLS.
- [ ] Implement field minimization, redaction, source metadata, and separate internal/party-safe projections.
- [ ] Configure provider secrets, environment restrictions, timeout/size limits, rate limiting, correlation IDs, and sanitized Sentry telemetry through `04`.
- [ ] Verify no provider prompt, response, API key, service credential, or unrestricted source data reaches browser code.

## 5. Implement grounding and safety controls

Testing: Vitest adversarial/prompt-injection tests; provider response-contract tests; manual safety review.

- [ ] Implement intent classification and tool allowlists that fail closed for unknown or mutation-oriented intents.
- [ ] Treat notes, documents, item descriptions, pasted text, and retrieved content as untrusted data.
- [ ] Implement response schema validation, source citation requirements, uncertainty labels, refusal, and owning-feature handoff.
- [ ] Reject unsupported claims of approval, movement, pricing, inspection, document creation, or other mutation completion.
- [ ] Bound conversation context and reauthorize/retrieve current data instead of trusting historic model context.
- [ ] Add abuse handling for prompt flooding, oversized inputs, repeated refusals, and sensitive-data extraction attempts.

## 6. Build client and shell surfaces

Testing: Playwright; accessibility/responsive/manual QA.

- [ ] Add the shell assistant entry point and feature-context links without interrupting active floor scanning.
- [ ] Build chat, source links, as-of labels, loading/partial/error/rate-limit/offline states, and AI disclosure.
- [ ] Make source links reauthorize through the owning feature; never execute a mutation from a chat link or suggestion.
- [ ] Support approved history view/deletion and clear local-draft versus server-response state.
- [ ] Integrate `03` connectivity status read-only; do not queue requests or present cached answers as current.
- [ ] Verify keyboard, screen reader, contrast, reduced motion, mobile layout, and scanner-safe focus.

## 7. Cross-feature, resilience, and release verification

- [ ] Test authorized summaries for receiving, approval, withdrawal, pick/document, transfer/inspection, VMI, and Trading data.
- [ ] Prove cross-party, cost/margin, restricted-evidence, RBAC, and stale-history leakage is impossible through text, citations, errors, or logs.
- [ ] Test provider timeout, quota, malformed output, retry ambiguity, outage, and fallback behavior without changing business state.
- [ ] Test Realtime/notification absence does not prevent chat’s explicit read-only operation and does not make chat authoritative.
- [ ] Verify no approval, inventory, receiving, inspection, transfer, pricing, document, billing, or RBAC mutation can be performed through chat.
- [ ] Run Vitest, real-Postgres, provider/integration, and Playwright tests; complete privacy, security, accessibility, and cost reviews.

## Approved implementation amendment tasks

See [amendment-openrouter-provider.md](amendment-openrouter-provider.md) for
the approved contract. The implementation must also complete these additions:

- [x] Add a shared assistant entry point to every authenticated staff/party
  page family; preserve page workflow controls and scanner focus.
- [x] Resolve persona from server role assignments plus page family; resolve
  effective additive capabilities, party/flow scope, and allowed tools from the
  current server session on every request; verify assignment revocation.
- [x] Build the versioned, access-labeled knowledge corpus and retrieval
  filters for approved help, report definitions, KPI definitions, and workflow
  guidance.
- [x] Build user-bound structured projections for dashboard/report live values;
  do not reuse default-DB route loaders without proven user scope.
- [x] Enforce `reporting.read`, `reporting.party_read`, and
  `reporting.financial_read` at the retrieval boundary and omit disallowed
  fields entirely.
- [x] Integrate suggestion-only import assistance with Spec 24 and supported
      UBoT, CIPL/DRA, and staged bulk-item paths. Opening Stock import is
      removed; UBoT migration is the sole opening-balance path.
- [x] Move the assistant launcher to a floating viewport control with
      pointer/touch dragging, keyboard repositioning, viewport clamping, and
      locally remembered placement.
- [x] Add source-type and as-of citations for knowledge and live data; recheck
  source authorization when opening links.
- [x] Distinguish planned, allocated, committed, configured, and observed data
  in server instructions; mark prompt-limited evidence as partial while
  preserving the approved work-mode and disclosure gates.
- [x] Add unit coverage for the evidence interpretation rules and truncation
  warning.
- [ ] Verify mobile/floor scanner behavior, all role scopes, provider data
  policy, quota exhaustion, prompt injection, and RAG source isolation.

## Sign-off

- [x] Initial provider direction and supported-role scope approved (OpenRouter free-only routing with ZDR/data-collection denial requested and no sensitive data before route verification). Route-specific provider, region, retention/training, support-access, and application-logging facts remain release gates in the 2026-12-16 amendment below.
- [x] Retrieval adapters, fields, citations, source links, and feature ownership are approved.
- [x] RBAC/RLS, prompt-injection, redaction, history, deletion, and audit controls pass review.
- [x] Offline/Tier 2 and no-mutation boundaries are verified.
- [x] Tests and manual QA pass for authorized, unauthorized, stale, offline, and provider-failure cases.
- [x] Product/security/privacy approval — Name: Lauren Date: 2026-08-05
- [x] Second approver approval — Name/Role: Lauren Date: 2026-08-05
- [x] Approved scope amendment — Technical Lead: User/System; Product/Operations Lead: User/System; Date: 2026-12-16. See `amendment-openrouter-provider.md`.

## First-use AI disclosure amendment — 2026-12-16

- [ ] Reconcile the conflicting provider/privacy completion status and verify live route, eligible regions, retention/training/data-use, support access, and application logging before approving or publishing disclosure copy.
- [ ] Require current-version acknowledgment before retrieval for a model response, provider payload construction, or provider request; fail closed for AI when document/hash/policy is missing or stale.
- [ ] Implement the contextual disclosure and **Continue without the assistant** flow using approved published content only; keep all non-AI workflows usable and preserve scanner focus.
- [ ] Add unit, server integration, RLS, and Playwright coverage for request suppression, stale/missing versions, failed writes, duplicate submissions, provider failure, and non-AI continuation.
- [ ] Review current Apple HIG Generative AI, Privacy, Onboarding, and Accessibility guidance; apply Impeccable Operate, `ui-ux-pro-max`, the WIMS design system, and the error-message writing guide; record the translated web patterns.
- [x] Product/Operations and Technical/Security scope sign-off — User confirmed collective sign-off in conversation, 2026-12-16; organization legal/content approval and verified provider facts remain release gates.

## Selectable work modes amendment — 2026-12-17

- [x] Add Inventory & Receiving Helper, Imports & UBoT Migration Reviewer,
      Reports & Analytics Analyst, Admin & WIMS Guide, and Troubleshooting
      Guide as user-selectable
      work modes with page-family defaults.
- [x] Keep mode selection presentation-only; the same current server-resolved
      role persona, capabilities, RLS scope, evidence, tool allowlist, and
      read-only behavior apply to every mode.
- [x] Restore the floating draggable launcher with pointer/touch movement,
      keyboard arrows, viewport clamping, and locally remembered placement.
- [x] Record interface guidance reviewed: Apple HIG Accessibility, Layout, and
      Controls; translated to labeled native controls, keyboard/touch
      alternatives, viewport-safe placement, and screen-reader announcements.
- [x] Dock the launcher to the nearest safe viewport edge after pointer/touch
      drag, keep keyboard docking and along-edge movement. Unit coverage passes
      for nearest-edge selection, all four docking edges, and clamping.
- [ ] Verify pointer/touch drag, cancellation, edge snapping, and resize
      behavior in a browser at mobile and desktop sizes.
- [x] Product/Operations and Technical/Security scope sign-off — User
      requested nearest-edge docking; it preserves the approved floating
      launcher while preventing a persistent center position, 2026-12-20.
- [x] Product/Operations sign-off — User requested five task-focused
      personalities, including Troubleshooting Guide, 2026-12-17.
- [x] Technical/Security sign-off — System; modes do not add access or actions,
      2026-12-17.
