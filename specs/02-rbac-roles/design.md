# RBAC & Roles — Design

## Arbitrary custom roles amendment (2026-10-27)

Custom roles use the existing `roles`, `permissions`, `role_permissions`, and
`user_roles` tables. A custom role may grant any supported canonical resource,
action, and scope-kind combination across modules. Saving a role replaces its
grants transactionally: stale `role_permissions` rows are removed and the
submitted canonical grants are inserted. System roles remain immutable through
the runtime administration surface. Effective access is the additive union of
active assigned roles, with no explicit deny grants.

Role and assignment mutations require administrator authorization, validate
permission identifiers server-side, and append an audit event. UI permission
labels are not authorization identifiers; server actions and RLS remain
authoritative.

Status: Approved
Updated: 2026-10-22 — Organization / Inventory Model authorization amendment approved

Depends on:

- `specs/00-steering/tech.md`
- `specs/00-steering/structure.md`
- `specs/00-steering/ui-ux-design-plan.md`
- `specs/00-steering/testing.md`
- `specs/01-core-data-model/requirements.md`
- `specs/01-core-data-model/design.md`
- `specs/02-rbac-roles/requirements.md`
- `specs/03-offline-mode-and-client-storage/` for sync-time authorization integration
- `specs/04-services-and-infrastructure/` for Supabase Auth, email, rate limits, and monitoring
- `specs/05-ui-shell-and-navigation/` for protected route groups and navigation

## 1. Design summary

RBAC uses fixed system roles backed by centrally defined capabilities. Users may hold multiple active roles; grants combine additively, and all ungranted access is denied. Party users also require explicit party scope, optionally narrowed by `flow_type`.

Supabase Auth owns identity and sessions. PostgreSQL owns profiles, roles, capabilities, assignments, party scopes, and durable security events. Every protected request resolves current authorization data from PostgreSQL. The result is memoized only within that request, so deactivation or revocation takes effect on the next protected request.

Authorization is enforced in three layers:

1. The UI hides or disables unavailable actions for clarity.
2. Server code calls a shared capability-and-scope guard.
3. PostgreSQL RLS independently enforces row access using the authenticated user's identity and current database assignments.

The UI layer is not a security boundary. Middleware is an authentication convenience, not a replacement for server checks or RLS.

## 2. Foundational dependencies and touched tables

### 2.1 Foundational specs

- `01-core-data-model` supplies canonical business entities and the party/flow relationships used by RLS.
- `03-offline-mode-and-client-storage` must re-authorize queued Tier 1 operations during sync.
- `04-services-and-infrastructure` supplies Auth administration, private email delivery, Upstash rate limiting, Sentry, and deployment configuration.
- `05-ui-shell-and-navigation` consumes the effective capability set to build protected navigation.

### 2.2 Tables from `01-core-data-model`

This feature does not redefine the following tables. It references or protects them:

| Table | RBAC use |
|---|---|
| `parties` | Canonical target of party-scope assignments and admin party selector. |
| `party_roles` | Read only for business classification; never used as an application-user role table. |
| `items` | Protected master data; party visibility must be derived from an approved related record rather than broad catalog access. |
| `item_categories` | Protected reference/master data according to the consuming capability. |
| `locations` | Operational warehouse data protected by capabilities; no `warehouse_id` scope. |
| `lots` | Party/flow-scoped inventory through `owner_party_id` and `flow_type` where those fields represent the requesting party. |
| `wrr_documents` | Party/flow-scoped inbound documents through `vendor_party_id` and `flow_type`. |
| `wrr_items` | Inherits scope from its parent `wrr_documents` record. |
| `wrr_inspection_logs` | Inherits WRR/vendor scope and has stricter evidence-file access. |
| `inventory_transactions` | Operational ledger; party visibility is derived through its related lot or source document. |
| `pick_lists` | Party/flow-scoped outbound documents through `customer_party_id` and `flow_type`. |
| `pick_list_items` | Inherits scope from its parent `pick_lists` record. |
| `forex_rates` | Read/manage access is capability-based and not party-scoped. |
| `wrr_advance_notices` | **Schema amendment (2026-08-06), not yet through `db-migration-verifier`.** Party/flow-scoped inbound pre-label record through `party_id`, gated additionally by the caller's `party_roles`; see §3.2/§7.4. |

The final RLS policy for each table is delivered with the feature that finalizes that table's business relationship. RBAC supplies shared policy helpers and the default-deny contract. A downstream spec must not expose a table until its party/resource scope path is explicit and tested.

## 3. Authorization model

### 3.1 System roles

| Role key | Purpose | Scope behavior |
|---|---|---|
| `warehouse_staff` | Floor and operational work. | Operational/global within the one warehouse, limited by granted workflow capabilities. |
| `supervisor` | Oversight and selected workflow approvals. | Operational/global; approval capabilities remain separate per workflow. |
| `administrator` | User/access administration, master configuration, and global audit oversight. | Global for explicitly granted admin capabilities; still evaluated by RLS. |
| `party_user` | Scoped party self-service. | Requires active `user_party_scopes`; no implicit scope from email or role alone. |

The role catalog is seeded by migration. `is_system = true` roles cannot be deleted or edited through the v1 UI. Feature code never branches on these role keys; it checks capabilities.

### 3.2 Capability model

A grant is represented as:

```text
resource + action + scope_kind
```

Initial scope kinds:

| Scope kind | Meaning |
|---|---|
| `global` | Capability applies across the single warehouse, subject to row policy and business-state checks. |
| `assigned_party` | Capability applies only when the row matches an active `user_party_scopes` assignment. |

`user_party_scopes.flow_type` further narrows `assigned_party`. A null `flow_type` means all *externally applicable* flows for that assigned party — this explicitly excludes `'supplies'`, never all three `flow_type` values. This exclusion is not prose intent alone; it is enforced at the mechanism level by two independent layers so no single implementation slip exposes Supplies data:

1. `has_party_scope(party_id, flow_type)` (§7.2) never treats a null-`flow_type` assignment row as matching `flow_type = 'supplies'`. Its match logic is `requested_flow_type = assignment.flow_type OR (assignment.flow_type IS NULL AND requested_flow_type <> 'supplies')`, not a bare null-means-wildcard check.
2. `can_access_party_resource` (§7.2) independently hard-blocks any `assigned_party`-scope-kind capability check where the target row's `flow_type = 'supplies'`, regardless of what `has_party_scope` alone would return. This is a second, redundant gate — not a restatement of the first.

Per requirements.md §3.4 and acceptance criterion #7, `party_user` grants never expose internal Supplies data in v1. Consequently, every RBAC-owned and downstream capability that touches a `flow_type`-partitioned resource for Supplies MUST be modeled with `scope_kind = 'global'` in the canonical capability catalog (§3.2), never `assigned_party` — `assigned_party` scope is defined to be flow-restricted to VMI/Trading only, and Supplies access is granted exclusively through operational roles (`warehouse_staff`, `supervisor`, `administrator`), never through `user_party_scopes`.

Initial RBAC-owned capability identifiers:

| Resource | Actions | Default role |
|---|---|---|
| `users` | `read`, `invite`, `activate`, `deactivate` | `administrator` |
| `access_assignments` | `read`, `grant`, `revoke` | `administrator` |
| `party_scopes` | `read`, `grant`, `revoke` | `administrator` |
| `security_events` | `read` | `administrator` |
| `audit_log` | `read` | `supervisor`, `administrator` |

The following operational capability catalog defines stable resource identifiers and the action vocabulary for first-wave feature domains (2026-08-05). Downstream specs confirm or extend actions within each resource; they do not rename these resource keys. Where the same resource permits both `global` and `assigned_party` scope kinds, both rows are listed. The full `role_permissions` seed data is derived from this table.

| Resource | Actions | Scope kind | Default role(s) |
|---|---|---|---|
| `receiving` | `view`, `scan`, `confirm` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `inspection` | `perform` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `inspection` | `resolve` | `global` | `supervisor`, `administrator` |
| `inventory` | `read` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `inventory` | `manage` | `global` | `administrator` |
| `locations` | `read` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `locations` | `manage` | `global` | `administrator` |
| `pick_list` | `generate`, `execute`, `read` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `pick_list` | `loose_unit_override` | `global` | `supervisor`, `administrator` |
| `pick_list` | `read` | `assigned_party` | `party_user` |
| `fifo_override` | `request` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `fifo_override` | `approve` | `global` | `supervisor`, `administrator` |
| `dispatch` | `read`, `execute` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `transfers` | `read`, `request`, `execute` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `documents` | `read`, `generate`, `download` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `documents` | `read` | `assigned_party` | `party_user` |
| `wrr_documents` | `read` | `assigned_party` | `party_user` |
| `lots` | `read` | `assigned_party` | `party_user` |
| `lot_location_balances` | `read` | `assigned_party` | `party_user` |
| `vmi_statements` | `read` | `assigned_party` | `party_user` |
| `reporting` | `read`, `export` | `global` | `supervisor`, `administrator` |
| `reporting` | `financial_read` | `global` | `supervisor`, `administrator` |
| `reporting` | `read` | `assigned_party` | `party_user` |
| `parties` | `read` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `parties` | `manage` | `global` | `administrator` |
| `items` | `read` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `items` | `manage` | `global` | `administrator` |
| `forex_rates` | `read` | `global` | `supervisor`, `administrator` |
| `forex_rates` | `manage` | `global` | `administrator` |
| `notifications` | `read` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `notifications` | `read` | `assigned_party` | `party_user` |
| `notifications` | `update_state` | `global` | `warehouse_staff`, `supervisor`, `administrator` |
| `notifications` | `update_state` | `assigned_party` | `party_user` |
| `notifications` | `manage_preferences` | `global` | `warehouse_staff`, `supervisor`, `administrator`, `party_user` |
| `notifications` | `manage_rules` | `global` | `administrator` |
| `notifications` | `read_diagnostics` | `global` | `supervisor`, `administrator` |
| `shipment_labels` | `generate` | `assigned_party` | `party_user` |
| `audit_log` | `read` | `global` | `supervisor`, `administrator` |

**Amendment (2026-08-17)**: `administrator` added to the `receiving`, `inspection`, `pick_list` (global row), `fifo_override`, `dispatch`, and `transfers` rows above. These were the only operational resource rows in this catalog where `administrator` didn't already accompany `supervisor` — every other row (`inventory`, `locations`, `documents`, `reporting`, `parties`, `items`, `forex_rates`, `notifications`, `audit_log`) already grants both. PO decision: administrator oversees the whole system and should have full operational visibility and action parity with supervisor, not just admin/config/audit capabilities — the original omission had no stated separation-of-duties rationale elsewhere in this document (unlike, e.g., §3.4's self-approval prohibition, which is explicit). The self-approval prohibition itself is unaffected — it is a requester-!= -approver check independent of role, so it continues to apply when the approver happens to hold the `administrator` role. Seeded via `supabase/migrations/0027_administrator_operational_capabilities.sql`, additive to `0005_rbac_constraints_and_seed.sql` rather than editing it in place. See `revision-log.md`.

**Schema amendment (2026-08-06)**: `shipment_labels.generate` originates from `22-parties-portal` requirements.md R11 (supplier-initiated barcode pre-labeling of inbound dispatches) — a party in the inbound-supplying role generates a pre-arrival label for their own outbound shipment. Like every other row in this table, `shipment_labels.generate` is `assigned_party`-scoped only — the base capability model grants nothing beyond the caller's own `party_id`. But the actual RLS policy for the one write this capability gates (§7.4's `wrr_advance_notices` pattern) layers an *additional* business-rule condition on top: the caller's party must also hold a `party_roles` row with `role IN ('vendor', 'supplier')`, because `assigned_party` scope alone does not distinguish an inbound-supplying party from an outbound-receiving one within the same `flow_type` (a Trading `customer`/`end_customer` and a Trading `vendor`/`supplier` are both merely "assigned" to the same party record's Trading scope). This is framed the same way §3.4's self-approval prohibition is framed: a capability constraint layered on top of the base authorization model, not a new `scope_kind`.

**Fixed 2026-08-06, `rbac-rls-reviewer` finding B**: a party-level `EXISTS (... role IN ('vendor','supplier'))` check alone is insufficient — it asks "does this party hold a vendor/supplier role *anywhere*," not "is this user's specific relationship the vendor/supplier one." A hybrid party `P` holding both `'customer'` and `'vendor'` roles would incorrectly pass this gate for a user whose actual relationship to `P` is purely as a Trading customer. The gate is corrected to require the party hold **zero** `customer`/`end_customer` roles in addition to holding a `vendor`/`supplier` role — see §7.4's rewritten `wrr_advance_notices` pattern. Consistent with this repo's established pattern of treating rare edge cases as out-of-scope-for-now rather than building new per-relationship-scoped schema (the same reasoning already used for the brand-new-item chicken-and-egg resolution in `22` requirements.md §7 item 6), a genuinely hybrid party (holding both an inbound-supplying and a customer-facing role simultaneously) is **not eligible for this feature in v1**. If this scenario arises operationally, it must be resolved administratively — splitting the party into separate records, or handling the label request manually through back office — not through new RBAC machinery.

**Catalog addition (2026-08-06)**: `vmi_statements.read` (`assigned_party`) originates from `22-parties-portal` requirements.md R4.4 — a VMI party user viewing/downloading their own issued `vmi_billing_statement` records and `vmi_credit_notes` status. It covers reads of both tables, scoped to the statement's/note's own `party_id` column (see §7.4's pattern). No mutation action is granted at any scope — both tables remain `12-vmi-billing`'s exclusively server-generated domain.

**Catalog addition (2026-08-06)**: `reporting` | `read` | `assigned_party` | `party_user` originates from `22-parties-portal` requirements.md R10.6 (party-scoped VMI/Trading analytics, mirroring `16-reporting-and-analytics` FR-5/FR-6/AC-5's own assumption that a party user can reach analytics). This row coexists with the existing `global`-scope `reporting` row above, the same pattern already used for `pick_list.read`/`documents.read`/`notifications.read`, each of which has both a `global` row (internal staff) and an `assigned_party` row (`party_user`). No new RLS predicate is required at the table level for this grant: `16`'s party-scoped analytics queries read from `lot_location_balances`, `pick_lists`, and `items` (via `party_visible_items`), all three already governed by the party-scoped RLS patterns defined in §7.4 for other capabilities (the VMI `lot_location_balances` pattern, the Trading `pick_lists` pattern, the `party_visible_items` view). `reporting.read` (`assigned_party`) functions purely as a server-side authorization gate confirming the caller may reach the party-scoped analytics surface at all — layered on top of those already-enforced table policies, not a new RLS mechanism of its own.

`inspection.resolve` is intentionally `supervisor`-only: resolution determines disposition of held stock (accept, quarantine, return) and must not be exercised by the same floor worker who performed the scan, maintaining a two-person separation for high-stakes inventory outcomes. `inspection.perform` remains available to `warehouse_staff` for the physical scan and evidence capture step.

`reporting.read` and `reporting.export` are not granted to `warehouse_staff` because the reporting surface aggregates cross-party inventory metrics, pricing, and CBM data; floor workers have no business need for that aggregate view and the exposure would violate the principle of least privilege.

`reporting.financial_read` is a separate global capability for approved revenue, cost, profit, margin, and price-reference projections. It is granted to `supervisor` and `administrator`, and to no `warehouse_staff` or `party_user` role. The server and PostgreSQL RLS/view boundary MUST evaluate this capability before selecting financial columns; an absent grant removes those columns from the result rather than returning null placeholders. UI hiding is only a presentation aid and is not an authorization boundary.

**Catalog addition (2026-08-08)**: `wrr_documents.read`, `lots.read`, and `lot_location_balances.read` (all `assigned_party`) originate from `02`'s own §7.4 core-resource policy patterns, not from a new feature request — neither `07-incoming-receiving` nor `11-transfer-and-inspection` has separately defined these as requirements.md operations. §7.4's existing party-read patterns for `wrr_documents` (via `vendor_party_id`/`flow_type`), the VMI branch of `lots` (via `owner_party_id`/`'vmi'`), and `lot_location_balances` (via the one-hop join to `lots.owner_party_id`/`'vmi'`) all call `can_access_party_resource` with exactly these resource/action strings, and §7.4's own rule that "every pattern below MUST call `can_access_party_resource` ... as the RLS predicate" cannot actually function without the corresponding `permissions` rows existing for `has_permission`/`can_access_party_resource` to resolve against. This addition completes `02`'s own already-approved §7.4 policy text so it is executable; it confers no capability beyond what §7.4 already described, and is not a new grant to any role beyond `party_user` at `assigned_party` scope, matching every other row in this table.

**Catalog addition (2026-08-09):** `notifications.manage_preferences`/
`manage_rules`/`read_diagnostics`/`update_state` originate from
`14-notifications-and-alerts` requirements.md R6.1 and tasks.md Task Group
3's "add notification read/read-state/preferences/operations capabilities
to the canonical RBAC catalog" item. `notifications.read` itself is not
new at either scope — both the `global` row (`warehouse_staff`/
`supervisor`/`administrator`; staff aren't party-bound, and several
`R1-A` operational alerts are not party-scoped events) and the
`assigned_party` row (`party_user`, who must see only notifications tied
to their own party per design.md §5's authorization intersection) already
existed in this catalog before this amendment — this entry is listed here
only for traceability, not as a change. `update_state` (marking a
notification read/acknowledged/dismissed) mirrors `read`'s own scope
split: `global` for `warehouse_staff`/`supervisor`/`administrator`,
`assigned_party` for `party_user` — a recipient can only ever mutate their
own notification row (enforced by the query layer's/RLS's
`recipient_user_id = auth.uid()` predicate, the actual row-level boundary;
the capability grant only gates whether the mutation surface is reachable
at all). `manage_preferences` uses `global` scope kind with an
application/RLS-layer `user_id = auth.uid()` restriction, since a user
manages only their own preferences regardless of party scope, the same
self-row pattern already used for `user_profiles`.

Names are added to this canonical catalog only when the owning feature's requirements define the operation; the table above covers operations whose business meaning is stable from the revision-plan scope.

### 3.3 Effective authorization

For an active user:

```text
effective grants = union(active role assignments -> active role capability grants)
effective party scope = active user-party-flow assignments
```

There are no explicit denies. A request is permitted only when:

1. The user profile is active.
2. An active role grant contains the requested resource/action.
3. The grant's scope kind is satisfied.
4. The target row meets its resource/business-state rules.
5. RLS permits the database operation.

### 3.4 Self-approval prohibition

A user who is recorded as the **requester** of a specific approval target — the user whose action caused an approval request to be created, identified by `requester_user_id` on the approval record — is prohibited from exercising any approval capability against that same target, regardless of what approval capabilities they hold.

This rule applies to every approval resource type defined under this spec. For the initial `fifo_override.approve` capability: when the approval command is invoked, the server MUST verify that the approval request's `requester_user_id` does not equal the invoking user's `auth.uid()` before allowing the operation. This check is a server-side authorization requirement, not merely a UI constraint, and must be enforced independently of whether the UI hides the approve button for self-requested items.

The self-approval prohibition is not modeled as a separate RLS policy because RLS cannot efficiently express "you may approve this row unless you are the one who created it given a join to the approval record" within the normal policy evaluation path. It is enforced by the approval-command server logic (owned by `09-approval-queue`) and re-applied during sync re-authorization for any offline-queued approval operations. The RBAC spec owns this rule as a capability constraint; `09` owns the state machine that implements it.

## 4. RBAC data model

All names below are proposed by this feature and must be reconciled with the final `01-core-data-model` migrations before implementation.

### 4.1 `user_profiles`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key; same value as `auth.users.id`. |
| `display_name` | Text | Required administrative display name. |
| `status` | Enum | `invited`, `active`, or `inactive`. |
| `activated_at` | Timestamptz | Null until activated. |
| `activated_by_user_id` | UUID | Nullable self-reference for system bootstrap. |
| `deactivated_at` | Timestamptz | Set on deactivation. |
| `deactivated_by_user_id` | UUID | Actor that deactivated the account. |
| `deactivation_reason` | Text | Required on deactivation. |
| `created_at` | Timestamptz | Required. |
| `updated_at` | Timestamptz | Required. |

The normal lifecycle deactivates rather than deletes users. Production tooling must restrict deletion of Auth identities when referenced by audit/history records. If a legal deletion requirement is later introduced, it needs a separate anonymization design.

### 4.2 `roles`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key. |
| `key` | Text | Unique immutable key. |
| `name` | Text | Human-readable label. |
| `description` | Text | Administrative explanation. |
| `is_system` | Boolean | True for all v1 roles. |
| `is_active` | Boolean | Inactive roles contribute no grants. |
| `created_at`, `updated_at` | Timestamptz | Required. |

### 4.3 `permissions`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key. |
| `resource` | Text | Stable machine identifier. |
| `action` | Text | Stable machine identifier. |
| `description` | Text | Human-readable effect. |
| `is_active` | Boolean | Inactive permissions grant nothing. |
| `created_at`, `updated_at` | Timestamptz | Required. |

Unique constraint: `(resource, action)`.

### 4.4 `role_permissions`

| Column | Type | Rules |
|---|---|---|
| `role_id` | UUID | Foreign key to `roles`. |
| `permission_id` | UUID | Foreign key to `permissions`. |
| `scope_kind` | Enum | `global` or `assigned_party`. |
| `created_at` | Timestamptz | Required. |

Primary/unique key: `(role_id, permission_id, scope_kind)`. System-role mappings are migration-managed in v1.

### 4.5 `user_roles`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key. |
| `user_id` | UUID | Foreign key to `user_profiles`. |
| `role_id` | UUID | Foreign key to `roles`. |
| `valid_from` | Timestamptz | Defaults to grant time. |
| `valid_until` | Timestamptz | Nullable expiry. |
| `granted_at` | Timestamptz | Required. |
| `granted_by_user_id` | UUID | Required after bootstrap. |
| `grant_reason` | Text | Required for sensitive grants. |
| `revoked_at` | Timestamptz | Null while active. |
| `revoked_by_user_id` | UUID | Required when revoked. |
| `revocation_reason` | Text | Required when revoked. |

A partial unique index prevents more than one active assignment for the same `(user_id, role_id)`. Historical revoked assignments remain immutable except for the one controlled transition from active to revoked.

### 4.6 `user_party_scopes`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key. |
| `user_id` | UUID | Foreign key to `user_profiles`. |
| `party_id` | UUID | Foreign key to `parties`. |
| `flow_type` | Existing enum | Nullable; null means all allowed flows for this party. |
| `valid_from`, `valid_until` | Timestamptz | Active interval. |
| `granted_at`, `granted_by_user_id` | Timestamp/UUID | Required. |
| `grant_reason` | Text | Administrative rationale. |
| `revoked_at`, `revoked_by_user_id` | Timestamp/UUID | Set by controlled revocation. |
| `revocation_reason` | Text | Required when revoked. |

An active-assignment uniqueness rule treats null `flow_type` as a real value so duplicate all-flow assignments cannot be created. This MUST use Postgres 15+'s native `UNIQUE ... NULLS NOT DISTINCT` index modifier (`CREATE UNIQUE INDEX ... ON user_party_scopes (user_id, party_id, flow_type) NULLS NOT DISTINCT WHERE revoked_at IS NULL`) — a `COALESCE(flow_type::text, '__sentinel__')` expression index is **not** viable, because the implicit enum→text cast (`enum_out`) is `STABLE`, not `IMMUTABLE`, and Postgres rejects non-immutable functions in an index expression at creation time. Granting an all-flow assignment while narrower active assignments exist must either be rejected with a clear conflict or replace them transactionally; the administration service uses replacement with confirmation and audit events.

### 4.7 `rbac_security_events`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key. |
| `event_type` | Text/enum | Stable event category. |
| `actor_user_id` | UUID | Nullable when identity is unknown, such as failed sign-in. |
| `executor_type` | Enum | `user`, `system`, or `background_job`. |
| `executor_id` | Text | Named service/job identifier when applicable. |
| `target_type` | Text | User, assignment, scope, session, or protected resource. |
| `target_id` | Text/UUID | Target identifier where safe. |
| `reason` | Text | Required for sensitive access changes. |
| `details` | JSONB | Redacted structured metadata; no secrets. |
| `correlation_id` | Text/UUID | Request/job trace identifier. |
| `ip_hash` | Text | Optional privacy-preserving abuse correlation, subject to infrastructure policy. |
| `created_at` | Timestamptz | Server/database generated. |

No ordinary or administrator policy permits update or delete. Inserts occur through controlled server/database paths that derive the actor from the session; clients cannot submit arbitrary actor identities.

Defined `event_type` values (2026-08-05):

| Event type | Trigger |
|---|---|
| `user_invited` | An invitation was sent to a new user. |
| `user_activated` | An invited user profile was activated by an administrator. |
| `user_deactivated` | A user profile was deactivated, with actor, timestamp, and reason. |
| `role_granted` | A system role was assigned to a user. |
| `role_revoked` | A system role assignment was revoked. |
| `party_scope_granted` | A party-scope assignment was granted to a user. |
| `party_scope_revoked` | A party-scope assignment was revoked. |
| `sensitive_action_denied` | A capability check was evaluated and denied for a sensitive operation. |
| `authentication_failed` | A sign-in attempt failed where the failure is safely attributable without revealing account existence. |
| `session_revoked` | An active session was administratively revoked following deactivation or a critical privilege change. |
| `password_recovery_requested` | A password recovery email was triggered for a known account. |
| `administrator_invariant_blocked` | A deactivation or role-revocation was rejected by the last-administrator invariant check (§8.5). |

This list is exhaustive for v1 RBAC-owned events. Downstream feature specs that need additional event types must add them to this table and assign a stable string value before implementation; they must not invent ad-hoc strings at runtime.

## 5. Entity relationships

```mermaid
erDiagram
    AUTH_USERS ||--|| USER_PROFILES : identifies
    USER_PROFILES ||--o{ USER_ROLES : receives
    ROLES ||--o{ USER_ROLES : assigned_as
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : included_in
    USER_PROFILES ||--o{ USER_PARTY_SCOPES : scoped_by
    PARTIES ||--o{ USER_PARTY_SCOPES : authorizes
    USER_PROFILES ||--o{ RBAC_SECURITY_EVENTS : acts_in
```

`party_roles` is deliberately absent from the user authorization relationship. It remains a business classification attached to `parties`.

## 6. Request authorization architecture

### 6.1 Server request flow

```mermaid
flowchart LR
    A[Incoming request] --> B[Validate Supabase session]
    B -->|No valid session| C[Unauthenticated response]
    B --> D[Load active profile, role grants, and party scopes]
    D -->|Inactive or missing| E[Forbidden response]
    D --> F[Build request-local authorization context]
    F --> G[Require resource/action and scope]
    G -->|Denied| H[Safe denial + security signal]
    G --> I[Execute in user-bound RLS transaction]
    I --> J[Return scoped result]
```

The authorization context contains:

- `userId`
- profile status
- active role keys for display/audit only
- effective `(resource, action, scope_kind)` grants
- active `(party_id, flow_type)` scopes
- request/correlation ID

The client never supplies this context. Client values may be treated only as untrusted requested identifiers.

### 6.2 Shared guard contract

The server-side interface is conceptually:

```text
requirePermission(resource, action, optional target scope)
```

It is used by Server Actions, route handlers, server components that load protected data, and background-job entry points. It returns the trusted authorization context or a typed denial. Downstream code must not use conditions such as `role === "supervisor"`.

### 6.3 Drizzle and Supabase RLS session propagation

The locked stack requires Drizzle and PostgreSQL RLS. Direct PostgreSQL connections do not automatically receive PostgREST's request JWT context, so every user-scoped Drizzle operation must run inside a transaction wrapper that:

1. Validates the Supabase access token on the server.
2. Starts a database transaction.
3. Sets transaction-local authenticated role/JWT claims needed by `auth.uid()`.
4. Executes the callback through the transaction-bound Drizzle client only.
5. Commits or rolls back before the connection returns to the pool.

No user-scoped query may escape this wrapper, and no session claim may be set at connection scope. This prevents identity leakage through pooled connections. The implementation design must be validated against the selected Supabase connection mode in `04-services-and-infrastructure` with real Postgres before code is approved. If the selected connection mode cannot safely propagate transaction-local claims, protected user data access must use the Supabase session client/Data API while Drizzle remains the schema and trusted-server query layer; RLS must not be weakened to preserve ORM uniformity.

The wrapper's commit/rollback step MUST be implemented with guaranteed rollback on any callback exception (e.g. try/finally around the callback, rolling back unless the callback completed and commit was explicitly reached) — a callback that throws must never leave the transaction open or implicitly committed.

### 6.4 Request-local memoization

Authorization resolution may be memoized for the life of one request. There is no Redis or JWT permission cache in v1. A new request always re-evaluates current profile, assignment, expiry, and revocation state.

## 7. PostgreSQL RLS design

### 7.1 Default-deny baseline

- Enable and force RLS on protected application tables where supported by the ownership model.
- Define policies separately for select, insert, update, and delete.
- Grant no broad authenticated table privileges beyond those required by explicit policies.
- Interactive administrators use explicit policies, not service-role bypass.
- Service-role operations are isolated, named, audited, and unavailable to browser code.

### 7.2 Shared policy helpers

Proposed stable helper functions:

| Helper | Purpose |
|---|---|
| `current_user_is_active()` | Confirms `auth.uid()` maps to an active profile. |
| `has_permission(resource, action, scope_kind)` | Confirms an active role grant for the current user. |
| `has_party_scope(party_id, flow_type)` | Confirms an active matching party assignment. A null-`flow_type` assignment row matches any requested `flow_type` **except** `'supplies'` — it is not a bare wildcard (§3.2). |
| `can_access_party_resource(resource, action, party_id, flow_type)` | Combines capability and party scope for policies, and independently hard-denies when `flow_type = 'supplies'` regardless of `has_party_scope`'s result (§3.2's second gate). |
| `party_has_any_role(party_id, roles)` | **Added 2026-08-06, `rbac-rls-reviewer` finding E.** Confirms whether a `party_roles` row exists for `party_id` matching any role in the given `text[]`. Lives in `rbac_internal`, owned by `rbac_definer`, same schema-placement/no-RPC-exposure discipline as the other four helpers below. Exists specifically because a bare `EXISTS`/`NOT EXISTS` subquery against `party_roles` inside an RLS policy body is itself subject to `party_roles`' own SELECT RLS at evaluation time — the same self-defeating-policy-recursion problem `rbac_definer`/`BYPASSRLS` was created to solve for the other four helpers (§7.2's opening rationale). A raw inline subquery would silently under-evaluate for a caller who cannot themselves read `party_roles` directly, rather than failing loudly. |

Helpers that need to read authorization tables may use `SECURITY DEFINER` only to avoid policy recursion. They must use a fixed `search_path`, schema-qualified objects, non-user-controlled SQL, least-privilege ownership, and restricted execute grants. Real-Postgres tests must prove they cannot be used to enumerate assignments or escalate privilege.

**Owner/privilege strategy**: `role_permissions`, `user_party_scopes`, and `party_roles` carry their own restrictive RLS (§7.3, and `party_roles`' inheritance-from-`parties` rule) that would otherwise hide most rows from the calling user. Since these helpers must read across that boundary to compute an answer for the caller, "least-privilege ownership" means: the functions are owned by a single dedicated `rbac_definer` role (not `postgres`, not the application's ordinary migration owner) that holds `BYPASSRLS` and table-level `SELECT` only on the specific RBAC tables these five functions read — no broader grant. Ordinary authenticated roles receive `EXECUTE` on the functions themselves, never table-level access to `role_permissions`/`user_party_scopes`/`party_roles` directly.

**`party_has_any_role` (added 2026-08-06, `rbac-rls-reviewer` finding E)**: owned by `rbac_definer` with the same `BYPASSRLS`/table-scoped-`SELECT`-only privilege shape as the other four helpers, scoped to `SELECT` on `party_roles` specifically. `authenticated` receives `EXECUTE` on the function; `anon` does not. Placed in `rbac_internal`, never added to Supabase's exposed-schema PostgREST config, matching the no-RPC-exposure discipline already required of the other four helpers (see the PostgREST/RPC-exposure subsection below).

Real-Postgres verification (2026-08-05) found this ownership description incomplete — the DDL as literally specified above fails to run without three additional grants, none of which are optional or implementation-specific tuning:

- `current_user_is_active`, `has_permission`, `has_party_scope`, and `can_access_party_resource` all call `auth.uid()`. `SECURITY DEFINER` runs as the *owner*, not the caller, so `rbac_definer` itself needs `GRANT USAGE ON SCHEMA auth TO rbac_definer; GRANT EXECUTE ON FUNCTION auth.uid() TO rbac_definer;` — without it, every call fails with `permission denied for schema auth`.
- `can_access_party_resource` calls the other `rbac_internal`-qualified helpers internally, so `rbac_definer` also needs `GRANT USAGE ON SCHEMA rbac_internal TO rbac_definer` (the schema itself, distinct from `EXECUTE` on the individual functions already covered above) — without it, `permission denied for schema rbac_internal`.
- Any admin mutation function (§8.3's grant/revoke operations, owned by a separate `rbac_admin_ops` role per §8.5's invariant-checking requirement) that internally re-checks the caller's capability by calling `rbac_internal.has_permission(...)` (per §8's defense-in-depth requirement that these functions independently re-verify rather than trust the caller) needs `GRANT EXECUTE ON FUNCTION rbac_internal.has_permission TO rbac_admin_ops` — without it, the entire admin mutation path fails with `permission denied for function has_permission`, not just an edge case.
- **Added 2026-08-06, `rbac-rls-reviewer` finding E (unverified, pending its own `db-migration-verifier` pass alongside the rest of this table's amendment)**: `rbac_definer` needs `GRANT SELECT ON party_roles TO rbac_definer` for `party_has_any_role` to function; `authenticated` needs `GRANT EXECUTE ON FUNCTION rbac_internal.party_has_any_role TO authenticated` for RLS policies invoking it (via `wrr_advance_notices`'s WITH CHECK, §7.4) to evaluate for ordinary sessions; `anon` must not receive this grant. **Corrected 2026-08-06, `rbac-rls-reviewer` pass-2 re-review, fix 4**: the pass-2 (2026-08-05) `REVOKE EXECUTE FROM PUBLIC` fix immediately below enumerated only the original four helpers by name and was never re-applied when `party_has_any_role` was added the next day — the same silent-default-EXECUTE-grant bug pass 2 already found and fixed for the other four is reintroduced here unless this fifth helper gets the identical treatment: `REVOKE EXECUTE ON FUNCTION rbac_internal.party_has_any_role(uuid, text[]) FROM PUBLIC` must run in the same migration step that creates the function, exactly as pass 2's fix (below) already requires for the other four.

- **Added 2026-08-06, `db-migration-verifier` pass 2 re-verification of `wrr_advance_notices`' RLS (real-Postgres, not previously caught because no table exercised the `authenticated`-session path against the `public` schema end-to-end until this pass)**: `GRANT USAGE ON SCHEMA public TO authenticated` and `GRANT USAGE ON SCHEMA public TO rbac_definer` are both required — without either, every query from an `authenticated` session (or every `SECURITY DEFINER` helper call running as `rbac_definer`) fails with `permission denied for schema public` before RLS is even reached, independent of and prior to any policy-logic evaluation. This is the same grant-completeness bug class as the `auth`/`rbac_internal` schema-`USAGE` gaps found in pass 1/pass 2 above, surfacing here for the `public` schema specifically because this was the first pass to exercise a real end-to-end `authenticated`-session query against a table in it.

All grants belong in the same migration that creates these functions, not left as an implementation-time discovery.

**PostgREST/RPC exposure**: these functions are policy-internal only and MUST NOT be reachable as callable Supabase RPC endpoints for browser/client code. A role-based `EXECUTE` grant distinction cannot achieve this: because §6.3's transaction wrapper sets transaction-local claims so RLS evaluates the caller as the `authenticated` Postgres role, RLS policy evaluation runs under the *same* `authenticated` role that Supabase's `/rest/v1/rpc/*` routing would use for a direct client call — there is no separate "role used inside RLS but not by PostgREST" to grant `EXECUTE` to differently. The actual mechanism is **schema placement**: these five functions (the original four, plus `party_has_any_role` added 2026-08-06) live in a dedicated schema (e.g. `rbac_internal`) that is never added to Supabase's PostgREST "Exposed schemas" configuration. PostgREST only auto-routes `/rpc/*` endpoints for functions in exposed schemas; a direct SQL query (used inside RLS policy bodies, and by the trusted Drizzle server-side transaction wrapper, which connects over Postgres wire protocol rather than through PostgREST) can still call a schema-qualified function in `rbac_internal` regardless of PostgREST's exposure config, since Postgres itself doesn't consult that config when evaluating an RLS expression or a direct query. `authenticated` still needs `EXECUTE` on the functions for RLS evaluation to succeed for ordinary users — exposure is closed by schema placement, not by withholding `EXECUTE`. Real-Postgres tests must confirm no `/rpc/rbac_internal.*` (or unqualified `/rpc/has_party_scope` etc.) endpoint exists via a live PostgREST introspection/OpenAPI check, not just an application-layer assumption.

### 7.3 RBAC-table policies

| Table | Self access | Administrator access | Mutation path |
|---|---|---|---|
| `user_profiles` | Read minimal own profile/status. | Read all with `users.read`. | Controlled lifecycle functions/services. |
| `roles` | Read active role labels needed for own access display. | Read all. | Migration-managed in v1. |
| `permissions` | Read own effective capability view, not arbitrary hidden metadata where unnecessary. | Read all. | Migration-managed in v1. |
| `role_permissions` | No broad direct read required. | Read with assignment capability. | Migration-managed in v1. |
| `user_roles` | Read own active/history-safe projection. | Read with `access_assignments.read`. | Controlled grant/revoke operation. |
| `user_party_scopes` | Read own active/history-safe projection. | Read with `party_scopes.read`. | Controlled grant/revoke operation. |
| `rbac_security_events` | No default access. | Read with `security_events.read`. | Controlled insert only; no update/delete. |
| `audit_log` | No access. | Read all rows with `audit_log.read` (global). | Trusted server/database audit writer only; no client insert, update, or delete policy. |

### 7.4 Core-resource policy patterns

`audit_log` is a global, RLS-protected accountability table, not a party-scoped business table. Its `SELECT` policy MUST require the caller's effective `audit_log.read` capability at global scope; the default role grants are `supervisor` and `administrator`. There is no `party_user` grant, and no client-facing `INSERT`, `UPDATE`, or `DELETE` policy. Trusted mutation paths write the actor user ID, actor-role snapshot, action, entity type/ID, before/after/diff payload, and canonical correlation ID atomically with the audited operation. The policy must not be replaced with an application-only filter or a browser-side party filter.

Every pattern below MUST call `can_access_party_resource`, never `has_party_scope` directly, as the RLS predicate. This is not a restatement: `has_party_scope` alone is the first gate described in §3.2/§7.2, and `can_access_party_resource`'s independent `flow_type = 'supplies'` hard-deny is the second, non-derivative gate. A policy that calls `has_party_scope` directly has only one gate wired in, defeating the "no single implementation slip exposes Supplies data" design intent even though the helper itself is correct.

- `wrr_documents`: party reads require an `assigned_party` capability plus `can_access_party_resource('wrr_documents', 'read', vendor_party_id, flow_type)`.
- `wrr_items` and `wrr_inspection_logs`: authorize through the parent WRR; evidence files use the same parent relationship.
- `lots`: the party relationship is flow-dependent and needs two branches, not one uniform `owner_party_id` policy:
  - **VMI** (`flow_type = 'vmi'`): `owner_party_id` is required per `01-core-data-model/design.md` and is the vendor's identity; `can_access_party_resource('lots', 'read', owner_party_id, 'vmi')` is sufficient.
  - **Trading** (`flow_type = 'trading'`): `owner_party_id` is optional and does not reliably represent the customer (the warehouse owns Trading stock pre-sale, per `product.md`; the same physical lot can be split across multiple customer pick lists over its lifetime). Trading party users receive **no direct row-level `SELECT` grant on `lots` at all** — not even through a `pick_list_items` join. A join-based grant would let a party that picked from a shared lot once retain indefinite read access to that lot's current state, including quantity changes driven entirely by a *different* customer's later picks — a cross-party inference channel through quantity drift, prohibited by requirements.md FR-4.6. Instead, a Trading party user's visibility into lot identity is satisfied entirely by the priced snapshot fields already carried on their own `pick_list_items` rows (`lot_number`, `location_label`, etc., per `01-core-data-model/design.md`'s `pick_list_items` schema) — those are point-in-time document facts, not a live join to the shared `lots` row, and require no `lots` grant to read.
  - **Supplies** (`flow_type = 'supplies'`): never party-scoped; see §3.2's global-scope-only rule.
- `pick_lists`: party reads require matching `customer_party_id` and `flow_type`, via `can_access_party_resource('pick_list', 'read', customer_party_id, flow_type)`. The resource string `'pick_list'` (singular) matches the capability catalog entry in §3.2; the table is named `pick_lists` but the capability key is `pick_list`. Using the table name instead of the capability key would silently deny all party reads (see pass-2 verification note in §13).
- `pick_list_items`: authorize through the parent pick list.
- `inventory_transactions`: no direct party column and no party-user grant in v1. Party users read outbound activity through their own `pick_list_items` snapshot (as with `lots` above), not through `inventory_transactions`; no global or joined party-user ledger access.
- `items`: party-user catalog visibility is never a direct broad-catalog read, and standard RLS cannot itself exclude specific columns from an otherwise-visible row — a bare row policy on the base `items` table is therefore insufficient to protect `default_supplier_party_id`/`buying_price`/`selling_price`. Party users receive **no direct `SELECT` grant on the base `items` table**. Instead, a dedicated view `party_visible_items` exposes only the columns needed to render a caller's own document (`code`, `name`, `description`, `barcode`, `uom`, `spq`, `spq_meter`, dimensions, `volume_cbm`, `is_perishable`), with the row filter (`item_id` reachable via the caller's own readable `wrr_items`/`pick_list_items`) embedded directly in the view's `WHERE` clause (using `can_access_party_resource('pick_list', 'read', ...)` — resource key `'pick_list'`, not `'pick_lists'`, to match the capability catalog). **The view must be a default (non-`security_invoker`) view, owned by the same privileged owner role used for the RBAC helper functions (§7.2) with `SELECT` on the base `items` table** — a `security_invoker` view would be subject to `items`' own base-table RLS on top of the view's filter, and since party users correctly have zero direct grant on the base table, a `security_invoker` view would always return zero rows regardless of its own filter, defeating its purpose. (The inverse mistake — loosening `items`' base RLS so a `security_invoker` view works — would let a direct `SELECT buying_price FROM items` on a now-visible row leak exactly the column this pattern exists to protect.) A default-owner view sidesteps this entirely: Postgres evaluates table-access privileges for a plain view using the *view owner's* privileges, not the querying session's, so the owner's direct grant on `items` satisfies the view's own read while the view's `WHERE` clause — not base-table RLS — is what actually authorizes each row. `default_supplier_party_id`, `buying_price`, `selling_price`, and `min_reorder_level` are never selected by the view, so no query path — including a future admin screen's query reused in a party context — can return them to a party user regardless of what it selects.
- `locations` and `forex_rates`: operational/global capabilities only unless a downstream requirement defines a safe party projection.

The following tables from `01-core-data-model` were not covered above and are added here to complete the default-deny map (2026-08-05):

- `parties`: All active internal users with `parties.read` (`global`) select all rows. Party users select the `parties` row for any party they hold an active, non-revoked `user_party_scopes` assignment for, **regardless of that assignment's `flow_type` value**: the predicate is a direct assignment-existence check — an active `user_party_scopes` row exists where `party_id` matches the target row's `id` and `user_id` matches the caller — not a call to `can_access_party_resource`. This must be evaluated through the same `SECURITY DEFINER`/`rbac_definer` mechanism as the other RLS helpers in §7.2 (an inline subquery against `user_party_scopes` inside this policy would itself be subject to `user_party_scopes`' own SELECT RLS at evaluation time, the same self-defeating-policy-recursion problem `rbac_definer`/`BYPASSRLS` exists to solve for the other helpers), not a bare inline `EXISTS`. The check is deliberately flow-agnostic and does not route through `can_access_party_resource`'s flow-matching logic at all, because `parties` rows are not themselves flow-partitioned data — a party is one record regardless of which flow(s) a user's assignment covers, unlike `wrr_documents`/`lots`/`pick_lists`, which genuinely are.

  **Corrected 2026-08-08 (`db-migration-verifier` and `rbac-rls-reviewer`, independently converged on the same finding while reviewing `supabase/migrations/0008_rls_policies.sql`)**: the previous formulation, `can_access_party_resource('parties', 'read', id, null)`, was a genuine logic bug, not merely an implementation-faithfulness question. `has_party_scope`'s null-`flow_type` matching (§3.2/§7.2) only matches an assignment row whose OWN `flow_type` is ALSO null (an all-flow grant); passing a literal `null` as the requested `flow_type` does not mean "match any flow." Under the old formulation, a party user legitimately scoped to one specific flow only (e.g. `flow_type = 'vmi'` — a normal administrative choice per §4.6, not an edge case) was denied all visibility into their own counterparty's `parties` row, even though that same user could already read that party's `wrr_documents`/`pick_lists`/`lots` rows — blocking the basic UI need of showing a party's own name/code alongside a document the user can already read. The corrected predicate above resolves this by checking assignment existence directly instead of through `can_access_party_resource`'s flow-matching semantics, which never applied to this non-flow-partitioned table in the first place. A future reader must not reintroduce the `can_access_party_resource(..., null)` formulation for this table. Administrators insert and update with `parties.manage`. No user-initiated delete policy; deactivation uses `is_active`. Party users receive no insert, update, or delete policy.
- `party_roles`: Visibility inherits from the parent `parties` row — a row is readable iff the caller satisfies the `parties` select policy for the same `party_id`. All mutations are administrator-only through controlled service operations; no direct user mutation policy.
- `item_categories`: All active internal users with `items.read` (`global`) select active categories. Party users have no direct grant; category context is surfaced only through the `party_visible_items` view where applicable, never through a direct grant on this table. Administrators insert and update with `items.manage`. No user delete policy; deactivated categories are managed through application-level `is_active` flags at the consuming layer.
- `lot_location_balances`: Active internal staff with `inventory.read` (`global`) select all rows. VMI party users select balances for lots whose parent `lots.owner_party_id` matches their active assignment, evaluated as `can_access_party_resource('lot_location_balances', 'read', lots.owner_party_id, 'vmi')` through a one-hop join to the parent `lots` row. Trading party users receive no direct grant — their balance visibility is satisfied entirely by the point-in-time snapshot fields already present on their `pick_list_items` rows (`lot_number`, `location_label`, etc.), consistent with the Trading-branch design for `lots` in §7.4 above. Supplies: internal-staff only. Insert and update are performed only by the receiving, commitment, and dispatch server operations through controlled service paths; no interactive user mutation policy.
- `inventory_commitments`: Active internal staff with `pick_list.read` or `dispatch.read` (`global`) select all commitments. No party-user grant; commitment status is surfaced to party users through their own `pick_lists` document, not through a direct commitment query. Insert and update are performed only by the two-stage-commitment server operations; no interactive user mutation policy.
- `inventory_commitment_lines`: Select inherits from the parent `inventory_commitments` row through the same `pick_list.read`/`dispatch.read` check. No independent select policy beyond the parent join. No party-user grant. Insert and update are commitment-service-only.
- `vmi_billing_statement` / `vmi_credit_notes` (**catalog addition, 2026-08-06**, originating from `22-parties-portal` requirements.md R4.4 — table itself is owned by `12-vmi-billing`, still `Draft`): SELECT-only for `party_user` holding `vmi_statements.read` (`assigned_party`), via `can_access_party_resource('vmi_billing_statement', 'read', party_id, 'vmi')` and the equivalent `can_access_party_resource('vmi_credit_notes', 'read', party_id, 'vmi')`. **No INSERT/UPDATE/DELETE policy for `party_user`**: both tables remain `12`'s exclusively server-generated domain (billing-period calculation, statement issuance, credit-note issuance/supersession) — mirroring how this section already treats several other tables (`inventory_commitments`, `wrr_advance_notices` below) as no-interactive-user-mutation. Internal staff read access into these tables is `12`'s own concern and is not redefined here.
- `wrr_advance_notices` (**schema amendment, 2026-08-06** — table itself is a `01-core-data-model` addition not yet through its own `db-migration-verifier` pass; this RLS pattern is PROPOSED for `02`'s review, not self-authorized, per `22-parties-portal` requirements.md R11. **Revised 2026-08-06 in response to `rbac-rls-reviewer` findings B, C, D, E — the pattern below replaces the original single-paragraph version wholesale, not a patch on top of it.**): INSERT-only for `party_user` holding `shipment_labels.generate` (`assigned_party`), gated by a WITH CHECK clause with **four** independent conditions, all of which must pass:
  1. **Capability + party scope** (finding C — the original version incorrectly reused the unrelated `parties`/`read` capability instead of the capability actually being exercised; every other `assigned_party` pattern in this section uses the resource/action pair matching its own capability, e.g. `wrr_documents`/`read`, `pick_list`/`read`, and this pattern now follows the same discipline): `can_access_party_resource('shipment_labels', 'generate', party_id, flow_type::text)` — using `shipment_labels`/`generate`, the capability's own resource key from §3.2, not `parties`/`read`. **The explicit `::text` cast is required** (`db-migration-verifier` pass 2, 2026-08-06): `wrr_advance_notices.flow_type` is the Postgres `flow_type` enum type, not `text`, and `can_access_party_resource`'s `flow_type` parameter expects `text` — passing the bare enum value without the cast is a real type mismatch, not a stylistic choice.
  2. **Inbound-supplying-only, non-hybrid party** (finding B — the original version was a bare party-level `EXISTS (... role IN ('vendor','supplier'))`, which passes for a hybrid party holding both a vendor/supplier role and a customer/end_customer role, even for a user whose actual relationship to that party is the customer one): `rbac_internal.party_has_any_role(wrr_advance_notices.party_id, ARRAY['vendor', 'supplier'])` **AND NOT** `rbac_internal.party_has_any_role(wrr_advance_notices.party_id, ARRAY['customer', 'end_customer'])`. Both calls route through the `party_has_any_role` `SECURITY DEFINER` helper (§7.2, finding E), never a bare inline `EXISTS`/`NOT EXISTS` subquery against `party_roles` — a bare subquery is itself subject to `party_roles`' own SELECT RLS at evaluation time, the same policy-recursion problem `rbac_definer`/`BYPASSRLS` exists to solve for every other cross-table RLS read in this section. **A genuinely hybrid party (holding both an inbound-supplying and a customer-facing role) is not eligible for this feature in v1** — consistent with this repo's established pattern of treating rare edge cases as scope-narrowing rather than new machinery (the same reasoning already used for the brand-new-item chicken-and-egg resolution in `22` requirements.md §7 item 6). If this scenario arises operationally, it is an administrative workaround (splitting the party record, or a manual back-office label), not a portal feature.
  3. **Item reachability** (finding D — the original version left `item_id` entirely unscoped at the RLS level, relying only on an application-layer pre-check): `item_id IN (SELECT id FROM party_visible_items)`. `party_visible_items` (defined above in this same section) already embeds the current session's party-scope filter in its own `WHERE` clause, so evaluating this subquery under the same session context correctly restricts `item_id` to items already reachable by the caller — no new mechanism, just reuse of the view that already exists for exactly this purpose. The app-layer pre-check described in `22` design.md §7c may remain as a fast-fail UX nicety, but it is no longer the enforcement mechanism; RLS is.
  4. **Submitter-identity spoofing prevention (added 2026-08-06, `db-migration-verifier` pass-4 finding, closed pass 5)**: `submitted_by_user_id = auth.uid()`. Pass 4's live test proved that without this condition, the column added for §7.4a's self-review prohibition (finding immediately below) is trivially spoofable — a client can INSERT any arbitrary UUID into `submitted_by_user_id`, not just their own, which silently defeats the self-review check entirely (a dual-role account submits under a fabricated `submitted_by_user_id`, then confirms as staff, and the identity comparison never matches because the stored value was never actually the true submitter). This condition is not optional hardening; it is what makes the self-review comparison meaningful at all. Pass 5 confirmed the fix closes the spoofing path at the write itself (the spoofed INSERT is rejected outright, no row is ever created for a later confirm-side check to miss) without breaking the honest case.

  **Implementation note (pass-5 finding, not a security gap)**: `party_user` correctly has no SELECT policy on `wrr_advance_notices` (only internal staff get read access, via `receiving.view`). A client INSERT using Supabase's `.select()`/`RETURNING` pattern will therefore fail even on a fully valid, honest insert, because `RETURNING` implicitly requires the new row to also satisfy a SELECT policy. The server action implementing this INSERT must omit `.select()`/`RETURNING` for the `party_user` session — a plain INSERT with no return payload — rather than add a SELECT grant for the submitting party (which is out of scope and unnecessary; the confirming barcode/label content the party needs is already known client-side from the form they just submitted).

  **No UPDATE/DELETE policy for `party_user`**: back-office confirmation/rejection, and conversion into a staged `wrr_items` line (per `07-incoming-receiving`'s confirmed advance-notice matching flow), is a controlled service operation — see the new §7.4a below (finding F), not a direct RLS UPDATE policy. Internal staff (`warehouse_staff`/`supervisor`) get read access to review pending advance notices through the relevant `receiving`-adjacent capability (`receiving.view`, per §3.2's existing operational catalog) — analogous to how `wrr_documents`/`wrr_items` already grant internal-staff read separately from any party-user write in this same table.

### 7.4a `wrr_advance_notices.matched_wrr_item_id` — controlled back-office write path (added 2026-08-06, `rbac-rls-reviewer` finding F)

`01-core-data-model` design.md §6 delegates the authorization mechanism for `matched_wrr_item_id` (the column back office sets when confirming/converting an advance notice into a staged `wrr_items` line) to `02`, but until this addition no mechanism was actually specified here, and this table was not covered by §7.3's RBAC-table-policy treatment or given a §8-style controlled-function section the way other privileged-write tables are.

`party_user` correctly has no UPDATE policy on `wrr_advance_notices` (§7.4 above). Internal staff holding `receiving.view` (read pending advance notices) and the existing global `receiving.confirm` capability (confirm/reject/match action) perform the UPDATE through a **controlled `SECURITY DEFINER` function**, not a direct RLS UPDATE policy — this is the same defense-in-depth pattern already required of every other privileged function in §8: "a privileged function that only performed its side effects without its own authorization check would be a bypass path independent of whatever the calling code did correctly." Concretely, the function:

1. Independently re-verifies the caller holds `receiving.confirm` inside its own transaction, exactly as §8's opening paragraph requires of every admin/privileged function in this spec, rather than trusting that an upstream `requirePermission()` call already happened.
2. **Self-review prohibition (added 2026-08-06, `rbac-rls-reviewer` finding)**: independently verifies the caller's identity does not equal the `party_user` who submitted the `wrr_advance_notices` row being acted on. This is not implied by role separation alone — nothing in `02`'s role model (§4) makes a `party_user` assignment and an internal `warehouse_staff`/`supervisor` role grant mutually exclusive on the same `user_profiles` row, so a dual-role account could otherwise submit an advance notice as a party contact and confirm/reject it as staff with no check catching it. This mirrors §3.4's self-approval prohibition for `fifo_override.approve` (comparing the acting user against `requester_user_id`) — the same explicit, named, server-enforced pattern is required here, not assumed from organizational separation. The comparison field is the submitting party_user's `auth.uid()`, captured at INSERT time (no new column beyond what's already needed — `wrr_advance_notices` has no explicit submitter-user column today; add one, e.g. `submitted_by_user_id`, alongside this function's implementation, analogous to how `confirmed_by_user_id` already captures the confirming actor).
3. Performs the `wrr_advance_notices` status transition (`pending_review` → `confirmed`/`rejected`) and, on confirmation, the linkage to a staged `wrr_items` line, transactionally.
4. Sets `confirmed_at`/`confirmed_by_user_id` from the verified server-side actor, never a client-supplied value.

**Decision resolved 2026-08-06:** reuse the existing global `receiving.confirm` capability for the confirm/reject/match operation. `receiving.view` remains the review/read capability. The controlled function still independently checks `receiving.confirm`, the target state, the CIPL/matching invariants, and the self-review prohibition; no new role-name or ad-hoc capability check is introduced.

**Owning role (added 2026-08-06, `rbac-rls-reviewer` pass-2 re-review, fix-5 residual note)**: like `rbac_definer` (§7.2) and `rbac_admin_ops` (§8), this function must be owned by a single dedicated privileged Postgres role, not `postgres` or the migration owner — reuse `rbac_admin_ops` if its existing grant shape (owns other controlled-service functions, holds the specific table-level `UPDATE` this function needs on `wrr_advance_notices` and `wrr_items`, no broader grant) fits without weakening its existing invariants, or a new dedicated role if `07` and `02` judge that reuse would over-broaden `rbac_admin_ops`'s privilege surface. Exact choice deferred to implementation alongside the still-undefined confirm/reject capability name above; the requirement is only that *some* named, least-privilege owner exists — not `postgres`, not implicit.

Policies must avoid leaking data through permissive joins, aggregate functions, views, realtime publication, or storage metadata.

## 8. Administrative operations

Every operation in this section runs through a controlled server function/service, not a direct client-authenticated RLS INSERT/UPDATE (§7.3 marks these tables' mutation path as "Controlled lifecycle functions/services"). Because of that, each function step below that says "Require `<capability>`" means the privileged function itself re-evaluates that capability against the current caller inside its own transaction — it does not trust that the calling Server Action already called `requirePermission()` upstream. A privileged function that only performed its side effects without its own authorization check would be a bypass path independent of whatever the calling code did correctly.

### 8.1 Invitation flow

1. Require `users.invite` with global scope.
2. Apply IP and normalized-email rate limits.
3. Send a Supabase Auth invitation through a server-only administration service.
4. Create or reconcile `user_profiles` with status `invited`.
5. Record intended role/scope assignments without activating access.
6. Append an invitation security event.

Auth invitation and application profile creation cannot be assumed to share one database transaction. The service must be idempotent and support safe retry/reconciliation when one side succeeds and the other fails.

### 8.2 Activation flow

Activation is a transaction over application authorization state:

1. Require `users.activate`.
2. Validate at least one appropriate active role assignment.
3. Validate party scope when activating `party_user` access.
4. Set profile status to `active` and attribution fields.
5. Append the activation event in the same database transaction.

### 8.3 Grant and revocation

Role and party-scope grants/revocations use controlled server operations or narrowly scoped SQL functions. They validate the target, prevent duplicate/conflicting active assignments, require confirmation and reasons for sensitive changes, and append security events transactionally.

Revocation updates the existing active assignment with revocation metadata. It does not delete history.

When a revocation removes an `administrator` role assignment (independent of whether the profile is also being deactivated — `user_roles.revoked_at` and `user_profiles.status` are independent), it MUST invoke the same last-administrator invariant check and lock described in §8.5 before committing. This is a distinct code path from §8.4's deactivation flow and is not covered by it: a user can be stripped of the `administrator` role while remaining an otherwise-active profile.

### 8.4 Deactivation

1. Lock the relevant administrator assignments while checking the last-administrator invariant.
2. Mark the profile inactive and record actor, timestamp, and reason.
3. Revoke or expire active assignments according to the lifecycle implementation.
4. Append a deactivation event transactionally.
5. Revoke Auth sessions through the server-only Auth administration boundary.

Database authorization stops on the next protected request even if external session revocation is delayed.

### 8.5 Last-administrator invariant

Any operation that could remove the final active holder of the global administrator capabilities must count eligible active users and mutate under a transaction/advisory lock. A simple pre-check in application code is insufficient because concurrent requests could both pass.

The lock MUST be a single fixed-key `pg_advisory_xact_lock` on a constant identifying "the administrator-capability invariant" — serializing every revoke/deactivate operation against every other one globally, regardless of which specific administrator each targets. A row-level lock scoped to only the target administrator's own `user_roles`/`user_profiles` row is insufficient and does not close the race: two concurrent requests revoking two *different* administrators would lock two non-overlapping rows, each independently count 2 active administrators (each seeing the other's row still active and uncommitted), each conclude "one will remain," and both commit — leaving zero. The fixed-key advisory lock forces the second transaction to wait until the first commits and its count reflects the first revocation, so the second transaction's count check sees the true post-first-revocation state.

## 9. Admin UI design

This is an office-first administrative surface that remains usable on mobile. It follows `ui-ux-design-plan.md` and the route/navigation decisions in spec `05`.

Proposed information architecture:

| Route/surface | Purpose |
|---|---|
| User list | Search/filter users by status, system role, party, and flow scope. |
| User detail | Show identity, status, active/history assignments, party scopes, and related security events. |
| Invite flow | Invite user and capture intended role/scope. |
| Access-change dialog | Confirm grant/revoke, summarize resulting access, and capture reason when required. |
| Role reference | Read-only system-role and capability matrix. |
| Security events | Filter durable events by actor, target, type, and date. |

UI rules:

- Show canonical party code and name in selectors.
- Never accept a free-text party UUID as the primary admin control.
- Clearly distinguish invited, active, and inactive status with text/icon as well as color.
- Warn and block last-administrator removal.
- Hide or disable unavailable controls for usability, while preserving server/RLS enforcement.
- Do not provide custom-role editing, impersonation, or break-glass controls in v1.

## 10. Auth, error, and abuse handling

### 10.1 Public responses

- Sign-in and recovery use generic responses when account existence or status would otherwise be disclosed.
- Party-scoped resources outside scope normally return not found.
- Authenticated users lacking a known capability receive forbidden without revealing hidden role configuration.

### 10.2 Rate limiting

Upstash rate limits are keyed by both IP and normalized account identifier where available. Invite, sign-in, and recovery use separate buckets and stricter thresholds for high-risk operations. Exact values belong to spec `04` and environment configuration.

### 10.3 Security monitoring

Durable authorization events live in PostgreSQL. Sentry receives selected operational signals such as repeated denied admin actions, invite/recovery abuse, and failures in session propagation. Monitoring payloads must be redacted and must not contain tokens or credentials.

## 11. Realtime, storage, notifications, and offline integration

### Realtime

Subscriptions use RLS-backed/scoped channels. A global stream filtered in the browser is prohibited. Revocation applies when the client reconnects or refreshes its authorized subscription; high-risk realtime actions still require request-time authorization.

### Storage

Protected CIPL files, inspection evidence, and generated documents use private buckets. Access is granted only after authorizing the source record, using short-lived signed URLs or session-bound storage policies. Object paths include stable source identifiers for policy joins but do not themselves grant access.

### Notifications

Notification recipients are computed from current capabilities and scopes. Notification bodies and links must not reveal records the recipient cannot currently open.

### Offline sync

The client may display cached UI state, but it cannot mint new authority. During sync, every queued Tier 1 operation re-runs authentication, capability, scope, business-state, and RLS checks. Tier 2 actions—including approvals, pricing, FIFO override/allocation, and RBAC management—are never accepted solely from offline state.

## 12. Migration and seed strategy

Implementation uses sequential migrations under `supabase/migrations/`, one concern per file, after the final core-data migration number is known. The intended order is:

1. RBAC enums and tables.
2. Constraints, active-assignment indexes, and immutable-history protections.
3. Seed system roles, permissions, and role-permission mappings.
4. Shared authorization helper functions.
5. RLS enablement and RBAC-table policies.
6. Core-resource policies only as their owning schemas and relationships are approved.
7. Bootstrap the first administrator through a one-time, auditable deployment procedure.

Migrations must be rerunnable only where explicitly designed, must not renumber existing migrations, and must be tested in full order against real Postgres.

## 13. Testing design

### Unit tests

- Effective additive role grants.
- Active interval and revocation evaluation.
- Party plus optional flow scope matching.
- Default deny and typed unauthenticated/forbidden/not-found results.
- Last-administrator service validation.
- Security-event redaction and required reasons.

### Real-Postgres integration tests

- Execute the entire migration chain.
- Use separate authenticated identities for all four system roles and multiple party/flow scopes.
- Test select, insert, update, and delete independently.
- Test direct IDs, joins, views, aggregates, and policy helper functions.
- Test that a null-`flow_type` `user_party_scopes` assignment does not grant `has_party_scope`/`can_access_party_resource` access to a `flow_type = 'supplies'` row, using a real party that has both VMI/Trading and Supplies-flow records.
- Test that `has_permission`, `has_party_scope`, and `can_access_party_resource` cannot be invoked directly via the anon/authenticated PostgREST RPC role.
- Test the specific two-concurrent-different-administrators race from §8.5: two transactions each revoking a *different* one of exactly two active administrators must not both commit; exactly one must fail the invariant check.
- Test that a Trading party user has no direct `SELECT` on `lots` or `inventory_transactions` (query fails/returns zero rows even for a lot the party legitimately picked from), and that their lot visibility is fully satisfied by their own `pick_list_items` snapshot rows.
- Test that a party user's queries against `party_visible_items` never return `default_supplier_party_id`, `buying_price`, `selling_price`, or `min_reorder_level`, and that the party user has no direct `SELECT` grant on the base `items` table.
- Test via live PostgREST introspection (OpenAPI/schema endpoint) that no `/rpc/*` route exists for `has_permission`, `has_party_scope`, `can_access_party_resource`, `current_user_is_active`, or `party_has_any_role` (added 2026-08-06 — the original four-helper list predates this fifth helper and was not previously extended to cover it), confirming schema placement actually removed all five from the exposed API surface rather than relying on an EXECUTE-grant assumption.
- Verify transaction-local JWT/session propagation cannot leak between pooled connections.
- Verify revoked/deactivated access fails on the next transaction/request.
- Verify security events are append-only and actor attribution cannot be forged.
- Run `db-migration-verifier` and `rbac-rls-reviewer` before sign-off.

- [x] **Added 2026-08-06, audit-log cross-cutting revision**: verify the concrete `audit_log` contract from `01` against real Postgres with `audit_log.read` global capability grants, supervisor/administrator positive reads, party-user zero-row denial, no client mutation policies, payload-presence enforcement, and the 64-character correlation-id limit. **PASS** — disposable Postgres 16 harness completed all checks; no repository migration chain exists yet, so this was a design translation rather than a migration-file run.

**`wrr_advance_notices` (added 2026-08-06, `rbac-rls-reviewer` finding G; real-Postgres pass 2 completed 2026-08-06 — see verification-status paragraph below):**

- [x] Test that an INSERT with `flow_type = 'supplies'` is rejected by the `wrr_advance_notices_flow_type_not_supplies` CHECK constraint (`01` design.md §6), and that `flow_type IS NULL` is rejected by the column's `NOT NULL` constraint. **PASS, real-Postgres pass 3 (2026-08-06)** — isolated at the superuser layer (bypassing RLS) to attribute rejection to the CHECK/NOT-NULL constraints specifically, not RLS; confirmed the live constraint definition matches `01` §6 literally (`CHECK ((flow_type <> 'supplies'::flow_type))`). Noted for precision: an ordinary `authenticated`-session attempt with `flow_type = 'supplies'` or `NULL` is actually rejected by RLS's own independent Supplies hard-deny first (both mechanisms are real and correctly wired defense-in-depth; only one is externally observable per attempt from a non-superuser session).
- [x] Test the hybrid-party exclusion (finding B): using a real party holding both a `vendor`/`supplier` role and a `customer`/`end_customer` role, confirm a `party_user` scoped to that party is denied INSERT on `wrr_advance_notices` under every tested session, even though the party independently holds a qualifying vendor/supplier role. **PASS, real-Postgres pass 2 (2026-08-06)** — rejection isolated specifically to the `AND NOT ...customer/end_customer` gate, not an accidental failure elsewhere.
- [x] Test the `item_id`/`party_visible_items` scoping (finding D): confirm INSERT succeeds only for an `item_id` reachable through the caller's own `party_visible_items` rows, and fails for an item the party has never had a `wrr_items`/`pick_list_items` row for, even when conditions 1 and 2 of the WITH CHECK pass. **PASS, real-Postgres pass 2 (2026-08-06)**.
- [x] Test that `rbac_internal.party_has_any_role` (finding E) correctly evaluates a party's `party_roles` membership regardless of whether the calling session itself has direct SELECT visibility into `party_roles` (i.e. confirm the helper is not silently under-evaluating for a caller who cannot read `party_roles` directly). **PASS, real-Postgres pass 2 (2026-08-06)** — helper returned the correct `true` for a caller with zero direct `SELECT` visibility into the underlying row.
- [x] Test that no `party_user` UPDATE or DELETE path exists on `wrr_advance_notices` under any role/scope combination, including the submitting party's own row. **PASS, real-Postgres pass 2 (2026-08-06)** — verified at both the GRANT layer and, independently, the RLS-policy-absence layer (temporarily granting privileges still yielded zero visible/affected rows under `FORCE ROW LEVEL SECURITY`).
- [ ] Test that the back-office confirm/reject function (finding F, §7.4a) independently re-verifies `receiving.confirm` inside its own transaction rather than trusting an upstream `requirePermission()` call — using a control experiment that calls the function directly with a caller lacking the capability and confirms it is rejected. **Pending implementation of the controlled function; the capability decision is now resolved.**
- [x] **Added 2026-08-06, `rbac-rls-reviewer` self-review-prohibition finding, closed pass 5**: test that `submitted_by_user_id` cannot be spoofed at INSERT (WITH CHECK condition 4) and that the self-review prohibition it enables actually blocks a dual-role identity (active `party_user` scope + internal staff role on one account) from confirming a submission they made under their own true identity. **PASS, real-Postgres pass 4+5 (2026-08-06)**: pass 4 found the column was spoofable before condition 4 existed (a client could INSERT an arbitrary UUID, silently defeating the self-review check); pass 5 confirmed the fix rejects the spoofed INSERT outright — no row is ever created for a later confirm-side check to miss — while the honest case still succeeds and correctly triggers the self-review block in a simulated confirm. **Implementation note surfaced by this test, not a security gap**: a `party_user` INSERT must not use Supabase's `.select()`/`RETURNING` pattern (no SELECT policy exists for `party_user` on this table), or a fully valid insert will appear to fail.
- [x] **Added 2026-08-06, `rbac-rls-reviewer` pass-2 re-review, fix 6**: test the capability-substitution regression (finding C) directly — a `party_user` holding `parties.read` (`assigned_party`) but explicitly NOT holding `shipment_labels.generate` must be denied INSERT on `wrr_advance_notices`, even when conditions 2 and 3 of the WITH CHECK independently pass (a qualifying non-hybrid vendor/supplier party and a `party_visible_items`-reachable item). **PASS, real-Postgres pass 3 (2026-08-06)** — rejection isolated specifically to gate 1's capability half (`has_permission('shipment_labels','generate','assigned_party')` evaluated `false` in isolation, while scope, condition 2, and condition 3 all independently evaluated `true`); a control run with the grant present succeeded, confirming the fixture itself was well-formed.
- [x] **Added 2026-08-06, `rbac-rls-reviewer` pass-2 re-review, fix 6**: test cross-party IDOR directly — a `party_user` whose only active `user_party_scopes` row is for party `A` must be denied INSERT with `party_id = B`, where `B` is a different, unrelated party that independently satisfies conditions 2 and 3 (a qualifying non-hybrid vendor/supplier party with a reachable item) on its own. **PASS, real-Postgres pass 2 (2026-08-06)** — rejection isolated specifically to gate 1 (`can_access_party_resource` returning false for the unrelated party), confirmed as its own scenario in that pass.

**Real-Postgres verification status (2026-08-06, pass 2)** — `db-migration-verifier` ran the corrected four-condition WITH CHECK policy (post-remediation of findings A-G) against real Postgres 16, hand-building `01`/`02` stand-ins column-for-column since no actual migrations exist yet. **Verified PASS**: all four core scenarios (hybrid-party rejection, cross-party IDOR rejection, unreachable-item rejection, legitimate-insert success) produced the correct outcome, with the specific failing gate isolated for each rejection rather than just "it failed somewhere"; `party_has_any_role`'s RLS-bypass property confirmed with a real zero-visibility caller; no `party_user` UPDATE/DELETE path succeeds under any tested condition, checked at both the GRANT and RLS-policy layers independently. Two real grant-completeness bugs found and fixed (folded into §7.2 above), and the enum-to-text cast and submitter binding were verified in subsequent passes. **All seven `wrr_advance_notices` test bullets in this section are verified PASS.** The back-office confirm/reject function is specified to use the existing global `receiving.confirm` capability and remains a post-implementation function-level test, not a design blocker.

**Real-Postgres verification status (2026-08-05, pass 1)** — `db-migration-verifier` ran a disposable Postgres 16 against a literal translation of this design (stand-in `01` tables built column-for-column from `01-core-data-model/design.md`, since no actual migrations exist yet). **Verified PASS** with real data/real concurrent sessions: the full migration chain applies cleanly (after fixing the two DDL bugs folded into §4.6 and §7.2 above); the Supplies-leak scenario (real `lots` rows, real RLS `SELECT`, `warehouse_staff`/`party_user`/unrelated-party sessions as positive and negative controls); the two-concurrent-different-administrators race (real separate Postgres backends, plus a control experiment using the row-level-lock-only approach §8.5 calls insufficient, which reproduced the exact zero-administrators failure this design prevents); the `rbac_definer`/`BYPASSRLS` helper path from an ordinary `authenticated` session with zero direct table grants (after fixing the three grant gaps folded into §7.2 above); `rbac_security_events` append-only (`UPDATE`/`DELETE`/forged-actor `INSERT` all rejected); and both partial-unique-index invariants including the null-as-real-value semantics.

**Real-Postgres verification status (2026-08-05, pass 2)** — `db-migration-verifier` second run (PostgreSQL 18.3 via PGlite WASM, 40 subtests across all 5 remaining items, all PASS). Two implementation bugs caught and folded into this document:

1. **`REVOKE EXECUTE FROM PUBLIC` missing on rbac\_internal helpers** — PostgreSQL grants `EXECUTE TO PUBLIC` for new functions by default. Without an explicit `REVOKE EXECUTE ON FUNCTION rbac_internal.{current_user_is_active,has_permission,has_party_scope,can_access_party_resource}() FROM PUBLIC` immediately after `CREATE FUNCTION`, the `anon` role (and any other role) can call these helpers directly. This must be added to the same migration step that creates the functions. Fixed here as a migration requirement; §7.2 already states that `authenticated` needs `EXECUTE` for RLS evaluation and `anon` must not have it — the REVOKE makes that explicit in DDL. **Note (2026-08-06)**: this exact bug recurred for the fifth helper, `party_has_any_role`, added the following day — see §7.2's finding-E grant bullet for the fix; this list was written before that helper existed and is not itself re-edited to name it.

2. **Resource-name mismatch between §3.2 capability catalog and §7.4 RLS policy descriptions** — §3.2 defines the capability resource as `'pick_list'` (singular, canonical machine identifier). §7.4's prose examples for `pick_lists`, `pick_list_items`, and the `party_visible_items` view previously used `'pick_lists'` (plural, the table name) as the `p_resource` argument to `can_access_party_resource`. The resource string passed to `can_access_party_resource` is looked up in `permissions.resource`; if it does not exactly match the seeded capability string, the permission check returns false and the entire policy denies. The canonical form is `'pick_list'` (as in §3.2); all policy bodies and the view's WHERE clause must use `'pick_list'`, not `'pick_lists'`. Corrected in §7.4.

**Verified PASS** (2026-08-05, pass 2 — all 5 previously unverified items): (1) rbac\_internal schema placement blocks PostgREST `/rpc/*` routing; `anon` has no EXECUTE after REVOKE; `authenticated` retains EXECUTE for RLS (live PostgREST OpenAPI call still requires a running PostgREST process — mechanism confirmed, infrastructure call noted as remaining); (2) `party_visible_items` exists, owned by `rbac_definer`, `security_invoker=false` confirmed via `pg_class.reloptions`, all four protected columns excluded, party user reads 0 rows from base `items` but correct rows from the view; (3) full three-way `lots` VMI/Trading/Supplies RLS matrix: VMI party user selects own lots via `owner_party_id`, Trading party user gets zero direct `lots` rows but correct snapshot data from `pick_list_items`, Supplies lots unreachable to party users including null-`flow_type` scoped users; (4) `SET LOCAL` (`is_local=true`) transaction-local claim propagation confirmed: value is present inside the transaction, reverts to prior session value after commit — the pooler-safety property holds (live PgBouncer transaction-mode test still requires a running pooler); (5) role revocation and scope-only revocation each immediately block the next request via RLS re-evaluation; `rbac_security_events` remains append-only (UPDATE/DELETE blocked by default-deny).

### Playwright E2E tests

- Invitation, activation, sign-in, refresh, sign-out, and recovery.
- Admin user list/detail and role/scope grant/revoke flows.
- Direct route and API attempts by unauthorized roles.
- Cross-party and cross-flow identifier manipulation.
- Last-administrator blocking.
- Protected document and storage access.
- Navigation updates after a permission change according to the next-request rule.

### Manual QA

- Keyboard and screen-reader operation of admin screens.
- Responsive admin layouts.
- Generic public errors and safe protected-resource errors.
- Audit event readability and redaction.

## 14. Requirement traceability

| Requirement | Design sections |
|---|---|
| FR-1 Identity/profile | 4.1, 6.1, 6.3 |
| FR-2 Invitation/activation | 8.1, 8.2, 10 |
| FR-3 Roles/capabilities | 3, 4.2-4.5 |
| FR-4 Party/flow scope | 3.2-3.3, 4.6, 7.4 |
| FR-5 Resolution/revocation | 6, 8.3-8.4 |
| FR-6 Enforcement/RLS | 6.3, 7 |
| FR-7 Admin management | 8, 9 |
| FR-8 Security events | 4.7, 7.3, 8, 10.3 |
| FR-9 Realtime/files/notifications | 7.4, 11 |
| FR-10 Offline | 11 |
| FR-11 Rate limiting/errors | 10 |

## 15. Known design dependencies before approval

- Verify the safe Drizzle transaction/JWT propagation pattern against the exact Supabase pooler/connection mode selected by spec `04`.
- Reconcile proposed foreign keys and migration order with the approved final form of spec `01`.
- Complete downstream capability identifiers and role grants as specs `07` through `19` define their operations.
- Set production audit retention, rate-limit thresholds, session-revocation behavior, and bootstrap procedure in spec `04`.
- Complete the RLS matrix per protected core table before implementation approval; the examples in section 7.4 are patterns, not a signed-off policy inventory.

## 16. Pending reapproval — Organization / Inventory Model compatibility design (2026-10-22)

### 16.1 Scope vocabulary

New authorization-context fields, query projections, and administrative UI use
`organizationId` and `inventoryModel`. Existing `party_id`/`flow_type`
columns, functions, and RLS policies remain a compatibility implementation
detail until the `01` expand → migrate → contract sequence completes. The
compatibility adapter must preserve current RLS semantics exactly and must not
turn a null legacy flow scope into Supplies access.

### 16.2 Organization relationship gate

For a scoped resource, authorization evaluates:

1. the caller's capability;
2. the active Organization assignment;
3. the actual resource Organization;
4. the actual Inventory Model; and
5. the explicit Organization relationship valid for that Inventory Model.

The only role relationships are Trading Supplier, Trading Customer, VMI
Customer, VMI End Customer, and Internal Supplies for Supplies. No check may infer one from another or use
stock owner/source/destination as a substitute role. Supplier-only operations
require Trading Supplier; customer document/inventory access requires the
matching Trading or VMI Customer relationship; VMI final-recipient operations
require VMI End Customer; Supplies-internal operations require Internal
Supplies under global operational permissions. No `party_flow_relationships`
value is introduced for Internal Supplies, and `assigned_party` scope remains
unable to access Supplies.

### 16.3 Required verification additions

Real-Postgres tests must prove deny-by-default for every cross-model and
cross-relationship combination, including a multi-role Organization, a revoked
relationship, a stale browser request, direct Server Action invocation, signed
document URL access, and offline replay. Tests must also prove legacy field
adapters cannot expand scope.

## Dynamic RBAC implementation approval â€” 2026-11-03

Status: Approved. Supersedes conflicting v1 read-only/custom-role deferral text
for this amendment only. The Product Owner approved implementation of the
2026-11-03 dynamic RBAC audit recommendation in this session.

- [x] Product Owner sign-off: Lauren ("okay implement that i sign and approve"), 2026-11-03.
- [x] Second sign-off: System standing approval convention, 2026-11-03.

Approved implementation contract (also appended to requirements/design):
configurable custom roles; exact canonical permission IDs with explicit global
or assigned_party scopes; additive multi-role assignment to existing accounts;
no direct per-user grants or explicit denies. Built-in roles remain immutable.
Only a current active built-in administrator with access_assignments.grant and
access_assignments.revoke may manage roles/assignments. Database-controlled
functions independently enforce that rule using auth.uid(), validate complete
payloads, serialize administrative mutations, preserve the last active built-in
administrator, and append before/after audit events in the mutation transaction.
Role deletion is soft deactivation to preserve history. No scope may silently
broaden. Only canonical permission/scope pairs seeded by migrations are allowed.
Organization scope assignment remains a separate existing data boundary;
assigning a scoped role requires valid Organization scope. Existing invitation
remains compatible with its built-in single-role contract; custom/multiple roles
can be assigned afterward through the account access editor. Role/catalog
readouts must use live data and fail explicitly. The editor shows exact grants,
resulting effective access, confirmation, and a required reason. Permission changes
apply to the next protected request; already-rendered pages refresh on navigation.
Supabase Auth session revocation remains separate from database authorization.

Implementation tasks:
- [ ] Add migration 0071 for canonical scope catalog and controlled admin functions.
- [ ] Replace unsafe role mutations/readouts; add atomic existing-user role replacement.
- [ ] Add custom role editor and existing-account multi-role/effective-grants editor.
- [ ] Add last-admin-safe account suspension and honest directory state.
- [ ] Convert the seven audit expected failures to normal regression tests.
- [ ] Run unit/component/type/lint/build checks and independent RBAC/RLS review.
- [ ] Verify actual migration/function/RLS behavior in disposable Postgres.
- [ ] Exercise browser E2E with independent account sessions.

Runtime/database/E2E verification remains unchecked until actually executed;
this approval authorizes implementation and does not certify test results.


### Implementation clarifications — 2026-11-03

Organization-scoped and warehouse-wide role bundles cannot be mixed. A custom
scoped role requires an active Organization/Inventory Model scope before account
assignment; a scoped account cannot receive global grants. This is enforced again
when editing a role already assigned to accounts. Custom reporting roles select
office presentation and custom scoped roles select Organization presentation;
operational receiving/picking roles retain floor presentation. The shell consumes
fresh server authorization on navigation rather than retaining its initial grants.
Cancellation retains an inactive profile and revoked assignments/scopes with audit
history; acceptance uses an invited-only compare-and-set and cannot override a
concurrent suspension/cancellation. Session-only Auth revocation is explicitly
unavailable; account suspension blocks the next protected request instead.

## Material expiry policy amendment (2026-11-04)

### Approved expiry authority and evidence boundary

No new capability vocabulary is introduced. Policy edits require active `items.manage`; workflow acknowledgements require the owning command authority (`receiving.confirm`, `pick_list.generate`, or `dispatch.execute` respectively), current active actor, and current source Organization/Inventory Model scope. Acknowledgement is an operational recorded decision, not a FIFO approval or external customer consent. Policy management is separate from warehouse execution; floor acknowledgement cannot change policy.

`expiry_acknowledgements` SELECT requires the current source read capability/scope (`receiving.view` for the WRR-line source; `pick_list.read`/`dispatch.read` for the pick-list source); history/audit projections may be read through existing scoped audit/reporting authority. Parent RLS cannot be bypassed by fabricated stage/source IDs. INSERT requires stage-specific capability, a live readable/writable owning source, actor equal to the current authenticated user, server Manila business date, non-empty reason and exact server-validated lines/fingerprint. A guarded trigger/function enforces source identity and actor; no anonymous access, broad SECURITY DEFINER table bypass or service-role authorization substitution. Evidence INSERT is used only inside the owning server transaction; UPDATE/DELETE are denied for all application roles. Every scoped parent relationship is rechecked at insertion, not trusted from JSON.

Policy change revision/audit is enforced in the database trigger with transaction-local `app.expiry_policy_reason`; omitted reason, stale revision, unauthorized direct mutation, actor spoofing and direct evidence tampering are negative integration tests. Actual capability and scope are session-resolved, never client-supplied.

Expiry recovery requires current `pick_list.generate` plus the owning pick-list scope and can cancel/release only a currently active expiry-blocked allocation. It does not grant general cancellation. Normal inspection hold/reject/return/return-to-stock retains `inspection.resolve` and its existing separation-of-duties rules. A physical write-off requires both `inspection.resolve` and Administrator role, a separate explicit confirmation and reason within the same current-state transaction; a prior inspection pass/acknowledgement cannot authorize it. Organization users never receive policy-edit, acknowledgement-write, recovery or disposition authority from read access.

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Bind policy edits to items.manage and acknowledgements to the existing authorized receiving/pick-list/dispatch command; retain Organization/Inventory Model scope and independent inspection/write-off authorization.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Amendment — a settings capability; `users.read` must stop authorizing configuration writes (2026-12-12)

Status: **Approved 2026-12-12** (both sign-offs recorded below). The `settings.manage` / `settings.security_manage` split and the `settings.read` key are confirmed as proposed in §C, and §D's deferral of the `system_settings_select` predicate to its own change is confirmed. Approval authorizes implementation; the §G testing contract, `rbac-rls-reviewer`, and `db-migration-verifier` remain mandatory before completion. Raised by `00-steering/settings-page-audit-2026-12-11.md` §5.5, and blocking `04-services-and-infrastructure/design.md` §10.5.5, which is explicitly waiting on the key confirmed here.
Depends on: this design's §3.2 capability catalog, §7.1 default-deny baseline, §7.2 helpers, §7.3/§7.4 policy map, §12 migration and seed strategy, `00-steering/testing.md`, `00-steering/error-message-writing-guide.md`.
Amends: §3.2 (one new resource, two new actions) and §7.4's default-deny map (`system_settings` is not covered there today). No table, helper, scope kind, or role is redefined.

### A. The defect being closed

A **read** capability authorizes **writes** to system configuration, at both the application layer and the database enforcement layer.

| Fact | Where |
|---|---|
| `saveGeneralSettings` gates on `requirePermission(resolver, "users.read")`. | `app/(authenticated)/settings/general/actions.ts:64-66` |
| `saveSecuritySettings` gates on the same capability, as does the whole `/settings` area via `RouteGuard(capability: "users.read")`. | `app/(authenticated)/settings/security/actions.ts`, `app/(authenticated)/settings/layout.tsx` |
| `system_settings` has `ENABLE` + `FORCE ROW LEVEL SECURITY` and **two** policies: `system_settings_select` (`FOR SELECT`) and `system_settings_write` (**`FOR ALL`**) — *both* gated on `rbac_internal.has_permission('users', 'read', 'global')` — followed by `GRANT SELECT, INSERT, UPDATE, DELETE ON public.system_settings TO authenticated`. | `supabase/migrations/0050_system_settings.sql:11-20` |
| The capability is seeded as `('users', 'read', 'View user profiles and their status.')` and granted to `administrator` only. | `supabase/migrations/0005_rbac_constraints_and_seed.sql:68`, `:130` |
| Sibling write capabilities `users.invite`, `users.activate`, `users.deactivate` already exist. | `0005_rbac_constraints_and_seed.sql:69-71` |

So the catalog already separates reading users from mutating them. The gap is narrower and worse than a missing split: **settings has no capability of its own at all** and borrowed the nearest one. Anyone holding `users.read` can rewrite facility identity, timezone, date and clock formats, scanner configuration, alert thresholds and the subscription email, print-template content, and every policy on the Security tab — password rules, MFA policy, session idle timeouts, and the Wi-Fi/IP enforcement ranges that gate floor actions.

This is also a gap in *this document*: `system_settings` appears nowhere in §7.3's RBAC-table policy table or §7.4's default-deny map, so `0050` wrote an enforcement boundary that no section of `02` describes. The amendment closes that too.

### B. Why this is latent rather than theoretical

In the static seed only `administrator` holds `users.read`, so today's practical blast radius is small. That is the whole of the mitigation, and it is not durable.

`supabase/migrations/0071_dynamic_rbac_administration.sql` — the dynamic RBAC work approved 2026-11-03 and recorded above in this document — added runtime role creation and editing against the live capability catalog. An administrator can now define a role by picking capabilities from a list in which `users.read` reads as **"View user profiles and their status."** That is exactly the innocuous-sounding grant a person would include when building an HR-viewer, team-lead, or auditor role, and granting it would silently hand that role write access to security policy, including the network ranges that gate floor actions. Nothing in the capability's name, its description, or the role editor warns them.

The system's own role-building feature is therefore the mechanism that triggers the defect, and the person triggering it has no way to see it coming. That is the argument for fixing the **catalog**, not only the server action: tightening `saveGeneralSettings` alone would leave `system_settings_write` — the actual enforcement boundary — still gated on a read capability, and would leave the misleading description in the role editor untouched.

### C. Naming convention check, and the proposed capability

The existing §3.2 catalog was read before proposing a key. Two observations, both of which constrain the proposal:

1. **Resource keys are domain nouns, not table names, and are inconsistently singular/plural** — `users`, `access_assignments`, `party_scopes`, `security_events`, `receiving`, `inspection`, `inventory`, `locations`, `pick_list` (singular, while the table is `pick_lists`), `fifo_override`, `dispatch`, `transfers`, `documents`, `parties`, `items`, `forex_rates`, `notifications`, `shipment_labels`, `reporting`, `audit_log`. There is no rule to follow on plurality; the rule that *is* enforced is that the string in a policy must exactly match the seeded `permissions.resource` string. §7.4 and §13's pass-2 finding record what happens when it does not: `'pick_lists'` instead of `'pick_list'` silently denied every party read. The same trap applies here — the table is `system_settings` and the proposed resource key is `settings`, so **every policy body and `requirePermission` call must use `settings`, never `system_settings`**. That mismatch is called out deliberately rather than left to be rediscovered.
2. **No action named `write` exists anywhere in the catalog.** The canonical write verb for configuration and master data is `manage` (`inventory.manage`, `locations.manage`, `parties.manage`, `items.manage`, `forex_rates.manage`, `notifications.manage_rules`), and qualified compound actions already exist in the `{qualifier}_{verb}` shape (`reporting.financial_read`, `notifications.manage_preferences`, `notifications.read_diagnostics`, `notifications.update_state`).

**Recommended, and the split is recommended over a single key:**

| Resource | Actions | Scope kind | Proposed default role(s) |
|---|---|---|---|
| `settings` | `manage` | `global` | `administrator` |
| `settings` | `security_manage` | `global` | `administrator` |

`settings.manage` governs the General tab: facility identity, timezone, date/clock format, scanner configuration, alert thresholds and subscription email, and print-template content including the logo. `settings.security_manage` governs the Security tab: password rules, MFA policy, session idle timeouts, and the Wi-Fi/IP enforcement ranges.

**Why the split rather than one key.** A print template and a network-enforcement range are not the same blast radius. Changing a logo produces a differently-branded document; changing the Wi-Fi/IP range changes which devices may perform floor actions at all, and changing session idle timeout or MFA policy changes the authentication posture for every user. The split is what makes it possible to delegate the harmless half — an office administrator who maintains facility details, document branding and alert recipients — without that delegation carrying the security policy with it. If the two are one key, the only safe grant is no grant, and the system is back to "administrator does everything," which `0071` exists specifically to move away from. The split also costs nothing to build: it is one extra seeded row and one extra policy predicate, decided now, whereas splitting later means a second migration plus re-auditing every role created in between.

Both are `global` scope kind. Neither is ever `assigned_party`: system configuration is not party-partitioned data, and no `party_user` role receives either capability at any scope.

**Variant recorded, not recommended:** `settings.write` / `settings.security_write`. It reads more plainly for a write-versus-read distinction, and it is the phrasing the audit note used. It is not recommended because `write` appears nowhere else in the catalog and `manage` is the established verb for exactly this kind of resource; introducing a second verb for the same meaning makes the catalog harder to read in the role editor, which is the surface where §B's mistake actually gets made. **The verb is the Product Owner's confirmation**, together with the split. If `write` is chosen, the pair is `settings.write` / `settings.security_write` and every reference below substitutes accordingly — the rest of this amendment is unchanged by that choice.

### D. Read access — deliberately not assumed symmetric

Reading settings is a **separate decision from writing them, and it is not resolved here.**

The write path is self-contained: `saveGeneralSettings`, `saveSecuritySettings`, and `system_settings_write` are the only writers, and tightening them affects only the Settings area. The read path is not. `system_settings_select` is the policy that `lib/user-settings/shell-settings.ts` reads through on **every navigation**, app-wide, for both the `general` and `security` keys. A change there can degrade or break every authenticated page, not one screen.

**Recommendation: seed `settings.read` (`global`), but do not change `system_settings_select` in the same migration as the write change.** Reasoning:

- A `settings.read` capability is needed regardless, so the `/settings` `RouteGuard` can gate the area on something other than `users.read`. Reaching the Settings area to *view* configuration is a genuine read of configuration, not a read of user profiles.
- But the shell read is a different consumer with different needs. This was raised in drafting as an open question and has since been **resolved by reading the connection configuration**: `shell-settings.ts:17` imports the plain `db` client from `lib/db/client.ts`, which connects on `DATABASE_URL_RUNTIME`/`DATABASE_URL` as the owning role, and it does **not** use `withRlsTransaction`. Only `lib/db/rls-transaction.ts` switches the `role` GUC to `authenticated` so RLS evaluates (§6.3). The shell read therefore runs outside RLS, `system_settings_select` does not gate it, and the feared silent-default degradation **is not occurring**. Tightening the select policy later is correspondingly harmless to the shell.

- That resolution sharpens the write finding rather than softening it. If the application's own reads and writes both run on the owner connection outside RLS, then `system_settings_write` is not the gate protecting the Settings screens — the application-layer `requirePermission` is. What the policy actually governs is **direct PostgREST access** under the `authenticated` role, the surface Supabase exposes to any signed-in client independent of this application. So a `FOR ALL` policy gated on `users.read`, backed by `GRANT SELECT, INSERT, UPDATE, DELETE`, is reachable by any user holding `users.read` with a Supabase client and no involvement from the app at all. The incoherence is not merely untidy: it is the enforcement boundary for the one access path the application cannot mediate.
- Whatever that investigation finds, the shell's legitimate need is narrow — `facility`, `scanner`, `sessionConfig` — and is better served by an explicitly scoped read path than by widening a capability. Deciding that belongs with `21-user-profile-and-settings`/`05-ui-shell-and-navigation`, not inside this capability amendment.

**Therefore: `settings.read` is proposed and seeded; the `system_settings_select` predicate change is explicitly deferred to its own change with its own verification.** The write fix does not depend on it and must not be held behind it.

### E. Call sites that must change — checklist

Every item below is a description of required work. None of it is performed by this amendment.

- [ ] **New migration, superseding `0050`'s policies** (not an edit to `0050`; §12 forbids renumbering or rewriting applied migrations). `DROP POLICY system_settings_write` and recreate it gated on the confirmed write capability — `rbac_internal.has_permission('settings', 'manage', 'global')` for the `general` key and `rbac_internal.has_permission('settings', 'security_manage', 'global')` for the `security` key. Because `0050` defines one `FOR ALL` policy over a key-discriminated table, the replacement is **two key-scoped policies**, each with both `USING` and `WITH CHECK` naming its key, so neither capability can write the other's row. Any future key with no policy is denied by §7.1's default-deny baseline, which is the correct outcome.
- [ ] **`system_settings_select`** — per §D, unchanged in this migration. Its continued use of `users.read` is recorded as a known, deliberate residue with a named follow-up, not an oversight.
- [ ] **`GRANT SELECT, INSERT, UPDATE, DELETE ON public.system_settings TO authenticated`** (`0050:20`) — reviewed in the same change. Per §7.1 the grant must be no broader than the policies require; it is retained only to the extent the two policies need it.
- [ ] **`saveGeneralSettings`** (`app/(authenticated)/settings/general/actions.ts:64-66`) — `requirePermission(resolver, "settings.manage")`.
- [ ] **`saveSecuritySettings`** (`app/(authenticated)/settings/security/actions.ts`) — `requirePermission(resolver, "settings.security_manage")`.
- [ ] **`/settings` `RouteGuard`** (`app/(authenticated)/settings/layout.tsx`) — `settings.read`, not `users.read`. The area is reachable for viewing; the tabs' save paths are gated individually by their own capability, and the Security tab is not rendered as an editable surface to a caller without `settings.security_manage`. UI hiding is presentation only (§1); the server actions and the policies remain the boundary.
- [ ] **The failure message at `app/(authenticated)/settings/general/actions.ts:68`**, currently "Access restricted to administrators." It is inaccurate in two directions: it names a role rather than the capability actually checked, and it misdescribes who is admitted — the check admits anyone holding `users.read`, which after `0071` need not be an administrator. Per `00-steering/error-message-writing-guide.md` it must describe the permission actually required and must not name a role. The equivalent string on the security action is corrected in the same pass.
- [ ] **`04-services-and-infrastructure/design.md` §10.5.5** — the `branding-assets` bucket's `storage.objects` insert/update/delete policies are explicitly waiting on this decision and must use the confirmed key (the logo is part of the General tab's print template, so `settings.manage`). §10.5.5's own rule applies: the action and the policy gate on the **same** capability.

**The policy and the application gate must change together, in one migration-plus-code change.** If the policy tightens first, every save in the Settings area fails for callers the application still admits, and the page breaks for everyone including administrators until the code catches up. If the action tightens first, the database still admits the looser rule, so the enforcement boundary — the thing that actually matters — is unchanged and the fix is cosmetic. Neither half is independently shippable.

### F. Seeding and migration order

A capability string that is not seeded is not a deny-by-default safety net; it is a **silent total denial**. `rbac_internal.has_permission` resolves its arguments against `permissions.resource`/`permissions.action`, and an unmatched string returns false for everyone, administrators included — exactly the failure `0008_rls_policies.sql` warns about at length in its own comments, and the same class of failure §13's pass-2 finding recorded for `'pick_lists'` versus `'pick_list'`. A policy referencing `settings.manage` before that row exists locks every user out of settings with no error that explains why.

Required order, each step independently verifiable:

1. **Seed** `settings.read`, `settings.manage`, and `settings.security_manage` into `permissions`, with descriptions that state the effect plainly — the General-tab and Security-tab descriptions must make the §B mistake impossible to make in the role editor (for example, `settings.security_manage` naming password rules, MFA policy, session timeouts and network enforcement ranges explicitly).
2. **Grant** all three to every role that holds `users.read` at migration time — `administrator` in the static seed, **plus any custom role created through `0071` that holds `users.read`**, discovered by query at migration time rather than assumed to be none. This is what makes the change non-regressive: nobody loses access they had. It is also the step that is easy to forget, because the static seed makes it look like `administrator` is the whole population, and after `0071` that is a runtime question, not a seed-file question.
3. **Switch the policies** — the new key-scoped `system_settings_write` policies, in a later statement or later migration than the seed, never the same statement.
4. **Tighten the application gates and the message strings** in the same deployment as step 3.
5. **Separately, later:** revisit `system_settings_select` per §D, and revisit whether any role granted `settings.*` in step 2 should actually keep it — step 2 deliberately preserves the status quo rather than making an access decision, so the question of whether a given custom role *should* hold settings-write is a review, not a migration.

Nothing in steps 1–2 changes anyone's effective access; the behavioural change happens entirely at steps 3–4. That is deliberate: it makes the seed independently deployable and reviewable before anything can break.

### G. Testing contract

Per `00-steering/testing.md`, with the real-Postgres discipline of §13 (separate authenticated identities, grants and policies verified independently, each rejection isolated to the gate that caused it rather than "it failed somewhere"):

- **Integration against real Postgres** —
  1. A role holding **only** `users.read` (and not the new capabilities) can no longer `INSERT`/`UPDATE`/`DELETE` `system_settings` for either key after the change, and the rejection is isolated to the new policy predicate rather than to a missing grant.
  2. That same role can still read everything it is entitled to — `user_profiles` per §7.3, and `system_settings` to whatever extent §D leaves the select policy — so the change is proved to have removed write authority only.
  3. A role holding `settings.manage` can write the `general` row and **cannot** write the `security` row; a role holding `settings.security_manage` can write `security` and not `general`. This is the test that proves the split is real rather than two names for one grant.
  4. **No role loses settings access it legitimately had at migration time**: a fixture that creates a `0071`-style custom role holding `users.read` *before* the migration runs, then asserts that after the migration it holds the new capabilities and can still perform every settings operation it could before. A migration that only grants to the seeded `administrator` fails this test, which is the point of it.
  5. A settings key with no matching policy is denied to everyone, confirming §7.1's default-deny baseline survives the move from one `FOR ALL` policy to key-scoped policies.
  6. The capability strings resolve: a direct `has_permission('settings', 'manage', 'global')` returns true for a granted role, guarding against the `settings`/`system_settings` resource-name trap named in §C.
- **Unit (Vitest)** — `requirePermission` is called with the new keys in each of the three call sites; the `:68` message matches the wording rule in `00-steering/error-message-writing-guide.md` and names no role.
- **E2E (Playwright)** — an account holding `users.read` but not `settings.manage` reaches no editable settings save path and sees the corrected message rather than a generic failure; an account holding `settings.manage` but not `settings.security_manage` can save General and cannot save Security.
- **Reviews** — `rbac-rls-reviewer` on the policy pair and the three call sites, and `db-migration-verifier` on the migration, per §13's standing requirement. Neither is satisfied by application-layer evidence.

### H. Scope

This amendment **describes** the change. It performs none of it. No migration file is written, no policy is created or dropped, no server action or `RouteGuard` is edited, no message string is changed, and `02/tasks.md` Status is unchanged. The two items that required Product Owner confirmation — the verb and the split in §C, and the read-path treatment in §D — were both confirmed as drafted on 2026-12-12, and the sign-off lines below are filled. Implementation is authorized and follows the order in §F; nothing in this amendment has been implemented yet.

### Amendment sign-off

- [x] Technical Lead: Andj ("we both approve"), 2026-12-12.
- [x] Product/Operations Lead: Lauren ("we both approve"), 2026-12-12.

## Approved amendment — WRR creation draft authorization (2026-12-21)

`wrr_creation_drafts` is default-deny. Direct authenticated reads and writes
require `auth.uid() = created_by_user_id`, the existing `receiving.confirm`
capability, and the current WRR authority. SELECT/INSERT/UPDATE/DELETE policies apply
those checks; source Organization/Inventory Model relationship validation is
repeated in the server action before mutation and resume. updates cannot change owner. No new capability is
introduced. Server actions repeat permission, draft owner, payload, source
relationship, and scope checks before upsert or resume. Enrollment remains
independently gated by existing `items.manage`; draft context is not an
authorization grant. The resume callback rejects a draft/line mismatch and
requires the active enrolled item to match the source Organization and model.
Draft mutation is online-only and is not available through offline sync.

## Approved amendment — pick recovery review capability (2026-12-21)

Add `pick_recovery.approve` to the operational capability catalog and grant it globally to Supervisor and Administrator. The capability is used only to review exact outbound source discrepancy requests; the action cannot directly mutate stock. The source workflow remains owned by Spec 08, and the durable decision uses the Spec 09 approval queue adapter. Preserve least privilege and require reviewers to differ from both discrepancy opener and recount actor.

## Approved amendment — pick-list approval capability (2026-12-24)

Add `pick_list.approve` as a separate workflow decision capability at global scope, granted only to Supervisor. Keep it distinct from `pick_list.execute` and `dispatch.execute`; it cannot record picks or post inventory. Approval actions use authenticated capability resolution, RLS, request locks, target snapshot validation, and self-approval prevention.

Approval: Product Owner User, explicit instruction in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.
