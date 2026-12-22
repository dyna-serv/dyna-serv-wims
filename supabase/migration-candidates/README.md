# Migration candidates

The 2026-12-22 candidate work now contains an exact source-pallet recount
movement, atomic approved damage/missing disposition, audited return of good
cartons that remain at the source, and replacement-manifest linkage/closure
guards. The workflow UI also permits those remaining good cartons to be picked
without making released damage or missing cartons pickable. These are
candidate-only changes. The latest DDL has replayed on a disposable PostgreSQL
17 database restored from the local production schema snapshot, but resolver
runtime behavior, RLS under warehouse roles, retries, concurrency, rollback,
replacement verification, and final discrepancy closure have not been proven
by a realistic workflow fixture. The candidate is not production-ready.

The outbound discrepancy SQL listed below remains candidate-only. The
canonical workflow has exact source evidence, recount, independent approval,
dispatch blocking, a narrow no-stock-change false-alarm resolver, and a
candidate atomic disposition path. The latest candidate has not been exercised
against realistic resolver data or roles. The
`20261221060004_outbound_discrepancy_physical_disposition.sql` file uses a
parallel legacy table family and does not validate the canonical path. No
canonical end-to-end replay has passed. A fresh full-chain replay still lacks a
trusted `user_profiles` baseline. Keep these files outside
`supabase/migrations/`; do not apply them to production until those gates and
the source-map/full-ledger execution plan are resolved.

The candidate preserves the original Pallet ID when the exact source content is
the complete intact pallet moved to Inspection; a child Pallet ID is created
for a physical partial split. Runtime verification of both branches remains
required.

The 2026-12-22 candidate now includes explicit guarded update paths for the
intact-pallet branch: the existing pallet may move only to its approved
Inspection location, and its allocation may change only the Inspection
location and linked open Inspection case. The legacy pallet-transfer and
immutable-allocation guards check the exact disposition context. This
addresses the previously identified guard mismatches in the candidate source;
the change has not been replayed in PostgreSQL and is not verified for runtime,
RLS, or quantity conservation.
The approved count contract is cumulative good/damaged/missing whole cartons
summing to reserved cartons; good includes already-picked and remaining-good,
with picked tracked as a sub-count.

The canonical recount action snapshots the full allocation reservation as the
conserved expected quantity; the manifest-source row records the picked subset.
The candidate staging ledger records that outbound subset against its exact
source provenance without incrementing source pallet stock. The combined
physical disposition and replacement verification path exists in candidate
DDL, but still needs end-to-end PostgreSQL runtime, RLS, retry, concurrency,
rollback, and quantity-conservation validation.

The following unledgered workflow migrations from the preserved workflow branch
are also candidates, not active migrations:

- `20261220182318_receiving_unexpected_exceptions.sql`
- `20261220182338_pallet_aware_transfer_movements.sql`
- `20261220200522_pallet_aware_stock_count.sql`
- `20261221034654_inbound_pallet_inspection_disposition_ledger_and_idempotency.sql`
- `20261221060001_outbound_discrepancy_resolution.sql`
- `20261221060002_pick_list_revision_snapshots.sql`
- `20261221060003_pick_list_allocation_generations.sql`
- `20261221163000_outbound_source_discrepancies.sql` (canonical
  `outbound_pallet_*` schema, but only the unchanged-count false-alarm resolver
  is wired; atomic damage/alternate recovery is still incomplete)
- `20261221170000_item_withdrawal_pack_policies.sql`
- `20261221180000_outbound_source_carton_reconciliation.sql` (adds
  cumulative good/damaged/missing counts and a picked-good sub-count with a
  database conservation check; this is schema support only, not the atomic
  damage/alternate resolver)
- `20261222110000_outbound_staged_contents.sql` (adds an immutable physical
  staging-content snapshot, same-transaction dispatch movement ledger, and a
  candidate atomic approved damage/missing disposition command. It reconciles
  source content, lot balances, commitments, and allocation counts; damage is
  routed to Inspection, and the prior manifest is voided. The intact whole-
  pallet branch preserves the original Pallet ID; physical split uses a child
  ID. Replacement linkage and closure are trigger guarded. A later real-Postgres
  runtime attempt found multiple SQL/guard mismatches; although several were
  corrected, the last run still failed with an unverified storage-capacity
  fixture. The fixture setup has since been corrected, but the current
  candidate edits have not been replayed. The audit
  also found that already-picked good cartons are not explicitly transferred
  from the voided outbound pallet into replacement staging. Runtime accounting,
  replacement conservation, RLS, retries, concurrency, rollback, and end-to-end
  behavior remain unverified. This candidate is not ready for promotion.)

Do not promote `20261221060001_outbound_discrepancy_resolution.sql` or
`20261221060004_outbound_discrepancy_physical_disposition.sql`: both target
parallel legacy discrepancy tables and are not the canonical action/schema
path. They remain quarantined candidates for reference only.

The independent manifest-source guard repair was applied to production as
`20261221231457_fix_outbound_manifest_child_sources.sql` and moved to active
migrations. The other listed candidate versions remain absent from the ledger. A
local forward DDL rehearsal against a schema-only snapshot of live production
was recorded as passing for the listed nine candidates in order. The snapshot matched live
public catalog counts (114 tables, 7 views, 1477 columns, 783 constraints,
356 policies, 91 triggers, and 132 functions). The restore omitted managed
extensions unavailable in that PostgreSQL image; the exact omitted set was not
retained in a replay log. This validates DDL
compatibility against the current schema, not data backfills, runtime RLS,
concurrency, rollback, or end-to-end workflows. Those checks and the source
review are still required before promotion to `supabase/migrations/`.

The pallet-transfer candidate also contains transfer-scoped allocation/content
read access, a guarded location-only pallet update, and `location_transfer`
event authorization/type support. The action sets the transaction-local guard
only after locking and validating the exact source Pallet ID and full contents.
This candidate remains unverified against the canonical full migration chain.

The outbound carton-reconciliation candidate was exercised in a disposable
PostgreSQL 17.12 fixture for count conservation and immutable approval-bound
evidence. Earlier DDL-only replays of the combined staged-content candidate
passed. The current edits have not been replayed after runtime findings. The
full historical migration source comparison, trusted pre-ledger baseline, and
runtime resolver fixture are open.
