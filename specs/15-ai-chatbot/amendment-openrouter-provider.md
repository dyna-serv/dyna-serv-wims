# Spec 15 Amendment Proposal — OpenRouter Provider and Migration Assistant

Status: Approved — Technical Lead and Product/Operations Lead approval recorded
Date: 2026-12-16

## Provider direction

Use OpenRouter as the server-side model gateway for the initial development and
pilot integration, with free model routing as the initial cost setting. The
provider and model are configuration, not application authority. Keep routing
behind a typed provider adapter so the application does not depend on a
particular model response format.

- Store the API key in server-only environment secrets, separated by
  development, staging, and production. Never expose it to client bundles.
- Pin an allowlist of suitable free model IDs or use the OpenRouter free router
  only after confirming its data-policy filtering and fallback behavior. Never
  silently route to a paid model.
- Enforce per-user limits from Spec 15 and shared global ceilings of 15 requests
  per minute and 40 per day, below the provider's free-tier limits. Failed
  provider attempts may count against the provider allowance; report rate
  limits as a retryable state and do not retry automatically.
- Set bounded timeouts, input/output token limits, concurrency limits, and
  response-schema validation. Do not blindly retry ambiguous provider requests.
- Before production, verify the selected route's retention/training policy,
  eligible providers, and data-region behavior. Do not send sensitive WIMS
  content until the route satisfies the approved data policy.

The provider choice does not approve retention of full chat transcripts. The
Spec 15 default remains redacted usage metadata only. Chatbot requests stay
read-only and cannot call migration suggestion acceptance, approval, or commit
actions.

## Migration review assistant boundary

Spec 24's proposed AI-assisted review is a separate workflow service that may
share the provider adapter, quota accounting, and safety utilities. It does not
add migration write tools to the chatbot's eight-tool registry. It receives
only the bounded data needed for an authorized migration suggestion, and all
staging decisions remain subject to Spec 24's human review and deterministic
server validation.

## Role-aware, cross-page assistant

The assistant entry point is available throughout authenticated staff and
party-facing application pages, including dashboard, reports/analytics, and
import/review screens. Its page context may improve navigation and explain
visible workflow state, but context supplied by the browser is never authority.
On every turn the server resolves the authenticated identity, all current role
assignments, the effective additive capability grants, party/flow scopes, and
RLS context. Persona wording is selected from that server-resolved context and
the allowlisted page family; tools and fields are filtered by effective grants
before model invocation. A role label in a prompt, URL, prior message, or client
payload never changes permissions. This follows `02`'s additive role contract;
the assistant does not invent an active-role selector.

The answer may be tailored to the task (for example, short scan-safe guidance
for floor users, review summaries for supervisors, configuration guidance for
administrators, and own-organization explanations for party users). These are
presentation differences only; they do not confer capabilities.

## Dashboard, reports, analytics, and RAG

Retrieval-augmented answers combine two distinct sources:

1. A versioned, approved knowledge corpus containing help content, metric/KPI
   definitions, report descriptions, and workflow guidance. Each document is
   labeled with its owner, audience/capability requirements, version, and
   source link. Retrieval filters are applied server-side before content is
   sent to the model.
2. Fresh structured projections from narrowly typed server queries for live
   dashboard/report values. Each query rechecks the current user's capability,
   party scope, and optional flow scope under RLS, and returns an `as_of`
   timestamp. The existing default-database dashboard/report loaders are not
   exposed directly to the assistant unless separately verified as
   user-scoped.

Vector similarity is not an authorization boundary. Do not build one global
embedding index over party, inventory, financial, or other protected live
records. Protected records are retrieved through authorized structured
projections; source IDs are reauthorized before links open. Financial fields
are omitted at the projection boundary without `reporting.financial_read`.
Internal `reporting.read` and party `reporting.party_read` use their separately
approved scopes. Floor users do not receive analytics tools unless their
capability grants them. Dashboard widget configuration is not an authorization
grant; tool availability is recalculated every turn.

RAG citations identify whether a statement came from approved help/metric
documentation or a live report projection and show the source and freshness.
Where the structured data disagrees with an explanatory document, current
structured records remain authoritative for operational values.

## Page and import context

- The shared assistant surface may receive a server-issued page-context key
  from an allowlist (route family and safe workflow state), not serialized page
  data or arbitrary resource IDs as authority.
- Import pages may request explanations and AI suggestions for column mapping,
  exception classification, and candidate identity ranking. The assistant
  returns typed suggestions only; parser output and human review controls stay
  in the owning import feature. Suggestion acceptance is a normal server action
  that rechecks authorization and deterministic validation.
- No model tool accepts, approves, commits, or mutates an import, migration,
  inventory, receiving, billing, or reporting record.
- Preserve scanner focus and the single-primary-action contract during active
  floor work. The assistant must not open or announce itself automatically in
  scan loops. On narrow screens it uses a full-height responsive surface; on
  office screens it uses a dismissible panel that does not obscure required
  page controls.

## User-approved floating launcher amendment (2026-12-16)

The Product Owner requested a floating, draggable launcher across authenticated
pages. The launcher is viewport-positioned rather than part of the shell header,
supports pointer/touch dragging and keyboard repositioning, clamps to the
visible content area clear of shell chrome and floor navigation, announces
movement to screen readers, and remembers its position on the current browser.
It remains closed until explicitly opened and uses a full-height mobile
assistant surface.
The free-model configuration may use OpenRouter's dedicated `openrouter/free`
router because it selects only currently available free variants. Provider
failover is permitted only for the already selected free model and only among
endpoints that pass the per-request ZDR and data-collection-denial filters.
The model itself never falls back to a different model, and paid models are
never allowed. The OpenRouter account must also be configured for ZDR Only
before `OPENROUTER_DATA_POLICY_APPROVED` is enabled.

## Interface guidance reviewed

For this cross-page assistant surface, reviewed Apple Human Interface
Guidelines for [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars),
[Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers),
and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)
on 2026-12-16. Relevant web translations: preserve the established WIMS
navigation instead of adding a competing primary destination; use a panel only
for supplemental help, adapt to a full-height view on compact layouts, keep
essential controls uncovered, and provide clear labels, focus order, keyboard
operation, and screen-reader status announcements. These are accessibility and
interaction references, not a claim of Apple-platform conformance.

Apply the repository's mobile-first floor design plan and `impeccable` Operate
guidance. This assistant is an extension of existing surfaces, not a visual
redesign of them.

## Tasks to add after approval

- [ ] Record OpenRouter environment, routing, data policy, and free-tier budget
  decisions in `specs/00-steering/revision-log.md`.
- [ ] Implement and review the server-only provider adapter, free-model
  allowlist, quota/budget behavior, and provider outage handling.
- [ ] Keep provider request/response content out of default telemetry and
  verify secret isolation across environments.
- [ ] Verify provider policy for the selected model route before sending
  production WIMS data.
- [ ] Complete the separate Spec 24 AI-assisted import review implementation
  only after that amendment is approved.

## Approval

- Technical Lead: User/System — approved in conversation, 2026-12-16
- Product/Operations Lead: User/System — approved in conversation, 2026-12-16
