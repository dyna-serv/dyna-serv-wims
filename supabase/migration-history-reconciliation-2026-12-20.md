# Migration history reconciliation — 2026-12-20

## Production status

Read-only inspection of project `umyvanbqxwoebvgcxjep` found 87 rows in
`supabase_migrations.schema_migrations`. Versions `0158`, `0159`, and `0160`
are present as `historical_import_provenance`, `opening_stock_palletization`,
and `pallet_pick_dispatch`.

The canonical D: source files for all three versions were compared with the
corresponding production `statements[1]` values. Each source matches byte for
byte. No migration was applied during this inspection.

## Local source comparison

The D: worktree contains 190 SQL files after restoring 17 timestamped
2026-12-20 migration sources from the exact production statements. Normalizing
comments, whitespace, and statement separators found 77 local files whose SQL
matches a recorded production source and 113 without an exact source match.
Several files are timestamped copies of numbered sources, so 77 matching files do not mean 77
distinct production changes. A source match is evidence of content equality;
it is not permission to replay or reapply a migration.

The restored timestamped files were independently matched to each production
ledger version from `20261220063720` through `20261220103353`. Their complete
filename/version/content map is recorded in the production ledger. The restore
copied source files only; it made no database change.

## Migration version collisions

| Local file | Production version | Production source | Reconciliation |
| --- | --- | --- | --- |
| `0131_pallet_pick_dispatch.sql` | `0131` | `mixed_pallet_storage_location_type` | Not the production `0131` source. The matching pallet pick/dispatch migration is `0160`, already applied. |
| `0151_historical_import_provenance.sql` | `0151` | `receiving_pending_fit_reservation` | Not the production `0151` source. The matching historical provenance migration is `0158`, already applied. |
| `0152_opening_stock_palletization.sql` | `0152` | `receiving_fit_approval` | Not the production `0152` source. The matching opening stock migration is `0159`, already applied. |
| `0133_sanitized_system_health_snapshots.sql` | `0133` | `allow_multi_location_pallet_commit` | Its exact production source is timestamped `20261218092603`; do not treat the numeric `0133` slot as available. |
| `0134_assistant_knowledge_vectors.sql` | `0134` | `pallet_pick_dispatch` | Its exact production source is timestamped `20261218092732`; do not treat the numeric `0134` slot as available. |
| `0135_harden_assistant_vector_rpc_acl.sql` | `0135` | `migration_turnover_palletization` | Its exact production source is timestamped `20261218092946`; do not treat the numeric `0135` slot as available. |
| `0136_grant_internal_rpc_execution.sql` | `0136` | `pallet_allocation_dispatch_ledger` | Its exact production source is timestamped `20261218093047`; do not treat the numeric `0136` slot as available. |

Other same-number collisions still needing effect review include `0062`,
`0071`, and `0081`. Both `0100` sources and both `0101` sources have distinct
exact timestamped production matches. `0071_remove_approval_reason_min_length.sql`
remains excluded under the approved contract.

Do not run a general `supabase db push` from the current directory. The
production migration history is ahead of and uses different sources from
several local numeric filenames. Keep the applied timestamped migrations and
the exact `0158`–`0160` sources as the production record; do not mark other
files applied based only on their filename or current schema effects.

## Commit/push readiness

At inspection, D: was on `codex/wrr-details-search`, not `v1`. Relative to the
fetched `origin/v1`, the branch was 188 commits behind and 26 commits ahead.
The worktree had 451 changed paths: 300 modified, 15 deleted, and 136
untracked. It is not a safe commit or push state. First isolate and review the
intended changes, resolve migration filename collisions, and integrate them
with current `origin/v1` without discarding the existing worktree changes.

## Additional production schema reconciliation (read-only)

Production contains both `public.pick_list_pallet_allocations` and
`public.pallet_pick_allocations`, plus dispatch manifest/content tables. The
application schema/action in this D: checkout uses `pick_list_pallet_allocations`;
the timestamped short-recovery, damage, and cancellation migrations target
`pallet_pick_allocations`. Production had zero rows in both allocation tables
and zero rows in dispatch manifests/contents at inspection time. This is a
material schema seam, not an assumed alias: reconcile the canonical table and
all app/server/RLS consumers, then add a reviewed migration only if needed. Do
not drop or merge either table until triggers, policies, grants, and all
references have been inventoried.

Production also has `pick_lists.paused_at`, `paused_by_user_id`, `pause_reason`,
`paused_phase`, and `pause_progress`; this D: app has no pause/resume actions or
UI. The pick-list enum remains allocated/picked/dispatched/cancelled, so pause
must use the approved columns and transaction semantics rather than inventing
an unverified enum value. No production writes were performed for these checks.

Further read-only inspection confirmed `outbound_pallet_observations` already
stores expected and observed cartons/quantity, condition, actor, and timestamp;
pick damage columns and inspection links exist; cancellation recount headers and
lines exist. The D: pick/dispatch UI does not write or review the physical
observation table, and no integrated real-Postgres test proves the source
allocation, observation, approval, manifest, and final-dispatch chain together.
This is schema presence without workflow completion.

The fetched `origin/v1` tree contains production-named `0132`–`0136` SQL files
that are absent or name-colliding in this checkout. Production names include
`0134_pallet_pick_dispatch` and `0136_pallet_allocation_dispatch_ledger`, while
this checkout has different sources at those numeric paths and a later `0160`
that creates the second allocation table. Preserve the canonical source files
from the branch history and reconcile source hashes/DDL before any replay or
new migration. Do not infer the canonical runtime model from the table with the
most recent migration filename.

The latest D: recount was 474 changed paths. Recompute before commit; the
count includes restored migration sources and recent contract/UI changes. The
worktree remains unsafe to commit or push as a unit.

## Commit reconciliation refresh (read-only, 2026-12-21)

Fetched `origin/v1` now points to `d9aac99902513bdc7227271910dcaf6a322fc771`.
The current branch head is `c71cf5f0278c5f776da5fd90a0f65278261f3036`;
graph comparison reports 293 commits only on the origin side and 35 only on
this branch. `git cherry` shows 30 of the branch-only commits have no matching
patch on origin, including report, AI, enrollment, Spec 24, UI, and document
work. The branch must not be pushed wholesale as the workflow delivery.

Origin has newer pick/dispatch architecture in the dispatch page,
`PalletOnlyDispatchWorkspace`, `lib/actions/withdrawals.ts`, and schema. Those
origin versions must win. The local `OutboundPalletManifestPanel` file is not
present on origin, so its extra-state UI patch is not a transplant candidate.
Origin's `observeOutboundPallet` and final dispatch checks reject unexpected,
non-good, or extra persisted observations. The receiving close/discrepancy
changes overlap larger receiving rewrites and need semantic porting against
current origin. No branch switch, stage, commit, or push was made during this
read-only reconciliation.

## Canonical outbound table family clarification

Read-only catalog inspection found both the production `outbound_pallet_*`
family (`outbound_pallet_manifests`, lines, sources, observations, and
observation events) and the later `dispatch_pallet_*` family. All were empty
along with both allocation tables at inspection time. Production migration
0134 from fetched `origin/v1` defines the richer pallet allocation and outbound
physical observation contract. Migration 0160 in this checkout defines a
second `pick_list_pallet_allocations` plus `dispatch_pallet_manifests` /
`dispatch_pallet_contents`. Current D: application code uses the latter
family, while the short-recovery, damage, cancellation, and allocation-ledger
SQL target the former. The 01 approved amendment now names the canonical
`pallet_pick_allocations` and `outbound_pallet_*` families and marks the 0160
family for safe retirement after reference/data proof. No production migration
was applied.

## Production recheck (read-only, 2026-12-20)

Supabase migration history was queried again. The latest applied migration
version is `20261220103353` (`restrict_storage_capacity_internal_rpc_acl`);
the preceding entry is `20261220102009` (`warehouse_layout_capacity_identity_fix`).
Production still
lists both the numeric pallet migration family through `0160_pallet_pick_dispatch`
and the timestamped 2026-12-20 workflow migrations for short recovery, offline
inspection evidence, damage isolation, outbound disposition, and cancellation
reconciliation. Presence in the ledger confirms those migrations were applied
historically; no migration was applied during this recheck.

The deployed catalog confirms both pallet allocation families are present.
`pallet_pick_allocations` includes canonical snapshot, reservation, pick,
release, damage, inspection, and recovery fields. `outbound_pallet_manifests`
has a draft/frozen/verified/dispatched lifecycle; its contents are split into
manifest lines and source allocations, and `outbound_pallet_observations`
stores expected/observed cartons and quantity plus condition, actor, and time.
The parallel `pick_list_pallet_allocations` / `dispatch_pallet_*` family is
also present. This confirms the app-to-production schema split remains live;
it does not establish that app writes are using the canonical records.

No production writes were performed. Do not apply any new migration or push
this checkout until the local migration map and app consumers have been
reconciled and validated against PostgreSQL.

## Production ledger refresh (read-only, 2026-12-21)

The live Supabase ledger contains 87 rows. The latest version is
`20261220182317` (`wrr_creation_drafts`), preceded by
`20261220182258` (`receiving_inbound_inspection_rls`). The ledger exposes
`version`, `name`, and `statements`. These two applied source files were absent
from this D: checkout and have now been restored as exact-source files at
`supabase/migrations/20261220182258_receiving_inbound_inspection_rls.sql` and
`supabase/migrations/20261220182317_wrr_creation_drafts.sql`.

This repairs those two missing local source records; it does not complete the
190-file source-by-source comparison or resolve the documented numeric
collisions and canonical app/schema split. No production migration was
applied. New migration replay and production application remain blocked until
those map items are resolved and a disposable PostgreSQL replay passes.

### Direct ledger count discrepancy (read-only, 2026-12-21)

The Supabase `list_migrations` endpoint returned 87 entries, while a direct
read-only query of `supabase_migrations.schema_migrations` returned 89 rows
and 89 distinct versions. Both reported the same latest version,
`20261220182317`. The two extra rows are `20261214161537` (`0118_save_reflowed_warehouse_racks`)
and `20261214163820` (`0119_save_rack_configuration`); both have NULL
`statements` in the live ledger. This explains the endpoint count difference,
but leaves two applied migrations without SQL source in the ledger. The full
local comparison is incomplete; the directory now has 193 SQL files including
the unverified outbound source-discrepancy candidate. No migration was applied.

The same read-only refresh found zero rows in both allocation families and
all canonical/parallel outbound manifest, line/content, source, and observation
tables. This supports an additive schema rollout but does not remove the need
to inventory constraints, policies, grants, and application references before
any retirement or data migration.

## 2026-12-21 workflow-port refresh

The local worktree now contains 177 SQL files, including the source-discrepancy
candidate. The live ledger still contains 89 distinct rows (the management
listing API returns 87 because two stored statement arrays are NULL), ending
at `20261220182317`. This count update does not resolve the source map: every
local file still needs to be compared with the live statement source or
classified as unapplied, duplicate, superseded, or colliding. The local
inventory, receiving, pick-list, scan, and dispatch files are being restored
from the user's workflow branch as complete files; migration files are handled
separately and have not been renumbered or applied.

The live ledger's latest two restored source files match their recorded
statement content. This does not prove the remaining 175 local files match the
ledger or replay cleanly. The source-specific outbound discrepancy migration
remains a candidate only: no atomic resolver is wired to actions or UI, and
the full canonical production-ledger baseline has not been replayed. Production
DDL remains unapplied pending complete source mapping, a full disposable
PostgreSQL replay, and resolver/RLS/concurrency/rollback verification.

## Candidate source-discrepancy migration validation (2026-12-21)

The local `20261221163000_outbound_source_discrepancies.sql` candidate now
creates exact manifest/source/allocation/pallet-content/location references,
immutable source timestamps, guarded open/recount/independent review
transitions, and append-only transition events. Its DDL, policies, and triggers
replayed successfully against a synthetic PostgreSQL baseline. The synthetic
database does not contain the full canonical schema, RBAC fixtures, or source
rows; realistic RLS behavior tests and a full production-ledger replay remain
unverified. The candidate still has no transaction-bound resolver or wired
server action/UI, so it cannot close a discrepancy or update inventory.

Live production has `pallet_contents.updated_at`,
`pallet_pick_allocations.updated_at`, and `lot_location_balances.version`.
Source and allocation freshness snapshots are represented with timestamps in
the candidate, but no resolver compares and reconciles them with the approved
reservation and inventory transaction in one operation. Do not apply this
candidate to production.

## Superseding migration inventory reconciliation (2026-12-21)

The production ledger currently has 89 distinct rows, ending at
`20261220182317`. Its management listing omits two rows with NULL statement
arrays: `20261214161537` (`0118_save_reflowed_warehouse_racks`) and
`20261214163820` (`0119_save_rack_configuration`). The active
`supabase/migrations/` directory now has one file per ledger version/name
(89 files). The 87 rows with recorded statements match a source file by the
recorded normalized comparison (MD5 after removing comments, semicolons, and
whitespace); this is a normalized-content check, not byte-for-byte proof.
For the two NULL-source entries, the named SQL files on the recorded source
branch match the active files byte-for-byte after line-ending normalization
(SHA-256 values are recorded in the source map). This verifies the local
source-tree mapping, but the production ledger did not retain those SQL
statements, so exact historical production-source comparison remains
unavailable. See `supabase/migration-source-map-2026-12-21.csv` for each
ledger row's source tree/file and verification state.

All other local SQL files remain preserved under
`supabase/migration-archive/non-ledger/`; the source-specific outbound
reconciliation DDL remains under `supabase/migration-candidates/`. These
locations are outside Supabase's active migration scan. This classification
preserves colliding workflow SQL, including the prior pallet workflow migration
source, without allowing it to masquerade as a new production version. No SQL
was applied to production.

The active filename inventory and local source mapping are reconciled, but
migration application remains blocked. Exact historical comparison for the two
NULL-source rows cannot be confirmed from the production ledger. A fresh-database
replay of the local migration chain fails at `0130_personal_reminders.sql`
because the required `public.user_profiles` baseline is absent. The revised
candidate DDL does replay successfully on 2026-12-21 against a disposable clone
of the existing `wims_test` schema, but this is not a canonical full-chain replay.
The archived `0004_rbac_tables.sql` is now being evaluated as a baseline
candidate. Its `user_profiles` definition matches the live table's base fields,
status enum and self-referencing activation foreign key; production also has
`password_changed_at`, added later. The archived file alone is not standalone:
it depends on the earlier `flow_type` and party schema. This comparison does
not yet establish the full archived sequence as a canonical baseline.
On disposable PostgreSQL, archive files 0001-0038 applied with local Supabase
stubs. Applying the separately numbered `003301_trading_pricing.sql` before
0039 resolved the missing `trading_policies` dependency. Further dependency
reordering was also required for 0040 and 0057. The archive is therefore a
runnable candidate only; its full source order and provenance are not yet
verified against production.
The archived 0062 rack-alignment and 0062 migration-origin files both replayed
in either order on disposable clones and produced the same tested table
signatures, but replay success cannot identify the authoritative source. The
archived rack result is 472 A–I positions, while live production currently has
A=120, B–G=60 each, H/I=112 each, plus FS/HOLD/J and other positions. Later
layout migrations may account for this difference; it is not evidence for
selecting one archived source.
The candidate archive replay through 0099 plus active 0130–0134 succeeded after
the archived mixed-pallet 0100 source supplied `receiving_pallet_drafts`.
Active 0135 then failed because `handling_unit_type` was missing. Applying the
active timestamped 0100 mixed-pallet source on top of the archive version hit a
duplicate trigger before completing. This demonstrates that the archived and
active 0100 sources cannot simply be concatenated; the pre-0130 baseline must
select/reconcile a single verified source and replay order.
The candidate's wired recount/review/resolver path only resolves an approved
no-stock-change false alarm where the exact pallet recount matches the frozen
source quantity. Damage, wrong-lot, extra, and quantity-changing outcomes remain
blocked. In particular, damaged-to-Inspection, atomic FIFO/FEFO replacement,
reservation reconciliation, replacement manifest, independent verification,
and realistic RLS/concurrency/rollback/conservation tests remain incomplete.
The approved Spec 11 picking amendment permits a child Pallet ID only when
damaged stock is physically separated, while active migration
`20261220101019_pick_damage_inspection_isolation.sql` currently requires a
child Pallet ID on every outbound inspection case. Resolve this schema/contract
mismatch in an approved additive candidate migration before wiring the action.
The full safe execution plan must use the existing production ledger, establish
the canonical baseline/replay, and produce zero unexpected pending versions
before any production DDL. Do not run `supabase db push`.
