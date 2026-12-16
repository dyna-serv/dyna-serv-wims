# Spec 24 Amendment Proposal — AI-Assisted Import Review

Status: Approved — Technical Lead and Product/Operations Lead approval recorded
Date: 2026-12-16

## Intent

Use an AI model to automate repetitive workbook interpretation and exception
triage while keeping all canonical writes behind deterministic validation and
explicit human approval. This amendment extends the one-time migration and
seeding workflow; it does not create a legacy synchronization service.

## Human control contract

1. The existing `ubot-vmi-v1` adapter and deterministic validators remain the
   authority for parsing, normalization, quantities, dates, matching keys,
   duplicate detection, reconciliation, and commit eligibility.
2. AI may suggest sheet/header mappings, classify an exception, rank candidate
   canonical matches from a server-provided allowlist, and explain a
   deterministic validation or reconciliation result.
3. AI output is always an untrusted suggestion. It cannot create or modify
   canonical records, resolve an exception, approve a batch, alter a validation
   result, or commit data. A person must review and explicitly accept or reject
   each suggestion before it changes the staged review state.
4. Even accepted suggestions are revalidated by deterministic server-side
   rules. A suggestion cannot clear a blocking exception unless the normal
   validation rule passes after the human's choice.
5. The administrator remains responsible for reviewing the complete
   deterministic reconciliation report and explicitly approving and committing
   the batch through the existing authorized actions.

## AI-assisted phases

| Phase | Permitted AI work | Required deterministic/human control |
|---|---|---|
| Workbook discovery | Suggest a known adapter and candidate sheet/header mappings from bounded workbook metadata and sampled cell labels | Adapter allowlist; unsupported sheets remain visible; operator confirms mappings |
| Exception review | Explain a validator-produced issue and rank only supplied candidate parties/items/locations/lots | Candidate set is server-generated and scope-checked; human selects; server reruns validation |
| Reconciliation | Explain differences already calculated by the deterministic reconciliation engine | AI cannot calculate or change totals; report values and commit gate remain deterministic |
| Commit | None | Existing explicit administrator approval and atomic/idempotent commit only |

AI is not used to infer missing owners, item codes, lot identities, quantities,
dates, rates, or historical movements. It is not used to turn reference-only
workbook sheets into live transactions.

This review pattern applies to the supported import surfaces where their owning
specs permit the relevant suggestion: UBoT data migration, CIPL receiving,
DRA pick-list requests, and bulk item enrollment. The separate Opening Stock
importer was removed by Product Owner decision on 2026-12-16; opening balances
use the UBoT migration. Do not restore a parallel opening-stock path. Each
supported surface may expose only suggestions that fit its own source authority
and review contract. AI does not replace a parser, matching rule, receiving
command, pick-list command, or enrollment action.

Bulk item enrollment currently commits directly after parsing, so its approved
AI integration adds a pre-commit review stage: show the parsed rows and
deterministic validation results, optionally show AI suggestions for header or
category mapping from bounded input and server-provided category candidates,
and require the operator to review and explicitly confirm before the existing
server-side enrollment command runs. The confirmation action reparses the
source, rechecks authorization, duplicates, and field constraints. No model
output is written as canonical item data without that human review.

The assistant entry point is available across authenticated pages and uses a
server-allowlisted page-family context. It may explain the current import's
visible errors and propose corrections, but it does not receive arbitrary
client-provided row payloads or resource identifiers as authority. Existing
imports retain their own row selection, review, and submit controls.

## Data and provider boundary

- All calls are server-side through the approved provider adapter; provider
  credentials are never sent to the browser.
- Send only the minimum bounded data needed for the current suggestion. Do not
  send the original workbook, entire sheets, contact details, unrestricted
  source rows, credentials, or unrelated migration batches.
- Raw workbook values and AI prompts/responses are not copied into application
  logs. Persist only the suggestion needed for review, its source coordinates,
  model/provider identifier, prompt/schema version, timestamp, and the human
  decision. Apply the approved permanent retention policy to migration source
  evidence; the AI suggestion must not expand who can access that evidence.
- Before production use, record the selected model/provider, provider data
  retention/training settings, routing/region, environment separation, outage
  behavior, and free-tier quota policy in the Spec 15 provider decision and
  steering revision log. A free endpoint is not presumed to have a uniform
  retention policy across providers.
- Provider failure or exhausted quota falls back to the existing manual review
  workflow. It never blocks deterministic staging or changes batch status.
- A user may complete an import entirely through its existing deterministic
  and manual review path when AI is disabled, unavailable, or not permitted by
  the configured provider data policy.

## Audit and review

For each suggestion, retain the batch/source row reference, suggestion type,
bounded candidate identifiers, result, model/provider and schema version,
created timestamp, and accepting/rejecting actor and timestamp. Do not retain
chain-of-thought or hidden prompts. A reviewer can see that a value was
AI-suggested and the evidence used to propose it. AI suggestions do not count as
approval or as migration audit facts.

## Acceptance criteria

- The same workbook produces the same deterministic parse, validation, and
  reconciliation results with AI enabled, unavailable, or disabled.
- AI cannot invoke migration write actions or access canonical data outside the
  current administrator's authorized, server-produced candidate set.
- Every accepted suggestion is attributed to a human and passes server-side
  validation before it affects staged review state.
- No batch reaches `approved` or `committed` solely because of model output.
- Provider timeout, malformed output, quota exhaustion, or outage leaves the
  batch reviewable through the existing manual workflow.
- Tests prove prompt-injection text in workbook cells cannot change the allowed
  task or candidate set, and cannot bypass explicit review.
- The same import has the same deterministic parser, validation, and commit
  behavior with AI enabled or disabled; no AI-only path can approve or write.
- Bulk item enrollment shows the parsed rows and validation results before
  commit, requires explicit confirmation, and revalidates the uploaded source
  and all rows server-side at confirmation.

## Approval

- Technical Lead: User/System — approved in conversation, 2026-12-16
- Product/Operations Lead: User/System — approved in conversation, 2026-12-16
