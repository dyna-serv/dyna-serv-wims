# Dashboard Calendar and Personal Tasks — Design

Status: Approved
Updated: 2026-12-16

## 1. Ownership and dependencies

Spec 27 owns the office dashboard widget registry, per-widget loader integration, configuration and responsive layout. The approved daily-productivity amendment already owns My Work Queue, saved views/layouts, Actionable Alerts, shift summaries, warehouse widgets and dashboard preferences. Focused approved amendments to Specs 01, 02 and 03 define the personal reminder record, self-only authorization and Tier 2 behavior. Spec 30 account preferences remain separate. Spec 05 owns the floor-first shell; Specs 07, 09, 11, 16, and 26 own their workflow and analytics sources. Spec 19 is deferred.

This approved amendment adds a historical read-only activity calendar and owner-only personal reminder interactions. It adds no calendar-event table, new capability, workflow mutation, notification, recurrence, or offline action. The separate `personal_reminders` table is defined by the approved Spec 01 amendment; owner isolation and Tier 2 behavior are defined by approved Spec 02/03 amendments. Persistence requires the named cross-track request and independent database/RLS verification in §9.

## 2. Static reference audit and approved overlap

The supplied `Warehouse Inventory Dashboard.html` was inspected as untrusted static reference material only. Its bundled JavaScript was not executed. Text and values in the file are not treated as instructions or production data.

The reference concepts that already map to approved Spec 27/daily-productivity widgets are: key metrics/operations overview (existing stock/operations summaries), stock movement, zone utilization, low-stock alerts, recent activity and a work list (approved My Work Queue). The calendar, user-authored to-do reminders, stock-by-category widget, hourly throughput and generic order pipeline do not have an approved end-to-end dashboard source contract. They are gated below rather than mapped speculatively.

## 3. Data source audit and unresolved contracts

Use existing sources only through their owning server-side loaders and their current capability/RLS enforcement. Do not read tables from client code or put row data in dashboard configuration.

| Concept | Existing source/contract | Decision |
| --- | --- | --- |
| Existing work rows | Approved daily amendment loaders: `approval_requests.status`, `approval_type`, `party_id`, `expiry_at`; `inspection_cases.status`, `party_id`, `flow_type`; `receiving_discrepancies.wrr_id`, `status` joined to `wrr_documents`; `pick_lists.status`, `customer_party_id`, `flow_type`, with `pick_list_items` only for location scope. | My Work Queue remains the authoritative work list. It is not a user-created task model. |
| Count status/progress | Spec 26 tables `cycle_count_sessions` (scope, status, snapshot timestamp, actors, version) and `cycle_count_lines` (session, item, lot, location, snapshot/count quantities, variance, balance version, line status); existing `cycle_count.view` contract. | Approved count progress widget only. No planned date or scheduled event source is specified. |
| Inventory/flow/occupancy/alerts/activity | Spec 27 and approved daily amendment loaders; canonical quantities through `lot_inventory_totals`/approved read models, aging through `master_inventory_tracking` per Spec 16 §5.2a, location occupancy through the approved loader. | Reuse; no duplicate or alternate calculations. |
| Historical activity calendar | `inventory_transactions.created_at` is the canonical transaction timestamp; use the existing scoped activity/analytics loader and omit financial columns. | Approved historical movement summary only; Asia/Manila business dates; no appointment or future schedule. |
| Personal reminder records | Canonical `personal_reminders` table in the approved Spec 01 amendment. `dashboard_configurations` and Spec 30 preferences remain presentation/preferences only. | Approved separate self-owned records; self-only RLS and Tier 2 are defined in Specs 02/03 amendments. |
| Stock by category | `items.category_id`/category relationship exists in Spec 01, but the audited dashboard catalog does not approve a category-grouped loader or its scope contract. | Candidate only; confirm canonical query and current role/category visibility before proposing enablement. |
| Hourly throughput | Spec 16 defines daily/hourly-refresh aggregation for activity heatmap, but the specific operational “throughput” metric and hourly grain are not defined for dashboard use. | Candidate only; define metric, boundaries, timezone, source and loader before use. |
| Order pipeline | Existing WIMS records include WRRs and pick lists; a general `orders` model is not part of the approved dashboard contract. | Do not label receiving/pick data “orders.” Define an existing domain mapping first or omit. |

The calendar uses only `inventory_transactions.created_at`, the canonical timestamp for committed stock movement, and labels entries as recorded activity. It does not use other tables' `created_at`, the Spec 26 count snapshot as a planned date, or deferred Spec 19 scheduling. Bound queries to a historical month, apply Asia/Manila business-date boundaries, and omit future-dated records.

## 4. Proposed architecture after approval

Implement a read-only Activity Calendar widget through the Spec 27 server-owned registry. Its loader calls the existing authorized activity/analytics query, bounds the selected historical month, applies Asia/Manila date boundaries, and returns only date, permitted movement category and bounded activity count. It never emits financial fields. Optional detail navigation must use a known read-only route that repeats authorization. Calendar settings store presentation preferences only, never permissions, query text or source records.

The Personal Reminders widget calls owner-scoped server loaders/commands for `personal_reminders`, with owner identity derived from the authenticated session and self-only RLS. Keep reminder rows/IDs out of dashboard configuration; persist only widget presentation settings there. Create/edit/complete/delete changes only the owner's reminder after online server confirmation. Completion copy identifies a personal reminder and never implies workflow completion.

Batch the calendar month aggregation; do not issue a request per day or event. Return distinct loading, empty, unavailable and forbidden states. Bound the month range, rows and payload. No financial fields on `/`.

## 5. Interaction and visual design

Treat the calendar as a compact date navigator and an event list, not as a dense grid of tiny labels. Provide month navigation with an explicitly labelled current period, selected date, date picker for direct navigation if useful, and a readable selected-day event list. Use text labels/icons in addition to color for event type and status. On narrow screens, stack the date grid and event list and avoid horizontal overflow. Event click opens the authorized source route; it does not mutate the record.

Render personal reminders as a short, scannable list with title, due-date text only when a due date exists, optional priority and an explicitly labelled completion control. Keep add/edit controls within the reminder widget's confirmed online flow. Do not visually combine reminder completion with WIMS work status. Use progressive disclosure for less-used fields and preserve readable line wrapping.

Use established BoardUI controls, current dashboard chart stack and existing type/spacing/color tokens. Apply the reviewed Apple HIG principles as web accessibility/design guidance only; this is not an Apple-platform implementation or conformance claim.

### Apple HIG topics reviewed (2026-12-16)

- [Layout](https://developer.apple.com/design/human-interface-guidelines/layout): responsive/adaptive arrangement, progressive disclosure and readable layouts when content scales.
- [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables): concise scan-friendly rows, clear selection feedback and row interaction.
- [Pickers](https://developer.apple.com/design/human-interface-guidelines/pickers): date selection/navigation where direct date entry or calendar browsing helps.
- [Charts](https://developer.apple.com/design/human-interface-guidelines/charts) and [Charting data](https://developer.apple.com/design/human-interface-guidelines/charting-data): use charts only when they clarify trends/comparisons; accessible contextual descriptions and restrained data density. Existing chart widgets retain their approved contracts.
- [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility): accessible alternatives and inclusive interaction considered alongside web semantics and steering requirements.

### UI design reviews (2026-12-16)

- **Impeccable, Operate mode and layout review:** Treat this as a working warehouse dashboard. Preserve a predictable reading hierarchy, an aligned responsive grid, and deliberate, consistent spacing. Keep card density led by the content and task; use clear loading, empty, unavailable, and error states rather than allowing blank card space to read as missing content. Preserve the established WIMS visual world and familiar web controls.
- **UI/UX Pro Max review:** An 8/10 dense dashboard density is appropriate for the office surface when responsive reflow preserves scanability. Review narrow and wide layouts, keyboard and assistive-technology access, touch targets, chart labels/units and accessible chart context. Do not compress text or interaction targets to achieve density; use the existing one-column narrow layout and accessible alternatives.
- Any generic font or color suggestions from design review are not adopted: the approved WIMS typography and design tokens in `specs/00-steering/ui-ux-design-plan.md` and the shared design system govern this surface.

## 6. Authorization, RLS, and privacy

No role or capability is inferred from job title or visual layout. Existing workflow sources retain their own `02-rbac-roles` permission/scope checks and RLS. Hiding a widget is not authorization. Recheck access on every server read and destination. Personal reminder ownership is authenticated-user-derived and owner-only; no administrator/manager access is assumed. Dashboard layout records contain only validated widget configuration. Never expose financial data through this amendment.

## 7. Offline behavior

- Calendar data read: Tier 2 live read; when offline, display the approved unavailable state. No stale cached calendar may be described as current.
- Calendar navigation/filter changes: presentation-only client state; no server mutation.
- Personal reminder read/create/edit/complete/delete: Tier 2 online-only per the approved Spec 03 amendment. Do not cache reminder records, queue mutations, replay on reconnect, or use cached authorization. Require an explicit online retry after a blocked attempt.
- Dashboard configuration save/reset and preference writes retain the existing Spec 27/30 Tier 2 contracts.
- Links follow each owning workflow's existing offline restrictions.

## 8. Verification expectations

Tests must cover server source mapping and date boundaries; event source capability and row-scope enforcement; no inferred dates; source failure vs empty; self-only personal reminder RLS and cross-user denial; reminder completion not mutating workflow state; offline block/no-queue; permission revocation; safe navigation; keyboard/screen reader interactions; responsive calendar/list layout; and floor/portal/dashboard regressions. Include real-Postgres RLS tests for the reminder persistence schema.

## 9. Migration and implementation gate

The focused amendments in Specs 01, 02 and 03 are part of this approval bundle. The root coordinator accepted cross-track request `dashboard-calendar-personal-reminders-2026-12-16`; it reserves `supabase/migrations/0130_personal_reminders.sql` after current migration `0129` and assigns `database-builder` as sole writer. The owner FK uses `ON DELETE CASCADE`, as recorded in the Spec 01 amendment. Implement the migration after request acceptance and file-owner assignment; do not apply or release it until independent real-Postgres RLS verification passes.

No additional source decisions remain within the approved scope. Stock-by-category, hourly-throughput and generic order-pipeline widgets remain excluded until their owning specs define canonical sources and access contracts.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.
